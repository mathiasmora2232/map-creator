"""Vista en planta (cenital) de un mapa en PNG, sin navegador: para que la IA vea lo que hay (renderizar_mapa del MCP).

Dibuja el terreno (relieve en tonos, agua en azul), el suelo base, la huella de cada objeto con su color según la altura de su cara de
arriba, los contornos de suelos y habitaciones, etiquetas de lo grande y una escala. Norte arriba (−Z), este a la derecha (+X), como el
minimapa del editor. Sin numpy: el terreno se muestrea a la resolución de la imagen.
"""
from __future__ import annotations

import io
import math
import unicodedata

from PIL import Image, ImageDraw, ImageFont

from . import espacio

MAX_PX = 1600
_FONDO = (236, 238, 232)
_BASE = (214, 222, 205)
_AGUA = (120, 170, 215)
# rampa de alturas (cara de arriba): bajo → alto
_RAMPA = [(0.0, (120, 144, 156)), (1.0, (96, 170, 120)), (3.0, (232, 186, 82)), (8.0, (222, 120, 70)), (20.0, (170, 70, 120))]


def _color_altura(h: float) -> tuple[int, int, int]:
    if h <= _RAMPA[0][0]:
        return _RAMPA[0][1]
    for (h0, c0), (h1, c1) in zip(_RAMPA, _RAMPA[1:]):
        if h <= h1:
            t = (h - h0) / (h1 - h0)
            return tuple(round(a + (b - a) * t) for a, b in zip(c0, c1))   # type: ignore[return-value]
    return _RAMPA[-1][1]


def _limites(m: espacio.Mapa, zona: tuple[float, float, float] | None) -> tuple[float, float, float, float]:
    if zona:
        x, z, r = zona
        return x - r, z - r, x + r, z + r
    xs, zs = [], []
    for o in m.objetos.values():
        for p in o["huella"]:
            xs.append(p[0])
            zs.append(p[1])
    if m.suelo:
        xs += [-m.suelo[0] / 2, m.suelo[0] / 2]
        zs += [-m.suelo[1] / 2, m.suelo[1] / 2]
    if not xs and m.t:
        t = m.t
        xs += [t["x0"], t["x0"] + (t["nx"] - 1) * t["paso"]]
        zs += [t["z0"], t["z0"] + (t["nz"] - 1) * t["paso"]]
    if not xs:
        return -20, -20, 20, 20
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    margen = max(2.0, 0.04 * max(x1 - x0, z1 - z0))
    return x0 - margen, z0 - margen, x1 + margen, z1 + margen


_FUENTES = ("DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/TTF/DejaVuSans.ttf")


def _letra(tam: int):
    """(fuente, si tiene tildes). La que trae Pillow solo tiene ASCII: con ella se quitan las tildes de las etiquetas."""
    for f in _FUENTES:
        try:
            return ImageFont.truetype(f, tam), True
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=tam), False
    except TypeError:
        return ImageFont.load_default(), False


def _ascii(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn").encode("ascii", "replace").decode()


def _paso_escala(metros: float) -> float:
    """Un largo «redondo» (1, 2, 5 × 10ⁿ) cerca de un quinto del ancho."""
    objetivo = metros / 5
    p = 10 ** math.floor(math.log10(max(objetivo, 1e-6)))
    for k in (1, 2, 5, 10):
        if k * p >= objetivo:
            return k * p
    return 10 * p


def planta(m: espacio.Mapa, px: int = 900, zona: tuple[float, float, float] | None = None, etiquetas: bool = True) -> bytes:
    px = max(200, min(MAX_PX, int(px)))
    x0, z0, x1, z1 = _limites(m, zona)
    ancho, fondo = max(x1 - x0, 1e-3), max(z1 - z0, 1e-3)
    k = px / max(ancho, fondo)
    W, H = max(1, round(ancho * k)), max(1, round(fondo * k))
    img = Image.new("RGB", (W, H), _FONDO)
    d = ImageDraw.Draw(img)

    def a_px(x: float, z: float) -> tuple[float, float]:
        return (x - x0) * k, (z - z0) * k

    # terreno: muestreado a ~4 px por celda dibujada
    if m.t:
        paso = max(2, round(W / 220))
        hs = [m.altura(x0 + (i + 0.5) * paso / k, z0 + (j + 0.5) * paso / k) for j in range(0, H, paso) for i in range(0, W, paso)]
        hmin, hmax = (min(hs), max(hs)) if hs else (0, 1)
        nivel = m.t.get("agua")
        n = 0
        for j in range(0, H, paso):
            for i in range(0, W, paso):
                h = hs[n]
                n += 1
                if m.fuera(x0 + (i + 0.5) * paso / k, z0 + (j + 0.5) * paso / k):
                    continue
                if isinstance(nivel, (int, float)) and h < nivel and not m.en_base(x0 + (i + 0.5) * paso / k, z0 + (j + 0.5) * paso / k):
                    c = _AGUA
                else:
                    t = 0.0 if hmax - hmin < 1e-6 else (h - hmin) / (hmax - hmin)
                    c = (round(205 - 70 * t), round(215 - 45 * t), round(190 - 80 * t))
                d.rectangle([i, j, i + paso, j + paso], fill=c)
    if m.suelo:
        a, b = a_px(-m.suelo[0] / 2, -m.suelo[1] / 2), a_px(m.suelo[0] / 2, m.suelo[1] / 2)
        d.rectangle([a, b], fill=None if m.t else _BASE, outline=(150, 160, 140), width=2)

    # objetos: lo bajo primero, así lo alto queda encima
    objs = sorted(m.objetos.values(), key=lambda o: o["y1"])
    for o in objs:
        P = [a_px(*p) for p in (o.get("contorno") or o["huella"])]
        if len(P) < 3:
            continue
        c = _color_altura(o["y1"] - m.altura(*espacio._centro(o)))
        if o.get("contorno") and o["base"] in ("habitacion", "suelo", "fundacion"):
            d.polygon(P, fill=tuple(round(v * 0.35 + 255 * 0.65) for v in c), outline=(110, 110, 110))
        else:
            d.polygon(P, fill=c, outline=(60, 60, 60))

    if etiquetas:
        letra, tildes = _letra(max(10, min(16, round(px / 70))))
        ocupado: list[tuple[float, float, float, float]] = []
        for o in sorted(m.objetos.values(), key=lambda o: -(o["tam"][0] * o["tam"][2])):
            if o["base"] == "muro":
                continue
            hx = [p[0] for p in o["huella"]]
            hz = [p[1] for p in o["huella"]]
            if (max(hx) - min(hx)) * k < 28 and (max(hz) - min(hz)) * k < 28:
                continue
            texto = espacio.nombre(o)[:28] if tildes else _ascii(espacio.nombre(o)[:28])
            cx, cz = a_px(*espacio._centro(o))
            caja = d.textbbox((cx, cz), texto, font=letra, anchor="mm")
            if any(not (caja[2] < q[0] or caja[0] > q[2] or caja[3] < q[1] or caja[1] > q[3]) for q in ocupado):
                continue
            ocupado.append(caja)
            d.text((cx, cz), texto, fill=(20, 20, 20), font=letra, anchor="mm", stroke_width=2, stroke_fill=(255, 255, 255))

    # escala y norte
    L = _paso_escala(ancho)
    y = H - 14
    d.line([(12, y), (12 + L * k, y)], fill=(20, 20, 20), width=3)
    d.text((12, y - 14), "%g m" % L, fill=(20, 20, 20))
    d.text((W - 22, 6), "N", fill=(20, 20, 20))
    d.line([(W - 18, 30), (W - 18, 20)], fill=(20, 20, 20), width=2)

    salida = io.BytesIO()
    img.save(salida, "PNG", optimize=True)
    return salida.getvalue()


def leyenda(m: espacio.Mapa, zona: tuple[float, float, float] | None) -> dict:
    x0, z0, x1, z1 = _limites(m, zona)
    return {"x": [round(x0, 2), round(x1, 2)], "z": [round(z0, 2), round(z1, 2)], "norte": "arriba (−Z)", "este": "derecha (+X)",
            "color": "altura de la cara de arriba sobre el terreno: gris 0 m, verde 1 m, amarillo 3 m, naranja 8 m, morado 20 m o más",
            "objetos": len(m.objetos)}
