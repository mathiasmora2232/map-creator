"""Miniaturas reales de los mapas: subir (se recodifica a WebP, máximo 640×360), la URL con versión en la lista, caché, quitar,
permisos (lector ve pero no sube, ajeno nada), tipos que no son imagen, tamaño máximo y duplicar con la miniatura.

    python api/pruebas/prueba_miniaturas.py http://127.0.0.1:8000
"""
import io
import sys
import time
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"


def cuenta(nombre):
    c, email = Cliente(), f"{nombre}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, email


def imagen(fmt, w=1200, h=700):
    b = io.BytesIO()
    Image.new("RGB", (w, h), (40, 120, 200)).save(b, fmt)
    return b.getvalue()


def lista(c, pid):
    st, ps = c.j("GET", "/api/proyectos")
    return next((p for p in ps if p["id"] == pid), None)


ana, _ = cuenta("ana")
lec, email_lec = cuenta("lector")
ajeno, _ = cuenta("ajeno")
st, p = ana.j("POST", "/api/proyectos", {"nombre": "Casa con vista", "plantilla": "vacio"})
pid = p["id"]
R = "/api/proyectos/%s/miniatura" % pid
ana.j("POST", "/api/proyectos/%s/miembros" % pid, {"email": email_lec, "rol": "lector"})

comprobar(lista(ana, pid).get("miniatura") is None, "un mapa nuevo no tiene miniatura (el panel pone el plano)")
st, _, _ = ana.pedir("GET", R)
comprobar(st == 404, "sin miniatura: 404")

st, r = ana.j("PUT", R, cuerpo=imagen("PNG"), cab={"Content-Type": "image/png"})
comprobar(st == 200 and r["miniatura"].startswith(R + "?v="), "subir un PNG: devuelve la URL con versión")
url = r["miniatura"]
comprobar(lista(ana, pid).get("miniatura") == url, "la lista de mapas trae la misma URL")
st, cab, datos = ana.pedir("GET", url)
im = Image.open(io.BytesIO(datos))
comprobar(st == 200 and im.format == "WEBP" and cab.get("content-type") == "image/webp", "se sirve como WebP")
comprobar(im.size[0] <= 640 and im.size[1] <= 360, "reducida a 640×360 como máximo (%d×%d)" % im.size)
comprobar("immutable" in cab.get("cache-control", "") and "private" in cab.get("cache-control", ""), "caché privada e inmutable")

st, _, _ = lec.pedir("GET", url)
comprobar(st == 200, "un lector la ve")
st, _ = lec.j("PUT", R, cuerpo=imagen("JPEG"), cab={"Content-Type": "image/jpeg"})
comprobar(st in (403, 404), "un lector no la cambia (%d)" % st)
st, _, _ = ajeno.pedir("GET", url)
comprobar(st in (403, 404), "un ajeno no la ve (%d)" % st)
st, _, _ = Cliente().pedir("GET", url)
comprobar(st == 401, "sin sesión: 401")

st, _ = ana.j("PUT", R, cuerpo=b"<svg xmlns='http://www.w3.org/2000/svg'/>", cab={"Content-Type": "image/png"})
comprobar(st == 400, "algo que no es imagen (aunque diga PNG): 400")
st, _ = ana.j("PUT", R, cuerpo=b"", cab={"Content-Type": "image/webp"})
comprobar(st == 400, "vacía: 400")
st, _ = ana.j("PUT", R, cuerpo=b"\0" * 500_000, cab={"Content-Type": "image/webp"})
comprobar(st == 413, "más de 400 KB: 413")

time.sleep(1.1)
st, r2 = ana.j("PUT", R, cuerpo=imagen("WEBP", 480, 270), cab={"Content-Type": "image/webp"})
comprobar(st == 200 and r2["miniatura"] != url, "subir otra cambia la versión de la URL")

st, copia = ana.j("POST", "/api/proyectos/%s/duplicar" % pid)
comprobar(st == 201 and copia.get("miniatura"), "la copia trae la miniatura")
st, _, _ = ana.pedir("GET", copia["miniatura"])
comprobar(st == 200, "y el archivo de la copia existe")

st, _ = ana.j("DELETE", R)
comprobar(st == 200 and lista(ana, pid).get("miniatura") is None, "quitarla (mapa vacío) vuelve al plano")
st, _, _ = ana.pedir("GET", R)
comprobar(st == 404, "después de quitarla: 404")

print("\n%d fallos" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
