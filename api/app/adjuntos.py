"""Adjuntos del chat del asistente: imágenes, PDF y modelos 3D.

- El tipo se mira por el CONTENIDO (cabecera del archivo), nunca por la extensión. Lo que no sirve se rechaza con el motivo y qué hacer
  («un .docx: expórtalo a PDF»).
- Imágenes: se abren con Pillow, se giran según su EXIF, se guardan sin metadatos y como mucho a 1568 px de lado: así cuestan unos
  1600 tokens a Claude y se ven bien. Con alfa se quedan en PNG; si no, JPG. Además una miniatura para el chat.
- PDF: se guardan tal cual (hasta 10 MB); Claude los lee como documento.
- Modelos: .glb tal cual, .gltf de un solo archivo (búfer dentro) y .obj (se convierte a .glb): quedan como asset privado en Mis assets.
- En la conversación se guarda solo una referencia ({"type": "adjunto", "id": …}); `para_api` la cambia por el bloque de imagen,
  documento o texto al llamar a Claude. Siempre igual para el mismo archivo, así no rompe la caché ni las firmas de los bloques thinking.
Sin red ni Claude: se prueba con api/pruebas/prueba_adjuntos.py.
"""
import base64
import io
import json
import math
import re

MAX_SUBIDA = 15 * 1024 * 1024
MAX_PDF = 10 * 1024 * 1024
LADO_CLAUDE = 1568
LADO_MINI = 160
MAX_POR_MENSAJE = 5
MAX_LADO_ENTRADA = 12000


class ErrorAdjunto(Exception):
    """El archivo no sirve; el texto dice por qué y qué hacer."""


# ───────────── reconocer por el contenido ─────────────
def _parece_obj(datos: bytes) -> bool:
    try:
        txt = datos[:200_000].decode("utf-8")
    except UnicodeDecodeError:
        return False
    lineas = [ln.strip() for ln in txt.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    return bool(lineas) and any(ln.startswith("v ") for ln in lineas[:200]) and any(ln.startswith("f ") for ln in lineas) \
        and all(re.match(r"^(v|vn|vt|vp|f|l|o|g|s|usemtl|mtllib|p)\b", ln) for ln in lineas[:300])


def _parece_gltf(datos: bytes) -> bool:
    if datos.lstrip()[:1] != b"{":
        return False
    try:
        j = json.loads(datos)
    except ValueError:
        return False
    return isinstance(j, dict) and isinstance(j.get("asset"), dict) and "version" in j["asset"]


def clasificar(datos: bytes) -> tuple[str, str]:
    """(clase, formato): ('imagen', 'PNG'|'JPEG'|'WEBP'|'GIF'), ('pdf', 'pdf'), ('modelo', 'glb'|'gltf'|'obj'). Si no, ErrorAdjunto con el motivo."""
    if not datos:
        raise ErrorAdjunto("El archivo está vacío.")
    c = datos[:16]
    if c.startswith(b"\x89PNG\r\n\x1a\n"):
        return "imagen", "PNG"
    if c.startswith(b"\xff\xd8\xff"):
        return "imagen", "JPEG"
    if c[:4] == b"RIFF" and c[8:12] == b"WEBP":
        return "imagen", "WEBP"
    if c[:6] in (b"GIF87a", b"GIF89a"):
        return "imagen", "GIF"
    if c.startswith(b"%PDF-"):
        return "pdf", "pdf"
    if c[:4] == b"glTF":
        return "modelo", "glb"
    if c[4:8] == b"ftyp":
        marca = c[8:12]
        if marca in (b"heic", b"heix", b"mif1", b"msf1", b"hevc"):
            raise ErrorAdjunto("Las fotos HEIC del iPhone no se pueden leer aquí: guárdala como JPG (o en el iPhone: Ajustes → Cámara → Formatos → Más compatible).")
        if marca == b"avif":
            raise ErrorAdjunto("Las imágenes AVIF no se leen aquí: conviértela a JPG o PNG.")
        raise ErrorAdjunto("Los videos no se pueden mandar al asistente: saca una o varias capturas y adjúntalas.")
    if c[:4] == b"\x1aE\xdf\xa3":
        raise ErrorAdjunto("Los videos no se pueden mandar al asistente: saca una o varias capturas y adjúntalas.")
    if c[:4] == b"PK\x03\x04":
        raise ErrorAdjunto("Es un archivo comprimido (.zip, .docx, .xlsx, .pptx…): el asistente no lo puede abrir. Un documento, expórtalo a PDF; "
                           "unas imágenes o un modelo, adjúntalos sueltos.")
    if c.startswith(b"Kaydara FBX"):
        raise ErrorAdjunto("Los .fbx no se leen aquí: expórtalo como .glb (en Blender: Archivo → Exportar → glTF 2.0, formato binario).")
    if c[:5] == b"solid" or (len(datos) > 84 and len(datos) == 84 + 50 * int.from_bytes(datos[80:84], "little")):
        raise ErrorAdjunto("Los .stl no se leen aquí: expórtalo como .glb (en Blender: Archivo → Exportar → glTF 2.0).")
    if c.startswith(b"BM"):
        raise ErrorAdjunto("Los .bmp no se leen aquí: guárdala como PNG o JPG.")
    if c[:4] in (b"II*\x00", b"MM\x00*"):
        raise ErrorAdjunto("Las imágenes TIFF no se leen aquí: guárdala como PNG o JPG.")
    cab = datos[:400].lstrip().lower()
    if cab.startswith(b"<svg") or (cab.startswith(b"<?xml") and b"<svg" in datos[:2000].lower()):
        raise ErrorAdjunto("Los SVG no se mandan tal cual: expórtalo como PNG.")
    if _parece_gltf(datos):
        return "modelo", "gltf"
    if _parece_obj(datos):
        return "modelo", "obj"
    try:
        datos[:4000].decode("utf-8")
        raise ErrorAdjunto("Es un archivo de texto: pega el texto directamente en el mensaje.")
    except UnicodeDecodeError:
        pass
    raise ErrorAdjunto("No se reconoce el archivo. Se pueden adjuntar imágenes (JPG, PNG, WebP, GIF), PDF y modelos 3D (.glb, .gltf de un solo archivo u .obj).")


# ───────────── imágenes ─────────────
def procesar_imagen(datos: bytes) -> dict:
    """→ {"datos", "mime", "ancho", "alto", "mini"}: girada según EXIF, sin metadatos, como mucho LADO_CLAUDE px."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raise ErrorAdjunto("Este servidor no puede procesar imágenes (falta Pillow).")
    Image.MAX_IMAGE_PIXELS = MAX_LADO_ENTRADA * MAX_LADO_ENTRADA
    try:
        im = Image.open(io.BytesIO(datos))
        if max(im.size) > MAX_LADO_ENTRADA:
            raise ErrorAdjunto("La imagen es enorme (más de %d px de lado): redúcela antes de adjuntarla." % MAX_LADO_ENTRADA)
        im.load()
    except ErrorAdjunto:
        raise
    except Exception:
        raise ErrorAdjunto("El archivo dice ser una imagen pero está dañado o no se puede abrir.")
    im = ImageOps.exif_transpose(im)
    alfa = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    im = im.convert("RGBA" if alfa else "RGB")
    if alfa and im.getextrema()[3][0] == 255:     # canal alfa que no se usa: mejor JPG
        im, alfa = im.convert("RGB"), False
    im.thumbnail((LADO_CLAUDE, LADO_CLAUDE), Image.LANCZOS)
    out = io.BytesIO()
    if alfa:
        im.save(out, "PNG", optimize=True)
    else:
        im.save(out, "JPEG", quality=85, optimize=True)      # sin exif ni icc: solo los píxeles
    mini = im.copy()
    mini.thumbnail((LADO_MINI, LADO_MINI), Image.LANCZOS)
    mb = io.BytesIO()
    mini.convert("RGB").save(mb, "JPEG", quality=75)
    return {"datos": out.getvalue(), "mime": "image/png" if alfa else "image/jpeg", "ancho": im.size[0], "alto": im.size[1],
            "mini": "data:image/jpeg;base64," + base64.b64encode(mb.getvalue()).decode()}


def comprobar_pdf(datos: bytes) -> int:
    """Páginas aproximadas (cuenta /Type /Page). Rechaza los que pasan de MAX_PDF o no terminan como un PDF."""
    if len(datos) > MAX_PDF:
        raise ErrorAdjunto("El PDF pesa más de %d MB: divídelo o adjunta solo las páginas que importan." % (MAX_PDF // 1048576))
    if b"%%EOF" not in datos[-2048:]:
        raise ErrorAdjunto("El PDF está cortado o dañado (no termina como un PDF).")
    if b"/Encrypt" in datos[:4096] or b"/Encrypt" in datos[-4096:]:
        raise ErrorAdjunto("El PDF tiene contraseña: guárdalo sin protección y vuelve a adjuntarlo.")
    paginas = len(re.findall(rb"/Type\s*/Page[^s]", datos))
    if paginas > 100:
        raise ErrorAdjunto("El PDF tiene %d páginas y Claude lee como mucho 100: adjunta solo las que importan." % paginas)
    return paginas


# ───────────── modelos → .glb ─────────────
def gltf_a_glb(datos: bytes) -> bytes:
    """.gltf con un solo búfer dentro (data:…base64) → .glb. Con archivos aparte no se puede: no llegan."""
    import struct
    j = json.loads(datos)
    bufs = j.get("buffers") or []
    if len(bufs) != 1 or not str(bufs[0].get("uri", "")).startswith("data:"):
        raise ErrorAdjunto("Este .gltf usa archivos aparte (.bin, texturas) que no llegaron: expórtalo como .glb (todo en un archivo).")
    if any(str(i.get("uri", "")) and not str(i.get("uri", "")).startswith("data:") for i in j.get("images") or []):
        raise ErrorAdjunto("Este .gltf tiene texturas en archivos aparte: expórtalo como .glb (todo en un archivo).")
    try:
        bin_ = base64.b64decode(bufs[0]["uri"].split(",", 1)[1])
    except (ValueError, IndexError):
        raise ErrorAdjunto("El búfer del .gltf está dañado.")
    del bufs[0]["uri"]
    bufs[0]["byteLength"] = len(bin_)
    bin_ += b"\x00" * ((4 - len(bin_) % 4) % 4)
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    return (struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack("<I4s", len(js), b"JSON") + js
            + struct.pack("<I4s", len(bin_), b"BIN\x00") + bin_)


def obj_a_grupos(datos: bytes, max_tri: int = 200_000) -> dict:
    """.obj → grupos de modelos.glb (un material gris, normales planas). Las caras de más de 3 lados se abren en abanico."""
    vs, tris = [], []
    for ln in datos.decode("utf-8", "replace").splitlines():
        p = ln.split()
        if not p:
            continue
        if p[0] == "v" and len(p) >= 4:
            vs.append(tuple(float(x) for x in p[1:4]))
        elif p[0] == "f" and len(p) >= 4:
            idx = []
            for q in p[1:]:
                k = int(q.split("/")[0])
                idx.append(k - 1 if k > 0 else len(vs) + k)
            for i in range(1, len(idx) - 1):
                tris.append((idx[0], idx[i], idx[i + 1]))
            if len(tris) > max_tri:
                raise ErrorAdjunto("El .obj tiene más de %d triángulos: simplifícalo (en Blender: modificador Decimate) y expórtalo como .glb." % max_tri)
    if not vs or not tris or any(not all(math.isfinite(c) for c in v) for v in vs):
        raise ErrorAdjunto("El .obj no tiene caras que se puedan dibujar.")
    if any(not (0 <= i < len(vs)) for t in tris for i in t):
        raise ErrorAdjunto("El .obj tiene caras que apuntan a vértices que no existen.")
    v, n, t = [], [], []
    for a, b, c in tris:
        A, B, C = vs[a], vs[b], vs[c]
        u, w = [B[k] - A[k] for k in range(3)], [C[k] - A[k] for k in range(3)]
        nx, ny, nz = u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]
        L = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        base = len(v)
        v += [A, B, C]
        n += [(nx / L, ny / L, nz / L)] * 3
        t.append((base, base + 1, base + 2))
    return {"obj": {"mat": ((190, 190, 190), 0.7, 0.0, 1.0, False, None), "v": v, "n": n, "t": t, "o": [1.0] * len(v)}}


# ───────────── para Claude ─────────────
def referencia(fila: dict) -> dict:
    """Lo que queda guardado en la conversación (sin los bytes)."""
    r = {"type": "adjunto", "id": str(fila["id"]), "clase": fila["clase"], "nombre": fila["nombre"]}
    for k in ("ancho", "alto", "paginas"):
        if fila.get(k):
            r[k] = fila[k]
    if fila.get("asset_id"):
        r["asset"] = str(fila["asset_id"])
    if fila.get("textura_id"):
        r["textura"] = "u:%s" % fila["textura_id"]
    return r


def bloques_para_claude(ref: dict, bruto: bytes | None, mime: str | None) -> list:
    """Referencia guardada → bloques de la API (imagen, documento o texto). Siempre lo mismo para el mismo archivo."""
    nombre = str(ref.get("nombre") or "adjunto")[:120]
    if ref.get("clase") == "modelo":
        return [{"type": "text", "text": "<adjunto>Modelo 3D «%s» guardado como asset privado en Mis assets (id %s). Úsalo con sus herramientas "
                                         "(colócalo en el mapa, míralo o cámbialo).</adjunto>" % (nombre, ref.get("asset") or "?")}]
    if bruto is None:
        return [{"type": "text", "text": "<adjunto>«%s» ya no está disponible (se borró).</adjunto>" % nombre}]
    datos = base64.b64encode(bruto).decode()
    if ref.get("clase") == "pdf":
        return [{"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": datos}, "title": nombre}]
    nota = "<adjunto>Imagen «%s» (%s×%s px)" % (nombre, ref.get("ancho", "?"), ref.get("alto", "?"))
    if ref.get("textura"):
        nota += "; también quedó guardada como textura propia con id %s: úsala con ese id donde se pueda elegir una textura" % ref["textura"]
    return [{"type": "image", "source": {"type": "base64", "media_type": mime or "image/jpeg", "data": datos}}, {"type": "text", "text": nota + ".</adjunto>"}]
