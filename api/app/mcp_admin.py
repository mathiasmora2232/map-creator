"""MCP de administración y desarrollo en /mcp/admin (docs/mcp/ADMIN.md; encargo en docs/mcp/ENCARGO_ADMIN.md).

Es otro servidor MCP, aparte del normal (/mcp): trae todas las herramientas del normal y además las de administrar el sitio.
- Entrada: tokens de desarrollo `mcadm_…` (tabla tokens_admin, migración 027; solo los crea un admin en Administración → Tokens de
  desarrollo; vencen en ≤ 30 días, se revocan, se pueden limitar por IP y llevan scopes) u OAuth con el scope «admin» (solo cuentas con
  rol admin: oauth_conexiones.admin). Los tokens normales (`mc_`, `mco_` sin admin) no entran, y los `mcadm_` no valen fuera de aquí.
- Si el dueño del token deja de ser admin o se suspende, el token deja de servir (se mira en cada petición).
- Cada herramienta de administración declara su scope (SCOPES). Todas las que escriben aceptan dry_run. Lo que escriben queda en el
  registro de actividad (evento mcp_admin, «vía MCP admin» y el nombre del token). Nunca se devuelven secretos.
- Límite propio de peticiones por minuto y token (`limitar`, lo llama el middleware de main.py; ajuste mcp_admin_limite_min).
"""
import asyncio
import collections
import functools
import hashlib
import inspect
import ipaddress
import json
import secrets
import shutil
import time
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx2 as httpx
from fastapi import HTTPException
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.mcpserver.utilities.types import Image
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations

from . import ajustes, config, correo, db, errores, fallos, novedades, oauth, permisos
from . import mcp_servidor as MS
from .rutas import admin as ADM
from .rutas import invitaciones as INV
from .seguridad import auditar, parsear_uuid, revocar_sesiones

PREFIJO = "mcadm_"
SCOPES = {
    "usuarios": "Ver y cambiar usuarios: rol, permisos, límites de IA, suspender y cerrar sesiones",
    "enlaces": "Enlaces de registro y solicitudes de acceso",
    "tokens": "Ver y revocar tokens y conexiones de los usuarios",
    "config": "Ver la configuración y cambiar los ajustes en caliente",
    "registros": "Registro de actividad y errores recientes",
    "novedades": "Ver las novedades y proponer borradores para el CHANGELOG",
    "mantenimiento": "Miniaturas, consumo, papelera vieja y reindexado",
    "fallos": "Ver los fallos que reporta la gente, cambiar su estado y responder",
}
INICIO = datetime.now(timezone.utc)          # arranque de este proceso (≈ último despliegue)

# IP de la petición en curso (la pone el middleware de main.py): para los tokens limitados por IP
ip_peticion: ContextVar[str | None] = ContextVar("ip_peticion_admin", default=None)


def _h(t: str) -> bytes:
    return hashlib.sha256(t.encode()).digest()


def nuevo_token() -> tuple[str, bytes, str]:
    t = PREFIJO + secrets.token_urlsafe(32)
    return t, _h(t), t[:len(PREFIJO) + 6]


def ip_valida(ip: str | None, redes: list[str]) -> bool:
    if not redes:
        return True
    if not ip:
        return False
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for r in redes:
        try:
            if a in ipaddress.ip_network(r, strict=False):
                return True
        except ValueError:
            continue
    return False


def limpiar_ips(ips: list[str] | None) -> list[str]:
    out = []
    for r in ips or []:
        r = str(r).strip()
        if not r:
            continue
        try:
            out.append(str(ipaddress.ip_network(r, strict=False)))
        except ValueError:
            raise ValueError("«%s» no es una IP ni una red (CIDR) válida." % r) from None
    return out[:20]


# ───────────── límite de peticiones (por token, en memoria de cada proceso) ─────────────
_ventanas: dict[bytes, collections.deque] = {}


def limitar(autorizacion: str) -> bool:
    """True si la petición entra. Clave: el hash del token (sin token, el SDK contesta 401 igual)."""
    t = autorizacion[7:].strip() if autorizacion[:7].lower() == "bearer " else ""
    if not t:
        return True
    clave = _h(t)[:16]
    ahora = time.monotonic()
    v = _ventanas.setdefault(clave, collections.deque())
    while v and ahora - v[0] > 60:
        v.popleft()
    if len(v) >= max(1, int(config.MCP_ADMIN_LIMITE_MIN)):
        return False
    v.append(ahora)
    if len(_ventanas) > 5000:                     # no crece sin fin con tokens basura
        for k in [k for k, d in _ventanas.items() if not d or ahora - d[-1] > 60]:
            _ventanas.pop(k, None)
    return True


# ───────────── verificación del token ─────────────

async def token_admin(token: str) -> dict | None:
    """{usuario_id, nombre, scopes, token_id} de un token vigente cuyo dueño sigue siendo admin y no está suspendido; None si no vale."""
    if token.startswith(PREFIJO):
        async with db.pool.acquire() as con:
            f = await con.fetchrow("SELECT t.id, t.usuario_id, t.nombre, t.scopes, t.ips, t.ultimo_uso FROM tokens_admin t JOIN usuarios u ON u.id = t.usuario_id "
                                   "WHERE t.hash = $1 AND t.revocado IS NULL AND t.vence > now() AND u.rol = 'admin' AND u.suspendido IS NULL", _h(token))
            if not f or not ip_valida(ip_peticion.get(), list(f["ips"] or [])):
                return None
            if f["ultimo_uso"] is None or datetime.now(timezone.utc) - f["ultimo_uso"] > timedelta(minutes=1):
                await con.execute("UPDATE tokens_admin SET ultimo_uso = now(), ultima_ip = $2 WHERE id = $1", f["id"], ip_peticion.get())
        return {"usuario_id": str(f["usuario_id"]), "nombre": f["nombre"], "scopes": list(f["scopes"]), "token_id": str(f["id"])}
    if token.startswith(oauth.PRE_ACCESO):
        f = await oauth.usuario_de_acceso(token)
        if not f or not f["conexion_admin"] or permisos.rol_de(f) != "admin":
            return None
        return {"usuario_id": str(f["id"]), "nombre": "OAuth: " + str(f["app"])[:50], "scopes": list(SCOPES), "token_id": "oauth:" + str(f["conexion_id"])}
    return None


class Verificador:
    async def verify_token(self, token: str) -> AccessToken | None:
        d = await token_admin(token)
        if not d:
            return None
        return AccessToken(token=token, client_id="map-creator-admin", scopes=[oauth.SCOPE_ADMIN], subject=d["usuario_id"],
                           claims={"admin": True, "token": d["nombre"], "scopes": d["scopes"], "token_id": d["token_id"], "publicar": False})


INSTRUCCIONES = """MCP de ADMINISTRACIÓN de Map Creator. Además de todas las herramientas del MCP normal (mapas, assets, piezas, juegos…),
tiene las de administrar el sitio: usuarios, enlaces de registro y solicitudes de acceso, tokens, registro de actividad y errores,
configuración, estado del servidor, novedades, mantenimiento y los fallos que reporta la gente (listar_fallos, ver_fallo, cambiar_fallo:
para tomar uno, en_arreglo; al terminar, arreglado con una respuesta clara para su autor). Cada token tiene scopes: una herramienta
fuera de ellos da error.

Reglas: prueba primero con dry_run=true todo lo que escribe y cuéntale a la persona qué va a pasar; no cambies nada que no te hayan pedido.
Todo queda en el registro de actividad con el nombre del token. Nunca verás contraseñas, hashes ni tokens completos: no los pidas.
No se puede quitar al último administrador ni cambiar el rol, los permisos o la suspensión del dueño del token. Las novedades no se
publican desde aquí: proponer_novedad da el borrador para la sección «Sin publicar» del CHANGELOG, que se publica con el flujo de versiones.

""" + MS.INSTRUCCIONES

mcp = MCPServer("Map Creator (administración)", title="Map Creator (administración)", instructions=INSTRUCCIONES,
                website_url=config.URL_PUBLICA or None, version="1.0", token_verifier=Verificador(),
                tools=list(MS.mcp._tool_manager.list_tools()),       # todas las del MCP normal
                auth=AuthSettings(issuer_url=config.URL_PUBLICA or "https://map-creator.invalid",
                                  resource_server_url=config.URL_PUBLICA + "/mcp/admin" if config.URL_PUBLICA else None,
                                  required_scopes=[], validate_token_resource=False))
NORMALES = frozenset(t.name for t in MS.mcp._tool_manager.list_tools())
PERMISOS_ADMIN: dict[str, str | None] = {}           # herramienta → scope (None: cualquier token de administración)


# ───────────── envoltorio de las herramientas de administración ─────────────

async def _actor(scope: str | None):
    """(usuario, claims) de la llamada. El dueño tiene que seguir siendo admin; el token, tener el scope."""
    t = get_access_token()
    if t is None or not (t.claims or {}).get("admin"):
        raise ToolError("Esta herramienta solo funciona con un token de administración.")
    async with db.pool.acquire() as con:
        u = await con.fetchrow("SELECT id, email, nombre, es_admin, rol, permisos FROM usuarios WHERE id = $1 AND suspendido IS NULL AND rol = 'admin'",
                               parsear_uuid(t.subject))
    if not u:
        raise ToolError("El dueño del token ya no es administrador o está suspendido.")
    if scope and scope not in (t.claims.get("scopes") or []):
        raise ToolError("Este token no tiene el scope «%s» (%s). Crea uno con ese scope en Administración → Tokens de desarrollo." % (scope, SCOPES[scope]))
    return dict(u, es_admin=True), t.claims


def _resumen_args(vals: dict) -> dict:
    out = {}
    for k, v in vals.items():
        if k in ("dry_run",) or v is None:
            continue
        s = json.dumps(v, default=str, ensure_ascii=False)
        out[k] = v if len(s) <= 200 else s[:200] + "…"
    return out


def herramienta(scope: str | None, escribe: bool = False, **opciones):
    """@mcp.tool con el scope del token, errores claros y, si escribe de verdad, una línea en el registro de actividad."""
    def decorar(f):
        nombre = f.__name__
        if nombre in NORMALES:
            raise RuntimeError("%s ya existe en el MCP normal" % nombre)
        PERMISOS_ADMIN[nombre] = scope
        firma = inspect.signature(f)
        if escribe and "dry_run" not in firma.parameters:
            raise RuntimeError("%s escribe y no acepta dry_run" % nombre)
        if not escribe:
            opciones.setdefault("annotations", ToolAnnotations(read_only_hint=True))

        @functools.wraps(f)
        async def envuelta(*a, **k):
            u, claims = await _actor(scope)
            try:
                args = firma.bind(*a, **k)
                args.apply_defaults()
                vals = dict(args.arguments)
            except TypeError:
                vals = dict(k)
            tok = _actual.set((u, claims))
            try:
                r = await f(*a, **k)
            except HTTPException as e:
                raise ToolError(MS._msg(e)) from None
            except ValueError as e:
                raise ToolError(str(e)) from None
            finally:
                _actual.reset(tok)
            if escribe and not vals.get("dry_run"):
                async with db.pool.acquire() as con:
                    await auditar(con, "admin", "mcp_admin", usuario_id=(r or {}).get("_usuario_id") if isinstance(r, dict) else None,
                                  actor_id=u["id"], detalle={"herramienta": nombre, "via": "mcp_admin", "token": str(claims.get("token") or "")[:60],
                                                             "args": _resumen_args(vals)})
            if isinstance(r, dict):
                r.pop("_usuario_id", None)
                if escribe and vals.get("dry_run"):
                    r = {"ensayo": True, "no_se_guardo_nada": True, **r}
            return MS._limpiar_numeros(r)
        return mcp.tool(**opciones)(envuelta)
    return decorar


_actual: ContextVar[tuple | None] = ContextVar("actor_admin", default=None)


def _yo() -> dict:
    v = _actual.get()
    assert v is not None
    return v[0]


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


async def _uid(con, usuario: str):
    """id del usuario a partir de su id o su correo."""
    u = parsear_uuid(usuario)
    if u is None and "@" in (usuario or ""):
        u = await con.fetchval("SELECT id FROM usuarios WHERE lower(email) = lower($1)", usuario.strip())
    if u is None or not await con.fetchval("SELECT 1 FROM usuarios WHERE id = $1", u):
        raise ToolError("No existe ese usuario (pasa su id o su correo).")
    return u


def _tope_permisos(dados: dict | None) -> None:
    """Un token no da más de lo que tiene su dueño: cada nivel ≤ el del dueño en esa sección."""
    yo = _yo()
    for s, n in (dados or {}).items():
        if n in (None, "") or s not in permisos.SECCIONES or n not in permisos.NIVELES:
            continue
        if permisos.NIVELES.index(n) > permisos.NIVELES.index(permisos.nivel(yo, s)):
            raise ToolError("No puedes dar «%s» en %s: es más de lo que tiene el dueño del token." % (n, permisos.SECCIONES[s][0]))


# ═══════════════ Usuarios ═══════════════

def _ficha_corta(d: dict) -> dict:
    return {k: d.get(k) for k in ("id", "nombre", "email", "rol", "suspendido", "creado", "ultimo_login", "ultimo_acceso", "sesiones_activas",
                                  "proyectos", "llamadas_mes", "tokens_mes", "gasto_mes", "fijo_admin")}


@herramienta("usuarios")
async def listar_usuarios(buscar: str = "", rol: str = "", estado: str = "", limite: int = 100) -> dict:
    """Lista los usuarios con su rol, último login, sesiones activas y consumo de IA del mes. Filtros: buscar (nombre o correo), rol
    (admin, editor, lector) y estado (activos o suspendidos)."""
    cond, args = [], [config.MANTENER_DIAS, config.INACTIVIDAD_HORAS]
    if buscar.strip():
        args.append("%" + buscar.strip().lower()[:100] + "%")
        cond.append(f"(lower(u.nombre) LIKE ${len(args)} OR lower(u.email) LIKE ${len(args)})")
    if rol:
        if rol not in permisos.ROLES:
            raise ToolError("rol: admin, editor o lector.")
        args.append(rol)
        cond.append(f"u.rol = ${len(args)}")
    if estado in ("suspendidos", "activos"):
        cond.append("u.suspendido IS %s NULL" % ("NOT" if estado == "suspendidos" else ""))
    lim = max(1, min(500, limite))
    async with db.pool.acquire() as con:
        filas = await con.fetch(ADM.SQL_USUARIOS + (" WHERE " + " AND ".join(cond) if cond else "") + f" ORDER BY u.creado DESC LIMIT {lim}", *args)
        total = await con.fetchval("SELECT count(*) FROM usuarios")
    return {"total": total, "usuarios": [_ficha_corta(ADM._ficha(r)) for r in filas]}


@herramienta("usuarios")
async def ver_usuario(usuario: str) -> dict:
    """Ficha completa de un usuario (id o correo): rol, permisos efectivos y propios, límites de IA, último login, sesiones activas,
    consumo de IA por mes, tokens y conexiones (sin secretos) y sus últimos eventos."""
    async with db.pool.acquire() as con:
        uid = await _uid(con, usuario)
        tokens = await con.fetch("SELECT id, nombre, prefijo, creado, ultimo_uso, publicar FROM tokens_api WHERE usuario_id = $1 AND revocado IS NULL", uid)
        conex = await con.fetch("SELECT k.id, c.nombre, k.creado, k.ultimo_uso, k.publicar, k.admin FROM oauth_conexiones k JOIN oauth_clientes c "
                                "ON c.id = k.cliente_id WHERE k.usuario_id = $1 AND k.revocado IS NULL", uid)
    d = await ADM.actividad_usuario(str(uid), _admin=_yo())
    d["eventos"] = d["eventos"][:40]
    d["tokens"] = [{"id": str(t["id"]), "nombre": t["nombre"], "prefijo": t["prefijo"], "creado": _iso(t["creado"]), "ultimo_uso": _iso(t["ultimo_uso"]),
                    "publicar": t["publicar"]} for t in tokens]
    d["conexiones"] = [{"id": str(c["id"]), "app": c["nombre"], "creado": _iso(c["creado"]), "ultimo_uso": _iso(c["ultimo_uso"]),
                        "publicar": c["publicar"], "admin": c["admin"]} for c in conex]
    return d


@herramienta("usuarios", escribe=True)
async def editar_usuario(usuario: str, rol: str | None = None, permisos_seccion: dict[str, str | None] | None = None,
                         suspendido: bool | None = None, ia_llamadas_hora: int | None = None, ia_llamadas_dia: int | None = None,
                         ia_tope_mes: float | None = None, ia_tokens_mes: int | None = None, limites_del_servidor: list[str] | None = None,
                         dry_run: bool = False) -> dict:
    """Cambia rol (admin, editor, lector), permisos por sección ({seccion: nivel}, null = como el rol), límites de IA (llamadas por
    hora/día, tope US$ al mes, tokens al mes) o suspende/reactiva. limites_del_servidor: nombres de límites que vuelven al valor del
    servidor. No se puede quitar ni suspender al último administrador, ni tocar el rol, los permisos o la suspensión del dueño del token."""
    yo = _yo()
    datos: dict[str, Any] = {}
    if rol is not None:
        datos["rol"] = rol
    if permisos_seccion is not None:
        _tope_permisos(permisos_seccion)
        datos["permisos"] = permisos_seccion
    if suspendido is not None:
        datos["suspendido"] = suspendido
    for k, v in (("ia_llamadas_hora", ia_llamadas_hora), ("ia_llamadas_dia", ia_llamadas_dia), ("ia_tope_mes", ia_tope_mes), ("ia_tokens_mes", ia_tokens_mes)):
        if v is not None:
            datos[k] = v
    for k in limites_del_servidor or []:
        if k not in ("ia_llamadas_hora", "ia_llamadas_dia", "ia_tope_mes", "ia_tokens_mes"):
            raise ToolError("limites_del_servidor: ia_llamadas_hora, ia_llamadas_dia, ia_tope_mes o ia_tokens_mes.")
        datos[k] = None
    if not datos:
        raise ToolError("No pediste ningún cambio.")
    async with db.pool.acquire() as con:
        uid = await _uid(con, usuario)
    if uid == yo["id"] and ({"rol", "permisos", "suspendido"} & set(datos)):
        raise ToolError("No puedes cambiar el rol, los permisos ni la suspensión del dueño del token desde el MCP.")
    try:
        cambio = ADM.CambioUsuario(**datos)
    except Exception as e:  # noqa: BLE001 — pydantic: el motivo, corto
        raise ToolError("Datos no válidos: %s" % str(e).splitlines()[0]) from None
    r = await ADM.aplicar_cambio_usuario(str(uid), cambio, None, yo, ensayo=dry_run,
                                         detalle_extra={"via": "mcp_admin", "token": str(_actual.get()[1].get("token") or "")[:60]})
    return {"usuario": _ficha_corta(r), "permisos": r.get("permisos"), "cambios": r.get("cambios"), "_usuario_id": str(uid),
            **({"detalle": r.get("detalle")} if dry_run else {})}


@herramienta("usuarios", escribe=True)
async def cerrar_sesiones_usuario(usuario: str, dry_run: bool = False) -> dict:
    """Cierra todas las sesiones del navegador de un usuario (id o correo). No toca sus tokens ni conexiones (revocar_token)."""
    async with db.pool.acquire() as con:
        uid = await _uid(con, usuario)
        if dry_run:
            n = await con.fetchval("SELECT count(*) FROM sesiones WHERE usuario_id = $1 AND revocada IS NULL", uid)
            return {"se_cerrarian": n, "_usuario_id": str(uid)}
        n = await revocar_sesiones(con, uid, "admin", None, actor_id=_yo()["id"])
    return {"ok": True, "cerradas": n, "_usuario_id": str(uid)}


# ═══════════════ Enlaces de registro y solicitudes ═══════════════

def _enlace(d: dict) -> dict:
    """Ficha de un enlace sin el token (el enlace completo solo se da al crearlo)."""
    return {k: v for k, v in d.items() if k not in ("token", "ruta", "token_cifrado")}


async def _enlace_registro(con, enlace: str):
    i = parsear_uuid(enlace)
    f = await con.fetchrow("SELECT id, proyecto_id FROM invitaciones WHERE id = $1", i) if i else None
    if not f or f["proyecto_id"] is not None:
        raise ToolError("No existe ese enlace de registro.")
    return i


@herramienta("enlaces")
async def listar_enlaces_registro(estado: str = "") -> dict:
    """Enlaces de registro (invitaciones a crear cuenta) con su estado (activa, caducada, agotada, revocada), rol y permisos que dan,
    usos y quién los usó. No devuelve el enlace en sí (solo al crearlo)."""
    filas = await INV.listar_de_registro(usuario=_yo())
    if estado:
        filas = [f for f in filas if f.get("estado") == estado]
    return {"enlaces": [_enlace(f) for f in filas]}


def _enlace_url(ruta: str) -> str:
    return (config.URL_PUBLICA or MS.origen_peticion.get() or "") + ruta


async def _crear_enlace(rol: str, permisos_seccion: dict | None, usos: int | None, dias: int | None, nota: str, email: str | None) -> dict:
    yo = _yo()
    ficha = await INV._crear(yo, None, None, dias, 1 if email else usos, nota or (email or ""), cuenta_rol=rol,
                             cuenta_permisos=INV._permisos_validos(permisos_seccion))
    ficha["enlace"] = _enlace_url(ficha["ruta"])
    if email:
        d = None
        if ficha.get("expira"):
            d = max(1, round((datetime.fromisoformat(ficha["expira"]) - datetime.now(timezone.utc)).total_seconds() / 86400))
        ficha["enviado"] = await correo.enviar(email, *correo.invitacion(yo["nombre"], None, None, ficha["enlace"], d))
    return ficha


def _validar_enlace(rol: str, permisos_seccion: dict | None, usos: int | None, dias: int | None, email: str | None) -> str | None:
    if rol not in ("editor", "lector"):
        raise ToolError("rol: editor o lector (un enlace nunca crea administradores).")
    if usos is not None and not 1 <= usos <= 1000:
        raise ToolError("usos: de 1 a 1000 (o nada = sin límite).")
    if dias is not None and not 1 <= dias <= 365:
        raise ToolError("dias: de 1 a 365 (o nada = no caduca).")
    INV._permisos_validos(permisos_seccion)
    _tope_permisos(permisos_seccion)
    if email:
        email = INV._email_valido(email)
        if not config.CORREO_ACTIVO:
            raise ToolError("Este servidor no tiene el correo configurado: crea el enlace sin email y compártelo tú.")
    return email


@herramienta("enlaces", escribe=True)
async def crear_enlace_registro(rol: str = "editor", permisos_seccion: dict[str, str | None] | None = None, usos: int | None = 1,
                                dias: int | None = 7, nota: str = "", email: str | None = None, dry_run: bool = False) -> dict:
    """Crea un enlace para registrarse con el rol (editor o lector) y los permisos por sección que tendrá la cuenta, cuántos usos y
    cuántos días dura. Con email (y correo configurado) se lo envía y vale 1 uso. Devuelve el enlace una vez."""
    email = _validar_enlace(rol, permisos_seccion, usos, dias, email)
    if dry_run:
        return {"se_crearia": {"rol": rol, "permisos": INV._permisos_validos(permisos_seccion), "usos": 1 if email else usos, "dias": dias,
                               "nota": nota, "se_enviaria_a": email}}
    f = await _crear_enlace(rol, permisos_seccion, usos, dias, nota[:120], email)
    return {"enlace": f["enlace"], "id": f["id"], "estado": f["estado"], "expira": f.get("expira"), "usos_max": f.get("usos_max"),
            "rol": f.get("cuenta_rol"), "permisos": f.get("cuenta_permisos"), **({"enviado": f["enviado"]} if "enviado" in f else {})}


@herramienta("enlaces", escribe=True)
async def editar_enlace_registro(enlace: str, dias: int | None = None, sin_caducidad: bool = False, mas_usos: int | None = None,
                                 sin_limite: bool = False, reactivar: bool = False, nota: str | None = None, rol: str | None = None,
                                 permisos_seccion: dict[str, str | None] | None = None, dry_run: bool = False) -> dict:
    """Cambia un enlace de registro: alarga N días (dias), sin caducidad, suma usos (mas_usos), sin límite de usos, reactiva uno revocado,
    nota, rol (editor o lector) o permisos de la cuenta (sustituyen a los anteriores)."""
    if rol is not None and rol not in ("editor", "lector"):
        raise ToolError("rol: editor o lector.")
    if permisos_seccion is not None:
        INV._permisos_validos(permisos_seccion)
        _tope_permisos(permisos_seccion)
    async with db.pool.acquire() as con:
        i = await _enlace_registro(con, enlace)
    try:
        cambio = INV.CambioInvitacion(dias=dias, sin_caducidad=sin_caducidad, mas_usos=mas_usos, sin_limite=sin_limite, reactivar=reactivar,
                                      nota=nota, cuenta_rol=rol, cuenta_permisos=permisos_seccion)
    except Exception as e:  # noqa: BLE001
        raise ToolError("Datos no válidos: %s" % str(e).splitlines()[0]) from None
    pedidos = {k: v for k, v in cambio.model_dump().items() if v not in (None, False)}
    if not pedidos:
        raise ToolError("No pediste ningún cambio.")
    if dry_run:
        return {"cambiaria": pedidos, "enlace": str(i)}
    return {"enlace": _enlace(await INV.cambiar(str(i), cambio, usuario=_yo()))}


@herramienta("enlaces", escribe=True)
async def revocar_enlace_registro(enlace: str, dry_run: bool = False) -> dict:
    """Revoca un enlace de registro: deja de servir al momento (editar_enlace_registro(reactivar=true) lo vuelve a activar)."""
    async with db.pool.acquire() as con:
        i = await _enlace_registro(con, enlace)
    if dry_run:
        return {"se_revocaria": str(i)}
    await INV.revocar(str(i), usuario=_yo())
    return {"ok": True, "revocado": str(i)}


@herramienta("enlaces")
async def listar_solicitudes_acceso(estado: str = "pendiente") -> dict:
    """Solicitudes de «Pedir acceso» de la portada: pendiente, atendida, descartada o vacío para todas."""
    if estado not in ("", "pendiente", "atendida", "descartada"):
        raise ToolError("estado: pendiente, atendida, descartada o vacío.")
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT s.id, s.nombre, s.email, s.mensaje, s.estado, s.creado, s.atendida, u.nombre AS atendida_por "
                                "FROM solicitudes_acceso s LEFT JOIN usuarios u ON u.id = s.atendida_por WHERE ($1 = '' OR s.estado = $1) "
                                "ORDER BY s.creado DESC LIMIT 300", estado)
        pendientes = await con.fetchval("SELECT count(*) FROM solicitudes_acceso WHERE estado = 'pendiente'")
    return {"pendientes": pendientes, "solicitudes": [{**dict(f), "id": str(f["id"]), "creado": _iso(f["creado"]), "atendida": _iso(f["atendida"])}
                                                       for f in filas]}


async def _solicitud(con, solicitud: str):
    s = parsear_uuid(solicitud)
    f = await con.fetchrow("SELECT id, nombre, email, estado FROM solicitudes_acceso WHERE id = $1", s) if s else None
    if not f:
        raise ToolError("No existe esa solicitud.")
    return f


@herramienta("enlaces", escribe=True)
async def aceptar_solicitud_acceso(solicitud: str, rol: str = "editor", permisos_seccion: dict[str, str | None] | None = None,
                                   dias: int = 7, enviar_correo: bool = True, dry_run: bool = False) -> dict:
    """Acepta una solicitud de acceso: crea un enlace de registro de 1 uso con ese rol y permisos, se lo envía por correo (si el servidor
    tiene correo y enviar_correo) y la marca como atendida. Devuelve el enlace para compartirlo si no se envió."""
    yo = _yo()
    async with db.pool.acquire() as con:
        f = await _solicitud(con, solicitud)
    if f["estado"] != "pendiente":
        raise ToolError("Esa solicitud ya está %s." % f["estado"])
    email = f["email"] if enviar_correo and config.CORREO_ACTIVO else None
    _validar_enlace(rol, permisos_seccion, 1, dias, email)
    if dry_run:
        return {"se_crearia_enlace": {"rol": rol, "permisos": INV._permisos_validos(permisos_seccion), "usos": 1, "dias": dias},
                "se_enviaria_a": email, "solicitud": "atendida"}
    ficha = await _crear_enlace(rol, permisos_seccion, 1, dias, "Solicitud de " + f["nombre"][:80], email)
    async with db.pool.acquire() as con:
        await con.execute("UPDATE solicitudes_acceso SET estado = 'atendida', atendida = now(), atendida_por = $2 WHERE id = $1", f["id"], yo["id"])
        await auditar(con, "admin", "solicitud_atendida", None, actor_id=yo["id"], email=f["email"], detalle={"via": "mcp_admin"})
    return {"ok": True, "enlace": ficha["enlace"], "enviado": ficha.get("enviado", False), "estado": "atendida"}


@herramienta("enlaces", escribe=True)
async def rechazar_solicitud_acceso(solicitud: str, dry_run: bool = False) -> dict:
    """Descarta una solicitud de acceso (no se avisa a la persona)."""
    yo = _yo()
    async with db.pool.acquire() as con:
        f = await _solicitud(con, solicitud)
        if f["estado"] == "descartada":
            raise ToolError("Esa solicitud ya está descartada.")
        if dry_run:
            return {"solicitud": str(f["id"]), "pasaria_a": "descartada"}
        await con.execute("UPDATE solicitudes_acceso SET estado = 'descartada', atendida = now(), atendida_por = $2 WHERE id = $1", f["id"], yo["id"])
        await auditar(con, "admin", "solicitud_descartada", None, actor_id=yo["id"], email=f["email"], detalle={"via": "mcp_admin"})
    return {"ok": True, "estado": "descartada"}


# ═══════════════ Tokens ═══════════════

@herramienta("tokens")
async def listar_tokens(usuario: str = "", tipo: str = "", incluir_revocados: bool = False) -> dict:
    """Tokens y conexiones de los usuarios, sin secretos: personales (mc_, Cuenta → Conexiones), oauth (apps conectadas) y desarrollo
    (mcadm_, este MCP). Filtros: usuario (id o correo) y tipo."""
    if tipo not in ("", "personal", "oauth", "desarrollo"):
        raise ToolError("tipo: personal, oauth, desarrollo o vacío.")
    async with db.pool.acquire() as con:
        uid = await _uid(con, usuario) if usuario else None
        viv = "" if incluir_revocados else " AND t.revocado IS NULL"
        out = []
        if tipo in ("", "personal"):
            for f in await con.fetch("SELECT t.id, t.nombre, t.prefijo, t.creado, t.ultimo_uso, t.revocado, t.publicar, u.email FROM tokens_api t "
                                     "JOIN usuarios u ON u.id = t.usuario_id WHERE ($1::uuid IS NULL OR t.usuario_id = $1)" + viv +
                                     " ORDER BY t.creado DESC LIMIT 500", uid):
                out.append({"tipo": "personal", "id": str(f["id"]), "nombre": f["nombre"], "prefijo": f["prefijo"], "usuario": f["email"],
                            "creado": _iso(f["creado"]), "ultimo_uso": _iso(f["ultimo_uso"]), "revocado": _iso(f["revocado"]), "publicar": f["publicar"]})
        if tipo in ("", "oauth"):
            for f in await con.fetch("SELECT t.id, c.nombre, t.creado, t.ultimo_uso, t.revocado, t.publicar, t.admin, u.email FROM oauth_conexiones t "
                                     "JOIN oauth_clientes c ON c.id = t.cliente_id JOIN usuarios u ON u.id = t.usuario_id "
                                     "WHERE ($1::uuid IS NULL OR t.usuario_id = $1)" + viv + " ORDER BY t.creado DESC LIMIT 500", uid):
                out.append({"tipo": "oauth", "id": str(f["id"]), "nombre": f["nombre"], "usuario": f["email"], "creado": _iso(f["creado"]),
                            "ultimo_uso": _iso(f["ultimo_uso"]), "revocado": _iso(f["revocado"]), "publicar": f["publicar"], "admin": f["admin"]})
        if tipo in ("", "desarrollo"):
            for f in await con.fetch("SELECT t.id, t.nombre, t.prefijo, t.scopes, t.ips, t.vence, t.creado, t.ultimo_uso, t.revocado, u.email "
                                     "FROM tokens_admin t JOIN usuarios u ON u.id = t.usuario_id WHERE ($1::uuid IS NULL OR t.usuario_id = $1)" + viv +
                                     " ORDER BY t.creado DESC LIMIT 500", uid):
                out.append({"tipo": "desarrollo", "id": str(f["id"]), "nombre": f["nombre"], "prefijo": f["prefijo"], "usuario": f["email"],
                            "scopes": list(f["scopes"]), "ips": list(f["ips"] or []), "vence": _iso(f["vence"]), "creado": _iso(f["creado"]),
                            "ultimo_uso": _iso(f["ultimo_uso"]), "revocado": _iso(f["revocado"])})
    return {"tokens": out, "nota": "Los tokens nuevos de un usuario los crea él desde su cuenta; los de desarrollo, un admin en Administración."}


@herramienta("tokens", escribe=True)
async def revocar_token(token_id: str, tipo: str = "personal", dry_run: bool = False) -> dict:
    """Revoca un token por su id (de listar_tokens): personal, oauth (corta la conexión de la app) o desarrollo. No se puede deshacer."""
    tabla = {"personal": "tokens_api", "oauth": "oauth_conexiones", "desarrollo": "tokens_admin"}.get(tipo)
    if not tabla:
        raise ToolError("tipo: personal, oauth o desarrollo.")
    i = parsear_uuid(token_id)
    async with db.pool.acquire() as con:
        f = await con.fetchrow(f"SELECT t.usuario_id, t.revocado, u.email FROM {tabla} t JOIN usuarios u ON u.id = t.usuario_id WHERE t.id = $1", i) if i else None
        if not f:
            raise ToolError("No existe ese token (%s)." % tipo)
        if f["revocado"] is not None:
            raise ToolError("Ese token ya estaba revocado.")
        if dry_run:
            return {"se_revocaria": {"tipo": tipo, "id": str(i), "usuario": f["email"]}, "_usuario_id": str(f["usuario_id"])}
        await con.execute(f"UPDATE {tabla} SET revocado = now() WHERE id = $1 AND revocado IS NULL", i)
        if tipo == "oauth":
            await con.execute("DELETE FROM oauth_tokens WHERE conexion_id = $1", i)
    return {"ok": True, "revocado": {"tipo": tipo, "id": str(i), "usuario": f["email"]}, "_usuario_id": str(f["usuario_id"])}


# ═══════════════ Registros ═══════════════

@herramienta("registros")
async def ver_registro_actividad(tipo: str = "", evento: str = "", usuario: str = "", texto: str = "", desde: str = "", hasta: str = "",
                                 limite: int = 100, antes_de: int = 0) -> dict:
    """Registro de actividad filtrable: tipo (sesion, admin, plataforma), evento (p. ej. entrar_ok, mcp_herramienta, mcp_admin), usuario
    (id o correo: lo que hizo o le hicieron), texto (nombre, correo o IP), fechas AAAA-MM-DD y paginación con antes_de (campo «siguiente»)."""
    uid = ""
    if usuario:
        async with db.pool.acquire() as con:
            uid = str(await _uid(con, usuario))
    r = await ADM.auditoria(tipo=tipo, evento=evento, usuario=uid, q=texto, desde=desde, hasta=hasta, limite=max(1, min(500, limite)),
                            antes_de=antes_de, _admin=_yo())
    nombres = {**ADM.EVENTOS_SESION, **permisos.NOMBRES_EVENTOS}
    for e in r["eventos"]:
        e["que"] = nombres.get(e.get("evento"), e.get("evento"))
    return r


@herramienta("registros")
async def ver_errores_recientes(limite: int = 50) -> dict:
    """Errores recientes: los del servidor (este proceso, en memoria desde que arrancó) y los encargos del asistente que acabaron en error
    o se detuvieron por un tope (últimos 7 días)."""
    lim = max(1, min(200, limite))
    async with db.pool.acquire() as con:
        enc = await con.fetch("SELECT e.id, e.estado, e.motivo, e.error, e.pasos, e.gasto, e.modelo, e.creado, e.terminado, u.email FROM asistente_encargos e "
                              "JOIN usuarios u ON u.id = e.usuario_id WHERE (e.estado = 'error' OR e.motivo IN ('tope_pasos', 'tope_gasto')) "
                              "AND e.creado > now() - interval '7 days' ORDER BY e.creado DESC LIMIT $1", lim)
    return {"servidor": errores.recientes(lim), "desde": INICIO.isoformat(),
            "encargos": [{"id": str(f["id"]), "estado": f["estado"], "motivo": f["motivo"], "error": errores.limpiar(f["error"] or "")[:300],
                          "pasos": f["pasos"], "gasto": float(f["gasto"]), "modelo": f["modelo"], "usuario": f["email"], "creado": _iso(f["creado"]),
                          "terminado": _iso(f["terminado"])} for f in enc]}


# ═══════════════ Configuración ═══════════════

@herramienta("config")
async def ver_configuracion() -> dict:
    """Estado de cada ajuste: registro abierto, correo, límites de IA, OAuth y las variables OO_*. Los editables (editar_configuracion)
    dicen si vienen del .env o de la base. Los secretos solo dicen «configurado» o «no configurado»: nunca su valor."""
    return await ajustes.estado()


@herramienta("config", escribe=True)
async def editar_configuracion(cambios: dict[str, Any], dry_run: bool = False) -> dict:
    """Cambia ajustes en caliente (se guardan en la base y pisan el .env): registro_abierto, ia_limite_hora, ia_limite_dia, ia_tope_mes,
    ia_tokens_mes, ia_tope_pasos, ia_tope_gasto, max_proyectos, max_tokens_usuario, mcp_admin_limite_min. Valor null = volver al del
    .env. Lo que vive en el .env (SMTP, claves, URL…) es de solo lectura: se cambia en el panel del servidor y se redespliega."""
    limpio = ajustes.validar(cambios)
    antes = {k: getattr(config, ajustes.EDITABLES[k][0]) for k in limpio}
    if dry_run:
        return {"cambiaria": {k: {"antes": antes[k], "despues": v if v is not None else ajustes._ENV.get(k)} for k, v in limpio.items()}}
    ahora = await ajustes.cambiar(limpio, _yo()["id"])
    return {"ok": True, "cambiado": {k: {"antes": antes[k], "despues": ahora[k]} for k in limpio}}


# ═══════════════ Resumen ═══════════════

def _tam(n: float) -> str:
    for u in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return ("%.1f %s" % (n, u)) if u != "B" else "%d B" % n
        n /= 1024
    return str(n)


@herramienta(None)
async def estado_servidor() -> dict:
    """Resumen del servidor: cifras (usuarios, mapas, assets, IA del mes), salud (base, motor Rust, correo, IA, OAuth), versión y commit,
    espacio en disco, tamaño de la base, arranque del proceso, migraciones recientes y respaldos (si la carpeta está montada)."""
    async with db.pool.acquire() as con:
        c = dict(await con.fetchrow("""
            SELECT (SELECT count(*) FROM usuarios) AS usuarios,
                   (SELECT count(*) FROM usuarios WHERE ultimo_acceso > now() - interval '7 days') AS activos_7d,
                   (SELECT count(*) FROM usuarios WHERE suspendido IS NOT NULL) AS suspendidos,
                   (SELECT count(*) FROM proyectos WHERE archivado IS NULL) AS mapas,
                   (SELECT count(*) FROM proyectos WHERE archivado IS NOT NULL) AS mapas_papelera,
                   (SELECT count(*) FROM biblioteca_assets) AS assets,
                   (SELECT count(*) FROM documentos) AS documentos,
                   (SELECT coalesce(sum(tamano), 0) FROM archivos) AS bytes_archivos,
                   (SELECT coalesce(sum(gasto), 0) FROM asistente_uso WHERE creado >= date_trunc('month', now())) AS gasto_ia_mes,
                   (SELECT count(*) FROM asistente_uso WHERE creado >= date_trunc('month', now())) AS llamadas_ia_mes,
                   (SELECT count(*) FROM asistente_encargos WHERE estado IN ('en_cola', 'trabajando', 'esperando')) AS encargos_activos,
                   (SELECT count(*) FROM solicitudes_acceso WHERE estado = 'pendiente') AS solicitudes_pendientes,
                   pg_database_size(current_database()) AS bytes_base"""))
        migs = await con.fetch("SELECT nombre, aplicada FROM migraciones ORDER BY aplicada DESC, nombre DESC LIMIT 5")
        pg = await con.fetchval("SHOW server_version")
    c["gasto_ia_mes"] = round(float(c["gasto_ia_mes"]), 4)
    disco = None
    try:
        d = shutil.disk_usage(config.DIR_ARCHIVOS)
        disco = {"total": _tam(d.total), "usado": _tam(d.used), "libre": _tam(d.free), "uso_pct": round(100 * d.used / d.total, 1)}
    except OSError:
        pass
    puerta = "sin configurar"
    url = __import__("os").environ.get("OO_NUCLEO_URL", "").strip()
    if url:
        try:
            async with httpx.AsyncClient(timeout=3) as cli:
                r = await cli.get(url.rstrip("/") + "/_rust/salud")
            puerta = "bien" if r.status_code == 200 else "responde %d" % r.status_code
        except httpx.HTTPError:
            puerta = "no responde"
    respaldos: Any = "no disponible (monta la carpeta de respaldos y pon OO_DIR_RESPALDOS)"
    if config.DIR_RESPALDOS:
        try:
            from pathlib import Path
            fs = sorted((p for p in Path(config.DIR_RESPALDOS).iterdir() if p.is_file()), key=lambda p: p.stat().st_mtime, reverse=True)
            respaldos = [{"archivo": p.name, "tamano": _tam(p.stat().st_size),
                          "fecha": datetime.fromtimestamp(p.stat().st_mtime, timezone.utc).isoformat()} for p in fs[:5]]
        except OSError:
            respaldos = "no se pudo leer la carpeta de respaldos"
    return {"version": novedades.actual(), "arranque_proceso": INICIO.isoformat(),
            "cifras": {**{k: v for k, v in c.items() if not k.startswith("bytes")}, "archivos": _tam(c["bytes_archivos"]), "base": _tam(c["bytes_base"])},
            "salud": {"base": "bien (PostgreSQL %s)" % pg, "motor_rust": puerta, "correo": config.CORREO_ACTIVO, "ia": config.ASISTENTE_ACTIVO,
                      "oauth": bool(config.URL_PUBLICA), "registro_abierto": config.REGISTRO_ABIERTO, "errores_recientes": len(errores.recientes(200))},
            "disco": disco, "migraciones_recientes": [{"nombre": m["nombre"], "aplicada": _iso(m["aplicada"])} for m in migs],
            "despliegues": "El último despliegue es el arranque del proceso y la versión/commit de arriba; el historial está en GitHub Actions "
                           "(deploy.yml, rama production).",
            "respaldos": respaldos}


# ═══════════════ Novedades ═══════════════

def _sin_publicar(texto: str) -> list[str]:
    lineas, dentro = [], False
    for ln in texto.splitlines():
        if ln.startswith("## "):
            if dentro:
                break
            dentro = ln.strip().lower().startswith("## [sin publicar]")
            continue
        if dentro and ln.strip():
            lineas.append(ln.rstrip())
    return lineas


@herramienta("novedades")
async def ver_novedades(versiones: int = 3) -> dict:
    """Versión actual y las últimas versiones del CHANGELOG (lo que ve la gente en Novedades), y lo que hay en «Sin publicar»."""
    try:
        texto = novedades.ruta().read_text(encoding="utf-8")
    except OSError:
        texto = ""
    return {"actual": novedades.actual(), "versiones": novedades.versiones()[:max(1, min(20, versiones))], "sin_publicar": _sin_publicar(texto)}


@herramienta("novedades")
async def proponer_novedad(seccion: str, titulo: str, texto: str) -> dict:
    """Prepara un punto para la sección «Sin publicar» del CHANGELOG (Agregado, Cambiado, Arreglado, Eliminado o Seguridad), con texto
    para usuarios. NO publica nada ni escribe en el servidor: devuelve la línea y el parche para aplicarlo en el repo con un PR (o que lo
    aplique el agente). Publicar una versión va por el flujo de versiones (docs/VERSIONES.md: npm run novedades, PR a production)."""
    if seccion not in novedades.SECCIONES:
        raise ToolError("seccion: " + ", ".join(novedades.SECCIONES) + ".")
    titulo, texto = " ".join(titulo.split()).rstrip("."), " ".join(texto.split())
    if not 3 <= len(titulo) <= 80 or not 10 <= len(texto) <= 600:
        raise ToolError("Título de 3 a 80 caracteres y texto de 10 a 600, para usuarios (sin nombres de archivos ni de funciones).")
    linea = "- **%s.** %s" % (titulo, texto)
    try:
        actual = novedades.ruta().read_text(encoding="utf-8")
    except OSError:
        actual = ""
    previo = _sin_publicar(actual)
    return {"linea": linea, "seccion": seccion, "ya_en_sin_publicar": previo,
            "como_aplicarlo": "En el repo, en CHANGELOG.md, bajo «## [Sin publicar]» (créala encima de la primera versión si no está) y dentro de "
                              "«### %s», añade la línea. Hazlo en un PR a main. Se publica después con el flujo de versiones (docs/VERSIONES.md): "
                              "npm run novedades, revisar, PR a production." % seccion,
            "publicado": False,
            "aviso": "Esta herramienta no publica ni cambia nada en el servidor: la página Novedades solo muestra versiones publicadas."}


# ═══════════════ Mantenimiento ═══════════════

@herramienta("mantenimiento", escribe=True)
async def reconstruir_miniaturas(clase: str = "assets", solo_faltantes: bool = True, limite: int = 50, dry_run: bool = False) -> dict:
    """Vuelve a dibujar las miniaturas que se pueden hacer en el servidor: assets con piezas (clase=assets) y piezas reutilizables
    (clase=piezas). Con solo_faltantes=false las rehace todas (hasta límite). Las de los mapas y de los modelos subidos (.glb) las hace el
    navegador al abrirlos: se cuentan las que faltan."""
    from . import publicar as PUB
    if clase not in ("assets", "piezas"):
        raise ToolError("clase: assets o piezas.")
    lim = max(1, min(500, limite))
    async with db.pool.acquire() as con:
        if clase == "assets":
            filas = await con.fetch("SELECT id, nombre, piezas AS contenido FROM biblioteca_assets WHERE piezas IS NOT NULL AND estado <> 'papelera' "
                                    + ("AND mini IS NULL " if solo_faltantes else "") + "ORDER BY actualizado DESC NULLS LAST LIMIT $1", lim)
        else:
            filas = await con.fetch("SELECT id, nombre, contenido FROM piezas WHERE TRUE "
                                    + ("AND miniatura IS NULL " if solo_faltantes else "") + "ORDER BY creado DESC LIMIT $1", lim)
        mapas_sin = await con.fetchval("SELECT count(*) FROM proyectos WHERE archivado IS NULL AND miniatura_act IS NULL")
        glb_sin = await con.fetchval("SELECT count(*) FROM biblioteca_assets WHERE piezas IS NULL AND mini IS NULL AND estado <> 'papelera'")
    if dry_run:
        return {"se_rehacerian": len(filas), "ejemplos": [f["nombre"] for f in filas[:10]], "mapas_sin_miniatura": mapas_sin,
                "modelos_subidos_sin_miniatura": glb_sin}
    hechas, fallos = 0, []
    for f in filas:
        c = f["contenido"]
        c = json.loads(c) if isinstance(c, str) else c
        mini = None
        if clase == "assets" or (isinstance(c, dict) and c.get("partes")):
            partes = c if clase == "assets" else c.get("partes")
            _m, mini = await asyncio.to_thread(PUB._revisar_piezas, partes, f["nombre"])
        elif isinstance(c, dict) and c.get("objetos"):
            mini = PUB.PZ.mini_svg(c["objetos"])
        if not mini:
            fallos.append(f["nombre"])
            continue
        async with db.pool.acquire() as con:
            if clase == "assets":
                await con.execute("UPDATE biblioteca_assets SET mini = $2 WHERE id = $1", f["id"], mini)
            else:
                await con.execute("UPDATE piezas SET miniatura = $2 WHERE id = $1", f["id"], mini)
        hechas += 1
    return {"rehechas": hechas, "sin_poder": fallos[:20], "mapas_sin_miniatura": mapas_sin, "modelos_subidos_sin_miniatura": glb_sin}


@herramienta("mantenimiento", escribe=True)
async def recalcular_consumo(mes: str = "", dry_run: bool = False) -> dict:
    """Repasa el consumo de IA de un mes (AAAA-MM, por defecto el actual): totales por usuario frente a sus topes, y rellena el gasto
    estimado de las llamadas que lo tienen en 0 con tokens (precios de config, entrada al precio normal: cota alta)."""
    try:
        ini = datetime.strptime(mes, "%Y-%m").replace(tzinfo=timezone.utc) if mes else datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    except ValueError:
        raise ToolError("mes: AAAA-MM.") from None
    fin = (ini.replace(day=28) + timedelta(days=4)).replace(day=1)
    async with db.pool.acquire() as con:
        sin = await con.fetch("SELECT id, modelo, tokens_entrada, tokens_salida FROM asistente_uso WHERE creado >= $1 AND creado < $2 AND gasto = 0 "
                              "AND (tokens_entrada > 0 OR tokens_salida > 0)", ini, fin)
        arreglos = []
        for f in sin:
            p = config.PRECIOS_MODELO.get(f["modelo"]) or config.PRECIOS_MODELO.get(config.ASISTENTE_MODELO)
            if p:
                arreglos.append((f["id"], round((f["tokens_entrada"] * p[0] + f["tokens_salida"] * p[1]) / 1e6, 6)))
        if arreglos and not dry_run:
            await con.executemany("UPDATE asistente_uso SET gasto = $2 WHERE id = $1", arreglos)
        por = await con.fetch("SELECT u.email, u.ia_tope_mes, u.ia_tokens_mes, count(*) AS llamadas, sum(x.tokens_entrada + x.tokens_salida) AS tokens, "
                              "sum(x.gasto) AS gasto FROM asistente_uso x JOIN usuarios u ON u.id = x.usuario_id WHERE x.creado >= $1 AND x.creado < $2 "
                              "GROUP BY u.id ORDER BY sum(x.gasto) DESC LIMIT 100", ini, fin)
    extra = {i: g for i, g in arreglos} if dry_run else {}
    usuarios = []
    for f in por:
        tope = float(f["ia_tope_mes"]) if f["ia_tope_mes"] is not None else config.ASISTENTE_TOPE_MES
        gasto = float(f["gasto"] or 0)
        usuarios.append({"usuario": f["email"], "llamadas": f["llamadas"], "tokens": int(f["tokens"] or 0), "gasto": round(gasto, 4),
                         "tope_mes": tope or None, "pasado_del_tope": bool(tope and gasto > tope)})
    return {"mes": ini.strftime("%Y-%m"), ("se_rellenarian" if dry_run else "rellenadas"): len(arreglos),
            "gasto_rellenado": round(sum(g for _i, g in arreglos), 4), "usuarios": usuarios,
            **({"nota": "En ensayo, los totales no incluyen lo que se rellenaría (%d llamadas)." % len(extra)} if dry_run and extra else {})}


@herramienta("mantenimiento", escribe=True)
async def limpiar_papelera_vieja(dias: int = 30, dry_run: bool = True) -> dict:
    """Borra DEL TODO lo que lleva más de N días (mínimo 30) en la papelera: objetos de mapas, mapas (con sus archivos) y assets propios
    que nadie tiene en su catálogo. No se puede deshacer: por defecto es un ensayo (dry_run=true); pásalo en false para borrar."""
    if dias < 30:
        raise ToolError("dias: 30 como mínimo.")
    corte = datetime.now(timezone.utc) - timedelta(days=dias)
    async with db.pool.acquire() as con:
        objetos = await con.fetchval("SELECT count(*) FROM papelera_objetos WHERE borrado < $1", corte)
        mapas = await con.fetch("SELECT id, nombre FROM proyectos WHERE archivado IS NOT NULL AND archivado < $1", corte)
        assets = await con.fetch("SELECT a.id, a.nombre, a.archivo FROM biblioteca_assets a WHERE a.estado = 'papelera' AND a.papelera_desde < $1 "
                                 "AND a.autor_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM catalogo_usuario c WHERE c.asset_id = a.id)", corte)
        res = {"objetos": objetos, "mapas": len(mapas), "assets": len(assets), "ejemplos_mapas": [m["nombre"] for m in mapas[:10]],
               "ejemplos_assets": [a["nombre"] for a in assets[:10]]}
        if dry_run:
            return {"se_borrarian": res, "dias": dias}
        rutas = []
        async with con.transaction():
            await con.execute("DELETE FROM papelera_objetos WHERE borrado < $1", corte)
            if mapas:
                await con.execute("DELETE FROM proyectos WHERE id = ANY($1::uuid[])", [m["id"] for m in mapas])
            if assets:
                ids = [a["id"] for a in assets]
                rutas = [r["archivo"] for r in await con.fetch("SELECT archivo FROM asset_versiones WHERE asset_id = ANY($1::uuid[])", ids)]
                rutas += [a["archivo"] for a in assets if a["archivo"]]
                await con.execute("DELETE FROM biblioteca_assets WHERE id = ANY($1::uuid[])", ids)
    for m in mapas:
        shutil.rmtree(config.DIR_ARCHIVOS / str(m["id"]), ignore_errors=True)
    for rel in set(rutas):
        if rel and "/sistema-" not in rel:
            (config.DIR_ARCHIVOS / rel).unlink(missing_ok=True)
    return {"borrado": res, "dias": dias}


@herramienta("mantenimiento", escribe=True)
async def forzar_reindexado(modo: str = "analizar", tabla: str = "", dry_run: bool = False) -> dict:
    """Mantenimiento de la base: modo=analizar (ANALYZE: estadísticas al día, rápido) o reindexar (REINDEX TABLE, más lento; mejor una
    tabla). tabla vacía = todas las de la app. En ensayo dice qué tablas y cuánto ocupan sus índices."""
    if modo not in ("analizar", "reindexar"):
        raise ToolError("modo: analizar o reindexar.")
    async with db.pool.acquire() as con:
        tablas = await con.fetch("SELECT c.relname AS t, pg_total_relation_size(c.oid) AS total, pg_indexes_size(c.oid) AS indices FROM pg_class c "
                                 "JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 2 DESC")
        nombres = {f["t"] for f in tablas}
        if tabla and tabla not in nombres:
            raise ToolError("No existe la tabla «%s». Algunas: %s." % (tabla, ", ".join(sorted(nombres)[:30])))
        elegidas = [f for f in tablas if not tabla or f["t"] == tabla]
        info = [{"tabla": f["t"], "total": _tam(f["total"]), "indices": _tam(f["indices"])} for f in elegidas]
        if dry_run:
            return {"modo": modo, "tablas": info}
        t0 = time.monotonic()
        for f in elegidas:
            ident = '"%s"' % f["t"].replace('"', '""')
            await con.execute(("ANALYZE " if modo == "analizar" else "REINDEX TABLE ") + ident, timeout=600)
    return {"ok": True, "modo": modo, "tablas": len(elegidas), "segundos": round(time.monotonic() - t0, 2)}


# ───────────── arranque ─────────────
for _t in mcp._tool_manager.list_tools():
    if _t.name not in NORMALES:
        _t.parameters = MS.esquema_compatible(_t.parameters)

app = mcp.streamable_http_app(streamable_http_path="/", stateless_http=True, json_response=True,
                              transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))


# ═══════════════ Fallos reportados ═══════════════

@herramienta("fallos")
async def listar_fallos(estado: str = "abiertos", gravedad: str = "", usuario: str = "", version: str = "", texto: str = "",
                        limite: int = 50) -> dict:
    """Fallos que reporta la gente con el botón «Reportar un fallo». estado: abiertos (nuevo, visto, en arreglo y los que tienen un
    comentario de su autor sin responder, comentario_nuevo; por defecto), nuevo,
    visto, en_arreglo, arreglado, no_se_reproduce, duplicado o vacío (todos). gravedad: molesto, bloquea (no puede seguir) o datos
    (perdió datos). usuario: id, correo o parte del nombre. version: versión de la app (p. ej. 0.12). texto: busca en lo que contaron."""
    r = await fallos.listar(estado, gravedad, usuario, version, texto, max(1, min(200, limite)))
    for f in r["fallos"]:
        f.pop("autor_email", None)
        f["que_paso"] = f["que_paso"] if len(f["que_paso"]) <= 300 else f["que_paso"][:300] + "…"
    return r


@herramienta("fallos")
async def ver_fallo(fallo: str, con_imagenes: bool = False):
    """Un reporte entero (#número o id): qué pasó, qué esperaba, gravedad, estado, contexto técnico (página, mapa o asset abierto,
    versión de la app y del motor, navegador, pantalla, últimos errores de consola y de red) y la conversación con su autor.
    con_imagenes=true devuelve además la captura de la vista y la imagen adjunta, si las hay. Abrir un reporte «nuevo» lo deja «visto»."""
    d = await fallos.ver_admin(fallo)
    d.pop("autor_email", None)
    if not con_imagenes:
        return d
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT captura, imagen FROM fallos WHERE id = $1", parsear_uuid(d["id"]))
    out: list = [json.dumps(MS._limpiar_numeros(d), ensure_ascii=False, default=str)]
    for cual in ("captura", "imagen"):
        a = fallos.archivo(f[cual]) if f else None
        if a:
            out += [Image(data=a[0].read_bytes(), format="png" if a[1] == "image/png" else "jpeg"), cual]
    return out


@herramienta("fallos", escribe=True)
async def cambiar_fallo(fallo: str, estado: str | None = None, respuesta: str | None = None, duplicado_de: str | None = None,
                        dry_run: bool = False) -> dict:
    """Cambia el estado de un reporte (#número o id): nuevo, visto, en_arreglo, arreglado, no_se_reproduce o duplicado; con
    respuesta le escribes a su autor (le llega un aviso en «Mis reportes» y por correo si hay). duplicado_de (#número o id) lo marca
    como duplicado de otro. Para tomar uno y arreglarlo: estado=en_arreglo; al terminar, estado=arreglado y una respuesta corta y clara
    para la persona (qué se arregló y en qué versión), sin detalles técnicos internos."""
    d = await fallos.cambiar(fallo, _yo(), estado, respuesta, duplicado_de, via="mcp_admin", ensayo=dry_run)
    if isinstance(d, dict):
        d.pop("autor_email", None)
        if d.get("usuario_id"):
            d["_usuario_id"] = parsear_uuid(d["usuario_id"])
    return d
