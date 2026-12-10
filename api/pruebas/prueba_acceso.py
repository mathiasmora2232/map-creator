"""«Pedir acceso» desde la portada: pública, sin duplicados por correo, campo trampa, no descubre quién tiene cuenta, datos validados, y la
lista y los estados en Administración (solo el administrador).

Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test:
    python api/pruebas/prueba_acceso.py http://127.0.0.1:8000
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"


def entrar(email, nombre="Persona"):
    c = Cliente()
    st, _ = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    if st != 200:
        st, _ = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    assert st == 200, st
    return c


admin = entrar("admin-prueba@prueba.test", "Admin de prueba")
normal = entrar(f"normal-{suf}@prueba.test")
anon = Cliente()
correo = f"interesada-{suf}@prueba.test"


def mias():
    st, r = admin.j("GET", "/api/admin/solicitudes")
    assert st == 200, (st, r)
    return [s for s in r["solicitudes"] if s["email"] == correo], r["pendientes"]


st, r = anon.j("POST", "/api/acceso", {"nombre": "Laura Interesada", "email": correo, "mensaje": "Hago niveles para un juego de terror."})
comprobar(st == 200 and r["ok"], "pedir acceso sin cuenta ni sesión")
lista, pend = mias()
comprobar(len(lista) == 1 and lista[0]["estado"] == "pendiente" and pend >= 1, "el administrador la ve pendiente")
st, _ = anon.j("POST", "/api/acceso", {"nombre": "Laura Interesada", "email": correo.upper(), "mensaje": "Otra vez, con más detalle."})
lista, _ = mias()
comprobar(st == 200 and len(lista) == 1 and lista[0]["mensaje"] == "Otra vez, con más detalle.", "repetirla no la duplica (actualiza el mensaje)")

st, r = anon.j("POST", "/api/acceso", {"nombre": "Robot", "email": f"robot-{suf}@prueba.test", "sitio_web": "http://spam.test"})
st2, todas = admin.j("GET", "/api/admin/solicitudes")
comprobar(st == 200 and r["ok"] and not any(s["email"] == f"robot-{suf}@prueba.test" for s in todas["solicitudes"]),
          "con el campo trampa relleno contesta igual y no guarda nada")
st, r = anon.j("POST", "/api/acceso", {"nombre": "Ya Tengo", "email": f"normal-{suf}@prueba.test"})
st2, todas = admin.j("GET", "/api/admin/solicitudes")
comprobar(st == 200 and r["ok"] and not any(s["email"] == f"normal-{suf}@prueba.test" for s in todas["solicitudes"]),
          "un correo con cuenta: misma respuesta (no se descubre) y no se guarda")
for malo, texto in (({"nombre": "A", "email": "a@b.co"}, "nombre de una letra"), ({"nombre": "Ana", "email": "no-es-correo"}, "correo inválido"),
                    ({"nombre": "Ana", "email": "a@b.co", "mensaje": "x" * 700}, "mensaje de más de 600")):
    st, _ = anon.j("POST", "/api/acceso", malo)
    comprobar(st == 400, f"rechaza {texto} ({st})")

st, _ = anon.j("GET", "/api/admin/solicitudes")
comprobar(st == 401, "la lista pide sesión")
st, _ = normal.j("GET", "/api/admin/solicitudes")
comprobar(st == 403, "y ser administrador")
sid = lista[0]["id"]
st, _ = normal.j("PATCH", f"/api/admin/solicitudes/{sid}", {"estado": "atendida"})
comprobar(st == 403, "alguien sin rol de administrador no la cambia")
st, _ = admin.j("PATCH", f"/api/admin/solicitudes/{sid}", {"estado": "atendida"})
lista, _ = mias()
comprobar(st == 200 and lista[0]["estado"] == "atendida" and lista[0]["atendida_por"] == admin.j("GET", "/api/cuenta/yo")[1]["nombre"], "marcarla atendida (con quién)")
st, _ = anon.j("POST", "/api/acceso", {"nombre": "Laura Interesada", "email": correo})
lista, _ = mias()
comprobar(len(lista) == 2 and sum(s["estado"] == "pendiente" for s in lista) == 1, "si vuelve a pedirla después, sale otra pendiente")
st, _ = admin.j("PATCH", f"/api/admin/solicitudes/{sid}", {"estado": "pendiente"})
comprobar(st == 409, "no deja dos pendientes del mismo correo")
otra = next(s["id"] for s in lista if s["estado"] == "pendiente")
st, _ = admin.j("PATCH", f"/api/admin/solicitudes/{otra}", {"estado": "descartada"})
comprobar(st == 200, "descartarla")
st, _ = admin.j("PATCH", f"/api/admin/solicitudes/{sid}", {"estado": "borrada"})
comprobar(st == 400, "un estado que no existe: 400")
st, _ = admin.j("PATCH", "/api/admin/solicitudes/00000000-0000-0000-0000-000000000000", {"estado": "atendida"})
comprobar(st == 404, "una que no existe: 404")

print("\n%d fallos" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
