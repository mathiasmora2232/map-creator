"""Adjuntos del chat: tipo por el contenido, imágenes reducidas y sin metadatos, PDF, modelos como asset privado, motivos claros al
rechazar, privacidad y que lleguen a Claude (el falso) como imagen y documento; en la conversación queda solo la referencia.

Contra un servidor de PRUEBA con el Claude falso (falso_claude.py); necesita Pillow (corre dentro de la imagen de la app):
    python prueba_adjuntos.py http://127.0.0.1:8000
Si hay más de un servidor con la misma base, tienen que compartir la carpeta de archivos (OO_DIR_ARCHIVOS), como en producción.
"""
import io
import sys
import time
from urllib.parse import quote

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402
from PIL import Image  # noqa: E402

sufijo = str(int(time.time() * 1000))
SES = "/api/asistente/sesiones"
ADJ = "/api/asistente/adjuntos"


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    return c


def subir(c, datos, nombre, uso=""):
    return c.j("POST", ADJ + ("?uso=" + uso if uso else ""), cuerpo=datos, cab={"X-Nombre": quote(nombre), "Content-Type": "application/octet-stream"})


def png(w, h, alfa=False, transparente=False):
    im = Image.new("RGBA" if alfa else "RGB", (w, h), (200, 80, 40, 128 if transparente else 255) if alfa else (200, 80, 40))
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def jpg_girada():
    """Foto de 400 × 200 con EXIF «girar 90°»: tiene que quedar de 200 × 400 y sin EXIF."""
    im = Image.new("RGB", (400, 200), (10, 120, 200))
    ex = Image.Exif()
    ex[0x0112] = 6
    ex[0x010F] = "CamaraSecreta"
    b = io.BytesIO()
    im.save(b, "JPEG", exif=ex.tobytes())
    return b.getvalue()


PDF = (b"%PDF-1.4\n1 0 obj<</Type /Catalog /Pages 2 0 R>>endobj\n2 0 obj<</Type /Pages /Kids [3 0 R] /Count 1>>endobj\n"
       b"3 0 obj<</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
OBJ = b"# cubo\no Cubo\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nf 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 2 6 7 3\nf 3 7 8 4\nf 5 1 4 8\n"


def main():
    ana, beto = cuenta("Ana"), cuenta("Beto")

    # imágenes: grande sin alfa → JPG de 1568 px; con alfa de verdad → PNG; EXIF girado y quitado
    st, g = subir(ana, png(3000, 2000, alfa=True), "plano grande.png")
    comprobar(st == 201 and g["clase"] == "imagen" and (g["ancho"], g["alto"]) == (1568, 1045) and g["mini"].startswith("data:image/jpeg"),
              "imagen grande: se reduce a 1568 px y lleva miniatura (%s)" % str((st, g.get("ancho"), g.get("alto")) if isinstance(g, dict) else st))
    st, cab, d = ana.pedir("GET", g["archivo"])
    comprobar(st == 200 and cab.get("content-type") == "image/jpeg", "un PNG con alfa sin usar se guarda como JPG (%s)" % cab.get("content-type"))
    st, t = subir(ana, png(300, 300, alfa=True, transparente=True), "logo.png")
    st2, cab, d = ana.pedir("GET", t["archivo"])
    comprobar(st == 201 and cab.get("content-type") == "image/png", "con transparencia de verdad se queda en PNG")
    st, f = subir(ana, jpg_girada(), "foto.jpg")
    st2, cab, d = ana.pedir("GET", f["archivo"])
    im = Image.open(io.BytesIO(d))
    comprobar(st == 201 and im.size == (200, 400) and b"CamaraSecreta" not in d and not im.getexif(), "foto: girada según su EXIF y sin metadatos")

    # el tipo sale del contenido, no del nombre
    st, x = subir(ana, png(64, 64), "esto-no-es.pdf")
    comprobar(st == 201 and x["clase"] == "imagen", "una imagen llamada .pdf es una imagen")
    st, p = subir(ana, PDF, "plano.pdf")
    comprobar(st == 201 and p["clase"] == "pdf" and p.get("paginas") == 1, "PDF (%s)" % str(p if st != 201 else p.get("paginas")))
    st, m = subir(ana, OBJ, "cubo.obj")
    comprobar(st == 201 and m["clase"] == "modelo" and m.get("asset"), "un .obj queda como modelo (%s)" % str(m if st != 201 else "ok"))
    st, a = ana.j("GET", "/api/biblioteca/assets/" + m["asset"])
    comprobar(st == 200 and a["nombre"] == "cubo" and a.get("visibilidad", "privada") == "privada" and abs(a["tamano_m"][1] - 1) < 0.01,
              "…convertido a .glb y guardado como asset privado de 1 m (%s)" % str((st, a.get("tamano_m")) if isinstance(a, dict) else st))
    comprobar(beto.j("GET", "/api/biblioteca/assets/" + m["asset"])[0] == 404, "…que otra persona no ve")

    # rechazos con motivo
    for datos, nombre, espera, que in [
        (b"PK\x03\x04" + b"\x00" * 60, "informe.docx", "PDF", "un .docx dice que se exporte a PDF"),
        (b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 60, "video.mp4", "captura", "un video pide capturas"),
        ("Hola, esto es una nota".encode(), "nota.png", "pega el texto", "un texto (aunque se llame .png) pide pegarlo"),
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * 40, "rota.png", "dañad", "una imagen rota"),
        (b"Kaydara FBX Binary  \x00", "coche.fbx", ".glb", "un .fbx dice cómo exportarlo"),
        (b"\x00\x00\x00\x18ftypheic" + b"\x00" * 40, "IMG_0001.HEIC", "HEIC", "una foto HEIC explica qué hacer"),
    ]:
        st, r = subir(ana, datos, nombre)
        comprobar(st == 415 and espera.lower() in (r or {}).get("error", "").lower(), "%s (%s)" % (que, str((r or {}).get("error") if isinstance(r, dict) else st)))

    # privado: sin sesión 401; otra persona 404 (ver, borrar, usar)
    comprobar(Cliente().pedir("GET", g["archivo"])[0] == 401, "sin sesión no se ve")
    comprobar(beto.pedir("GET", g["archivo"])[0] == 404 and beto.j("DELETE", ADJ + "/" + g["id"])[0] == 404, "otra persona: 404 al ver y al borrar")

    # guardar como textura
    st, tx = ana.j("POST", ADJ + "/" + f["id"] + "/textura")
    comprobar(st == 200 and str(tx.get("textura", "")).startswith("u:"), "una imagen se guarda como textura propia (%s)" % str(tx))
    st, ts = ana.j("GET", "/api/biblioteca/texturas")
    lista = ts.get("texturas", ts) if isinstance(ts, dict) else ts
    comprobar(st == 200 and any(isinstance(z, dict) and z.get("id") == tx["textura"] for z in lista), "…y aparece en sus texturas")

    # quitar antes de mandar
    st, q = subir(ana, png(50, 50), "quitar.png")
    comprobar(ana.j("DELETE", ADJ + "/" + q["id"])[0] == 200 and ana.pedir("GET", q["archivo"])[0] == 404, "quitar un adjunto antes de mandarlo")

    # mandarlos: a Claude le llegan imagen, documento y el aviso del modelo; en la conversación, solo referencias
    st, s = ana.j("POST", SES, {})
    sid = s["id"]
    st, r = ana.j("POST", "/api/asistente", {"version": 2, "sesion": sid, "desde": 0, "mensaje": "mira esto", "adjuntos": [g["id"], p["id"], m["id"], f["id"]]})
    comprobar(st == 202, "mandar un mensaje con 4 adjuntos (%s)" % str(r if st != 202 else "202"))
    v = {}
    for _ in range(100):
        v = ana.j("GET", SES + "/" + sid)[1]
        if v.get("encargo") and v["encargo"]["estado"] in ("terminado", "error", "detenido"):
            break
        time.sleep(0.2)
    resp = " ".join(b.get("text", "") for mm in v.get("mensajes", []) if mm["role"] == "assistant" for b in mm["content"] if isinstance(b, dict))
    comprobar("Veo 2 imagen(es)" in resp and "image/jpeg" in resp and "['plano.pdf']" in resp, "a Claude le llegan las imágenes y el PDF (%s)" % resp[:200])
    comprobar("asset privado" in resp and m["asset"] in resp and tx["textura"] in resp, "…y el aviso del modelo (con su id) y de la textura")
    usuario = next(mm for mm in v["mensajes"] if mm["role"] == "user")
    refs = [b for b in usuario["content"] if b.get("type") == "adjunto"]
    comprobar(len(refs) == 4 and not any("data" in b for b in refs) and refs[0]["nombre"] == "plano grande.png", "en la conversación queda solo la referencia (sin los bytes)")
    comprobar(ana.j("DELETE", ADJ + "/" + g["id"])[0] == 409, "un adjunto ya mandado no se borra")
    st, s2 = beto.j("POST", SES, {})
    st, r = beto.j("POST", "/api/asistente", {"version": 2, "sesion": s2["id"], "desde": 0, "mensaje": "robo", "adjuntos": [g["id"]]})
    comprobar(st == 404, "nadie puede mandar los adjuntos de otra persona (%s)" % st)
    st, r = ana.j("POST", "/api/asistente", {"version": 2, "sesion": sid, "desde": v.get("n_mensajes", 2), "mensaje": "muchos", "adjuntos": [x["id"]] * 6})
    comprobar(st == 400, "como mucho 5 por mensaje")

    print("\nfallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    main()
