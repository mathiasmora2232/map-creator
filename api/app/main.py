"""Map Creator: API + sitio (landing, cuenta, panel) + editor, todo en un proceso.

    uvicorn app.main:app --reload            (desde api/, con DATABASE_URL apuntando a Postgres)
"""
import json
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote, urlparse

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import codigos, config, db
from .rutas import acceso, adjuntos, admin, asistente, fallos, tokens_admin, biblioteca, cuenta, editor_datos, encargos, historial, intercambio, invitaciones, juegos, personajes, piezas, plantillas, proyectos, sesiones_asistente, tokens
from . import personajes as personajes_base
from . import mcp_servidor, mcp_admin, oauth
from . import ajustes, errores
from . import permisos
from . import novedades
from .seguridad import auditar, borrar_cookies, poner_cookies, usuario_opcional, usuario_sesion, verificado

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def vida(_app):
    config.DIR_ARCHIVOS.mkdir(parents=True, exist_ok=True)
    errores.instalar()       # errores recientes para el MCP de administración
    await db.abrir()
    try:
        await ajustes.cargar()   # ajustes cambiados en caliente (tabla ajustes)
    except Exception:
        logging.getLogger("ajustes").exception("no se pudieron cargar los ajustes guardados")
    try:
        n = await biblioteca.sincronizar_sistema()
        if n:
            logging.getLogger("biblioteca").info("biblioteca: %d assets del sistema", n)
    except Exception:
        logging.getLogger("biblioteca").exception("no se pudo sincronizar la biblioteca del sistema")
    try:
        n = await biblioteca.separar_barras_guardadas()
        if n:
            logging.getLogger("biblioteca").info("biblioteca: barra de vida separada en %d modelos guardados", n)
    except Exception:
        logging.getLogger("biblioteca").exception("no se pudo separar la barra de vida de los modelos guardados")
    try:
        await personajes_base.sincronizar_base()
    except Exception:
        logging.getLogger("personajes").exception("no se pudieron cargar los personajes de la base")
    encargos.arrancar()      # trabajador del asistente: los encargos corren en el servidor
    try:
        async with mcp_servidor.mcp.session_manager.run(), mcp_admin.mcp.session_manager.run():   # MCP en /mcp y /mcp/admin
            yield
    finally:
        await encargos.parar()
        await db.cerrar()


app = FastAPI(title="Map Creator", version="1.0.0", lifespan=vida, docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=2048)  # mapa_complejo.json: 2,3 MB → ~300 KB


@app.middleware("http")
async def cabeceras_y_origen(request: Request, siguiente):
    """Un solo middleware (encadenar dos de Starlette a veces truncaba las respuestas que corta el primero):
    - defensa CSRF además de SameSite=Lax: lo que escribe tiene que venir de esta misma web;
    - los .js y .css de /sitio se revalidan siempre (con ?v= cambian de URL en cada despliegue y sin él no se quedan viejos)."""
    if request.scope["path"] in ("/mcp", "/mcp/admin"):   # los servidores MCP viven en /mcp/ y /mcp/admin/: los clientes suelen llamar sin la barra
        request.scope["path"] += "/"
    await ajustes.refrescar()      # ajustes en caliente que cambió otro proceso (como mucho cada 30 s)
    es_admin_mcp = request.scope["path"].startswith("/mcp/admin/")
    if es_admin_mcp:
        # MCP de administración: IP para los tokens limitados por IP y límite propio de peticiones por token
        mcp_admin.ip_peticion.set(codigos.ip_cliente(request) or (request.client.host if request.client else None))
        if not mcp_admin.limitar(request.headers.get("authorization", "")):
            return JSONResponse({"error": "Demasiadas peticiones al MCP de administración: espera un minuto.", "code": "resource_exhausted"}, 429,
                                headers={"Retry-After": "60"})
    # /mcp/ no entra con cookies, solo con «Authorization: Bearer» (lo exige el SDK), así que el CSRF no aplica: claude.ai llama desde su
    # servidor con «Origin: https://claude.ai» y esta defensa lo cortaba con 403 «permission_denied». Token, registro y revocar de OAuth
    # los llaman otras webs y clientes y llevan su propia comprobación; aceptar en /oauth/authorize, también (token CSRF de cookie y campo).
    if request.method not in ("GET", "HEAD", "OPTIONS") and not request.scope["path"].startswith("/mcp/") \
            and request.scope["path"] not in ("/oauth/token", "/oauth/register", "/oauth/revoke", "/oauth/authorize"):
        origen = request.headers.get("origin")
        if origen and urlparse(origen).netloc != request.headers.get("host"):
            return JSONResponse({"error": "Origen no permitido", "code": "permission_denied"}, 403)
    # enlaces del MCP: salen del origen por el que entró la petición (si no hay OO_URL_PUBLICA)
    mcp_servidor.origen_peticion.set(mcp_servidor.origen_valido(request.url.scheme, request.headers.get("host")))
    # permisos por sección (permisos.REGLAS): lo que el administrador no le dio a esta persona no llega a la ruta
    ruta, usuario = request.scope["path"], None
    if ruta.startswith(("/api/", "/mcp/")) and not ruta.startswith(("/api/cuenta/entrar", "/api/cuenta/registro", "/api/salud")):
        usuario = await usuario_opcional(request)
        negado = permisos.permitido(usuario, request.method, ruta)
        if negado is not None:
            respuesta = JSONResponse(negado.detail, negado.status_code)
            _cookies_sesion(request, respuesta)
            return respuesta
    respuesta = await siguiente(request)
    _cookies_sesion(request, respuesta)
    if ruta.startswith("/mcp/") and respuesta.status_code == 401 and oauth.base():
        respuesta.headers["WWW-Authenticate"] = oauth.www_authenticate(admin=es_admin_mcp)   # descubrimiento OAuth (RFC 9728), con el scope

    if usuario is not None and respuesta.status_code < 400:
        ev = permisos.evento(request.method, ruta)
        if ev:   # registro de la plataforma: quién hizo qué y cuándo
            async with db.pool.acquire() as con:
                await auditar(con, "plataforma", ev, request, usuario_id=usuario["id"], detalle={"ruta": ruta})
    if request.url.path.startswith("/sitio/img/"):   # imágenes y video de la portada: no llevan ?v=, un día basta
        respuesta.headers["Cache-Control"] = "public, max-age=86400"
    elif request.url.path.startswith("/sitio/"):
        respuesta.headers["Cache-Control"] = "no-cache"
    if request.url.path.startswith(("/api/", "/_blob/", "/app", "/editor", "/creador", "/personajes", "/mcp")):
        respuesta.headers["X-Robots-Tag"] = "noindex, nofollow"   # lo de dentro (también lo publicado) solo es para quien tiene cuenta
    return respuesta


def _cookies_sesion(request: Request, respuesta) -> None:
    """Cookies que dejó usuario_opcional: las nuevas tras una renovación, o borrar las que ya no valen (salvo que la ruta acabe de
    poner otras, como al entrar)."""
    st = request.state
    if getattr(st, "cookies_nuevas", None):
        poner_cookies(respuesta, *st.cookies_nuevas)
    elif getattr(st, "cookies_borrar", False) and not any(config.COOKIE_ACCESO in v for v in respuesta.headers.getlist("set-cookie")):
        borrar_cookies(respuesta)


@app.exception_handler(HTTPException)
async def error_http(_request, exc: HTTPException):
    # El editor espera {error, code} en la raíz (como el servidor local), no {"detail": …}.
    cuerpo = exc.detail if isinstance(exc.detail, dict) else {"error": str(exc.detail), "code": "error"}
    return JSONResponse(cuerpo, exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def error_validacion(_request, exc: RequestValidationError):
    campos = ", ".join(str(e["loc"][-1]) for e in exc.errors())
    return JSONResponse({"error": "Revisa estos campos: %s." % campos, "code": "invalid_argument", "campos": exc.errors()}, 400)


app.include_router(cuenta.router)
app.include_router(cuenta.publico)
app.include_router(invitaciones.router)
app.include_router(admin.router)
app.include_router(acceso.publico)
app.include_router(acceso.admin)
app.include_router(fallos.router)
app.include_router(fallos.admin)
app.include_router(plantillas.router)
app.include_router(proyectos.router)
app.include_router(editor_datos.router)
app.include_router(asistente.router)
app.include_router(adjuntos.router)
app.include_router(asistente.panel)
app.include_router(encargos.router)
app.include_router(sesiones_asistente.router)
app.include_router(biblioteca.router)
app.include_router(personajes.router)
app.include_router(piezas.router)
app.include_router(historial.router)
app.include_router(tokens.router)
app.include_router(tokens_admin.router)
app.include_router(oauth.router)
app.include_router(oauth.conexiones)
app.include_router(intercambio.router)
app.include_router(juegos.carpetas)
app.include_router(juegos.juegos)
app.mount("/mcp/admin", mcp_admin.app)     # antes que /mcp: si no, /mcp se lo quedaría
app.mount("/mcp", mcp_servidor.app)


@app.get("/api/salud")
async def salud():
    async with db.pool.acquire() as con:
        await con.fetchval("SELECT 1")
    return {"ok": True, **novedades.actual()}


@app.get("/api/novedades")
async def ver_novedades(usuario=Depends(usuario_sesion)):
    """Versión actual, historial para la página Novedades y la última que vio esta persona (preferencias.novedades_vista;
    se marca con PATCH /api/cuenta/yo como cualquier preferencia)."""
    async with db.pool.acquire() as con:
        prefs = json.loads(await con.fetchval("SELECT preferencias FROM usuarios WHERE id = $1", usuario["id"]) or "{}")
    return {**novedades.actual(), "vista": prefs.get("novedades_vista"), "versiones": novedades.versiones()}


# ───────────────────────── Sitio ─────────────────────────
PAGINAS = {"/": "index.html", "/entrar": "entrar.html", "/registro": "registro.html", "/app": "app.html",
           "/verificar": "verificar.html", "/recuperar": "recuperar.html", "/creador": "creador.html",
           "/personajes": "personajes.html"}
PRIVADAS = {"/app", "/verificar", "/creador", "/personajes"}


# Versión de los archivos del sitio: cambia con cada despliegue (fecha de modificación de sitio/ y editor/). Se añade como ?v= a los
# <script> y <link> de las páginas: así un proxy o CDN (Cloudflare guarda los .js y .css horas) nunca sirve una copia vieja.
def _version_estaticos() -> str:
    import hashlib
    h = hashlib.sha1()
    for raiz in (config.DIR_SITIO, config.DIR_EDITOR):
        for f in sorted(raiz.rglob("*")):
            if f.is_file() and f.suffix in (".js", ".css", ".html") and "local" not in f.parts:
                h.update(f.name.encode()); h.update(str(f.stat().st_mtime_ns).encode())
    return h.hexdigest()[:10]


VERSION_ESTATICOS = _version_estaticos()
_RE_RECURSO = re.compile(r'((?:src|href)=")(/sitio/[^"?#]+\.(?:js|css))(")')
_RE_EDITOR = re.compile(r'((?:src|href)=")((?:js|css)/[^"?#]+\.(?:js|css))(")')


def _html_versionado(ruta: Path, editor: bool = False) -> Response:
    html = ruta.read_text(encoding="utf-8")
    html = _RE_RECURSO.sub(lambda m: m.group(1) + m.group(2) + "?v=" + VERSION_ESTATICOS + m.group(3), html)
    if editor:
        html = _RE_EDITOR.sub(lambda m: m.group(1) + m.group(2) + "?v=" + VERSION_ESTATICOS + m.group(3), html)
    return Response(html, media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})


def _pagina(nombre):
    return _html_versionado(config.DIR_SITIO / nombre)


def _siguiente_seguro(request: Request) -> str:
    """?siguiente= solo si es una ruta de esta misma web (evita redirigir a otro dominio)."""
    s = request.query_params.get("siguiente", "")
    return s if s.startswith("/") and not s.startswith("//") and "\\" not in s else "/app"


def _a_verificar(siguiente: str):
    return RedirectResponse("/verificar?siguiente=" + quote(siguiente, safe=""), 302)


for _ruta, _archivo in PAGINAS.items():
    async def _servir(request: Request, _r=_ruta, _a=_archivo):
        u = await usuario_opcional(request)
        if _r in PRIVADAS and u is None:
            return RedirectResponse("/entrar?siguiente=" + quote(_r), 302)
        if _r in ("/app", "/creador", "/personajes") and not verificado(u):
            return _a_verificar(_r)
        if _r == "/verificar" and verificado(u):
            return RedirectResponse(_siguiente_seguro(request), 302)
        if _r in ("/entrar", "/registro") and u is not None:
            return RedirectResponse(_siguiente_seguro(request) if verificado(u) else "/verificar", 302)
        return _pagina(_a)
    app.add_api_route(_ruta, _servir, methods=["GET"], include_in_schema=False)


@app.get("/robots.txt", include_in_schema=False)
async def robots():
    # Los buscadores solo ven la portada: lo publicado en las bibliotecas es para personas con cuenta.
    return Response("User-agent: *\nAllow: /$\nDisallow: /\n", media_type="text/plain")


@app.get("/invitacion/{token}", include_in_schema=False)
async def pagina_invitacion(token: str):
    # Pública: la página pide los datos a /api/invitacion/<token> y ofrece entrar, crear la cuenta o unirse.
    r = _html_versionado(config.DIR_SITIO / "invitacion.html")
    r.headers["Cache-Control"] = "no-store"; r.headers["Referrer-Policy"] = "same-origin"
    return r

app.mount("/sitio", StaticFiles(directory=config.DIR_SITIO), name="sitio")


# ───────────────────────── Editor ─────────────────────────
# Solo lo que necesita el navegador. editor/local/ (servidor local, datos_usuario, herramientas del juego) no se sirve nunca.
CARPETAS_EDITOR = {"css", "js", "mapas", "img", "wasm"}
EXT_EDITOR = {".js", ".css", ".json", ".png", ".svg", ".webp", ".jpg", ".woff2", ".wasm"}


@app.get("/editor", include_in_schema=False)
async def editor_sin_barra(request: Request):
    return RedirectResponse("/editor/" + ("?" + request.url.query if request.url.query else ""), 301)


@app.get("/editor/", include_in_schema=False)
async def editor_index(request: Request):
    u = await usuario_opcional(request)
    siguiente = "/editor/" + ("?" + request.url.query if request.url.query else "")
    if u is None:
        return RedirectResponse("/entrar?siguiente=" + quote(siguiente, safe=""), 302)
    if not verificado(u):
        return _a_verificar(siguiente)
    return _html_versionado(config.DIR_EDITOR / "index.html", editor=True)


@app.get("/editor/{ruta:path}", include_in_schema=False)
async def editor_estatico(ruta: str):
    partes = Path(ruta).parts
    raiz = config.DIR_EDITOR.resolve()
    archivo = (raiz / ruta).resolve()
    if (not partes or partes[0] not in CARPETAS_EDITOR or archivo.suffix.lower() not in EXT_EDITOR
            or raiz not in archivo.parents or not archivo.is_file()):
        raise HTTPException(404, {"error": "No existe", "code": "not_found"})
    return FileResponse(archivo, headers={"Cache-Control": "no-cache"})
