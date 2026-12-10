"""El MCP con los clientes que no son Claude: ChatGPT (conector con OAuth), Codex (CLI y extensión) y Gemini CLI. Simula el flujo que
documenta cada uno (docs/MCP.md → «Otros clientes»), sin red externa:

- ChatGPT: descubre por el 401 (resource_metadata), registro dinámico con su vuelta fija https://chatgpt.com/connector_platform_oauth_redirect
  (la usa si el servidor anuncia RFC 9207), PKCE S256, `resource` en autorizar y en el token, scope `mapas offline_access`, refresco;
  registra un cliente por conexión desde las IP de OpenAI (compartidas): el límite por IP no lo corta.
- Codex: registro con http://127.0.0.1:<puerto>/callback, sin `resource`; o token personal en `bearer_token_env_var`.
- Gemini CLI: registro con http://localhost:<puerto>/oauth/callback y otro puerto al volver a entrar (RFC 8252); comprueba `iss`; o token
  personal en `headers`.
- Esquemas de las herramientas que pasan los validadores estrictos (sin anyOf, null, $ref, const ni tipos en lista) y anotaciones de
  solo lectura en todas; las imágenes llegan como bloque image (Gemini CLI se las da al modelo) con un texto al lado (para quien no las muestra).

Contra un servidor de PRUEBA con OO_URL_PUBLICA igual a su propia dirección (como prueba_oauth.py):
    OO_URL_PUBLICA=http://127.0.0.1:8078 uvicorn app.main:app --port 8078
    python api/pruebas/prueba_mcp_clientes.py http://127.0.0.1:8078
"""
import asyncio
import json
import os
import random
import sys
import urllib.parse

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import BASE, Cliente  # noqa: E402
from prueba_mcp_permisos import cuenta  # noqa: E402
from prueba_oauth import form, pkce, qs, sin_redirigir  # noqa: E402

CHATGPT = "https://chatgpt.com/connector_platform_oauth_redirect"
MCP = BASE + "/mcp"


def comprobar(cond, texto, extra=None):
    cliente.comprobar(bool(cond), texto + ("" if cond or extra is None else "  → %r" % (extra,)))


def registrar(nombre, vuelta, metodo="none"):
    return Cliente().j("POST", "/oauth/register", {"client_name": nombre, "redirect_uris": [vuelta], "token_endpoint_auth_method": metodo,
                                                   "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"]})


def autorizar(c: Cliente, cid, vuelta, reto, resource=True, scope="mapas"):
    """GET de la pantalla de permiso con la sesión de `c` y «Aceptar». Devuelve (status, Location)."""
    p = {"response_type": "code", "client_id": cid, "redirect_uri": vuelta, "code_challenge": reto, "code_challenge_method": "S256",
         "state": "st-" + str(random.randint(1, 10**6)), "scope": scope}
    if resource:
        p["resource"] = MCP
    st, loc, cuerpo = sin_redirigir(c, "GET", "/oauth/authorize?" + urllib.parse.urlencode(p))
    if st != 200:
        return st, loc, p
    import html
    import re
    campos = {a: html.unescape(b) for a, b in re.findall(r'<input type="hidden" name="([^"]+)" value="([^"]*)">', cuerpo)}
    campos["decision"] = "aceptar"
    st2, loc2, _ = sin_redirigir(c, "POST", "/oauth/authorize", campos, {"Origin": BASE})
    return st2, loc2, p


def rpc(token, metodo, params=None, id_=1):
    st, _, d = Cliente().pedir("POST", "/mcp", json_={"jsonrpc": "2.0", "id": id_, "method": metodo, "params": params or {}},
                               cab={"Accept": "application/json, text/event-stream", "Authorization": "Bearer " + token,
                                    "MCP-Protocol-Version": "2025-06-18"})
    try:
        return st, json.loads(d)
    except ValueError:
        return st, {"_crudo": d[:300]}


def flujo(nombre, c: Cliente, vuelta_registro, vuelta_uso=None, resource=True, scope="mapas", metodo="none"):
    """El flujo OAuth completo de un cliente: registro, permiso, código con iss, token y refresco. Devuelve el token de acceso."""
    st, app = registrar(nombre, vuelta_registro, metodo)
    comprobar(st == 201, f"{nombre}: registro dinámico con la vuelta {vuelta_registro}", app)
    if st != 201:
        return None
    ver, reto = pkce()
    vuelta = vuelta_uso or vuelta_registro
    st, loc, p = autorizar(c, app["client_id"], vuelta, reto, resource=resource, scope=scope)
    q = qs(loc)
    comprobar(st == 302 and loc.startswith(vuelta + "?") and q.get("code") and q.get("state") == p["state"] and q.get("iss") == BASE,
              f"{nombre}: aceptar vuelve a {vuelta} con code, state e iss (RFC 9207)", (st, loc[:200]))
    if not q.get("code"):
        return None
    datos = {"grant_type": "authorization_code", "code": q["code"], "redirect_uri": vuelta, "client_id": app["client_id"], "code_verifier": ver}
    if resource:
        datos["resource"] = MCP
    if app.get("client_secret"):
        datos["client_secret"] = app["client_secret"]
    st, t = form("/oauth/token", datos)
    comprobar(st == 200 and t.get("access_token", "").startswith("mco_") and t.get("refresh_token") and t.get("token_type") == "Bearer",
              f"{nombre}: canje del código por acceso y refresco", t)
    if st != 200:
        return None
    ref = {"grant_type": "refresh_token", "refresh_token": t["refresh_token"], "client_id": app["client_id"]}
    if resource:
        ref["resource"] = MCP
    if app.get("client_secret"):
        ref["client_secret"] = app["client_secret"]
    st, t2 = form("/oauth/token", ref)
    comprobar(st == 200 and t2.get("access_token") and t2["access_token"] != t["access_token"], f"{nombre}: el refresco da un acceso nuevo", t2)
    return t2.get("access_token") or t["access_token"]


def problemas_esquema(s, ruta="") -> list[str]:
    """Lo que rechazan los validadores estrictos (ChatGPT, API de Gemini)."""
    malos = []
    if isinstance(s, dict):
        for k in ("anyOf", "oneOf", "allOf", "$ref", "$defs", "const", "not", "if", "prefixItems", "patternProperties"):
            if k in s:
                malos.append(f"{ruta}: {k}")
        t = s.get("type")
        if isinstance(t, list) or t == "null":
            malos.append(f"{ruta}: type {t}")
        if t == "array" and "items" not in s:
            malos.append(f"{ruta}: array sin items")
        if "default" in s and s["default"] is None:
            malos.append(f"{ruta}: default null")
        for k, v in s.items():
            malos += problemas_esquema(v, f"{ruta}/{k}")
    elif isinstance(s, list):
        for i, v in enumerate(s):
            malos += problemas_esquema(v, f"{ruta}[{i}]")
    return malos


async def main():
    if os.environ.get("DATABASE_URL"):   # el límite de registros por IP y hora: lo de pruebas anteriores no cuenta
        import asyncpg
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        await con.execute("UPDATE oauth_clientes SET creado = creado - interval '2 hours' WHERE creado > now() - interval '1 hour'")
        await con.close()

    # ── descubrimiento (lo mismo para los tres)
    st, h, _ = Cliente().pedir("POST", "/mcp", json_={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
                               cab={"Accept": "application/json, text/event-stream"})
    www = h.get("www-authenticate") or h.get("WWW-Authenticate") or ""
    comprobar(st == 401 and "resource_metadata=" in www, "sin token: 401 con resource_metadata (ChatGPT y Gemini CLI descubren por aquí)", www)
    st, as_ = Cliente().j("GET", "/.well-known/oauth-authorization-server")
    comprobar(st == 200 and as_.get("authorization_response_iss_parameter_supported") is True and "S256" in as_.get("code_challenge_methods_supported", [])
              and as_.get("registration_endpoint") and "refresh_token" in as_.get("grant_types_supported", []) and as_.get("issuer") == BASE,
              "metadatos: iss anunciado (vuelta fija de ChatGPT, comprobación de Gemini CLI), S256, registro dinámico y refresco", as_)
    st, pr = Cliente().j("GET", "/.well-known/oauth-protected-resource/mcp")
    comprobar(st == 200 and pr.get("resource") == MCP and pr.get("scopes_supported") == ["mapas"], "metadatos del recurso con el scope mapas", pr)

    ana, _ = cuenta("clientes-ana")

    # ── ChatGPT
    tok_chatgpt = flujo("ChatGPT", ana, CHATGPT, scope="mapas offline_access")
    st, _ = registrar("ChatGPT", CHATGPT, "client_secret_post")
    comprobar(st == 201, "ChatGPT: también vale registrarse con client_secret_post")
    for _ in range(3):   # unas cuantas «conexiones» más: ChatGPT registra una por conexión
        registrar("ChatGPT", CHATGPT)
    n_ok = sum(1 for _ in range(22) if registrar("ChatGPT", CHATGPT)[0] == 201)
    comprobar(n_ok == 22, "ChatGPT: más de 20 registros por hora desde la misma IP (las de OpenAI) no se cortan", n_ok)

    # ── Codex (OAuth): 127.0.0.1 con puerto y sin resource
    puerto = random.randint(30000, 60000)
    tok_codex = flujo("Codex", ana, f"http://127.0.0.1:{puerto}/callback", resource=False)

    # ── Gemini CLI (OAuth): localhost, otro puerto al volver a entrar
    p1, p2 = random.randint(30000, 45000), random.randint(45001, 60000)
    tok_gemini = flujo("Gemini CLI", ana, f"http://localhost:{p1}/oauth/callback", vuelta_uso=f"http://localhost:{p2}/oauth/callback")
    st, app = registrar("Gemini CLI", f"http://localhost:{p1}/oauth/callback")
    ver, reto = pkce()
    st, loc, _ = autorizar(ana, app["client_id"], f"http://localhost:{p2}/otra-ruta", reto)
    comprobar(st == 400 and not loc, "loopback con otra ruta: no vale (solo el puerto puede cambiar)", (st, loc))
    st, loc, _ = autorizar(ana, app["client_id"], f"http://127.0.0.2:{p2}/oauth/callback", reto)
    comprobar(st == 400 and not loc, "loopback con otro host: no vale", (st, loc))
    st, app2 = registrar("Web", "https://cliente.example/cb")
    if st == 201:
        st, loc, _ = autorizar(ana, app2["client_id"], "https://cliente.example:8443/cb", reto)
        comprobar(st == 400 and not loc, "una vuelta https con otro puerto: no vale (solo en la propia máquina)", (st, loc))

    # ── token personal (Codex bearer_token_env_var, Gemini CLI headers)
    st, tp = ana.j("POST", "/api/cuenta/tokens", {"nombre": "Codex y Gemini CLI"})
    comprobar(st in (200, 201) and tp.get("token", "").startswith("mc_"), "token personal para los CLI", tp)

    for nombre, tok in (("ChatGPT", tok_chatgpt), ("Codex", tok_codex), ("Gemini CLI", tok_gemini), ("token personal", tp.get("token"))):
        if not tok:
            continue
        st, r = rpc(tok, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": nombre, "version": "1"}})
        comprobar(st == 200 and (r.get("result") or {}).get("serverInfo", {}).get("name") == "Map Creator", f"{nombre}: initialize", r)
        st, r = rpc(tok, "tools/call", {"name": "quien_soy", "arguments": {}}, 2)
        comprobar(st == 200 and not (r.get("result") or {}).get("isError"), f"{nombre}: llama a una herramienta (quien_soy)", r)

    # ── esquemas y anotaciones (lo que validan ChatGPT y Gemini al conectar)
    st, r = rpc(tp.get("token", ""), "tools/list", {}, 3)
    hs = (r.get("result") or {}).get("tools") or []
    comprobar(st == 200 and len(hs) > 40, "tools/list con todas las herramientas", len(hs))
    malos = {h["name"]: problemas_esquema(h.get("inputSchema")) for h in hs}
    malos = {k: v for k, v in malos.items() if v}
    comprobar(not malos, "ningún esquema con anyOf, null, $ref, const ni tipos en lista", dict(list(malos.items())[:3]))
    sin_anot = [h["name"] for h in hs if not isinstance((h.get("annotations") or {}).get("readOnlyHint"), bool)]
    comprobar(not sin_anot, "todas dicen si solo leen (readOnlyHint): ChatGPT pide confirmar las que escriben", sin_anot[:8])
    opc = next((h for h in hs if h["name"] == "construir"), None)
    comprobar(opc and opc["inputSchema"]["properties"]["paredes"].get("type") == "array" and "paredes" not in opc["inputSchema"].get("required", []),
              "un opcional sale como su tipo (array) y sigue fuera de required", opc and opc["inputSchema"]["properties"].get("paredes"))
    st, r = rpc(tp.get("token", ""), "tools/call", {"name": "construir", "arguments": {"mapa": "no-existe", "paredes": None}}, 4)
    comprobar(st == 200 and "result" in r and "validation" not in json.dumps(r).lower(), "null en un opcional se sigue aceptando (lo manda algún cliente)", r)

    # ── imágenes
    st, p = ana.j("POST", "/api/proyectos", {"nombre": "Para ver", "plantilla": "vacio"})
    if st in (200, 201):
        st, r = rpc(tp["token"], "tools/call", {"name": "renderizar_mapa", "arguments": {"mapa": p["id"]}}, 5)
        cont = (r.get("result") or {}).get("content") or []
        comprobar(any(c.get("type") == "image" and c.get("mimeType") == "image/png" and len(c.get("data", "")) > 100 for c in cont)
                  and any(c.get("type") == "text" and c.get("text") for c in cont),
                  "renderizar_mapa: bloque image PNG (Gemini CLI se lo da al modelo) y un texto al lado", [c.get("type") for c in cont])
    # ── el límite de siempre para las demás vueltas (al final: gasta el cupo de esta IP)
    n = 0
    while n < 30 and registrar("Otra app", "https://otra-app.example/cb")[0] == 201:
        n += 1
    comprobar(n < 30 and registrar("Otra app", "https://otra-app.example/cb")[0] == 429,
              "una vuelta a otra web sigue con su límite por IP y hora (los registros de ChatGPT no lo gastan)", n)
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    asyncio.run(main())
