"""Modelos 3D hechos con piezas: de una lista de piezas a un .glb y su miniatura.

Lo usan las herramientas `crear_asset`/`editar_asset` (MCP y panel) y `crear_modelo` (chat del editor), el creador de assets y `POST /api/biblioteca/modelos`. Sin dependencias: mallas
(mallas.py), glTF binario y miniatura PNG se calculan aquí en Python.

Pieza: {"forma": …, "centro": [x, y, z], "tamano": [ancho X, alto Y, fondo Z], "giro": [rx, ry, rz] (grados, orden XYZ), "color": "#rrggbb",
        "rugosidad", "metal", "opacidad": 0–1, "brillo": true (emite luz), "detalle": "basico" | "medio" | "alto"}
Además, según la forma (ver INSTRUCCIONES_MODELO en mcp_servidor.py): arriba, bisel, perfil, camino, radio, secciones, recto, irregular,
semilla. Y solo al pedirlo (se convierten en piezas normales al validar): material, repetir, espejo.
Texturas (texturas.py): "textura": {"id", "escala", "giro", "mover", "tinte", "brillo"} y, en una caja, "caras": {"arriba": {...}, ...}.
En metros. El modelo se recoloca con la base en y = 0 y centrado en X y Z, que es como lo coloca el editor.
"""
import base64
import colorsys
import json
import math
import re
import struct
import unicodedata
import zlib

from . import mallas, texturas
from .mallas import DETALLES, FORMAS

MAX_PIEZAS = 400
MAX_MINI = 190_000
TOPE = {"basico": 6_000, "medio": 25_000, "alto": 70_000}     # triángulos por modelo según el detalle más alto que usa

# Acabados con nombre: (color por defecto, rugosidad, metal, opacidad)
MATERIALES = {
    "madera": ("#8f6b47", .72, 0, 1), "madera_oscura": ("#5a4130", .65, 0, 1), "madera_clara": ("#b89a74", .7, 0, 1), "corteza": ("#5d4a39", .95, 0, 1),
    "acero": ("#8d9296", .38, 1, 1), "acero_pulido": ("#b9bdc0", .16, 1, 1), "cromo": ("#d2d5d8", .06, 1, 1), "hierro_forjado": ("#2d2f31", .55, .85, 1),
    "aluminio": ("#b4b7ba", .4, 1, 1), "laton": ("#a8894f", .3, 1, 1), "cobre": ("#9c6246", .35, 1, 1), "oxido": ("#6f4a35", .92, .3, 1),
    "pintura_coche": ("#7d1f22", .22, .35, 1), "pintura_mate": ("#a9a69e", .8, 0, 1), "goma": ("#1d1d1e", .92, 0, 1), "plastico": ("#3c4044", .5, 0, 1),
    "vidrio": ("#a9bcc4", .05, 0, .32), "vidrio_tintado": ("#1b2226", .06, .1, .82), "agua": ("#4d7482", .06, 0, .6), "piedra": ("#8b867c", .92, 0, 1),
    "hormigon": ("#9a9790", .9, 0, 1), "ladrillo": ("#8a5443", .9, 0, 1), "marmol": ("#d8d4cc", .25, 0, 1), "ceramica": ("#dcd9d2", .22, 0, 1), "teja": ("#92503c", .85, 0, 1),
    "yeso": ("#d9d4c8", .95, 0, 1), "tela": ("#78808a", .97, 0, 1), "cuero": ("#59402f", .55, 0, 1), "follaje": ("#4d6138", .95, 0, 1), "tierra": ("#665240", 1, 0, 1), "luz": ("#f3e3bd", .5, 0, 1),
}


class ErrorModelo(ValueError):
    pass


# ───────────── validación ─────────────

def _num(v, defecto, lo, hi, campo):
    if v is None:
        return defecto
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ErrorModelo("%s tiene que ser un número." % campo)
    return min(hi, max(lo, float(v)))


def _vec(v, defecto, lo, hi, campo):
    if v is None:
        return defecto
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        v = [v, v, v]
    if not isinstance(v, (list, tuple)) or len(v) != 3:
        raise ErrorModelo("%s tiene que ser [x, y, z]." % campo)
    return tuple(_num(x, d, lo, hi, campo) for x, d in zip(v, defecto))


def _color(c) -> tuple:
    c = str(c or "#9a9a9a").strip()
    if not re.fullmatch(r"#?[0-9a-fA-F]{6}", c):
        raise ErrorModelo("color «%s» no es #rrggbb." % c[:20])
    c = c.lstrip("#")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def _lista(v, n, minimo, maximo, campo, lo=0.0, hi=1.0):
    if not isinstance(v, (list, tuple)) or not minimo <= len(v) <= maximo:
        raise ErrorModelo("%s necesita entre %d y %d puntos." % (campo, minimo, maximo))
    out = []
    for q in v:
        if not isinstance(q, (list, tuple)) or len(q) != n:
            raise ErrorModelo("cada punto de %s tiene que ser una lista de %d números." % (campo, n))
        # fuera de rango no se recorta en silencio: deformaría la pieza
        if any(isinstance(x, (int, float)) and not lo - 0.02 <= x <= hi + 0.02 for x in q):
            raise ErrorModelo("los números de %s van de %g a %g (son proporciones del tamano, no metros)." % (campo, lo, hi))
        out.append(tuple(round(_num(x, 0, lo, hi, campo), 5) for x in q))
    return out


def _sin_repetidos(P):
    out = [P[0]]
    for q in P[1:]:
        if max(abs(a - b) for a, b in zip(q, out[-1])) > 1e-6:
            out.append(q)
    return out


def _cruzado(P) -> bool:
    def lado(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    n = len(P)
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            a, b, c, d = P[i], P[(i + 1) % n], P[j], P[(j + 1) % n]
            if lado(a, b, c) * lado(a, b, d) < -1e-14 and lado(c, d, a) * lado(c, d, b) < -1e-14:
                return True
    return False


def _geometria(p: dict, forma: str) -> dict:
    """Los campos propios de cada forma, ya limpios."""
    g = {"perfil": None, "camino": None, "secciones": None, "radio": 0.0, "recto": False, "irregular": 0.0, "semilla": 0, "bisel": 0.0, "arriba": 1.0,
         "vertices": None, "poligonos": None, "simetria": ""}
    if forma in ("caja", "cilindro", "cono", "extrusion"):
        g["bisel"] = _num(p.get("bisel"), 0, 0, 5, "bisel")
    if forma == "cilindro":
        g["arriba"] = _num(p.get("arriba"), 1, 0, 4, "arriba")
    if forma in ("esfera", "cupula", "torno"):
        g["irregular"] = _num(p.get("irregular"), 0, 0, 0.5, "irregular")
        g["semilla"] = int(_num(p.get("semilla"), 0, 0, 9999, "semilla"))
    if forma == "torno":
        g["perfil"] = _sin_repetidos(_lista(p.get("perfil"), 2, 2, 40, "perfil"))
        if len(g["perfil"]) < 2 or max(q[0] for q in g["perfil"]) <= 1e-4:
            raise ErrorModelo("perfil no tiene volumen.")
    elif forma == "extrusion":
        P = _sin_repetidos(_lista(p.get("perfil"), 2, 3, 60, "perfil"))
        if len(P) > 1 and max(abs(a - b) for a, b in zip(P[0], P[-1])) < 1e-6:
            P.pop()
        if len(P) < 3 or abs(mallas.area2(P)) < 1e-6:
            raise ErrorModelo("perfil no encierra ningún área.")
        if _cruzado(P):
            raise ErrorModelo("perfil se cruza consigo mismo: da los puntos del contorno en orden.")
        g["perfil"] = P
    elif forma == "tubo":
        g["camino"] = _sin_repetidos(_lista(p.get("camino"), 3, 2, 60, "camino"))
        if len(g["camino"]) < 2:
            raise ErrorModelo("camino necesita al menos 2 puntos distintos.")
        g["radio"] = _num(p.get("radio"), 0.02, 0.001, 50, "radio")
        g["recto"] = bool(p.get("recto"))
    elif forma == "loft":
        if not isinstance(p.get("secciones"), (list, tuple)):
            raise ErrorModelo("secciones necesita entre 2 y 40 secciones.")
        S = [list(q) + [1, 0.5][len(q) - 4:] if isinstance(q, (list, tuple)) and len(q) in (4, 5) else q for q in p["secciones"]]
        S = _lista(S, 6, 2, 40, "secciones", 0, 1.6)
        S = sorted((min(1.0, a[0]), max(0.002, a[1]), min(a[2], a[3]), max(a[2], a[3], min(a[2], a[3]) + 0.002), a[4], min(1.0, a[5])) for a in S)
        if any(b[0] - a[0] < 1e-4 for a, b in zip(S, S[1:])):
            raise ErrorModelo("dos secciones tienen la misma z.")
        g["secciones"] = S
        g["recto"] = bool(p.get("recto"))
    elif forma == "malla":
        g.update(_malla(p))
    return g


MAX_VERTICES = 6000


def _malla(p: dict) -> dict:
    """Malla editable (modelado del creador): vertices [[x, y, z]] en el cubo unidad (−0,5…0,5), poligonos [[i, j, k, …]] y simetria."""
    V, F = p.get("vertices"), p.get("poligonos")
    if not isinstance(V, list) or not 3 <= len(V) <= MAX_VERTICES:
        raise ErrorModelo("vertices necesita entre 3 y %d puntos [x, y, z] (de −0.5 a 0.5)." % MAX_VERTICES)
    if not isinstance(F, list) or not 1 <= len(F) <= MAX_VERTICES:
        raise ErrorModelo("poligonos necesita entre 1 y %d listas de índices." % MAX_VERTICES)
    vs = []
    for q in V:
        if not (isinstance(q, (list, tuple)) and len(q) == 3 and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in q)):
            raise ErrorModelo("cada vértice es [x, y, z] con números.")
        if any(abs(x) > 0.52 for x in q):
            raise ErrorModelo("los vértices van de −0.5 a 0.5 (son proporciones del tamano, no metros).")
        vs.append(tuple(round(max(-0.5, min(0.5, float(x))), 5) for x in q))
    fs = []
    for f in F:
        if not (isinstance(f, (list, tuple)) and 3 <= len(f) <= 64 and all(isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(vs) for i in f)):
            raise ErrorModelo("cada polígono es una lista de 3 a 64 índices de vertices.")
        if len(set(f)) != len(f):
            raise ErrorModelo("un polígono repite un vértice.")
        fs.append([int(i) for i in f])
    sim = "".join(e for e in "xyz" if e in str(p.get("simetria") or "").lower())
    return {"vertices": vs, "poligonos": fs, "simetria": sim}


def _ruido(*xs) -> float:
    """Azar repetible en [-1, 1]."""
    h = zlib.crc32(("|".join(str(x) for x in xs)).encode())
    return (h % 20001) / 10000 - 1


def _reflejar(p: dict, eje: str) -> dict:
    q = dict(p)
    c, g = list(_vec(p.get("centro"), (0, 0, 0), -500, 500, "centro")), list(_vec(p.get("giro"), (0, 0, 0), -360, 360, "giro"))
    for k, largo in (("perfil", 2), ("camino", 3), ("secciones", 4)):
        if p.get(k) is not None and not (isinstance(p[k], (list, tuple)) and all(isinstance(a, (list, tuple)) and len(a) >= largo and all(isinstance(x, (int, float)) for x in a) for a in p[k])):
            raise ErrorModelo("%s no es una lista de puntos." % k)
    if eje == "x":
        c[0], g[1], g[2] = -c[0], -g[1], -g[2]
        if p.get("forma") == "extrusion" and p.get("perfil"):
            q["perfil"] = [[1 - a[0], a[1]] for a in reversed(p["perfil"])]
        if p.get("camino"):
            q["camino"] = [[1 - a[0], a[1], a[2]] for a in p["camino"]]
        if p.get("forma") == "malla" and isinstance(p.get("vertices"), list) and isinstance(p.get("poligonos"), list):
            q["vertices"] = [[-a[0], a[1], a[2]] if isinstance(a, (list, tuple)) and len(a) == 3 else a for a in p["vertices"]]
            q["poligonos"] = [list(reversed(f)) if isinstance(f, (list, tuple)) else f for f in p["poligonos"]]
    else:
        c[2], g[0], g[1] = -c[2], -g[0], -g[1]
        if p.get("camino"):
            q["camino"] = [[a[0], a[1], 1 - a[2]] for a in p["camino"]]
        if p.get("secciones"):
            q["secciones"] = [[1 - a[0]] + list(a[1:]) for a in reversed(p["secciones"])]
        if p.get("forma") == "malla" and isinstance(p.get("vertices"), list) and isinstance(p.get("poligonos"), list):
            q["vertices"] = [[a[0], a[1], -a[2]] if isinstance(a, (list, tuple)) and len(a) == 3 else a for a in p["vertices"]]
            q["poligonos"] = [list(reversed(f)) if isinstance(f, (list, tuple)) else f for f in p["poligonos"]]
    q["centro"], q["giro"] = c, g
    if isinstance(p.get("caras"), dict):
        par = {"derecha": "izquierda", "izquierda": "derecha"} if eje == "x" else {"frente": "atras", "atras": "frente"}
        q["caras"] = {par.get(k, k): v for k, v in p["caras"].items()}
    return q


def _matriz_a_giro(m):
    """Ángulos de Euler XYZ (three.js) de una matriz de giro, en grados."""
    sy = max(-1.0, min(1.0, m[0][2]))
    ry = math.asin(sy)
    if abs(sy) < 0.9999999:
        rx, rz = math.atan2(-m[1][2], m[2][2]), math.atan2(-m[0][1], m[0][0])
    else:
        rx, rz = math.atan2(m[2][1], m[1][1]), 0.0
    return [math.degrees(a) for a in (rx, ry, rz)]


def _expandir(p: dict) -> list[dict]:
    """material, repetir y espejo → piezas normales."""
    p = dict(p)
    mat = str(p.pop("material", "") or "").strip().lower().replace(" ", "_")
    if mat:
        if mat not in MATERIALES:
            raise ErrorModelo("material «%s» no existe (%s)." % (mat[:20], ", ".join(MATERIALES)))
        col, rug, met, opa = MATERIALES[mat]
        for k, v in (("color", col), ("rugosidad", rug), ("metal", met), ("opacidad", opa)):
            if p.get(k) is None:
                p[k] = v
        if mat == "luz":
            p.setdefault("brillo", True)
    rep, esp = p.pop("repetir", None), str(p.pop("espejo", "") or "").lower()
    lista = [p]
    if rep is not None:
        if not isinstance(rep, dict):
            raise ErrorModelo("repetir tiene que ser un objeto.")
        n = int(_num(rep.get("veces"), 1, 1, MAX_PIEZAS, "repetir.veces"))
        var = _num(rep.get("variacion"), 0, 0, 0.5, "repetir.variacion")
        base = _vec(p.get("centro"), (0, 0, 0), -500, 500, "centro")
        giro = _vec(p.get("giro"), (0, 0, 0), -360, 360, "giro")
        tam = _vec(p.get("tamano"), (1, 1, 1), 0.002, 500, "tamano")
        lista = []
        for i in range(n):
            q = dict(p)
            if rep.get("alrededor") is not None:
                o = _vec(rep["alrededor"], (0, 0, 0), -500, 500, "repetir.alrededor")
                eje = str(rep.get("eje") or "y").lower()
                if eje not in ("x", "y", "z"):
                    raise ErrorModelo("repetir.eje es x, y o z.")
                arco = _num(rep.get("arco"), 360, -360, 360, "repetir.arco")
                ang = arco * i / (n if abs(arco) >= 360 else max(1, n - 1))
                R = _rot(tuple(ang if e == eje else 0 for e in "xyz"))
                d = _aplicar(R, tuple(a - b for a, b in zip(base, o)))
                q["centro"] = [a + b for a, b in zip(d, o)]
                G = _rot(giro)
                q["giro"] = _matriz_a_giro([[sum(R[a][k] * G[k][b] for k in range(3)) for b in range(3)] for a in range(3)])
            else:
                paso = _vec(rep.get("paso"), (0, 0, 0), -500, 500, "repetir.paso")
                q["centro"] = [a + b * i for a, b in zip(base, paso)]
                q["giro"] = list(giro)
            if var:     # pequeñas diferencias entre copias: tono, tamaño y giro
                q["color"] = _tono(q.get("color"), 1 + 0.5 * var * _ruido(i, "c", p.get("nombre")))
                f = 1 + (0.25 if rep.get("alrededor") is not None else 0.03) * var * _ruido(i, "t", p.get("nombre"))
                q["tamano"] = [a * f for a in tam]
                q["giro"] = [a + (12 if rep.get("alrededor") is not None else 1.2) * var * _ruido(i, k, "g") for k, a in enumerate(q["giro"])]
                q["semilla"] = int(_num(p.get("semilla"), 0, 0, 9000, "semilla")) + i
            lista.append(q)
    for eje in ("x", "z"):
        if eje in esp:
            lista = lista + [_reflejar(q, eje) for q in lista]
    return lista


def _tono(color, f):
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(c * f))) for c in _color(color))


def aplicar_estilo(piezas, estilo: str = "realista", detalle: str | None = None) -> list[dict]:
    """Lo que hace creíble un modelo de la IA sin que tenga que escribirlo pieza a pieza: bordes suaves, colores no chillones y acabado.
    «caricatura» lo deja tal cual. Lo que la pieza ya trae se respeta."""
    if not isinstance(piezas, list):
        raise ErrorModelo("Hace falta al menos una pieza.")
    if detalle and detalle not in DETALLES:
        raise ErrorModelo("detalle es basico, medio o alto.")
    out = []
    for p in piezas:
        if not isinstance(p, dict):
            raise ErrorModelo("Cada pieza tiene que ser un objeto.")
        q = dict(p)
        if detalle and not q.get("detalle"):
            q["detalle"] = detalle
        if estilo != "caricatura":
            if q.get("forma", "caja") in ("caja", "cilindro", "extrusion") and q.get("bisel") is None:
                t = _vec(q.get("tamano"), (1, 1, 1), 0.002, 500, "tamano")
                b = min(0.03, min(t) * 0.12)
                if b >= 0.002:
                    q["bisel"] = round(b, 4)
            if q.get("color") and not q.get("brillo"):
                h, l, s = colorsys.rgb_to_hls(*(c / 255 for c in _color(q["color"])))
                v = max(_color(q["color"])) / 255
                sv = 0 if v == 0 else 1 - min(_color(q["color"])) / 255 / v
                if sv > 0.78 and v > 0.35:
                    q["color"] = "#%02x%02x%02x" % tuple(round(c * 255) for c in colorsys.hsv_to_rgb(colorsys.rgb_to_hsv(*(c / 255 for c in _color(q["color"])))[0], 0.78, min(v, 0.88)))
            if q.get("opacidad") is not None and q["opacidad"] < 0.9 and q.get("rugosidad") is None:
                q["rugosidad"] = 0.06
        out.append(q)
    return out


def _enlace(e):
    """Enlace a una pieza reutilizable (piezas.py) que llevan las partes insertadas en el creador: {id, v, ins, o}."""
    if not isinstance(e, dict) or not isinstance(e.get("id"), str) or not isinstance(e.get("ins"), str):
        return None
    out = {"id": e["id"][:40], "v": int(e["v"]) if isinstance(e.get("v"), int) and not isinstance(e.get("v"), bool) else 1, "ins": e["ins"][:20]}
    if isinstance(e.get("o"), list) and len(e["o"]) <= 4 and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in e["o"]):
        out["o"] = [round(float(x), 4) for x in e["o"]]
    return out


def validar(piezas) -> list[dict]:
    if not isinstance(piezas, list) or not piezas:
        raise ErrorModelo("Hace falta al menos una pieza.")
    if len(piezas) > MAX_PIEZAS:
        raise ErrorModelo("Máximo %d piezas." % MAX_PIEZAS)
    todas = []
    for i, p in enumerate(piezas):
        if not isinstance(p, dict):
            raise ErrorModelo("La pieza %d no es un objeto." % i)
        try:
            todas += [(i, q) for q in _expandir(p)]
        except ErrorModelo as e:
            raise ErrorModelo("Pieza %d: %s" % (i, e))
        if len(todas) > MAX_PIEZAS:
            raise ErrorModelo("Con las repeticiones y simetrías pasa de %d piezas." % MAX_PIEZAS)
    out = []
    for i, p in todas:
        forma = str(p.get("forma") or "caja").lower().replace("ú", "u").replace("ó", "o")
        if forma not in FORMAS:
            raise ErrorModelo("Pieza %d: forma «%s» no existe (%s)." % (i, forma[:20], ", ".join(FORMAS)))
        try:
            det = str(p.get("detalle") or "medio")
            if det not in DETALLES:
                raise ErrorModelo("detalle es basico, medio o alto.")
            d = {
                "forma": forma,
                "centro": _vec(p.get("centro"), (0, 0, 0), -500, 500, "centro"),
                "tamano": _vec(p.get("tamano"), (1, 1, 1), 0.002, 500, "tamano"),
                "giro": _vec(p.get("giro"), (0, 0, 0), -360, 360, "giro"),
                "color": _color(p.get("color")),
                "rugosidad": _num(p.get("rugosidad"), 0.75, 0, 1, "rugosidad"),
                "metal": _num(p.get("metal"), 0, 0, 1, "metal"),
                "opacidad": _num(p.get("opacidad"), 1, 0.05, 1, "opacidad"),
                "brillo": bool(p.get("brillo")),
                "nombre": str(p.get("nombre") or "")[:40],
                "detalle": det,
            }
            d.update(_geometria(p, forma))
            d["pieza"] = _enlace(p.get("pieza"))
            d["textura"] = texturas.validar(p.get("textura"))
            caras = p.get("caras") or {}
            if not isinstance(caras, dict) or (caras and forma != "caja"):
                raise ErrorModelo("caras (una textura por cara) solo vale en una caja: {\"arriba\": {...}, \"frente\": {...}}.")
            malas = [k for k in caras if k not in mallas.CARAS]
            if malas:
                raise ErrorModelo("cara «%s» no existe (%s)." % (str(malas[0])[:20], ", ".join(mallas.CARAS)))
            d["caras"] = {k: texturas.validar(v) for k, v in caras.items() if v}
            out.append(d)
        except texturas.ErrorTextura as e:
            raise ErrorModelo("Pieza %d: %s" % (i, e))
        except ErrorModelo as e:
            raise ErrorModelo("Pieza %d: %s" % (i, e))
    return out


def a_json(ps: list[dict], desp=(0, 0, 0)) -> list[dict]:
    """Piezas validadas → JSON compacto (lo que se guarda en la biblioteca para volver a editar): sin los valores por defecto y, con
    desp, movidas como el modelo guardado (base en el suelo, centrado)."""
    out = []
    for p in ps:
        d = {"forma": p["forma"], "centro": [round(x + o, 4) for x, o in zip(p["centro"], desp)], "tamano": [round(x, 4) for x in p["tamano"]],
             "color": "#%02x%02x%02x" % p["color"]}
        if any(p["giro"]):
            d["giro"] = [round(x, 2) for x in p["giro"]]
        for k, defecto in (("rugosidad", 0.75), ("metal", 0), ("opacidad", 1), ("arriba", 1), ("bisel", 0), ("irregular", 0), ("semilla", 0)):
            if abs(p[k] - defecto) > 1e-6:
                d[k] = round(p[k], 4)
        if p["forma"] == "tubo":
            d["radio"] = round(p["radio"], 4)
        for k in ("perfil", "camino", "secciones", "vertices", "poligonos"):
            if p.get(k):
                d[k] = [list(q) for q in p[k]]
        if p.get("simetria"):
            d["simetria"] = p["simetria"]
        if p.get("pieza"):
            d["pieza"] = p["pieza"]
        for k in ("brillo", "recto"):
            if p[k]:
                d[k] = True
        if p["detalle"] != "medio":
            d["detalle"] = p["detalle"]
        if p["nombre"]:
            d["nombre"] = p["nombre"]
        if p.get("textura"):
            d["textura"] = texturas.a_json(p["textura"])
        if p.get("caras"):
            d["caras"] = {k: texturas.a_json(v) for k, v in p["caras"].items()}
        out.append(d)
    return out


# ───────────── geometría ─────────────

def _rot(giro):
    rx, ry, rz = (math.radians(a) for a in giro)
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    # three.js Euler 'XYZ': R = Rx · Ry · Rz
    return ((cy * cz, -cy * sz, sy),
            (cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy),
            (sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy))


def _aplicar(m, v):
    return (m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
            m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2])


def _lin(c: int) -> float:
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def aligerar(ps: list[dict]) -> tuple[list[dict], int, bool]:
    """Baja el detalle (primero de las piezas pequeñas) hasta caber en el tope de triángulos. Devuelve piezas, triángulos y si bajó algo."""
    tope = TOPE[max((p["detalle"] for p in ps), key=DETALLES.index)]
    ps = [dict(p) for p in ps]
    cuenta = [len(mallas.unitaria(p)[2]) for p in ps]
    total, bajado = sum(cuenta), False
    for de, a in (("alto", "medio"), ("medio", "basico")):
        for i in sorted(range(len(ps)), key=lambda i: max(ps[i]["tamano"])):
            if total <= tope:
                return ps, total, bajado
            if ps[i]["detalle"] == de:
                ps[i]["detalle"] = a
                c = len(mallas.unitaria(ps[i])[2])
                total += c - cuenta[i]
                cuenta[i], bajado = c, True
    if total > TOPE["alto"]:
        raise ErrorModelo("El modelo pesa demasiado (%d triángulos, máximo %d): usa menos piezas o formas más simples." % (total, TOPE["alto"]))
    return ps, total, bajado


def _palabras(s) -> list[str]:
    """Minúsculas, sin tildes, partido por todo lo que no es letra o número (como `juego::palabras` en Rust)."""
    t = unicodedata.normalize("NFD", str(s or "").lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return [w for w in re.split(r"[^a-z0-9]+", t) if w]


def es_barra_vida(nombre) -> bool:
    """¿El nombre habla de una barra de vida? «Zombi_con_barra_de_vida», «barra vida fondo», «health bar», «HP_bar», «BarraVida».
    En el juego la barra es otra: va en un nodo aparte («BarraVida») que el importador de Unity deja apagado (informe de Unity,
    punto 7). Gemela de `barra::menciona_barra` (nucleo/src/barra.rs): si cambias una, cambia la otra."""
    p = _palabras(nombre)
    junto = "".join(p)
    return (("barra" in p and ("vida" in p or "salud" in p)) or (("health" in p or "hp" in p) and "bar" in p)
            or "barravida" in junto or "healthbar" in junto)


def trozos_de_barra(cajas: list, flotando: bool = False) -> list[int]:
    """Cuáles de los trozos (cajas [mín, máx] en ejes del modelo) son la barra: el grupo de placas delgadas (finas en un eje horizontal,
    bajas y anchas) a la altura de la más alta, en la parte de arriba y por encima de todo lo demás (una cresta de casco más abajo se
    queda en el cuerpo). Tiene que flotar: 2 cm por encima de lo demás, o 5 cm con flotando. Vacío si no hay o si sería todo. Gemela de `barra::de_barra`."""
    if len(cajas) < 2:
        return []
    bajo = min(c[0][1] for c in cajas)
    h = max(max(c[1][1] for c in cajas) - bajo, 1e-6)

    def placa(c):
        d = [c[1][k] - c[0][k] for k in range(3)]
        return (d[1] <= min(0.12 * h + 0.05, 0.35) and min(d[0], d[2]) <= 0.2 and max(d[0], d[2]) >= 2 * max(d[1], 0.01)
                and c[0][1] >= bajo + 0.7 * h)

    cand = [i for i, c in enumerate(cajas) if placa(c)]
    if not cand:
        return []
    arriba = max(cand, key=lambda i: cajas[i][1][1])

    def medio(i):
        return (cajas[i][0][1] + cajas[i][1][1]) / 2
    margen = max(cajas[arriba][1][1] - cajas[arriba][0][1], 0.1)
    grupo = [i for i in cand if abs(medio(i) - medio(arriba)) <= margen]
    if len(grupo) == len(cajas):
        return []
    techo = max(c[1][1] for i, c in enumerate(cajas) if i not in grupo)
    piso = min(cajas[i][0][1] for i in grupo)
    return grupo if piso >= techo + (0.05 if flotando else 0.02) else []


def barras_de(ps: list[dict], nombre: str = "") -> set:
    """Índices de las piezas que son la barra de vida: las que se llaman así o, si el modelo dice que la lleva y ninguna pieza se llama
    así («Zombi con barra de vida» con piezas «fondo» y «relleno»), las placas que flotan encima de todo."""
    por_nombre = {i for i, p in enumerate(ps) if es_barra_vida(p.get("nombre"))}
    if por_nombre or not es_barra_vida(nombre):
        return por_nombre
    cajas = []
    for p in ps:
        c = _caja_de(p)
        cajas.append((c["mn"], c["mx"]))
    return set(trozos_de_barra(cajas))


def separar_barra_glb(bruto: bytes) -> bytes | None:
    """Un GLB viejo de piezas (generator «Map Creator (piezas)») con la barra fundida en la malla del cuerpo → el mismo GLB con la barra
    en un nodo hijo «BarraVida». No cambia vértices ni materiales: solo parte los índices de cada primitiva (los nuevos van al final del
    binario). None si no es de piezas, ya está separada o no se encuentra la barra."""
    try:
        if bruto[:4] != b"glTF":
            return None
        jl = struct.unpack_from("<I", bruto, 12)[0]
        g = json.loads(bruto[20:20 + jl])
        bin_ = bytearray(bruto[20 + jl + 8:])
        if "piezas" not in str(g.get("asset", {}).get("generator", "")) or any(n.get("name") == "BarraVida" for n in g.get("nodes", [])):
            return None
        nodos = g["nodes"]
        if not nodos or "mesh" not in nodos[0] or len(g["meshes"]) != 1:
            return None
        acc, vistas = g["accessors"], g["bufferViews"]

        def leer(i, comps):
            a = acc[i]
            v = vistas[a["bufferView"]]
            ini = v.get("byteOffset", 0) + a.get("byteOffset", 0)
            f = {5126: "f", 5125: "I", 5123: "H", 5121: "B"}[a["componentType"]]
            n = a["count"] * comps
            return struct.unpack_from("<%d%s" % (n, f), bin_, ini)

        prims = g["meshes"][0]["primitives"]
        # trozos conexos por posición soldada, en todas las primitivas
        ids, puntos, tris = {}, [], []
        for pi, pr in enumerate(prims):
            pos = leer(pr["attributes"]["POSITION"], 3)
            ind = leer(pr["indices"], 1)
            loc = []
            for k in range(0, len(pos), 3):
                clave = tuple(round(c * 10000) for c in pos[k:k + 3])
                if clave not in ids:
                    ids[clave] = len(puntos)
                    puntos.append(pos[k:k + 3])
                loc.append(ids[clave])
            for t in range(len(ind) // 3):
                tris.append((pi, t, [loc[ind[3 * t + q]] for q in range(3)], ind[3 * t:3 * t + 3]))
        padre = list(range(len(puntos)))

        def raiz(i):
            while padre[i] != i:
                padre[i] = padre[padre[i]]
                i = padre[i]
            return i
        for _, _, gl, _ in tris:
            a = raiz(gl[0])
            for v in gl[1:]:
                b = raiz(v)
                if a != b:
                    padre[b] = a
        grupo, cajas, de_tri = {}, [], []
        for _, _, gl, _ in tris:
            r = raiz(gl[0])
            if r not in grupo:
                grupo[r] = len(cajas)
                cajas.append([[1e18] * 3, [-1e18] * 3])
            k = grupo[r]
            de_tri.append(k)
            for v in gl:
                for q in range(3):
                    cajas[k][0][q] = min(cajas[k][0][q], puntos[v][q])
                    cajas[k][1][q] = max(cajas[k][1][q], puntos[v][q])
        barra = set(trozos_de_barra(cajas))
        if not barra:
            return None
        cuerpo_p, barra_p = [], []

        def indices(lista, nv) -> int:
            corto = nv < 65536
            datos = struct.pack("<%d%s" % (len(lista), "H" if corto else "I"), *lista)
            while len(bin_) % 4:
                bin_.append(0)
            vistas.append({"buffer": 0, "byteOffset": len(bin_), "byteLength": len(datos), "target": 34963})
            bin_.extend(datos)
            acc.append({"bufferView": len(vistas) - 1, "componentType": 5123 if corto else 5125, "count": len(lista), "type": "SCALAR"})
            return len(acc) - 1
        for pi, pr in enumerate(prims):
            mios = [(k, t) for k, t in enumerate(tris) if t[0] == pi]
            b = [i for k, t in mios if de_tri[k] in barra for i in t[3]]
            c = [i for k, t in mios if de_tri[k] not in barra for i in t[3]]
            nv = acc[pr["attributes"]["POSITION"]]["count"]
            if b and c:
                cuerpo_p.append({**pr, "indices": indices(c, nv)})
                barra_p.append({**pr, "indices": indices(b, nv)})
            elif b:
                barra_p.append(pr)
            else:
                cuerpo_p.append(pr)
        g["meshes"][0]["primitives"] = cuerpo_p
        g["meshes"].append({"name": "BarraVida", "primitives": barra_p})
        nodos[0]["children"] = nodos[0].get("children", []) + [len(nodos)]
        nodos.append({"name": "BarraVida", "mesh": len(g["meshes"]) - 1})
        while len(bin_) % 4:
            bin_.append(0)
        g["buffers"] = [{"byteLength": len(bin_)}]
        js = json.dumps(g, separators=(",", ":")).encode()
        js += b" " * ((4 - len(js) % 4) % 4)
        total = 12 + 8 + len(js) + 8 + len(bin_)
        return (struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(js), b"JSON") + js
                + struct.pack("<I4s", len(bin_), b"BIN\x00") + bytes(bin_))
    except (KeyError, IndexError, ValueError, TypeError, struct.error):
        return None


def construir(piezas: list[dict], desp: list | None = None, nombre: str = "") -> dict:
    """Mallas agrupadas por material: {clave_material: {"mat":…, "v":[], "n":[], "t":[], "o":[]}} ya recolocadas (base en 0). En desp (si se
    pasa) deja el desplazamiento aplicado [dx, dy, dz]. o = sombra de contacto por vértice (0–1). nombre: el del modelo (para encontrar
    la barra de vida aunque sus piezas no se llamen así)."""
    grupos: dict = {}
    de_barra = barras_de(piezas, nombre)
    for ip, p in enumerate(piezas):
        uv, un, ut = mallas.unitaria(p)
        R, s, c = _rot(p["giro"]), p["tamano"], p["centro"]
        mat0 = (p["color"], round(p["rugosidad"], 2), round(p["metal"], 2), round(p["opacidad"], 2), p["brillo"])
        caras, tex0 = p.get("caras") or {}, p.get("textura")
        barra = ip in de_barra
        # textura de cada vértice (la de su cara si la caja la cambia) → un grupo por material + textura
        tex_v = [caras.get(mallas.cara_de(nn, s), tex0) for nn in un] if caras else None
        vistos: dict = {}
        for tri in ut:
            t = tex_v[tri[0]] if tex_v is not None else tex0
            kt = None if not t else (t["id"], t["escala"], t["giro"], tuple(t["mover"]), t["tinte"], t["brillo"])
            mat = mat0 + (kt,)
            clave = mat + (barra,)
            g = grupos.setdefault(clave, {"mat": mat, "barra": barra, "v": [], "n": [], "t": [], "o": [], "uv": [] if t else None})
            mapa = vistos.setdefault(clave, {})
            nuevo = []
            for i in tri:
                j = mapa.get(i)
                if j is None:
                    x, nn = uv[i], un[i]
                    w = _aplicar(R, (x[0] * s[0], x[1] * s[1], x[2] * s[2]))
                    g["v"].append((w[0] + c[0], w[1] + c[1], w[2] + c[2]))
                    w = _aplicar(R, (nn[0] / s[0], nn[1] / s[1], nn[2] / s[2]))
                    ln = math.sqrt(w[0] ** 2 + w[1] ** 2 + w[2] ** 2) or 1
                    g["n"].append((w[0] / ln, w[1] / ln, w[2] / ln))
                    if t:
                        g["uv"].append(mallas.uv_textura(x, nn, s, t))
                    j = mapa[i] = len(g["v"]) - 1
                nuevo.append(j)
            g["t"].append(tuple(nuevo))
    todos = [v for g in grupos.values() for v in g["v"]]
    mn = [min(v[k] for v in todos) for k in range(3)]
    mx = [max(v[k] for v in todos) for k in range(3)]
    dx, dy, dz = -(mn[0] + mx[0]) / 2, -mn[1], -(mn[2] + mx[2]) / 2
    if desp is not None:
        desp[:] = [dx, dy, dz]
    alto = max(mx[1] - mn[1], 1e-6)
    banda = min(0.35, alto * 0.18)
    for g in grupos.values():
        g["v"] = [(v[0] + dx, v[1] + dy, v[2] + dz) for v in g["v"]]
        for v, n in zip(g["v"], g["n"]):
            o = 1.0
            if not g["mat"][4] and g["mat"][3] >= 1:
                if v[1] < banda:
                    o -= 0.22 * (1 - v[1] / banda)
                if n[1] < 0:
                    o -= 0.3 * -n[1]
            g["o"].append(o)
    return grupos


def glb(grupos: dict, nombre: str = "Modelo", imagenes: dict | None = None) -> bytes:
    """imagenes: {id_textura: {"color": jpg, "normal": jpg | None, "rugosidad": r}} para las texturas que usan los grupos."""
    bin_ = bytearray()
    vistas, accesores, materiales, prims = [], [], [], []
    imgs, texs, de_img = [], [], {}

    def textura_de(jpg: bytes) -> int:
        k = id(jpg)
        if k not in de_img:
            imgs.append({"bufferView": vista(jpg, None), "mimeType": "image/jpeg"})
            texs.append({"source": len(imgs) - 1, "sampler": 0})
            de_img[k] = len(texs) - 1
        return de_img[k]

    def vista(datos: bytes, objetivo: int) -> int:
        while len(bin_) % 4:
            bin_.append(0)
        vistas.append({"buffer": 0, "byteOffset": len(bin_), "byteLength": len(datos), **({"target": objetivo} if objetivo else {})})
        bin_.extend(datos)
        return len(vistas) - 1

    for g in grupos.values():
        (r, gg, b), rug, met, opa, brillo, kt = g["mat"]
        m = {"name": "#%02x%02x%02x" % (r, gg, b), "pbrMetallicRoughness": {
            "baseColorFactor": [_lin(r), _lin(gg), _lin(b), opa], "metallicFactor": met, "roughnessFactor": rug}}
        im = (imagenes or {}).get(kt[0]) if kt else None
        if im:   # con textura: la imagen da el color (el tinte la multiplica) y el relieve
            tr, tg, tb = _color(kt[4]) if kt[4] else (255, 255, 255)
            m["name"] = kt[0]
            m["pbrMetallicRoughness"].update({"baseColorFactor": [_lin(tr), _lin(tg), _lin(tb), opa], "baseColorTexture": {"index": textura_de(im["color"])},
                                              "roughnessFactor": round(max(0.04, im.get("rugosidad", rug) * (1 - 0.85 * kt[5])), 3)})
            if im.get("normal"):
                m["normalTexture"] = {"index": textura_de(im["normal"])}
        if opa < 1:
            m["alphaMode"] = "BLEND"
            m["doubleSided"] = True
        if brillo:
            m["emissiveFactor"] = [_lin(r), _lin(gg), _lin(b)]
        materiales.append(m)
        v, n, t = g["v"], g["n"], g["t"]
        pos = struct.pack("<%df" % (3 * len(v)), *[c for p in v for c in p])
        nor = struct.pack("<%df" % (3 * len(n)), *[c for p in n for c in p])
        idx = [i for tri in t for i in tri]
        corto = len(v) < 65536
        col = bytes(b for o in g["o"] for b in (int(255 * o), int(255 * o), int(255 * o), 255))
        ind = struct.pack("<%d%s" % (len(idx), "H" if corto else "I"), *idx)
        accesores.append({"bufferView": vista(pos, 34962), "componentType": 5126, "count": len(v), "type": "VEC3",
                          "min": [min(p[k] for p in v) for k in range(3)], "max": [max(p[k] for p in v) for k in range(3)]})
        accesores.append({"bufferView": vista(nor, 34962), "componentType": 5126, "count": len(n), "type": "VEC3"})
        accesores.append({"bufferView": vista(col, 34962), "componentType": 5121, "normalized": True, "count": len(v), "type": "VEC4"})
        accesores.append({"bufferView": vista(ind, 34963), "componentType": 5123 if corto else 5125, "count": len(idx), "type": "SCALAR"})
        k = len(accesores)
        prims.append({"attributes": {"POSITION": k - 4, "NORMAL": k - 3, "COLOR_0": k - 2}, "indices": k - 1, "material": len(materiales) - 1})
        if im and g.get("uv"):
            uvb = struct.pack("<%df" % (2 * len(g["uv"])), *[c for q in g["uv"] for c in (q[0], -q[1])])
            accesores.append({"bufferView": vista(uvb, 34962), "componentType": 5126, "count": len(g["uv"]), "type": "VEC2"})
            prims[-1]["attributes"]["TEXCOORD_0"] = len(accesores) - 1
    while len(bin_) % 4:
        bin_.append(0)
    # la barra de vida (si la hay) en un nodo hijo propio, «BarraVida»; el resto en la malla del modelo
    de_barra = [bool(g.get("barra")) for g in grupos.values()]
    cuerpo = [p for p, b in zip(prims, de_barra) if not b]
    barra = [p for p, b in zip(prims, de_barra) if b]
    if barra and not cuerpo:
        cuerpo, barra = barra, []
    nodos = [{"name": nombre[:80], "mesh": 0}]
    mallas_ = [{"name": nombre[:80], "primitives": cuerpo}]
    if barra:
        nodos[0]["children"] = [1]
        nodos.append({"name": "BarraVida", "mesh": 1})
        mallas_.append({"name": "BarraVida", "primitives": barra})
    gltf = {"asset": {"version": "2.0", "generator": "Map Creator (piezas)"}, "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": nodos, "meshes": mallas_,
            "materials": materiales, "accessors": accesores, "bufferViews": vistas, "buffers": [{"byteLength": len(bin_)}]}
    if imgs:
        gltf.update({"images": imgs, "textures": texs, "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]})
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bin_)
    return (struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(js), b"JSON") + js
            + struct.pack("<I4s", len(bin_), b"BIN\x00") + bytes(bin_))


# ───────────── miniatura ─────────────

def _png(ancho: int, alto: int, rgb: bytes) -> bytes:
    def trozo(tipo, d):
        return struct.pack(">I", len(d)) + tipo + d + struct.pack(">I", zlib.crc32(tipo + d))
    # filtro «sub»: comprime mejor los degradados
    filas = bytearray()
    for y in range(alto):
        f = rgb[y * ancho * 3:(y + 1) * ancho * 3]
        filas.append(1)
        filas += f[:3] + bytes((f[i] - f[i - 3]) & 255 for i in range(3, len(f)))
    return b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">2I5B", ancho, alto, 8, 2, 0, 0, 0)) + trozo(b"IDAT", zlib.compress(bytes(filas), 9)) + trozo(b"IEND", b"")


_GAMMA = [min(255, round(255 * ((i / 1023) ** (1 / 2.2)))) for i in range(1024)]


def imagen(grupos: dict, px: int = 256) -> bytes:
    """Vista en perspectiva suave: luz del cielo y del sol, reflejo según rugosidad y metal, vidrio y sombra en el suelo. PNG."""
    total = sum(len(g["t"]) for g in grupos.values())
    ss = 2 if total <= 30_000 else 1
    W = px * ss
    az, el = math.radians(40), math.radians(22)
    cam = (math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el))
    der = (math.cos(az), 0.0, -math.sin(az))
    arr = (cam[1] * der[2] - cam[2] * der[1], cam[2] * der[0] - cam[0] * der[2], cam[0] * der[1] - cam[1] * der[0])
    luz = mallas._norm(0.15, 0.85, 0.6)
    medio = mallas._norm(luz[0] + cam[0], luz[1] + cam[1], luz[2] + cam[2])
    todos = [v for g in grupos.values() for v in g["v"]]
    cy = max(v[1] for v in todos) / 2

    def proy(v):
        y = v[1] - cy
        return (v[0] * der[0] + y * der[1] + v[2] * der[2], v[0] * arr[0] + y * arr[1] + v[2] * arr[2], v[0] * cam[0] + y * cam[1] + v[2] * cam[2])
    pr = [proy(v) for v in todos]
    radio = max(max(abs(p[k]) for p in pr) for k in range(3)) or 1
    lejos = radio * 6
    def pers(p):
        k = lejos / (lejos - p[2])
        return (p[0] * k, p[1] * k)
    pl = [pers(p) for p in pr]
    sombra = [pers(proy((v[0] - luz[0] * v[1] / luz[1], 0.0, v[2] - luz[2] * v[1] / luz[1]))) for v in todos]
    xs = [p[0] for p in pl] + [p[0] for p in sombra]
    ys = [p[1] for p in pl] + [p[1] for p in sombra]
    esc = W * 0.86 / max(max(xs) - min(xs), max(ys) - min(ys), 1e-6)
    ox, oy = W / 2 - (max(xs) + min(xs)) / 2 * esc, W / 2 + (max(ys) + min(ys)) / 2 * esc

    def rellenar(a, b, c, hacer):
        x0, y0 = a; x1, y1 = b; x2, y2 = c
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            return
        for y in range(max(0, math.ceil(min(y0, y1, y2) - 0.5)), min(W - 1, math.floor(max(y0, y1, y2) - 0.5)) + 1):
            yy = y + 0.5
            corte = []
            for (ax, ay), (bx, by) in ((a, b), (b, c), (c, a)):
                if (ay <= yy < by) or (by <= yy < ay):
                    corte.append(ax + (yy - ay) * (bx - ax) / (by - ay))
            if len(corte) < 2:
                continue
            xa, xb = max(0, math.ceil(min(corte) - 0.5)), min(W - 1, math.floor(max(corte) - 0.5))
            if xa > xb:
                continue
            l0 = ((y1 - y2) * (xa + 0.5 - x2) + (x2 - x1) * (yy - y2)) / den
            l1 = ((y2 - y0) * (xa + 0.5 - x2) + (x0 - x2) * (yy - y2)) / den
            hacer(y * W + xa, xb - xa + 1, l0, l1, (y1 - y2) / den, (y2 - y0) / den)

    # fondo y sombra en el suelo (desenfocada)
    n4 = W // 4
    osc = [0.0] * (n4 * n4)
    k = 0
    for g in grupos.values():
        m = len(g["v"])
        if g["mat"][3] >= 0.6:
            for a, b, c in g["t"]:
                A, B, C = (((sombra[k + i][0] * esc + ox) / 4, (oy - sombra[k + i][1] * esc) / 4) for i in (a, b, c))
                for y in range(max(0, int(min(A[1], B[1], C[1]))), min(n4 - 1, int(max(A[1], B[1], C[1]))) + 1):
                    yy, corte = y + 0.5, []
                    for (px_, py_), (qx, qy) in ((A, B), (B, C), (C, A)):
                        if (py_ <= yy < qy) or (qy <= yy < py_):
                            corte.append(px_ + (yy - py_) * (qx - px_) / (qy - py_))
                    if len(corte) == 2:
                        for x in range(max(0, int(min(corte))), min(n4 - 1, int(max(corte))) + 1):
                            osc[y * n4 + x] = 1.0
        k += m
    for _ in range(2):
        for paso, largo in ((1, n4), (n4, 1)):
            sal = [0.0] * (n4 * n4)
            r = max(1, n4 // 64)
            for i in range(n4):
                ini = i * largo
                fila = [osc[ini + j * paso] for j in range(n4)]
                ac = [0.0]
                for q in fila:
                    ac.append(ac[-1] + q)
                for j in range(n4):
                    a, b = max(0, j - r), min(n4, j + r + 1)
                    sal[ini + j * paso] = (ac[b] - ac[a]) / (b - a)
            osc = sal
    buf = [0.0] * (W * W * 3)
    for y in range(W):
        f = 0.80 - 0.16 * y / W
        for x in range(W):
            q = f * (1 - 0.5 * osc[min(n4 - 1, y // 4) * n4 + min(n4 - 1, x // 4)])
            i = (y * W + x) * 3
            buf[i] = q * 0.97; buf[i + 1] = q * 0.985; buf[i + 2] = q
    zb = [-1e30] * (W * W)
    cielo, suelo = (0.62, 0.70, 0.80), (0.28, 0.26, 0.23)
    capas = []
    k = 0
    for g in grupos.values():
        (cr, cg, cb), rug, met, opa, brillo, kt = g["mat"]
        if kt and g.get("medio"):
            cr, cg, cb = g["medio"]
        alb = (_lin(cr), _lin(cg), _lin(cb))
        exp = 4 + 180 * (1 - rug) ** 3
        fuerza = (0.05 + 0.55 * (1 - rug) ** 2) * (1 + met)
        cols = []
        for nn, o in zip(g["n"], g["o"]):
            if opa < 1 and nn[0] * cam[0] + nn[1] * cam[1] + nn[2] * cam[2] < 0:
                nn = (-nn[0], -nn[1], -nn[2])
            nl = max(0.0, nn[0] * luz[0] + nn[1] * luz[1] + nn[2] * luz[2])
            h = 0.5 + 0.5 * nn[1]
            nv = max(0.0, nn[0] * cam[0] + nn[1] * cam[1] + nn[2] * cam[2])
            es = fuerza * max(0.0, nn[0] * medio[0] + nn[1] * medio[1] + nn[2] * medio[2]) ** exp
            ry = 2 * nv * nn[1] - cam[1]                       # reflejo del cielo o del suelo
            fr = 0.04 + 0.5 * (1 - nv) ** 5
            mr = (1 - rug) ** 1.5
            tt = min(1.0, max(0.0, 0.5 + ry * (0.6 + 2 * mr)))
            col = []
            for q in range(3):
                amb = (suelo[q] + (cielo[q] - suelo[q]) * h) * 0.75 * o
                env = suelo[q] * 0.5 + (cielo[q] * 1.25 - suelo[q] * 0.5) * tt
                if brillo:
                    col.append(min(1.0, alb[q] * 1.3))
                else:
                    col.append(min(1.0, alb[q] * (1 - 0.75 * met) * (amb + 0.95 * nl * (0.4 + 0.6 * o)) + env * (met * alb[q] * (0.55 + 0.45 * mr) + (1 - met) * fr * mr) * o + es * (alb[q] if met > 0.5 else 1) * (nl > 0)))
            cols.append(col)
        for a, b, c in g["t"]:
            A, B, C = pl[k + a], pl[k + b], pl[k + c]
            if opa >= 1 and (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) <= 0:
                continue
            z = (pr[k + a][2], pr[k + b][2], pr[k + c][2])
            capas.append((opa < 1, sum(z) if opa < 1 else 0, [(p[0] * esc + ox, oy - p[1] * esc) for p in (A, B, C)], z, (cols[a], cols[b], cols[c]), opa))
        k += len(g["v"])
    capas.sort(key=lambda q: (q[0], q[1]))
    for vidrio, _, (A, B, C), z, (ca, cb_, cc), opa in capas:
        def hacer(i, n, l0, l1, d0, d1):
            for q in range(i, i + n):
                l2 = 1 - l0 - l1
                zz = l0 * z[0] + l1 * z[1] + l2 * z[2]
                if zz > zb[q]:
                    j = q * 3
                    if vidrio:
                        for e in range(3):
                            buf[j + e] += (l0 * ca[e] + l1 * cb_[e] + l2 * cc[e] - buf[j + e]) * opa
                    else:
                        zb[q] = zz
                        buf[j] = l0 * ca[0] + l1 * cb_[0] + l2 * cc[0]
                        buf[j + 1] = l0 * ca[1] + l1 * cb_[1] + l2 * cc[1]
                        buf[j + 2] = l0 * ca[2] + l1 * cb_[2] + l2 * cc[2]
                l0 += d0
                l1 += d1
        rellenar(A, B, C, hacer)
    sal = bytearray(px * px * 3)
    f = 1023 / (ss * ss)
    for y in range(px):
        for x in range(px):
            for e in range(3):
                q = 0.0
                for sy in range(ss):
                    for sx in range(ss):
                        q += buf[((y * ss + sy) * W + x * ss + sx) * 3 + e]
                sal[(y * px + x) * 3 + e] = _GAMMA[max(0, min(1023, int(q * f)))]
    return _png(px, px, bytes(sal))


def miniatura(grupos: dict, px: int = 256) -> str | None:
    for lado in (px, px * 3 // 4, px // 2):
        url = "data:image/png;base64," + base64.b64encode(imagen(grupos, lado)).decode()
        if len(url) <= MAX_MINI:
            return url
    return None


# ───────────── revisión: piezas sueltas y medidas ─────────────

def _caja_de(p):
    """Caja (en el mundo) y caja orientada de una pieza, medidas de su malla real."""
    uv, _, _ = mallas.unitaria(p)
    s, R, c = p["tamano"], _rot(p["giro"]), p["centro"]
    mn = [min(v[k] for v in uv) * s[k] for k in range(3)]
    mx = [max(v[k] for v in uv) * s[k] for k in range(3)]
    m = [(a + b) / 2 for a, b in zip(mn, mx)]
    h = [(b - a) / 2 for a, b in zip(mn, mx)]
    cw = [a + b for a, b in zip(_aplicar(R, m), c)]
    ejes = [(R[0][k], R[1][k], R[2][k]) for k in range(3)]
    ext = [sum(abs(ejes[k][q]) * h[k] for k in range(3)) for q in range(3)]
    return {"c": cw, "h": h, "e": ejes, "mn": [a - b for a, b in zip(cw, ext)], "mx": [a + b for a, b in zip(cw, ext)]}


def _se_tocan(a, b, tol) -> bool:
    if any(a["mn"][k] - tol > b["mx"][k] or b["mn"][k] - tol > a["mx"][k] for k in range(3)):
        return False
    d = [y - x for x, y in zip(a["c"], b["c"])]
    ejes = a["e"] + b["e"] + [(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) for u in a["e"] for v in b["e"]]
    for x in ejes:
        ln = math.sqrt(x[0] ** 2 + x[1] ** 2 + x[2] ** 2)
        if ln < 1e-6:
            continue
        ra = sum(a["h"][k] * abs(sum(x[q] * a["e"][k][q] for q in range(3))) for k in range(3))
        rb = sum(b["h"][k] * abs(sum(x[q] * b["e"][k][q] for q in range(3))) for k in range(3))
        if abs(sum(x[q] * d[q] for q in range(3))) > ra + rb + tol * ln:
            return False
    return True


# ───────────── revisión con las mallas de verdad (interiores) ─────────────
# Las cajas que envuelven las piezas no sirven dentro de un coche o una casa: la caja de la carrocería envuelve todo el interior, así
# que un asiento en el aire «tocaba» la carrocería. Aquí se mira la superficie real: si una pieza toca otra, qué hay debajo, si se hunde
# en el piso y si un vidrio atraviesa algo. Todo en Python puro (sin numpy): se submuestrean vértices y se filtran triángulos por caja.

def _malla_mundo(p) -> dict:
    uv, _, ut = mallas.unitaria(p)
    R, s, c = _rot(p["giro"]), p["tamano"], p["centro"]
    vs = []
    for x in uv:
        w = _aplicar(R, (x[0] * s[0], x[1] * s[1], x[2] * s[2]))
        vs.append((w[0] + c[0], w[1] + c[1], w[2] + c[2]))
    tris = [(vs[a], vs[b], vs[d]) for a, b, d in ut]
    return {"v": vs, "t": tris, "mn": [min(v[k] for v in vs) for k in range(3)], "mx": [max(v[k] for v in vs) for k in range(3)]}


def _cajas_tris(m) -> list:
    if "ct" not in m:
        m["ct"] = [([min(t[0][k], t[1][k], t[2][k]) for k in range(3)], [max(t[0][k], t[1][k], t[2][k]) for k in range(3)]) for t in m["t"]]
    return m["ct"]


def _punto_tri(p, a, b, c) -> float:
    return _cercano_tri(p, a, b, c)[0]


def _cercano_tri(p, a, b, c) -> tuple:
    """Distancia de un punto a un triángulo (Ericson, «Real-Time Collision Detection» 5.1.5)."""
    sub = lambda u, v: (u[0] - v[0], u[1] - v[1], u[2] - v[2])
    dot = lambda u, v: u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    ab, ac, ap = sub(b, a), sub(c, a), sub(p, a)
    d1, d2 = dot(ab, ap), dot(ac, ap)
    if d1 <= 0 and d2 <= 0:
        q = a
    else:
        bp = sub(p, b); d3, d4 = dot(ab, bp), dot(ac, bp)
        cp = sub(p, c); d5, d6 = dot(ab, cp), dot(ac, cp)
        vc, vb, va = d1 * d4 - d3 * d2, d5 * d2 - d1 * d6, d3 * d6 - d5 * d4
        if d3 >= 0 and d4 <= d3:
            q = b
        elif vc <= 0 and d1 >= 0 and d3 <= 0:
            v = d1 / (d1 - d3); q = (a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2])
        elif d6 >= 0 and d5 <= d6:
            q = c
        elif vb <= 0 and d2 >= 0 and d6 <= 0:
            w = d2 / (d2 - d6); q = (a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2])
        elif va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0:
            w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); q = (b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2]))
        else:
            den = 1.0 / (va + vb + vc); v, w = vb * den, vc * den
            q = (a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w)
    return math.sqrt(sum((p[k] - q[k]) ** 2 for k in range(3))), q


def _muestra(vs, n=48) -> list:
    return vs if len(vs) <= n else [vs[int(i * len(vs) / n)] for i in range(n)]


def _dentro(p, m, tris) -> bool:
    """¿El punto está dentro de la malla cerrada m? Cuenta los cruces de una línea vertical hacia arriba (par = fuera)."""
    x, y, z = p
    n = 0
    for (x1, y1, z1), (x2, y2, z2), (x3, y3, z3) in tris:
        den = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3)
        if abs(den) < 1e-12:
            continue
        l1 = ((z2 - z3) * (x - x3) + (x3 - x2) * (z - z3)) / den
        l2 = ((z3 - z1) * (x - x3) + (x1 - x3) * (z - z3)) / den
        if l1 < 0 or l2 < 0 or l1 + l2 > 1:
            continue
        if l1 * y1 + l2 * y2 + (1 - l1 - l2) * y3 > y:
            n += 1
    return n % 2 == 1


def _cerca(ma, mb, tol) -> bool:
    """¿A toca B? Algún vértice de A (de los que caen en la caja de B) está a menos de tol de la superficie de B, o dentro de B."""
    lo, hi = [x - tol for x in mb["mn"]], [x + tol for x in mb["mx"]]
    cand = [v for v in ma["v"] if all(lo[k] <= v[k] <= hi[k] for k in range(3))]
    if not cand:
        return False
    clo = [min(v[k] for v in cand) - tol for k in range(3)]
    chi = [max(v[k] for v in cand) + tol for k in range(3)]
    tris = [t for t, (a, b) in zip(mb["t"], _cajas_tris(mb)) if all(a[k] <= chi[k] and b[k] >= clo[k] for k in range(3))]
    for p in _muestra(cand, 160):
        for t in tris:
            if _punto_tri(p, *t) <= tol:
                return True
    # metida en parte (patas en el cojín, brazo en la puerta) sí toca; del todo dentro (un asiento dentro de una carrocería maciza) no
    # cuenta como apoyo: así un asiento en el aire dentro del coche sigue saliendo como «flota»
    altos = [t for t, (a, b) in zip(mb["t"], _cajas_tris(mb)) if a[0] <= chi[0] and b[0] >= clo[0] and a[2] <= chi[2] and b[2] >= clo[2]]
    pts = _muestra(cand, 16)
    dentro = sum(1 for p in pts if _dentro(p, mb, altos))
    return dentro > 0 and (dentro < len(pts) or len(cand) < len(ma["v"]))


def _tocan_mallas(ma, mb, tol) -> bool:
    if any(ma["mn"][k] - tol > mb["mx"][k] or mb["mn"][k] - tol > ma["mx"][k] for k in range(3)):
        return False
    return _cerca(ma, mb, tol) or _cerca(mb, ma, tol)


def _altura_debajo(x, z, y0, m) -> float | None:
    """La superficie más alta de la malla m justo debajo de (x, y0, z), o None."""
    mejor = None
    for t, (a, b) in zip(m["t"], _cajas_tris(m)):
        if not (a[0] <= x <= b[0] and a[2] <= z <= b[2]) or a[1] > y0:
            continue
        (x1, y1, z1), (x2, y2, z2), (x3, y3, z3) = t
        den = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3)
        if abs(den) < 1e-12:
            continue
        l1 = ((z2 - z3) * (x - x3) + (x3 - x2) * (z - z3)) / den
        l2 = ((z3 - z1) * (x - x3) + (x1 - x3) * (z - z3)) / den
        l3 = 1 - l1 - l2
        if min(l1, l2, l3) < -1e-9:
            continue
        y = l1 * y1 + l2 * y2 + l3 * y3
        if y <= y0 + 1e-9 and (mejor is None or y > mejor):
            mejor = y
    return mejor


def _debajo(i, ms, y0, otros) -> tuple:
    """Lo que hay debajo de la pieza i (5 puntos de su base): (altura más alta encontrada, índice de la pieza) o (None, None)."""
    m = ms[i]
    x0, x1, z0, z1 = m["mn"][0], m["mx"][0], m["mn"][2], m["mx"][2]
    puntos = [((x0 + x1) / 2, (z0 + z1) / 2)] + [(x0 + (x1 - x0) * fx, z0 + (z1 - z0) * fz) for fx in (.25, .75) for fz in (.25, .75)]
    mejor, quien = None, None
    for j in otros:
        mj = ms[j]
        if mj["mn"][1] > y0 or mj["mx"][0] < x0 or mj["mn"][0] > x1 or mj["mx"][2] < z0 or mj["mn"][2] > z1:
            continue
        for x, z in puntos:
            y = _altura_debajo(x, z, y0, mj)
            if y is not None and (mejor is None or y > mejor):
                mejor, quien = y, j
    return mejor, quien


def es_vidrio(p) -> bool:
    return p["opacidad"] < 0.7 or bool(re.search(r"vidrio|cristal|parabrisas|luna\b|ventanilla|glass|windshield", _llano(p.get("nombre"))))


def _vidrio_cortado(g, x, cg, mx) -> bool:
    """¿La pieza x atraviesa el vidrio g de lado a lado? (vértices de x a los dos lados del vidrio, dentro de su superficie)."""
    k = min(range(3), key=lambda q: cg["h"][q])
    u, v = [q for q in range(3) if q != k]
    lados = [False, False]
    for p in mx["v"][:2000]:
        d = [p[q] - cg["c"][q] for q in range(3)]
        loc = [sum(d[q] * cg["e"][a][q] for q in range(3)) for a in range(3)]
        if abs(loc[u]) < cg["h"][u] * .8 and abs(loc[v]) < cg["h"][v] * .8:
            if loc[k] > cg["h"][k] + 0.005:
                lados[0] = True
            elif loc[k] < -cg["h"][k] - 0.005:
                lados[1] = True
            if all(lados):
                return True
    return False


def _mas_cerca(ms, g, otros, limite) -> tuple:
    """(distancia, [dx, dy, dz], índice) de lo más cercano a las piezas del grupo g, mirando hasta «limite» de distancia."""
    mejor = (None, None, None)
    for i in g:
        mi = ms[i]
        lo, hi = [x - limite for x in mi["mn"]], [x + limite for x in mi["mx"]]
        for j in otros:
            mj = ms[j]
            if any(lo[k] > mj["mx"][k] or mj["mn"][k] > hi[k] for k in range(3)):
                continue
            tris = [t for t, (a, b) in zip(mj["t"], _cajas_tris(mj)) if all(a[k] <= hi[k] and b[k] >= lo[k] for k in range(3))]
            for p in _muestra(mi["v"], 80):
                for t in tris:
                    d, q = _cercano_tri(p, *t)
                    if d <= limite and (mejor[0] is None or d < mejor[0]):
                        mejor = (d, [q[k] - p[k] for k in range(3)], j)
    return mejor


def _revisar_mallas(ps, cs, tam, piso, tol, arreglar, corregido, pendiente) -> bool:
    """Flotando (también dentro de otra pieza), hundido en el piso y vidrios que cortan. Devuelve True si movió algo."""
    if len(ps) > 160:
        return False
    ms = [_malla_mundo(p) for p in ps]
    n = len(ps)
    tol = max(2.2 * tol, 0.012)     # contacto: pequeños huecos de unos milímetros (o ~4 cm en un coche) no son «flotar»
    padre = list(range(n))

    def raiz(i):
        while padre[i] != i:
            padre[i] = padre[padre[i]]
            i = padre[i]
        return i
    for i in range(n):
        for j in range(i):
            if raiz(i) != raiz(j) and _tocan_mallas(ms[i], ms[j], tol):
                padre[raiz(i)] = raiz(j)
    grupos: dict = {}
    for i in range(n):
        grupos.setdefault(raiz(i), []).append(i)
    vol = lambda g: sum((ms[i]["mx"][0] - ms[i]["mn"][0]) * (ms[i]["mx"][1] - ms[i]["mn"][1]) * (ms[i]["mx"][2] - ms[i]["mn"][2]) for i in g)
    orden = sorted(grupos.values(), key=vol, reverse=True)
    movido = False
    for g in orden[1:]:
        base = min(ms[i]["mn"][1] for i in g)
        if base <= piso + tol * 2:
            continue                       # apoya en el suelo
        fuera = [j for j in range(n) if j not in g]
        y, quien = None, None
        for i in g:
            if ms[i]["mn"][1] <= base + tol * 3:    # las piezas de abajo del grupo
                yi, qi = _debajo(i, ms, ms[i]["mn"][1] + tol, fuera)
                if yi is not None and (y is None or yi > y):
                    y, quien = yi, qi
        hueco = base - (y if y is not None else piso)
        if hueco <= tol:
            continue                       # apoya en lo de debajo (se tocan por poco)
        nom = lambda j: "«%s»" % (ps[j]["nombre"] or "%s %d" % (ps[j]["forma"], j))
        sobre = nom(quien) if quien is not None else "el suelo"
        lado = _mas_cerca(ms, g, fuera, max(0.05, max(tam) * 0.06)) if arreglar and not movido else (None, None, None)
        if lado[0] is not None and lado[0] < hueco:
            # lo más cercano está al lado (un espejo junto a la puerta): se arrima a eso
            d, v, j = lado
            f = (d - tol * 0.5) / d if d > 0 else 0
            for i in g:
                c = ps[i]["centro"]
                ps[i] = dict(ps[i], centro=tuple(c[k] + v[k] * f for k in range(3)))
            corregido.append("%s: estaba suelta a %.0f cm de %s y se unió" % (_nombres(ps, g), d * 100, nom(j)))
            movido = True
        elif arreglar and not movido and hueco <= max(0.05, tam[1] * 0.35):
            for i in g:
                c = ps[i]["centro"]
                ps[i] = dict(ps[i], centro=(c[0], c[1] - hueco + tol * 0.5, c[2]))
            corregido.append("%s: flotaba a %.0f cm sobre %s y se apoyó" % (_nombres(ps, g), hueco * 100, sobre))
            movido = True
        elif not movido:
            pendiente.append("%s: flota%s a %.0f cm sobre %s, sin tocar nada" % (_nombres(ps, g), "" if len(g) == 1 else "n", hueco * 100, sobre))
    if movido:
        return True
    # hundido: una pieza que se mete mucho en un piso (una pieza ancha y plana que tiene debajo)
    for i in range(n):
        if es_vidrio(ps[i]):
            continue
        alto = ms[i]["mx"][1] - ms[i]["mn"][1]
        medio = (ms[i]["mn"][1] + ms[i]["mx"][1]) / 2
        planos = [j for j in range(n) if j != i and not es_vidrio(ps[j])
                  and (ms[j]["mx"][1] - ms[j]["mn"][1]) < 0.25 * min(ms[j]["mx"][0] - ms[j]["mn"][0], ms[j]["mx"][2] - ms[j]["mn"][2])
                  and ms[j]["mx"][1] < medio and (ms[j]["mx"][0] - ms[j]["mn"][0]) * (ms[j]["mx"][2] - ms[j]["mn"][2])
                  > 1.5 * (ms[i]["mx"][0] - ms[i]["mn"][0]) * (ms[i]["mx"][2] - ms[i]["mn"][2])]
        if not planos:
            continue
        y, quien = _debajo(i, ms, medio, planos)
        if y is None:
            continue
        hundido = y - ms[i]["mn"][1]
        if hundido > max(0.03, 0.3 * alto):
            nom = "«%s»" % (ps[quien]["nombre"] or "%s %d" % (ps[quien]["forma"], quien))
            if arreglar:
                c = ps[i]["centro"]
                ps[i] = dict(ps[i], centro=(c[0], c[1] + hundido, c[2]))
                corregido.append("%s: se metía %.0f cm en %s y se subió" % (_nombres(ps, [i]), hundido * 100, nom))
                return True
            pendiente.append("%s: se mete %.0f cm en %s" % (_nombres(ps, [i]), hundido * 100, nom))
    # vidrios que cortan lo de dentro (no cuenta la carrocería o el marco que lo rodea)
    grande = max(range(n), key=lambda i: vol([i]))
    for gi in range(n):
        if not es_vidrio(ps[gi]):
            continue
        for x in range(n):
            if x == gi or x == grande or es_vidrio(ps[x]):
                continue
            mg, mx_ = ms[gi], ms[x]
            if any(mg["mn"][k] > mx_["mx"][k] or mx_["mn"][k] > mg["mx"][k] for k in range(3)):
                continue
            if all(mx_["mn"][k] <= mg["mn"][k] + tol and mx_["mx"][k] >= mg["mx"][k] - tol for k in range(3)):
                continue    # lo rodea (marco)
            if _vidrio_cortado(ps[gi], x, cs[gi], mx_):
                pendiente.append("%s atraviesa el vidrio %s: muévela o achica el vidrio para que no la corte" % (_nombres(ps, [x]), _nombres(ps, [gi])))
    return False


# Medidas normales de cosas con nombre: (palabras, qué se mide, mínimo, máximo en metros)
MEDIDAS = [
    (r"silla|taburete|chair", "alto", .4, 1.6), (r"mesa|escritorio|table|desk", "alto", .3, 1.4), (r"banco|banca|bench", "alto", .3, 1.6),
    (r"coche|carro|auto|sedan|mustang|car\b|camaro|taxi", "largo", 2.5, 6.5), (r"camion|truck|autobus|bus\b", "largo", 4.5, 20), (r"moto\b|motocicleta|bicicleta|bici\b", "largo", 1.2, 2.8),
    (r"puerta|door", "alto", 1.7, 5), (r"farola|poste|lamp ?post", "alto", 2, 14), (r"arbol|pino|palmera|tree", "alto", 1, 40), (r"persona|personaje|human", "alto", .8, 2.3),
    (r"brasero|pebetero|antorcha|candelabro|hoguera|fogata", "alto", .2, 3.5),
    (r"casa|house", "alto", 2.3, 18), (r"botella|taza|vaso|lata|bottle", "alto", .04, .6), (r"semaforo", "alto", 1.5, 8), (r"barril", "alto", .4, 1.6), (r"cama\b|bed\b", "largo", 1.2, 2.6),
]
_NO_MEDIR = re.compile(r"juguete|miniatura|maqueta|gigante|llavero|toy|giant|casa (?:de )?(?:muneca|perro|pajaro)|caseta|casita|casa del arbol|parada|garaje|llave|letrero|cartel|senal|lavado|lavadero|taller")


def _llano(s) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower()


def medida_rara(nombre: str, tam) -> str | None:
    """Frase con el problema si el tamaño [x, y, z] no puede ser el de algo con ese nombre."""
    if max(tam) > 400:
        return "mide %.0f m: ¿está en centímetros?" % max(tam)
    if max(tam) < 0.02:
        return "mide menos de 2 cm: casi no se verá"
    n = _llano(nombre)
    if _NO_MEDIR.search(n):
        return None
    n = re.split(r"\b(?:de|del|con|para|of|with)\b", n)[0]     # lo que es: «teléfono de escritorio» es un teléfono
    # manda la palabra que sale primero: «brasero sobre poste» es un brasero, no un poste
    hallados = [(mt.start(), pal, que, lo, hi) for pal, que, lo, hi in MEDIDAS for mt in [re.search(r"\b(?:%s)(?:s|es)?\b" % pal, n)] if mt]
    if not hallados:
        return None
    _pos, _pal, que, lo, hi = min(hallados, key=lambda h: h[0])
    v = tam[1] if que == "alto" else max(tam[0], tam[2])
    # margen amplio: un objeto de juego puede ser algo más grande o más chico que el real sin estar mal
    if v < lo * 0.6 or v > hi * 1.6:
        return "mide %.2f m de %s y lo normal es entre %g y %g m" % (v, que, lo, hi)
    return None


def revisar(ps: list[dict], nombre: str = "", arreglar: bool = True, rondas: int = 4) -> dict:
    """Piezas sueltas, flotando o hundidas (también dentro de un coche o una casa), vidrios que cortan y medidas raras. Con arreglar, acerca las piezas que quedaron separadas por poco. No cambia lo que le pasan:
    devuelve {"piezas": lista nueva, "corregido": […], "pendiente": […]}."""
    ps = [dict(p) for p in ps]
    corregido, pendiente = [], []
    hueco = 0.0
    for ronda in range(rondas + 1):
        cs = [_caja_de(p) for p in ps]
        mn = [min(c["mn"][k] for c in cs) for k in range(3)]
        mx = [max(c["mx"][k] for c in cs) for k in range(3)]
        tam = [b - a for a, b in zip(mn, mx)]
        tol = max(0.004, max(tam) * 0.004)
        padre = list(range(len(ps)))

        def raiz(i):
            while padre[i] != i:
                padre[i] = padre[padre[i]]
                i = padre[i]
            return i
        for i in range(len(ps)):
            for j in range(i):
                if raiz(i) != raiz(j) and _se_tocan(cs[i], cs[j], tol):
                    padre[raiz(i)] = raiz(j)
        grupos: dict = {}
        for i in range(len(ps)):
            grupos.setdefault(raiz(i), []).append(i)
        def peso(g):
            return sum(cs[i]["h"][0] * cs[i]["h"][1] * cs[i]["h"][2] for i in g)
        orden = sorted(grupos.values(), key=peso, reverse=True)
        sueltos = [g for g in orden[1:] if min(cs[i]["mn"][1] for i in g) > mn[1] + tol * 2]   # lo que apoya en el suelo está bien
        movido = False
        hueco = max(0.03, max(tam) * 0.06)
        if arreglar and ronda < rondas:
            for g in sueltos:
                mejor = None
                for i in g:
                    for j in range(len(ps)):
                        if j in g:
                            continue
                        d = [(cs[j]["mn"][k] - cs[i]["mx"][k]) if cs[j]["mn"][k] > cs[i]["mx"][k] else (cs[j]["mx"][k] - cs[i]["mn"][k]) if cs[j]["mx"][k] < cs[i]["mn"][k] else 0.0 for k in range(3)]
                        ln = math.sqrt(sum(x * x for x in d))
                        if ln > 0 and (mejor is None or ln < mejor[0]):
                            mejor = (ln, d)
                if mejor and mejor[0] <= hueco:
                    f = (mejor[0] + tol * 0.5) / mejor[0]
                    for i in g:
                        ps[i] = dict(ps[i], centro=tuple(a + b * f for a, b in zip(ps[i]["centro"], mejor[1])))
                    corregido.append("%s: estaba suelta a %.1f cm y se unió" % (_nombres(ps, g), mejor[0] * 100))
                    movido = True
                    break       # cambia las distancias: se recalcula todo
        if not movido:
            # lo fino (y los avisos) con las mallas de verdad: flotando aunque esté dentro de otra pieza, hundido, vidrios que cortan
            pend: list = []
            if ronda < rondas and _revisar_mallas(ps, cs, tam, mn[1], tol, arreglar, corregido, pend):
                continue
            if ronda >= rondas or not len(ps) <= 160:
                for g in sueltos:
                    pend.append("%s: no toca%s ninguna otra pieza ni el suelo" % (_nombres(ps, g), "" if len(g) == 1 else "n"))
            pendiente.extend(pend)
            break
    r = medida_rara(nombre, tam)
    if r:
        pendiente.append("el modelo " + r)
    return {"piezas": ps, "corregido": corregido, "pendiente": pendiente}


def _nombres(ps, g) -> str:
    n = [ps[i]["nombre"] or "%s %d" % (ps[i]["forma"], i) for i in g[:3]]
    return "«" + "», «".join(n) + "»" + (" y %d más" % (len(g) - 3) if len(g) > 3 else "")


def imagenes_de(grupos: dict, propias: dict | None = None) -> dict:
    """Imágenes de las texturas que usan los grupos: las de la base de disco; las propias ({id: {color, normal, medio}}) las pasa quien llama
    (ya comprobado que la persona puede usarlas). Una textura que no está se queda en su color (sin romper)."""
    ids = {g["mat"][5][0] for g in grupos.values() if g["mat"][5]}
    if len(ids) > texturas.MAX_POR_MODELO:
        raise ErrorModelo("Usa como mucho %d texturas distintas en un modelo (lleva %d)." % (texturas.MAX_POR_MODELO, len(ids)))
    out = {}
    for tid in ids:
        if texturas.es_base(tid):
            c, n = texturas.archivos_base(tid)
            info = texturas.base()[tid]
            try:
                out[tid] = {"color": c.read_bytes(), "normal": n.read_bytes() if n else None, "rugosidad": float(info.get("rugosidad", 0.8)), "medio": info.get("color_medio")}
            except OSError:
                continue
        elif propias and tid in propias:
            out[tid] = propias[tid]
    for g in grupos.values():   # color para la miniatura: el medio de la imagen por el tinte
        kt = g["mat"][5]
        if kt and kt[0] in out:
            m = _color(out[kt[0]].get("medio") or "#999999")
            t = _color(kt[4]) if kt[4] else (255, 255, 255)
            g["medio"] = tuple(round(a * b / 255) for a, b in zip(m, t))
    return out


def generar(piezas, nombre: str = "Modelo", arreglar: bool = False, propias: dict | None = None) -> tuple[bytes, str | None, dict]:
    """Valida, revisa, construye y devuelve (glb, miniatura, resumen). resumen["piezas_json"] son las piezas normalizadas (para guardarlas).
    propias: imágenes de las texturas subidas por la persona que usa el modelo (ver imagenes_de)."""
    rev = revisar(validar(piezas), nombre, arreglar)
    ps, _tri, bajado = aligerar(rev["piezas"])
    desp: list = []
    grupos = construir(ps, desp, nombre)
    datos = glb(grupos, nombre, imagenes_de(grupos, propias))
    todos = [v for g in grupos.values() for v in g["v"]]
    tam = [round(max(v[k] for v in todos) - min(v[k] for v in todos), 3) for k in range(3)]
    return datos, miniatura(grupos), {"piezas": len(ps), "materiales": len(grupos), "triangulos": sum(len(g["t"]) for g in grupos.values()),
                                      "tamano_m": tam, "bytes": len(datos), "detalle_reducido": bajado,
                                      "revision": {"corregido": rev["corregido"], "pendiente": rev["pendiente"]}, "piezas_json": a_json(ps, desp)}


def preparar(piezas, nombre: str = "Modelo", estilo: str | None = None, detalle: str | None = None) -> dict:
    """Lo mismo sin generar archivos, para el creador: piezas limpias, con estilo, revisadas y aligeradas."""
    if estilo or detalle:
        piezas = aplicar_estilo(piezas, estilo or "caricatura", detalle)
    rev = revisar(validar(piezas), nombre, estilo is not None)
    ps, tri, bajado = aligerar(rev["piezas"])
    return {"piezas": a_json(ps), "triangulos": tri, "detalle_reducido": bajado, "revision": {"corregido": rev["corregido"], "pendiente": rev["pendiente"]},
            "resumen": frase(rev, len(ps))}


def frase(rev: dict, n: int) -> str:
    t = "Revisión: %d piezas" % n
    if rev["corregido"]:
        t += ". Corregido: " + "; ".join(rev["corregido"][:5])
    if rev["pendiente"]:
        t += ". Queda por mirar: " + "; ".join(rev["pendiente"][:5])
    elif not rev["corregido"]:
        t += ". Todo bien"
    return t + "."
