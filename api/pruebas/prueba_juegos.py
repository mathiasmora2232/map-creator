"""Juegos y carpetas: niveles en orden con sus textos, recursos y personajes, un mapa en un solo juego, carpetas sueltas, conversaciones
por carpeta, contexto para el asistente (una sola vez y solo si cambia), archivos de la carpeta, herramientas del MCP, lista para
exportar el juego entero y permisos por sección. Con el Claude falso.

Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test y el Claude falso en ANTHROPIC_BASE_URL (en el puerto 18080):
    python api/pruebas/prueba_juegos.py http://127.0.0.1:8077
"""
import io
import json
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
ADMIN = "admin-prueba@prueba.test"
SES = "/api/asistente/sesiones"
CAJA = [{"forma": "caja", "pos": [0, 0.5, 0], "tam": [1, 1, 1]}]


def cuenta(nombre, email=None):
    c, email = Cliente(), email or f"{nombre}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    if st == 409:
        st, u = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, c.j("GET", "/api/cuenta/yo")[1]["id"]


def falso():
    return json.loads(urllib.request.urlopen("http://127.0.0.1:18080/").read())


def esperar(c, sid, limite=40):
    fin, v = time.time() + limite, {}
    while time.time() < fin:
        v = c.j("GET", SES + "/" + sid)[1]
        if v.get("encargo") and v["encargo"]["estado"] in ("terminado", "detenido", "error", "esperando"):
            return v
        time.sleep(0.2)
    return v


def turno(c, sid, texto, ruta="/api/asistente"):
    n = c.j("GET", SES + "/" + sid)[1]["n_mensajes"]
    st, r = c.j("POST", ruta, {"version": 2, "sesion": sid, "desde": n, "mensaje": texto})
    return (st, r) if st != 202 else (200, esperar(c, sid))


def textos_usuario(m):
    return [b.get("text", "") for b in m["content"] if isinstance(b, dict) and b.get("type") == "text"] if isinstance(m["content"], list) else [m["content"]]


def png():
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 80, 40)).save(b, "PNG")
    return b.getvalue()


adm, _ = cuenta("Admin", ADMIN)
ana, ana_id = cuenta("Ana")
beto, beto_id = cuenta("Beto")

# ── mapas y assets de Ana
mapas = [ana.j("POST", "/api/proyectos", {"nombre": n, "plantilla": "vacio"})[1] for n in ("La granja", "El bosque", "El castillo")]
p1, p2, p3 = (m["id"] for m in mapas)
banca = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Banca", "piezas": CAJA})[1]["asset"]["id"]
heroe = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Héroe", "piezas": CAJA})[1]["asset"]["id"]
ana.j("PATCH", f"/api/biblioteca/assets/{heroe}", {"categoria": "personaje"})

# ── crear un juego con niveles en orden
st, j = ana.j("POST", "/api/juegos", {"nombre": "La Última Cosecha", "subtitulo": "Una granja en peligro", "descripcion": "Salva la granja.",
                                      "instrucciones": "Estilo low poly. Persona de 1,75 m.", "mapas": [p1, p2]})
comprobar(st == 201 and j["es_juego"] and [m["id"] for m in j["mapas"]] == [p1, p2] and [m["nivel"] for m in j["mapas"]] == [1, 2],
          "crear un juego con dos mapas como niveles 1 y 2")
jid = j["id"]
comprobar(j["subtitulo"] == "Una granja en peligro" and j["descripcion"] == "Salva la granja." and j["mapas"][0]["nombre"] == "La granja",
          "título, subtítulo y descripción del juego; el nivel toma el nombre del mapa si no tiene uno propio")
st, j = ana.j("POST", f"/api/juegos/{jid}/mapas", {"proyecto": p3, "nombre": "El asalto", "subtitulo": "Noche", "descripcion": "Entra al castillo.",
                                                   "objetivo": "Abrir la puerta"})
comprobar(st == 200 and j["mapas"][2]["nivel"] == 3 and j["mapas"][2]["objetivo"] == "Abrir la puerta" and j["mapas"][2]["subtitulo"] == "Noche",
          "añadir un tercer nivel con título, subtítulo, descripción y objetivo")
st, j = ana.j("PATCH", f"/api/juegos/{jid}/mapas/{p1}", {"nombre": "Nivel de la granja", "objetivo": "Recoger el trigo"})
comprobar(st == 200 and j["mapas"][0]["nombre"] == "Nivel de la granja" and j["mapas"][0]["objetivo"] == "Recoger el trigo", "cambiar los textos de un nivel")
st, j = ana.j("PUT", f"/api/juegos/{jid}/mapas/orden", {"orden": [p3, p1]})
comprobar(st == 200 and [m["id"] for m in j["mapas"]] == [p3, p1, p2], "reordenar los niveles (los que faltan quedan detrás)")
comprobar(ana.j("PUT", f"/api/juegos/{jid}/mapas/orden", {"orden": [p1, banca]})[0] == 400, "un orden con algo que no es del juego se rechaza")

# ── un mapa en un solo juego
st, j2 = ana.j("POST", "/api/juegos", {"nombre": "Otro juego"})
st, r = ana.j("POST", f"/api/juegos/{j2['id']}/mapas", {"proyecto": p1})
comprobar(st == 409 and "La Última Cosecha" in r["error"], "un mapa ya usado como nivel no entra en otro juego (dice en cuál está)")
ana.j("DELETE", f"/api/juegos/{j2['id']}")

# ── recursos y personajes
ana.j("POST", f"/api/juegos/{jid}/assets", {"asset": banca})
st, j = ana.j("POST", f"/api/juegos/{jid}/assets", {"asset": heroe})
comprobar(st == 200 and {a["nombre"]: a["personaje"] for a in j["assets"]} == {"Banca": False, "Héroe": True},
          "recursos del juego; un asset de categoría «personaje» queda enlazado como personaje")

# ── privado: Beto no ve ni toca el juego, ni puede meter mapas ajenos
comprobar(beto.j("GET", f"/api/juegos/{jid}")[0] == 404 and beto.j("PATCH", f"/api/juegos/{jid}", {"nombre": "x"})[0] == 404,
          "otra persona no ve ni cambia el juego (404)")
bj = beto.j("POST", "/api/juegos", {"nombre": "Juego de Beto"})[1]
comprobar(beto.j("POST", f"/api/juegos/{bj['id']}/mapas", {"proyecto": p2})[0] == 404, "no se puede meter el mapa de otra persona en un juego")
ana.j("POST", f"/api/proyectos/{p2}/miembros", {"email": f"beto-{suf}@prueba.test", "rol": "editor"})
st, r = beto.j("POST", f"/api/juegos/{bj['id']}/mapas", {"proyecto": p2})
comprobar(st == 403, "aunque sea editor de ese mapa, solo el dueño lo pone como nivel")

# ── Mis mapas y la cabecera del editor
lista = {p["id"]: p for p in ana.j("GET", "/api/proyectos")[1]}
comprobar(lista[p2]["juego"] == {"id": jid, "titulo": "La Última Cosecha", "nivel": 3, "total": 3}, "Mis mapas marca «Nivel 3 de 3 · La Última Cosecha»")
v = ana.j("GET", f"/api/proyectos/{p1}")[1]["juego"]
comprobar(v["nivel"] == 2 and v["anterior"]["id"] == p3 and v["siguiente"]["id"] == p2 and v["nombre"] == "Nivel de la granja",
          "el editor recibe el juego, el número de nivel y los niveles vecinos")
v = beto.j("GET", f"/api/proyectos/{p2}")[1]["juego"]
comprobar(v and v["nivel"] == 3 and v["anterior"] is None and not v["propio"], "quien colabora en un nivel ve el juego, pero no enlaces a niveles que no puede abrir")

# ── carpetas sueltas: agrupan mapas y assets; pueden convertirse en juego
st, c = ana.j("POST", "/api/carpetas", {"nombre": "Ideas", "icono": "💡", "instrucciones": "Todo en metros.", "mapas": [p1], "assets": [banca]})
comprobar(st == 201 and not c["es_juego"] and c["n_mapas"] == 1 and c["n_assets"] == 1, "carpeta suelta con un mapa y un asset (un mapa de un juego puede estar además en carpetas)")
cid = c["id"]
lst = ana.j("GET", "/api/carpetas")[1]["carpetas"]
comprobar({x["id"] for x in lst} >= {cid, jid} and ana.j("GET", f"/api/juegos/{cid}")[0] == 404,
          "/api/carpetas lista carpetas y juegos; /api/juegos no abre una carpeta suelta")
st, r = ana.j("POST", "/api/juegos", {"carpeta": cid})
comprobar(st == 409, "una carpeta con un mapa que ya es nivel de otro juego no se convierte")
ana.j("DELETE", f"/api/carpetas/{cid}/mapas/{p1}")
p4 = ana.j("POST", "/api/proyectos", {"nombre": "Prototipo", "plantilla": "vacio"})[1]["id"]
ana.j("POST", f"/api/carpetas/{cid}/mapas", {"proyecto": p4})
st, r = ana.j("POST", "/api/juegos", {"carpeta": cid, "subtitulo": "Ahora es juego"})
comprobar(st == 201 and r["es_juego"] and r["mapas"][0]["id"] == p4 and r["subtitulo"] == "Ahora es juego", "convertir una carpeta en juego: sus mapas pasan a ser niveles")
ana.j("DELETE", f"/api/juegos/{cid}")
st, c = ana.j("POST", "/api/carpetas", {"nombre": "Referencias", "instrucciones": "Usa colores cálidos."})
cid = c["id"]

# ── conversaciones por carpeta y contexto para el asistente
s1 = ana.j("POST", SES, {"origen": "panel", "carpeta": cid})[1]
comprobar(s1["carpeta"]["id"] == cid, "una conversación nueva dentro de una carpeta")
adj = ana.j("POST", "/api/asistente/adjuntos", cuerpo=png(), cab={"X-Nombre": quote("boceto.png"), "Content-Type": "application/octet-stream"})[1]
st, c = ana.j("POST", f"/api/carpetas/{cid}/archivos", {"adjunto": adj["id"]})
comprobar(st == 200 and c["archivos"][0]["nombre"] == "boceto.png", "un archivo de referencia en la carpeta")
st, v = turno(ana, s1["id"], "hola")
m0 = v["mensajes"][0]
t0 = "\n".join(textos_usuario(m0))
comprobar('<carpeta nombre="Referencias">' in t0 and "Usa colores cálidos." in t0 and any(b.get("type") == "adjunto" for b in m0["content"]),
          "el primer mensaje lleva las instrucciones de la carpeta y su archivo")
api = falso()["messages"][0]["content"]
comprobar(any(b.get("type") == "image" for b in api) and any("<carpeta" in b.get("text", "") for b in api), "a Claude le llegan las instrucciones y la imagen")
st, v = turno(ana, s1["id"], "otra cosa")
comprobar(not any("<carpeta" in t or "<contexto>" in t for t in textos_usuario(v["mensajes"][2])) and not any(b.get("type") == "adjunto" for b in v["mensajes"][2]["content"]),
          "sin cambios, el siguiente mensaje no repite el contexto ni el archivo")
ana.j("PATCH", f"/api/carpetas/{cid}", {"instrucciones": "Usa colores fríos."})
st, v = turno(ana, s1["id"], "y ahora")
t4 = "\n".join(textos_usuario(v["mensajes"][4]))
comprobar("Usa colores fríos." in t4 and v["mensajes"][0] == m0, "un cambio de instrucciones llega una vez y lo guardado no se reescribe")
st, v = turno(ana, s1["id"], "sigue")
comprobar("<carpeta" not in "\n".join(textos_usuario(v["mensajes"][6])), "…y no se repite después")

# conversación de un nivel: entra sola en el juego y lleva el bloque <juego>
s2 = ana.j("POST", SES, {"origen": "panel", "proyecto": p3})[1]
comprobar(s2["carpeta"] and s2["carpeta"]["id"] == jid and s2["carpeta"]["juego"], "una conversación de un nivel entra sola en su juego")
st, v = turno(ana, s2["id"], "qué hago aquí")
t = "\n".join(textos_usuario(v["mensajes"][0]))
comprobar('<juego titulo="La Última Cosecha">' in t and "1. «El asalto»" in t and "Objetivo: Abrir la puerta" in t and "← esta conversación es de este nivel" in t,
          "el bloque <juego> trae los niveles en orden, sus objetivos y marca este nivel")
comprobar("«Banca»" in t and "Personajes:" in t and "«Héroe»" in t and "anadir_al_juego" in t, "…y los recursos, los personajes y la regla de reutilizarlos")
# quien colabora: el juego y su nivel, no los otros niveles ni los recursos
s3 = beto.j("POST", SES, {"origen": "panel", "proyecto": p2})[1]
st, v = turno(beto, s3["id"], "hola")
t = "\n".join(textos_usuario(v["mensajes"][0]))
comprobar(s3["carpeta"] is None and "<juego" in t and "El bosque" in t and "El asalto" not in t and "Banca" not in t,
          "quien colabora en un nivel recibe el juego y su nivel, no los demás niveles ni los recursos")

# mover y filtrar conversaciones por carpeta
st, r = ana.j("PATCH", f"{SES}/{s2['id']}", {"carpeta": cid})
comprobar(st == 200 and r["carpeta"]["id"] == cid, "mover una conversación a otra carpeta")
ids = [s["id"] for s in ana.j("GET", f"{SES}?carpeta={cid}")[1]["sesiones"]]
comprobar(set(ids) == {s1["id"], s2["id"]}, "filtrar las conversaciones de una carpeta")
ana.j("PATCH", f"{SES}/{s2['id']}", {"carpeta": "ninguna"})
comprobar(s2["id"] in [s["id"] for s in ana.j("GET", f"{SES}?carpeta=ninguna")[1]["sesiones"]], "«Sin carpeta»")
comprobar(beto.j("PATCH", f"{SES}/{s3['id']}", {"carpeta": cid})[0] == 404, "no se puede meter una conversación en la carpeta de otra persona")

# ── herramientas del MCP en el chat del panel (las ejecuta el servidor con los permisos de la persona)
herr = falso().get("herramientas") or []
comprobar({"ver_juego", "crear_juego", "cambiar_juego", "anadir_al_juego"} <= set(herr), "el chat del panel tiene ver_juego, crear_juego, cambiar_juego y anadir_al_juego")

# ── exportar el juego entero: la lista que arma el navegador
st, m = ana.j("GET", f"/api/juegos/{jid}/exportar")
comprobar(st == 200 and m["formato"] == "map-creator-juego" and [n["proyecto"] for n in m["niveles"]] == [p3, p1, p2]
          and m["niveles"][0]["objetivo"] == "Abrir la puerta" and len(m["recursos"]) == 2, "lista para exportar: niveles en orden con sus textos y recursos")

# ── permisos por sección (los decide el administrador)
adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"permisos": {"exportar": "ninguno"}})
comprobar(ana.j("GET", f"/api/juegos/{jid}/exportar")[0] == 403, "sin «Exportar» no puede exportar el juego")
adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"permisos": {"juegos": "ver"}})
comprobar(ana.j("GET", f"/api/juegos/{jid}")[0] == 200 and ana.j("PATCH", f"/api/juegos/{jid}", {"nombre": "x"})[0] == 403
          and ana.j("POST", "/api/juegos", {"nombre": "y"})[0] == 403, "con «Juegos: ver» mira pero no crea ni cambia")
comprobar(ana.j("PATCH", f"/api/carpetas/{jid}", {"nombre": "x"})[0] == 403, "…tampoco cambia el juego por la ruta de carpetas")
adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"permisos": {"juegos": "ninguno"}})
comprobar(ana.j("GET", "/api/juegos")[0] == 403 and all(not x["es_juego"] for x in ana.j("GET", "/api/carpetas")[1]["carpetas"]),
          "sin «Juegos» no ve juegos (ni en la lista de carpetas)")
comprobar(ana.j("GET", f"/api/proyectos/{p1}")[1]["juego"] is None and ana.j("POST", "/api/carpetas", {"nombre": "Suelta"})[0] == 201,
          "…ni la marca de juego en sus mapas, pero sí usa carpetas sueltas")
adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"rol": "lector", "permisos": {}})
comprobar(ana.j("POST", "/api/carpetas", {"nombre": "No"})[0] == 403, "en solo lectura no crea carpetas")
adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"rol": "editor", "permisos": {}})
ev = {e["evento"] for e in adm.j("GET", f"/api/admin/auditoria?usuario={ana_id}&limite=100")[1]["eventos"]}
comprobar({"juego_crear", "juego_exportar", "carpeta_crear", "juego_borrar"} <= ev, "crear, borrar y exportar juegos queda en el registro de actividad")

# ── borrar: las conversaciones quedan sin carpeta; los mapas siguen
st, _ = ana.j("DELETE", f"/api/carpetas/{cid}")
s1v = ana.j("GET", f"{SES}/{s1['id']}")[1]
comprobar(st == 200 and s1v["carpeta"] is None and len(s1v["mensajes"]) == 8, "borrar una carpeta deja sus conversaciones «Sin carpeta» e intactas")
ana.j("DELETE", f"/api/juegos/{jid}")
comprobar(ana.j("GET", f"/api/proyectos/{p1}")[0] == 200 and ana.j("GET", f"/api/proyectos/{p1}")[1]["juego"] is None, "borrar un juego no borra sus mapas")

print("\nfallos:", cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
