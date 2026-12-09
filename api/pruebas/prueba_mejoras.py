"""«Proponer mejoras»: «mejora este mapa» → analizar → proponer_mejoras (el encargo termina y espera) → la elección vuelve como resultado
de la herramienta → aplica solo lo elegido → 2 o 3 ideas para seguir (sin hacerlas). En el panel, una versión antes de tocar el mapa.

Contra un servidor de PRUEBA con el Claude falso (falso_claude.py):
    python prueba_mejoras.py http://127.0.0.1:8000
"""
import json
import sys
import time
import urllib.request

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

sufijo = str(int(time.time() * 1000))
SES = "/api/asistente/sesiones"
FINALES = ("terminado", "detenido", "error", "esperando")

c = Cliente()
st, _u = c.j("POST", "/api/cuenta/registro", {"nombre": "Mejora", "email": "mejora-%s@prueba.test" % sufijo, "clave": "clave-segura-1"})
assert st == 200, (st, _u)


def esperar(sid, limite=40):
    fin, v = time.time() + limite, {}
    while time.time() < fin:
        v = c.j("GET", SES + "/" + sid)[1]
        if v.get("encargo") and v["encargo"]["estado"] in FINALES:
            return v
        time.sleep(0.2)
    return v


def turno(sid, desde, mensaje=None, ruta="/api/asistente", **mas):
    st, r = c.j("POST", ruta, {"version": 2, "sesion": sid, "desde": desde, **({"mensaje": mensaje} if mensaje is not None else {}), **mas})
    if st != 202:
        return st, r
    return 200, esperar(sid)


def ultimo_uso(v):
    m = v["mensajes"][-1]
    return next((b for b in m["content"] if isinstance(b, dict) and b.get("type") == "tool_use"), None) if m["role"] == "assistant" else None


def falso():
    return json.loads(urllib.request.urlopen("http://127.0.0.1:18080/").read())


st, pr = c.j("POST", "/api/proyectos", {"nombre": "Plaza", "plantilla": "vacio", "ancho": 60, "largo": 40})
assert st in (200, 201), (st, pr)
pid = pr["id"]

# ── análisis (también el del editor) ──
st, a = c.j("POST", "/api/proyectos/%s/espacio" % pid, {"op": "analizar", "datos": {}, "docs": {
    "f1": {"tipo": "objeto:farola", "datos": {"x": 2, "y": 0, "z": 2, "giroY": 0, "origen": "base", "sx": .3, "sy": 4, "sz": .3}, "props": {}}}})
comprobar(st == 200 and a["objetos"] >= 1 and "zonas_vacias" in a and a["luces"]["cantidad"] >= 1 and "rendimiento" in a,
          "analizar: objetos, luces, zonas vacías y rendimiento (%s)" % {k: a.get(k) for k in ("objetos", "luces")})

# ── panel: proponer y esperar ──
st, s = c.j("POST", SES, {})
sid = s["id"]
st, v = turno(sid, 0, "mejora este mapa " + pid)
uso = ultimo_uso(v) if st == 200 else None
comprobar(st == 200 and v["encargo"]["estado"] == "terminado" and uso and uso["name"] == "proponer_mejoras" and len(uso["input"]["mejoras"]) == 3,
          "panel: «mejora este mapa» analiza y termina mostrando la lista, sin cambiar nada (%s)" % (v.get("encargo") or {}).get("estado"))
comprobar(any(b.get("name") == "analizar_mapa" for m in v["mensajes"] for b in (m["content"] if isinstance(m["content"], list) else [])),
          "panel: antes de proponer usó analizar_mapa")
comprobar("proponer_mejoras" in set(falso().get("herramientas", [])), "proponer_mejoras está entre las herramientas del panel")
n = v["n_mensajes"]

# elección sin propuesta pendiente: no hay nada que continuar
st2, s2 = c.j("POST", SES, {})
comprobar(c.j("POST", "/api/asistente", {"version": 2, "sesion": s2["id"], "desde": 0, "eleccion": {"elegidas": [0]}})[0] == 400,
          "elegir sin lista pendiente: 400")

st, v = turno(sid, n, eleccion={"elegidas": [1, 0, 7, "x"]})
res = next((b for b in v["mensajes"][n]["content"] if b.get("type") == "tool_result"), {}) if st == 200 else {}
comprobar(st == 200 and "eligió aplicar" in res.get("content", "") and "Poner una banca" in res["content"] and "Añadir farolas" in res["content"]
          and "Quitar objetos" not in res["content"] and "[elegidas: 1, 2]" in res["content"] and not res.get("is_error"),
          "la elección llega como resultado de proponer_mejoras, solo las elegidas y sin índices raros")
comprobar("versión «Antes de las mejoras»" in res.get("content", ""), "panel: el resultado dice que hay una versión para volver")
vs = c.j("GET", "/api/db/versiones", cab={"X-OO-Proyecto": pid})[1]
comprobar(any((d.get("data") or {}).get("nombre") == "Antes de las mejoras" for d in vs.get("docs", [])),
          "panel: se guardó la versión «Antes de las mejoras» antes de aplicar")
uso = ultimo_uso(v)
comprobar(v["encargo"]["estado"] == "terminado" and uso and uso["name"] == "proponer_mejoras" and uso["input"]["tipo"] == "siguientes"
          and 2 <= len(uso["input"]["mejoras"]) <= 3, "al terminar sugiere 2 o 3 ideas para seguir, sin hacerlas")

# escribir otra cosa con «siguientes» pendiente: se responde la herramienta y sigue la conversación
n = v["n_mensajes"]
st, v = turno(sid, n, "gracias")
res = v["mensajes"][n]["content"] if st == 200 else []
comprobar(st == 200 and res[0].get("type") == "tool_result" and "vio las ideas" in res[0]["content"] and not res[0].get("is_error")
          and any(b.get("type") == "text" and b["text"] == "gracias" for b in res), "un mensaje nuevo cierra las ideas sin error y sigue")

# «Ninguna»
st, s3 = c.j("POST", SES, {})
st, v = turno(s3["id"], 0, "mejora este mapa " + pid)
st, v = turno(s3["id"], v["n_mensajes"], eleccion={"elegidas": []})
comprobar(st == 200 and "no eligió ninguna" in json.dumps(v["mensajes"][-2], ensure_ascii=False) and v["mensajes"][-1]["content"][-1]["text"].startswith("De acuerdo"),
          "«Ninguna»: no aplica nada")

# ── editor: la misma lista; lo elegido lo aplica la pestaña y se puede deshacer ──
st, se = c.j("POST", SES, {"origen": "editor", "proyecto": pid})
R = "/api/proyectos/%s/asistente" % pid
st, r = c.j("POST", R, {"version": 2, "sesion": se["id"], "desde": 0, "mensaje": "mejora este mapa"})
v = esperar(se["id"])
comprobar(v["encargo"]["estado"] == "esperando" and ultimo_uso(v)["name"] == "analizar_mapa", "editor: analizar_mapa lo hace la pestaña")
st, t = c.j("POST", "/api/asistente/encargos/%s/tomar" % v["encargo"]["id"], {"pestana": "p1"})
uso = ultimo_uso(v)
st, _ = c.j("POST", "/api/asistente/encargos/%s/resultados" % v["encargo"]["id"], {"pestana": "p1", "resultados": [
    {"type": "tool_result", "tool_use_id": uso["id"], "content": json.dumps(a)}]})
v = esperar(se["id"])
uso = ultimo_uso(v)
comprobar(v["encargo"]["estado"] == "terminado" and uso["name"] == "proponer_mejoras", "editor: termina con la lista (no espera a la pestaña)")
st, v = turno(se["id"], v["n_mensajes"], ruta=R, eleccion={"elegidas": [0]})
uso = ultimo_uso(v)
comprobar(v["encargo"]["estado"] == "esperando" and uso["name"] == "colocar_objetos" and "deshacer de una vez" in json.dumps(v["mensajes"][-2], ensure_ascii=False),
          "editor: aplica lo elegido con las herramientas de la pestaña (se deshace por encargo)")

print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
