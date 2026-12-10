"""OAuth del conector (api/app/oauth.py): descubrimiento, registro dinámico, PKCE, pantalla de permiso con CSRF, canje, refresco que rota,
reutilización del código y del refresco, revocación, Cuenta → Conexiones, permisos de sección y cuenta suspendida. Sin red externa.

Contra un servidor de PRUEBA con OO_URL_PUBLICA igual a su propia dirección y OO_ADMINS=admin-prueba@prueba.test, por ejemplo:
    OO_URL_PUBLICA=http://127.0.0.1:8078 uvicorn app.main:app --port 8078
    python api/pruebas/prueba_oauth.py http://127.0.0.1:8078
"""
import asyncio
import base64
import hashlib
import html
import json
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import BASE, Cliente  # noqa: E402


def comprobar(cond, texto, extra=None):
    cliente.comprobar(bool(cond), texto + ("" if cond or extra is None else "  → %r" % (extra,)))
from prueba_mcp_permisos import ADMIN, Mcp, cuenta, permisos  # noqa: E402

VUELTA = "http://127.0.0.1:33418/callback"


class SinRedirigir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def pkce():
    v = secrets.token_urlsafe(48)
    return v, base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b"=").decode()


def form(ruta, datos, cab=None):
    """POST de formulario sin cookies (como el cliente OAuth, desde otro sitio)."""
    req = urllib.request.Request(BASE + ruta, data=urllib.parse.urlencode(datos).encode(), method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded", **(cab or {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def sin_redirigir(c: Cliente, metodo, ruta, datos=None, cab=None):
    """Petición con las cookies de `c` que NO sigue redirecciones: devuelve (status, Location, cuerpo)."""
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(c.op.handlers[[type(h).__name__ for h in c.op.handlers].index("HTTPCookieProcessor")].cookiejar), SinRedirigir)
    cuerpo = urllib.parse.urlencode(datos).encode() if datos is not None else None
    h = dict(cab or {})
    if cuerpo is not None:
        h["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(BASE + ruta, data=cuerpo, method=metodo, headers=h)
    try:
        with op.open(req) as r:
            return r.status, r.headers.get("Location", ""), r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Location", ""), e.read().decode()


def qs(location):
    return dict(urllib.parse.parse_qsl(urllib.parse.urlparse(location).query))


def registrar(nombre="Claude de prueba", **extra):
    st, c = cliente.Cliente().j("POST", "/oauth/register", {"client_name": nombre, "redirect_uris": [VUELTA], "token_endpoint_auth_method": "none",
                                                          "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"], **extra})
    return st, c


def params(cid, reto, **k):
    p = {"response_type": "code", "client_id": cid, "redirect_uri": VUELTA, "code_challenge": reto, "code_challenge_method": "S256",
         "state": "st-123", "scope": "mapas", "resource": BASE + "/mcp"}
    p.update(k)
    return {a: b for a, b in p.items() if b is not None}


def autorizar(c: Cliente, cid, reto, decision="aceptar", **k):
    """Abre la pantalla de permiso con la sesión de `c` y pulsa el botón. Devuelve (status, Location del POST, html del GET)."""
    q = urllib.parse.urlencode(params(cid, reto, **k))
    st, loc, cuerpo = sin_redirigir(c, "GET", "/oauth/authorize?" + q)
    if st != 200:
        return st, loc, cuerpo
    campos = dict(re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', cuerpo))
    campos = {a: html.unescape(b) for a, b in campos.items()}
    campos["decision"] = decision
    st2, loc2, _ = sin_redirigir(c, "POST", "/oauth/authorize", campos, {"Origin": BASE})
    return st2, loc2, cuerpo


async def rechazado(token, herramienta="quien_soy") -> bool:
    """True si el MCP no deja usar este token (401, o error en la herramienta). Con HTTP directo: el cliente MCP oficial deja colgada su
    tarea si la conexión falla al abrir, y eso cancela la siguiente."""
    st, _, d = Cliente().pedir("POST", "/mcp/", json_={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": herramienta, "arguments": {}}},
                               cab={"Accept": "application/json, text/event-stream", "Authorization": "Bearer " + token})
    if st != 200:
        return True
    try:
        r = json.loads(d)
    except ValueError:
        return True
    return "error" in r or bool((r.get("result") or {}).get("isError"))


async def main():
    # ── descubrimiento
    c0 = Cliente()
    st, h, _ = c0.pedir("POST", "/mcp/", json_={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
                        cab={"Accept": "application/json, text/event-stream"})
    www = h.get("www-authenticate") or h.get("WWW-Authenticate") or ""
    comprobar(st == 401 and 'resource_metadata="%s/.well-known/oauth-protected-resource/mcp"' % BASE in www and 'scope="mapas"' in www,
              "sin token, /mcp responde 401 con resource_metadata y scope: %s" % www)
    for ruta in ("/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"):
        st, d = c0.j("GET", ruta)
        comprobar(st == 200 and d["resource"] == BASE + "/mcp" and d["authorization_servers"] == [BASE], "metadatos del recurso en " + ruta)
    for ruta in ("/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"):
        st, d = c0.j("GET", ruta)
        comprobar(st == 200 and d["code_challenge_methods_supported"] == ["S256"] and d["token_endpoint"] == BASE + "/oauth/token"
                  and d["registration_endpoint"] == BASE + "/oauth/register", "metadatos del servidor en " + ruta)
    st, h, _ = c0.pedir("GET", "/.well-known/oauth-authorization-server", cab={"Host": "malo.example"})
    comprobar(st == 200, "con otra cabecera Host las direcciones siguen saliendo de OO_URL_PUBLICA")

    # ── registro dinámico (el límite por IP y hora se prueba al final; antes se borran los registros recientes de esta prueba)
    import os
    if os.environ.get("DATABASE_URL"):
        import asyncpg
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        await con.execute("UPDATE oauth_clientes SET creado = creado - interval '2 hours' WHERE creado > now() - interval '1 hour'")
        await con.close()
    for malo, txt in (({"redirect_uris": ["http://otro.example/cb"]}, "http a otro host"), ({"redirect_uris": ["https://a.example/cb#x"]}, "con fragmento"),
                      ({"redirect_uris": []}, "sin vueltas"), ({"redirect_uris": ["javascript:alert(1)"]}, "javascript:"),
                      ({"redirect_uris": [VUELTA], "grant_types": ["client_credentials"]}, "grant_type raro")):
        st, d = cliente.Cliente().j("POST", "/oauth/register", malo)
        comprobar(st == 400 and d.get("error", "").startswith("invalid"), "registro rechazado: " + txt)
    st, app = registrar()
    comprobar(st == 201 and app["client_id"].startswith("mcapp_") and "client_secret" not in app, "registro de un cliente público")
    cid = app["client_id"]
    st, conf = registrar("Con secreto", token_endpoint_auth_method="client_secret_post")
    comprobar(st == 201 and conf.get("client_secret"), "un cliente que pide client_secret_post recibe su secreto")
    st, _ = cliente.Cliente().j("POST", "/oauth/register", {"redirect_uris": ["https://claude.ai/api/mcp/auth_callback"]}, cab={"Origin": "https://claude.ai"})
    comprobar(st == 201, "el registro se puede llamar desde otra web (no lo frena la defensa CSRF del resto)")

    # ── autorizar
    ana, ana_id = cuenta("oauth-ana")
    adm, _ = cuenta("admin", ADMIN)
    ver, reto = pkce()
    st, loc, _ = sin_redirigir(Cliente(), "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto)))
    comprobar(st == 302 and loc.startswith("/entrar?siguiente=%2Foauth%2Fauthorize"), "sin sesión, manda a entrar y vuelve aquí")
    st, loc, cuerpo = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto, redirect_uri="https://malo.example/cb")))
    comprobar(st == 400 and not loc, "una vuelta que no registró: error en pantalla, no redirige a ningún sitio")
    st, loc, _ = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params("mcapp_no-existe", reto)))
    comprobar(st == 400 and not loc, "un cliente desconocido: error en pantalla")
    st, loc, _ = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto, code_challenge_method="plain")))
    comprobar(st == 302 and qs(loc).get("error") == "invalid_request" and qs(loc).get("state") == "st-123", "sin S256 vuelve con invalid_request")
    st, loc, _ = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, None, code_challenge=None)))
    comprobar(st == 302 and qs(loc).get("error") == "invalid_request", "sin PKCE vuelve con invalid_request")
    st, loc, _ = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto, resource="https://otro.example/mcp")))
    comprobar(st == 302 and qs(loc).get("error") == "invalid_target", "un resource que no es este MCP: invalid_target")
    st, loc, cuerpo = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto, resource=None)))
    comprobar(st == 200 and "quiere usar tu Map Creator" in cuerpo, "sin resource (RFC 8707 lo deja opcional): pantalla de permiso para este MCP")

    st, loc, pagina = autorizar(ana, cid, reto, decision="cancelar")
    comprobar("Claude de prueba quiere usar tu Map Creator" in pagina and "Nunca publica" in pagina, "la pantalla de permiso dice quién y qué podrá hacer")
    comprobar(st == 302 and qs(loc).get("error") == "access_denied", "cancelar vuelve con access_denied")
    # CSRF: un formulario sin la cookie (otra web) no vale
    q = params(cid, reto)
    st, _, _ = sin_redirigir(Cliente(), "POST", "/oauth/authorize", dict(q, csrf="x", decision="aceptar"))
    comprobar(st in (401, 403), "aceptar sin la cookie CSRF ni sesión: rechazado")
    _, _, pagina = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(q))
    campos = {a: html.unescape(b) for a, b in re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', pagina)}
    st, _, _ = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos, decision="aceptar"), {"Origin": "https://malo.example"})
    comprobar(st == 403, "aceptar desde otro origen: rechazado")
    st, _, _ = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos, csrf="otro", decision="aceptar"), {"Origin": BASE})
    comprobar(st == 403, "aceptar con un token CSRF que no es el de la cookie: rechazado")
    comprobar('content="no-referrer"' not in pagina and 'name="referrer" content="same-origin"' in pagina,
              "la pantalla de permiso no usa no-referrer (con él los navegadores mandan «Origin: null» al aceptar)")
    # «Origin: null» (falló en producción: el middleware lo cortaba con «Origen no permitido»): deciden la cookie CSRF y el campo
    st, _, _ = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos, csrf="otro", decision="aceptar"), {"Origin": "null"})
    comprobar(st == 403, "Origin null con un token CSRF que no es el de la cookie: rechazado")
    _, _, pag_n = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(q))
    campos_n = {a: html.unescape(b) for a, b in re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', pag_n)}
    st, loc_n, cuerpo_n = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos_n, decision="aceptar"), {"Origin": "null"})
    comprobar(st == 302 and qs(loc_n).get("code", "").startswith("mcc_"), "Origin null con la cookie y el campo bien: acepta", (st, cuerpo_n[:200]))
    _, _, pag_r = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(q))
    campos_r = {a: html.unescape(b) for a, b in re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', pag_r)}
    st, loc_r, cuerpo_r = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos_r, decision="aceptar"), {"Origin": BASE})
    comprobar(st == 302 and qs(loc_r).get("code", "").startswith("mcc_"), "con el Origin real: acepta", (st, cuerpo_r[:200]))
    _, _, pag_s = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(q))
    campos_s = {a: html.unescape(b) for a, b in re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', pag_s)}
    st, loc_s, _ = sin_redirigir(ana, "POST", "/oauth/authorize", dict(campos_s, decision="aceptar"))
    comprobar(st == 302 and qs(loc_s).get("code"), "sin cabecera Origin: acepta (decide el CSRF)")
    for pag in ("/recuperar", "/verificar", "/invitacion/x"):
        _, h, cuerpo = Cliente().pedir("GET", pag)
        comprobar(b'content="no-referrer"' not in cuerpo and (h.get("Referrer-Policy") or h.get("referrer-policy") or "") != "no-referrer",
                  "%s no usa no-referrer" % pag)

    st, loc, _ = autorizar(ana, cid, reto)
    v = qs(loc)
    comprobar(st == 302 and loc.startswith(VUELTA) and v.get("code", "").startswith("mcc_") and v.get("state") == "st-123" and v.get("iss") == BASE,
              "aceptar vuelve a la app con code, state e iss")
    codigo = v.get("code", "")

    # ── canje
    st, d = form("/oauth/token", {"grant_type": "authorization_code", "code": codigo, "redirect_uri": VUELTA, "client_id": cid, "code_verifier": "x" * 50})
    comprobar(st == 400 and d.get("error") == "invalid_grant", "un code_verifier que no es: invalid_grant (y el código queda gastado)")
    _, loc, _ = autorizar(ana, cid, reto)
    codigo = qs(loc)["code"]
    st, d = form("/oauth/token", {"grant_type": "authorization_code", "code": codigo, "redirect_uri": VUELTA, "client_id": conf["client_id"], "code_verifier": ver,
                                  "client_secret": conf["client_secret"]})
    comprobar(st == 400 and d.get("error") == "invalid_grant", "el código de otro cliente no vale")
    _, loc, _ = autorizar(ana, cid, reto)
    codigo = qs(loc)["code"]
    st, tok = form("/oauth/token", {"grant_type": "authorization_code", "code": codigo, "redirect_uri": VUELTA, "client_id": cid, "code_verifier": ver,
                                    "resource": BASE + "/mcp"}, {"Origin": "https://claude.ai"})
    comprobar(st == 200 and tok["access_token"].startswith("mco_") and tok["refresh_token"].startswith("mcr_") and tok["expires_in"] == 3600
              and tok["token_type"] == "Bearer", "canje: acceso de 1 h y refresco")

    # ── el token sirve en el MCP y solo ahí
    async with Mcp(tok["access_token"]) as m:
        r = await m.llamar("quien_soy")
        comprobar(r.get("id") == ana_id, "el token OAuth entra al MCP como su usuario")
        p = await m.llamar("crear_mapa", nombre="Por OAuth")
        comprobar("_error" not in p, "y puede escribir con sus permisos")
    st, _ = Cliente().j("GET", "/api/proyectos", cab={"Authorization": "Bearer " + tok["access_token"]})
    comprobar(st == 401, "el token OAuth no vale para la API REST (su recurso es el MCP)")
    st, a = adm.j("GET", f"/api/admin/auditoria?tipo=plataforma&usuario={ana_id}&limite=50")
    evs = a.get("eventos", []) if st == 200 else []
    comprobar(any(e["evento"] == "oauth_conectar" and (e["detalle"] or {}).get("app") == "Claude de prueba" for e in evs), "el registro apunta la conexión, con la app")
    comprobar(any(e["evento"] == "mcp_herramienta" and (e["detalle"] or {}).get("app") == "Claude de prueba" for e in evs), "…y las escrituras del conector, con el nombre de la app")

    # ── reutilizar el código: se corta lo que salió de él
    st, d = form("/oauth/token", {"grant_type": "authorization_code", "code": codigo, "redirect_uri": VUELTA, "client_id": cid, "code_verifier": ver})
    comprobar(st == 400 and d.get("error") == "invalid_grant", "un código ya usado no vale")
    comprobar(await rechazado(tok["access_token"], "quien_soy"), "…y los tokens que salieron de él quedan revocados")

    # ── refresco que rota
    _, loc, _ = autorizar(ana, cid, reto)
    st, tok = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": VUELTA, "client_id": cid, "code_verifier": ver})
    st, tok2 = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": cid})
    comprobar(st == 200 and tok2["refresh_token"] != tok["refresh_token"] and tok2["access_token"] != tok["access_token"], "refrescar da otro par")
    st, d = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": tok2["refresh_token"], "client_id": conf["client_id"],
                                  "client_secret": conf["client_secret"]})
    comprobar(st == 400, "el refresco de otro cliente no vale")
    st, d = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": cid})
    comprobar(st == 400 and d.get("error") == "invalid_grant", "el refresco viejo ya no vale (dentro de la gracia no revoca)")
    async with Mcp(tok2["access_token"]) as m:
        comprobar((await m.llamar("quien_soy")).get("id") == ana_id, "el acceso nuevo funciona")

    # ── cliente con secreto: sin secreto no canjea; con Basic sí
    _, loc, _ = autorizar(ana, conf["client_id"], reto)
    st, d = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": VUELTA, "client_id": conf["client_id"], "code_verifier": ver})
    comprobar(st == 401 and d.get("error") == "invalid_client", "un cliente con secreto no canjea sin él")
    _, loc, _ = autorizar(ana, conf["client_id"], reto)
    basic = base64.b64encode(("%s:%s" % (conf["client_id"], conf["client_secret"])).encode()).decode()
    st, tc = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": VUELTA, "code_verifier": ver},
                  {"Authorization": "Basic " + basic})
    comprobar(st == 200 and tc.get("access_token"), "con client_secret_basic canjea")

    # ── permisos de sección: mandan los del panel en el momento
    permisos(adm, ana_id, {"mapas": "ver"})
    async with Mcp(tok2["access_token"]) as m:
        r = await m.llamar("crear_mapa", nombre="No debería")
        comprobar("_error" in r, "si el admin le quita «Mapas: editar», el conector deja de poder editar sin tocar el token")
        comprobar("_error" not in await m.llamar("listar_mapas"), "…pero sigue pudiendo leer")
    permisos(adm, ana_id, {"mapas": None, "mcp": "ninguno"})
    comprobar(await rechazado(tok2["access_token"], "listar_mapas"), "sin la sección MCP, nada")
    _, _, cuerpo = sin_redirigir(ana, "GET", "/oauth/authorize?" + urllib.parse.urlencode(params(cid, reto)))
    comprobar("no tiene acceso al MCP" in cuerpo, "sin la sección MCP tampoco puede conectar apps nuevas")
    permisos(adm, ana_id, {"mcp": None})

    # ── cuenta suspendida corta todo
    adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"suspendido": True})
    comprobar(await rechazado(tok2["access_token"], "quien_soy"), "con la cuenta suspendida, el token no vale")
    st, d = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": tok2["refresh_token"], "client_id": cid})
    comprobar(st == 400, "…ni se puede refrescar")
    adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"suspendido": False})
    ana, _ = cuenta("oauth-ana", "oauth-ana-%s@prueba.test" % __import__("prueba_mcp_permisos").suf)

    # ── Cuenta → Conexiones
    st, cx = ana.j("GET", "/api/cuenta/conexiones")
    comprobar(st == 200 and cx["url_mcp"] == BASE + "/mcp" and any(c["app"] == "Claude de prueba" for c in cx["conexiones"]), "Cuenta → Conexiones lista las apps")
    st, _ = Cliente().j("GET", "/api/cuenta/conexiones", cab={"Authorization": "Bearer " + tok2["access_token"]})
    comprobar(st == 401, "las conexiones no se ven con un token OAuth")
    mia = [c for c in cx["conexiones"] if c["app"] == "Claude de prueba"]
    # permiso «Publicar» (publicar_assets): apagado al conectar; se enciende desde la cuenta y el MCP lo ve en la llamada siguiente
    comprobar(mia and all(c.get("publicar") is False for c in mia), "una app conectada viene sin el permiso «Publicar»")
    nada = "00000000-0000-0000-0000-000000000000"
    async with Mcp(tok2["access_token"]) as m:
        r = await m.llamar("publicar_assets", ids=[nada], dry_run=True)
        comprobar(r.get("permiso_publicar") is False, "…y el MCP lo sabe (dry_run avisa del permiso)", r)
        e = await m.llamar("publicar_assets", ids=[nada])
        comprobar("_error" in e and "Cuenta → Conexiones" in e["_error"], "…y publicar dice dónde activarlo", e)
        for c in mia:
            st, _ = ana.j("PATCH", "/api/cuenta/conexiones/" + c["id"], {"publicar": True})
        comprobar(st == 200, "se enciende desde Cuenta → Conexiones")
        r = await m.llamar("publicar_assets", ids=[nada], dry_run=True)
        comprobar("permiso_publicar" not in r and r["resultados"][0]["estado"] == "rechazado", "con el permiso, el MCP ya no avisa (el id no existe)", r)
    st, _ = Cliente().j("PATCH", "/api/cuenta/conexiones/" + mia[0]["id"], {"publicar": False}, cab={"Authorization": "Bearer " + tok2["access_token"]})
    comprobar(st == 401, "el permiso no se cambia con un token OAuth")
    for c in mia:
        st, _ = ana.j("DELETE", "/api/cuenta/conexiones/" + c["id"])
    comprobar(st == 200, "quitar una app desde la cuenta")
    comprobar(await rechazado(tok2["access_token"], "quien_soy"), "…y su token deja de valer al momento")
    otro, _ = cuenta("oauth-otro")
    st, _ = otro.j("DELETE", "/api/cuenta/conexiones/" + cx["conexiones"][0]["id"])
    comprobar(st == 404, "nadie quita las conexiones de otra persona")
    st, _ = otro.j("PATCH", "/api/cuenta/conexiones/" + cx["conexiones"][0]["id"], {"publicar": True})
    comprobar(st == 404, "nadie cambia el permiso de las conexiones de otra persona")

    # ── revocar (RFC 7009)
    _, loc, _ = autorizar(ana, cid, reto)
    st, t3 = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": VUELTA, "client_id": cid, "code_verifier": ver})
    st, _ = form("/oauth/revoke", {"token": t3["refresh_token"], "client_id": cid})
    comprobar(st == 200, "revocar responde 200")
    comprobar(await rechazado(t3["access_token"], "quien_soy"), "revocar el refresco corta también el acceso")
    st, _ = form("/oauth/revoke", {"token": "mcr_no-existe", "client_id": cid})
    comprobar(st == 200, "revocar algo que no existe también responde 200")
    st, d = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": t3["refresh_token"], "client_id": cid})
    comprobar(st == 400, "un refresco revocado no vale")

    # ── reusar un refresco pasada la gracia revoca la conexión (simulado: se marca como usado hace rato)
    _, loc, _ = autorizar(ana, cid, reto)
    st, t4 = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": VUELTA, "client_id": cid, "code_verifier": ver})
    st, t5 = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": t4["refresh_token"], "client_id": cid})
    if os.environ.get("DATABASE_URL"):
        import asyncpg
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        await con.execute("UPDATE oauth_tokens SET usado = now() - interval '5 minutes' WHERE hash = $1", hashlib.sha256(t4["refresh_token"].encode()).digest())
        await con.close()
        st, d = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": t4["refresh_token"], "client_id": cid})
        comprobar(await rechazado(t5["access_token"]), "reusar un refresco ya cambiado (pasada la gracia) revoca toda la conexión")
    else:
        print("(sin DATABASE_URL: no se prueba el reuso pasada la gracia)")

    # ── el flujo tal cual lo hace claude.ai (falló en producción: 403 «permission_denied» al llamar a /mcp con «Origin: https://claude.ai»)
    CB = "https://claude.ai/api/mcp/auth_callback"
    st, ca = cliente.Cliente().j("POST", "/oauth/register", {"client_name": "Claude", "redirect_uris": [CB], "token_endpoint_auth_method": "none",
                                                           "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"]},
                                 cab={"Origin": "https://claude.ai"})
    comprobar(st == 201, "claude.ai: registro dinámico con su vuelta https")
    _, loc, _ = autorizar(ana, ca["client_id"], reto, redirect_uri=CB)
    comprobar(loc.startswith(CB + "?code="), "claude.ai: aceptar vuelve a su auth_callback", loc)
    st, tc = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc)["code"], "redirect_uri": CB, "client_id": ca["client_id"],
                                   "code_verifier": ver, "resource": BASE + "/mcp"}, {"Origin": "https://claude.ai"})
    comprobar(st == 200 and tc.get("access_token"), "claude.ai: canje del código", tc)
    cab = {"Accept": "application/json, text/event-stream", "Authorization": "Bearer " + tc.get("access_token", ""), "Origin": "https://claude.ai",
           "Host": "map-creator.stellarcodestudio.com", "X-Forwarded-Proto": "https", "mcp-protocol-version": "2025-06-18"}
    rpc = lambda c, cuerpo: c.pedir("POST", "/mcp", json_=cuerpo, cab=cab)  # noqa: E731
    st, _, d = rpc(Cliente(), {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                                                                                            "clientInfo": {"name": "claude-ai", "version": "1"}}})
    comprobar(st == 200 and b"serverInfo" in d, "claude.ai: initialize en /mcp (sin barra, con su Origin, Host y proto) responde 200", (st, d[:300]))
    st, _, d = rpc(Cliente(), {"jsonrpc": "2.0", "method": "notifications/initialized"})
    comprobar(st in (200, 202), "claude.ai: notifications/initialized", (st, d[:200]))
    st, _, d = rpc(Cliente(), {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    comprobar(st == 200 and b"colocar_asset" in d, "claude.ai: tools/list", (st, d[:200]))
    st, _, d = rpc(Cliente(), {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "quien_soy", "arguments": {}}})
    comprobar(st == 200 and ana_id.encode() in d, "claude.ai: tools/call quien_soy con el token", (st, d[:200]))
    # una cookie de otra persona en la misma petición no cambia quién es: el MCP solo mira el token
    otro_c, otro_id = cuenta("oauth-cookie")
    st, _, d = rpc(otro_c, {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "quien_soy", "arguments": {}}})
    comprobar(st == 200 and ana_id.encode() in d and otro_id.encode() not in d, "con cookie de otra persona, el MCP usa el dueño del token", d[:200])
    st, _, _ = otro_c.pedir("POST", "/api/proyectos", json_={"nombre": "x"}, cab={"Origin": "https://malo.example"})
    comprobar(st == 403, "la defensa CSRF sigue en la API con cookies")

    # ── límite de registros por IP y hora
    codigos = [registrar("Muchos")[0] for _ in range(25)]
    comprobar(429 in codigos, "registrar muchos clientes desde la misma IP acaba en 429")

    # ── los tokens personales siguen valiendo
    st, t = ana.j("POST", "/api/cuenta/tokens", {"nombre": "sigue"})
    async with Mcp(t["token"]) as m:
        comprobar((await m.llamar("quien_soy")).get("email", "").startswith("oauth-ana"), "los tokens personales (mc_) siguen valiendo")

    print("\nfallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    asyncio.run(main())
