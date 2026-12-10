"""Rutas de carpetas y juegos (la lógica está en app/juegos.py). Todo pide sesión y es de su dueña: otra persona recibe 404.

    /api/carpetas            GET (carpetas sueltas y, con «Juegos: ver», también los juegos) · POST crea una carpeta suelta
    /api/juegos              GET (solo juegos) · POST crea un juego ({carpeta} convierte una carpeta suelta en juego)
    /{id}                    GET detalle · PATCH textos y archivar · DELETE (las conversaciones quedan «Sin carpeta»)
    /{id}/mapas              POST {proyecto, nombre?, subtitulo?, descripcion?, objetivo?} · PUT /orden {orden: [ids]}
    /{id}/mapas/{pid}        PATCH textos del nivel · DELETE lo quita (el mapa no se borra)
    /{id}/assets             POST {asset} · DELETE /{aid}
    /{id}/archivos           POST {adjunto} (subido antes con /api/asistente/adjuntos) · DELETE /{aid}
    /api/juegos/{id}/exportar  GET la lista para exportar el juego entero (lo arma el navegador; pide «Exportar»)

Las dos raíces llevan a lo mismo; el middleware aplica la sección que toca a cada una (permisos.REGLAS) y app/juegos.py vuelve a
comprobar «Juegos» cuando la carpeta es un juego.
"""
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .. import db
from .. import juegos as J
from ..seguridad import usuario_actual


class Textos(BaseModel):
    nombre: str | None = None
    subtitulo: str | None = None
    descripcion: str | None = None
    icono: str | None = None
    instrucciones: str | None = None
    archivada: bool | None = None


class Nueva(Textos):
    carpeta: str | None = None          # solo /api/juegos: convierte esta carpeta suelta en juego
    mapas: list[str] = []
    assets: list[str] = []


class Mapa(BaseModel):
    proyecto: str
    nombre: str | None = None
    subtitulo: str | None = None
    descripcion: str | None = None
    objetivo: str | None = None


class TextosNivel(BaseModel):
    nombre: str | None = None
    subtitulo: str | None = None
    descripcion: str | None = None
    objetivo: str | None = None


class Orden(BaseModel):
    orden: list[str]


class Asset(BaseModel):
    asset: str


class Archivo(BaseModel):
    adjunto: str


def _rutas(prefijo: str, juego: bool | None) -> APIRouter:
    """`juego`: True en /api/juegos (solo juegos), None en /api/carpetas (las dos cosas)."""
    r = APIRouter(prefix=prefijo, tags=["juegos"])

    async def _detalle(cid, usuario, escribir=False, fn=None):
        async with db.pool.acquire() as con, con.transaction():
            f = await J.cargar(con, cid, usuario, escribir, juego)
            if fn:
                await fn(con, f)
                f = await J.cargar(con, f["id"], usuario)
            return await J.detalle(con, f, usuario)

    @r.get("")
    async def lista(archivadas: bool = False, usuario=Depends(usuario_actual)):
        return {"carpetas": await J.lista(usuario, archivadas, solo_juegos=bool(juego))}

    @r.post("", status_code=201)
    async def crear(d: Nueva, usuario=Depends(usuario_actual)):
        if juego and d.carpeta:
            async def convertir(con, f):
                await J.convertir_en_juego(con, f, usuario)
                await J.cambiar(con, f, usuario, d.model_dump(exclude={"carpeta", "mapas", "assets"}, exclude_none=True))
            async with db.pool.acquire() as con, con.transaction():
                f = await J.cargar(con, d.carpeta, usuario, True, False)
                await convertir(con, f)
                return await J.detalle(con, await J.cargar(con, f["id"], usuario), usuario)
        return await J.crear(usuario, d.model_dump(exclude={"carpeta"}), es_juego=bool(juego))

    @r.get("/{cid}")
    async def ver(cid: str, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario)

    @r.patch("/{cid}")
    async def cambiar(cid: str, d: Textos, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.cambiar(con, f, usuario, d.model_dump(exclude_none=True)))

    @r.delete("/{cid}")
    async def borrar(cid: str, usuario=Depends(usuario_actual)):
        async with db.pool.acquire() as con, con.transaction():
            await J.borrar(con, await J.cargar(con, cid, usuario, True, juego))
        return {"ok": True}

    @r.post("/{cid}/mapas")
    async def anadir_mapa(cid: str, d: Mapa, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.anadir_mapa(con, f, d.proyecto, usuario, d.model_dump(exclude={"proyecto"})))

    @r.put("/{cid}/mapas/orden")
    async def ordenar(cid: str, d: Orden, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.ordenar(con, f, d.orden))

    @r.patch("/{cid}/mapas/{pid}")
    async def cambiar_mapa(cid: str, pid: str, d: TextosNivel, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.cambiar_mapa(con, f, pid, d.model_dump(exclude_none=True)))

    @r.delete("/{cid}/mapas/{pid}")
    async def quitar_mapa(cid: str, pid: str, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.quitar_mapa(con, f, pid))

    @r.post("/{cid}/assets")
    async def anadir_asset(cid: str, d: Asset, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.anadir_asset(con, f, d.asset, usuario))

    @r.delete("/{cid}/assets/{aid}")
    async def quitar_asset(cid: str, aid: str, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.quitar_asset(con, f, aid))

    @r.post("/{cid}/archivos")
    async def anadir_archivo(cid: str, d: Archivo, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.anadir_archivo(con, f, d.adjunto, usuario))

    @r.delete("/{cid}/archivos/{aid}")
    async def quitar_archivo(cid: str, aid: str, usuario=Depends(usuario_actual)):
        return await _detalle(cid, usuario, True, lambda con, f: J.quitar_archivo(con, f, aid))

    if juego:
        @r.get("/{cid}/exportar")
        async def exportar(cid: str, usuario=Depends(usuario_actual)):
            async with db.pool.acquire() as con:
                return await J.manifiesto(con, await J.cargar(con, cid, usuario, False, True), usuario)
    return r


carpetas = _rutas("/api/carpetas", None)
juegos = _rutas("/api/juegos", True)
