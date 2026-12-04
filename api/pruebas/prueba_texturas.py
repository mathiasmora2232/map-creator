"""Prueba de las texturas (parte G) contra un servidor de PRUEBA: crea cuentas, sube imágenes y genera modelos.

- Sin sesión no se ve ninguna textura (ni la lista ni las imágenes).
- Lo que se sube se comprueba por su contenido, se recomprime y pierde los metadatos (GPS, cámara). Es privado hasta publicar un asset
  que lo usa; publicada no se puede borrar.
- Un modelo con texturas (de la base y propia, una por cara) lleva las imágenes y sus coordenadas dentro del .glb.

Necesita Pillow (para fabricar las imágenes de prueba), que ya va en la imagen:
    podman run --rm --pod <pod> -v ./api/pruebas:/pruebas:ro localhost/map-creator:dev python /pruebas/prueba_texturas.py http://127.0.0.1:8000
"""
import io
import json
import struct
import sys
import time

from PIL import Image

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

sufijo = str(int(time.time() * 1000))


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-tx-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    return c


def jpg_con_gps(ancho=1600, alto=1200) -> bytes:
    im = Image.new("RGB", (ancho, alto))
    for x in range(0, ancho, 40):
        for y in range(0, alto, 40):
            im.paste((180 if (x + y) // 40 % 2 else 90, 60, 40), (x, y, x + 40, y + 40))
    exif = Image.Exif()
    exif[0x010F] = "CamaraSecreta"           # marca de la cámara
    exif[0x8825] = {1: "N", 2: (40.0, 26.0, 46.0)}   # GPS
    b = io.BytesIO()
    im.save(b, "JPEG", exif=exif.tobytes())
    return b.getvalue()


def glb_json(datos: bytes) -> dict:
    n = struct.unpack("<I", datos[12:16])[0]
    return json.loads(datos[20:20 + n])


def main():
    ana, beto, anon = cuenta("Ana"), cuenta("Beto"), Cliente()

    # ── sin sesión, nada ──
    malas = [r for r in ("/api/biblioteca/texturas", "/api/biblioteca/texturas/ladrillo/color.jpg") if anon.pedir("GET", r)[0] != 401]
    comprobar(not malas, "sin sesión no se ve ninguna textura %s" % (malas or ""))

    # ── las de la base ──
    st, lista = ana.j("GET", "/api/biblioteca/texturas")
    ids = {t["id"] for t in lista or []}
    comprobar(st == 200 and {"madera_clara", "ladrillo", "tela", "cuero", "acero_galvanizado", "piedra"} <= ids, "texturas de la base (%d)" % len(ids))
    st, cab, img = ana.pedir("GET", "/api/biblioteca/texturas/ladrillo/color.jpg")
    st2, _, _ = ana.pedir("GET", "/api/biblioteca/texturas/ladrillo/normal.jpg")
    comprobar(st == 200 and img[:2] == b"\xff\xd8" and st2 == 200, "imagen de color y de relieve de una textura base")

    # ── subir: se mira el contenido, no el nombre ──
    st, e = ana.j("POST", "/api/biblioteca/texturas", cuerpo=b"esto no es una imagen" * 50, cab={"X-Nombre": "falsa.png"})
    comprobar(st == 400, "un archivo que no es imagen (aunque se llame .png) no entra")
    b = io.BytesIO()
    Image.new("RGB", (7000, 40)).save(b, "PNG")
    st, e = ana.j("POST", "/api/biblioteca/texturas", cuerpo=b.getvalue(), cab={"X-Nombre": "larga.png"})
    comprobar(st == 400, "una imagen demasiado grande de lado no entra")
    b = io.BytesIO()
    Image.new("RGB", (64, 64)).save(b, "GIF")
    st, e = ana.j("POST", "/api/biblioteca/texturas", cuerpo=b.getvalue(), cab={"X-Nombre": "anim.gif"})
    comprobar(st == 400, "formatos que no son JPG, PNG o WebP no entran")
    st, t = ana.j("POST", "/api/biblioteca/texturas", cuerpo=jpg_con_gps(), cab={"X-Nombre": "mis%20baldosas.jpg"})
    comprobar(st == 201 and t["id"].startswith("u:") and t["nombre"] == "mis baldosas" and max(t["ancho"], t["alto"]) <= 1024,
              "subir una foto: se reduce a 1024 px como mucho")
    tid = t["id"]
    st, _, img = ana.pedir("GET", "/api/biblioteca/texturas/%s/color.jpg" % tid)
    meta = Image.open(io.BytesIO(img)).getexif()
    comprobar(st == 200 and not meta and b"CamaraSecreta" not in img, "la imagen guardada no lleva metadatos (ni GPS ni cámara)")
    st, _, _ = beto.pedir("GET", "/api/biblioteca/texturas/%s/color.jpg" % tid)
    comprobar(st == 404, "otra persona no ve una textura privada")

    # ── modelo con texturas ──
    pz = [{"forma": "caja", "nombre": "Muro", "centro": [0, 0.5, 0], "tamano": [2, 1, 0.3], "color": "#999999",
           "textura": {"id": "ladrillo", "escala": 0.8}, "caras": {"arriba": {"id": tid, "giro": 90}}},
          {"forma": "cilindro", "nombre": "Poste", "centro": [1.3, 0.6, 0], "tamano": [0.2, 1.2, 0.2], "color": "#555555", "textura": "metal_oxidado"}]
    st, r = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Muro con remate", "piezas": pz})
    comprobar(st == 200, "crear un modelo con texturas %s" % ("" if st == 200 else r))
    aid = r["asset"]["id"]
    st, _, glb = ana.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    g = glb_json(glb)
    prims = g["meshes"][0]["primitives"]
    comprobar(len(g.get("images", [])) >= 5 and sum("TEXCOORD_0" in p["attributes"] for p in prims) == 3,
              "el .glb lleva las imágenes y las coordenadas (%d imágenes, %d materiales)" % (len(g.get("images", [])), len(prims)))
    st, p = ana.j("GET", "/api/biblioteca/assets/%s/piezas" % aid)
    comprobar(p["piezas"][0]["caras"]["arriba"]["id"] == tid and p["piezas"][1]["textura"]["id"] == "metal_oxidado",
              "las piezas guardan su textura para volver a editarlas")
    st, e = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "X", "piezas": [{"forma": "caja", "textura": "no-existe"}]})
    comprobar(st == 400 and "no existe" in e["error"], "una textura que no existe da un error claro")
    st, e = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "X", "piezas": [{"forma": "esfera", "caras": {"arriba": "ladrillo"}}]})
    comprobar(st == 400, "una textura por cara solo vale en cajas")

    # ── publicar el asset publica sus texturas; publicada no se borra ──
    ana.j("POST", "/api/biblioteca/assets/%s/publicar" % aid)
    st, _, _ = beto.pedir("GET", "/api/biblioteca/texturas/%s/color.jpg" % tid)
    comprobar(st == 200, "al publicar el asset, su textura se ve con él")
    st, _ = ana.j("DELETE", "/api/biblioteca/texturas/%s" % tid)
    comprobar(st == 409, "una textura publicada no se puede borrar")
    st, t2 = ana.j("POST", "/api/biblioteca/texturas", cuerpo=jpg_con_gps(200, 200), cab={"X-Nombre": "otra.jpg"})
    st, _ = ana.j("DELETE", "/api/biblioteca/texturas/%s" % t2["id"])
    st2, _, _ = ana.pedir("GET", "/api/biblioteca/texturas/%s/color.jpg" % t2["id"])
    comprobar(st == 200 and st2 == 404, "borrar una textura propia sin publicar")

    print("\nFallos:", cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


main()
