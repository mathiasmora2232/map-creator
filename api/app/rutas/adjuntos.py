"""Rutas de los adjuntos del chat (api/app/adjuntos.py hace el trabajo sin red).

POST   /api/asistente/adjuntos                 cuerpo = el archivo; nombre en X-Nombre (codificado); ?uso=textura la guarda también como textura
GET    /api/asistente/adjuntos/{id}/archivo     la imagen o el PDF ya procesados (solo su dueño)
POST   /api/asistente/adjuntos/{id}/textura     guarda una imagen ya subida como textura propia
DELETE /api/asistente/adjuntos/{id}             quitarlo antes de mandarlo (los ya mandados se quedan: son parte de la conversación)
Todo pide sesión y es privado: otra persona recibe 404 aunque adivine el id.
"""
import asyncio
import uuid
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from .. import adjuntos as ADJ
from .. import config, db, modelos
from ..seguridad import parsear_uuid, usuario_actual
from . import biblioteca

router = APIRouter(prefix="/api/asistente/adjuntos", tags=["asistente"])
CARPETA = "_adjuntos"
MAX_POR_PERSONA = 500


def _err(status: int, texto: str, code: str) -> HTTPException:
    return HTTPException(status, {"error": texto, "code": code})


def _ficha(f) -> dict:
    d = ADJ.referencia(dict(f))
    d.pop("type", None)
    d["mini"] = f["mini"]
    d["bytes"] = f["bytes"]
    if f["clase"] != "modelo":
        d["archivo"] = "/api/asistente/adjuntos/%s/archivo" % f["id"]
    if f["asset_id"]:
        d["ver"] = "/creador?id=%s" % f["asset_id"]
    return d


async def _mio(aid: str, usuario):
    u = parsear_uuid(aid)
    async with db.pool.acquire() as con:
        f = u and await con.fetchrow("SELECT * FROM asistente_adjuntos WHERE id = $1 AND usuario_id = $2", u, usuario["id"])
    if not f:
        raise _err(404, "Ese adjunto no existe.", "not_found")
    return f


@router.post("", status_code=201)
async def subir(request: Request, uso: str = "", usuario=Depends(usuario_actual)):
    datos = b""
    async for trozo in request.stream():
        datos += trozo
        if len(datos) > ADJ.MAX_SUBIDA:
            raise _err(413, "El archivo pesa más de %d MB." % (ADJ.MAX_SUBIDA // 1048576), "too_large")
    nombre = unquote(request.headers.get("x-nombre") or "").strip()[:120] or "adjunto"
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM asistente_adjuntos WHERE usuario_id = $1", usuario["id"])
    if n >= MAX_POR_PERSONA:
        raise _err(409, "Ya tienes %d adjuntos guardados, el máximo. Borra conversaciones viejas que no necesites." % n, "resource_exhausted")
    try:
        clase, formato = ADJ.clasificar(datos)
        fila = {"id": uuid.uuid4(), "nombre": nombre, "clase": clase, "mime": "", "archivo": None, "bytes": len(datos), "ancho": None, "alto": None,
                "paginas": None, "mini": None, "asset_id": None, "textura_id": None}
        if clase == "imagen":
            im = await asyncio.to_thread(ADJ.procesar_imagen, datos)
            fila.update(mime=im["mime"], ancho=im["ancho"], alto=im["alto"], mini=im["mini"], bytes=len(im["datos"]))
            contenido = im["datos"]
        elif clase == "pdf":
            fila.update(mime="application/pdf", paginas=ADJ.comprobar_pdf(datos) or None)
            contenido = datos
        else:      # modelo: queda como asset privado en Mis assets
            mini = None
            if formato == "obj":
                grupos = await asyncio.to_thread(ADJ.obj_a_grupos, datos)
                glb = await asyncio.to_thread(modelos.glb, grupos, nombre)
                mini = await asyncio.to_thread(modelos.miniatura, grupos)
            elif formato == "gltf":
                glb = ADJ.gltf_a_glb(datos)
            else:
                glb = datos
            import re
            a = await biblioteca.crear(usuario, glb, re.sub(r"\.(glb|gltf|obj)$", "", nombre, flags=re.I) or "Modelo", mini=mini)
            fila.update(asset_id=parsear_uuid(a["id"]), mini=a.get("mini"), bytes=len(glb))
            contenido = None
    except ADJ.ErrorAdjunto as e:
        raise _err(415, str(e), "invalid_argument")
    if contenido is not None:
        ext = {"image/png": "png", "image/jpeg": "jpg", "application/pdf": "pdf"}[fila["mime"]]
        rel = "%s/%s.%s" % (CARPETA, fila["id"], ext)
        (config.DIR_ARCHIVOS / CARPETA).mkdir(parents=True, exist_ok=True)
        (config.DIR_ARCHIVOS / rel).write_bytes(contenido)
        fila["archivo"] = rel
    async with db.pool.acquire() as con:
        f = await con.fetchrow(
            "INSERT INTO asistente_adjuntos (id, usuario_id, nombre, clase, mime, archivo, bytes, ancho, alto, paginas, mini, asset_id) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *", fila["id"], usuario["id"], fila["nombre"], fila["clase"],
            fila["mime"], fila["archivo"], fila["bytes"], fila["ancho"], fila["alto"], fila["paginas"], fila["mini"], fila["asset_id"])
    if uso == "textura" and clase == "imagen":
        return await _a_textura(f, usuario)
    return _ficha(f)


async def _a_textura(f, usuario) -> dict:
    if f["clase"] != "imagen" or not f["archivo"]:
        raise _err(400, "Solo una imagen se puede guardar como textura.", "invalid_argument")
    if f["textura_id"]:
        return _ficha(f)
    t = await biblioteca.crear_textura(usuario, (config.DIR_ARCHIVOS / f["archivo"]).read_bytes(), f["nombre"])
    async with db.pool.acquire() as con:
        f = await con.fetchrow("UPDATE asistente_adjuntos SET textura_id = $2 WHERE id = $1 RETURNING *", f["id"], parsear_uuid(t["id"][2:]))
    return _ficha(f)


@router.post("/{aid}/textura")
async def como_textura(aid: str, usuario=Depends(usuario_actual)):
    return await _a_textura(await _mio(aid, usuario), usuario)


@router.get("/{aid}/archivo")
async def archivo(aid: str, usuario=Depends(usuario_actual)):
    f = await _mio(aid, usuario)
    if not f["archivo"] or not (config.DIR_ARCHIVOS / f["archivo"]).is_file():
        raise _err(404, "Ese adjunto no tiene archivo.", "not_found")
    return FileResponse(config.DIR_ARCHIVOS / f["archivo"], media_type=f["mime"],
                        headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff",
                                 "Content-Disposition": "inline"})


@router.delete("/{aid}")
async def borrar(aid: str, usuario=Depends(usuario_actual)):
    f = await _mio(aid, usuario)
    if f["usado"]:
        raise _err(409, "Ese adjunto ya va en un mensaje de la conversación.", "failed_precondition")
    async with db.pool.acquire() as con:
        await con.execute("DELETE FROM asistente_adjuntos WHERE id = $1", f["id"])
    if f["archivo"]:
        (config.DIR_ARCHIVOS / f["archivo"]).unlink(missing_ok=True)
    return {"ok": True}


# ───────────── para el encargo ─────────────
async def referencias(ids, usuario_id) -> list:
    """Ids que manda el navegador con el mensaje → referencias para guardar (marcados como usados). Solo los de esa persona."""
    if ids is None:
        return []
    if not isinstance(ids, list) or len(ids) > ADJ.MAX_POR_MENSAJE:
        raise _err(400, "Como mucho %d adjuntos por mensaje." % ADJ.MAX_POR_MENSAJE, "invalid_argument")
    us = [parsear_uuid(str(i)) for i in ids]
    if not all(us):
        raise _err(400, "Adjunto no válido.", "invalid_argument")
    async with db.pool.acquire() as con:
        filas = {f["id"]: f for f in await con.fetch("UPDATE asistente_adjuntos SET usado = true WHERE id = ANY($1::uuid[]) AND usuario_id = $2 RETURNING *",
                                                       us, usuario_id)}
    if len(filas) != len(set(us)):
        raise _err(404, "Algún adjunto ya no existe: quítalo y vuelve a adjuntarlo.", "not_found")
    return [ADJ.referencia(dict(filas[u])) for u in us]


async def para_api(mensajes: list, usuario_id) -> list:
    """Copia de la conversación con cada referencia cambiada por sus bloques de la API. Lo guardado no se toca."""
    ids = {b["id"] for m in mensajes if m["role"] == "user" and isinstance(m["content"], list)
           for b in m["content"] if isinstance(b, dict) and b.get("type") == "adjunto"}
    if not ids:
        return mensajes
    async with db.pool.acquire() as con:
        filas = {str(f["id"]): f for f in await con.fetch("SELECT id, mime, archivo FROM asistente_adjuntos WHERE id = ANY($1::uuid[]) AND usuario_id = $2",
                                                            [parsear_uuid(i) for i in ids if parsear_uuid(i)], usuario_id)}

    def leer(i):
        f = filas.get(i)
        if not f or not f["archivo"]:
            return None, None
        p = config.DIR_ARCHIVOS / f["archivo"]
        return (p.read_bytes(), f["mime"]) if p.is_file() else (None, None)
    out = []
    for m in mensajes:
        c = m["content"]
        if m["role"] == "user" and isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "adjunto" for b in c):
            nuevo = []
            for b in c:
                if isinstance(b, dict) and b.get("type") == "adjunto":
                    nuevo += ADJ.bloques_para_claude(b, *leer(b.get("id")))
                else:
                    nuevo.append(b)
            m = {**m, "content": nuevo}
        out.append(m)
    return out
