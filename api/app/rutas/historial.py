"""Historial de lo que cambió el servidor en un mapa (MCP, asistente) y papelera de objetos: el editor los muestra en Historial y puede
deshacer un lote o restaurar lo borrado. Lógica en app/operaciones.py. Escribir pide «Mapas: editar» (REGLAS de /api/proyectos)."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from .. import operaciones as OP
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual

router = APIRouter(prefix="/api/proyectos/{pid}", tags=["historial"])


class Restaurar(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)


@router.get("/historial")
async def historial(pid: str, mapa: str | None = None, limite: int = 50, usuario=Depends(usuario_actual)):
    await exigir_rol(pid, usuario)
    return {"lotes": await OP.historial(parsear_uuid(pid), mapa, limite)}


@router.post("/historial/{lote}/deshacer")
async def deshacer(pid: str, lote: int, usuario=Depends(usuario_actual)):
    await exigir_rol(pid, usuario, escritura=True)
    return await OP.deshacer(parsear_uuid(pid), lote, usuario)


@router.get("/papelera-objetos")
async def papelera(pid: str, mapa: str | None = None, usuario=Depends(usuario_actual)):
    await exigir_rol(pid, usuario)
    return {"objetos": await OP.papelera(parsear_uuid(pid), mapa)}


@router.post("/papelera-objetos/restaurar")
async def restaurar(pid: str, cuerpo: Restaurar, usuario=Depends(usuario_actual)):
    await exigir_rol(pid, usuario, escritura=True)
    return await OP.restaurar(parsear_uuid(pid), cuerpo.ids, usuario, via="editor", herramienta="restaurar")
