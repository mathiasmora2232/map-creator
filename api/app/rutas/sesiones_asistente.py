"""Sesiones del asistente: conversaciones con la IA guardadas en la base, privadas de cada usuario y visibles en cualquier dispositivo.

    GET  /api/asistente/sesiones?proyecto&mapa&asset&carpeta&q&archivadas&limite&desde     POST  /api/asistente/sesiones
    GET  /api/asistente/sesiones/{id}      PATCH /api/asistente/sesiones/{id}      POST  /api/asistente/sesiones/importar

Los mensajes solo los añade el servidor (rutas/encargos.py), de uno en uno y sin cambiar los anteriores.
Carpetas y juegos (app/juegos.py): `carpeta` (id o "ninguna") filtra y mueve; una conversación nueva de un nivel o de un asset de un
juego propio entra sola en ese juego.
"""
import hashlib
import json
import re
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from .. import db, permisos
from .. import juegos as J
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual

router = APIRouter(prefix="/api/asistente/sesiones", tags=["asistente"])

MAX_IMPORTAR = 16 * 1024 * 1024
MAX_MENSAJES_IMPORTAR = 1000
MAX_SESIONES = 2000
INICIO_CONTEXTO = "<contexto>"
_RE_MAPA = re.compile(r"[A-Za-z0-9_\-]{1,100}")


def error(status: int, texto: str, code: str) -> HTTPException:
    return HTTPException(status, {"error": texto, "code": code})


def normalizar(t: str) -> str:
    t = unicodedata.normalize("NFD", str(t or "")).encode("utf-8", "ignore").decode().replace("\x00", "")
    return "".join(c for c in t if not unicodedata.combining(c)).lower()


def limpio(t, largo: int) -> str:
    """Una línea, sin caracteres que Postgres no acepta."""
    return " ".join(str(t or "").replace("\x00", "").encode("utf-8", "ignore").decode().split())[:largo]


def textos(contenido) -> list[str]:
    """Lo que se ve de un mensaje (ni herramientas, ni razonamiento, ni contexto)."""
    if isinstance(contenido, str):
        return [contenido]
    return [b["text"] for b in contenido if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)
            and not b["text"].startswith(INICIO_CONTEXTO)]


def titulo_de(contenido) -> str:
    t = limpio(" ".join(textos(contenido)), 400)
    return t if len(t) <= 60 else t[:57].rstrip() + "…"


# Las columnas de una ficha. El nombre del proyecto y del asset solo sale si el usuario puede verlos ahora ($1 = usuario).
_FICHA = """SELECT s.id, s.origen, s.titulo, s.mapa, s.archivada, s.creado, s.actualizado, s.proyecto_id, p.nombre AS proyecto_nombre,
       p.mapa_inicial, m.rol, s.asset_id, a.nombre AS asset_nombre,
       (SELECT count(*) FROM asistente_mensajes x WHERE x.sesion_id = s.id) AS n_mensajes,
       s.carpeta_id, s.carpeta_vistos, c.nombre AS carpeta_nombre, c.icono AS carpeta_icono, c.es_juego AS carpeta_juego
  FROM asistente_sesiones s
  LEFT JOIN carpetas c ON c.id = s.carpeta_id AND c.usuario_id = $1
  LEFT JOIN miembros m ON m.proyecto_id = s.proyecto_id AND m.usuario_id = $1 AND (m.expira IS NULL OR m.expira > now())
  LEFT JOIN proyectos p ON p.id = m.proyecto_id AND p.archivado IS NULL
  LEFT JOIN biblioteca_assets a ON a.id = s.asset_id AND (a.autor_id = $1 OR a.autor_id IS NULL OR a.visibilidad = 'publica')
 WHERE s.usuario_id = $1"""


def _ficha(f) -> dict:
    return {"id": str(f["id"]), "origen": f["origen"], "titulo": f["titulo"] or "Conversación nueva", "n_mensajes": f["n_mensajes"],
            "archivada": f["archivada"] is not None, "creado": f["creado"].isoformat(), "actualizado": f["actualizado"].isoformat(),
            "proyecto": {"id": str(f["proyecto_id"]), "nombre": f["proyecto_nombre"], "mapa": f["mapa"] or f["mapa_inicial"],
                         "rol": f["rol"]} if f["proyecto_nombre"] else None,
            "mapa": f["mapa"] if f["proyecto_nombre"] else None,
            "asset": {"id": str(f["asset_id"]), "nombre": f["asset_nombre"]} if f["asset_nombre"] else None,
            "carpeta": {"id": str(f["carpeta_id"]), "nombre": f["carpeta_nombre"], "icono": f["carpeta_icono"], "juego": f["carpeta_juego"]}
            if f["carpeta_nombre"] else None}


async def ficha(con, sid, uid):
    f = await con.fetchrow(_FICHA + " AND s.id = $2", uid, sid) if sid else None
    if not f:
        raise error(404, "Esa conversación no existe.", "not_found")
    return f


async def mensajes_de(con, sid) -> list[dict]:
    return [{"role": r["rol"], "content": json.loads(r["contenido"])}
            for r in await con.fetch("SELECT rol, contenido FROM asistente_mensajes WHERE sesion_id = $1 ORDER BY n", sid)]


async def anadir(con, sid, n: int, mensajes: list[dict]) -> None:
    """Añade mensajes a partir de la posición n (la clave (sesion, n) impide pisar lo que otra pestaña ya guardó)."""
    await con.executemany("INSERT INTO asistente_mensajes (sesion_id, n, rol, contenido, texto) VALUES ($1, $2, $3, $4, $5)",
                          [(sid, n + i, m["role"], json.dumps(m["content"]), normalizar("\n".join(textos(m["content"]))))
                           for i, m in enumerate(mensajes)])
    await con.execute("UPDATE asistente_sesiones SET actualizado = now(), archivada = NULL WHERE id = $1", sid)


async def guardar_revision(sid, n: int, texto: str) -> None:
    """Lo que dijo el revisor tras el mensaje n (no es parte del historial: los mensajes no se tocan)."""
    async with db.pool.acquire() as con:
        await con.execute("UPDATE asistente_sesiones SET revisiones = revisiones || jsonb_build_object($2::text, $3::text) WHERE id = $1",
                          sid, str(n), str(texto).replace("\x00", "")[:4000])


async def _asociar(usuario, origen, proyecto, mapa, asset):
    """Comprueba que el usuario puede ver lo que quiere asociar. Devuelve (proyecto_id, mapa, asset_id)."""
    pid = aid = None
    if proyecto:
        await exigir_rol(proyecto, usuario, escritura=origen == "editor")
        pid = parsear_uuid(proyecto)
    if mapa and (not pid or not _RE_MAPA.fullmatch(mapa)):
        raise error(400, "El mapa no es válido o falta su proyecto.", "invalid_argument")
    if asset:
        aid = parsear_uuid(asset)
        async with db.pool.acquire() as con:
            ok = aid and await con.fetchval("SELECT 1 FROM biblioteca_assets WHERE id = $1 AND (autor_id = $2 OR autor_id IS NULL OR visibilidad = 'publica')",
                                            aid, usuario["id"])
        if not ok:
            raise error(404, "Ese modelo no existe o no tienes acceso.", "not_found")
    if origen == "editor" and not pid:
        raise error(400, "Una conversación del editor necesita su proyecto.", "invalid_argument")
    return pid, mapa or None, aid


async def _carpeta(usuario, carpeta):
    """Id de una carpeta propia (o None si se pide «ninguna»). Si es un juego, pide «Juegos: ver»."""
    if not carpeta or carpeta == "ninguna":
        return None
    async with db.pool.acquire() as con:
        f = await J.cargar(con, carpeta, usuario)
    return f["id"]


class Nueva(BaseModel):
    origen: str = "panel"
    titulo: str = ""
    proyecto: str | None = None
    mapa: str | None = None
    asset: str | None = None
    carpeta: str | None = None


class Cambio(BaseModel):
    titulo: str | None = None
    archivada: bool | None = None
    proyecto: str | None = None
    mapa: str | None = None
    asset: str | None = None
    carpeta: str | None = None


@router.get("")
async def lista(proyecto: str | None = None, mapa: str | None = None, asset: str | None = None, carpeta: str | None = Query(None, max_length=40),
                q: str = Query("", max_length=200),
                origen: str | None = Query(None, max_length=10), archivadas: bool = False, limite: int = Query(50, ge=1, le=100), desde: int = Query(0, ge=0), usuario=Depends(usuario_actual)):
    sql, args = _FICHA, [usuario["id"]]

    def arg(v):
        args.append(v)
        return "$%d" % len(args)
    sql += " AND s.archivada IS %sNULL" % ("NOT " if archivadas else "")
    for valor, columna in ((proyecto, "s.proyecto_id"), (asset, "s.asset_id")):
        if valor:
            u = parsear_uuid(valor)
            if not u:
                return {"sesiones": [], "hay_mas": False}
            sql += " AND %s = %s" % (columna, arg(u))
    if carpeta == "ninguna":
        sql += " AND s.carpeta_id IS NULL"
    elif carpeta:
        u = parsear_uuid(carpeta)
        if not u:
            return {"sesiones": [], "hay_mas": False}
        sql += " AND s.carpeta_id = %s" % arg(u)
    if origen:
        sql += " AND s.origen = %s" % arg(origen)
    if mapa:
        sql += " AND s.mapa = %s" % arg(mapa)
    for palabra in normalizar(q).split()[:8]:
        a = arg("%" + re.sub(r"([\\%_])", r"\\\1", palabra) + "%")
        sql += " AND (s.titulo_buscar LIKE %s OR EXISTS (SELECT 1 FROM asistente_mensajes b WHERE b.sesion_id = s.id AND b.texto LIKE %s))" % (a, a)
    sql += " ORDER BY s.actualizado DESC, s.id LIMIT %s OFFSET %s" % (arg(limite + 1), arg(desde))
    async with db.pool.acquire() as con:
        fs = await con.fetch(sql, *args)
    return {"sesiones": [_ficha(f) for f in fs[:limite]], "hay_mas": len(fs) > limite}


@router.post("", status_code=201)
async def crear(d: Nueva, usuario=Depends(usuario_actual)):
    if d.origen not in ("panel", "editor", "creador"):
        raise error(400, "Origen no válido.", "invalid_argument")
    pid, mapa, aid = await _asociar(usuario, d.origen, d.proyecto, d.mapa, d.asset)
    cid = await _carpeta(usuario, d.carpeta)
    titulo = limpio(d.titulo, 120)
    async with db.pool.acquire() as con:
        if cid is None and d.carpeta != "ninguna" and permisos.puede(usuario, "juegos", "ver"):
            cid = await J.carpeta_automatica(con, usuario["id"], pid, aid)
        if await con.fetchval("SELECT count(*) FROM asistente_sesiones WHERE usuario_id = $1", usuario["id"]) >= MAX_SESIONES:
            raise error(429, "Tienes demasiadas conversaciones.", "resource_exhausted")
        sid = await con.fetchval("INSERT INTO asistente_sesiones (usuario_id, origen, titulo, titulo_buscar, proyecto_id, mapa, asset_id, carpeta_id) "
                                 "VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id", usuario["id"], d.origen, titulo, normalizar(titulo), pid, mapa, aid, cid)
        return dict(_ficha(await ficha(con, sid, usuario["id"])), mensajes=[])


def _validar_importacion(ms) -> list[dict]:
    if not isinstance(ms, list) or not 0 < len(ms) <= MAX_MENSAJES_IMPORTAR:
        raise error(400, "Conversación vacía o demasiado larga.", "invalid_argument")
    for m in ms:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant") or not isinstance(m.get("content"), (str, list)):
            raise error(400, "Mensaje con formato no válido.", "invalid_argument")
        if isinstance(m["content"], list) and not all(isinstance(b, dict) and isinstance(b.get("type"), str) for b in m["content"]):
            raise error(400, "Mensaje con formato no válido.", "invalid_argument")
    if ms[0]["role"] != "user":
        raise error(400, "La conversación tiene que empezar con un mensaje del usuario.", "invalid_argument")
    return [{"role": m["role"], "content": m["content"]} for m in ms]


@router.post("/importar")
async def importar(request: Request, usuario=Depends(usuario_actual)):
    """Sube una conversación que estaba solo en el navegador. Repetirla no la duplica. `guardados` es lo que hay de verdad en la base:
    el navegador borra su copia solo si coincide con lo que mandó."""
    crudo = await request.body()
    if len(crudo) > MAX_IMPORTAR:
        raise error(413, "La conversación es demasiado grande.", "resource_exhausted")
    try:
        d = json.loads(crudo)
        assert isinstance(d, dict)
    except (ValueError, AssertionError):
        raise error(400, "JSON no válido.", "invalid_argument")
    ms = _validar_importacion(d.get("mensajes"))
    origen = d.get("origen")
    if origen not in ("panel", "editor"):
        raise error(400, "Origen no válido.", "invalid_argument")
    pid, mapa, _ = await _asociar(usuario, origen, d.get("proyecto"), d.get("mapa"), None)
    huella = hashlib.sha256(json.dumps([origen, str(pid), ms], sort_keys=True).encode()).hexdigest()
    titulo = titulo_de(ms[0]["content"])
    async with db.pool.acquire() as con:
        async with con.transaction():
            sid = await con.fetchval("INSERT INTO asistente_sesiones (usuario_id, origen, titulo, titulo_buscar, proyecto_id, mapa, huella) "
                                     "VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (usuario_id, huella) DO NOTHING RETURNING id",
                                     usuario["id"], origen, titulo, normalizar(titulo), pid, mapa, huella)
            if sid:
                await anadir(con, sid, 0, ms)
        sid = sid or await con.fetchval("SELECT id FROM asistente_sesiones WHERE usuario_id = $1 AND huella = $2", usuario["id"], huella)
        n = await con.fetchval("SELECT count(*) FROM asistente_mensajes WHERE sesion_id = $1", sid)
    return {"id": str(sid), "guardados": n}


@router.get("/{sid}")
async def ver(sid: str, usuario=Depends(usuario_actual)):
    """La conversación entera y su último encargo (si sigue trabajando, la página se une a él al volver)."""
    from .encargos import ficha as ficha_encargo, ultimo
    async with db.pool.acquire() as con:
        f = await ficha(con, parsear_uuid(sid), usuario["id"])
        ms = await mensajes_de(con, f["id"])
        rev = json.loads(await con.fetchval("SELECT revisiones FROM asistente_sesiones WHERE id = $1", f["id"]))
        e = await ultimo(con, f["id"])
    return dict(_ficha(f), n_mensajes=len(ms), mensajes=ms, revisiones=rev, encargo=ficha_encargo(e))


@router.patch("/{sid}")
async def cambiar(sid: str, d: Cambio, usuario=Depends(usuario_actual)):
    puestos = d.model_fields_set
    async with db.pool.acquire() as con:
        f = await ficha(con, parsear_uuid(sid), usuario["id"])
    if puestos & {"proyecto", "mapa", "asset"}:
        if f["origen"] == "editor" and puestos & {"proyecto"} and parsear_uuid(d.proyecto) != f["proyecto_id"]:
            raise error(409, "Una conversación del editor no se puede pasar a otro proyecto: sus objetos son de ese mapa.", "failed_precondition")
        # lo que no se manda se queda como está; al cambiar de proyecto el mapa anterior ya no vale
        proyecto = d.proyecto if "proyecto" in puestos else f["proyecto_id"]
        mapa = d.mapa if "mapa" in puestos else (None if "proyecto" in puestos else f["mapa"])
        asset = d.asset if "asset" in puestos else f["asset_id"]
        pid, mapa, aid = await _asociar(usuario, "panel", proyecto, mapa, asset)
    else:
        pid, mapa, aid = f["proyecto_id"], f["mapa"], f["asset_id"]
    cid = await _carpeta(usuario, d.carpeta) if "carpeta" in puestos else f["carpeta_id"]
    titulo = f["titulo"]
    if d.titulo is not None:
        titulo = limpio(d.titulo, 120)
        if not titulo:
            raise error(400, "El nombre no puede quedar vacío.", "invalid_argument")
    async with db.pool.acquire() as con:
        await con.execute("UPDATE asistente_sesiones SET titulo = $2, titulo_buscar = $3, proyecto_id = $4, mapa = $5, asset_id = $6, "
                          "archivada = CASE WHEN $7::boolean IS NULL THEN archivada WHEN $7 THEN coalesce(archivada, now()) END, carpeta_id = $8 WHERE id = $1",
                          f["id"], titulo, normalizar(titulo), pid, mapa, aid, d.archivada, cid)
        return _ficha(await ficha(con, f["id"], usuario["id"]))
