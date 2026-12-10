"""Claves (argon2id), sesiones por cookie (acceso + renovación con rotación), auditoría y permisos por proyecto."""
import hashlib
import json
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import HTTPException, Request, Response

from . import config, db

_ph = PasswordHasher()
# Hash de relleno para que «el correo no existe» tarde lo mismo que «la clave no coincide».
_HASH_FALSO = _ph.hash(secrets.token_hex(16))

ROLES_ESCRITURA = ("dueno", "editor")


def hashear_clave(clave: str) -> str:
    return _ph.hash(clave)


def verificar_clave(hash_: str | None, clave: str) -> bool:
    try:
        return _ph.verify(hash_ or _HASH_FALSO, clave) and hash_ is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def _hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


# ───────────────────────── Auditoría ─────────────────────────
def ip_de(request: Request | None) -> str | None:
    if request is None:
        return None
    from .codigos import ip_cliente
    return ip_cliente(request) or (request.client.host if request.client else None)


def _ua(request: Request | None) -> str | None:
    return (request.headers.get("user-agent") or "")[:300] if request is not None else None


async def auditar(con, tipo: str, evento: str, request: Request | None = None, usuario_id=None, actor_id=None, email=None,
                  sesion_id=None, detalle: dict | None = None) -> None:
    """Apunta un evento en `auditoria` (tipo sesion, admin o plataforma). Nunca tokens ni contraseñas; nunca rompe la petición."""
    try:
        await con.execute("INSERT INTO auditoria (tipo, evento, usuario_id, actor_id, email, sesion_id, ip, user_agent, detalle) "
                          "VALUES ($1, $2, $3, $4, $5, $6, $7::inet, $8, $9::jsonb)", tipo, evento, usuario_id, actor_id,
                          email[:254] if email else None, sesion_id, ip_de(request), _ua(request),
                          json.dumps(detalle, ensure_ascii=False, default=str) if detalle else None)
    except Exception:
        logging.getLogger("auditoria").exception("no se pudo apuntar %s/%s", tipo, evento)


# ───────────────────────── Sesiones ─────────────────────────
# Cada inicio de sesión es una fila de `sesiones` (una «familia») con dos tokens en cookies httpOnly, de los que solo se guarda el SHA-256:
# - acceso (mc_acceso): vale ACCESO_HORAS (15 h);
# - renovación (mc_renovar): cuando el acceso caduca, el servidor la canjea sola por un acceso y una renovación nuevos (rotación) y la
#   vieja queda usada. Si alguien presenta una renovación ya usada pasada la gracia (unos segundos, por peticiones a la vez), se revoca
#   la familia entera: alguien copió la cookie.
# La sesión cae tras INACTIVIDAD_HORAS (2 h) sin ninguna petición, o MANTENER_DIAS (7) si la persona eligió «Mantener sesión 7 días».
# La renovación es transparente (la hace el servidor en cualquier petición): el navegador no necesita código para renovar.
COLS_USUARIO = "u.id, u.email, u.nombre, u.es_admin, u.email_verificado, u.dos_pasos, u.rol, u.permisos, u.mantener_sesion"
_VIVA = ("s.revocada IS NULL AND u.suspendido IS NULL AND s.ultimo_uso > now() - CASE WHEN u.mantener_sesion "
         "THEN make_interval(secs => $2::float8 * 86400) ELSE make_interval(secs => $3::float8 * 3600) END")
_SQL_SESION = f"SELECT {COLS_USUARIO}, s.id AS sesion_id, s.ultimo_uso FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.id = $1 AND {_VIVA}"


def _ventana() -> tuple[float, float]:
    return config.MANTENER_DIAS, config.INACTIVIDAD_HORAS


async def _emitir(con, sesion_id) -> tuple[str, str]:
    acceso, renovar = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    ahora = datetime.now(timezone.utc)
    await con.execute("INSERT INTO sesion_tokens (hash, sesion_id, tipo, expira) VALUES ($1, $3, 'acceso', $4), ($2, $3, 'renovacion', $5)",
                      _hash_token(acceso), _hash_token(renovar), sesion_id, ahora + timedelta(hours=config.ACCESO_HORAS),
                      ahora + timedelta(days=max(config.MANTENER_DIAS, config.INACTIVIDAD_HORAS / 24) + 1))
    return acceso, renovar


def poner_cookies(respuesta: Response, acceso: str, renovar: str) -> None:
    respuesta.set_cookie(config.COOKIE_ACCESO, acceso, max_age=int(config.ACCESO_HORAS * 3600) + 60, httponly=True,
                         secure=config.COOKIE_SEGURA, samesite="lax", path="/")
    # la cookie de renovación vive lo máximo posible; la inactividad la controla el servidor (sesiones.ultimo_uso)
    respuesta.set_cookie(config.COOKIE_RENOVAR, renovar, max_age=int(max(config.MANTENER_DIAS * 86400, config.INACTIVIDAD_HORAS * 3600)) + 60,
                         httponly=True, secure=config.COOKIE_SEGURA, samesite="lax", path="/")


def borrar_cookies(respuesta: Response) -> None:
    for c in (config.COOKIE_ACCESO, config.COOKIE_RENOVAR, config.COOKIE_SESION):
        respuesta.delete_cookie(c, path="/")


async def crear_sesion(respuesta: Response, request: Request, usuario_id) -> None:
    async with db.pool.acquire() as con:
        sid = await con.fetchval("INSERT INTO sesiones (usuario_id, user_agent, ip) VALUES ($1, $2, $3::inet) RETURNING id",
                                 usuario_id, _ua(request), ip_de(request))
        acceso, renovar = await _emitir(con, sid)
        await con.execute("UPDATE usuarios SET ultimo_acceso = now() WHERE id = $1", usuario_id)
        await asegurar_admin(con)
        await auditar(con, "sesion", "entrar_ok", request, usuario_id=usuario_id, sesion_id=sid)
        # limpieza perezosa: tokens caducados, sesiones revocadas o dormidas hace tiempo, auditoría de más de un año
        await con.execute("DELETE FROM sesion_tokens WHERE expira < now()")
        await con.execute("DELETE FROM sesiones WHERE (revocada IS NOT NULL AND revocada < now() - interval '30 days') "
                          "OR ultimo_uso < now() - make_interval(secs => $1::float8 * 86400) - interval '1 day'", config.MANTENER_DIAS)
        await con.execute("DELETE FROM auditoria WHERE creado < now() - interval '400 days'")
    poner_cookies(respuesta, acceso, renovar)


async def revocar_sesiones(con, usuario_id, motivo: str, request: Request | None = None, excepto=None, sesion_id=None, actor_id=None) -> int:
    """Revoca sesiones de alguien (todas, todas menos `excepto`, o solo `sesion_id`) y lo apunta. Devuelve cuántas."""
    filas = await con.fetch("UPDATE sesiones SET revocada = now(), motivo = $2 WHERE usuario_id = $1 AND revocada IS NULL "
                            "AND ($3::uuid IS NULL OR id <> $3) AND ($4::uuid IS NULL OR id = $4) RETURNING id",
                            usuario_id, motivo, excepto, sesion_id)
    if filas:
        await con.execute("DELETE FROM sesion_tokens WHERE sesion_id = ANY($1::uuid[]) AND tipo = 'acceso'", [f["id"] for f in filas])
        await auditar(con, "sesion", "revocar", request, usuario_id=usuario_id, actor_id=actor_id,
                      sesion_id=filas[0]["id"] if len(filas) == 1 else None, detalle={"motivo": motivo, "sesiones": len(filas)})
    return len(filas)


async def sesion_actual(request: Request):
    """Id de la sesión de esta petición (por el acceso o, si no, por la renovación), o None."""
    if getattr(request.state, "sesion_id", None):
        return request.state.sesion_id
    async with db.pool.acquire() as con:
        for c in (config.COOKIE_ACCESO, config.COOKIE_RENOVAR):
            t = request.cookies.get(c)
            if t:
                sid = await con.fetchval("SELECT sesion_id FROM sesion_tokens WHERE hash = $1", _hash_token(t))
                if sid:
                    return sid
    return None


async def cerrar_sesion(respuesta: Response, request: Request) -> None:
    sid = await sesion_actual(request)
    if sid:
        async with db.pool.acquire() as con:
            uid = await con.fetchval("UPDATE sesiones SET revocada = now(), motivo = 'salir' WHERE id = $1 AND revocada IS NULL RETURNING usuario_id", sid)
            await con.execute("DELETE FROM sesion_tokens WHERE sesion_id = $1 AND tipo = 'acceso'", sid)
            if uid:
                await auditar(con, "sesion", "salir", request, usuario_id=uid, sesion_id=sid)
    borrar_cookies(respuesta)


async def _por_acceso(con, token: str):
    return await con.fetchrow(f"SELECT {COLS_USUARIO}, s.id AS sesion_id, s.ultimo_uso FROM sesion_tokens t JOIN sesiones s ON s.id = t.sesion_id "
                              f"JOIN usuarios u ON u.id = s.usuario_id WHERE t.hash = $1 AND t.tipo = 'acceso' AND t.expira > now() AND {_VIVA}",
                              _hash_token(token), *_ventana())


async def _renovar(con, request: Request, token: str):
    """Canjea la renovación: (usuario, tokens nuevos); (usuario, None) dentro de la gracia; (None, None) si no vale."""
    h = _hash_token(token)
    async with con.transaction():
        fila = await con.fetchrow("UPDATE sesion_tokens SET usado = now() WHERE hash = $1 AND tipo = 'renovacion' AND usado IS NULL "
                                  "AND expira > now() RETURNING sesion_id", h)
        if fila is None:
            viejo = await con.fetchrow("SELECT t.sesion_id, t.usado, s.usuario_id, s.revocada FROM sesion_tokens t JOIN sesiones s ON s.id = t.sesion_id "
                                       "WHERE t.hash = $1 AND t.tipo = 'renovacion'", h)
            if viejo is None or viejo["usado"] is None or viejo["revocada"] is not None:
                return None, None
            if (datetime.now(timezone.utc) - viejo["usado"]).total_seconds() <= config.GRACIA_RENOVAR_S:
                return await con.fetchrow(_SQL_SESION, viejo["sesion_id"], *_ventana()), None
            # reuso de una renovación ya canjeada: alguien tiene una copia → fuera toda la familia
            await auditar(con, "sesion", "reuso_renovacion", request, usuario_id=viejo["usuario_id"], sesion_id=viejo["sesion_id"])
            await revocar_sesiones(con, viejo["usuario_id"], "reuso", request, sesion_id=viejo["sesion_id"])
            return None, None
        u = await con.fetchrow(_SQL_SESION, fila["sesion_id"], *_ventana())
        if u is None:
            return None, None
        # el acceso viejo deja de valer; las renovaciones usadas se quedan hasta caducar (así se reconoce un reuso)
        await con.execute("DELETE FROM sesion_tokens WHERE sesion_id = $1 AND tipo = 'acceso'", fila["sesion_id"])
        nuevos = await _emitir(con, fila["sesion_id"])
        await auditar(con, "sesion", "renovar", request, usuario_id=u["id"], sesion_id=fila["sesion_id"])
        return u, nuevos


async def asegurar_admin(con) -> None:
    """Los correos de OO_ADMINS son siempre administradores; si aun así no hay ninguno, lo es el usuario más antiguo.
    `es_admin` se mantiene igual a `rol = 'admin'` (hay código que mira es_admin)."""
    if config.ADMINS:
        await con.execute("UPDATE usuarios SET es_admin = true, rol = 'admin' WHERE lower(email) = ANY($1::text[]) AND rol <> 'admin'", list(config.ADMINS))
    await con.execute("UPDATE usuarios SET es_admin = true, rol = 'admin' WHERE id = (SELECT id FROM usuarios WHERE suspendido IS NULL ORDER BY creado LIMIT 1) "
                      "AND NOT EXISTS (SELECT 1 FROM usuarios WHERE rol = 'admin' AND suspendido IS NULL)")


async def usuario_opcional(request: Request):
    """Usuario de la sesión (o de un token de acceso personal), o None. Si el acceso caducó y la renovación vale, rota los tokens y deja
    las cookies nuevas en request.state.cookies_nuevas (las pone el middleware de main.py en la respuesta)."""
    if hasattr(request.state, "usuario"):
        return request.state.usuario
    usuario = None
    request.state.con_token = False
    acceso, renovar = request.cookies.get(config.COOKIE_ACCESO), request.cookies.get(config.COOKIE_RENOVAR)
    if request.scope["path"].startswith("/mcp/"):
        acceso = renovar = None      # el MCP solo entra con token: los permisos se miran del dueño del token, no de la cookie
    if acceso or renovar:
        async with db.pool.acquire() as con:
            if acceso:
                usuario = await _por_acceso(con, acceso)
            if usuario is None and renovar:
                usuario, nuevos = await _renovar(con, request, renovar)
                if nuevos:
                    request.state.cookies_nuevas = nuevos
            if usuario is not None:
                request.state.sesion_id = usuario["sesion_id"]
                if (datetime.now(timezone.utc) - usuario["ultimo_uso"]).total_seconds() > min(60, config.INACTIVIDAD_HORAS * 900):  # actividad, ≤ 1/min
                    await con.execute("UPDATE sesiones SET ultimo_uso = now() WHERE id = $1", usuario["sesion_id"])
            else:
                request.state.cookies_borrar = True
    else:
        # Token de acceso personal (MCP, scripts): «Authorization: Bearer mc_…» (tokens_api, 007_mcp_biblioteca.sql)
        cab = request.headers.get("authorization", "")
        if cab[:7].lower() == "bearer " and cab[7:].strip().startswith("mc_"):
            usuario = await usuario_de_token(cab[7:].strip())
            request.state.con_token = usuario is not None
        elif cab[:7].lower() == "bearer " and cab[7:].strip().startswith("mco_") and request.scope["path"].startswith("/mcp/"):
            from .oauth import usuario_de_acceso     # token OAuth: solo vale para el MCP (su recurso), no para la API REST
            usuario = await usuario_de_acceso(cab[7:].strip())
            request.state.con_token = usuario is not None
    request.state.usuario = usuario
    return usuario


PREFIJO_TOKEN = "mc_"


def nuevo_token_api() -> tuple[str, bytes, str]:
    """(token completo, hash para guardar, prefijo visible)."""
    t = PREFIJO_TOKEN + secrets.token_urlsafe(32)
    return t, _hash_token(t), t[:10]


async def usuario_de_token(token: str):
    """Usuario de un token de acceso personal vigente (cuenta no suspendida), o None. Apunta el último uso (como mucho una vez por minuto)."""
    async with db.pool.acquire() as con:
        fila = await con.fetchrow(
            f"SELECT t.id AS token_id, t.publicar AS token_publicar, {COLS_USUARIO} FROM tokens_api t "
            "JOIN usuarios u ON u.id = t.usuario_id WHERE t.hash = $1 AND t.revocado IS NULL AND u.suspendido IS NULL", _hash_token(token))
        if fila:
            await con.execute("UPDATE tokens_api SET ultimo_uso = now() WHERE id = $1 AND (ultimo_uso IS NULL OR ultimo_uso < now() - interval '1 minute')",
                              fila["token_id"])
    return fila


def verificado(usuario) -> bool:
    """Sin correo configurado no se puede verificar nada, así que todos cuentan como verificados."""
    return usuario["email_verificado"] is not None or not config.CORREO_ACTIVO


async def usuario_sesion(request: Request):
    """Cualquier sesión válida, aunque el correo no esté verificado (para verificarlo, salir o ver «yo»)."""
    usuario = await usuario_opcional(request)
    if usuario is None:
        raise HTTPException(401, {"error": "Tienes que entrar con tu cuenta.", "code": "unauthenticated"})
    return usuario


async def usuario_actual(request: Request):
    """Sesión válida y correo verificado: lo que exige casi toda la API."""
    usuario = await usuario_sesion(request)
    if not verificado(usuario):
        raise HTTPException(403, {"error": "Verifica tu correo para continuar.", "code": "email_no_verificado"})
    return usuario


async def usuario_admin(request: Request):
    usuario = await usuario_actual(request)
    if usuario["rol"] != "admin":
        raise HTTPException(403, {"error": "Solo el administrador puede hacer esto.", "code": "permission_denied"})
    return usuario


def parsear_uuid(valor) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(valor))
    except (ValueError, TypeError):
        return None


async def rol_en(proyecto_id, usuario_id) -> str | None:
    async with db.pool.acquire() as con:
        return await con.fetchval(
            "SELECT m.rol FROM miembros m JOIN proyectos p ON p.id = m.proyecto_id "
            "WHERE m.proyecto_id = $1 AND m.usuario_id = $2 AND p.archivado IS NULL AND (m.expira IS NULL OR m.expira > now())",
            proyecto_id, usuario_id)  # un acceso con plazo vencido ya no cuenta


async def exigir_rol(proyecto_id, usuario, escritura=False) -> str:
    """Rol del usuario en el proyecto. 404 si no es miembro (no se revela que el proyecto existe), 403 si solo puede leer.
    Quien tiene «Mapas: ver» en la plataforma (p. ej. el rol lector) solo puede ver, aunque en el mapa sea editor."""
    from . import permisos
    pid = parsear_uuid(proyecto_id)
    rol = await rol_en(pid, usuario["id"]) if pid else None
    if rol is None:
        raise HTTPException(404, {"error": "Ese proyecto no existe o no tienes acceso.", "code": "not_found"})
    if rol in ROLES_ESCRITURA and not permisos.puede(usuario, "mapas", "editar"):
        rol = "lector"
    if escritura and rol not in ROLES_ESCRITURA:
        raise HTTPException(403, {"error": "Solo puedes ver este proyecto: pide al dueño que te haga editor.", "code": "permission_denied"})
    return rol
