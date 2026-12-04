"""Pruebas del asistente: enlaces (nunca localhost en producción), sesiones guardadas, permisos e importación desde el navegador.

Contra un servidor de PRUEBA con el Claude falso (falso_claude.py). Opcional, segundo servidor «como producción» (OO_COOKIE_SEGURA=true y
sin OO_URL_PUBLICA) con la misma base:
    python prueba_asistente.py http://127.0.0.1:8000 http://127.0.0.1:8001
"""
import json
import sys
import threading
import time
import urllib.request

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

PROD = sys.argv[2].rstrip("/") if len(sys.argv) > 2 else None
sufijo = str(int(time.time() * 1000))
SES = "/api/asistente/sesiones"


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    return c


def turno(c, sid, desde, mensaje=None, ruta="/api/asistente", **k):
    st, r = c.j("POST", ruta, {"sesion": sid, "desde": desde, **({"mensaje": mensaje} if mensaje is not None else {})}, **k)
    return (r.get("status", st) if isinstance(r, dict) and "error" in r else st), r


def falso():
    return json.loads(urllib.request.urlopen("http://127.0.0.1:18080/").read())


def visible(r):
    return " ".join(b.get("text", "") for b in r["content"])


def nueva(c, **d):
    st, s = c.j("POST", SES, d)
    assert st == 201, (st, s)
    return s["id"]


def listar(c, q=""):
    return [s["id"] for s in c.j("GET", SES + q)[1]["sesiones"]]


ana, beto = cuenta("Ana"), cuenta("Beto")

# ── enlaces ──
s1 = nueva(ana)
st, r = turno(ana, s1, 0, "Crea un parque con árboles")
comprobar(st == 200 and r["stop_reason"] == "tool_use" and r["n"] == 3, "el panel ejecuta la herramienta y guarda 3 mensajes")
d = json.loads(r["resultados"][0]["content"])
pid, mapa = d["id"], d["mapa"]
comprobar(d["editor"] == "/editor/?p=%s&m=%s" % (pid, mapa), "chat: el enlace es una ruta relativa (%s)" % d["editor"])
st, r = turno(ana, s1, 3)
comprobar(st == 200 and "(/editor/?p=" in visible(r) and "localhost" not in visible(r), "chat: la respuesta final enlaza sin localhost")

tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "x"})[1]["token"]
BEARER = {"Authorization": "Bearer " + tok}


def mcp(base, host, herramienta="listar_proyectos"):
    cuerpo = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": herramienta, "arguments": {}}}
    cab = dict(BEARER, **{"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "Host": host})
    with urllib.request.urlopen(urllib.request.Request(base + "/mcp", data=json.dumps(cuerpo).encode(), headers=cab)) as r:
        return r.read().decode()


comprobar("http://mapas.ejemplo.com:81/editor/?p=" in mcp(cliente.BASE, "mapas.ejemplo.com:81"), "MCP: el enlace sale del origen de la petición")
for malo in ("a.com/x", "a.com@b.com", "a b", '"><b>'):
    t = mcp(cliente.BASE, malo)
    comprobar(malo not in t and "\\\"editor\\\": \\\"/editor/" in t.replace("\\\":\\\"", "\\\": \\\""), "MCP: Host raro %r → enlace relativo" % malo)
if PROD:
    t = mcp(PROD, "map-creator.ejemplo.com")
    comprobar("https://map-creator.ejemplo.com/editor/?p=" in t and "localhost" not in t, "producción: enlace https del dominio real")
    for host in ("localhost:8000", "127.0.0.1:8001", "x.localhost"):
        t = mcp(PROD, host) + mcp(PROD, host, "quien_soy")
        comprobar("localhost" not in t and "127.0.0.1" not in t and "/editor/?p=" in t, "producción: con Host %s nunca sale localhost" % host)
    c = Cliente()
    viejo, cliente.BASE = cliente.BASE, PROD
    st, s = c.j("POST", SES, {}, cab=BEARER)
    st, r = turno(c, s["id"], 0, "Crea un lago", cab=dict(BEARER, Host="localhost:8000"))
    st2, r2 = turno(c, s["id"], 3, cab=dict(BEARER, Host="localhost:8000"))
    cliente.BASE = viejo
    comprobar(st == st2 == 200 and "localhost" not in json.dumps([r, r2]) and "(/editor/" in visible(r2), "producción: el chat nunca entrega localhost")
    try:
        urllib.request.urlopen(urllib.request.Request(PROD + "/mcp", data=b"{}"))
    except urllib.error.HTTPError as e:
        comprobar(e.code == 401 and "localhost" not in str(e.headers), "producción: el 401 del MCP no anuncia localhost")

# ── sesiones ──
st, v = ana.j("GET", SES + "/" + s1)
comprobar(st == 200 and v["titulo"] == "Crea un parque con árboles" and v["n_mensajes"] == 4 and v["mensajes"][1]["content"][0]["type"] == "tool_use",
          "la conversación entera queda en la base, con título")
otro = Cliente()
otro.j("POST", "/api/cuenta/entrar", {"email": "ana-%s@prueba.test" % sufijo, "clave": "clave-segura-1"})
comprobar(otro.j("GET", SES + "/" + s1)[1].get("mensajes") == v["mensajes"], "se ve igual desde otro dispositivo")
s2 = nueva(ana, titulo="Ideas de jardín")
comprobar(listar(ana)[0] == s2 and s1 in listar(ana), "varias sesiones, la última primero")
st, r = ana.j("PATCH", SES + "/" + s2, {"titulo": "  Jardín   japonés "})
comprobar(st == 200 and r["titulo"] == "Jardín japonés", "renombrar")
comprobar(ana.j("PATCH", SES + "/" + s2, {"titulo": " "})[0] == 400, "un nombre vacío no vale")
comprobar(listar(ana, "?q=jardin") == [s2] and listar(ana, "?q=PARQUE%20arboles") == [s1], "buscar por título y por contenido, sin tildes ni mayúsculas")
comprobar(listar(ana, "?q=%25") == [] and listar(ana, "?q=_") == [], "buscar % o _ es literal")
ana.j("PATCH", SES + "/" + s2, {"archivada": True})
comprobar(s2 not in listar(ana) and listar(ana, "?archivadas=true") == [s2], "archivar la quita de la lista")
ana.j("PATCH", SES + "/" + s2, {"archivada": False})
comprobar(s2 in listar(ana) and not listar(ana, "?archivadas=true"), "recuperar una archivada")

# ── conversación vieja tras un despliegue (firmas de thinking atadas a otra conversación) ──
s3 = nueva(ana, titulo="Firmas")
st, r = turno(ana, s3, 0, "hola")
comprobar(st == 200 and r["content"][0]["type"] == "thinking", "la respuesta trae su bloque thinking firmado")
urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:18080/_cambiar_firmas", data=b"{}", method="POST"))   # como si cambiaran las herramientas
st, r = turno(ana, s3, 2, "sigo aquí")
comprobar(st == 200 and "Eco" in visible(r), "la conversación vieja sigue respondiendo aunque su thinking ya no valga (antes: 400 bound to a different conversation)")
f = falso()
comprobar("thinking-binding-controls-2026-08-01" in f["betas"] and f["thinking"] == {"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}},
          "la petición pide drop_block con su cabecera")
v = ana.j("GET", SES + "/" + s3)[1]
comprobar(v["n_mensajes"] == 4 and v["mensajes"][1]["content"][0]["type"] == "thinking", "no se borra nada de lo guardado")

# ── fallos y dos pestañas ──
st, r = turno(ana, s2, 0, "falla por favor")
comprobar(st == 400 and ana.j("GET", SES + "/" + s2)[1]["n_mensajes"] == 0, "si Claude falla, no queda un mensaje a medias")
st, r = turno(ana, s2, 5, "hola")
comprobar(st == 409 and r["code"] == "desactualizada", "una pestaña atrasada recibe 409")
res = []
hilo = threading.Thread(target=lambda: res.append(turno(ana, s2, 0, "lento")))
hilo.start(); time.sleep(1)
st, r = turno(otro, s2, 0, "a la vez")
hilo.join()
comprobar(st == 409 and r["code"] == "desactualizada" and res[0][0] == 200 and res[0][1]["n"] == 2,
          "dos pestañas con mensajes distintos: la segunda espera a la primera y luego recibe 409 (desactualizada), nunca «ocupada»")
comprobar(turno(ana, s2, 2, "y ahora")[0] == 200, "después se puede seguir")

# ── el mismo envío dos veces (el navegador o la red lo repiten): antes daba 409 «ocupada» con una sola pestaña ──
s4 = nueva(ana, titulo="Reenvío")
res = []
hilo = threading.Thread(target=lambda: res.append(turno(ana, s4, 0, "lento y repetido")))
hilo.start(); time.sleep(1)
st, r = turno(ana, s4, 0, "lento y repetido")
hilo.join()
comprobar(st == 200 and res[0][0] == 200 and visible(r) == visible(res[0][1]) and r.get("repetida"),
          "un envío repetido espera y recibe la misma respuesta, sin 409")
comprobar(ana.j("GET", SES + "/" + s4)[1]["n_mensajes"] == 2, "y la conversación no se duplica")
comprobar(turno(ana, s4, 2, "sigo")[0] == 200, "luego se sigue normal")


def cortar(c, sid, desde, texto):
    """Envía y cuelga al segundo, como una pestaña que se cierra o una conexión que se cae."""
    req = urllib.request.Request(cliente.BASE + "/api/asistente", data=json.dumps({"sesion": sid, "desde": desde, "mensaje": texto}).encode(),
                                 method="POST", headers={"Content-Type": "application/json"})
    try:
        c.op.open(req, timeout=1).read()
    except Exception:
        pass


# ── conexión cortada y recarga ──
s5 = nueva(ana, titulo="Cortada")
cortar(ana, s5, 0, "lento tras cortar")
st, r = turno(ana, s5, 0, "lento tras cortar")     # la página recargada reenvía lo mismo mientras el servidor sigue trabajando
comprobar(st == 200 and r.get("repetida") and "Eco" in visible(r), "conexión cortada: al reenviar, espera y recibe lo que el servidor terminó")
v = ana.j("GET", SES + "/" + s5)[1]
comprobar(v["n_mensajes"] == 2 and v["mensajes"][0]["content"][0]["text"] == "lento tras cortar", "al recargar, la conversación está entera y sin duplicados")
s6 = nueva(ana, titulo="Cortada 2")
cortar(ana, s6, 0, "lento sin volver")
time.sleep(3.5)
comprobar(ana.j("GET", SES + "/" + s6)[1]["n_mensajes"] == 2 and turno(ana, s6, 2, "ya volví")[0] == 200,
          "la respuesta se guarda aunque nadie espere, y al volver se sigue sin 409")

# ── cambio de modelo u otro rechazo de thinking: se reintenta solo, sin error de la API ──
urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:18080/_rechazar_thinking", data=b"{}", method="POST"))
st, r = turno(ana, s6, 4, "y otra")
comprobar(st == 200 and "Eco" in visible(r), "si la API rechaza un bloque thinking, se reintenta sin ellos y responde")
comprobar(not any(b.get("type") == "thinking" for m in falso()["messages"] if isinstance(m["content"], list) for b in m["content"]),
          "el reintento va sin bloques thinking")
st, r = turno(ana, s6, 6, "falla otra vez")
comprobar(st == 400 and "API" not in r["error"] and "invalid_request" not in r["error"], "un error que no se arregla se explica sin el texto crudo de la API")

comprobar(turno(ana, s2, 4)[0] in (200, 400) and turno(ana, "nada", 0, "x")[0] == 404, "sesión inventada: 404")
comprobar(ana.j("POST", "/api/asistente", {"mensajes": []})[0] == 400, "una página vieja recibe un aviso para recargar")

# ── permisos ──
comprobar(beto.j("GET", SES + "/" + s1)[0] == 404 and beto.j("PATCH", SES + "/" + s1, {"titulo": "x"})[0] == 404
          and turno(beto, s1, 4, "hola")[0] == 404 and listar(beto) == [], "otro usuario no la ve, ni la cambia, ni escribe en ella")
comprobar(Cliente().j("GET", SES)[0] == 401, "sin entrar: 401")
comprobar(beto.j("POST", SES, {"proyecto": pid})[0] == 404 and beto.j("POST", SES, {"origen": "editor", "proyecto": pid})[0] == 404, "no se asocia a un proyecto ajeno")

# ── proyecto, mapa y asset ──
PZ = [{"forma": "caja", "centro": [0, 0.5, 0], "tamano": [1, 1, 1]}]
aid = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Cubo", "piezas": PZ})[1]["asset"]["id"]
comprobar(beto.j("POST", SES, {"asset": aid})[0] == 404, "no se asocia a un asset privado ajeno")
sp, sm, sa = nueva(ana, proyecto=pid), nueva(ana, proyecto=pid, mapa=mapa), nueva(ana, asset=aid)
comprobar(set(listar(ana, "?proyecto=" + pid)) == {sp, sm} and listar(ana, "?proyecto=%s&mapa=%s" % (pid, mapa)) == [sm] and listar(ana, "?asset=" + aid) == [sa],
          "cada proyecto, mapa y asset lista sus sesiones")
comprobar(ana.j("POST", SES, {"mapa": "x"})[0] == 400, "un mapa sin proyecto no vale")
st, r = ana.j("PATCH", SES + "/" + s1, {"proyecto": pid, "asset": aid})
comprobar(st == 200 and r["proyecto"]["nombre"] == "Parque falso" and r["asset"]["nombre"] == "Cubo", "asociar una sesión que ya existía")
turno(ana, sa, 0, "hazlo más alto")
u = falso()["messages"][0]["content"]
comprobar("Cubo" in u[0]["text"] and aid in u[0]["text"] and u[1]["text"] == "hazlo más alto", "Claude recibe el contexto")
comprobar(ana.j("GET", SES + "/" + sa)[1]["titulo"] == "hazlo más alto", "el contexto no sale en el título")
antes = falso()
ana.j("PATCH", SES + "/" + sa, {"asset": None, "proyecto": pid})
turno(ana, sa, 2, "ahora el parque")
ahora = falso()
comprobar(ahora["system"] == antes["system"] and ahora["messages"][0] == antes["messages"][0] and "Parque falso" in ahora["messages"][2]["content"][0]["text"],
          "cambiar la asociación no reescribe lo anterior")

# ── editor ──
E = "/api/proyectos/%s/asistente" % pid
se = nueva(ana, origen="editor", proyecto=pid, mapa=mapa)
st, r = turno(ana, se, 0, "editor dime", ruta=E)
uso = r["content"][0]
comprobar(st == 200 and uso["type"] == "tool_use" and r["n"] == 2, "editor: pide la herramienta")
st, r = turno(ana, se, 2, [{"type": "tool_result", "tool_use_id": uso["id"], "content": "{}"}], ruta=E)
comprobar(st == 200 and r["n"] == 4, "editor: sigue con el resultado")
crudo = ana.pedir("GET", SES + "/" + se)[2].decode()
comprobar(crudo.index('"z"') < crudo.index('"a"', crudo.index('"z"')), "los bloques se guardan con sus claves en orden")
turno(ana, se, 4, "editor otra vez", ruta=E)
st, r = turno(ana, se, 6, "se cerró la pestaña", ruta=E)
comprobar(st == 200 and falso()["messages"][6]["content"][0].get("is_error"), "editor: una herramienta cortada se cierra sola y la conversación sigue")
comprobar(turno(ana, se, r["n"], "x")[0] == 409 and turno(ana, s1, 4, "x", ruta=E)[0] == 409, "cada sesión solo se sigue desde su sitio")
comprobar(turno(beto, se, 0, "x", ruta=E)[0] == 404, "editor: un ajeno no entra")
comprobar(turno(ana, se, r["n"], [{"type": "tool_result", "tool_use_id": "inventado", "content": "x"}], ruta=E)[0] == 409, "resultados inventados: 409")

# ── creador de assets ──
sc = nueva(ana, origen="creador")
st, r = turno(ana, sc, 0, "modelo de buzón", ruta="/api/asistente/creador")
comprobar(st == 200 and r["content"][0]["name"] == "definir_modelo" and r["n"] == 2 and not r["resultados"], "creador: pide cambiar el modelo y lo ejecuta la página")
st, v = ana.j("POST", "/api/biblioteca/modelos/validar", {"piezas": r["content"][0]["input"]["piezas"]})
comprobar(st == 200 and v["piezas"][0]["color"] == "#c0392b", "creador: el servidor valida las piezas")
comprobar(ana.j("POST", "/api/biblioteca/modelos/validar", {"piezas": [{"forma": "toro"}]})[0] == 400, "creador: piezas no válidas dan 400")
st, r = turno(ana, sc, 2, [{"type": "tool_result", "tool_use_id": r["content"][0]["id"], "content": "{}"}], ruta="/api/asistente/creador")
comprobar(st == 200 and r["n"] == 4, "creador: sigue con el resultado")
comprobar(turno(ana, sc, 4, "x")[0] == 409 and turno(beto, sc, 4, "x", ruta="/api/asistente/creador")[0] == 404, "creador: ni desde el panel ni otro usuario")
st, r = ana.j("PATCH", SES + "/" + sc, {"asset": aid})
comprobar(st == 200 and r["asset"]["id"] == aid and listar(ana, "?origen=creador&asset=" + aid) == [sc], "creador: al guardar el modelo, la conversación queda unida a él")

# ── revisor automático (sin llamar más veces a Claude) ──
st, pr = ana.j("POST", "/api/proyectos", {"nombre": "Para revisar", "plantilla": "vacio", "ancho": 60, "largo": 40})
sr = nueva(ana)
st, r = turno(ana, sr, 0, "coloca %s cosas" % pr["id"])
st, r = turno(ana, sr, r["n"])
comprobar(st == 200 and r["stop_reason"] == "end_turn" and "Corregido: «Silla volante» flota" in r["revision"] and "Queda por mirar" in r["revision"] and "se meten" in r["revision"],
          "revisor: al terminar apoya la silla y avisa de los coches (%s)" % r.get("revision"))
st, guardada = ana.j("GET", SES + "/" + sr)
comprobar(guardada["revisiones"].get(str(r["n"])) == r["revision"] and len(guardada["mensajes"]) == r["n"], "revisor: queda guardado con la conversación, sin tocar el historial")
st, r2 = turno(ana, sr, r["n"], "gracias")
comprobar(st == 200 and not r2["revision"] and "revisor automático" in json.dumps(falso()["messages"][-1], ensure_ascii=False), "revisor: Claude se entera en el mensaje siguiente; y sin cosas nuevas no revisa")
E = "/api/proyectos/%s/espacio" % pr["id"]
doc = {"tipo": "objeto:silla", "datos": {"x": -5, "y": 1, "z": 0, "giroY": 0, "origen": "base", "sx": .66, "sy": .98, "sz": .67}, "props": {}}
st, r = ana.j("POST", E, {"op": "revisar", "datos": {"ids": ["zz"], "propios": True}, "docs": {"zz": doc}})
comprobar(st == 200 and r["cambios"] == [{"id": "zz", "y": 0}], "editor: revisa lo que aún no se guardó y devuelve el cambio")
st, r = ana.j("POST", E, {"op": "medir", "datos": {"objetos": ["zz"], "puntos": [[0, 0]]}, "docs": {"zz": doc}})
comprobar(st == 200 and r["objetos"][0]["separacion_del_apoyo_m"] == 1 and r["puntos"][0]["altura_m"] == 0, "editor: medir")
comprobar(ana.j("POST", E, {"op": "libre", "datos": {"ancho": "x"}})[0] == 400 and ana.j("POST", E, {"op": "borrar"})[0] == 400, "editor: datos u operación no válidos: 400")
comprobar(beto.j("POST", E, {"op": "revisar"})[0] in (403, 404), "editor: otro usuario no puede")
st, r = ana.j("POST", "/api/biblioteca/modelos/validar", {"nombre": "Caja", "estilo": "realista", "piezas": [{"forma": "caja", "centro": [0, .5, 0], "tamano": [1, 1, 1], "color": "#ff0000"}]})
comprobar(st == 200 and r["piezas"][0]["bisel"] > 0 and "Todo bien" in r["resumen"], "creador: piezas con estilo y revisadas")


# ── importar del navegador ──
ms = [{"role": "user", "content": "hola vieja canción"}, {"role": "assistant", "content": [{"type": "text", "text": "[Abrir](http://localhost:8000/editor/?p=1)\u0000"}]}]
st, i1 = ana.j("POST", SES + "/importar", {"origen": "panel", "mensajes": ms})
st2, i2 = ana.j("POST", SES + "/importar", {"origen": "panel", "mensajes": ms})
comprobar(st == st2 == 200 and i1 == i2 and i1["guardados"] == 2, "importar confirma cuántos guardó y repetirlo no duplica")
comprobar(ana.j("GET", SES + "/" + i1["id"])[1]["mensajes"] == ms and listar(ana, "?q=cancion") == [i1["id"]], "lo importado queda igual y se puede buscar")
st, r = turno(ana, i1["id"], 2, "sigue")
comprobar(st == 200 and r["n"] == 4, "se puede seguir una conversación importada")
st, r = ana.j("POST", SES + "/importar", {"origen": "editor", "proyecto": pid, "mensajes": ms})
comprobar(st == 200 and r["id"] != i1["id"], "importar la de un editor, con su proyecto")
comprobar(beto.j("POST", SES + "/importar", {"origen": "editor", "proyecto": pid, "mensajes": ms})[0] == 404, "no se importa a un proyecto ajeno")
for malo in ([], "x", [{"role": "assistant", "content": "x"}], [{"role": "system", "content": "x"}], [{"role": "user", "content": [1]}]):
    comprobar(ana.j("POST", SES + "/importar", {"origen": "panel", "mensajes": malo})[0] == 400, "importar algo no válido: 400")

# ── borrar lo asociado no borra la conversación ──
ana.j("DELETE", "/api/biblioteca/assets/" + aid)   # primero a la papelera
ana.j("DELETE", "/api/biblioteca/assets/" + aid + "?definitivo=true")
ana.j("DELETE", "/api/proyectos/" + pid)
st, r = ana.j("GET", SES + "/" + s1)
comprobar(st == 200 and r["asset"] is None and r["proyecto"] is None, "con el proyecto en la papelera y el asset borrado, la conversación queda")
st, _ = ana.j("DELETE", "/api/proyectos/%s?definitivo=true" % pid)
comprobar(st in (200, 204) and ana.j("GET", SES + "/" + sm)[0] == 200, "borrar el proyecto para siempre tampoco la borra")

print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
