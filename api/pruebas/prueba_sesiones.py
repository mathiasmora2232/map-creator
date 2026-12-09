"""Sesiones: acceso con caducidad, renovación con rotación (y reuso → se revoca la familia), inactividad, «Mantener sesión», sesiones
activas, auditoría de entradas y límite de intentos. Sin Claude.

Necesita un servidor de PRUEBA con duraciones cortas (si no, las esperas serían de horas):
    OO_ACCESO_HORAS=0.001 OO_INACTIVIDAD_HORAS=0.004 OO_MANTENER_DIAS=0.0004 OO_GRACIA_RENOVAR_S=2
    python api/pruebas/prueba_sesiones.py http://127.0.0.1:8001
Con DATABASE_URL en el entorno también comprueba en la base que los tokens no se guardan en claro.
"""
import asyncio
import http.cookiejar
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import BASE, Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
ACCESO_S, INACTIVIDAD_S, MANTENER_S, GRACIA_S = 3.6, 14.4, 34.56, 2


class C(Cliente):
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def cookie(self, nombre):
        return next((c.value for c in self.jar if c.name == nombre), None)


def solo_cookie(**cookies):
    """Petición sin tarro, con las cookies dadas (como alguien que copió una)."""
    c = Cliente()
    c.op = urllib.request.build_opener()
    cab = {"Cookie": "; ".join(f"{k}={v}" for k, v in cookies.items())}
    return lambda m, r, j=None: c.j(m, r, j, cab=cab)


def cuenta(nombre):
    c, email = C(), f"{nombre}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, email


def entrar(email, clave=CLAVE):
    c = C()
    st, r = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": clave})
    return c, st, r


def eventos(c):
    st, r = c.j("GET", "/api/cuenta/actividad")
    return [e["evento"] for e in r] if st == 200 else []


# ── entrar: dos cookies, la sesión vale, y queda en la auditoría
ana, email = cuenta("ana")
c, st, _ = entrar(email)
comprobar(st == 200 and c.cookie("mc_acceso") and c.cookie("mc_renovar"), "al entrar llegan el token de acceso y el de renovación")
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 200, "con el acceso, la cuenta responde")
comprobar("entrar_ok" in eventos(c), "la entrada queda en la auditoría")
st, act = c.j("GET", "/api/cuenta/actividad")
comprobar(st == 200 and act and act[0].get("ip") is not None and "dispositivo" in act[0], "la auditoría guarda fecha, IP y navegador")
comprobar(solo_cookie(mc_sesion="lo-que-sea")("GET", "/api/cuenta/yo")[0] == 401, "una cookie de sesión de antes no sirve (hay que volver a entrar)")

# ── fallo de contraseña
_, st, r = entrar(email, "mala-clave-1")
comprobar(st == 401, "contraseña mal → 401")
comprobar("entrar_fallo" in eventos(c), "el intento fallido queda en la auditoría")

# ── el acceso caduca y se renueva solo (rotación): cookies nuevas, la vieja queda usada
r1, a1 = c.cookie("mc_renovar"), c.cookie("mc_acceso")
time.sleep(ACCESO_S + 0.6)
st, _ = c.j("GET", "/api/cuenta/yo")
r2, a2 = c.cookie("mc_renovar"), c.cookie("mc_acceso")
comprobar(st == 200 and r2 and r2 != r1 and a2 != a1, "acceso caducado: el servidor renueva y rota los dos tokens")
comprobar(solo_cookie(mc_acceso=a1)("GET", "/api/cuenta/yo")[0] == 401, "el acceso viejo ya no sirve")
comprobar("renovar" in eventos(c), "la renovación queda en la auditoría")

# ── reuso de una renovación ya usada (pasada la gracia): se revoca toda la familia
time.sleep(GRACIA_S + 0.5)
comprobar(solo_cookie(mc_renovar=r1)("GET", "/api/cuenta/yo")[0] == 401, "reusar una renovación vieja → 401")
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 401, "…y la sesión legítima de esa familia también se cierra")
c, st, _ = entrar(email)
ev = eventos(c)
comprobar("reuso_renovacion" in ev and "revocar" in ev, "el reuso y la revocación quedan en la auditoría")

# ── dos peticiones a la vez con la misma renovación (dentro de la gracia) no son un robo
time.sleep(ACCESO_S + 0.6)
r3 = c.cookie("mc_renovar")
otra = solo_cookie(mc_renovar=r3)
st1, _ = otra("GET", "/api/cuenta/yo")
st2, _ = otra("GET", "/api/cuenta/yo")
comprobar(st1 == 200 and st2 == 200, "la misma renovación dos veces seguidas (gracia de unos segundos) no revoca")
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 200, "…y la sesión sigue")

# ── inactividad: sin ninguna petición, la sesión cae (2 h en producción)
c, st, _ = entrar(email)
time.sleep(INACTIVIDAD_S + 1.5)
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 401, "tras la inactividad máxima la sesión ya no vale, ni renovando")

# ── «Mantener sesión 7 días»: la inactividad permitida pasa a la larga
c, st, _ = entrar(email)
st, r = c.j("PUT", "/api/cuenta/mantener-sesion", {"activo": True})
comprobar(st == 200 and r["mantener_sesion"] is True, "se activa «Mantener sesión 7 días»")
comprobar(c.j("GET", "/api/cuenta/yo")[1].get("mantener_sesion") is True, "la cuenta lo muestra")
time.sleep(INACTIVIDAD_S + 1.5)
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 200, "con «Mantener sesión», la misma inactividad no la cierra")
comprobar(c.j("PUT", "/api/cuenta/mantener-sesion", {"activo": False})[0] == 200, "se puede desactivar")

# ── sesiones activas: ver, cerrar una, cerrar todas
c, st, _ = entrar(email)
d, st, _ = entrar(email)
st, ses = c.j("GET", "/api/cuenta/sesiones")
mia = [s for s in ses if s["actual"]]
comprobar(st == 200 and len(ses) >= 2 and len(mia) == 1 and "dispositivo" in ses[0] and "ultimo_uso" in ses[0], "se ven las sesiones activas y cuál es esta")
de_d = next(s["id"] for s in d.j("GET", "/api/cuenta/sesiones")[1] if s["actual"])
st, r = c.j("DELETE", "/api/cuenta/sesiones/" + de_d)
comprobar(st == 200 and r["cerradas"] == 1 and d.j("GET", "/api/cuenta/yo")[0] == 401, "cerrar otra sesión la deja fuera")
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 200, "…y esta sigue")
e, _, _ = entrar(email)
st, r = c.j("DELETE", "/api/cuenta/sesiones/otras")
comprobar(st == 200 and e.j("GET", "/api/cuenta/yo")[0] == 401 and c.j("GET", "/api/cuenta/yo")[0] == 200, "cerrar las demás")
st, r = c.j("DELETE", "/api/cuenta/sesiones/todas")
comprobar(st == 200 and c.j("GET", "/api/cuenta/yo")[0] == 401, "cerrar todas (también esta)")

# ── salir
c, st, _ = entrar(email)
c.j("POST", "/api/cuenta/salir")
comprobar(c.j("GET", "/api/cuenta/yo")[0] == 401 and not c.cookie("mc_acceso"), "al salir se cierra la sesión y se borran las cookies")
c, st, _ = entrar(email)
comprobar("salir" in eventos(c), "el cierre de sesión queda en la auditoría")

# ── límite de intentos fallidos
beto, eb = cuenta("beto")
for _ in range(8):
    entrar(eb, "mala-clave-1")
_, st, r = entrar(eb, "mala-clave-1")
comprobar(st == 429, "tras 8 intentos fallidos en 15 min, el correo queda frenado (429)")
_, st, r = entrar(eb)
comprobar(st == 429, "…también con la contraseña buena, hasta que pase el plazo")
comprobar("entrar_bloqueado" in eventos(beto), "el bloqueo queda en la auditoría")

# ── en la base: solo hashes, nunca el token en claro
if os.environ.get("DATABASE_URL"):
    import asyncpg

    async def base():
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            t = c.cookie("mc_acceso")
            filas = await con.fetch("SELECT hash FROM sesion_tokens LIMIT 50")
            claro = await con.fetchval("SELECT count(*) FROM auditoria WHERE detalle::text LIKE $1 OR user_agent LIKE $1", "%" + t + "%")
            en_tokens = await con.fetchval("SELECT count(*) FROM sesion_tokens WHERE encode(hash, 'escape') LIKE $1", "%" + t + "%")
            return filas, claro, en_tokens
        finally:
            await con.close()
    filas, claro, en_tokens = asyncio.run(base())
    comprobar(filas and all(len(f["hash"]) == 32 for f in filas) and claro == 0 and en_tokens == 0, "en la base solo hay SHA-256 de los tokens")
else:
    print("(sin DATABASE_URL: no se mira la base)")

print("Fallos:", cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
