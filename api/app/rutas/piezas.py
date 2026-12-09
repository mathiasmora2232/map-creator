"""Rutas de las piezas reutilizables (lógica en app/piezas.py). Permisos de la sección «Piezas» en permisos.py (REGLAS)."""
from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .. import piezas as PZ
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual

router = APIRouter(prefix="/api/piezas", tags=["piezas"])


class Nueva(BaseModel):
    nombre: str = Field(max_length=200)
    origen: str = "mapa"
    contenido: dict
    categoria: str = "general"
    etiquetas: list[str] | str | None = None
    descripcion: str = ""
    miniatura: str | None = None


class Cambios(BaseModel):
    nombre: str | None = None
    categoria: str | None = None
    etiquetas: list[str] | str | None = None
    descripcion: str | None = None
    miniatura: str | None = None
    contenido: dict | None = None


class Publicar(BaseModel):
    publicada: bool = True


class AProyecto(BaseModel):
    proyecto: str


@router.get("")
async def listar(q: str = "", categoria: str = "", de: str = "todas", usuario=Depends(usuario_actual)):
    return {"piezas": await PZ.lista(usuario, q, categoria, de)}


@router.get("/categorias")
async def categorias(usuario=Depends(usuario_actual)):
    return {"categorias": await PZ.categorias(usuario)}


@router.post("")
async def crear(datos: Nueva, usuario=Depends(usuario_actual)):
    return await PZ.crear(usuario, datos.nombre, datos.contenido, datos.origen, datos.categoria, datos.etiquetas, datos.descripcion, datos.miniatura)


@router.get("/{pid}")
async def obtener(pid: str, usuario=Depends(usuario_actual)):
    return await PZ.obtener(usuario, pid)


@router.patch("/{pid}")
async def cambiar(pid: str, datos: Cambios, usuario=Depends(usuario_actual)):
    return await PZ.cambiar(usuario, pid, datos.model_dump(exclude_unset=True))


@router.delete("/{pid}")
async def borrar(pid: str, usuario=Depends(usuario_actual)):
    return await PZ.borrar(usuario, pid)


@router.post("/{pid}/publicar")
async def publicar(pid: str, datos: Publicar, usuario=Depends(usuario_actual)):
    return await PZ.publicar(usuario, pid, datos.publicada)


@router.post("/{pid}/copiar")
async def copiar(pid: str, usuario=Depends(usuario_actual)):
    return await PZ.copiar(usuario, pid)


@router.post("/{pid}/usada")
async def usada(pid: str, usuario=Depends(usuario_actual)):
    await PZ.obtener(usuario, pid)
    await PZ.usada(pid)
    return {"ok": True}


@router.get("/{pid}/glb")
async def glb(pid: str, usuario=Depends(usuario_actual)):
    bruto, _ = await PZ.glb(usuario, pid)
    return Response(bruto, media_type="model/gltf-binary", headers={"Cache-Control": "private, max-age=60"})


@router.post("/{pid}/a-proyecto")
async def a_proyecto(pid: str, datos: AProyecto, usuario=Depends(usuario_actual)):
    """Una pieza de modelo (solo partes) → modelo GLB en el mapa (documento «assets»), para colocarla como un asset."""
    await exigir_rol(datos.proyecto, usuario, escritura=True)
    await PZ.obtener(usuario, pid)
    return await PZ.modelo_a_proyecto(usuario, pid, parsear_uuid(datos.proyecto))
