"""Enlaces de registro: se pueden volver a ver y copiar (token cifrado), solo el admin; llevan rol y permisos por sección que recibe
quien se registra; «crear uno igual» para los viejos; cambiar rol, permisos y nota; la vista pública dice qué podrá hacer.

Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test (registro abierto o cerrado, da igual):
    DATABASE_URL=… python api/pruebas/prueba_enlaces_registro.py http://127.0.0.1:8077
Con DATABASE_URL, además simula un enlace de antes de la migración 024 (sin token cifrado).
"""
import asyncio
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
ADMIN = "admin-prueba@prueba.test"


def entrar_o_crear(email, nombre="Persona"):
    c = Cliente()
    st, _ = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    if st != 200:
        st, _ = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    assert st == 200, st
    return c


adm = entrar_o_crear(ADMIN, "Admin")
otro = entrar_o_crear(f"normal-{suf}@prueba.test")

# ── crear con rol y permisos ──
st, inv = adm.j("POST", "/api/invitaciones", {"nota": f"muertos {suf}", "dias": 7, "usos_max": 5, "cuenta_rol": "lector",
                                               "cuenta_permisos": {"asistente": "editar", "biblioteca": "", "mapas": "editar"}})
comprobar(st == 201 and inv["cuenta_rol"] == "lector", f"crea un enlace de registro con rol ({st})")
comprobar(inv.get("cuenta_permisos") == {"asistente": "editar", "mapas": "editar"}, f"guarda solo los permisos propios ({inv.get('cuenta_permisos')})")
token = inv["token"]

st, mala = adm.j("POST", "/api/invitaciones", {"cuenta_rol": "admin"})
comprobar(st in (400, 422), f"no se puede dar «admin» con un enlace ({st})")
st, mala = adm.j("POST", "/api/invitaciones", {"cuenta_permisos": {"mapas": "publicar"}})
comprobar(st == 400, f"rechaza un nivel que la sección no tiene ({st})")
st, mala = adm.j("POST", "/api/invitaciones", {"cuenta_permisos": {"inventada": "ver"}})
comprobar(st == 400, f"rechaza una sección que no existe ({st})")

# ── verlo otra vez ──
st, lista = adm.j("GET", "/api/invitaciones")
f = next((i for i in lista if i["id"] == inv["id"]), None)
comprobar(f is not None and f.get("ruta") == "/invitacion/" + token and f["recuperable"], "la lista vuelve a dar el enlace completo")
comprobar(all("token_cifrado" not in i for i in lista), "nunca manda el dato cifrado")
st, _ = otro.j("GET", "/api/invitaciones")
comprobar(st == 403, f"alguien que no es admin no ve los enlaces ({st})")

# ── vista pública: qué podrá hacer ──
st, pub = Cliente().j("GET", "/api/invitacion/" + token)
comprobar(st == 200 and pub["cuenta"]["rol"] == "lector" and pub["cuenta"]["permisos"]["asistente"] == "editar"
          and pub["cuenta"]["permisos"]["biblioteca"] == "ver" and pub["cuenta"]["permisos"]["exportar"] == "ninguno",
          f"la página del enlace dice el rol y los permisos efectivos ({pub.get('cuenta')})")

# ── registrarse con él ──
nuevo = Cliente()
st, u = nuevo.j("POST", "/api/cuenta/registro", {"nombre": "Muerto Uno", "email": f"muerto-{suf}@prueba.test", "clave": CLAVE, "invitacion": token})
comprobar(st == 200, f"se registra con el enlace ({st})")
st, yo = nuevo.j("GET", "/api/cuenta/yo")
comprobar(yo["rol"] == "lector" and yo["permisos"]["asistente"] == "editar" and yo["permisos"]["mapas"] == "editar" and yo["permisos"]["exportar"] == "ninguno",
          f"entra con el rol y los permisos del enlace ({yo['rol']}, {yo['permisos']})")
f = next(i for i in adm.j("GET", "/api/invitaciones")[1] if i["id"] == inv["id"])
comprobar(f["usos"] == 1 and f["usos_max"] == 5 and f["usado_por"] and f["usado_por"][0]["nombre"] == "Muerto Uno", "cuenta el uso y quién lo usó")

# ── cambiar rol, permisos y nota ──
st, c = adm.j("PATCH", f"/api/invitaciones/{inv['id']}", {"cuenta_rol": "editor", "cuenta_permisos": {"exportar": "ninguno"}, "nota": "muertos 2"})
comprobar(st == 200 and c["cuenta_rol"] == "editor" and c["cuenta_permisos"] == {"exportar": "ninguno"} and c["nota"] == "muertos 2", f"cambia rol, permisos y nota ({st})")
comprobar(c.get("ruta") == "/invitacion/" + token, "el enlace sigue siendo el mismo tras cambiarlo")
dos = Cliente()
dos.j("POST", "/api/cuenta/registro", {"nombre": "Muerto Dos", "email": f"muerto2-{suf}@prueba.test", "clave": CLAVE, "invitacion": token})
yo2 = dos.j("GET", "/api/cuenta/yo")[1]
comprobar(yo2["rol"] == "editor" and yo2["permisos"]["exportar"] == "ninguno" and yo2["permisos"]["mapas"] == "editar", "el siguiente entra con lo nuevo")
comprobar(nuevo.j("GET", "/api/cuenta/yo")[1]["rol"] == "lector", "a quien ya entró no le cambia nada")
st, _ = otro.j("PATCH", f"/api/invitaciones/{inv['id']}", {"cuenta_rol": "editor"})
comprobar(st == 404, f"otro usuario no puede cambiarlo ({st})")

# ── crear uno igual ──
st, r = adm.j("POST", f"/api/invitaciones/{inv['id']}/rehacer", {"revocar_vieja": True})
comprobar(st == 201 and r["token"] != token and r["usos_max"] == 3 and r["cuenta_rol"] == "editor" and r["nota"] == "muertos 2",
          f"«crear uno igual» copia nota, rol y los usos que quedaban ({st}, {r.get('usos_max')})")
st, _ = Cliente().j("GET", "/api/invitacion/" + token)
comprobar(st == 404, "y revoca el viejo si se pide")

# ── enlace de antes de la migración (sin token cifrado) ──
if os.environ.get("DATABASE_URL"):
    import asyncpg

    async def quitar_cifrado(iid):
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        await con.execute("UPDATE invitaciones SET token_cifrado = NULL WHERE id = $1::uuid", iid)
        await con.close()
    st, viejo = adm.j("POST", "/api/invitaciones", {"nota": "viejo " + suf, "usos_max": 2})
    asyncio.run(quitar_cifrado(viejo["id"]))
    f = next(i for i in adm.j("GET", "/api/invitaciones")[1] if i["id"] == viejo["id"])
    comprobar(not f["recuperable"] and "ruta" not in f and "token" not in f, "un enlace viejo dice que no se puede recuperar")
    st, r = adm.j("POST", f"/api/invitaciones/{viejo['id']}/rehacer", {})
    comprobar(st == 201 and r.get("ruta") and r["usos_max"] == 2, "y se puede rehacer igual")
    comprobar(Cliente().j("GET", "/api/invitacion/" + viejo["token"])[0] == 200, "sin revocar el viejo si no se pide")
else:
    print("(sin DATABASE_URL: no simulo un enlace viejo)")

print(f"\nfallos={cliente.fallos}")
sys.exit(1 if cliente.fallos else 0)
