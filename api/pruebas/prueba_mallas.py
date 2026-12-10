"""Mallas de las piezas, sin servidor: python api/pruebas/prueba_mallas.py
Comprueba que cada forma es cerrada y mira hacia fuera, y (con node y `npm run build` hecho) que sitio/src/creador/mallas.ts da lo mismo."""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "api"))
from app import mallas, modelos as M   # noqa: E402

fallos = 0


def ok(c, t):
    global fallos
    if not c:
        fallos += 1
    print(("✓ " if c else "✗ ") + t)


CASOS = [
    {"forma": "caja"}, {"forma": "caja", "tamano": [2, .4, 1], "bisel": .05}, {"forma": "cilindro"}, {"forma": "cilindro", "arriba": .5, "bisel": .02},
    {"forma": "cilindro", "arriba": 0}, {"forma": "cono"}, {"forma": "cono", "bisel": .03}, {"forma": "esfera"}, {"forma": "esfera", "irregular": .3, "semilla": 4},
    {"forma": "cupula"}, {"forma": "cupula", "irregular": .2}, {"forma": "prisma"},
    {"forma": "torno", "perfil": [[.4, 0], [.6, .1], [.3, .5], [1, 1]]}, {"forma": "torno", "perfil": [[1, 1], [.2, 0]]},
    {"forma": "torno", "perfil": [[.6, 0], [1, 0], [1, 1], [.6, 1], [.6, 0]]}, {"forma": "torno", "perfil": [[0, 0], [1, 0], [1, 1], [.9, 1], [.9, .1], [0, .1]]},
    {"forma": "extrusion", "perfil": [[0, 0], [1, 0], [1, .3], [.3, .3], [.3, 1], [0, 1]]}, {"forma": "extrusion", "perfil": [[0, 1], [1, 1], [1, 0], [0, 0]], "bisel": .05, "tamano": [1, 2, .4]},
    {"forma": "tubo", "camino": [[0, 0, 0], [.5, 1, .5], [1, 0, 1]], "radio": .05}, {"forma": "tubo", "camino": [[0, 0, 0], [0, 1, 0], [1, 1, 0]], "radio": .03, "recto": True, "tamano": [2, 1, 1]},
    {"forma": "tubo", "camino": [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 0, 0]], "radio": .05},
    {"forma": "loft", "secciones": [[0, .5, 0, .5], [.5, 1, 0, 1, .7, .2], [1, .4, .1, .6]]}, {"forma": "loft", "secciones": [[0, 1, 0, 1, 1, 0], [1, .5, 0, 1, 1, 1]], "recto": True},
]



def _cubo(x0=-0.5):
    """Caja como malla editable (x de x0 a 0,5), con los polígonos mirando afuera."""
    V = [[x, y, z] for x in (x0, 0.5) for y in (-0.5, 0.5) for z in (-0.5, 0.5)]
    F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
    return V, F


CASOS += [{"forma": "malla", "vertices": _cubo()[0], "poligonos": _cubo()[1]},
          {"forma": "malla", "vertices": _cubo(0)[0], "poligonos": _cubo(0)[1], "simetria": "x"},
          {"forma": "malla", "vertices": [[0, -0.5, -0.5], [0.5, -0.5, -0.5], [0, 0.5, 0], [0, -0.5, 0.5], [0.5, -0.5, 0.5]],
           "poligonos": [[0, 1, 4, 3], [0, 2, 1], [3, 4, 2], [1, 2, 4], [0, 3, 2]], "simetria": "x"}]


def volumen(v, t):
    return sum(v[a][0] * (v[b][1] * v[c][2] - v[b][2] * v[c][1]) - v[a][1] * (v[b][0] * v[c][2] - v[b][2] * v[c][0])
               + v[a][2] * (v[b][0] * v[c][1] - v[b][1] * v[c][0]) for a, b, c in t) / 6


piezas = []
for caso in CASOS:
    for det in mallas.DETALLES:
        p = M.validar([dict({"tamano": [1, 1, 1]}, **caso, detalle=det)])[0]
        piezas.append(p)
        v, n, t = mallas.unitaria(p)
        nom = "%s %s %s" % (p["forma"], det, {k: w for k, w in caso.items() if k in ("bisel", "irregular", "recto", "arriba")} or "")
        mal = 0
        for a, b, c in t:
            u = [v[b][k] - v[a][k] for k in range(3)]
            w = [v[c][k] - v[a][k] for k in range(3)]
            f = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
            m = [n[a][k] + n[b][k] + n[c][k] for k in range(3)]
            if sum(x * y for x, y in zip(f, m)) < -1e-9:
                mal += 1
        aristas: dict = {}
        cl = [tuple(round(x, 5) + 0.0 for x in q) for q in v]
        for tr in t:
            for i in range(3):
                a, b = cl[tr[i]], cl[tr[(i + 1) % 3]]
                if a != b:
                    aristas[(a, b)] = aristas.get((a, b), 0) + 1
        abiertas = sum(1 for (a, b), k in aristas.items() if aristas.get((b, a), 0) != k)
        unit = all(abs(sum(x * x for x in q) - 1) < 1e-6 for q in n)
        ok(volumen(v, t) > 0 and mal == 0 and abiertas == 0 and unit, "%s: %d triángulos%s" % (nom, len(t), "" if not (mal or abiertas) else " (normales mal %d, aristas abiertas %d)" % (mal, abiertas)))

ts = RAIZ / "sitio" / "src" / "creador" / "mallas.ts"
esb = RAIZ / "node_modules" / ".bin" / "esbuild"
if ts.exists() and esb.exists() and "--sin-ts" not in sys.argv:
    with tempfile.TemporaryDirectory() as d:
        subprocess.run([str(esb), str(ts), "--bundle", "--format=esm", "--outfile=%s/m.mjs" % d, "--log-level=error"], check=True)
        Path(d, "p.json").write_text(json.dumps(M.a_json(piezas)))
        Path(d, "r.mjs").write_text("import {unitaria,uvTextura,caraDe} from './m.mjs';import fs from 'node:fs';"
                                    "const A={escala:0.7,giro:30,mover:[0.1,-0.2]};"
                                    "console.log(JSON.stringify(JSON.parse(fs.readFileSync('%s/p.json')).map(p=>{const m=unitaria(p);"
                                    "return [...m,m[0].map((v,i)=>uvTextura(v,m[1][i],p.tamano,A)),m[1].map(n=>caraDe(n,p.tamano))]})))" % d)
        otras = json.loads(subprocess.run(["node", d + "/r.mjs"], check=True, capture_output=True, text=True).stdout)
    peor = 0.0
    iguales = True
    for p, o in zip(piezas, otras):
        v, n, t = mallas.unitaria(p)
        if [list(x) for x in t] != o[2] or len(v) != len(o[0]):
            iguales = False
            print("  distinta:", p["forma"], p["detalle"], len(v), len(o[0]))
            continue
        peor = max([peor] + [abs(a - b) for A, B in ((v, o[0]), (n, o[1])) for x, y in zip(A, B) for a, b in zip(x, y)])
    ok(iguales and peor < 1e-6, "TypeScript da las mismas mallas (diferencia máxima %.1e)" % peor)
    AJ = {"escala": 0.7, "giro": 30, "mover": [0.1, -0.2]}
    peor_uv, caras_ok = 0.0, True
    for p, o in zip(piezas, otras):
        v, n, _t = mallas.unitaria(p)
        if len(v) != len(o[3]):
            continue
        peor_uv = max([peor_uv] + [abs(a - b) for i in range(len(v)) for a, b in zip(mallas.uv_textura(v[i], n[i], p["tamano"], AJ), o[3][i])])
        caras_ok = caras_ok and [mallas.cara_de(x, p["tamano"]) for x in n] == o[4]
    ok(peor_uv < 1e-6 and caras_ok, "TypeScript da las mismas coordenadas de textura y caras (diferencia máxima %.1e)" % peor_uv)

print("\nFallos:", fallos)
sys.exit(1 if fallos else 0)
