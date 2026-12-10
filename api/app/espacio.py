"""Medidas exactas y revisor del mapa: se calcula aquí, en el servidor, para que el asistente no tenga que adivinar (ni gaste llamadas).

Cada objeto es una «huella» (polígono convexo en planta, ya girado y escalado) y un tramo de alturas [y0, y1]. Para objetos girados solo
alrededor de Y, que son casi todos, es exacto; si además están inclinados, se usa la caja que los envuelve.

El terreno se lee de terreno/hm-<mapa> (mismo formato e interpolación que OOTerreno.alturaEn). Lo que está dentro del mapa base de las
plantillas antiguas no se conoce aquí (vive en el editor): en esos mapas el revisor avisa de lo que parece flotar, pero no lo mueve.
"""
import base64
import json
import math
import re
import struct

from . import db, modelos, plataforma
from .modelos import _llano

TOL = 0.05
AREA_MIN = 0.05         # m²: menos que esto no es un recinto
HUECO_PARED = 0.6       # m: dos paredes a menos de esto sin unirse dejan un recinto abierto (más es un paso a propósito)
RONDAS = 3
MAX_AVISOS = 30


# ───────────── tamaño y huella ─────────────

def _n(v, d=0.0) -> float:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else d


def base_tipo(t) -> str:
    return str(t or "").split(":")[0]


def medidas(tipo: str, d: dict) -> tuple[float, float, float]:
    """Tamaño [x, y, z] sin girar. Los objetos paramétricos mal guardados (1 cm) usan el del catálogo."""
    s = [_n(d.get(k)) for k in ("sx", "sy", "sz")]
    if min(s) <= 0.011 and str(tipo).startswith(("proc:", "kit:")):
        it = plataforma.item_catalogo(str(tipo))
        c = (it or {}).get("datos") or {}
        s = [max(a, _n(c.get(k))) for a, k in zip(s, ("sx", "sy", "sz"))]
    return tuple(max(0.01, x) for x in s)


def _envolvente(P):
    P = sorted(set((round(x, 6), round(z, 6)) for x, z in P))
    if len(P) < 3:
        return P

    def mitad(Q):
        h = []
        for p in Q:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 1e-12:
                h.pop()
            h.append(p)
        return h
    return mitad(P)[:-1] + mitad(P[::-1])[:-1]


def _girar(x, z, grados):
    a = math.radians(grados)
    c, s = math.cos(a), math.sin(a)
    return x * c + z * s, -x * s + z * c


def deformacion(d: dict) -> list | None:
    """«deformar caja»: 8 desplazamientos [dx, dy, dz] (m, ejes propios del objeto) de las esquinas, índice = x + 2·y + 4·z (0 = lado
    menor, 1 = mayor). Lo mismo que `deformar` del motor (nucleo/src/operaciones) y `OODeformar` del editor."""
    v = d.get("deformar")
    if not isinstance(v, list) or len(v) != 8:
        return None
    try:
        q = [[float(c) for c in e] for e in v]
    except (TypeError, ValueError):
        return None
    if any(len(e) != 3 or not all(math.isfinite(c) for c in e) for e in q) or not any(abs(c) > 1e-6 for e in q for c in e):
        return None
    return q


def esquinas(tipo: str, d: dict) -> list[tuple[float, float, float]]:
    """Las 8 esquinas de la caja del objeto en el mundo (con su inclinación y su deformación), índice = x + 2·y + 4·z (0 = lado menor):
    las mismas que `geo::esquinas` del motor y las que mueve `deformar`."""
    x, y, z = _n(d.get("x")), _n(d.get("y")), _n(d.get("z"))
    sx, sy, sz = medidas(tipo, d)
    ax, ay, az = math.radians(_n(d.get("incX"))), math.radians(_n(d.get("giroY"))), math.radians(_n(d.get("incZ")))
    defo = deformacion(d)
    centro = d.get("origen") == "centro"
    out = []
    for k in range(8):
        i, j, kk = (1 if k & 1 else -1), (1 if k & 2 else -1), (1 if k & 4 else -1)
        px, py, pz = i * sx / 2, j * sy / 2 + (0 if centro else sy / 2), kk * sz / 2     # gira sobre su punto de apoyo
        if defo:
            px, py, pz = px + defo[k][0], py + defo[k][1], pz + defo[k][2]
        # mismo orden que el editor (YXZ)
        px, py = px * math.cos(az) - py * math.sin(az), px * math.sin(az) + py * math.cos(az)
        py, pz = py * math.cos(ax) - pz * math.sin(ax), py * math.sin(ax) + pz * math.cos(ax)
        px, pz = px * math.cos(ay) + pz * math.sin(ay), -px * math.sin(ay) + pz * math.cos(ay)
        out.append((x + px, y + py, z + pz))
    return out


def objeto(id_: str, doc: dict) -> dict | None:
    """Documento del mapa → objeto medido, o None si no ocupa sitio (notas, huecos, vegetación pintada…)."""
    tipo, d = str(doc.get("tipo") or ""), doc.get("datos") or {}
    b = base_tipo(tipo)
    if b in ("nota", "hueco", "puerta", "ventana", "trampilla", "vegetacion", "cota") or isinstance(d.get("plantas"), list):
        return None
    x, y, z = _n(d.get("x")), _n(d.get("y")), _n(d.get("z"))
    sx, sy, sz = medidas(tipo, d)
    g, gx, gz = _n(d.get("giroY")), _n(d.get("incX")), _n(d.get("incZ"))
    props = doc.get("props") or {}
    o = {"id": id_, "tipo": tipo, "base": b, "nombre": props.get("nombre") or "", "subtipo": d.get("subtipo"), "x": x, "y": y, "z": z, "giro": g, "tam": (sx, sy, sz),
         "ia": bool(props.get("ia")), "libre": bool(props.get("libre")), "soporte": d.get("soporte"), "origen": d.get("origen"), "inclinado": bool(gx or gz)}
    puntos = d.get("puntos")
    if isinstance(puntos, list) and len(puntos) >= 3 and b in ("fundacion", "habitacion", "techo", "suelo"):
        try:
            P = [(float(p[0]), float(p[1])) if isinstance(p, (list, tuple)) else (float(p["x"]), float(p["z"])) for p in puntos]
        except (TypeError, ValueError, KeyError, IndexError):
            return None
        P = puntos_mundo(d, P)
        o["contorno"] = P
        o["huella"] = _envolvente(P)
        o["y0"], o["y1"] = y, y + (sy if sy > 0.011 else 0.2)
        if b == "habitacion" and abs(_area(P)) < AREA_MIN:
            # puntos repetidos o en línea: el revisor avisa («area_cero») en vez de olvidarla
            o["area_cero"] = True
            o["huella"] = [(x + a, z + c) for a, c in ((-0.05, -0.05), (0.05, -0.05), (0.05, 0.05), (-0.05, 0.05))]
            return o
        return o if len(o["huella"]) >= 3 else None
    cy = y if d.get("origen") == "centro" else y + sy / 2
    defo = deformacion(d)
    if defo:
        o["deformado"] = True
    if gx or gz or defo:
        pts = esquinas(tipo, d)
        o["huella"] = _envolvente([(p[0], p[2]) for p in pts])
        o["y0"], o["y1"] = min(p[1] for p in pts), max(p[1] for p in pts)
    else:
        o["huella"] = [(x + a, z + c) for a, c in (_girar(i * sx / 2, j * sz / 2, g) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)))]
        if _area(o["huella"]) < 0:
            o["huella"].reverse()
        o["y0"], o["y1"] = cy - sy / 2, cy + sy / 2
    return o if len(o["huella"]) >= 3 else None


def puntos_mundo(d: dict, P: list) -> list:
    """Puntos locales de un suelo, techo o plataforma → mundo. Misma cuenta que `geo::locales` + `geo::a_mundo` del motor: una plataforma
    con forma 'poligono' escala sus puntos a su caja (sx, sz); después gira con giroY y se mueve a (x, z)."""
    if d.get("forma") == "poligono" and len(P) >= 3:
        x0, x1 = min(p[0] for p in P), max(p[0] for p in P)
        z0, z1 = min(p[1] for p in P), max(p[1] for p in P)
        kx = _n(d.get("sx"), x1 - x0) / ((x1 - x0) or 1)
        kz = _n(d.get("sz"), z1 - z0) / ((z1 - z0) or 1)
        P = [(a * kx, b * kz) for a, b in P]
    x, z, g = _n(d.get("x")), _n(d.get("z")), math.radians(_n(d.get("giroY")))
    c, s_ = math.cos(g), math.sin(g)
    return [(x + a * c + b * s_, z - a * s_ + b * c) for a, b in P]


def _area(P):
    return sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P))) / 2


def dentro(x, z, P) -> bool:
    r = False
    for i in range(len(P)):
        (x1, z1), (x2, z2) = P[i], P[i - 1]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            r = not r
    return r


def _seg(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dz * dz
    u = 0 if L < 1e-12 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L))
    q = (a[0] + dx * u, a[1] + dz * u)
    return math.hypot(p[0] - q[0], p[1] - q[1])


def penetracion(A, B) -> float:
    """Cuánto se meten dos polígonos convexos uno en otro (m); ≤ 0 si no se tocan."""
    menor = math.inf
    for P in (A, B):
        for i in range(len(P)):
            ex, ez = P[(i + 1) % len(P)][0] - P[i][0], P[(i + 1) % len(P)][1] - P[i][1]
            ln = math.hypot(ex, ez)
            if ln < 1e-9:
                continue
            nx, nz = ez / ln, -ex / ln
            pa, pb = [p[0] * nx + p[1] * nz for p in A], [p[0] * nx + p[1] * nz for p in B]
            menor = min(menor, min(max(pa), max(pb)) - max(min(pa), min(pb)))
            if menor <= 0:
                return menor
    return menor


def distancia_planta(A, B) -> float:
    if penetracion(A, B) > 0:
        return 0.0
    m = math.inf
    for P, Q in ((A, B), (B, A)):
        for p in P:
            for i in range(len(Q)):
                m = min(m, _seg(p, Q[i], Q[(i + 1) % len(Q)]))
    return m


# ───────────── el mapa: terreno, límites y objetos ─────────────

class Mapa:
    def __init__(self, mapa: str, cambios: dict, terreno: dict, mapas: dict, assets: dict | None = None, fichas: dict | None = None):
        self.mapa = mapa
        # ficha de los modelos importados ({doc del asset en el mapa: {uso, categoria, subcategoria}} de la biblioteca), para clasificar por tipo
        self.fichas = {k: v for k, v in (fichas or {}).items() if isinstance(v, dict)}
        self.docs = {(d.get("id_objeto") or k): (k, d) for k, d in cambios.items() if plataforma._es_objeto(d, mapa)}
        # nombre de los modelos importados («modelo:<doc>» → el nombre del asset, no su id)
        self.assets = {k: str(a.get("nombre") or "") for k, a in (assets or {}).items() if isinstance(a, dict) and a.get("nombre")}
        self.objetos = {}
        for i, (_, d) in self.docs.items():
            o = objeto(i, d)
            if o:
                self.objetos[i] = o
                self.poner_asset(o)
        m = mapas.get(mapa) or {}
        self.suelo = (_n(m.get("ancho")), _n(m.get("largo"))) if m.get("ancho") and m.get("largo") else None   # centrado en 0,0
        self.pendiente = bool(terreno.get("gen-" + mapa)) or bool(m.get("generar") and not m.get("generado"))
        self.t = None
        t = terreno.get("hm-" + mapa)
        if t:
            try:
                crudo = base64.b64decode(t.get("alturas") or "")
                nx, nz = int(t["nx"]), int(t["nz"])
                if len(crudo) >= nx * nz * 2 and nx > 1 and nz > 1 and _n(t.get("paso")) > 0:
                    self.t = {"x0": _n(t["x0"]), "z0": _n(t["z0"]), "paso": _n(t["paso"]), "nx": nx, "nz": nz, "a": struct.unpack("<%dh" % (nx * nz), crudo[:nx * nz * 2]), "agua": t.get("agua")}
            except (KeyError, ValueError, TypeError, struct.error):
                self.t = None

    def poner_asset(self, o: dict) -> None:
        if o["tipo"].startswith("modelo:") and self.assets.get(o["tipo"][7:]):
            o["asset"] = self.assets[o["tipo"][7:]]

    def nombre_doc(self, i: str) -> str:
        """Nombre de cualquier objeto del mapa, también de los que no ocupan sitio (puertas, ventanas, vegetación)."""
        if i in self.objetos:
            return nombre(self.objetos[i])
        d = self.docs[i][1]
        t = str(d.get("tipo") or "")
        return nombre({"nombre": (d.get("props") or {}).get("nombre") or "", "tipo": t, "subtipo": (d.get("datos") or {}).get("subtipo"),
                       "asset": self.assets.get(t[7:]) if t.startswith("modelo:") else None})

    @property
    def conocido(self) -> bool:
        """Si se sabe todo lo que hay debajo (mapas en blanco). En las plantillas antiguas hay piezas que solo conoce el editor."""
        return self.suelo is not None

    def en_base(self, x, z) -> bool:
        return bool(self.suelo) and abs(x) <= self.suelo[0] / 2 and abs(z) <= self.suelo[1] / 2

    def altura(self, x: float, z: float) -> float:
        t = self.t
        h = 0.0
        if t:
            fi, fj = (x - t["x0"]) / t["paso"], (z - t["z0"]) / t["paso"]
            i, j = max(0, min(t["nx"] - 2, math.floor(fi))), max(0, min(t["nz"] - 2, math.floor(fj)))
            u, v = min(1, max(0, fi - i)), min(1, max(0, fj - j))
            a, nx = t["a"], t["nx"]
            h = ((a[j * nx + i] * (1 - u) + a[j * nx + i + 1] * u) * (1 - v) + (a[(j + 1) * nx + i] * (1 - u) + a[(j + 1) * nx + i + 1] * u) * v) / 100
        return max(0.0, h) if self.en_base(x, z) else h

    def fuera(self, x, z) -> bool:
        if self.t:
            t = self.t
            return not (t["x0"] <= x <= t["x0"] + (t["nx"] - 1) * t["paso"] and t["z0"] <= z <= t["z0"] + (t["nz"] - 1) * t["paso"])
        if self.suelo and not self.pendiente:
            return not (abs(x) <= self.suelo[0] / 2 + 0.01 and abs(z) <= self.suelo[1] / 2 + 0.01)
        return False

    def apoyo(self, o, sin=()) -> tuple[float, str]:
        """La superficie más alta en la que puede descansar el objeto y qué es."""
        x, z = _centro(o)
        mejor = (self.altura(x, z), "el suelo")
        for p in self.objetos.values():
            if p["id"] == o["id"] or p["id"] in sin or p["base"] in NO_APOYA or _LIGERO.search(_etq(p)) or NO_SOSTIENE.search(_etq(p)):
                continue
            # la cara de arriba tiene que quedar por debajo de casi todo el objeto
            if p["y1"] > o["y0"] + max(TOL, 0.3 * (o["y1"] - o["y0"])):
                continue
            if p["y1"] > mejor[0] and dentro(x, z, p.get("contorno") or p["huella"]):
                mejor = (p["y1"], "«%s»" % nombre(p))
        return mejor


async def cargar(pid, mapa: str, frescos: dict | None = None) -> Mapa:
    """frescos = {id: documento} que el editor tiene y quizá aún no guardó (None = borrado)."""
    async with db.pool.acquire() as con:
        c, t, m, a = [await plataforma.leer_col(con, pid, k) for k in ("cambios", "terreno", "mapas", "assets")]
        bib = {k: str(d["biblioteca"]) for k, d in a.items() if isinstance(d, dict) and d.get("biblioteca")}
        fichas: dict = {}
        if bib:
            filas = await con.fetch("SELECT id::text AS id, categoria, subcategoria, uso FROM biblioteca_assets WHERE id::text = ANY($1::text[])",
                                    list(set(bib.values())))
            por_id = {f["id"]: dict(f) for f in filas}
            fichas = {k: por_id[b] for k, b in bib.items() if b in por_id}
    for k, d in (frescos or {}).items():
        c = {a: b for a, b in c.items() if not (isinstance(b, dict) and (b.get("id_objeto") or a) == k)}
        if isinstance(d, dict):
            c[k] = dict(d, mapa=mapa, accion="agregar", id_objeto=k)
    return Mapa(mapa, c, t, m, a, fichas)


def _centro(o):
    if o.get("contorno"):
        P = o["huella"]
        return sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)
    return o["x"], o["z"]


def nombre(o) -> str:
    if o["nombre"]:
        return o["nombre"]
    if o.get("asset"):
        return o["asset"]
    it = next((i for i in plataforma.catalogo()["items"] if i["tipo"] == o["tipo"] and o["subtipo"] and (i.get("datos") or {}).get("subtipo") == o["subtipo"]), None) \
        or plataforma.item_catalogo(o["tipo"])
    return it["nombre"] if it else o["tipo"].split(":")[-1].replace("_", " ")


def _etq(o) -> str:
    return _llano(o["tipo"].split(":")[-1] + " " + nombre(o) + " " + o["base"]).replace("_", " ")


# ───────────── objetos de juego en laderas (informe de Unity del 2026-12-10, punto 8) ─────────────
# Mismas palabras que `nucleo/src/juego.rs` (rol del objeto al exportar): si añades una, añádela allí.

ENEMIGOS = {"zombi", "zombie", "esqueleto", "caballero", "hechicero", "brujo", "bruja", "arquero", "guardia", "orco", "goblin", "trasgo",
            "arana", "murcielago", "fantasma", "espectro", "liche", "lich", "vampiro", "lobo", "rata", "demonio", "golem", "necrofago",
            "soldado", "bandido", "monstruo", "enemigo", "prisionero", "momia", "gul"}
LADERA_MAX = 40.0       # grados: más empinado no se sube caminando (el aviso del exportador usa lo mismo)
CAMINABLE = 35.0        # grados: dónde se deja un objeto al bajarlo


def rol_juego(o) -> str | None:
    """llave, cofre, jefe, enemigo, objetivo o utilizable; None si no parece de juego (por su tipo y su nombre, palabra a palabra)."""
    t = o["tipo"]
    if base_tipo(t) in ("puerta", "ventana", "muro") or "puerta" in t:
        return None
    if base_tipo(t) == "utilizable":
        return "utilizable"
    w = set(re.split(r"[^a-z0-9]+", _llano(nombre(o) + " " + t.split(":")[-1] + " " + str(o.get("asset") or ""))))
    if "puerta" in w or "porton" in w:
        return None
    if "llave" in w:
        return "llave"
    if w & {"cofre", "tesoro", "arcon"}:
        return "cofre"
    if "jefe" in w:
        return "jefe"
    if w & ENEMIGOS:
        return "enemigo"
    if w & {"corona", "portal", "salida", "objetivo"}:
        return "objetivo"
    return None


def pendiente(m: Mapa, x: float, z: float) -> float:
    """Pendiente del terreno en grados en (x, z) (diferencias centradas con el paso de la grilla)."""
    if not m.t:
        return 0.0
    d = m.t["paso"]
    gx = (m.altura(x + d, z) - m.altura(x - d, z)) / (2 * d)
    gz = (m.altura(x, z + d) - m.altura(x, z - d)) / (2 * d)
    return math.degrees(math.atan(math.hypot(gx, gz)))


def punto_caminable(m: Mapa, x: float, z: float, sin=(), radio: float = 40.0) -> dict | None:
    """El punto más cercano a (x, z) donde se puede dejar un objeto de juego: terreno con pendiente ≤ CAMINABLE (también a 1 m
    alrededor, para no quedar en un saliente), dentro del mapa, fuera del agua y sin otro objeto encima. None si no hay en el radio."""
    if not m.t:
        return None
    paso = max(0.5, min(1.0, m.t["paso"] / 2))
    tapan = [o for o in m.objetos.values() if o["id"] not in sin and o["base"] not in ("luz", "habitacion", "techo") and not _LIGERO.search(_etq(o))]
    agua = m.t["agua"] if isinstance(m.t["agua"], (int, float)) else None
    r = paso
    while r <= radio:
        n = max(8, int(2 * math.pi * r / paso))
        mejor = None
        for k in range(n):
            a = 2 * math.pi * k / n
            px, pz = x + r * math.cos(a), z + r * math.sin(a)
            if m.fuera(px, pz):
                continue
            h = m.altura(px, pz)
            if agua is not None and h < agua and not m.en_base(px, pz):
                continue
            g = pendiente(m, px, pz)
            if g > CAMINABLE or any(pendiente(m, px + dx, pz + dz) > LADERA_MAX for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                continue
            if any(o["y0"] < h + 2 and o["y1"] > h + 0.1 and dentro(px, pz, o.get("contorno") or o["huella"]) for o in tapan):
                continue
            # a igual distancia, el más llano y después el más bajo (lo alto de un acantilado no suele alcanzarse)
            if mejor is None or (round(g / 5), h) < (round(mejor["pendiente"] / 5), mejor["y"]):
                mejor = {"x": round(px, 2), "z": round(pz, 2), "y": round(h, 3), "pendiente": round(g, 1), "distancia": round(r, 1)}
        if mejor:
            return mejor
        r += paso
    return None


def en_ladera(m: Mapa, o: dict) -> dict | None:
    """Si un objeto de juego (llave, cofre, enemigo…) está apoyado en el terreno con más de LADERA_MAX grados: su pendiente y el punto
    caminable más cercano."""
    if not m.t or o["libre"] or not rol_juego(o):
        return None
    x, z = _centro(o)
    if abs(o["y0"] - m.altura(x, z)) > 0.6 or m.apoyo(o)[1] != "el suelo":
        return None
    g = pendiente(m, x, z)
    if g <= LADERA_MAX:
        return None
    return {"pendiente": round(g, 1), "caminable": punto_caminable(m, x, z, (o["id"],))}


# ───────────── escaleras que no llegan al piso de arriba (informe de Unity del 2026-12-10, punto 9) ─────────────

def pisos_llegada(m: Mapa, sin: str | None = None) -> list[dict]:
    """Pisos a los que puede llegar una escalera, con la cara de arriba donde se pisa. Gemela de `pisosLlegada` (escalera_nueva.ts)."""
    out = []
    for o in m.objetos.values():
        if o["id"] == sin or o["base"] not in ("habitacion", "fundacion", "techo", "balcon"):
            continue
        d = m.docs[o["id"]][1].get("datos") or {}
        if o["base"] == "techo" and d.get("forma") not in (None, "", "plano"):
            continue
        y = _n(d.get("y"))
        if o["base"] == "fundacion":
            y += max(0.0, _n(d.get("elevacion")))
        elif o["base"] == "habitacion":
            y += 0.012 + _n(d.get("elevacion")) + (_n(d.get("grosor"), 0.03) if d.get("grosor") is not None else 0.03)
        else:
            y += _n(d.get("grosor"), 0.15 if o["base"] == "techo" else 0.2) or (0.15 if o["base"] == "techo" else 0.2)
        out.append({"id": o["id"], "pts": [list(p) for p in (o.get("contorno") or o["huella"])], "y": y, "nombre": nombre(o)})
    return out


def llegada_escalera(m: Mapa, o: dict) -> dict | None:
    """Si una escalera nueva (v 2) no llega al piso de arriba: el hueco, el desnivel y los datos arreglados (escalera_plan.llegada)."""
    from . import escalera_plan as ep
    d = m.docs[o["id"]][1].get("datos") or {}
    if o["base"] != "escalera" or _n(d.get("v")) != 2:
        return None
    pisos = pisos_llegada(m, o["id"])
    r = ep.llegada(dict(d), pisos)
    if r:
        r["piso"] = next((p["nombre"] for p in pisos if p["id"] == r["id"]), "el piso de arriba")
    return r


# ───────────── pasos estrechos delante de las puertas (informe de Unity del 2026-12-10: candelabro delante de la Puerta 7) ─────────────
# Gemela en planta de `estrechos` (construccion/revisor_obra.ts, que usa la colisión de Caminar): a cada lado de la puerta, cada 5 cm a
# lo ancho, se avanza hasta 1,2 m (o hasta la pared de enfrente); la franja libre que pasa por la puerta es el paso.

PASO_MIN = 0.8
ARQUITECTURA = {"muro", "edificio", "kit", "habitacion", "fundacion", "techo", "escalera", "rampa", "balcon", "baranda"}
_PISOS = {"habitacion", "fundacion", "techo", "suelo", "calle"}


def pasos_estrechos(m: Mapa, ids: set | None = None) -> list[dict]:
    out = []
    for i, (_k, d) in m.docs.items():
        b = base_tipo(d.get("tipo"))
        dd = d.get("datos") or {}
        if b not in ("puerta", "hueco") or dd.get("muro") is None:
            continue
        w, h = max(0.3, _n(dd.get("sx"), 0.9) or 0.9), _n(dd.get("sy"), 2.1) or 2.1
        base = _n(dd.get("y")) + (_n(dd.get("alfeizar")) if b == "hueco" else 0)
        if h < 1.6:
            continue
        g = math.radians(_n(dd.get("giroY")))
        n, u = (math.sin(g), math.cos(g)), (math.cos(g), -math.sin(g))
        x, z, grosor = _n(dd.get("x")), _n(dd.get("z")), max(0.1, _n(dd.get("sz"), 0.2) or 0.2)
        r_ = w / 2 + 2.0      # solo lo que está cerca de la puerta (si no, un castillo tardaría segundos)
        tapan = [o for o in m.objetos.values() if o["base"] not in _PISOS and o["base"] != "luz" and o["y0"] < base + 1.7 and o["y1"] > base + 0.1
                 and min(p[0] for p in o["huella"]) < x + r_ and max(p[0] for p in o["huella"]) > x - r_
                 and min(p[1] for p in o["huella"]) < z + r_ and max(p[1] for p in o["huella"]) > z - r_ and not _LIGERO.search(_etq(o))]
        if not any(o["base"] not in ARQUITECTURA for o in tapan):
            continue
        peor = None
        for lado in (-1, 1):
            off = grosor / 2 + 0.03

            def quien(du, t):
                px, pz = x + u[0] * du + n[0] * lado * (off + t), z + u[1] * du + n[1] * lado * (off + t)
                return next((o for o in tapan if dentro(px, pz, o.get("contorno") or o["huella"])), None)

            L = 1.2
            for k in range(0, 25):
                o = quien(0, k * 0.05)
                if o and o["base"] in ARQUITECTURA:
                    L = min(L, k * 0.05 - 0.05)
                    break
            if L < 0.3:
                continue
            paso, ext = 0.05, w / 2 + 0.6
            nn = round(2 * ext / paso)
            libre, quienes = [], []
            for j in range(nn + 1):
                du = -ext + j * paso
                hit = None
                for k in range(0, int(L / 0.05) + 1):
                    hit = quien(du, k * 0.05)
                    if hit:
                        break
                libre.append(hit is None)
                quienes.append(hit["id"] if hit else None)
            # lo más estrecho entre el ancho de la franja y el trozo de puerta por el que entra (el marco es el límite)
            i0, i1 = round((ext - w / 2) / paso), round((ext + w / 2) / paso)
            mejor = (0.0, -1, -1)
            j = 0
            while j <= nn:
                if not libre[j]:
                    j += 1
                    continue
                e_ = j
                while e_ + 1 <= nn and libre[e_ + 1]:
                    e_ += 1
                ancho = min(e_ - j + 1, min(e_, i1) - max(j, i0)) * paso
                if ancho > mejor[0]:
                    mejor = (ancho, j, e_)
                j = e_ + 1
            if mejor[0] < 0.1:
                mejor = (0.0, -1, -1)
            bordes = quienes[i0:i1 + 1] if mejor[1] < 0 else [quienes[mejor[1] - 1] if mejor[1] > 0 else None, quienes[mejor[2] + 1] if mejor[2] < nn else None]
            culpables = list(dict.fromkeys(k for k in bordes if k and m.objetos[k]["base"] not in ARQUITECTURA))
            if not culpables or mejor[0] >= min(PASO_MIN, w - 0.05):
                continue
            if peor is None or mejor[0] < peor[0]:
                peor = (mejor[0], culpables)
        if not peor or (ids is not None and i not in ids and not set(peor[1]) & ids):
            continue
        nd = m.nombre_doc(i)
        nombres = " y ".join("«%s»" % nombre(m.objetos[k]) for k in peor[1])
        texto = ("%s tapa «%s»: no se puede pasar" % (nombres, nd) if peor[0] < 0.3 else
                 "Delante de «%s» queda un paso de %d cm (mínimo %d): lo estrecha %s" % (nd, round(peor[0] * 100), PASO_MIN * 100, nombres))
        out.append({"clase": "paso_estrecho", "id": peor[1][0], "con": i, "ancho": round(peor[0], 2), "texto": texto})
    return out


# ───────────── medidas para el asistente ─────────────

def _r(v):
    return round(v, 3)


def limites(m: Mapa) -> dict | None:
    """Caja de lo construido por los bordes de cada objeto (en m, redondeado), o None si no hay nada con medidas."""
    ps = [p for o in m.objetos.values() for p in (o.get("contorno") or o["huella"])]
    if not ps:
        return None
    ys = [v for o in m.objetos.values() for v in (o["y0"], o["y1"])]
    return {"x": [_r(min(p[0] for p in ps)), _r(max(p[0] for p in ps))], "z": [_r(min(p[1] for p in ps)), _r(max(p[1] for p in ps))],
            "y": [_r(min(ys)), _r(max(ys))]}


def ficha(m: Mapa, o: dict) -> dict:
    xs, zs = [p[0] for p in o["huella"]], [p[1] for p in o["huella"]]
    x, z = _centro(o)
    ap, que = m.apoyo(o)
    return {"id": o["id"], "nombre": nombre(o), "tipo": o["tipo"], "centro": [_r(x), _r((o["y0"] + o["y1"]) / 2), _r(z)], "giro": _r(o["giro"]),
            "tamano_propio_m": [_r(a) for a in o["tam"]],
            "caja_m": {"desde": [_r(min(xs)), _r(o["y0"]), _r(min(zs))], "hasta": [_r(max(xs)), _r(o["y1"]), _r(max(zs))]},
            "tamano_ocupado_m": [_r(max(xs) - min(xs)), _r(o["y1"] - o["y0"]), _r(max(zs) - min(zs))],
            "esquinas_xz": [[_r(a), _r(b)] for a, b in o["huella"]], "altura_del_suelo": _r(m.altura(x, z)), "apoya_en": que, "separacion_del_apoyo_m": _r(o["y0"] - ap)}


def medir(m: Mapa, ids: list[str]) -> dict:
    no = [i for i in ids if i not in m.objetos]
    return {"objetos": [ficha(m, m.objetos[i]) for i in ids if i in m.objetos], "no_encontrados": no}


def distancia(a: dict, b: dict) -> dict:
    (ax, az), (bx, bz) = _centro(a), _centro(b)
    ay, by = (a["y0"] + a["y1"]) / 2, (b["y0"] + b["y1"]) / 2
    h = distancia_planta(a["huella"], b["huella"])
    v = max(0.0, a["y0"] - b["y1"], b["y0"] - a["y1"])
    r = {"centro_a_centro_m": _r(math.dist((ax, ay, az), (bx, by, bz))), "centro_a_centro_en_planta_m": _r(math.hypot(ax - bx, az - bz)),
         "borde_a_borde_m": _r(math.hypot(h, v)), "borde_a_borde_en_planta_m": _r(h), "separacion_vertical_m": _r(v)}
    if h == 0 and v == 0:
        r["se_meten_m"] = _r(min(penetracion(a["huella"], b["huella"]), min(a["y1"], b["y1"]) - max(a["y0"], b["y0"])))
    return r


def distancias(m: Mapa, pares: list, cerca_de: str | None = None, limite: int = 10) -> dict:
    out, no = [], []
    for p in (pares or [])[:200]:
        if not isinstance(p, (list, tuple)) or len(p) != 2:
            raise plataforma.error("Cada par son dos ids: [a, b].")
        a, b = str(p[0]), str(p[1])
        if a not in m.objetos or b not in m.objetos:
            no += [i for i in (a, b) if i not in m.objetos]
            continue
        out.append(dict({"a": a, "b": b}, **distancia(m.objetos[a], m.objetos[b])))
    r = {"distancias": out, "no_encontrados": no}
    if cerca_de:
        o = m.objetos.get(cerca_de)
        if not o:
            raise plataforma.error("No encuentro el objeto «%s» (o no ocupa sitio)." % cerca_de)
        v = sorted((dict({"id": q["id"], "nombre": nombre(q)}, **distancia(o, q)) for q in m.objetos.values() if q is not o), key=lambda d: d["borde_a_borde_m"])
        r["vecinos"] = v[:max(1, min(50, limite))]
    return r


def alturas(m: Mapa, puntos: list) -> dict:
    out = []
    for p in (puntos or [])[:500]:
        if not isinstance(p, (list, tuple)) or len(p) != 2 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in p):
            raise plataforma.error("Cada punto es [x, z].")
        x, z = float(p[0]), float(p[1])
        d = m.t["paso"] if m.t else 1.0
        gx, gz = (m.altura(x + d, z) - m.altura(x - d, z)) / (2 * d), (m.altura(x, z + d) - m.altura(x, z - d)) / (2 * d)
        h = m.altura(x, z)
        out.append({"x": x, "z": z, "altura_m": _r(h), "pendiente_pct": round(math.hypot(gx, gz) * 100, 1), "fuera_del_mapa": m.fuera(x, z),
                    "bajo_el_agua": bool(m.t and isinstance(m.t["agua"], (int, float)) and h < m.t["agua"] and not m.en_base(x, z))})
    return {"puntos": out, "terreno": "del editor" if m.t else "pendiente de generar: por ahora plano" if m.pendiente else "plano (altura 0)"}


def _rect(x, z, ancho, fondo, giro):
    P = [(x + a, z + c) for a, c in (_girar(i * ancho / 2, j * fondo / 2, giro) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)))]
    return P if _area(P) > 0 else P[::-1]


def espacio_libre(m: Mapa, ancho: float, fondo: float, x: float = 0, z: float = 0, radio: float = 30, margen: float = 0.3, giro: float = 0,
                  cuantos: int = 3, alto: float = 3, sin=()) -> dict:
    """Los sitios libres más cercanos a (x, z) para un objeto de ancho × fondo, dejando margen alrededor."""
    for v, n_ in ((ancho, "ancho"), (fondo, "fondo")):
        if not 0 < v <= 500:
            raise plataforma.error("%s tiene que estar entre 0 y 500 m." % n_)
    radio, cuantos, margen = max(0.0, min(300.0, radio)), max(1, min(50, cuantos)), max(0.0, min(50.0, margen))
    obst = [o for o in m.objetos.values() if o["id"] not in sin and not _SUELO.search(_etq(o)) and o["base"] not in NO_CHOCA and o["base"] not in ("habitacion", "fundacion", "techo")]
    paso = max(0.25, min(ancho, fondo) / 2, radio / 40)
    cand = [(0.0, x, z)]
    k = int(radio / paso)
    for i in range(-k, k + 1):
        for j in range(-k, k + 1):
            d = math.hypot(i * paso, j * paso)
            if 0 < d <= radio:
                cand.append((d, x + i * paso, z + j * paso))
    cand.sort()
    sitios, usados = [], []
    R = math.hypot(ancho, fondo) / 2 + margen
    for d, cx, cz in cand:
        P = _rect(cx, cz, ancho + 2 * margen, fondo + 2 * margen, giro)
        if any(m.fuera(px, pz) for px, pz in _rect(cx, cz, ancho, fondo, giro)):
            continue
        hs = [m.altura(px, pz) for px, pz in _rect(cx, cz, ancho, fondo, giro)] + [m.altura(cx, cz)]
        h = m.altura(cx, cz)
        if max(hs) - min(hs) > 0.35 * max(ancho, fondo) or (m.t and isinstance(m.t["agua"], (int, float)) and not m.en_base(cx, cz) and min(hs) < m.t["agua"]):
            continue
        if any(o["y0"] < h + alto and o["y1"] > h + 0.05 and _radio2(o, cx, cz, R) and penetracion(P, _solido(o)) > 1e-6 for o in obst):
            continue
        if any(penetracion(P, Q) > 1e-6 for Q in usados):
            continue
        usados.append(P)
        sitios.append({"x": _r(cx), "z": _r(cz), "y": _r(h), "a_m": _r(d), "desnivel_m": _r(max(hs) - min(hs))})
        if len(sitios) >= cuantos:
            break
    return {"sitios": sitios, "nota": None if len(sitios) >= cuantos else "Solo caben %d en ese radio: prueba con otro punto, más radio o menos margen." % len(sitios)}


def _radio2(o, x, z, R) -> bool:
    return min(p[0] for p in o["huella"]) <= x + R and max(p[0] for p in o["huella"]) >= x - R and min(p[1] for p in o["huella"]) <= z + R and max(p[1] for p in o["huella"]) >= z - R


def alinear(m: Mapa, ids: list[str], eje: str, modo: str = "centro", separacion: float | None = None, referencia: str | None = None) -> dict:
    """Cambios (id, x, z, y) que alinean objetos en X o Z. modo: centro | min | max (por el borde) | repartir (huecos iguales). Con separacion,
    los pone en fila a lo largo del otro eje con ese hueco entre bordes."""
    if eje not in ("x", "z") or modo not in ("centro", "min", "max", "repartir"):
        raise plataforma.error("eje es x o z; modo es centro, min, max o repartir.")
    objs = [m.objetos[i] for i in ids if i in m.objetos and not m.objetos[i].get("contorno")]
    if len(objs) < 2:
        raise plataforma.error("Hacen falta al menos dos objetos que existan.")
    k = 0 if eje == "x" else 1
    lo = lambda o, q: min(p[q] for p in o["huella"])
    hi = lambda o, q: max(p[q] for p in o["huella"])
    pos = {o["id"]: [o["x"], o["z"]] for o in objs}
    if modo == "repartir":
        objs.sort(key=lambda o: lo(o, k) + hi(o, k))
        libre = hi(objs[-1], k) - lo(objs[0], k) - sum(hi(o, k) - lo(o, k) for o in objs)
        hueco = separacion if separacion is not None else libre / (len(objs) - 1)
        c = lo(objs[0], k)
        for o in objs:
            pos[o["id"]][k] += c - lo(o, k)
            c += hi(o, k) - lo(o, k) + hueco
    else:
        ref = m.objetos.get(referencia or "") or objs[0]
        f = {"centro": lambda o: (lo(o, k) + hi(o, k)) / 2, "min": lambda o: lo(o, k), "max": lambda o: hi(o, k)}[modo]
        for o in objs:
            pos[o["id"]][k] += f(ref) - f(o)
        if separacion is not None:
            q = 1 - k
            objs.sort(key=lambda o: lo(o, q) + hi(o, q))
            c = lo(objs[0], q)
            for o in objs:
                pos[o["id"]][q] += c - lo(o, q)
                c += hi(o, q) - lo(o, q) + separacion
    cambios = []
    for o in objs:
        x, z = pos[o["id"]]
        if abs(x - o["x"]) < 5e-4 and abs(z - o["z"]) < 5e-4:
            continue
        c = {"id": o["id"], "x": _r(x), "z": _r(z)}
        if abs(o["y0"] - m.altura(o["x"], o["z"])) <= TOL and abs(m.altura(x, z) - m.altura(o["x"], o["z"])) > 1e-3:
            c["y"] = _r(o["y"] + m.altura(x, z) - m.altura(o["x"], o["z"]))     # estaba en el suelo: sigue en el suelo
        cambios.append(c)
    return {"cambios": cambios}


# ───────────── revisor ─────────────

# A propósito en alto o pegado a algo: no se le pide que toque el suelo.
EN_ALTO = re.compile(r"\b(?:ave|aves|pajaros?|gaviotas?|palomas?|aguilas?|loros?|mariposas?|murcielagos?|dron|drones|avion(?:es)?|avioneta|helicopteros?|globos?|cometas?|nubes?|sol|luna|estrellas?|planetas?|ovni|"
                     r"lamparas?|farol(?:es|illos?)?|guirnaldas?|focos?|bombillas?|luz|luces|reflectores?|plafon|candelabros?|arana|techos?|tejados?|cubiertas?|tejas?|chimeneas?|antenas?|puentes?|pasarelas?|arcos?|vigas?|losas?|balcon(?:es)?|"
                     r"marquesinas?|toldos?|letreros?|carteles?|cartel|senal(?:es)?|placas?|banderas?|banderines|banderin|cuadros?|relojes?|reloj|espejos?|repisas?|estante pared|tv|televisor(?:es)?|pantallas?|altavoces|altavoz|camaras?|"
                     r"ventilador(?:es)?|split|aire|condensadora|conductos?|tuberias?|tubos?|cables?|cuerdas?|extintor(?:es)?|gabinetes?|botiquin(?:es)?|interruptor(?:es)?|enchufes?|cortinas?|persianas?|ventanas?|hiedra|enredaderas?|"
                     r"semaforos?|poleas?|ganchos?|escaleras?|barandas?|barandillas?|copa|nido|colgantes?|plataformas?|floating|bird|lamp|light|roof|bridge|cloud)\b")
_SUELO = re.compile(r"\b(?:calle|carretera|suelo|piso|acera|vereda|camino|sendero|losa|plaza|parqueo|parqueadero|estacionamiento|flecha|alcantarilla|rejilla|cuneta|cesped|alfombra|tapete|plano|interseccion|tope|reductor|marca|linea|grava|tatami|agua|charco|estanque)\b")
_LIGERO = re.compile(r"\b(?:ave|pajaro|nube|globo|luz|cable|cuerda|guirnalda|bandera)\b")
NO_SOSTIENE = re.compile(r"\b(?:arbol|palmera|arbusto|pino|planta|farola|poste|semaforo|senal|coche|sedan|suv|auto|persona)\b")
_HUECO = re.compile(r"\b(?:mesa|escritorio|barra|toldo|marquesina|caseta|kiosco|quiosco|carpa|rack|estanteria|estante|arco|puente|pergola|garaje|porton|columpio|balcon|parada|cubierta|techo|casa|edificio|oficina|bodega|local|bano|kit|invernadero|cerca|tunel|glorieta)\b")
_ENTERRABLE = re.compile(r"\b(?:roca|piedra|arbol|palmera|arbusto|pino|tronco|planta|raiz|poste|columna|farola|cerca|valla|muro|bolardo|cono|fundacion|escalera|rampa)\b")
_DELGADO = re.compile(r"\b(?:arbol|palmera|pino|farola|poste|luminaria|semaforo|senal|reflector|sombrilla)\b")
_NATURAL = re.compile(r"\b(?:arbol|palmera|arbusto|pino|planta|roca|piedra|tronco|follaje|flor|flores|hierba|cesped)\b")
_ENCIMA_OK = re.compile(r"\b(?:silla|taburete|banca|banco|sillon|tacho|cajonera|computador|monitor)\b")
NO_CHOCA = {"luz", "cartel", "calle", "suelo", "techo", "habitacion", "fundacion", "hueco", "puerta", "ventana", "trampilla", "edificio", "kit", "escalera", "rampa", "tunel", "balcon"}
NO_APOYA = {"luz", "cartel", "coche", "arbol", "muro", "edificio", "kit", "trailer"}


def _solido(o):
    """La parte que de verdad choca: de un árbol o una farola, el tronco."""
    if _DELGADO.search(_etq(o)) and not o.get("contorno"):
        sx, _, sz = o["tam"]
        f = 0.3 if max(sx, sz) > 0.6 else 0.8
        x, z = _centro(o)
        return _rect(x, z, min(sx, 1.2) * f, min(sz, 1.2) * f, o["giro"])
    return o["huella"]


def en_alto(o) -> bool:
    if o["libre"]:
        return True
    if re.search(r"\b(?:poste|farola|luminaria|arbol|columna|semaforo|torre|reflector)\b", _etq(o)) and o["tam"][1] >= 1.5:
        return False
    return o["base"] in ("luz", "cartel", "techo", "escalera", "rampa", "edificio", "balcon") or (isinstance(o["soporte"], dict) and o["soporte"].get("tipo") not in (None, "terreno", "auto")) \
        or bool(EN_ALTO.search(_etq(o)))


# lo que forma parte de una muralla o de un edificio: que un muro entre en ello es una unión, no un choque
_ESTRUCTURA = re.compile(r"\b(?:muro|muros|muralla|murallas|pared|paredes|torre|torres|torreon|torreones|torreta|almena|almenas|adarve|columna|columnas|"
                         r"pilar|pilares|contrafuerte|bastion|baluarte|garita|barbacana|porton|portal|arco|arcos|edificio|castillo|fortaleza|ciudadela|"
                         r"puerta de (?:la )?(?:muralla|castillo|ciudad)|fundacion|cimiento|base)\b")


_TORRE = re.compile(r"\b(?:torre|torres|torreon|torreta|almena|almenas|adarve|campanario|chapitel|aguja|cupula|tejado|cubierta|"
                    r"remate|pinaculo|garita|matacan)\b")


def _estructura(o, e) -> bool:
    return o["base"] in ("muro", "edificio", "kit", "fundacion") or bool(_ESTRUCTURA.search(e))


def _concavo(o) -> bool:
    P = o.get("contorno")
    return bool(P) and abs(_area(P)) < abs(_area(o["huella"])) * 0.98


def _cruzan(p1, p2, q1, q2) -> bool:
    def lado(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2, d3, d4 = lado(q1, q2, p1), lado(q1, q2, p2), lado(p1, p2, q1), lado(p1, p2, q2)
    return (d1 > 0) != (d2 > 0) and (d3 > 0) != (d4 > 0)


def _tocan(P, Q) -> bool:
    """¿Se solapan de verdad dos polígonos (también cóncavos)?"""
    if any(dentro(x, z, Q) for x, z in P) or any(dentro(x, z, P) for x, z in Q):
        return True
    return any(_cruzan(P[i], P[(i + 1) % len(P)], Q[j], Q[(j + 1) % len(Q)]) for i in range(len(P)) for j in range(len(Q)))


def union_valida(a, b) -> bool:
    """Muro con muro, muro con torre o con otra pieza de la muralla o del edificio: se juntan a propósito."""
    ea, eb = _etq(a), _etq(b)
    muro_a = a["base"] == "muro" or re.search(r"\b(?:muro|muralla|pared)\b", ea)
    muro_b = b["base"] == "muro" or re.search(r"\b(?:muro|muralla|pared)\b", eb)
    return bool((muro_a and _estructura(b, eb)) or (muro_b and _estructura(a, ea)) or
                (_TORRE.search(ea) and (_estructura(b, eb) or _TORRE.search(eb))) or
                (_TORRE.search(eb) and (_estructura(a, ea) or _TORRE.search(ea))))


def _chocan(a, b) -> float:
    """Metros que se meten dos objetos que no deberían; 0 si está bien."""
    if a["base"] in NO_CHOCA or b["base"] in NO_CHOCA or union_valida(a, b):
        return 0.0
    v = min(a["y1"], b["y1"]) - max(a["y0"], b["y0"])
    if v <= 0.02 or not _radio2(a, *_centro(b), max(b["tam"][0], b["tam"][2])):
        return 0.0
    ea, eb = _etq(a), _etq(b)
    if _SUELO.search(ea) or _SUELO.search(eb) or _LIGERO.search(ea) or _LIGERO.search(eb):
        return 0.0
    if "muro" in (a["base"], b["base"]) and (EN_ALTO.search(ea) or EN_ALTO.search(eb)):
        return 0.0
    if _HUECO.search(ea) and (b["tam"][0] * b["tam"][2] < a["tam"][0] * a["tam"][2]) or _HUECO.search(eb) and (a["tam"][0] * a["tam"][2] < b["tam"][0] * b["tam"][2]):
        return 0.0      # algo debajo, dentro o arrimado: silla y mesa, caja en la estantería, coche bajo el toldo
    if _NATURAL.search(ea) and _NATURAL.search(eb) and not (_DELGADO.search(ea) and _DELGADO.search(eb)):
        return 0.0      # rocas y plantas se juntan
    h = penetracion(_solido(a), _solido(b))
    lado = min(min(a["tam"][0], a["tam"][2]), min(b["tam"][0], b["tam"][2]))
    if h <= max(0.03, 0.12 * lado):
        return 0.0
    if (_concavo(a) or _concavo(b)) and not _tocan(a.get("contorno") or _solido(a), b.get("contorno") or _solido(b)):
        return 0.0      # la envolvente se toca, la forma real (una estrella, una L) no
    if v <= max(0.03, 0.08 * min(a["tam"][1], b["tam"][1])):
        return 0.0      # uno encima de otro con un roce
    return min(h, v)


def extremos_pared(o: dict) -> tuple[tuple[float, float], tuple[float, float]]:
    g, L = math.radians(o["giro"]), o["tam"][0] / 2
    ux, uz = math.cos(g), -math.sin(g)
    return (o["x"] - ux * L, o["z"] - uz * L), (o["x"] + ux * L, o["z"] + uz * L)


def union_pared(o: dict) -> float:
    """Hasta dónde dos paredes cuentan como unidas: lo mismo que `poligonosCerrados` del editor (25 cm o el grosor)."""
    return max(0.25, o["tam"][2])


def _recintos(m: Mapa, ids: set) -> list[dict]:
    """Habitaciones sin superficie y paredes que casi se tocan (el recinto queda abierto y la habitación no se detecta o marca 0 m²)."""
    out = []
    muros = [o for o in m.objetos.values() if o["base"] == "muro"]
    for i in sorted(ids):
        o = m.objetos.get(i)
        if not o:
            continue
        if o.get("area_cero"):
            out.append({"clase": "area_cero", "id": i, "texto": "«%s» no tiene superficie (0 m²): sus puntos no forman un recinto" % nombre(o)})
            continue
        if o["base"] != "muro" or o["tam"][0] < 0.05:
            continue
        for p in extremos_pared(o):
            unida, hueco = False, None
            for q in muros:
                if q["id"] == i or abs(q["y"] - o["y"]) > 0.3:
                    continue
                d = _seg(p, *extremos_pared(q))
                if d <= max(union_pared(o), union_pared(q)):
                    unida = True
                    break
                if d < HUECO_PARED and (hueco is None or d < hueco[0]):
                    hueco = (d, q)
            if not unida and hueco:
                out.append({"clase": "recinto_abierto", "id": i, "con": hueco[1]["id"],
                            "texto": "«%s» no llega a «%s»: queda un hueco de %d cm y el recinto no se cierra" % (nombre(o), nombre(hueco[1]), round(hueco[0] * 100))})
    return out


def _problemas(m: Mapa, ids: set) -> list[dict]:
    out = _recintos(m, ids)
    out += pasos_estrechos(m, ids)
    for i in ids:
        o = m.objetos.get(i)
        if not o:
            continue
        x, z = _centro(o)
        n = nombre(o)
        if m.fuera(x, z):
            out.append({"clase": "fuera_del_mapa", "id": i, "texto": "«%s» está fuera del mapa (%.1f, %.1f)" % (n, x, z)})
        # las medidas normales salen de lo que el objeto ES (su tipo, su asset), no de la etiqueta que le pusieron
        r = modelos.medida_rara(nombre_tipo(o), o["tam"]) if o["base"] not in ("muro", "calle", "fundacion", "habitacion", "techo") and not _SUELO.search(_etq(o)) else None
        if r and not (max(o["tam"]) < 0.02):
            out.append({"clase": "tamano", "id": i, "texto": "«%s» %s" % (n, r)})
        elif r:
            out.append({"clase": "tamano", "id": i, "texto": "«%s» %s" % (n, r)})
        if o["base"] not in ("techo", "habitacion", "muro", "luz", "cartel", "escalera", "rampa", "edificio", "kit", "balcon") and not o["libre"]:
            alto = o["y1"] - o["y0"]
            suelos = [m.altura(*p) for p in o["huella"]] + [m.altura(x, z)]
            ap, que = m.apoyo(o)
            # en una cuesta basta con que toque por algún lado
            flota = o["y0"] - max([ap] + (suelos if que == "el suelo" else []))
            hundido = min(suelos) - o["y0"]
            if flota > TOL and not en_alto(o):
                out.append({"clase": "flotando", "id": i, "texto": "«%s» flota %.2f m sobre %s" % (n, flota, que), "dy": ap - o["y0"]})
            elif hundido > max(TOL, (0.35 if _ENTERRABLE.search(_etq(o)) else 0.04) * alto) and not _SUELO.search(_etq(o)):
                out.append({"clase": "hundido", "id": i, "texto": "«%s» está hundido %.2f m en el suelo" % (n, hundido), "dy": m.altura(x, z) - o["y0"]})
        lle = llegada_escalera(m, o) if o["base"] == "escalera" else None
        if lle:
            partes = []
            if lle["hueco"]:
                partes.append("queda un hueco de %d cm hasta el borde de «%s»" % (round(lle["hueco"] * 100), lle["piso"]))
            if abs(lle["desnivel"]) > 0.02:
                partes.append("el último peldaño queda %d cm %s de «%s»" % (round(abs(lle["desnivel"]) * 100), "por debajo" if lle["desnivel"] > 0 else "por encima", lle["piso"]))
            out.append({"clase": "llegada", "id": i, "con": lle["id"], "arreglo": lle["datos"], "texto": "«%s» no llega: %s" % (n, " y ".join(partes))})
        lad = en_ladera(m, o)
        if lad:
            c = lad["caminable"]
            out.append({"clase": "ladera", "id": i, "caminable": c,
                        "texto": "«%s» está en una ladera de %d°: no se llega caminando%s" % (
                            n, round(lad["pendiente"]), " (bajar_a_caminable lo deja a %.1f m, en %d°)" % (c["distancia"], round(c["pendiente"])) if c else "")})
    vistos = set()
    for i in ids:
        a = m.objetos.get(i)
        if not a:
            continue
        for b in m.objetos.values():
            par = tuple(sorted((i, b["id"])))
            if b["id"] == i or par in vistos:
                continue
            vistos.add(par)
            h = _chocan(a, b)
            if h > 0:
                out.append({"clase": "se_meten", "id": i, "con": b["id"], "texto": "«%s» y «%s» se meten %.2f m uno en otro" % (nombre(a), nombre(b), h)})
    return out


def revisar(m: Mapa, ids: list[str] | None = None, propios: set | None = None, rondas: int = RONDAS) -> dict:
    """Revisa y arregla lo seguro (apoyar en el suelo o en lo que haya debajo lo que tiene que estar apoyado). ids: qué mirar (por defecto,
    todo). propios: los que se pueden mover (los que creó el asistente); de los demás solo se avisa. No escribe: devuelve los cambios."""
    mirar = {i for i in (ids if ids is not None else m.objetos) if i in m.objetos}
    propios = mirar & (propios if propios is not None else {i for i in mirar if m.objetos[i]["ia"]})
    cambios, corregido, pr, hechas = {}, [], [], 0
    arreglos_llegada: dict = {}
    for ronda in range(max(1, min(RONDAS, rondas)) + 1):
        pr = _problemas(m, mirar)
        hechas = ronda + 1
        arreglos = [p for p in pr if "dy" in p and p["id"] in propios and (m.conocido or p["clase"] == "hundido" and m.t)] if ronda < rondas else []
        # escaleras que no llegan al piso de arriba: el solucionador las recoloca (solo las propias, como lo demás)
        llegan = [p for p in pr if p["clase"] == "llegada" and p["id"] in propios] if ronda < rondas else []
        for p in llegan:
            k, d = m.docs[p["id"]]
            datos = dict(d.get("datos") or {}, **{c: p["arreglo"][c] for c in plataforma.CAMPOS_LLEGADA if c in p["arreglo"]})
            m.docs[p["id"]] = (k, dict(d, datos=datos))
            m.objetos[p["id"]] = objeto(p["id"], m.docs[p["id"]][1])
            arreglos_llegada[p["id"]] = datos
            corregido.append("%s: recolocada hasta el borde" % p["texto"])
        if llegan and not arreglos:
            continue
        if not arreglos:
            break
        for p in sorted(arreglos, key=lambda p: m.objetos[p["id"]]["y0"]):     # primero lo de abajo
            o = m.objetos[p["id"]]
            ap, _q = m.apoyo(o)
            dy = (ap - o["y0"]) if p["clase"] == "flotando" else p["dy"]
            if abs(dy) < 1e-3:
                continue
            k, d = m.docs[o["id"]]
            datos = dict(d.get("datos") or {}, y=_r(_n((d.get("datos") or {}).get("y")) + dy))
            m.docs[o["id"]] = (k, dict(d, datos=datos))
            m.objetos[o["id"]] = objeto(o["id"], m.docs[o["id"]][1])
            m.poner_asset(m.objetos[o["id"]])
            cambios[o["id"]] = datos["y"]
            corregido.append("%s: apoyado" % p["texto"])
    pend, vistos, intencionales = [], set(), 0
    for p in pr:
        k = clave_aviso(p)
        if k in vistos:
            continue        # el mismo par dicho al revés (A-B y B-A) o dos veces
        vistos.add(k)
        if es_intencional(m, p):
            intencionales += 1
            continue
        q = {k: v for k, v in p.items() if k in ("clase", "id", "con", "texto")}
        if "dy" in p and p["id"] not in propios:
            q["texto"] += " (no se tocó: no lo creó el asistente)"
        elif "dy" in p and not m.conocido:
            q["texto"] += " (no se tocó: puede apoyar en piezas del mapa base que solo ve el editor)"
        if p["clase"] == "ladera" and p.get("caminable"):
            c = p["caminable"]
            q["sitio_libre"] = {"id": p["id"], "x": c["x"], "z": c["z"], "y": c["y"]}
        if p["clase"] == "se_meten" and len(pend) < 12:
            o = m.objetos[p["id"]] if p["id"] in propios else m.objetos.get(p["con"]) if p["con"] in propios else None
            if o and not o.get("contorno"):
                s = espacio_libre(m, o["tam"][0], o["tam"][2], o["x"], o["z"], 8, 0.1, o["giro"], 1, o["tam"][1], (o["id"],))["sitios"]
                if s:
                    q["sitio_libre"] = {"id": o["id"], "x": s[0]["x"], "z": s[0]["z"], "y": s[0]["y"]}
        pend.append(q)
    return {"revisados": len(mirar), "rondas": hechas, "corregido": corregido[:MAX_AVISOS], "pendiente": pend[:MAX_AVISOS], "mas_pendientes": max(0, len(pend) - MAX_AVISOS),
            "intencionales": intencionales, "cambios": [{"id": i, "y": y} for i, y in cambios.items()],
            "cambios_datos": [{"id": i, "datos": d} for i, d in arreglos_llegada.items()]}


# ───────────── avisos marcados como intencionales ─────────────
# Se guardan en props.revision_ok del objeto («clase» o «clase:id del otro»), así viajan con él, entran en el historial y se deshacen.

def clave_aviso(p: dict) -> tuple:
    return (p["clase"],) + tuple(sorted(x for x in (p.get("id"), p.get("con")) if x))


def marca(clase: str, con: str | None) -> str:
    return clase + (":" + con if con else "")


def _marcas(m: Mapa, i: str) -> list:
    d = m.docs.get(i)
    v = ((d[1].get("props") or {}).get("revision_ok") if d else None) or []
    return [x for x in v if isinstance(x, str)]


def es_intencional(m: Mapa, p: dict) -> bool:
    i, con = p.get("id"), p.get("con")
    return marca(p["clase"], con) in _marcas(m, i) or bool(con and marca(p["clase"], i) in _marcas(m, con))


def marcas_nuevas(m: Mapa, avisos: list[dict], desmarcar: bool = False) -> dict:
    """{id: lista nueva de props.revision_ok} para marcar (o desmarcar) esos avisos {clase, id, con?}."""
    out: dict = {}
    for a in avisos:
        if not isinstance(a, dict) or not a.get("clase") or not a.get("id"):
            raise ValueError("cada aviso es {clase, id, con?} tal como lo da revisar_mapa")
        i, con, clase = str(a["id"]), (str(a["con"]) if a.get("con") else None), str(a["clase"])
        if i not in m.docs:
            raise ValueError("no hay ningún objeto «%s» en el mapa" % i)
        if con and con not in m.docs:
            raise ValueError("no hay ningún objeto «%s» en el mapa" % con)
        for quien, otro in ((i, con), (con, i)) if desmarcar and con else ((i, con),):
            lista = out.get(quien, _marcas(m, quien))
            k = marca(clase, otro)
            if desmarcar:
                lista = [x for x in lista if x != k]
            elif k not in lista:
                lista = lista + [k]
            out[quien] = lista
    return out


def resumen(r: dict) -> str:
    """El aviso que ve el usuario al terminar."""
    t = "Revisión: %d objeto%s" % (r["revisados"], "" if r["revisados"] == 1 else "s")
    t += ". Corregido: " + "; ".join(r["corregido"][:6]) + (" y %d más" % (len(r["corregido"]) - 6) if len(r["corregido"]) > 6 else "") if r["corregido"] else ". Nada que corregir" if not r["pendiente"] else ""
    if r["pendiente"]:
        p = [x["texto"] for x in r["pendiente"]]
        t += ". Queda por mirar: " + "; ".join(p[:6]) + (" y %d más" % (len(p) - 6 + r.get("mas_pendientes", 0)) if len(p) > 6 else "")
    return t + "."


async def revisar_y_guardar(pid, mapa: str, usuario, ids: list[str] | None = None, propios: set | None = None, aplicar: bool = True) -> dict:
    m = await cargar(pid, mapa)
    r = revisar(m, ids, propios)
    tocados = list(dict.fromkeys([c["id"] for c in r["cambios"]] + [c["id"] for c in r["cambios_datos"]]))
    if aplicar and tocados:
        docs = [(m.docs[i][0], dict(m.docs[i][1], actualizado=plataforma.ahora_iso())) for i in tocados]
        await plataforma.escribir(pid, {"cambios": docs}, usuario["id"])
    r["aplicado"] = bool(aplicar and tocados)
    r["resumen"] = resumen(r)
    return r


def corto(r: dict) -> dict:
    """Lo que se añade al resultado de colocar o editar: solo si hay algo que decir."""
    d = {k: r[k] for k in ("corregido", "pendiente") if r.get(k)}
    d["pendiente"] = [dict({"texto": p["texto"], "ids": [x for x in (p["id"], p.get("con")) if x]}, **({"sitio_libre": p["sitio_libre"]} if p.get("sitio_libre") else {})) for p in d.get("pendiente", [])[:12]]
    if not d["pendiente"]:
        d.pop("pendiente")
    return d or {"todo_bien": True}


def ids_de(texto: str) -> list[str]:
    """Los ids que una herramienta dice haber creado."""
    try:
        d = json.loads(texto)
    except (ValueError, TypeError):
        return []
    ids = d.get("ids") if isinstance(d, dict) else None
    return [str(i) for i in ids if isinstance(i, str)] if isinstance(ids, list) else []


# ───────────── qué es cada objeto, por su tipo (no por las palabras del nombre) ─────────────
# Auditoría 2, crítico 2: «Brasero puerta test» no es una puerta. Manda el tipo base; en los objetos del catálogo, su categoría; en los
# modelos importados, el uso (o la categoría) de su ficha en la biblioteca.
_CLASE_BASE = {"puerta": "puerta", "trampilla": "puerta", "ventana": "ventana", "hueco": "hueco", "luz": "luz", "vegetacion": "vegetacion",
               "muro": "muro", "habitacion": "suelo", "fundacion": "suelo", "techo": "techo", "escalera": "escalera", "rampa": "escalera",
               "balcon": "balcon", "calle": "calle", "edificio": "edificio", "kit": "edificio", "nota": "nota", "cota": "nota"}
_CLASE_USO = {"puerta": "puerta", "ventana": "ventana", "iluminacion": "luz", "vegetacion": "vegetacion", "mueble": "mueble",
              "decoracion": "decoracion", "vehiculo": "vehiculo", "estructura": "estructura", "baranda": "estructura", "señal": "senal",
              "equipo": "equipo"}
_CLASE_CATEGORIA = {"iluminacion": "luz", "naturaleza": "vegetacion", "vehiculos": "vehiculo", "edificios": "edificio",
                    "estructura": "estructura", "senalizacion": "senal", "oficina": "mueble", "bar": "mueble", "comedor": "mueble"}


_TIPO_LUZ = re.compile(r"\b(?:luz|farola|farol|lampara|foco|reflector|luminaria|antorcha|vela|aplique|candelabro|brasero|poste luz)\b")
_TIPO_VEG = re.compile(r"\b(?:arbol|arbol proc|palmera|arbusto|pino|planta|seto|flor|flores|cesped|hierba|matorral)\b")


def clase(m: "Mapa", i: str) -> str:
    """puerta, ventana, hueco, luz, vegetacion, muro, suelo, techo, escalera, mueble, decoracion, vehiculo, estructura, edificio, otro…"""
    d = m.docs[i][1]
    t = str(d.get("tipo") or "")
    b = base_tipo(t)
    if b in _CLASE_BASE:
        return _CLASE_BASE[b]
    if (d.get("datos") or {}).get("vegetacion"):
        return "vegetacion"
    if b == "modelo":
        f = m.fichas.get(t[7:]) or {}
        return _CLASE_USO.get(str(f.get("uso") or "")) or _CLASE_CATEGORIA.get(str(f.get("categoria") or "")) or "otro"
    sufijo = _llano(t.split(":")[-1]).replace("_", " ")      # el id del tipo («objeto:farola»), no la etiqueta que le pusieron
    if _TIPO_LUZ.search(sufijo):
        return "luz"
    if _TIPO_VEG.search(sufijo):
        return "vegetacion"
    it = plataforma.item_catalogo(t)
    if it:
        if it.get("categoria") == "naturaleza" and re.search(r"roca|piedra", str(it.get("id") or "")):
            return "roca"
        return _CLASE_CATEGORIA.get(str(it.get("categoria") or ""), "otro")
    return "otro"


def nombre_tipo(o) -> str:
    """El nombre de lo que ES (asset o catálogo), sin la etiqueta que le haya puesto alguien: para las medidas normales. Si no se sabe
    qué es (un modelo sin su asset en el mapa), la etiqueta."""
    if o.get("asset") or not o["tipo"].startswith("modelo:"):
        return nombre(dict(o, nombre=""))
    return nombre(o)


# ───────────── análisis para «Proponer mejoras» ─────────────
_ASIENTO = re.compile(r"\b(?:banca|banco|silla|asiento|sofa|taburete)\b")


def analizar(m: Mapa, celda: float = 10.0) -> dict:
    """Datos para que el asistente proponga mejoras (no cambia nada): qué hay, qué está mal puesto, luces, zonas vacías y tamaño.
    Cuenta TODOS los objetos del mapa (los mismos que ver_mapa), también los que no ocupan sitio (puertas, ventanas, vegetación pintada)."""
    objs = list(m.objetos.values())
    todos = list(m.docs)
    etqs = []      # (id, base, etiqueta) de todos
    for i in todos:
        d = m.docs[i][1]
        t = str(d.get("tipo") or "")
        etqs.append((i, base_tipo(t), _llano(t.split(":")[-1] + " " + m.nombre_doc(i) + " " + base_tipo(t)).replace("_", " ")))
    tipos: dict = {}
    for i in todos:
        k = m.nombre_doc(i)
        tipos[k] = tipos.get(k, 0) + 1
    r = revisar(m, None, set(), 1)
    clases: dict = {}
    for p in r["pendiente"]:
        clases[p["clase"]] = clases.get(p["clase"], 0) + 1
    # auditoría 2, alto 6: la zona que se analiza es lo construido (por los bordes de cada objeto) junto con el suelo base; sin objetos,
    # el terreno o el suelo base
    cajas = []
    if m.suelo:
        cajas.append((-m.suelo[0] / 2, m.suelo[0] / 2, -m.suelo[1] / 2, m.suelo[1] / 2))
    lim = limites(m)
    if lim:
        cajas.append((lim["x"][0], lim["x"][1], lim["z"][0], lim["z"][1]))
    elif m.t:
        t = m.t
        cajas.append((t["x0"], t["x0"] + (t["nx"] - 1) * t["paso"], t["z0"], t["z0"] + (t["nz"] - 1) * t["paso"]))
    if cajas:
        x0, x1 = min(c[0] for c in cajas), max(c[1] for c in cajas)
        z0, z1 = min(c[2] for c in cajas), max(c[3] for c in cajas)
    else:
        x0 = x1 = z0 = z1 = 0.0
    area = max(1.0, (x1 - x0) * (z1 - z0))
    ocupadas = set()
    for o in objs:      # cada celda que toca la huella, no solo la del centro
        P = o.get("contorno") or o["huella"]
        for i in range(math.floor((min(p[0] for p in P) - x0) / celda), math.floor((max(p[0] for p in P) - x0) / celda) + 1):
            for j in range(math.floor((min(p[1] for p in P) - z0) / celda), math.floor((max(p[1] for p in P) - z0) / celda) + 1):
                ocupadas.add((i, j))
    nx, nz = max(1, math.ceil((x1 - x0) / celda)), max(1, math.ceil((z1 - z0) / celda))
    vacias = [(i, j) for i in range(nx) for j in range(nz) if (i, j) not in ocupadas]
    muestra = vacias[:: max(1, len(vacias) // 6)][:6]
    cl: dict = {}
    for i in todos:
        k = clase(m, i)
        cl[k] = cl.get(k, 0) + 1
    luces = cl.get("luz", 0)
    plantas = sum(len(m.docs[i][1]["datos"]["plantas"]) for i, b, _e in etqs if b == "vegetacion" and isinstance((m.docs[i][1].get("datos") or {}).get("plantas"), list))
    sin_sitio: dict = {}
    for i, b, _e in etqs:
        if i not in m.objetos:
            sin_sitio[b] = sin_sitio.get(b, 0) + 1
    return {
        "objetos": len(todos), "area_m2": round(area), "por_tipo": dict(sorted(tipos.items(), key=lambda kv: -kv[1])[:15]),
        "medidos": {"con_volumen": len(objs), "sin_volumen": len(todos) - len(objs), "sin_volumen_por_tipo": sin_sitio,
                    "nota": "los sin volumen (puertas, ventanas y huecos de una pared, vegetación pintada, cotas) cuentan en el total, "
                            "pero no en choques, apoyos ni zonas vacías"},
        "problemas": {"total": len(r["pendiente"]) + r["mas_pendientes"], "por_clase": clases, "ejemplos": [p["texto"] for p in r["pendiente"][:10]]},
        "luces": {"cantidad": luces, "por_1000_m2": round(luces * 1000 / area, 2)},
        "vegetacion": cl.get("vegetacion", 0), "plantas_pintadas": plantas, "por_clase": dict(sorted(cl.items(), key=lambda kv: -kv[1])),
        "construccion": {"muros": cl.get("muro", 0), "puertas": cl.get("puerta", 0), "ventanas": cl.get("ventana", 0), "huecos": cl.get("hueco", 0),
                         "asientos": sum(1 for i, _b, e in etqs if clase(m, i) == "mueble" and _ASIENTO.search(e))},
        "zonas_vacias": {"celda_m": celda, "vacias": len(vacias), "de": nx * nz,
                         "ejemplos": [{"x": round(x0 + (i + .5) * celda, 1), "z": round(z0 + (j + .5) * celda, 1)} for i, j in muestra]},
        "terreno": {"relieve": bool(m.t), "agua": bool(m.t and m.t.get("agua") not in (None, -1))},
        "zona_analizada": {"x": [_r(x0), _r(x1)], "z": [_r(z0), _r(z1)]},
        "rendimiento": {"objetos": len(todos), "modelos_unicos": len({o["tipo"] for o in objs if o["tipo"].startswith("modelo:")}),
                        "copias_de_modelos": sum(1 for o in objs if o["tipo"].startswith("modelo:")),
                        "aviso": "muchos objetos: agrupa o simplifica" if len(todos) > 3000 else ""},
    }
