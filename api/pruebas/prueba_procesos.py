"""Varios procesos: si el que lleva un encargo muere a mitad, otro lo retoma cuando vence su candado, sin duplicar mensajes.

Se corre en dos fases, con dos servidores que comparten la base y OO_ASISTENTE_CANDADO corto (p. ej. 4 s):
    python prueba_procesos.py http://127.0.0.1:8000 empezar      → crea el encargo («lento 6») e imprime: <correo> <sesión> <encargo>
    (matar el proceso cuyo trabajador aparece en asistente_encargos.candado: su log dice «encargos: trabajador <id>»)
    python prueba_procesos.py http://127.0.0.1:8001 comprobar <correo> <sesión>
"""
import sys
import time

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

SES = "/api/asistente/sesiones"
c = Cliente()
if sys.argv[2] == "empezar":
    correo = "procesos-%d@prueba.test" % int(time.time() * 1000)
    assert c.j("POST", "/api/cuenta/registro", {"nombre": "Procesos", "email": correo, "clave": "clave-segura-1"})[0] == 200
    sid = c.j("POST", SES, {})[1]["id"]
    st, r = c.j("POST", "/api/asistente", {"version": 2, "sesion": sid, "desde": 0, "mensaje": "lento 6 aunque se caiga"})
    assert st == 202, (st, r)
    for _ in range(50):      # que algún trabajador lo tome
        if c.j("GET", SES + "/" + sid)[1]["encargo"]["estado"] == "trabajando":
            break
        time.sleep(0.1)
    print(correo, sid, r["encargo"]["id"])
    sys.exit(0)
correo, sid = sys.argv[3], sys.argv[4]
c.j("POST", "/api/cuenta/entrar", {"email": correo, "clave": "clave-segura-1"})
fin, v = time.time() + 40, {}
while time.time() < fin:
    v = c.j("GET", SES + "/" + sid)[1]
    if v["encargo"]["estado"] not in ("en_cola", "trabajando"):
        break
    time.sleep(0.3)
comprobar(v["encargo"]["estado"] == "terminado", "el otro proceso retomó el encargo y lo terminó (%s)" % v["encargo"]["estado"])
comprobar(v["n_mensajes"] == 2 and [m["role"] for m in v["mensajes"]] == ["user", "assistant"], "sin mensajes duplicados")
print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
