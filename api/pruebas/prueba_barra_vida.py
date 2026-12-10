"""Barra de vida de los enemigos, sin servidor: python api/pruebas/prueba_barra_vida.py

Informe de Unity del 2026-12-10, punto 7: los 109 enemigos «…_con_barra_de_vida» del castillo llegaban con la barra fundida en la malla.
Comprueba con réplicas de esos modelos (hechos con piezas por la IA, con las piezas de la barra llamadas de varias formas):
- que un modelo nuevo saca la barra a su nodo «BarraVida» aunque sus piezas se llamen «fondo» y «relleno» (por la geometría);
- que `separar_barra_glb` arregla un GLB viejo (barra fundida por material con las botas) sin cambiar vértices ni materiales;
- que no toca lo que no es barra (cresta del casco, farol con cartel) y que es idempotente.
La misma regla está en Rust (`nucleo/src/barra.rs`, al exportar): `cargo test barra`.

Con un servidor de PRUEBA, además, la pasada de arranque (`separar_barras_guardadas`) sobre un modelo «viejo» guardado y su copia en un
proyecto (se corre dentro del contenedor de la app, que ve la base y los archivos):
    python prueba_barra_vida.py http://127.0.0.1:8000"""
import json
import struct
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "api"))
from app import modelos as M   # noqa: E402

fallos = 0


def ok(c, t):
    global fallos
    if not c:
        fallos += 1
    print(("✓ " if c else "✗ ") + t)


def caja(nombre, tam, pos, color, **k):
    return {"nombre": nombre, "forma": "caja", "tamano": tam, "centro": pos, "color": color, **k}


def zombi(fondo="Fondo", relleno="Relleno", cresta=False, barra=True):
    """Como los que hizo la IA para el castillo: piernas, torso, brazos, cabeza con ojos y, encima, la barra (fondo negro y relleno
    rojo). El negro del fondo es el mismo de las botas: en un GLB viejo quedan en la misma primitiva."""
    ps = [
        caja("Bota izquierda", [0.18, 0.12, 0.3], [-0.12, 0.06, 0.03], "#111111"),
        caja("Bota derecha", [0.18, 0.12, 0.3], [0.12, 0.06, 0.03], "#111111"),
        caja("Pierna izquierda", [0.16, 0.7, 0.18], [-0.12, 0.47, 0], "#4b5d3a"),
        caja("Pierna derecha", [0.16, 0.7, 0.18], [0.12, 0.47, 0], "#4b5d3a"),
        caja("Torso", [0.5, 0.65, 0.28], [0, 1.15, 0], "#5b6e4a"),
        caja("Brazo izquierdo", [0.14, 0.6, 0.14], [-0.34, 1.2, 0.18], "#6f8a58", giro=[70, 0, 0]),
        caja("Brazo derecho", [0.14, 0.6, 0.14], [0.34, 1.2, 0.18], "#6f8a58", giro=[70, 0, 0]),
        {"nombre": "Cabeza", "forma": "esfera", "tamano": [0.34, 0.36, 0.34], "centro": [0, 1.66, 0], "color": "#7d9a66"},
        caja("Ojo izquierdo", [0.06, 0.04, 0.02], [-0.07, 1.7, 0.17], "#ff3030"),
        caja("Ojo derecho", [0.06, 0.04, 0.02], [0.07, 1.7, 0.17], "#ff3030"),
    ]
    if cresta:
        ps.append(caja("Cresta del casco", [0.04, 0.16, 0.36], [0, 1.9, 0], "#7d9a66"))
    if barra:
        ps.append(caja(fondo, [0.8, 0.1, 0.03], [0, 2.25, 0], "#111111"))
        ps.append(caja(relleno, [0.6, 0.07, 0.035], [-0.09, 2.25, 0], "#d01818"))
    return ps


def leer(b):
    jl = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20:20 + jl])


def tris(g, malla):
    return sum(g["accessors"][p["indices"]]["count"] // 3 for p in g["meshes"][malla]["primitives"])


def barra_de(g):
    n = [x for x in g["nodes"] if x.get("name") == "BarraVida"]
    return n[0]["mesh"] if n else None


# ── nombres ──
for s in ["Zombi_con_barra_de_vida", "Caballero no muerto con barra de vida", "barra_vida_fondo", "Barra de salud", "health bar", "HP_bar", "BarraVida"]:
    ok(M.es_barra_vida(s), "«%s» es barra de vida" % s)
for s in ["Barra de bar", "Barril", "Vida extra", "Barandilla", "Fondo"]:
    ok(not M.es_barra_vida(s), "«%s» no es barra de vida" % s)

# ── modelos nuevos ──
for fondo, relleno, nombre, como in [
    ("Barra de vida (fondo)", "Barra de vida (relleno)", "Zombi", "por el nombre de las piezas"),
    ("barra_vida_fondo", "barra_vida_relleno", "Esqueleto", "con guiones bajos"),
    ("Fondo", "Relleno", "Zombi con barra de vida", "por la geometría (las piezas no dicen «barra»)"),
    ("Marco negro", "Vida roja", "Caballero_no_muerto_con_barra_de_vida", "por la geometría, nombre con guiones bajos"),
]:
    b, _, _ = M.generar(zombi(fondo, relleno), nombre)
    g = leer(b)
    m = barra_de(g)
    ok(m is not None and tris(g, m) == 24 and tris(g, 0) > 24, "modelo nuevo «%s»: la barra va en «BarraVida» %s" % (nombre, como))

b, _, _ = M.generar(zombi(cresta=True), "Caballero con barra de vida")
g = leer(b)
m = barra_de(g)
ok(m is not None and tris(g, m) == 24, "la cresta del casco se queda en el cuerpo; solo sale la barra")
b, _, _ = M.generar(zombi(cresta=True, barra=False), "Caballero con barra de vida")
ok(barra_de(leer(b)) is None, "sin barra (aunque el nombre la nombre y haya cresta): no se inventa una")
farol = [caja("Poste", [0.12, 2.0, 0.12], [0, 1, 0], "#333333"), caja("Cartel", [0.8, 0.12, 0.03], [0, 2.3, 0], "#c8a060")]
b, _, _ = M.generar(farol, "Farol con cartel")
ok(barra_de(leer(b)) is None, "un farol con un cartel encima no tiene barra de vida")

# ── un GLB viejo, con la barra fundida (como los del castillo) ──
viejo, _, _ = M.generar(zombi(), "Zombi")       # «Zombi» y piezas «Fondo»/«Relleno»: el código de antes no la separaba
gv = leer(viejo)
ok(barra_de(gv) is None and len(gv["meshes"]) == 1, "réplica de un modelo viejo: una sola malla, sin «BarraVida»")
negras = [p for p in gv["meshes"][0]["primitives"] if gv["materials"][p["material"]]["name"] == "#111111"]
ok(len(negras) == 1, "el fondo de la barra comparte primitiva con las botas (mismo material)")
nuevo = M.separar_barra_glb(viejo)
ok(nuevo is not None, "separar_barra_glb arregla el GLB viejo")
if nuevo:
    gn = leer(nuevo)
    m = barra_de(gn)
    ok(m is not None and tris(gn, m) == 24, "la barra (fondo y relleno: 24 triángulos) queda en su nodo")
    ok(tris(gn, 0) + tris(gn, m) == tris(gv, 0), "no se pierde ni se repite ningún triángulo")
    ok(gn["nodes"][0].get("children") == [len(gn["nodes"]) - 1] and "translation" not in gn["nodes"][-1], "«BarraVida» cuelga del modelo sin moverse")
    ok(gn["materials"] == gv["materials"], "los materiales no cambian")
    # vértices intactos: los accesores de posición siguen siendo los mismos
    pos_v = [p["attributes"]["POSITION"] for p in gv["meshes"][0]["primitives"]]
    pos_n = {p["attributes"]["POSITION"] for mm in gn["meshes"] for p in mm["primitives"]}
    ok(pos_n == set(pos_v), "las primitivas nuevas reutilizan los mismos vértices")
    ok(M.separar_barra_glb(nuevo) is None, "otra pasada no hace nada")
    # el GLB nuevo lo lee el núcleo de Rust igual (estructura válida): cabecera y largo
    ok(struct.unpack_from("<I", nuevo, 8)[0] == len(nuevo), "el largo total del GLB cuadra")

viejo_cresta, _, _ = M.generar(zombi(cresta=True, barra=False), "Caballero")
ok(M.separar_barra_glb(viejo_cresta) is None, "un modelo viejo sin barra (con cresta) no se toca")
ok(M.separar_barra_glb(b"no es un glb") is None, "lo que no es GLB se ignora")



async def servidor(base):
    """Un modelo guardado con la barra fundida (como antes de separar) y su copia en un proyecto: al arrancar se arreglan los dos."""
    import time
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import cliente
    cliente.BASE = base
    from app import config, db
    from app.rutas import biblioteca as B
    c = cliente.Cliente()
    st, _ = c.j("POST", "/api/cuenta/registro", {"nombre": "Barra", "email": "barra-%d@prueba.test" % time.time(), "clave": "clave-segura-1"})
    ok(st == 200, "crea una cuenta (%s)" % st)
    st, p = c.j("POST", "/api/proyectos", {"nombre": "Castillo", "plantilla": "vacio"})
    pid = p["id"]
    # «Zombi» con piezas «Fondo»/«Relleno»: se guarda sin separar (como los viejos); luego se renombra como en el castillo
    st, r = c.j("POST", "/api/biblioteca/modelos", {"nombre": "Zombi", "piezas": zombi(), "proyecto": pid})
    ok(st == 200, "guarda el zombi y lo añade al proyecto (%s)" % st)
    aid = r["asset"]["id"]
    st, _ = c.j("PATCH", "/api/biblioteca/assets/" + aid, {"nombre": "Zombi con barra de vida"})
    st, b0 = c.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)[0], c.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)[2]
    ok(b'"BarraVida"' not in b0, "el archivo guardado tiene la barra fundida (como los 109 del castillo)")
    await db.abrir()
    try:
        n = await B.separar_barras_guardadas()
        async with db.pool.acquire() as con:
            ruta = await con.fetchval("SELECT ruta FROM archivos WHERE proyecto_id = $1::uuid AND tipo = 'asset'", pid)
        b1 = c.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)[2]
        copia = (config.DIR_ARCHIVOS / ruta).read_bytes()
        ok(n >= 2 and b'"BarraVida"' in b1 and b'"BarraVida"' in copia, "al arrancar se separa en el asset y en la copia del proyecto (%d archivos)" % n)
        ok(len(leer(b1)["materials"]) == len(leer(b0)["materials"]), "el modelo arreglado conserva sus materiales")
        ok(await B.separar_barras_guardadas() == 0, "la segunda vez no toca nada")
    finally:
        await db.cerrar()

if len(sys.argv) > 1:  # noqa: E305
    import asyncio
    asyncio.run(servidor(sys.argv[1]))

print("\nfallos=%d" % fallos)
sys.exit(1 if fallos else 0)
