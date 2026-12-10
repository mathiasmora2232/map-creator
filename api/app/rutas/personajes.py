"""Rutas de Personajes (/api/personajes): la página /personajes, el panel y el editor. La lógica está en app/personajes.py (también la usa
el MCP). Permisos: la sección «personajes» por las reglas de permisos.py (ver para leer, editar para crear y cambiar, publicar para
publicar); llevar uno a un mapa pide además poder editar ese mapa."""
import base64
import re

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .. import config
from .. import personajes as P
from ..seguridad import usuario_actual

router = APIRouter(prefix="/api/personajes", tags=["personajes"])


class Nuevo(BaseModel):
    nombre: str = Field("Personaje", max_length=80)
    descripcion: str = Field("", max_length=500)
    parametros: dict = Field(default_factory=dict)
    glb_base64: str | None = None
    mini: str | None = None


class Cambio(BaseModel):
    nombre: str | None = Field(None, max_length=80)
    descripcion: str | None = Field(None, max_length=500)
    parametros: dict | None = None
    glb_base64: str | None = None
    mini: str | None = None
    nota: str = Field("", max_length=200)


class Duplicar(BaseModel):
    nombre: str | None = Field(None, max_length=80)


class AProyecto(BaseModel):
    proyecto: str


def _glb(b64: str | None) -> bytes | None:
    if not b64:
        return None
    try:
        return base64.b64decode(b64.split(",", 1)[-1], validate=True)
    except ValueError:
        raise P.error(400, "glb_base64 no es base64 válido.")


@router.get("/opciones")
async def opciones(usuario=Depends(usuario_actual)):
    return P.opciones()


@router.get("")
async def listar(biblioteca: str = "", q: str = "", papelera: bool = False, limite: int = Query(100, ge=1, le=200), usuario=Depends(usuario_actual)):
    return [P.publico(d) for d in await P.listar(usuario, biblioteca, q, limite, papelera)]


@router.post("", status_code=201)
async def crear(d: Nuevo, usuario=Depends(usuario_actual)):
    return P.publico(await P.crear(usuario, d.nombre, d.parametros, d.descripcion, _glb(d.glb_base64), d.mini))


@router.post("/limpiar")
async def limpiar(d: dict, usuario=Depends(usuario_actual)):
    """Los parámetros tal como se guardarían (para la vista previa y para comprobar)."""
    p = P.limpiar(d.get("parametros", d))
    return {"parametros": p, "resumen": P.describir(p)}


@router.get("/{pid}")
async def ver(pid: str, usuario=Depends(usuario_actual)):
    return P.publico(await P.obtener(pid, usuario))


@router.put("/{pid}")
async def cambiar(pid: str, d: Cambio, usuario=Depends(usuario_actual)):
    return P.publico(await P.cambiar(pid, usuario, d.parametros, d.nombre, d.descripcion, _glb(d.glb_base64), d.mini, "creador", d.nota))


@router.put("/{pid}/glb")
async def subir_glb(pid: str, request: Request, usuario=Depends(usuario_actual)):
    """El GLB armado en el navegador (cuerpo binario), sin tocar los parámetros. Opcional ?mini= no: la miniatura va con PUT /{pid}."""
    bruto = await request.body()
    return P.publico(await P.cambiar(pid, usuario, glb=bruto))


@router.get("/{pid}/archivo")
async def archivo(pid: str, usuario=Depends(usuario_actual)):
    d = await P.obtener(pid, usuario)
    if not d.get("_archivo") or not (config.DIR_ARCHIVOS / d["_archivo"]).is_file():
        raise P.error(404, "Todavía no tiene su modelo armado.", "sin_glb")
    nombre = re.sub(r"[^A-Za-z0-9_.\-]", "_", d["nombre"])[:70] + ".glb"
    return FileResponse(config.DIR_ARCHIVOS / d["_archivo"], media_type="model/gltf-binary", filename=nombre)


@router.delete("/{pid}")
async def borrar(pid: str, definitivo: bool = False, usuario=Depends(usuario_actual)):
    await P.borrar(pid, usuario, definitivo)
    return {"ok": True}


@router.post("/{pid}/restaurar")
async def restaurar(pid: str, usuario=Depends(usuario_actual)):
    return P.publico(await P.restaurar(pid, usuario))


@router.post("/{pid}/duplicar", status_code=201)
async def duplicar(pid: str, d: Duplicar, usuario=Depends(usuario_actual)):
    return P.publico(await P.duplicar(pid, usuario, d.nombre))


@router.post("/{pid}/publicar")
async def publicar(pid: str, usuario=Depends(usuario_actual)):
    return P.publico(await P.publicar(pid, usuario))


@router.post("/{pid}/despublicar")
async def despublicar(pid: str, usuario=Depends(usuario_actual)):
    return P.publico(await P.despublicar(pid, usuario))


@router.get("/{pid}/historial")
async def historial(pid: str, usuario=Depends(usuario_actual)):
    return await P.historial(pid, usuario)


@router.post("/{pid}/historial/{version}/volver")
async def volver(pid: str, version: int, usuario=Depends(usuario_actual)):
    return P.publico(await P.volver_a(pid, version, usuario))


@router.post("/{pid}/a-proyecto")
async def a_proyecto(pid: str, d: AProyecto, usuario=Depends(usuario_actual)):
    return await P.a_proyecto(pid, d.proyecto, usuario)
