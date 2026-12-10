"""Pruebas del asistente: enlaces (nunca localhost en producción), sesiones guardadas, permisos e importación desde el navegador.

Contra un servidor de PRUEBA con el Claude falso (falso_claude.py). Opcional, segundo servidor «como producción» (OO_COOKIE_SEGURA=true y
sin OO_URL_PUBLICA) con la misma base:
    python prueba_asistente.py http://127.0.0.1:8000 http://127.0.0.1:8001
"""
import json
import sys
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


def enviar(c, sid, desde, mensaje=None, ruta="/api/asistente", cab=None, **mas):
    """Crea un encargo (202). El trabajo sigue en el servidor aunque nadie espere."""
    cuerpo = {"version": 2, "sesion": sid, "desde": desde, **({"mensaje": mensaje} if mensaje is not None else {}), **mas}
    return c.j("POST", ruta, cuerpo, cab=cab)


FINALES = ("terminado", "detenido", "error", "esperando")


def esperar(c, sid, hasta=FINALES, limite=40, cab=None):
    fin, v = time.time() + limite, {}
    while time.time() < fin:
        v = c.j("GET", SES + "/" + sid, cab=cab)[1]
        if v.get("encargo") and v["encargo"]["estado"] in hasta:
            return v
        time.sleep(0.2)
    return v


def turno(c, sid, desde, mensaje=None, ruta="/api/asistente", cab=None, **mas):
    """Envía y espera a que el encargo termine (o espere al navegador). Devuelve (200, resumen) o el error de la creación."""
    cuerpo = {"version": 2, "sesion": sid, "desde": desde, **({"mensaje": mensaje} if mensaje is not None else {}), **mas}
    st, r = c.j("POST", ruta, cuerpo, cab=cab)
    if st != 202:
        return st, r
    v = esperar(c, sid, cab=cab)
    ult = next((m for m in reversed(v["mensajes"]) if m["role"] == "assistant"), None)
    return 200, {"encargo": v["encargo"], "n": v["n_mensajes"], "mensajes": v["mensajes"], "content": ult["content"] if ult else [],
                 "revision": v["revisiones"].get(str(v["n_mensajes"]), "")}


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


def eventos(c, sid, desde=0, ultimo=None, segundos=6, parar=None):
    """Lee el flujo de eventos (SSE) de una sesión durante unos segundos, o hasta que parar(evento) diga que basta.
    Devuelve [(segundo, tipo, id, datos)]."""
    cab = {"Accept": "text/event-stream", **({"Last-Event-ID": str(ultimo)} if ultimo is not None else {})}
    req = urllib.request.Request(cliente.BASE + SES + "/%s/vivo?desde=%d" % (sid, desde), headers=cab)
    salida, ini, tipo, ident, datos = [], time.time(), None, None, None
    try:
        with c.op.open(req, timeout=segundos) as r:
            comprobar(r.headers.get("Content-Type", "").startswith("text/event-stream") and r.headers.get("Content-Encoding") != "gzip",
                      "eventos: text/event-stream sin comprimir") if not salida and desde == 0 and ultimo is None and parar is None else None
            while time.time() - ini < segundos:
                linea = r.readline().decode()
                if not linea:
                    break
                linea = linea.rstrip("\n")
                if linea.startswith("event: "):
                    tipo = linea[7:]
                elif linea.startswith("id: "):
                    ident = int(linea[4:])
                elif linea.startswith("data: "):
                    datos = json.loads(linea[6:])
                elif linea == "" and tipo:
                    salida.append((round(time.time() - ini, 1), tipo, ident, datos))
                    if parar and parar(salida[-1]):
                        break
                    tipo, ident, datos = None, None, None
    except Exception:      # se acabó el tiempo: como una conexión que se corta
        pass
    return salida


ana, beto = cuenta("Ana"), cuenta("Beto")

# ── el panel: todo el encargo corre en el servidor (Claude → herramienta → Claude) ──
s1 = nueva(ana)
st, r = turno(ana, s1, 0, "Crea un parque con árboles")
comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and r["n"] == 4 and r["encargo"]["pasos"] == 2,
          "panel: el servidor llama a Claude, ejecuta la herramienta y vuelve a llamar (4 mensajes, 2 pasos)")
d = json.loads(r["mensajes"][2]["content"][0]["content"])
pid, mapa = d["id"], d["mapa_interno"]
comprobar(d["editor"] == "/editor/?p=%s&m=%s" % (pid, mapa), "chat: el enlace es una ruta relativa (%s)" % d["editor"])
comprobar("(/editor/?p=" in visible(r) and "localhost" not in visible(r), "chat: la respuesta final enlaza sin localhost")
comprobar(0 < r["encargo"]["gasto"] < 0.1 and r["encargo"]["tope_pasos"] == 40, "el encargo lleva la cuenta del gasto y sus topes")

tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "x"})[1]["token"]
BEARER = {"Authorization": "Bearer " + tok}


def mcp(base, host, herramienta="listar_mapas"):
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
    cliente.BASE = viejo
    comprobar(st == 200 and "localhost" not in json.dumps(r) and "(/editor/" in visible(r), "producción: el chat nunca entrega localhost")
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
comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and "Eco" in visible(r),
          "la conversación vieja sigue respondiendo aunque su thinking ya no valga (antes: 400 bound to a different conversation)")
f = falso()
comprobar("thinking-binding-controls-2026-08-01" in f["betas"] and f["thinking"] == {"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}},
          "la petición pide drop_block con su cabecera")
v = ana.j("GET", SES + "/" + s3)[1]
comprobar(v["n_mensajes"] == 4 and v["mensajes"][1]["content"][0]["type"] == "thinking", "no se borra nada de lo guardado")

# ── páginas viejas, errores claros y reintentar ──
comprobar(ana.j("POST", "/api/asistente", {"sesion": s2, "desde": 0, "mensaje": "hola"})[1].get("code") == "actualizado"
          and ana.j("POST", "/api/asistente", {"mensajes": []})[0] == 409, "una pestaña abierta antes del despliegue recibe «recarga la página»")
st, r = turno(ana, s2, 0, "falla por favor")
comprobar(r["encargo"]["estado"] == "error" and "API" not in r["encargo"]["error"] and "invalid_request" not in r["encargo"]["error"] and r["encargo"]["error"],
          "si Claude falla, el encargo queda en error con un mensaje claro, sin el texto crudo de la API (%s)" % r["encargo"]["error"])
comprobar(r["n"] == 1, "y el mensaje de la persona queda guardado (se puede reintentar)")
st, r = turno(ana, s2, 1, "hola")
comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and r["n"] == 3 and "Eco" in visible(r),
          "al escribir otra vez, se manda junto con el que quedó sin respuesta y sigue")
comprobar(enviar(ana, s2, 5, "hola")[1].get("code") == "desactualizada", "una pestaña atrasada recibe 409 (desactualizada)")
urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:18080/_rechazar_thinking", data=b"{}", method="POST"))
st, r = turno(ana, s2, 3, "y otra")
comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and "Eco" in visible(r), "si la API rechaza un bloque thinking, se reintenta sin ellos y responde")
comprobar(not any(b.get("type") == "thinking" for m in falso()["messages"] if isinstance(m["content"], list) for b in m["content"]),
          "el reintento va sin bloques thinking")

# ── dos pestañas y el mismo envío repetido ──
s4 = nueva(ana, titulo="Pestañas")
st, r = enviar(ana, s4, 0, "lento 2 pestaña uno", clave="envio-1")
comprobar(st == 202 and r["encargo"]["estado"] in ("en_cola", "trabajando") and r["n"] == 1, "crear el encargo responde al momento (202)")
st2, r2 = enviar(ana, s4, 0, "lento 2 pestaña uno", clave="envio-1")
comprobar(st2 == 202 and r2.get("repetida") and r2["encargo"]["id"] == r["encargo"]["id"], "el mismo envío repetido devuelve el mismo encargo, sin 409")
st, r3 = enviar(otro, s4, 1, "a la vez")
comprobar(st == 409 and r3["code"] == "ocupada" and r3["encargo"]["id"] == r["encargo"]["id"],
          "otra pestaña con otro mensaje: 409 «ocupada» con el encargo en marcha, para unirse a él")
v = esperar(ana, s4)
comprobar(v["n_mensajes"] == 2 and v["encargo"]["estado"] == "terminado", "la conversación no se duplica")
comprobar(enviar(otro, s4, 1, "tarde")[1].get("code") == "desactualizada" and turno(otro, s4, 2, "ya al día")[0] == 200, "la otra pestaña se pone al día y sigue")

# ── eventos en vivo, conexión cortada y recarga ──
s5 = nueva(ana, titulo="En vivo")
enviar(ana, s5, 0, "lento 3 en vivo")
ev = eventos(ana, s5, 0, segundos=8, parar=lambda e: e[1] == "encargo" and e[3]["estado"] == "terminado")
tipos = [(e[1], (e[3] or {}).get("estado") if e[1] == "encargo" else e[2]) for e in ev]
primero = next((e for e in ev if e[1] == "mensaje"), None)
trabajando = next((e for e in ev if e[1] == "encargo" and e[3]["estado"] == "trabajando"), None)
fin = next((e for e in ev if e[1] == "encargo" and e[3]["estado"] == "terminado"), None)
comprobar(primero and primero[2] == 1 and primero[0] < 1.5 and trabajando and trabajando[0] < 2, "eventos: el mensaje y «trabajando» llegan al momento, no al final (%s)" % tipos)
comprobar(fin and fin[0] >= 2 and [e[2] for e in ev if e[1] == "mensaje"] == [1, 2], "eventos: la respuesta y el fin llegan cuando están")
# cortar la conexión a mitad y volver con Last-Event-ID: llega solo lo que faltaba
enviar(ana, s5, 2, "lento 3 tras cortar")
ev1 = eventos(ana, s5, 2, segundos=1.5)
v = ana.j("GET", SES + "/" + s5)[1]
comprobar(v["encargo"]["estado"] == "trabajando" and v["n_mensajes"] == 3, "al recargar a mitad, la página ve el encargo trabajando y lo que ya está guardado")
ultimo = max(e[2] for e in ev1 if e[1] == "mensaje")
ev2 = eventos(ana, s5, 0, ultimo=ultimo, segundos=8, parar=lambda e: e[1] == "encargo" and e[3]["estado"] == "terminado")
comprobar(ultimo == 3 and [e[2] for e in ev2 if e[1] == "mensaje"] == [4], "conexión cortada: al reconectarse (Last-Event-ID) llega solo lo que faltaba")
s6 = nueva(ana, titulo="Sin nadie")
enviar(ana, s6, 0, "lento 2 sin volver")
time.sleep(3.5)
v = ana.j("GET", SES + "/" + s6)[1]
comprobar(v["n_mensajes"] == 2 and v["encargo"]["estado"] == "terminado", "la respuesta se guarda aunque nadie mire (pestaña cerrada)")

# ── Detener y topes ──
s7 = nueva(ana, titulo="Detener")
st, r = enviar(ana, s7, 0, "lento 8 algo largo")
time.sleep(1)
t0 = time.time()
st, d = ana.j("POST", "/api/asistente/encargos/%s/detener" % r["encargo"]["id"])
v = esperar(ana, s7, limite=5)
comprobar(st == 200 and v["encargo"]["estado"] == "detenido" and time.time() - t0 < 3, "Detener corta la llamada en curso al momento")
comprobar(v["n_mensajes"] == 1 and turno(ana, s7, 1, "otra cosa")[1]["encargo"]["estado"] == "terminado", "lo guardado queda y se puede seguir")
comprobar(beto.j("POST", "/api/asistente/encargos/%s/detener" % r["encargo"]["id"])[0] == 404, "otro usuario no lo detiene")
s8 = nueva(ana, titulo="Topes")
st, r = turno(ana, s8, 0, "Crea un parque", tope_pasos=1)
comprobar(r["encargo"]["estado"] == "detenido" and r["encargo"]["motivo"] == "tope_pasos" and r["n"] == 3 and "«sigue»" in r["encargo"]["error"],
          "tope de pasos: se detiene tras 1 llamada, con la herramienta ya hecha y un aviso claro")
st, r = turno(ana, s8, 3, "Crea otro", tope_gasto=0.001)
comprobar(r["encargo"]["motivo"] == "tope_gasto" and r["encargo"]["pasos"] == 1, "tope de gasto: se detiene al pasarlo")
st, r = turno(ana, s8, r["n"], "sigue", tope_pasos=1000, tope_gasto=1000)
comprobar(r["encargo"]["tope_pasos"] == 40 and r["encargo"]["tope_gasto"] == 3, "el navegador no puede subir los topes del servidor")

# ── permisos ──
comprobar(beto.j("GET", SES + "/" + s1)[0] == 404 and beto.j("PATCH", SES + "/" + s1, {"titulo": "x"})[0] == 404
          and enviar(beto, s1, 4, "hola")[0] == 404 and listar(beto) == [], "otro usuario no la ve, ni la cambia, ni escribe en ella")
comprobar(beto.j("GET", SES + "/%s/vivo" % s1)[0] == 404 and Cliente().j("GET", SES + "/%s/vivo" % s1)[0] == 401, "los eventos también piden sesión y dueño")
comprobar(Cliente().j("GET", SES)[0] == 401 and enviar(ana, "nada", 0, "x")[0] == 404, "sin entrar: 401; sesión inventada: 404")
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

# ── editor: sus herramientas las ejecuta una pestaña; el encargo espera con estado claro ──
E = "/api/proyectos/%s/asistente" % pid
ENC = "/api/asistente/encargos/"
se = nueva(ana, origen="editor", proyecto=pid, mapa=mapa)
st, r = turno(ana, se, 0, "editor dime", ruta=E)
e = r["encargo"]
comprobar(st == 200 and e["estado"] == "esperando" and e["actividad"] == "esperando:estado_mapa" and r["n"] == 2,
          "editor: el encargo espera a que una pestaña del editor ejecute estado_mapa")
comprobar([x["id"] for x in ana.j("GET", "/api/asistente/encargos?proyecto=" + pid)[1]["encargos"]] == [e["id"]] and not beto.j("GET", "/api/asistente/encargos")[1]["encargos"],
          "editor: al abrir el mapa, la pestaña encuentra el encargo que espera (solo los suyos)")
st, t1 = ana.j("POST", ENC + e["id"] + "/tomar", {"pestana": "A"})
st2, t2 = otro.j("POST", ENC + e["id"] + "/tomar", {"pestana": "B"})
comprobar(t1["tomado"] and t1["herramientas"][0]["name"] == "estado_mapa" and not t2["tomado"], "editor: solo una pestaña se queda con las herramientas")
uso = t1["herramientas"][0]
comprobar(otro.j("POST", ENC + e["id"] + "/resultados", {"pestana": "B", "resultados": [{"type": "tool_result", "tool_use_id": uso["id"], "content": "{}"}]})[0] == 409,
          "editor: otra pestaña no entrega resultados")
comprobar(ana.j("POST", ENC + e["id"] + "/resultados", {"pestana": "A", "resultados": [{"type": "tool_result", "tool_use_id": "inventado", "content": "x"}]})[0] == 409,
          "editor: resultados inventados: 409")
st, _ = ana.j("POST", ENC + e["id"] + "/resultados", {"pestana": "A", "resultados": [{"type": "tool_result", "tool_use_id": uso["id"], "content": "{}"}]})
v = esperar(ana, se, hasta=("terminado",))
comprobar(st == 200 and v["n_mensajes"] == 4 and v["encargo"]["estado"] == "terminado", "editor: con el resultado, el servidor sigue solo hasta el final")
crudo = ana.pedir("GET", SES + "/" + se)[2].decode()
comprobar(crudo.index('"z"') < crudo.index('"a"', crudo.index('"z"')), "los bloques se guardan con sus claves en orden")
# la pestaña que tomó las herramientas se cierra: al vencer su plazo se dan por interrumpidas (nunca se ejecutan dos veces) y sigue
st, r = turno(ana, se, 4, "editor otra vez", ruta=E)
e = r["encargo"]
ana.j("POST", ENC + e["id"] + "/tomar", {"pestana": "A"})
v = esperar(ana, se, hasta=("terminado",), limite=20)
comprobar(v["encargo"]["estado"] == "terminado" and v["mensajes"][6]["content"][0].get("is_error") and "interrumpió" in v["mensajes"][6]["content"][0]["content"],
          "editor: si la pestaña desaparece con las herramientas, se cierran como interrumpidas y la conversación sigue")
# esperaba al editor y la persona escribe otra cosa
st, r = turno(ana, se, v["n_mensajes"], "editor y otra", ruta=E)
st, r2 = turno(ana, se, r["n"], "mejor nada", ruta=E)
comprobar(r2["encargo"]["estado"] == "terminado" and "interrumpió" in r2["mensajes"][r["n"]]["content"][0]["content"],
          "editor: escribir mientras espera cierra lo pendiente como interrumpido y atiende lo nuevo")
comprobar(enviar(ana, se, r2["n"], "x")[0] == 409 and enviar(ana, s1, 4, "x", ruta=E)[0] == 409, "cada sesión solo se sigue desde su sitio")
comprobar(enviar(beto, se, 0, "x", ruta=E)[0] == 404, "editor: un ajeno no entra")
# revisión final: la hace una sola pestaña
st, r = turno(ana, se, r2["n"], "coloca %s en el editor" % pid, ruta=E)
st, t = ana.j("POST", ENC + r["encargo"]["id"] + "/tomar", {"pestana": "A"})
ana.j("POST", ENC + r["encargo"]["id"] + "/resultados", {"pestana": "A", "resultados": [{"type": "tool_result", "tool_use_id": t["herramientas"][0]["id"], "content": json.dumps({"ids": ["n1", "n2"]})}]})
v = esperar(ana, se, hasta=("terminado",))
comprobar(v["encargo"]["revisar"], "editor: al terminar queda pendiente la revisión final de lo colocado")
st, rv1 = ana.j("POST", ENC + r["encargo"]["id"] + "/revisar")
st, rv2 = otro.j("POST", ENC + r["encargo"]["id"] + "/revisar")
comprobar(rv1["ids"] == ["n1", "n2"] and rv2["ids"] is None and rv1["n"] == v["n_mensajes"], "editor: la revisión final la hace una sola pestaña (%s %s)" % (rv1, rv2))

# ── creador de assets: igual que el editor ──
sc = nueva(ana, origen="creador")
st, r = turno(ana, sc, 0, "modelo de buzón", ruta="/api/asistente/creador")
comprobar(st == 200 and r["encargo"]["estado"] == "esperando" and r["content"][0]["name"] == "definir_modelo", "creador: pide cambiar el modelo y espera a la página")
st, v = ana.j("POST", "/api/biblioteca/modelos/validar", {"piezas": r["content"][0]["input"]["piezas"]})
comprobar(st == 200 and v["piezas"][0]["color"] == "#c0392b", "creador: el servidor valida las piezas")
comprobar(ana.j("POST", "/api/biblioteca/modelos/validar", {"piezas": [{"forma": "toro"}]})[0] == 400, "creador: piezas no válidas dan 400")
st, t = ana.j("POST", ENC + r["encargo"]["id"] + "/tomar", {"pestana": "C"})
ana.j("POST", ENC + r["encargo"]["id"] + "/resultados", {"pestana": "C", "resultados": [{"type": "tool_result", "tool_use_id": t["herramientas"][0]["id"], "content": "{}"}]})
v = esperar(ana, sc, hasta=("terminado",))
comprobar(v["n_mensajes"] == 4, "creador: sigue con el resultado")
comprobar(enviar(ana, sc, 4, "x")[0] == 409 and enviar(beto, sc, 4, "x", ruta="/api/asistente/creador")[0] == 404, "creador: ni desde el panel ni otro usuario")
st, r = ana.j("PATCH", SES + "/" + sc, {"asset": aid})
comprobar(st == 200 and r["asset"]["id"] == aid and listar(ana, "?origen=creador&asset=" + aid) == [sc], "creador: al guardar el modelo, la conversación queda unida a él")

# ── revisor automático del panel (sin llamar más veces a Claude) ──
st, pr = ana.j("POST", "/api/proyectos", {"nombre": "Para revisar", "plantilla": "vacio", "ancho": 60, "largo": 40})
sr = nueva(ana)
st, r = turno(ana, sr, 0, "coloca %s cosas" % pr["id"])
comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and "Corregido: «Silla volante» flota" in r["revision"] and "Queda por mirar" in r["revision"] and "se meten" in r["revision"],
          "revisor: al terminar apoya la silla y avisa de los coches (%s)" % r.get("revision"))
st, r2 = turno(ana, sr, r["n"], "gracias")
comprobar(st == 200 and not r2["revision"] and "revisor automático" in json.dumps(falso()["messages"][-1], ensure_ascii=False), "revisor: Claude se entera en el mensaje siguiente; y sin cosas nuevas no revisa")
E2 = "/api/proyectos/%s/espacio" % pr["id"]
doc = {"tipo": "objeto:silla", "datos": {"x": -5, "y": 1, "z": 0, "giroY": 0, "origen": "base", "sx": .66, "sy": .98, "sz": .67}, "props": {}}
st, r = ana.j("POST", E2, {"op": "revisar", "datos": {"ids": ["zz"], "propios": True}, "docs": {"zz": doc}})
comprobar(st == 200 and r["cambios"] == [{"id": "zz", "y": 0}], "editor: revisa lo que aún no se guardó y devuelve el cambio")
st, r = ana.j("POST", E2, {"op": "medir", "datos": {"objetos": ["zz"], "puntos": [[0, 0]]}, "docs": {"zz": doc}})
comprobar(st == 200 and r["objetos"][0]["separacion_del_apoyo_m"] == 1 and r["puntos"][0]["altura_m"] == 0, "editor: medir")
comprobar(ana.j("POST", E2, {"op": "libre", "datos": {"ancho": "x"}})[0] == 400 and ana.j("POST", E2, {"op": "borrar"})[0] == 400, "editor: datos u operación no válidos: 400")
comprobar(beto.j("POST", E2, {"op": "revisar"})[0] in (403, 404), "editor: otro usuario no puede")
st, r = ana.j("POST", "/api/biblioteca/modelos/validar", {"nombre": "Caja", "estilo": "realista", "piezas": [{"forma": "caja", "centro": [0, .5, 0], "tamano": [1, 1, 1], "color": "#ff0000"}]})
comprobar(st == 200 and r["piezas"][0]["bisel"] > 0 and "Todo bien" in r["resumen"], "creador: piezas con estilo y revisadas")

# ── cambio de modelo: el segundo servidor usa otro modelo con la misma base ──
if PROD:
    sx = nueva(ana, titulo="Cambio de modelo")
    turno(ana, sx, 0, "hola con un modelo")
    m1 = falso()["model"]
    viejo, cliente.BASE = cliente.BASE, PROD
    st, r = turno(ana, sx, 2, "y ahora con otro")
    cliente.BASE = viejo
    f = falso()
    comprobar(st == 200 and r["encargo"]["estado"] == "terminado" and f["model"] != m1 and f["descartados"],
              "cambio de modelo: la conversación sigue y la API descarta el thinking del otro modelo (%s → %s)" % (m1, f["model"]))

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
