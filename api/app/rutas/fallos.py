"""Reportes de fallos (lógica en app/fallos.py).

- /api/fallos: cualquier persona con cuenta (también los lectores) reporta, ve «Mis reportes» y comenta los suyos.
- /api/admin/fallos: solo administradores: lista con filtros, detalle (abrirlo lo pasa de «nuevo» a «visto»), cambiar estado,
  responder y marcar duplicado.
"""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .. import db
from .. import fallos as F
from ..seguridad import usuario_actual, usuario_admin

router = APIRouter(prefix="/api/fallos", tags=["fallos"])
admin = APIRouter(prefix="/api/admin/fallos", tags=["admin"])
_IMG = F.MAX_IMAGEN * 4 // 3 + 200        # data URL de una imagen de MAX_IMAGEN bytes


class Reporte(BaseModel):
    que_paso: str = Field(min_length=1, max_length=4000)
    esperaba: str = Field("", max_length=2000)
    gravedad: str = Field(pattern=r"^(molesto|bloquea|datos)$")
    contexto: dict = Field(default_factory=dict)
    captura: str | None = Field(None, max_length=_IMG)
    imagen: str | None = Field(None, max_length=_IMG)


class Comentario(BaseModel):
    texto: str = Field(min_length=1, max_length=2000)


class Cambio(BaseModel):
    estado: str | None = Field(None, pattern=r"^(nuevo|visto|en_arreglo|arreglado|no_se_reproduce|duplicado)$")
    respuesta: str | None = Field(None, max_length=2000)
    duplicado_de: str | None = Field(None, max_length=40)


@router.post("", status_code=201)
async def reportar(datos: Reporte, usuario=Depends(usuario_actual)):
    return await F.crear(usuario, datos.que_paso, datos.esperaba, datos.gravedad, datos.contexto, datos.captura, datos.imagen)


@router.get("")
async def mis_reportes(usuario=Depends(usuario_actual)):
    return await F.mios(usuario)


@router.get("/sin-leer")
async def sin_leer(usuario=Depends(usuario_actual)):
    return {"sin_leer": await F.sin_leer(usuario)}


@router.get("/{fid}")
async def ver(fid: str, usuario=Depends(usuario_actual)):
    return await F.ver(fid, usuario)


@router.post("/{fid}/comentarios")
async def comentar(fid: str, datos: Comentario, usuario=Depends(usuario_actual)):
    return await F.comentar(fid, usuario, datos.texto)


@router.get("/{fid}/{cual}")
async def imagen(fid: str, cual: str, usuario=Depends(usuario_actual)):
    """La captura o la imagen adjunta: solo su autor y los administradores."""
    if cual not in ("captura", "imagen"):
        raise HTTPException(404, {"error": "No existe.", "code": "not_found"})
    async with db.pool.acquire() as con:
        f = await F._propio_o_admin(con, fid, usuario)
    a = F.archivo(f[cual])
    if not a:
        raise HTTPException(404, {"error": "Ese reporte no tiene %s." % cual, "code": "not_found"})
    return FileResponse(a[0], media_type=a[1], headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@admin.get("")
async def lista(estado: str = "", gravedad: str = "", usuario: str = "", version: str = "", texto: str = "", _u=Depends(usuario_admin)):
    try:
        return await F.listar(estado, gravedad, usuario, version, texto)
    except ValueError as e:
        raise HTTPException(422, {"error": str(e), "code": "invalid_argument"}) from None


@admin.get("/{fid}")
async def detalle(fid: str, _u=Depends(usuario_admin)):
    return await F.ver_admin(fid)


@admin.patch("/{fid}")
async def cambiar(fid: str, datos: Cambio, u=Depends(usuario_admin)):
    try:
        return await F.cambiar(fid, u, datos.estado, datos.respuesta, datos.duplicado_de or None)
    except ValueError as e:
        raise HTTPException(422, {"error": str(e), "code": "invalid_argument"}) from None
