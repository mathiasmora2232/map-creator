"""Medidas y revisor del mapa, sin servidor ni base: python api/pruebas/prueba_espacio.py
Casos con errores a propósito (tiene que verlos y arreglar lo seguro) y casos buenos (no tiene que decir nada)."""
import base64
import struct
import sys
import types
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "api"))
try:
    import asyncpg, fastapi   # noqa: F401, E401
except ImportError:           # sin las dependencias instaladas: lo justo para importar (aquí no se usa la base ni HTTP)
    for n in ("asyncpg", "fastapi", "app.db"):
        sys.modules.setdefault(n, types.ModuleType(n))

    class HTTPException(Exception):
        def __init__(self, status_code=0, detail=None):
            self.detail = detail
    sys.modules["fastapi"].HTTPException = HTTPException
    sys.modules["app.db"].pool = None
from app import espacio as E, modelos as M, plataforma as P   # noqa: E402

fallos = 0


def ok(c, t, extra=""):
    global fallos
    if not c:
        fallos += 1
    print(("✓ " if c else "✗ ") + t + ("" if c else "  → %s" % (extra,)))


def mapa(objs, terreno=None, blanco=True):
    """objs = {id: (tipo del catálogo o tipo suelto, {datos}, {props})}"""
    cambios = {}
    for i, (tipo, d, *props) in objs.items():
        it = P.item_catalogo(tipo)
        datos = dict(it["datos"]) if it else {}
        datos.update({"y": 0, "giroY": 0, "origen": "base"}, **d)
        cambios[i] = {"mapa": "m", "accion": "agregar", "id_objeto": i, "tipo": it["tipo"] if it else tipo, "datos": datos, "props": dict({"ia": True}, **(props[0] if props else {}))}
    return E.Mapa("m", cambios, {"hm-m": terreno} if terreno else {}, {"m": {"ancho": 60, "largo": 40}} if blanco else {})


def terreno(f, lado=100, paso=2):
    n = lado // paso + 1
    a = [round(f(-lado / 2 + i * paso, -lado / 2 + j * paso) * 100) for j in range(n) for i in range(n)]
    return {"x0": -lado / 2, "z0": -lado / 2, "paso": paso, "nx": n, "nz": n, "alturas": base64.b64encode(struct.pack("<%dh" % len(a), *a)).decode(), "agua": -1}


def clases(m, **k):
    r = E.revisar(m, **k)
    return sorted(p["clase"] for p in r["pendiente"]), r


ok(len(P.catalogo()["items"]) > 100, "el catálogo está (npm run build)")
ok(min(min(i["datos"].get(k) or 1 for k in ("sx", "sy", "sz")) for i in P.catalogo()["items"] if i["id"] in ("proc_semaforo", "proc_tanque_ind", "proc_arbol_proc")) > .1, "los paramétricos tienen su tamaño real (no 1 cm)")

# ── medidas ──
m = mapa({"a": ("caja_madera", {"x": 0, "z": 0}), "b": ("caja_madera", {"x": 3, "z": 4}), "g": ("proc_cubo", {"x": 10, "z": 0, "sx": 2, "sz": 1, "giroY": 90}), "c": ("proc_cubo", {"x": -10, "z": 0, "giroY": 45})})
d = E.distancia(m.objetos["a"], m.objetos["b"])
ok(d["centro_a_centro_m"] == 5 and abs(d["borde_a_borde_m"] - ((3 - .8) ** 2 + (4 - .8) ** 2) ** .5) < 1e-3, "distancia de centro a centro y de borde a borde", d)
f = E.medir(m, ["g", "nada"])
ok(f["objetos"][0]["tamano_ocupado_m"] == [1, 1, 2] and f["no_encontrados"] == ["nada"], "girado 90° cambia ancho por fondo", f)
ok(abs(E.medir(m, ["c"])["objetos"][0]["tamano_ocupado_m"][0] - 2 ** .5) < 1e-3, "girado 45° ocupa la diagonal")
m2 = mapa({"a": ("proc_cubo", {"x": 0, "z": 0, "sx": 2, "sy": 4, "incX": 90})})
ok(E.medir(m2, ["a"])["objetos"][0]["tamano_ocupado_m"] == [2, 1, 4], "inclinado 90° se tumba", E.medir(m2, ["a"]))
d = E.distancia(*[mapa({"a": ("proc_cubo", {"x": 0, "z": 0}), "b": ("proc_cubo", {"x": .5, "z": 0})}).objetos[k] for k in "ab"])
ok(d["borde_a_borde_m"] == 0 and d["se_meten_m"] == .5, "dice cuánto se meten", d)
t = terreno(lambda x, z: x * .1)
m = mapa({}, t)
ok(abs(m.altura(41, 3) - 4.1) < 1e-6 and m.altura(-20, 0) == 0 and abs(m.altura(-40, 0) + 4) < 1e-6, "altura del terreno (interpolada; el suelo base nunca baja de 0)")
h = E.alturas(m, [[41, 3], [200, 0], [-40, 0]])["puntos"]
ok(h[0]["pendiente_pct"] == 10 and h[1]["fuera_del_mapa"] and h[2]["bajo_el_agua"], "pendiente, fuera del mapa y agua", h)
m = mapa({"a": ("proc_cubo", {"x": 0, "z": 0, "sx": 6, "sz": 6})})
s = E.espacio_libre(m, 2, 2, 0, 0, 20, .5, cuantos=3)["sitios"]
ok(len(s) == 3 and all(E.penetracion(E._rect(q["x"], q["z"], 3, 3, 0), m.objetos["a"]["huella"]) <= 1e-6 for q in s) and s[0]["a_m"] <= 5, "encuentra sitio libre con margen", s)
ok(not E.espacio_libre(m, 59, 39, 0, 0, 5)["sitios"], "y dice que no cabe cuando no cabe")
m = mapa({k: ("caja_madera", {"x": x, "z": z}) for k, x, z in (("a", 0, 0), ("b", 2.2, 1), ("c", 7, .3))})
c = {q["id"]: q for q in E.alinear(m, list("abc"), "z")["cambios"]}
ok(c["b"]["z"] == 0 and c["c"]["z"] == 0 and "a" not in c, "alinear en z", c)
c = {q["id"]: q for q in E.alinear(m, list("abc"), "x", "repartir")["cambios"]}
ok(c["b"]["x"] == 3.5 and len(c) == 1, "repartir con el mismo hueco", c)
c = {q["id"]: q for q in E.alinear(m, list("abc"), "z", "centro", 1.0)["cambios"]}
ok(abs(c["b"]["x"] - 1.8) < 1e-6 and abs(c["c"]["x"] - 3.6) < 1e-6, "en fila con 1 m de hueco", c)

# ── errores a propósito ──
p, r = clases(mapa({"s": ("silla", {"x": 0, "z": 0, "y": 1.2})}))
ok(p == [] and r["cambios"] == [{"id": "s", "y": 0}] and len(r["corregido"]) == 1, "silla flotando: la apoya", r)
p, r = clases(mapa({"s": ("barril", {"x": 0, "z": 0, "y": -.5})}))
ok(p == [] and r["cambios"] == [{"id": "s", "y": 0}], "barril hundido: lo sube", r)
p, r = clases(mapa({"b": ("barril", {"x": 5, "z": 0, "y": -2})}, terreno(lambda x, z: 3)))
ok(p == [] and r["cambios"] == [{"id": "b", "y": 3}], "hundido en el terreno: a la altura del terreno", r)
p, r = clases(mapa({"m": ("mesa", {"x": 0, "z": 0, "y": .5}), "t": ("taza", {"x": 0, "z": 0, "y": 1.6})}))
y = {c["id"]: c["y"] for c in r["cambios"]}
ok(p == [] and y["m"] == 0 and abs(y["t"] - .75) < 1e-6 and r["rondas"] <= 4, "mesa y taza flotando: primero la mesa, luego la taza encima", r)
p, r = clases(mapa({"a": ("sedan", {"x": 0, "z": 0}), "b": ("sedan", {"x": 1, "z": .5})}))
ok(p == ["se_meten"] and not r["cambios"] and "sitio_libre" in r["pendiente"][0], "dos coches metidos: avisa y propone sitio, no los mueve", r)
p, r = clases(mapa({"a": ("silla", {"x": 100, "z": 0})}))
ok(p == ["fuera_del_mapa"], "fuera del mapa", r)
p, r = clases(mapa({"a": ("sedan", {"x": 0, "z": 0, "sx": 46, "sy": 14, "sz": 18})}))
ok(p == ["tamano"], "coche de 46 m", r)
p, r = clases(mapa({"a": ("modelo:x", {"x": 0, "z": 0, "sx": 4, "sy": 4.5, "sz": 4}, {"nombre": "Silla de madera"})}))
ok(p == ["tamano"], "silla de 4,5 m de alto", r)
p, r = clases(mapa({"s": ("silla", {"x": 0, "z": 0, "y": 1.2}, {"ia": False})}))
ok(p == ["flotando"] and not r["cambios"] and "no lo creó" in r["pendiente"][0]["texto"], "lo del usuario no se toca: solo avisa", r)
p, r = clases(mapa({"s": ("silla", {"x": 0, "z": 0, "y": 3})}, blanco=False))
ok(p == ["flotando"] and not r["cambios"], "en un mapa con piezas que no se ven aquí, avisa pero no mueve", r)
p, r = clases(mapa({"a": ("sedan", {"x": 0, "z": 0}), "m": ("muro", {"x": 0, "z": 0, "sx": 8, "sy": 2.6, "sz": .15})}))
ok(p == ["se_meten"], "coche atravesado por una pared", r)
p, r = clases(mapa({"f": ("farola", {"x": 0, "z": 0, "y": 2})}))
ok(r["cambios"] == [{"id": "f", "y": 0}], "una farola (de pie) sí se baja al suelo", r)
p, r = clases(mapa({"f": ("proc_poste_luz", {"x": 0, "z": 0, "y": 2})}))
ok(r["cambios"] == [{"id": "f", "y": 0}], "y un poste de luz también", r)
p, r = clases(mapa({"c%d" % i: ("caja_madera", {"x": 0, "z": 0, "y": 5 + i}) for i in range(6)}))
ok(r["rondas"] <= E.RONDAS + 1, "no da más vueltas del máximo", r["rondas"])

# ── casos buenos: ni un aviso ──
BUENOS = {
    "pájaro, nube y dron en el aire": {"a": ("modelo:p", {"x": 0, "z": 0, "y": 8, "sx": .5, "sy": .3, "sz": .5}, {"nombre": "Pájaro"}), "b": ("modelo:n", {"x": 5, "z": 0, "y": 20, "sx": 6, "sy": 2, "sz": 4}, {"nombre": "Nube"}),
                                       "c": ("modelo:d", {"x": 9, "z": 0, "y": 6, "sx": .5, "sy": .2, "sz": .5}, {"nombre": "Dron de vigilancia"})},
    "lámpara colgante, techo y puente": {"a": ("modelo:l", {"x": 0, "z": 0, "y": 2.3, "sx": .5, "sy": .4, "sz": .5}, {"nombre": "Lámpara colgante"}), "b": ("techo", {"x": 0, "z": 0, "y": 2.6, "sx": 6, "sy": .2, "sz": 6}),
                                         "c": ("modelo:p", {"x": 15, "z": 0, "y": 3, "sx": 12, "sy": 1, "sz": 3}, {"nombre": "Puente de madera"})},
    "cosa marcada en alto": {"a": ("proc_cubo", {"x": 0, "z": 0, "y": 4}, {"libre": True})},
    "anclado a una pared": {"a": ("proc_cubo", {"x": 0, "z": 0, "y": 1.5, "soporte": {"tipo": "pared", "id": "w"}})},
    "carteles, extintor y aire acondicionado": {"a": ("cartel_salida", {"x": 0, "z": 0, "y": 2.2}), "b": ("extintor", {"x": 3, "z": 0}), "c": ("split", {"x": 6, "z": 0, "y": .2})},
    "mesa con sillas arrimadas y taza encima": {"m": ("mesa", {"x": 0, "z": 0}), "s1": ("silla", {"x": 0, "z": .6}), "s2": ("silla", {"x": 0, "z": -.6, "giroY": 180}), "t": ("taza", {"x": .2, "z": 0, "y": .75})},
    "cajas apiladas": {"a": ("caja_madera", {"x": 0, "z": 0}), "b": ("caja_madera", {"x": 0, "z": 0, "y": .8}), "c": ("caja_madera", {"x": .1, "z": 0, "y": 1.6})},
    "coches en el parqueo": {"p": ("proc_parqueo", {"x": 0, "z": 0}), "a": ("sedan", {"x": -3.75, "z": 0, "giroY": 90}), "b": ("suv", {"x": -1.25, "z": 0, "giroY": 90})},
    "árboles juntos y arbustos": {"a": ("arbol", {"x": 0, "z": 0}), "b": ("arbol", {"x": 2, "z": 0}), "c": ("arbusto", {"x": 1, "z": .5}), "r": ("roca", {"x": 1.2, "z": .8, "y": -.1})},
    "banca bajo un árbol": {"a": ("arbol", {"x": 0, "z": 0}), "b": ("banca", {"x": 1.2, "z": 0})},
    "habitación de paredes": {"a": ("muro", {"x": 0, "z": -2, "sx": 6, "sy": 2.6, "sz": .15}), "b": ("muro", {"x": 3, "z": 0, "sx": 4, "sy": 2.6, "sz": .15, "giroY": 90}), "c": ("escritorio", {"x": 0, "z": -1.5})},
    "coche bajo un toldo": {"t": ("toldo", {"x": 0, "z": 0, "sx": 6, "sz": 4}), "c": ("hatchback", {"x": 0, "z": 0})},
    "cosa sobre una plataforma": {"f": ("fundacion", {"x": 0, "y": 0, "z": 0, "sy": .5, "puntos": [[-3, -3], [3, -3], [3, 3], [-3, 3]]}), "s": ("silla", {"x": 1, "z": 1, "y": .5})},
    "cosas en las baldas": {"r": ("rack", {"x": 0, "z": 0}), "c": ("caja_carton", {"x": 0, "z": 0, "y": 0})},
    "juguete y maqueta": {"a": ("modelo:j", {"x": 0, "z": 0, "sx": .3, "sy": .1, "sz": .12}, {"nombre": "Coche de juguete"})},
    "señal, semáforo y bolardos": {"a": ("senal_pare", {"x": 0, "z": 0}), "b": ("proc_semaforo", {"x": 2, "z": 0}), "c": ("bolardo", {"x": 3, "z": 0})},
    "casa de kit con muebles dentro": {"k": ("kit_casa_pequena", {"x": 0, "z": 0}), "s": ("sofa", {"x": 0, "z": 0, "y": .0})},
}
for nom, objs in BUENOS.items():
    p, r = clases(mapa(objs))
    ok(p == [] and not r["cambios"], "bien: " + nom, r)
cuesta = terreno(lambda x, z: x * .2)
p, r = clases(mapa({"a": ("arbol", {"x": 40, "z": 0, "y": 8}), "b": ("caja_madera", {"x": 42, "z": 5, "y": 8.4}), "c": ("sedan", {"x": 44, "z": -8, "y": 8.8})}, cuesta))
ok(p == [] and not r["cambios"], "bien: en una cuesta, a la altura del terreno", r)
m = mapa({i["id"]: (i["id"], {"x": 0, "z": 0}) for i in P.catalogo()["items"]})
raros = [p["texto"] for p in E.revisar(m)["pendiente"] if p["clase"] == "tamano"]
ok(not raros, "ningún objeto del catálogo, tal cual, tiene «tamaño irreal»", raros)
malos = []
for i in P.catalogo()["items"]:
    r = E.revisar(mapa({"o": (i["id"], {"x": 0, "z": 0})}))
    if r["pendiente"] or r["cambios"]:
        malos.append((i["id"], r["pendiente"], r["corregido"]))
ok(not malos, "cada objeto del catálogo, solo y en el suelo, está bien", malos)

# ── modelos ──
C = lambda c, t, **k: dict({"forma": "caja", "centro": c, "tamano": t, "color": "#887766"}, **k)
r = M.revisar(M.validar([C([0, .5, 0], [1, 1, 1]), C([0, 1.06, 0], [1, .1, 1], nombre="Tapa"), C([0, 3, 0], [.2, .2, .2], nombre="Bola")]), "caja")
ok(len(r["corregido"]) == 0 and len(r["pendiente"]) == 1 and "Bola" in r["pendiente"][0], "pieza suelta lejos: avisa", r)
r = M.revisar(M.validar([C([0, .5, 0], [1, 1, 1]), C([0, 1.09, 0], [1, .1, 1], nombre="Tapa")]), "caja")
ok(len(r["corregido"]) == 1 and not r["pendiente"] and abs(r["piezas"][1]["centro"][1] - 1.05) < .01, "pieza separada 4 cm: la une", r)
r = M.revisar(M.validar([C([0, .5, 0], [1, 1, 1]), C([4, .25, 0], [.5, .5, .5])]), "puesto")
ok(not r["corregido"] and not r["pendiente"], "bien: dos partes apoyadas en el suelo", r)
ok("largo" in " ".join(M.revisar(M.validar([C([0, 5, 0], [18, 10, 40])]), "Mustang 1969")["pendiente"]), "un Mustang de 40 m: avisa")
# interiores (revisión con las mallas): cabina con bastidor, piso, paredes y techo; cada regla con un caso malo y uno bueno
CAB = [C([0, .15, 0], [1.6, .3, 2], nombre="Bastidor"), C([0, .35, 0], [1.6, .1, 2], nombre="Piso"),
       C([-.8, .9, 0], [.05, 1, 2], nombre="Pared izquierda"), C([.8, .9, 0], [.05, 1, 2], nombre="Pared derecha"), C([0, 1.425, 0], [1.65, .05, 2], nombre="Techo")]
asiento = lambda y: C([.35, y, -.3], [.5, .5, .5], nombre="Asiento")
pend = lambda ps, arr=False: " | ".join(M.revisar(M.validar(ps), "cabina", arr)["pendiente"])
t = pend(CAB + [asiento(.9)])
ok("Asiento" in t and "flota" in t and "Piso" in t, "interior: asiento en el aire dentro de la cabina → avisa que flota sobre el piso", t)
r = M.revisar(M.validar(CAB + [asiento(.9)]), "cabina", True)
ok(any("Asiento" in x and "se apoyó" in x for x in r["corregido"]) and abs(r["piezas"][-1]["centro"][1] - .65) < .03 and not r["pendiente"],
   "interior: con arreglar, el asiento baja hasta el piso", r["corregido"])
ok(pend(CAB + [asiento(.65)]) == "", "bien: asiento apoyado en el piso de la cabina", pend(CAB + [asiento(.65)]))
t = pend(CAB + [asiento(.45)])
ok("Asiento" in t and "se mete" in t and "Piso" in t, "interior: asiento hundido 20 cm en el piso → avisa", t)
r = M.revisar(M.validar(CAB + [asiento(.45)]), "cabina", True)
ok(any("se subió" in x for x in r["corregido"]) and abs(r["piezas"][-1]["centro"][1] - .65) < .03, "interior: con arreglar, el asiento hundido sube", r["corregido"])
ok(pend(CAB + [asiento(.64)]) == "", "bien: asiento que entra 1 cm en el piso no avisa", pend(CAB + [asiento(.64)]))
vidrio = C([0, 1.05, .9], [1.55, .6, .02], nombre="Parabrisas", opacidad=.3)
volante = lambda z: {"forma": "cilindro", "nombre": "Volante", "centro": [.35, 1.0, z], "tamano": [.38, .04, .38], "giro": [70, 0, 0], "color": "#222222"}
columna = lambda z: C([.35, .7, z], [.05, .6, .05], nombre="Columna")
t = pend(CAB + [vidrio, volante(.9), columna(.9)])
ok("Volante" in t and "atraviesa el vidrio" in t and "Parabrisas" in t, "interior: el volante atraviesa el parabrisas → avisa", t)
t = pend(CAB + [vidrio, volante(.6), columna(.6)])
ok("atraviesa" not in t, "bien: volante detrás del parabrisas", t)
espejo = C([.875, 1.0, .5], [.06, .1, .15], nombre="Espejo")
r = M.revisar(M.validar(CAB + [espejo]), "cabina", True)
ok(any("Espejo" in x and "se unió" in x for x in r["corregido"]) and r["piezas"][-1]["centro"][0] < .86, "suelta al lado: el espejo se arrima a la pared (no baja al suelo)", r["corregido"])

import muestras_modelos as MU   # noqa: E402
for nom, ps in MU.DESPUES.items():
    v = M.validar(M.aplicar_estilo(ps))
    r = M.revisar(v, nom)
    tri = M.aligerar(r["piezas"])[1]
    ok(not r["corregido"] and not r["pendiente"] and tri <= M.TOPE["alto"], "bien: %s (%d piezas, %d triángulos)" % (nom, len(v), tri), r)
v = M.validar(M.aplicar_estilo([C([0, .5, 0], [1, 1, 1], color="#ff0000")]))[0]
ok(v["bisel"] > 0 and min(v["color"]) > 30, "realista: bordes suaves y rojo menos chillón", v)
v = M.validar(M.aplicar_estilo([C([0, .5, 0], [1, 1, 1], color="#ff0000")], "caricatura"))[0]
ok(v["bisel"] == 0 and v["color"] == (255, 0, 0), "caricatura: tal cual")
v = M.validar([C([1, .5, 0], [.2, 1, .2], espejo="xz", repetir={"veces": 3, "paso": [0, 1, 0]})])
ok(len(v) == 12, "repetir y espejo se convierten en piezas", len(v))
ok(len(M.validar([C([1, .5, 0], [.2, 1, .2], material="cromo")])) == 1 and M.a_json(M.validar(M.a_json(v))) == M.a_json(v), "el JSON guardado se vuelve a leer igual")
for malo, que in (({"forma": "extrusion", "perfil": [[0, 0], [1, 1], [1, 0], [0, 1]]}, "perfil cruzado"), ({"forma": "torno", "perfil": [[0, 0], [0, 1]]}, "torno sin volumen"), ({"forma": "loft", "secciones": [[0, 1]]}, "loft mal"),
                  ({"material": "kriptonita"}, "material"), ({"repetir": {"veces": 999}}, "repetir de más"), ({"forma": "tubo"}, "tubo sin camino"), ({"espejo": "x", "forma": "loft", "secciones": "x"}, "secciones texto"),
                  ({"espejo": "x", "forma": "tubo", "camino": [1, 2]}, "camino mal"), ({"espejo": "x", "centro": ["a", 1, 2]}, "centro mal")):
    try:
        x = M.validar([dict({"forma": "caja", "centro": [0, 0, 0], "tamano": [1, 1, 1]}, **malo)])
        ok(que == "repetir de más" and len(x) == 400, "rechaza: " + que)
    except M.ErrorModelo:
        ok(True, "rechaza: " + que)
    except Exception as e:
        ok(False, "rechaza: " + que, repr(e))

# ── recintos: habitaciones con 0 m² y paredes que casi se tocan (casos malos y buenos) ──
def pared(x1, z1, x2, z2, **k):
    return ("muro", dict(P.extremos_y_datos(x1, z1, x2, z2), **k))


cuarto = {"n": pared(0, 0, 4, 0), "e": pared(4, 0, 4, 3), "s": pared(4, 3, 0, 3), "o": pared(0, 3, 0, 0)}
c, _r = clases(mapa(cuarto))
ok("recinto_abierto" not in c, "cuatro paredes cerradas: no avisa", c)
c, _r = clases(mapa(dict(cuarto, s=pared(4, 3, 0.1, 3), o=pared(0, 3.08, 0, 0))))
ok("recinto_abierto" not in c, "huecos de 8–10 cm cuentan como unidos (igual que la detección del editor)", c)
c, r = clases(mapa(dict(cuarto, s=pared(4, 3, 0.4, 3))))
ok(c.count("recinto_abierto") >= 1 and any("40 cm" in p["texto"] for p in r["pendiente"]), "pared que no llega por 40 cm: recinto abierto", r["pendiente"])
c, _r = clases(mapa(dict(cuarto, s=pared(4, 3, 1.5, 3))))
ok("recinto_abierto" not in c, "un paso de 1,5 m entre paredes es a propósito: no avisa", c)
c, _r = clases(mapa(dict(cuarto, t=pared(2, 0, 2, 3))))
ok("recinto_abierto" not in c, "tabique en T que toca las dos paredes: no avisa", c)
c, _r = clases(mapa(dict(cuarto, t=pared(2, 0.35, 2, 3))))
ok("recinto_abierto" in c, "tabique en T que no llega por 35 cm: avisa", c)
hab = lambda pts: ("habitacion", {"x": 0, "z": 0, "puntos": pts, "sy": 0.03, "sx": 4, "sz": 3})
c, _r = clases(mapa({"h": hab([[0, 0], [4, 0], [4, 3], [0, 3]])}))
ok("area_cero" not in c, "habitación de 12 m²: no avisa", c)
c, _r = clases(mapa({"h": hab([[0, 0], [2, 0], [4, 0]])}))
ok("area_cero" in c, "habitación con los puntos en línea (0 m²): avisa", c)
c, _r = clases(mapa({"h": hab([[1, 1], [1, 1], [1, 1], [1, 1]])}))
ok("area_cero" in c, "habitación con los puntos repetidos (0 m²): avisa", c)

# prevenir: las paredes de la IA juntan sus extremos al crearse (gemela de OOUnionParedes.unirExtremos)
u = P.unir_extremos([[0, 0, 4, 0, 0], [4.12, 0.05, 4, 3, 0], [4, 3, 0, 3.2, 0], [0, 3, 0.03, 0.02, 0]], [])
ok(u[1][:2] == [4, 0] and u[3][2:4] == [0, 0], "los extremos a menos de 30 cm se juntan", u)
ok(u[2][2:4] == [0, 3.2] and u[3][:2] == [0, 3.2], "y se encadenan con la pared anterior de la misma llamada", u)
u = P.unir_extremos([[2, 0.2, 2, 3, 0]], [[0, 0, 4, 0, 0]])
ok(u[0][:2] == [2, 0], "unión en T con una pared que ya estaba", u)
u = P.unir_extremos([[0, 0, 4, 0, 0], [0, 1, 4, 1, 3.0]], [])
ok(u[1] == [0, 1, 4, 1, 3.0], "a otra altura (piso de arriba) no se juntan", u)
u = P.unir_extremos([[0, 0, 4, 0, 0], [5, 0, 8, 0, 0]], [])
ok(u[1][:2] == [5, 0], "un paso de 1 m no se cierra", u)
d = P.datos_losa({"puntos": [[0, 0], [4, 0], [4, 3], [0, 3]]}, False)
ok(d["area"] == 12 and d["alto"] == 2.6, "el piso que crea la IA lleva su área (no sale 0 m²)", d)
try:
    P.datos_losa({"puntos": [[0, 0], [2, 0], [4, 0]]}, False)
    ok(False, "un piso con los puntos en línea se rechaza")
except ValueError:
    ok(True, "un piso con los puntos en línea se rechaza")

# ventanas de la IA: solo en muros exteriores y con la cara de fuera (+Z local) hacia fuera (gemela de ladoExterior en asistente.ts)
techo = ("techo", {"x": 0, "y": 2.6, "z": 0, "sx": 10, "sz": 8})
piso = ("habitacion", {"x": 0, "y": 0, "z": 0, "puntos": [[-5, -4], [5, -4], [5, 4], [-5, 4]]})
sur = {"x": 0, "y": 0, "z": -4, "sx": 10, "sy": 2.6, "sz": 0.2, "giroY": 0, "color": "#c8b89a"}   # su +Z local mira hacia dentro
este = {"x": 5, "y": 0, "z": 0, "sx": 8, "sy": 2.6, "sz": 0.2, "giroY": 90}                        # su +Z local mira hacia fuera (+x)
ok(P.lado_exterior(sur, 0, [techo, piso]) == -1 and P.lado_exterior(este, 1, [techo, piso]) == 1, "sabe qué cara de la pared da afuera")
v = P.datos_ventana({"u": 1, "ancho": 1.2, "modelo": "arco"}, sur, "n1", [techo, piso])
ok(v["giroY"] == 180 and abs(v["x"] - 1) < 1e-9 and "colorMuro" not in v and v["color"] == "#4a3220", "la ventana se gira para mirar afuera", v)
v = P.datos_ventana({"ancho": 1}, este, "n2", [techo, piso])
ok(v["giroY"] == 90 and v["modeloVentana"] == "", "si ya mira afuera no se gira; modelo desconocido = el de siempre", v)
medio = {"x": 0, "y": 0, "z": 0, "sx": 8, "sy": 2.6, "sz": 0.12, "giroY": 90}
try:
    P.datos_ventana({}, medio, "n3", [techo, piso])
    ok(False, "una ventana en un muro interior se rechaza")
except P._Interior:
    ok(True, "una ventana en un muro interior se rechaza")
patio = ("habitacion", {"x": 0, "y": 0, "z": 0, "sx": 40, "sz": 30})
muralla = {"x": 0, "y": 0, "z": 15, "sx": 40, "sy": 6, "sz": 1, "giroY": 0}
ok(P.lado_exterior(muralla, 3, [patio]) == 1, "patio sin techo: decide el piso, y la muralla da afuera hacia donde no hay piso")
ok(P.lado_exterior(muralla, 3, []) is None and P.datos_ventana({}, muralla, "n4", [])["giroY"] == 0, "sin pisos ni techos no se sabe y no se gira")
alto = ("techo", {"x": 0, "y": 2.6, "z": 0, "sx": 10, "sz": 8})
sur_arriba = dict(sur, y=2.6)
ok(P.lado_exterior(sur_arriba, 0, [alto]) is None, "el techo de abajo no cuenta para la pared del piso de arriba")

# puntos de suelos y plataformas: son locales (relativos a x, z y al giro), como en el motor y el editor
o = E.objeto("s", {"tipo": "habitacion", "datos": {"x": 10, "z": -5, "y": 0, "giroY": 0, "puntos": [[-2, -1], [2, -1], [2, 1], [-2, 1]]}})
xs = [p[0] for p in o["contorno"]]
ok(abs(min(xs) - 8) < 1e-6 and abs(max(xs) - 12) < 1e-6, "un suelo con puntos locales queda donde está (x 8–12)", o["contorno"])
o = E.objeto("p", {"tipo": "fundacion", "datos": {"x": 0, "z": 0, "giroY": 90, "forma": "poligono", "sx": 8, "sz": 2, "elevacion": 0.5,
                                                  "puntos": [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]}})
xs, zs = [p[0] for p in o["contorno"]], [p[1] for p in o["contorno"]]
ok(abs(max(xs) - min(xs) - 2) < 1e-6 and abs(max(zs) - min(zs) - 8) < 1e-6, "una plataforma polígono escala a su caja y gira 90° (2 × 8 m)", o["contorno"])

# ── mcp-mejoras y auditoría 2 ──
from app import ordenar as ORD   # noqa: E402


def mapa_crudo(docs, assets=None, fichas=None):
    """docs = {id: (tipo, datos, props)} tal cual (sin catálogo)."""
    c = {i: {"mapa": "m", "accion": "agregar", "id_objeto": i, "tipo": t, "datos": dict({"y": 0, "giroY": 0}, **d), "props": dict(pr or {})}
         for i, (t, d, pr) in docs.items()}
    return E.Mapa("m", c, {}, {"m": {"ancho": 200, "largo": 200}}, assets or {}, fichas or {})


# los modelos importados se nombran por su asset, no por su id
m = mapa_crudo({"b": ("modelo:as-52cd63ebd059", {"x": 0, "z": 0, "sx": 0.6, "sy": 1.34, "sz": 0.6}, {})},
               {"as-52cd63ebd059": {"tipo": "modelo", "nombre": "Brasero de hierro"}})
ok(E.nombre(m.objetos["b"]) == "Brasero de hierro" and m.nombre_doc("b") == "Brasero de hierro", "un modelo sale con el nombre de su asset", E.nombre(m.objetos["b"]))
ok(not [p for p in E.revisar(m)["pendiente"] if p["clase"] == "tamano"], "un brasero de 1,34 m no es irreal")
ok(M.medida_rara("Brasero sobre poste", [0.5, 1.34, 0.5]) is None, "manda la primera palabra: un brasero sobre poste no se mide como poste")
ok(M.medida_rara("Silla", [0.5, 3.2, 0.5]) is not None and M.medida_rara("Silla", [0.5, 1.9, 0.5]) is None, "los rangos aguantan un margen, pero no lo absurdo")

# muros que entran en torres o en otros muros: uniones, no choques; y cada par sale una vez
torre = ("proc:cilindro", {"x": 0, "z": 0, "sx": 4, "sy": 10, "sz": 4}, {"nombre": "Torre norte"})
docs = {"t": torre, "m1": ("muro", {"x": 4, "z": 0, "sx": 6, "sy": 6, "sz": 1}, {}), "m2": ("muro", {"x": 0, "z": 4, "sx": 6, "sy": 6, "sz": 1, "giroY": 90}, {}),
        "c1": ("objeto:caja", {"x": 20, "z": 0, "sx": 2, "sy": 1, "sz": 2}, {"nombre": "Caja"}), "c2": ("objeto:caja", {"x": 20.5, "z": 0, "sx": 2, "sy": 1, "sz": 2}, {"nombre": "Caja"})}
r = E.revisar(mapa_crudo(docs))
meten = [p for p in r["pendiente"] if p["clase"] == "se_meten"]
ok(not [p for p in meten if "t" in (p["id"], p.get("con"))], "un muro que entra en una torre no es un choque", meten)
ok(len(meten) == 1 and {meten[0]["id"], meten[0]["con"]} == {"c1", "c2"}, "dos cajas metidas sí, y una sola vez (no A-B y B-A)", meten)

# marcar como intencional: se calla, se guarda en el objeto y se puede desmarcar
mm = mapa_crudo(docs)
marcas = E.marcas_nuevas(mm, [{"clase": "se_meten", "id": "c2", "con": "c1"}])
ok(marcas == {"c2": ["se_meten:c1"]}, "marcar guarda la marca en props.revision_ok", marcas)
docs2 = dict(docs, c2=(docs["c2"][0], docs["c2"][1], {"nombre": "Caja", "revision_ok": marcas["c2"]}))
r2 = E.revisar(mapa_crudo(docs2))
ok(not [p for p in r2["pendiente"] if p["clase"] == "se_meten"] and r2["intencionales"] == 1, "lo marcado ya no sale (y se cuenta)", r2["pendiente"])
ok(E.marcas_nuevas(mapa_crudo(docs2), [{"clase": "se_meten", "id": "c1", "con": "c2"}], desmarcar=True) == {"c1": [], "c2": []},
   "desmarcar lo quita, se haya marcado desde el lado que sea")

# analizar cuenta TODO (los mismos objetos que ver_mapa) y por tipo, no por palabras del nombre
docs3 = {"m1": ("muro", {"x": 0, "z": 0, "sx": 6, "sy": 3, "sz": 0.2}, {}),
         **{"v%d" % k: ("ventana", {"x": k, "z": 0, "sx": 1, "sy": 1, "sz": 0.2, "muro": "m1"}, {}) for k in range(3)},
         "p1": ("puerta", {"x": -2, "z": 0, "sx": 0.9, "sy": 2.1, "sz": 0.2, "muro": "m1"}, {}),
         "veg": ("vegetacion", {"x": 10, "z": 10, "plantas": [[1, 1], [2, 2]]}, {}),
         "falsa": ("modelo:as-1", {"x": 5, "z": 5, "sx": 0.5, "sy": 1.3, "sz": 0.5}, {"nombre": "Brasero puerta test"}),
         "baculo": ("modelo:as-2", {"x": 6, "z": 6, "sx": 0.2, "sy": 1.8, "sz": 0.2}, {"nombre": "Ventana baculo"}),
         "lampara": ("modelo:as-3", {"x": 7, "z": 7, "sx": 0.3, "sy": 0.5, "sz": 0.3}, {})}
m3 = mapa_crudo(docs3, {"as-1": {"nombre": "Brasero"}, "as-2": {"nombre": "Báculo"}, "as-3": {"nombre": "Lámpara"}},
                {"as-1": {"uso": "decoracion", "categoria": "general"}, "as-2": {"uso": "", "categoria": "general"}, "as-3": {"uso": "iluminacion"}})
a = E.analizar(m3)
ok(a["objetos"] == len(docs3) == a["medidos"]["con_volumen"] + a["medidos"]["sin_volumen"], "el total de analizar cuadra con todos los objetos (ver_mapa)", a["objetos"])
c = a["construccion"]
ok(c["ventanas"] == 3 and c["puertas"] == 1, "puertas y ventanas por su tipo: «Brasero puerta test» y «Ventana baculo» no cuentan", c)
ok(a["vegetacion"] == 1 and a["plantas_pintadas"] == 2 and a["luces"]["cantidad"] == 1, "la vegetación pintada y una lámpara (por el uso de su ficha) cuentan",
   (a["vegetacion"], a["luces"]))
ok(not [p for p in E.revisar(m3)["pendiente"] if p["clase"] == "tamano" and p["id"] == "falsa"],
   "el tamaño se mide por lo que es (un brasero), no por la etiqueta «puerta»")

# deformar caja: la caja del objeto (choques, apoyos, medidas) cuenta las esquinas movidas, también en altura
d = {"x": 0, "y": 0, "z": 0, "sx": 6, "sy": 3, "sz": 0.2, "giroY": 0, "deformar": [[0, 0, 0]] * 7 + [[0.5, 1, 0]]}
o = E.objeto("m", {"tipo": "muro", "datos": d})
ok(abs(o["y1"] - 4) < 1e-9 and o.get("deformado") and abs(max(p[0] for p in o["huella"]) - 3.5) < 1e-9, "un muro deformado mide hasta donde llega su esquina", (o["y1"], o["huella"]))
esq = E.esquinas("muro", d)
ok([round(c, 3) for c in esq[7]] == [3.5, 4, 0.1] and [round(c, 3) for c in esq[0]] == [-3, 0, -0.1], "esquinas en el mismo orden que el motor (x + 2·y + 4·z)", esq)
ok(E.deformacion({"deformar": [[0, 0, 0]] * 8}) is None, "sin desplazamientos no hay deformación")

# ordenar: capas por tipo y una torre agrupada con lo que tiene encima y dentro
docs4 = {"t": ("proc:cilindro", {"x": 0, "z": 0, "sx": 6, "sy": 10, "sz": 6}, {"nombre": "Torre norte"}),
         "tt": ("techo", {"x": 0, "y": 10, "z": 0, "sx": 6, "sz": 6}, {}),
         "mesa": ("objeto:mesa", {"x": 1, "z": 1, "sx": 1, "sy": 0.8, "sz": 1}, {}),
         "m1": ("muro", {"x": 10, "z": 0, "sx": 8, "sy": 5, "sz": 1}, {}), "m2": ("muro", {"x": 18, "z": 0, "sx": 8, "sy": 5, "sz": 1}, {}),
         "pm": ("puerta", {"x": 18, "z": 0, "sx": 1, "sy": 2, "sz": 1, "muro": "m2"}, {}),
         "luz": ("luz", {"x": 30, "z": 30}, {}), "arbol": ("vegetacion", {"x": 40, "z": 40, "plantas": [[0, 0]]}, {}),
         "barril": ("objeto:barril", {"x": 30, "z": -30, "sx": 0.6, "sy": 0.9, "sz": 0.6}, {})}
m4 = mapa_crudo(docs4)
pl = ORD.plan(m4)
cap = pl["capas"]
ok(cap.get("m1") == "Murallas" and cap.get("pm") == "Murallas" and cap.get("luz") == "Luces" and cap.get("arbol") == "Terreno", "capas por tipo", cap)
ok(cap.get("mesa") == "Interiores" and cap.get("barril") == "Decoración", "lo que está dentro de la torre es interior; lo de fuera, decoración", cap)
gs = {g["nombre"]: set(g["ids"]) for g in pl["grupos"]}
ok(gs.get("Torre norte") == {"t", "tt", "mesa"} and gs.get("Muralla") == {"m1", "m2", "pm"}, "la torre se agrupa con su techo y lo de dentro; la muralla con su puerta", gs)
ops = ORD.operaciones_de(pl, {})
ok(ops[0]["op"] == "crear_capa" and any(o["op"] == "agrupar" for o in ops), "el plan se escribe como operaciones del motor", ops[:2])
ok(ORD.plan(m4, agrupados={"t", "tt", "mesa", "m1", "m2", "pm"})["grupos"] == [], "no toca lo que ya está en un grupo")
docs5 = {k: (t, d, dict(pr, **{})) for k, (t, d, pr) in docs4.items()}
c5 = {i: {"mapa": "m", "accion": "agregar", "id_objeto": i, "tipo": t, "capa": "Mía", "datos": dict({"y": 0, "giroY": 0}, **d), "props": pr}
      for i, (t, d, pr) in docs5.items()}
ok(ORD.plan(E.Mapa("m", c5, {}, {}))["capas"] == {}, "sin forzar no cambia de capa lo que alguien ya ordenó")
pc = ORD.plan_creacion(m4, ["m1", "m2", "pm"], {})
ok([g["nombre"] for g in pc["grupos"]] == ["Muralla"] and set(pc["grupos"][0]["ids"]) == {"m1", "m2", "pm"}, "al construir, lo construido va en un grupo", pc["grupos"])
pc2 = ORD.plan_creacion(m4, ["pm"], {"g1": {"nombre": "Muralla", "miembros": ["nm1", "nm2"]}})
ok(pc2["grupos"] == [{"nombre": "Muralla", "ids": ["m1", "m2", "pm"]}], "una puerta nueva entra en el grupo de su pared", pc2["grupos"])

# auditoría 2, alto 5: límites por los bordes, no por los centros (plataforma de x = −25 a 5)
m5 = mapa_crudo({"p": ("fundacion", {"x": -10, "z": 0, "sx": 30, "sy": 0.5, "sz": 4}, {})})
ok(E.limites(m5)["x"] == [-25, 5], "límites de lo construido por sus bordes (−25 a 5)", E.limites(m5))
# alto 6: la zona analizada abarca lo construido aunque se salga del suelo base
c6 = {"a": {"mapa": "m", "accion": "agregar", "id_objeto": "a", "tipo": "objeto:caja", "datos": {"x": 50, "y": 0, "z": 60, "sx": 2, "sy": 1, "sz": 2}, "props": {}}}
a6 = E.analizar(E.Mapa("m", c6, {}, {"m": {"ancho": 35, "largo": 49}}))
ok(a6["zona_analizada"]["x"][1] >= 51 and a6["zona_analizada"]["z"][1] >= 61 and a6["area_m2"] > 35 * 49,
   "analizar mira lo construido, no solo el suelo base", a6["zona_analizada"])
ok("modelos_unicos" in a6["rendimiento"] and "copias_de_modelos" in a6["rendimiento"], "alto 7: modelos_unicos y copias_de_modelos")
# alto 9: una estrella no choca con lo que solo toca su envolvente; torreta sobre campanario es una unión
estrella = [[0, -3], [0.7, -1], [2.9, -0.9], [1.1, 0.4], [1.8, 2.4], [0, 1.2], [-1.8, 2.4], [-1.1, 0.4], [-2.9, -0.9], [-0.7, -1]]
d9 = {"s": ("fundacion", {"x": 0, "z": 0, "forma": "poligono", "sx": 5.8, "sz": 5.4, "elevacion": 1, "puntos": estrella}, {}),
      "c": ("objeto:caja", {"x": 1.6, "z": -2.2, "sx": 0.8, "sy": 1, "sz": 0.8}, {"nombre": "Caja"})}
r9 = E.revisar(mapa_crudo(d9))
ok(not [p for p in r9["pendiente"] if p["clase"] == "se_meten"], "una caja en el hueco entre dos puntas de una estrella no choca", r9["pendiente"])
P9 = mapa_crudo(d9).objetos["s"]["contorno"]
caja = lambda x, z: [(x - .4, z - .4), (x + .4, z - .4), (x + .4, z + .4), (x - .4, z + .4)]  # noqa: E731
ok(not E._tocan(caja(1.6, -2.2), P9) and E._tocan(caja(0, 0), P9), "solape con la forma real: fuera entre las puntas no, en el centro sí")
ok(len(P9) == 10, "la huella real de la estrella tiene sus 10 puntos (no el pentágono de la envolvente)")
d9c = {"cp": ("proc:cilindro", {"x": 0, "z": 0, "sx": 4, "sy": 12, "sz": 4}, {"nombre": "Campanario"}),
       "tt": ("proc:cilindro", {"x": 0, "y": 10, "z": 0, "sx": 3, "sy": 4, "sz": 3}, {"nombre": "Torreta"})}
ok(not [p for p in E.revisar(mapa_crudo(d9c))["pendiente"] if p["clase"] == "se_meten"], "una torreta sobre un campanario no es un choque")

# ── objetos de juego en laderas (informe de Unity, punto 8): aviso «ladera» y punto caminable ──
ladera = terreno(lambda x, z: 0 if x < 10 else min(10, x - 10) * 1.732)    # llano, cuesta de 60° entre x=10 y x=20, meseta
hl = lambda x: 0 if x < 10 else min(10, x - 10) * 1.732  # noqa: E731
m10 = mapa({"llave": ("caja_madera", {"x": 15, "z": 0, "y": hl(15)}, {"nombre": "LLAVE 3"}),
            "zombi": ("caja_madera", {"x": 16.5, "z": 4, "y": hl(16.5)}, {"nombre": "R5 Prisionero zombi – vida 120"}),
            "cofre": ("caja_madera", {"x": 0, "z": 0}, {"nombre": "Cofre del patio"}),
            "caja": ("caja_madera", {"x": 14, "z": -6, "y": hl(14)}, {"nombre": "Caja de madera"}),
            "alta": ("caja_madera", {"x": 15, "z": 8, "y": hl(15) + 3}, {"nombre": "LLAVE 9", "libre": True})}, ladera, blanco=False)
ok(55 < E.pendiente(m10, 15, 0) < 65 and E.pendiente(m10, 0, 0) < 1, "pendiente del terreno en grados", E.pendiente(m10, 15, 0))
c10, r10 = clases(m10)
lad = {p["id"]: p for p in r10["pendiente"] if p["clase"] == "ladera"}
ok(set(lad) == {"llave", "zombi"}, "avisa la llave y el enemigo en la cuesta de 60°; no el cofre en llano, ni una caja cualquiera, ni lo puesto en alto", sorted(lad))
ok("60°" in lad.get("llave", {}).get("texto", "") and "bajar_a_caminable" in lad.get("llave", {}).get("texto", ""), "el aviso dice la pendiente y cómo arreglarlo",
   lad.get("llave"))
s10 = lad.get("llave", {}).get("sitio_libre") or {}
ok(s10 and E.pendiente(m10, s10["x"], s10["z"]) <= E.CAMINABLE and abs(s10["x"] - 15) <= 8 and abs(s10["y"] - hl(s10["x"])) < 0.05,
   "sitio_libre: el punto caminable más cercano, apoyado en el terreno", s10)
pc = E.punto_caminable(m10, 15, 0, ("llave",))
ok(pc and (pc["x"] <= 9 or pc["x"] >= 21) and pc["distancia"] <= 7, "el punto caminable queda fuera de la cuesta (con 1 m de margen)", pc)
ok(E.rol_juego(m10.objetos["llave"]) == "llave" and E.rol_juego(m10.objetos["zombi"]) == "enemigo" and E.rol_juego(m10.objetos["caja"]) is None,
   "rol de juego por el nombre, palabra a palabra")
# el punto no cae dentro de otro objeto
m11 = mapa({"llave": ("caja_madera", {"x": 15, "z": 0, "y": hl(15)}, {"nombre": "LLAVE 3"}),
            "muro": ("proc_cubo", {"x": 7, "z": 0, "sx": 4, "sy": 3, "sz": 30}, {"nombre": "Muro"})}, ladera, blanco=False)
pc11 = E.punto_caminable(m11, 15, 0, ("llave",))
ok(pc11 and not (5 <= pc11["x"] <= 9 and abs(pc11["z"]) <= 15), "el punto caminable no cae dentro de un muro", pc11)
ok(not [p for p in E.revisar(mapa({"llave": ("caja_madera", {"x": 3, "z": 0}, {"nombre": "LLAVE 1"})}, ladera, blanco=False))["pendiente"] if p["clase"] == "ladera"],
   "una llave en llano no avisa")

# ── escalera que no llega a la galería (informe de Unity, punto 9: hueco de 13 cm en la Capilla) ──
from app import escalera_plan as EP   # noqa: E402
esc = EP.colocar({"v": 2, "preset": "castillo", "forma": "recta", "y": 0, "alto": 2.8, "ancho": 1.2}, [5, 0], [1, 0])
gal = [[5.13, -3], [9, -3], [9, 3], [5.13, 3]]
def capilla(ia, galeria=gal, alto_gal=2.8):  # noqa: E302
    return mapa_crudo({"esc": ("escalera", dict(esc), {"nombre": "Escalera de la Capilla", "ia": ia}),
                       "gal": ("habitacion", {"x": 0, "z": 0, "y": alto_gal - 0.042, "puntos": galeria}, {"nombre": "Galería alta", "ia": ia})})
r12 = E.revisar(capilla(False))
ll = [p for p in r12["pendiente"] if p["clase"] == "llegada"]
ok(len(ll) == 1 and "13 cm" in ll[0]["texto"] and "Galería alta" in ll[0]["texto"], "el revisor marca el hueco de 13 cm entre la escalera y la galería", r12["pendiente"])
r12b = E.revisar(capilla(True))
ok(not [p for p in r12b["pendiente"] if p["clase"] == "llegada"] and any("recolocada" in c for c in r12b["corregido"]) and r12b["cambios_datos"],
   "con una escalera de la IA, el solucionador la recoloca hasta el borde", r12b["corregido"])
nd = r12b["cambios_datos"][0]["datos"] if r12b["cambios_datos"] else {}
ok(nd and EP.llegada(nd, [{"id": "gal", "pts": gal, "y": 2.8}]) is None, "recolocada, ya llega")
ok(not [p for p in E.revisar(capilla(False, [[5, -3], [9, -3], [9, 3], [5, 3]]))["pendiente"] if p["clase"] == "llegada"], "una escalera que llega al borde no avisa")
r12c = E.revisar(capilla(False, [[5, -3], [9, -3], [9, 3], [5, 3]], 2.93))
ok([p for p in r12c["pendiente"] if p["clase"] == "llegada" and "por debajo" in p["texto"]], "el último peldaño 13 cm por debajo de la galería también se marca", r12c["pendiente"])

# ── paso estrecho delante de una puerta (informe de Unity: candelabro delante de la Puerta 7, paso de 45 cm) ──
def puerta7(candelabro_x=0.25, con_altar=True):  # noqa: E302
    d = {"m1": ("muro", {"x": 0, "z": 0, "sx": 10, "sy": 3, "sz": 0.2}, {"nombre": "Muro de la capilla"}),
         "p7": ("puerta", {"x": 0, "z": 0, "sx": 0.9, "sy": 2.1, "sz": 0.2, "muro": "m1"}, {"nombre": "Puerta 7"}),
         "m2": ("muro", {"x": 0.8, "z": 1.1, "sx": 2, "sy": 3, "sz": 0.2, "giroY": 90}, {"nombre": "Pared lateral"}),
         "can": ("objeto:caja", {"x": candelabro_x, "z": 0.65, "sx": 0.5, "sy": 1.6, "sz": 0.5}, {"nombre": "Capilla – candelabro del altar"})}
    if con_altar:
        d["alt"] = ("objeto:caja", {"x": -1.1, "z": 0.8, "sx": 0.9, "sy": 1, "sz": 1}, {"nombre": "Altar"})
    return mapa_crudo(d)
pe = E.pasos_estrechos(puerta7())  # noqa: E305
ok(len(pe) == 1 and pe[0]["con"] == "p7" and 0.4 <= pe[0]["ancho"] <= 0.5 and "Puerta 7" in pe[0]["texto"] and "candelabro" in pe[0]["texto"],
   "el candelabro delante de la Puerta 7 deja un paso de unos 45 cm: se avisa con su nombre", pe)
ok(any(p["clase"] == "paso_estrecho" for p in E.revisar(puerta7())["pendiente"]), "revisar_mapa lo da como «paso_estrecho»")
ok(not E.pasos_estrechos(puerta7(candelabro_x=-1.5, con_altar=False)), "con el candelabro a un lado, el paso queda libre y no avisa")
ok(not E.pasos_estrechos(mapa_crudo({k: v for k, v in [("m1", ("muro", {"x": 0, "z": 0, "sx": 10, "sy": 3, "sz": 0.2}, {})),
                                                         ("p7", ("puerta", {"x": 0, "z": 0, "sx": 0.9, "sy": 2.1, "sz": 0.2, "muro": "m1"}, {})),
                                                         ("m2", ("muro", {"x": 0.6, "z": 1.1, "sx": 2, "sy": 3, "sz": 0.2, "giroY": 90}, {}))]})),
   "una puerta junto a una pared (sin objetos) no es un paso estrecho: eso es la arquitectura")

print("\nFallos:", fallos)
sys.exit(1 if fallos else 0)
