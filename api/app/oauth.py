"""OAuth 2.1 para el conector del MCP (claude.ai, Claude Code y otros clientes): docs/MCP.md → «Conectar con OAuth».

- Descubrimiento (RFC 9728 y RFC 8414): `/.well-known/oauth-protected-resource[/mcp]` y `/.well-known/oauth-authorization-server[/mcp]`.
  Las direcciones salen de OO_URL_PUBLICA, nunca de la cabecera Host; sin ella OAuth queda apagado (los tokens personales siguen).
- Registro dinámico (RFC 7591) `POST /oauth/register`: vueltas https o loopback, sin fragmento; límite por IP y hora.
- `GET /oauth/authorize`: PKCE S256 obligatorio y `resource` = este MCP (si viene). Las vueltas a la propia máquina valen con cualquier
  puerto y la vuelta lleva `iss` (RFC 9207). Clientes probados: claude.ai, ChatGPT, Codex y Gemini CLI (prueba_mcp_clientes.py). Pide entrar (con una cuenta que ya existe) y enseña la pantalla
  de permiso; `POST /oauth/authorize` la acepta o la rechaza (token CSRF en cookie + campo, y mismo origen).
- `POST /oauth/token`: código de 10 minutos y un solo uso (si se reutiliza, se revoca lo que salió de él); acceso de 1 h y refresco de
  60 días que rota (reusar uno ya cambiado revoca la conexión entera).
- `POST /oauth/revoke` (RFC 7009) y Cuenta → Conexiones (`/api/cuenta/conexiones`).

Scopes: `mapas` (el MCP normal) y `admin` (el de administración, /mcp/admin, solo con rol admin: oauth_conexiones.admin). Con `mapas`: lo que puede hacer el token son los permisos del usuario en el panel en ese momento (los aplica el MCP en cada
herramienta). Publicar es aparte: cada conexión lleva `publicar` (apagado; la persona lo activa en Cuenta → Conexiones, migración 026). De los tokens y códigos solo se guarda el sha256.
"""
import base64
import hashlib
import hmac
import html
import ipaddress
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlparse, quote

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel

from . import config, db, permisos
from .codigos import ip_cliente
from .seguridad import COLS_USUARIO, auditar, parsear_uuid, usuario_actual, usuario_opcional, verificado

SCOPE = "mapas"
SCOPE_ADMIN = "admin"      # MCP de administración (/mcp/admin): solo cuentas con rol admin (docs/mcp/ADMIN.md)
ACCESO = timedelta(hours=1)
RENOVAR = timedelta(days=60)
CODIGO = timedelta(minutes=10)
GRACIA_RENOVAR = timedelta(seconds=30)     # dos refrescos casi a la vez (reintento del cliente) no revocan la conexión
REGISTROS_HORA = 20
# ChatGPT registra un cliente por cada conexión y lo hace desde los servidores de OpenAI (las mismas IP para todo el mundo): con vueltas
# solo a estos sitios el límite por IP es mucho mayor. Quien se registre así solo consigue que los códigos vayan a esas webs.
VUELTAS_CONOCIDAS = ("chatgpt.com", "claude.ai", "claude.com", "gemini.google.com", "vertexaisearch.cloud.google.com")
REGISTROS_HORA_CONOCIDAS = 500
_RE_CONOCIDAS = "^https://(" + "|".join(h.replace(".", "\\.") for h in VUELTAS_CONOCIDAS) + ")(:443)?/"
SCOPES_IGNORADOS = {"offline_access"}     # lo piden algunos clientes para tener refresco: aquí siempre lo hay
PRE_ACCESO, PRE_RENOVAR, PRE_CODIGO = "mco_", "mcr_", "mcc_"
COOKIE_CSRF = "mc_oauth_csrf"

router = APIRouter(include_in_schema=False)
conexiones = APIRouter(prefix="/api/cuenta/conexiones", tags=["oauth"])


def base() -> str:
    return config.URL_PUBLICA.rstrip("/")


def recurso() -> str:
    return base() + "/mcp"


def metadatos_recurso_url() -> str:
    return base() + "/.well-known/oauth-protected-resource/mcp"


def recurso_admin() -> str:
    return base() + "/mcp/admin"


def metadatos_recurso_admin_url() -> str:
    return base() + "/.well-known/oauth-protected-resource/mcp/admin"


def _h(t: str) -> bytes:
    return hashlib.sha256(t.encode()).digest()


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def _error(codigo: str, texto: str, status: int = 400) -> JSONResponse:
    return JSONResponse({"error": codigo, "error_description": texto}, status, headers={"Cache-Control": "no-store"})


def _apagado():
    if not base():
        raise HTTPException(404, {"error": "OAuth necesita OO_URL_PUBLICA en el servidor.", "code": "not_found"})


# ───────────── descubrimiento ─────────────

def _recurso_doc() -> dict:
    return {"resource": recurso(), "authorization_servers": [base()], "scopes_supported": [SCOPE],
            "bearer_methods_supported": ["header"], "resource_name": "Map Creator"}


def _servidor_doc() -> dict:
    b = base()
    return {"issuer": b, "authorization_endpoint": b + "/oauth/authorize", "token_endpoint": b + "/oauth/token",
            "registration_endpoint": b + "/oauth/register", "revocation_endpoint": b + "/oauth/revoke",
            "scopes_supported": [SCOPE, SCOPE_ADMIN], "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token"], "code_challenge_methods_supported": ["S256"],
            "token_endpoint_auth_methods_supported": ["none", "client_secret_post", "client_secret_basic"],
            # RFC 9207: la vuelta lleva siempre «iss» (= issuer). Anunciarlo hace que ChatGPT use su vuelta fija y que Gemini CLI y Codex
            # comprueben de dónde viene el código (si se anuncia, tiene que llegar en todas las vueltas: _volver lo pone siempre).
            "authorization_response_iss_parameter_supported": True,
            "revocation_endpoint_auth_methods_supported": ["none", "client_secret_post", "client_secret_basic"]}


_CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
         "Access-Control-Allow-Headers": "Authorization, Content-Type, mcp-protocol-version"}

for _ruta in ("/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"):
    @router.get(_ruta)
    async def _meta_recurso():
        _apagado()
        return JSONResponse(_recurso_doc(), headers=_CORS)

@router.get("/.well-known/oauth-protected-resource/mcp/admin")
async def _meta_recurso_admin():
    _apagado()
    return JSONResponse({"resource": recurso_admin(), "authorization_servers": [base()], "scopes_supported": [SCOPE_ADMIN],
                         "bearer_methods_supported": ["header"], "resource_name": "Map Creator (administración)"}, headers=_CORS)


@router.get("/.well-known/oauth-authorization-server/mcp/admin")
async def _meta_servidor_admin():
    _apagado()
    return JSONResponse(_servidor_doc(), headers=_CORS)


for _ruta in ("/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"):
    @router.get(_ruta)
    async def _meta_servidor():
        _apagado()
        return JSONResponse(_servidor_doc(), headers=_CORS)


@router.options("/oauth/{_resto:path}")
@router.options("/.well-known/{_resto:path}")
async def _preflight(_resto: str):
    return JSONResponse({}, headers=_CORS)


# ───────────── registro dinámico ─────────────

def vuelta_valida(uri: str) -> bool:
    """https a cualquier host, o http solo a la propia máquina (loopback: Claude Code, Inspector). Nunca con fragmento ni credenciales."""
    try:
        u = urlparse(uri)
    except ValueError:
        return False
    if u.fragment or u.username or u.password or not u.hostname or len(uri) > 500:
        return False
    if u.scheme == "https":
        return True
    if u.scheme != "http":
        return False
    if u.hostname == "localhost":
        return True
    try:
        return ipaddress.ip_address(u.hostname).is_loopback
    except ValueError:
        return False


def _conocida(uri: str) -> bool:
    u = urlparse(uri)
    return u.scheme == "https" and (u.hostname or "") in VUELTAS_CONOCIDAS


def _loopback(u) -> bool:
    if u.scheme != "http" or not u.hostname:
        return False
    if u.hostname == "localhost":
        return True
    try:
        return ipaddress.ip_address(u.hostname).is_loopback
    except ValueError:
        return False


def vuelta_registrada(uri: str | None, registradas: list[str]) -> bool:
    """La vuelta pedida es una de las registradas. En las de la propia máquina (http a localhost o 127.0.0.1) el puerto puede cambiar
    (RFC 8252 §7.3): Codex y Gemini CLI abren un puerto distinto en cada inicio de sesión."""
    if not uri:
        return False
    if uri in registradas:
        return True
    try:
        u = urlparse(uri)
    except ValueError:
        return False
    if not _loopback(u) or u.fragment or u.username or u.password:
        return False
    for r in registradas:
        v = urlparse(r)
        if _loopback(v) and v.hostname == u.hostname and v.path == u.path and v.query == u.query:
            return True
    return False


def _ip(request: Request) -> str:
    return ip_cliente(request) or (request.client.host if request.client else "") or "?"


@router.post("/oauth/register")
async def registrar(request: Request):
    _apagado()
    try:
        d = await request.json()
    except ValueError:
        return _error("invalid_client_metadata", "El cuerpo tiene que ser JSON.")
    if not isinstance(d, dict):
        return _error("invalid_client_metadata", "El cuerpo tiene que ser un objeto JSON.")
    uris = d.get("redirect_uris")
    if not isinstance(uris, list) or not 1 <= len(uris) <= 10 or not all(isinstance(u, str) and vuelta_valida(u) for u in uris):
        return _error("invalid_redirect_uri", "redirect_uris: de 1 a 10 direcciones https (o http a localhost), sin fragmento.")
    metodo = d.get("token_endpoint_auth_method") or "none"
    if metodo not in ("none", "client_secret_post", "client_secret_basic"):
        return _error("invalid_client_metadata", "token_endpoint_auth_method no admitido.")
    tipos = d.get("grant_types") or ["authorization_code", "refresh_token"]
    if not isinstance(tipos, list) or "authorization_code" not in tipos or any(t not in ("authorization_code", "refresh_token") for t in tipos):
        return _error("invalid_client_metadata", "grant_types: authorization_code y refresh_token.")
    if (d.get("response_types") or ["code"]) != ["code"]:
        return _error("invalid_client_metadata", "response_types: solo code.")
    nombre = str(d.get("client_name") or "").strip()[:80] or urlparse(uris[0]).hostname or "Aplicación"
    sitio = d.get("client_uri") if isinstance(d.get("client_uri"), str) and d["client_uri"].startswith("https://") else None
    ip = _ip(request)
    cid = "mcapp_" + secrets.token_urlsafe(16)
    secreto = secrets.token_urlsafe(32) if metodo != "none" else None
    async with db.pool.acquire() as con:
        # dos cuentas aparte: las de vueltas conocidas (ChatGPT y compañía) no gastan el cupo de las demás, ni al revés
        conocida = all(_conocida(x) for x in uris)
        n = await con.fetchval("SELECT count(*) FROM oauth_clientes WHERE ip = $1 AND creado > now() - interval '1 hour' "
                               "AND (uris_vuelta[1] ~ $2) = $3", ip, _RE_CONOCIDAS, conocida)
        if n >= (REGISTROS_HORA_CONOCIDAS if conocida else REGISTROS_HORA):
            return _error("too_many_requests", "Demasiados registros desde esta dirección; prueba dentro de una hora.", 429)
        await con.execute("INSERT INTO oauth_clientes (id, nombre, uris_vuelta, secreto_hash, sitio, ip) VALUES ($1, $2, $3, $4, $5, $6)",
                          cid, nombre, uris, _h(secreto) if secreto else None, sitio, ip)
    r = {"client_id": cid, "client_id_issued_at": int(_ahora().timestamp()), "client_name": nombre, "redirect_uris": uris,
         "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"], "token_endpoint_auth_method": metodo,
         "scope": SCOPE}
    if secreto:
        r.update(client_secret=secreto, client_secret_expires_at=0)
    return JSONResponse(r, 201, headers={"Cache-Control": "no-store", **_CORS})


async def _cliente(con, cid) -> dict | None:
    if not isinstance(cid, str) or not cid or len(cid) > 100:
        return None
    f = await con.fetchrow("SELECT id, nombre, uris_vuelta, secreto_hash, sitio FROM oauth_clientes WHERE id = $1", cid)
    return dict(f) if f else None


# ───────────── autorizar ─────────────

_RE_RETO = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
CAMPOS = ("response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource")


def _recurso_ok(r: str | None) -> bool:
    """RFC 8707: `resource` es opcional. Sin él, el token es para este MCP (algunos clientes no lo mandan); si viene, tiene que ser este."""
    return not r or r.rstrip("/") in (recurso(), recurso_admin())


def pide_admin(q: dict) -> bool:
    """¿La app pide el MCP de administración? (scope «admin» o resource = /mcp/admin)."""
    return SCOPE_ADMIN in (q.get("scope") or "").split() or (q.get("resource") or "").rstrip("/") == recurso_admin()


async def _validar(con, q: dict) -> tuple[dict | None, str | None, str | None]:
    """(cliente, error para enseñar en pantalla, error para devolver a la app). Mientras la vuelta no esté comprobada, los errores se
    enseñan aquí y no se redirige a ningún sitio (así nadie usa esta página para mandar a la gente a otra web)."""
    c = await _cliente(con, q.get("client_id"))
    if not c:
        return None, "Esa aplicación no está registrada.", None
    if not vuelta_registrada(q.get("redirect_uri"), c["uris_vuelta"]):
        return c, "La dirección de vuelta no es una de las que registró la aplicación.", None
    if q.get("response_type") != "code":
        return c, None, "unsupported_response_type"
    reto = q.get("code_challenge") or ""
    if q.get("code_challenge_method") != "S256" or not 43 <= len(reto) <= 128 or not set(reto) <= _RE_RETO:
        return c, None, "invalid_request"      # PKCE S256 obligatorio
    if not _recurso_ok(q.get("resource")):
        return c, None, "invalid_target"
    if q.get("scope") and set(q["scope"].split()) - {SCOPE, SCOPE_ADMIN} - SCOPES_IGNORADOS:
        return c, None, "invalid_scope"
    return c, None, None


def _volver(q: dict, **params) -> RedirectResponse:
    u = q["redirect_uri"]
    extra = {k: v for k, v in params.items() if v is not None}
    if q.get("state"):
        extra["state"] = q["state"]
    extra["iss"] = base()
    return RedirectResponse(u + ("&" if "?" in u else "?") + urlencode(extra), 302)


def _pagina(titulo: str, cuerpo: str, status: int = 200, cookie: str | None = None) -> HTMLResponse:
    r = HTMLResponse(f"""<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(titulo)} · Map Creator</title><link rel="stylesheet" href="/sitio/css/sitio.css"><meta name="referrer" content="same-origin"></head>
<body><div class="pag-cuenta oauth-pag"><div class="lado-form"><a class="logo" href="/">Map Creator</a><div class="form-caja oauth">{cuerpo}</div></div></div></body></html>""",
                     status, headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'",
                                      "X-Robots-Tag": "noindex, nofollow"})
    if cookie:
        r.set_cookie(COOKIE_CSRF, cookie, max_age=900, httponly=True, samesite="strict", secure=config.COOKIE_SEGURA, path="/oauth")
    return r


def _error_pagina(texto: str, status: int = 400) -> HTMLResponse:
    return _pagina("No se pudo conectar", f'<h1>No se pudo conectar</h1><p class="sub">{html.escape(texto)}</p>'
                   '<p class="alt"><a href="/app">Ir a Map Creator</a></p>', status)


def _que_podra(u) -> list[str]:
    n = permisos.todos(u)
    cosas = ["Ver tus mapas" + (" y cambiarlos (crear, colocar, mover, borrar a la papelera)" if n.get("mapas") == "editar" else "")]
    for s, txt in (("assets", "tus assets"), ("piezas", "tus piezas"), ("juegos", "tus juegos"), ("personajes", "tus personajes")):
        if n.get(s) in ("editar", "publicar"):
            cosas.append("Ver y cambiar " + txt)
        elif n.get(s) == "ver":
            cosas.append("Ver " + txt)
    if n.get("biblioteca") != "ninguno":
        cosas.append("Buscar en la biblioteca")
    cosas.append("Nunca publica nada ni ve tu contraseña; puedes quitarle el acceso cuando quieras en Cuenta → Conexiones")
    return cosas


@router.get("/oauth/authorize")
async def autorizar(request: Request):
    if not base():
        return _error_pagina("Este servidor no tiene configurada su dirección pública (OO_URL_PUBLICA).", 404)
    q = {k: request.query_params.get(k) for k in CAMPOS}
    async with db.pool.acquire() as con:
        c, pantalla, para_app = await _validar(con, q)
    if pantalla:
        return _error_pagina(pantalla)
    if para_app:
        return _volver(q, error=para_app)
    u = await usuario_opcional(request)
    if u is None or getattr(request.state, "con_token", False):
        return RedirectResponse("/entrar?siguiente=" + quote(request.url.path + "?" + request.url.query, safe=""), 302)
    if not verificado(u):
        return RedirectResponse("/verificar?siguiente=" + quote(request.url.path + "?" + request.url.query, safe=""), 302)
    if not permisos.puede(u, "mcp", "editar"):
        return _error_pagina("Tu cuenta no tiene acceso al MCP. Pídeselo a quien administra Map Creator.", 403)
    admin = pide_admin(q)
    if admin and permisos.rol_de(u) != "admin":
        return _error_pagina("El MCP de administración solo lo puede conectar una cuenta con rol de administrador.", 403)
    csrf = secrets.token_urlsafe(24)
    ocultos = "".join(f'<input type="hidden" name="{k}" value="{html.escape(v or "")}">' for k, v in q.items())
    cosas = _que_podra(u) if not admin else ["ADMINISTRAR Map Creator como tú: usuarios, invitaciones, tokens, configuración, registros, "
                                                "novedades y mantenimiento (todo queda en el registro de actividad)"] + _que_podra(u)
    lista = "".join(f"<li>{html.escape(t)}</li>" for t in cosas)
    destino = urlparse(q["redirect_uri"]).hostname or ""
    cuerpo = f"""<h1>{html.escape(c["nombre"])} quiere usar tu Map Creator</h1>
<p class="sub">Entraste como <b>{html.escape(u["email"])}</b>. Si aceptas, la aplicación podrá, con tus permisos de ahora:</p>
<ul class="oauth-lista">{lista}</ul>
<p class="tenue">Al aceptar vuelves a <b>{html.escape(destino)}</b>.</p>
<form method="post" action="/oauth/authorize">{ocultos}<input type="hidden" name="csrf" value="{csrf}">
<div class="fila-botones"><button class="btn prim grande" name="decision" value="aceptar" type="submit">Aceptar</button>
<button class="btn fantasma grande" name="decision" value="cancelar" type="submit">Cancelar</button></div></form>"""
    return _pagina("Conectar " + c["nombre"], cuerpo, cookie=csrf)


@router.post("/oauth/authorize")
async def autorizar_respuesta(request: Request):
    if not base():
        return _error_pagina("OAuth no está configurado.", 404)
    form = await request.form()
    q = {k: (str(form.get(k)) if form.get(k) is not None else None) for k in CAMPOS}
    csrf, cookie = str(form.get("csrf") or ""), request.cookies.get(COOKIE_CSRF) or ""
    # Defensa principal: el token CSRF de la cookie (SameSite=Strict, no viaja desde otra web) igual al del formulario, y la sesión
    # (SameSite=Lax, tampoco viaja en un POST desde otra web). El Origin solo se mira si dice uno concreto: «null» lo mandan algunos
    # navegadores según la política de referer o en un contexto privado, y entonces deciden la cookie y el campo.
    origen = request.headers.get("origin")
    otro_origen = bool(origen) and origen != "null" and origen.rstrip("/") != base()
    if not csrf or not hmac.compare_digest(csrf, cookie) or otro_origen:
        return _error_pagina("La página caducó o no viene de Map Creator. Vuelve a intentarlo desde la aplicación.", 403)
    u = await usuario_opcional(request)
    if u is None or getattr(request.state, "con_token", False) or not verificado(u):
        return _error_pagina("Tu sesión terminó. Vuelve a intentarlo desde la aplicación.", 401)
    async with db.pool.acquire() as con:
        c, pantalla, para_app = await _validar(con, q)
        if pantalla:
            return _error_pagina(pantalla)
        if para_app:
            return _volver(q, error=para_app)
        if form.get("decision") != "aceptar":
            return _volver(q, error="access_denied")
        if not permisos.puede(u, "mcp", "editar"):
            return _error_pagina("Tu cuenta no tiene acceso al MCP.", 403)
        admin = pide_admin(q)
        if admin and permisos.rol_de(u) != "admin":
            return _error_pagina("El MCP de administración solo lo puede conectar una cuenta con rol de administrador.", 403)
        codigo = PRE_CODIGO + secrets.token_urlsafe(32)
        await con.execute("INSERT INTO oauth_codigos (hash, cliente_id, usuario_id, uri_vuelta, reto, recurso, vence, admin) "
                          "VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", _h(codigo), c["id"], u["id"], q["redirect_uri"], q["code_challenge"],
                          recurso_admin() if admin else recurso(), _ahora() + CODIGO, admin)
        await auditar(con, "plataforma", "oauth_conectar", request, usuario_id=u["id"], detalle={"app": c["nombre"], "cliente": c["id"], "admin": admin})
    r = _volver(q, code=codigo)
    r.delete_cookie(COOKIE_CSRF, path="/oauth")
    return r


# ───────────── token ─────────────

async def _datos_token(request: Request) -> dict:
    try:
        form = await request.form()
    except Exception:
        return {}
    d = {k: str(v) for k, v in form.items()}
    cab = request.headers.get("authorization", "")
    if cab[:6].lower() == "basic ":
        try:
            cid, _, sec = base64.b64decode(cab[6:].strip()).decode().partition(":")
            from urllib.parse import unquote
            d.setdefault("client_id", unquote(cid))
            d["client_secret"] = unquote(sec)
        except (ValueError, UnicodeDecodeError):
            pass
    return d


def _cliente_ok(c: dict | None, d: dict) -> bool:
    if not c:
        return False
    if c["secreto_hash"] is None:
        return True
    return hmac.compare_digest(_h(d.get("client_secret", "")), bytes(c["secreto_hash"]))


async def _emitir(con, conexion_id, admin: bool = False) -> dict:
    acceso, renovar = PRE_ACCESO + secrets.token_urlsafe(32), PRE_RENOVAR + secrets.token_urlsafe(32)
    ahora = _ahora()
    await con.executemany("INSERT INTO oauth_tokens (hash, conexion_id, tipo, vence) VALUES ($1, $2, $3, $4)",
                          [(_h(acceso), conexion_id, "acceso", ahora + ACCESO), (_h(renovar), conexion_id, "renovar", ahora + RENOVAR)])
    return {"access_token": acceso, "token_type": "Bearer", "expires_in": int(ACCESO.total_seconds()), "refresh_token": renovar,
            "scope": SCOPE + (" " + SCOPE_ADMIN if admin else "")}


async def _revocar_conexion(con, conexion_id) -> None:
    await con.execute("UPDATE oauth_conexiones SET revocado = now() WHERE id = $1 AND revocado IS NULL", conexion_id)
    await con.execute("DELETE FROM oauth_tokens WHERE conexion_id = $1", conexion_id)


@router.post("/oauth/token")
async def token(request: Request):
    _apagado()
    d = await _datos_token(request)
    tipo = d.get("grant_type")
    if d.get("resource") and not _recurso_ok(d["resource"]):
        return _error("invalid_target", "resource tiene que ser " + recurso())
    async with db.pool.acquire() as con, con.transaction():
        c = await _cliente(con, d.get("client_id"))
        if not _cliente_ok(c, d):
            return _error("invalid_client", "Cliente desconocido o secreto incorrecto.", 401)
        if tipo == "authorization_code":
            f = await con.fetchrow("SELECT * FROM oauth_codigos WHERE hash = $1 FOR UPDATE", _h(d.get("code", "")))
            if not f or f["cliente_id"] != c["id"]:
                return _error("invalid_grant", "Código no válido.")
            if f["usado"] is not None:       # reutilizado: alguien lo copió; se corta lo que salió de él
                if f["conexion_id"]:
                    await _revocar_conexion(con, f["conexion_id"])
                return _error("invalid_grant", "Ese código ya se usó.")
            await con.execute("UPDATE oauth_codigos SET usado = now() WHERE hash = $1", f["hash"])
            if f["vence"] < _ahora():
                return _error("invalid_grant", "El código caducó.")
            if d.get("redirect_uri") != f["uri_vuelta"]:
                return _error("invalid_grant", "redirect_uri no coincide.")
            ver = d.get("code_verifier", "")
            calc = base64.urlsafe_b64encode(hashlib.sha256(ver.encode()).digest()).rstrip(b"=").decode()
            if not 43 <= len(ver) <= 128 or not hmac.compare_digest(calc, f["reto"]):
                return _error("invalid_grant", "code_verifier no coincide (PKCE).")
            if not await con.fetchval("SELECT 1 FROM usuarios WHERE id = $1 AND suspendido IS NULL", f["usuario_id"]):
                return _error("invalid_grant", "La cuenta no está activa.")
            admin = bool(f["admin"])
            if admin and not await con.fetchval("SELECT 1 FROM usuarios WHERE id = $1 AND rol = 'admin'", f["usuario_id"]):
                return _error("invalid_grant", "La cuenta ya no es administradora.")
            conexion = await con.fetchval("INSERT INTO oauth_conexiones (cliente_id, usuario_id, ultimo_uso, admin) VALUES ($1, $2, now(), $3) RETURNING id",
                                          c["id"], f["usuario_id"], admin)
            await con.execute("UPDATE oauth_codigos SET conexion_id = $1 WHERE hash = $2", conexion, f["hash"])
            return JSONResponse(await _emitir(con, conexion, admin), headers={"Cache-Control": "no-store", "Pragma": "no-cache", **_CORS})
        if tipo == "refresh_token":
            f = await con.fetchrow("SELECT t.hash, t.vence, t.usado, t.conexion_id, k.cliente_id, k.revocado, k.usuario_id, k.admin FROM oauth_tokens t "
                                   "JOIN oauth_conexiones k ON k.id = t.conexion_id WHERE t.hash = $1 AND t.tipo = 'renovar' FOR UPDATE OF t",
                                   _h(d.get("refresh_token", "")))
            if not f or f["cliente_id"] != c["id"] or f["revocado"] is not None:
                return _error("invalid_grant", "Token de refresco no válido.")
            if f["usado"] is not None:
                if _ahora() - f["usado"] > GRACIA_RENOVAR:    # reutilizado pasada la gracia: lo robaron; se corta la conexión
                    await _revocar_conexion(con, f["conexion_id"])
                return _error("invalid_grant", "Ese token de refresco ya se cambió por otro.")
            if f["vence"] < _ahora():
                return _error("invalid_grant", "El token de refresco caducó.")
            if not await con.fetchval("SELECT 1 FROM usuarios WHERE id = $1 AND suspendido IS NULL", f["usuario_id"]):
                return _error("invalid_grant", "La cuenta no está activa.")
            await con.execute("UPDATE oauth_tokens SET usado = now() WHERE hash = $1", f["hash"])
            await con.execute("DELETE FROM oauth_tokens WHERE conexion_id = $1 AND (vence < now() OR (usado IS NOT NULL AND usado < now() - interval '1 day'))",
                              f["conexion_id"])
            await con.execute("UPDATE oauth_conexiones SET ultimo_uso = now() WHERE id = $1", f["conexion_id"])
            return JSONResponse(await _emitir(con, f["conexion_id"], bool(f["admin"])), headers={"Cache-Control": "no-store", "Pragma": "no-cache", **_CORS})
    return _error("unsupported_grant_type", "grant_type: authorization_code o refresh_token.")


@router.post("/oauth/revoke")
async def revocar(request: Request):
    _apagado()
    d = await _datos_token(request)
    async with db.pool.acquire() as con, con.transaction():
        c = await _cliente(con, d.get("client_id"))
        if not _cliente_ok(c, d):
            return _error("invalid_client", "Cliente desconocido o secreto incorrecto.", 401)
        f = await con.fetchrow("SELECT k.id, k.usuario_id, k.cliente_id FROM oauth_tokens t JOIN oauth_conexiones k ON k.id = t.conexion_id "
                               "WHERE t.hash = $1", _h(d.get("token", "")))
        if f and f["cliente_id"] == c["id"]:
            await _revocar_conexion(con, f["id"])
            await auditar(con, "plataforma", "oauth_revocar", request, usuario_id=f["usuario_id"], detalle={"app": c["nombre"], "por": "app"})
    return JSONResponse({}, headers={"Cache-Control": "no-store", **_CORS})     # RFC 7009: 200 aunque no exista


# ───────────── verificar (MCP) ─────────────

async def usuario_de_acceso(token: str):
    """(usuario, nombre de la app) de un token de acceso OAuth vigente, o None. Cuenta suspendida o conexión revocada: None."""
    if not token.startswith(PRE_ACCESO) or not base():
        return None
    async with db.pool.acquire() as con:
        f = await con.fetchrow(
            f"SELECT k.id AS conexion_id, k.ultimo_uso AS k_uso, k.publicar AS token_publicar, k.admin AS conexion_admin, c.nombre AS app, {COLS_USUARIO} FROM oauth_tokens t "
            "JOIN oauth_conexiones k ON k.id = t.conexion_id JOIN oauth_clientes c ON c.id = k.cliente_id JOIN usuarios u ON u.id = k.usuario_id "
            "WHERE t.hash = $1 AND t.tipo = 'acceso' AND t.vence > now() AND k.revocado IS NULL AND u.suspendido IS NULL", _h(token))
        if f and (f["k_uso"] is None or _ahora() - f["k_uso"] > timedelta(minutes=1)):
            await con.execute("UPDATE oauth_conexiones SET ultimo_uso = now() WHERE id = $1", f["conexion_id"])
    return f


def www_authenticate(error: str = "invalid_token", admin: bool = False) -> str:
    if admin:
        return 'Bearer error="%s", resource_metadata="%s", scope="%s"' % (error, metadatos_recurso_admin_url(), SCOPE_ADMIN)
    return 'Bearer error="%s", resource_metadata="%s", scope="%s"' % (error, metadatos_recurso_url(), SCOPE)


# ───────────── Cuenta → Conexiones ─────────────

def _solo_navegador(request: Request):
    if getattr(request.state, "con_token", False):
        raise HTTPException(403, {"error": "Las conexiones se gestionan desde la cuenta en el navegador.", "code": "permission_denied"})


@conexiones.get("")
async def listar_conexiones(request: Request, usuario=Depends(usuario_actual)):
    _solo_navegador(request)
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT k.id, c.nombre, c.sitio, k.creado, k.ultimo_uso, k.publicar FROM oauth_conexiones k JOIN oauth_clientes c ON c.id = k.cliente_id "
                                "WHERE k.usuario_id = $1 AND k.revocado IS NULL ORDER BY coalesce(k.ultimo_uso, k.creado) DESC", usuario["id"])
    return {"url_mcp": recurso() if base() else None,
            "conexiones": [{"id": str(f["id"]), "app": f["nombre"], "sitio": f["sitio"], "creado": f["creado"].isoformat(), "publicar": f["publicar"],
                            "ultimo_uso": f["ultimo_uso"].isoformat() if f["ultimo_uso"] else None} for f in filas]}


class PermisoPublicar(BaseModel):
    publicar: bool


@conexiones.patch("/{cid}")
async def cambiar_conexion(cid: str, d: PermisoPublicar, request: Request, usuario=Depends(usuario_actual)):
    """Permiso «Publicar» de una app conectada (publicar_assets del MCP). Apagado por defecto."""
    _solo_navegador(request)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("UPDATE oauth_conexiones k SET publicar = $3 FROM oauth_clientes c WHERE c.id = k.cliente_id AND k.id = $1 "
                               "AND k.usuario_id = $2 AND k.revocado IS NULL RETURNING k.id, c.nombre", parsear_uuid(cid), usuario["id"], d.publicar)
        if not f:
            raise HTTPException(404, {"error": "Esa conexión no existe.", "code": "not_found"})
        await auditar(con, "plataforma", "token_permiso", request, usuario_id=usuario["id"], detalle={"app": f["nombre"], "publicar": d.publicar})
    return {"ok": True, "publicar": d.publicar}


@conexiones.delete("/{cid}")
async def quitar_conexion(cid: str, request: Request, usuario=Depends(usuario_actual)):
    _solo_navegador(request)
    async with db.pool.acquire() as con, con.transaction():
        f = await con.fetchrow("SELECT k.id, c.nombre FROM oauth_conexiones k JOIN oauth_clientes c ON c.id = k.cliente_id "
                               "WHERE k.id = $1 AND k.usuario_id = $2 AND k.revocado IS NULL", parsear_uuid(cid), usuario["id"])
        if not f:
            raise HTTPException(404, {"error": "Esa conexión no existe.", "code": "not_found"})
        await _revocar_conexion(con, f["id"])
        await auditar(con, "plataforma", "oauth_revocar", request, usuario_id=usuario["id"], detalle={"app": f["nombre"], "por": "persona"})
    return {"ok": True}
