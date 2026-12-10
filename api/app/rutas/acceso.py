"""«Pedir acceso» desde la portada (la plataforma es por invitación) y su lista en Administración → Solicitudes.

- POST /api/acceso es pública: guarda nombre, correo y un mensaje corto. Contesta siempre lo mismo (no dice si el correo ya tiene
  cuenta), un campo trampa frena a los robots, y hay un tope por correo y por IP. Si hay correo, avisa a los administradores.
- /api/admin/solicitudes: lista y cambiar el estado (pendiente, atendida, descartada). Invitar se hace con los enlaces de registro.
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import codigos, config, correo, db
from ..seguridad import auditar, parsear_uuid, usuario_admin

log = logging.getLogger("mapcreator.acceso")
publico = APIRouter(prefix="/api", tags=["acceso"])
admin = APIRouter(prefix="/api/admin", tags=["admin"])
POR_EMAIL_DIA, POR_IP_HORA = 3, 8
LISTO = {"ok": True, "mensaje": "Recibimos tu solicitud. Te escribiremos al correo que dejaste cuando tengas acceso."}


class Solicitud(BaseModel):
    nombre: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    mensaje: str = Field("", max_length=600)
    sitio_web: str = Field("", max_length=200)   # trampa: invisible para las personas; los robots la rellenan


@publico.post("/acceso")
async def pedir_acceso(datos: Solicitud, request: Request):
    if datos.sitio_web.strip():
        return LISTO
    nombre, email, mensaje, ip = datos.nombre.strip(), datos.email.strip().lower(), datos.mensaje.strip(), codigos.ip_cliente(request)
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM solicitudes_acceso WHERE lower(email) = $1 AND creado > now() - interval '1 day'", email)
        m = await con.fetchval("SELECT count(*) FROM solicitudes_acceso WHERE ip = $1::inet AND creado > now() - interval '1 hour'", ip) if ip else 0
        if n >= POR_EMAIL_DIA or m >= POR_IP_HORA:
            raise HTTPException(429, {"error": "Ya recibimos varias solicitudes. Inténtalo más tarde.", "code": "resource_exhausted"})
        if await con.fetchval("SELECT 1 FROM usuarios WHERE lower(email) = $1", email):
            await auditar(con, "plataforma", "acceso_con_cuenta", request, email=email)
            return LISTO   # ya tiene cuenta: la misma respuesta (no se descubre quién está registrado)
        nueva = await con.fetchval(
            "INSERT INTO solicitudes_acceso (nombre, email, mensaje, ip) VALUES ($1, $2, $3, $4::inet) "
            "ON CONFLICT (lower(email)) WHERE estado = 'pendiente' DO UPDATE SET nombre = EXCLUDED.nombre, mensaje = EXCLUDED.mensaje, "
            "creado = now() RETURNING (xmax = 0)", nombre, email, mensaje, ip)
        await auditar(con, "plataforma", "acceso_pedido", request, email=email)
        admins = [r["email"] for r in await con.fetch("SELECT email FROM usuarios WHERE (rol = 'admin' OR es_admin) AND suspendido IS NULL")]
    if nueva and config.CORREO_ACTIVO:
        url = correo.url_base(request) + "/app#admin?pestana=solicitudes"
        for a in sorted(set(admins) | config.ADMINS):
            await correo.enviar(a, *correo.aviso_solicitud_acceso(nombre, email, mensaje, url))
    return LISTO


@admin.get("/solicitudes")
async def solicitudes(estado: str = "", _usuario=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        filas = await con.fetch(
            "SELECT s.id, s.nombre, s.email, s.mensaje, s.estado, s.creado, s.atendida, u.nombre AS atendida_por "
            "FROM solicitudes_acceso s LEFT JOIN usuarios u ON u.id = s.atendida_por "
            "WHERE ($1 = '' OR s.estado = $1) ORDER BY s.estado = 'pendiente' DESC, s.creado DESC LIMIT 300", estado)
        pendientes = await con.fetchval("SELECT count(*) FROM solicitudes_acceso WHERE estado = 'pendiente'")
    return {"pendientes": pendientes, "solicitudes": [
        {**dict(f), "id": str(f["id"]), "creado": f["creado"].isoformat(), "atendida": f["atendida"].isoformat() if f["atendida"] else None}
        for f in filas]}


class CambioSolicitud(BaseModel):
    estado: str = Field(pattern=r"^(pendiente|atendida|descartada)$")


@admin.patch("/solicitudes/{sid}")
async def cambiar_solicitud(sid: str, datos: CambioSolicitud, request: Request, usuario=Depends(usuario_admin)):
    s = parsear_uuid(sid)
    async with db.pool.acquire() as con:
        try:
            fila = await con.fetchrow(
                "UPDATE solicitudes_acceso SET estado = $2, atendida = CASE WHEN $2 = 'pendiente' THEN NULL ELSE now() END, "
                "atendida_por = CASE WHEN $2 = 'pendiente' THEN NULL ELSE $3::uuid END WHERE id = $1 RETURNING email", s, datos.estado, usuario["id"])
        except Exception as e:   # volver a «pendiente» cuando ya hay otra pendiente del mismo correo
            log.info("solicitud %s: %s", sid, e)
            raise HTTPException(409, {"error": "Ya hay otra solicitud pendiente de ese correo.", "code": "conflict"})
        if not fila:
            raise HTTPException(404, {"error": "No existe esa solicitud.", "code": "not_found"})
        await auditar(con, "admin", "solicitud_" + datos.estado, request, actor_id=usuario["id"], email=fila["email"])
    return {"ok": True}
