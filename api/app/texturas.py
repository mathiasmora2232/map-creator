"""Texturas de las piezas: las de la base (api/texturas/, hechas con el mismo código que el editor, sin licencias de terceros) y las
que sube cada persona (tabla texturas, privadas hasta que publica un asset que las usa).

Una pieza lleva  "textura": {"id": "madera_clara" | "u:<uuid>", "escala": 1, "giro": 0, "mover": [0, 0], "tinte": "", "brillo": 0}
y, si es una caja, "caras": {"arriba": {...}, ...} para cambiar alguna cara. Sin textura, todo queda como antes.

Las imágenes que se suben se comprueban por su contenido (no por el nombre), se limitan en tamaño y medidas, se recomprimen a JPEG
(sin metadatos: ni GPS ni cámara) y se les calcula un mapa de relieve.
"""
import io
import json
import re
from pathlib import Path

DIR_BASE = Path(__file__).resolve().parent.parent / "texturas"
MAX_SUBIDA = 8 * 1024 * 1024          # bytes del archivo que se sube
MAX_LADO_ENTRADA = 6000               # px
MIN_LADO = 32
LADO_GUARDADO = 1024                  # se reduce a esto como mucho
MAX_POR_PERSONA = 60
MAX_POR_MODELO = 8                    # texturas distintas en un mismo modelo
ID_USUARIO = re.compile(r"^u:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$")
_BASE: dict | None = None


class ErrorTextura(ValueError):
    pass


def base() -> dict:
    """{id: {nombre, color_medio, escala, rugosidad, metal, normal}} de las texturas de la base."""
    global _BASE
    if _BASE is None:
        try:
            _BASE = json.loads((DIR_BASE / "texturas.json").read_text())
        except (OSError, ValueError):
            _BASE = {}
    return _BASE


def es_base(tid: str) -> bool:
    return tid in base()


def uuid_de(tid: str) -> str | None:
    m = ID_USUARIO.match(tid or "")
    return m.group(1) if m else None


def _num(v, defecto, lo, hi, campo):
    if v is None:
        return defecto
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise ErrorTextura("textura.%s tiene que ser un número." % campo)
    if x != x:
        raise ErrorTextura("textura.%s no es un número." % campo)
    return max(lo, min(hi, x))


def validar(t) -> dict | None:
    """Ajustes de una textura ya limpios, o None si no lleva."""
    if t in (None, "", False):
        return None
    if isinstance(t, str):
        t = {"id": t}
    if not isinstance(t, dict):
        raise ErrorTextura("textura es un objeto {id, escala, giro, mover, tinte, brillo}.")
    tid = str(t.get("id") or "").strip()
    if not (es_base(tid) or uuid_de(tid)):
        raise ErrorTextura("textura «%s» no existe. Las de la base: %s (o «u:<id>» de una tuya)." % (tid[:40], ", ".join(base())))
    escala_def = float(base().get(tid, {}).get("escala") or 1)
    mover = t.get("mover") or [0, 0]
    if not isinstance(mover, (list, tuple)) or len(mover) != 2:
        raise ErrorTextura("textura.mover es [u, v].")
    tinte = str(t.get("tinte") or "").strip().lower()
    if tinte and not re.fullmatch(r"#[0-9a-f]{6}", tinte):
        raise ErrorTextura("textura.tinte es un color #rrggbb.")
    return {"id": tid, "escala": round(_num(t.get("escala"), escala_def, 0.02, 50, "escala"), 4),
            "giro": round(_num(t.get("giro"), 0, -360, 360, "giro"), 2),
            "mover": [round(_num(mover[0], 0, -1, 1, "mover"), 4), round(_num(mover[1], 0, -1, 1, "mover"), 4)],
            "tinte": tinte, "brillo": round(_num(t.get("brillo"), 0, 0, 1, "brillo"), 3)}


def a_json(t: dict | None) -> dict | None:
    """Sin los valores por defecto (lo que se guarda para volver a editar)."""
    if not t:
        return None
    d = {"id": t["id"]}
    if abs(t["escala"] - float(base().get(t["id"], {}).get("escala") or 1)) > 1e-6:
        d["escala"] = t["escala"]
    for k in ("giro", "brillo"):
        if t[k]:
            d[k] = t[k]
    if any(t["mover"]):
        d["mover"] = t["mover"]
    if t["tinte"]:
        d["tinte"] = t["tinte"]
    return d


def ids_de(piezas: list) -> set:
    """Las texturas que usan unas piezas (sin validar todavía)."""
    out = set()
    for p in piezas or []:
        if not isinstance(p, dict):
            continue
        for t in [p.get("textura")] + list((p.get("caras") or {}).values() if isinstance(p.get("caras"), dict) else []):
            tid = t.get("id") if isinstance(t, dict) else t if isinstance(t, str) else None
            if tid:
                out.add(str(tid))
    return out


def archivos_base(tid: str) -> tuple[Path, Path | None]:
    c, n = DIR_BASE / ("%s_color.jpg" % tid), DIR_BASE / ("%s_normal.jpg" % tid)
    return c, (n if n.exists() else None)


# ───────────── subir una imagen propia ─────────────

def procesar(datos: bytes) -> tuple[bytes, bytes, int, int]:
    """Imagen subida → (color.jpg, normal.jpg, ancho, alto). Lanza ErrorTextura si no es una imagen válida."""
    if len(datos) > MAX_SUBIDA:
        raise ErrorTextura("La imagen pesa más de %d MB." % (MAX_SUBIDA // 1024 // 1024))
    try:
        from PIL import Image, ImageFilter, ImageOps
    except ImportError:
        raise ErrorTextura("Este servidor no puede procesar imágenes (falta Pillow).")
    Image.MAX_IMAGE_PIXELS = MAX_LADO_ENTRADA * MAX_LADO_ENTRADA
    try:
        im = Image.open(io.BytesIO(datos))
        formato = im.format
        if formato not in ("JPEG", "PNG", "WEBP"):
            raise ErrorTextura("Solo se aceptan imágenes JPG, PNG o WebP (esta es «%s»)." % (formato or "desconocido"))
        if max(im.size) > MAX_LADO_ENTRADA or min(im.size) < MIN_LADO:
            raise ErrorTextura("La imagen tiene que medir entre %d y %d px de lado." % (MIN_LADO, MAX_LADO_ENTRADA))
        im.load()
    except ErrorTextura:
        raise
    except Exception:
        raise ErrorTextura("El archivo no es una imagen válida.")
    im = ImageOps.exif_transpose(im)           # respeta la orientación de la foto antes de tirar los metadatos
    if im.mode in ("RGBA", "LA", "P"):
        fondo = Image.new("RGB", im.size, (255, 255, 255))
        im = im.convert("RGBA")
        fondo.paste(im, mask=im.split()[3])
        im = fondo
    else:
        im = im.convert("RGB")
    im.thumbnail((LADO_GUARDADO, LADO_GUARDADO), Image.LANCZOS)
    color = io.BytesIO()
    im.save(color, "JPEG", quality=85, optimize=True)   # sin exif ni icc: se guardan solo los píxeles
    # relieve: bordes horizontales y verticales del gris → mapa de normales (R = x, G = y, B = hacia fuera)
    gris = im.convert("L").filter(ImageFilter.GaussianBlur(1))
    kx = ImageFilter.Kernel((3, 3), [-1, 0, 1, -2, 0, 2, -1, 0, 1], scale=4, offset=128)
    ky = ImageFilter.Kernel((3, 3), [-1, -2, -1, 0, 0, 0, 1, 2, 1], scale=4, offset=128)
    r, g = gris.filter(kx), gris.filter(ky)
    normal = Image.merge("RGB", (r, ImageOps.invert(g), Image.new("L", im.size, 255)))
    nb = io.BytesIO()
    normal.save(nb, "JPEG", quality=85)
    return color.getvalue(), nb.getvalue(), im.size[0], im.size[1]


def color_medio(jpg: bytes) -> str:
    try:
        from PIL import Image
        r, g, b = Image.open(io.BytesIO(jpg)).convert("RGB").resize((1, 1), Image.BOX).getpixel((0, 0))
        return "#%02x%02x%02x" % (r, g, b)
    except Exception:
        return "#999999"
