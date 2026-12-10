"""Escaleras nuevas (`v: 2`): las cuentas que necesita el servidor, sin dependencias.

Gemela de `plan`, `normalizar`, `desfase` y `colocar` de editor/src/construccion/escalera_plan.ts: si cambias una, cambia la otra.
`editor/pruebas/prueba_escaleras.mjs` compara las dos con muchos casos (ejecuta este archivo con JSON por la entrada estándar).
El solucionador completo (choques con paredes y propuestas) solo existe en el editor: el servidor no tiene la escena dibujada.
"""
from __future__ import annotations

import json
import math
import sys

MAX_TRAMO = 16
PRESETS = {
    "madera": {"forma": "auto", "estructura": "zancas", "abierta": False, "color": "#9a6b3f", "ancho": 1.0},
    "flotante": {"forma": "recta", "estructura": "volada", "abierta": True, "color": "#d9d2c5", "ancho": 1.0},
    "industrial": {"forma": "auto", "estructura": "metal", "abierta": True, "color": "#7b8186", "ancho": 1.0},
    "concreto": {"forma": "recta", "estructura": "rellena", "abierta": False, "color": "#b9b4aa", "ancho": 1.6, "cMax": 0.16, "huella": 0.33},
    "caracol": {"forma": "caracol", "estructura": "metal", "abierta": True, "color": "#5b6166", "ancho": 0.8},
    "castillo": {"forma": "auto", "estructura": "rellena", "abierta": False, "color": "#8d8679", "ancho": 1.2},
    "oficina": {"forma": "auto", "estructura": "zanca_central", "abierta": True, "color": "#d6cfc0", "ancho": 1.2},
    "jardin": {"forma": "recta", "estructura": "zancas", "abierta": True, "color": "#8a6a4a", "ancho": 1.4, "cMax": 0.17, "huella": 0.32},
}
FORMAS = ("recta", "L", "U", "caracol")


def r3(v: float) -> float:
    # como Math.round de JS (las mitades suben), no el redondeo bancario de Python
    return math.floor(v * 1000 + 0.5) / 1000


def _cl(v: float, a: float, b: float) -> float:
    return max(a, min(b, v))


def _num(v, defecto: float = 0.0) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return defecto
    return x if math.isfinite(x) else defecto


def _round_js(v: float) -> int:
    return math.floor(v + 0.5)


def reglas(d: dict) -> tuple[float, float]:
    p = PRESETS.get(d.get("preset"), {})
    c_max = _cl(_num(d.get("cMax")) or p.get("cMax") or 0.18, 0.12, 0.19)
    return c_max, _num(d.get("huellaObj")) or p.get("huella") or 0.0


def peldanos(alto: float, c_max: float = 0.18, huella: float = 0.0) -> tuple[int, float, float, float]:
    H = _cl(_num(alto), 0.15, 30)
    n = max(1, math.ceil(H / c_max - 1e-6))
    c = H / n
    h = _cl(huella or 0.63 - 2 * c, 0.25, 0.32)
    return n, c, h, H


def _repartir(n: int, partes: int) -> list[int]:
    out, q = [], n
    for k in range(partes, 0, -1):
        r = _round_js(q / k)
        out.append(r)
        q -= r
    return out


def plan(d: dict) -> dict:
    """Tramos y descansos en el marco del pie (sube hacia +X, la izquierda es −Z). Solo lo que el servidor usa: n, c, h, la caja y el final."""
    c_max, huella = reglas(d)
    n, c, h, H = peldanos(d.get("alto"), c_max, huella)
    W = max(0.6, _num(d.get("ancho"), 1.0) or 1.0)
    forma = d.get("forma") if d.get("forma") in FORMAS else "recta"
    s = 1 if d.get("giro") == "der" else -1
    if forma == "caracol":
        col = 0.1
        a_max = c * 2 * math.pi / 2.1
        rw = col + W * 0.6
        a = max(0.22 / rw, 18 * math.pi / 180)
        if a > a_max:
            rw = 0.22 / a_max
            W = (rw - col) / 0.6
            a = a_max
        a = min(a, a_max, 32 * math.pi / 180)
        R = col + W
        fin = n * a
        return {"forma": "caracol", "n": n, "c": r3(c), "h": r3(a * rw), "H": r3(H), "W": r3(W), "s": s, "R": r3(R), "angFin": fin,
                "fin": [r3(math.cos(fin) * (R - 0.1)), r3(s * math.sin(fin) * (R - 0.1))], "caja": [r3(-R), r3(R), r3(-R), r3(R)]}
    if forma == "recta" or n < 3:
        rs = _repartir(n, math.ceil(n / MAX_TRAMO))
        giros = ["recto"] * (len(rs) - 1)
    else:
        corte = _num(d.get("corte"))
        rc = _round_js(corte) if corte else 0
        r1 = int(_cl(rc or math.ceil(n / 2), 1, n - 1))
        r2 = n - r1
        a_ = _repartir(r1, math.ceil(r1 / MAX_TRAMO))
        b_ = _repartir(r2, math.ceil(r2 / MAX_TRAMO))
        rs = a_ + b_
        giros = ["recto"] * (len(a_) - 1) + [forma] + ["recto"] * (len(b_) - 1)
    ojo_v = d.get("ojo")
    ojo = _cl(_num(ojo_v) if ojo_v not in (None, "") and _num(ojo_v, -1) >= 0 else 0.1, 0, 2)
    Ld = max(W, 1.0)
    p, u, pts = [0.0, 0.0], [1.0, 0.0], []
    for i, r in enumerate(rs):
        ult = i == len(rs) - 1
        t = r if ult else r - 1
        v = [-u[1], u[0]]
        o = [r3(p[0]), r3(p[1])]
        L = t * h
        if t > 0:
            for l_, w_ in ((0, -W / 2), (L, -W / 2), (L, W / 2), (0, W / 2)):
                pts.append((r3(o[0] + u[0] * l_ + v[0] * w_), r3(o[1] + u[1] * l_ + v[1] * w_)))
        p = [p[0] + u[0] * t * h, p[1] + u[1] * t * h]
        if ult:
            break
        g = giros[i]

        def rect(a, largo, z0, z1):
            return [(r3(a[0] + u[0] * l_ + v[0] * w_), r3(a[1] + u[1] * l_ + v[1] * w_)) for l_, w_ in ((0, z0), (largo, z0), (largo, z1), (0, z1))]
        if g == "recto":
            pts += rect(p, Ld, -W / 2, W / 2)
            p = [p[0] + u[0] * Ld, p[1] + u[1] * Ld]
        elif g == "L":
            pts += rect(p, W, -W / 2, W / 2)
            p = [p[0] + u[0] * W / 2 + v[0] * s * W / 2, p[1] + u[1] * W / 2 + v[1] * s * W / 2]
            u = [v[0] * s, v[1] * s]
        else:
            z0 = -W / 2 if s > 0 else -(W + ojo) - W / 2
            z1 = W + ojo + W / 2 if s > 0 else W / 2
            pts += rect(p, W, z0, z1)
            p = [p[0] + v[0] * s * (W + ojo), p[1] + v[1] * s * (W + ojo)]
            u = [-u[0], -u[1]]
    xs, zs = [q[0] for q in pts] or [-0.5, 0.5], [q[1] for q in pts] or [-0.5, 0.5]
    return {"forma": forma, "n": n, "c": r3(c), "h": r3(h), "H": r3(H), "W": W, "s": s, "tramos": rs, "fin": [r3(p[0]), r3(p[1])], "uFin": u,
            "caja": [r3(min(xs)), r3(max(xs)), r3(min(zs)), r3(max(zs))]}


def normalizar(d: dict) -> dict:
    p = PRESETS.get(d.get("preset"), {})
    d["v"] = 2
    d["alto"] = r3(_cl(_num(d.get("alto"), 2.8) or 2.8, 0.15, 30))
    d["ancho"] = r3(_cl(_num(d.get("ancho")) or p.get("ancho") or 1.0, 0.6, 4))
    if d.get("forma") not in FORMAS:
        d["forma"] = "recta"
    if d.get("giro") != "der":
        d["giro"] = "izq"
    P = plan(d)
    if P["forma"] == "caracol":
        d["ancho"] = r3(P["W"])
    d["n"], d["contrahuella"], d["huella"] = P["n"], P["c"], P["h"]
    x0, x1, z0, z1 = P["caja"]
    d.update({"sx": r3(x1 - x0), "sz": r3(z1 - z0), "sy": d["alto"], "origen": "base"})
    return d


def desfase(d: dict) -> list[float]:
    x0, x1, z0, z1 = plan(d)["caja"]
    return [r3((x0 + x1) / 2), r3((z0 + z1) / 2)]


def con_pie(d: dict, pie: list[float]) -> dict:
    ox, oz = desfase(d)
    g = _num(d.get("giroY")) * math.pi / 180
    c, s = math.cos(g), math.sin(g)
    d["x"] = r3(pie[0] + ox * c + oz * s)
    d["z"] = r3(pie[1] - ox * s + oz * c)
    return d


def colocar(base: dict, E: list[float], direccion: list[float]) -> dict:
    """La escalera termina en E (borde del piso de arriba) subiendo hacia `direccion`, como colocar() del editor."""
    d = normalizar(dict(base))
    P = plan(d)
    ang_dir = math.atan2(-direccion[1], direccion[0])
    if P["forma"] == "caracol":
        a = P["angFin"]
        t = [-math.sin(a), P["s"] * math.cos(a)]
        ang_loc = math.atan2(-t[1], t[0])
    else:
        ang_loc = math.atan2(-P["uFin"][1], P["uFin"][0])
    fin = P["fin"]
    d["giroY"] = r3((ang_dir - ang_loc) * 180 / math.pi)
    g = d["giroY"] * math.pi / 180
    c, s = math.cos(g), math.sin(g)
    return con_pie(d, [E[0] - (fin[0] * c + fin[1] * s), E[1] - (-fin[0] * s + fin[1] * c)])


def pie_de(d: dict) -> list[float]:
    ox, oz = desfase(d)
    g = _num(d.get("giroY")) * math.pi / 180
    c, s = math.cos(g), math.sin(g)
    return [r3(_num(d.get("x")) - ox * c - oz * s), r3(_num(d.get("z")) + ox * s - oz * c)]


def a_mundo(d: dict, pie: list[float], p: list[float]) -> list[float]:
    g = _num(d.get("giroY")) * math.pi / 180
    c, s = math.cos(g), math.sin(g)
    return [r3(pie[0] + p[0] * c + p[1] * s), r3(pie[1] - p[0] * s + p[1] * c)]


def _dentro(x: float, z: float, pts) -> bool:
    ins, j = False, len(pts) - 1
    for i in range(len(pts)):
        xi, zi = pts[i][0], pts[i][1]
        xj, zj = pts[j][0], pts[j][1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            ins = not ins
        j = i
    return ins


def llegada(d: dict, pisos: list) -> dict | None:
    """La última huella tiene que tocar el borde del piso de arriba y quedar a su nivel (informe de Unity del 2026-12-10, punto 9).
    pisos: [{"id", "pts" (planta en el mundo), "y" (cara de arriba)}]. None si ya llega (≤ 2 cm) o no hay piso; si no,
    {"id", "hueco", "desnivel", "datos"} con la escalera recolocada. Gemela de llegada() en escalera_plan.ts."""
    P = plan(d)
    pie = pie_de(d)
    g = _num(d.get("giroY")) * math.pi / 180
    c, s = math.cos(g), math.sin(g)
    tl = [-math.sin(P["angFin"]), P["s"] * math.cos(P["angFin"])] if P["forma"] == "caracol" else P["uFin"]
    dr = [tl[0] * c + tl[1] * s, -tl[0] * s + tl[1] * c]
    F = a_mundo(d, pie, P["fin"])
    perp = [-dr[1], dr[0]]
    ytop = _num(d.get("y")) + _num(d.get("alto"))
    m = max(0.0, P["W"] / 2 - 0.1)
    muestras = [F, [F[0] + perp[0] * m, F[1] + perp[1] * m], [F[0] - perp[0] * m, F[1] - perp[1] * m]]
    mejor = None
    for pi in pisos or []:
        pts = pi.get("pts") if isinstance(pi, dict) else None
        if not pts or len(pts) < 3:
            continue
        dv = r3(_num(pi.get("y")) - ytop)
        if not abs(dv) <= 0.6:
            continue
        ts = []
        for q in muestras:
            t0 = None
            for k in range(-5, 61):
                t = k / 100
                if _dentro(q[0] + dr[0] * t, q[1] + dr[1] * t, pts):
                    t0 = t
                    break
            ts.append(t0)
        if ts[0] is None:
            continue
        hueco = r3(ts[0]) if ts[0] > 0.02 else 0
        nota = hueco + abs(dv)
        if mejor is None or nota < mejor["nota"]:
            mejor = {"id": pi.get("id"), "hueco": hueco, "desnivel": dv, "nota": nota}
    if mejor is None or (mejor["hueco"] <= 0.02 and abs(mejor["desnivel"]) <= 0.02):
        return None
    E = [F[0] + dr[0] * mejor["hueco"], F[1] + dr[1] * mejor["hueco"]]
    datos = colocar(dict(d, alto=r3(_num(d.get("alto")) + mejor["desnivel"])), E, dr)
    return {"id": mejor["id"], "hueco": mejor["hueco"], "desnivel": mejor["desnivel"], "datos": datos}


if __name__ == "__main__":
    # para la prueba gemela: [{"op": "normalizar"|"colocar", "d": {...}, "E": [x, z], "dir": [dx, dz], "pie": [x, z]}] → resultados
    casos = json.load(sys.stdin)
    out = []
    for k in casos:
        if k["op"] == "colocar":
            out.append(colocar(k["d"], k["E"], k["dir"]))
        elif k["op"] == "llegada":
            out.append(llegada(k["d"], k["pisos"]))
        else:
            out.append(con_pie(normalizar(dict(k["d"])), k["pie"]))
    json.dump(out, sys.stdout)
