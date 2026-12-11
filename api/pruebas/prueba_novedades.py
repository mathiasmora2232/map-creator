"""Versiones y Novedades (CHANGELOG.md). Sin servidor:  python api/pruebas/prueba_novedades.py
Con un servidor (cuenta admin de prueba):          python api/pruebas/prueba_novedades.py http://127.0.0.1:8000

- El lector de Python (api/app/novedades.py) y el de Node (scripts/novedades.mjs) dan lo mismo con el CHANGELOG real y con casos raros.
- `comprobar` acepta el CHANGELOG real y rechaza borradores, secciones inventadas, orden al revés y versiones que no suben
  (salvo el paso único de 1.x a 0.x), y package.json tiene la misma versión.
- `borrador` clasifica los PRs por su título.
- Con servidor: /api/salud trae versión y commit, /api/novedades pide sesión y la marca «vista» se guarda en las preferencias.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "api"))
from app import novedades  # noqa: E402

fallos = 0


def ok(c, msg):
    global fallos
    print(("BIEN  " if c else "FALLA ") + msg)
    fallos += 0 if c else 1


def node(*a, entrada=None):
    return subprocess.run(["node", str(RAIZ / "scripts/novedades.mjs"), *a], capture_output=True, text=True, cwd=RAIZ, input=entrada)


def comprobar_texto(texto):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "c.md"
        p.write_text(texto, encoding="utf-8")
        r = subprocess.run(["node", "-e", f"import('{(RAIZ / 'scripts/novedades.mjs').as_uri()}').then(m => console.log(JSON.stringify(m.errores(require('fs').readFileSync({json.dumps(str(p))}, 'utf8')))))"],
                           capture_output=True, text=True)
        return json.loads(r.stdout or "null")


real = (RAIZ / "CHANGELOG.md").read_text(encoding="utf-8")
py = novedades.leer(real)
js = json.loads(node("leer").stdout)
ok(py == js and len(py) >= 10, f"Python y Node leen igual el CHANGELOG real ({len(py)} versiones)")
ok(py[0]["version"] == novedades.actual()["version"], "la versión actual es la primera publicada")
ok(all(s["nombre"] in novedades.SECCIONES for v in py for s in v["secciones"]), "solo secciones de Keep a Changelog en español")
ok(all(p["titulo"] and p["texto"] for v in py for s in v["secciones"] for p in s["puntos"]), "cada punto tiene título en negrita y texto")
raro = """# Novedades
## [Sin publicar]
### Agregado
- algo que no se publica
## [2.0.0] - 2027-01-02
<!-- production: #1 · main: #2 -->
### Agregado
- **Uno.** Texto con **negrita** dentro. <!-- PR #3 -->
- Sin título
### Inventada
- no cuenta
### Seguridad
- **Dos.**
## nota suelta
- tampoco cuenta
## [1.9.9] - 2026-12-31
### Arreglado
- **Tres.** Fin.
"""
with tempfile.TemporaryDirectory() as d:
    p = Path(d) / "raro.md"
    p.write_text(raro, encoding="utf-8")
    js_raro = json.loads(node("leer", str(p)).stdout)
ok(novedades.leer(raro) == js_raro, "Python y Node leen igual un CHANGELOG con casos raros")
ok([v["version"] for v in js_raro] == ["2.0.0", "1.9.9"] and js_raro[0]["secciones"][0]["puntos"][1] == {"titulo": "", "texto": "Sin título"}
   and js_raro[0]["secciones"][0]["puntos"][0]["texto"] == "Texto con **negrita** dentro.",
   "«Sin publicar» y secciones inventadas no se muestran; un punto sin negrita queda sin título; los comentarios no se ven")

ok(node("comprobar").returncode == 0, "comprobar acepta el CHANGELOG real")
ok(comprobar_texto(real) == [], "el CHANGELOG real no tiene errores de formato")
malo_borrador = real.replace("## [", "## [9.0.0] - 2027-01-01\n<!-- borrador: revisar -->\n### Agregado\n- **X.** Y.\n\n## [", 1)
ok(any("borrador" in e for e in comprobar_texto(malo_borrador)), "un borrador sin revisar no pasa")
ok(any("Inventada" in e for e in comprobar_texto(raro)), "una sección inventada no pasa")
orden = "# N\n## [1.0.0] - 2026-01-01\n### Agregado\n- **a.** b\n## [1.1.0] - 2026-01-02\n### Agregado\n- **c.** d\n"
ok(any("menor" in e for e in comprobar_texto(orden)), "versiones fuera de orden no pasan")
ok(any("ningún punto" in e for e in comprobar_texto("# N\n## [1.0.0] - 2026-01-01\n### Agregado\n")), "una versión vacía no pasa")
r = node("comprobar", "--base", "HEAD")
ok(r.returncode != 0 and "no subió" in r.stderr if subprocess.run(["git", "-C", str(RAIZ), "cat-file", "-e", "HEAD:CHANGELOG.md"], capture_output=True).returncode == 0 else True,
   "si la versión no sube respecto a la base, comprobar falla")

r = subprocess.run(["node", "-e", f"""import('{(RAIZ / 'scripts/novedades.mjs').as_uri()}').then(m => {{
  const v = (version, fecha) => ({{version, fecha}});
  const base = [v('1.12.0', '2026-12-10'), v('1.11.0', '2026-12-10')];
  console.log(JSON.stringify([
    m.versionBase(base, [v('0.12.1', '2026-12-11'), v('0.12.0', '2026-12-10')]),
    m.versionBase(base, [v('0.13.0', '2026-12-21')]),
    m.versionBase(base, [v('0.12.1', '2026-12-11'), v('0.12.0', '2026-12-09')]),
    m.versionBase([v('1.0.0', '2027-08-30'), v('0.29.0', '2027-08-02')], [v('0.30.0', '2027-09-01'), v('0.0.0', '2027-08-30')]),
    m.versionBase([], [v('0.1.0', '2026-01-01')])]));
}})"""], capture_output=True, text=True)
ok(json.loads(r.stdout or "null") == ["0.12.0", "1.12.0", "1.12.0", "1.0.0", None],
   "el paso de 1.x a 0.x se acepta una sola vez (historia renumerada con la misma fecha), nunca después de la 1.0")
paquete = json.loads((RAIZ / "package.json").read_text(encoding="utf-8"))["version"]
ok(paquete == py[0]["version"], f"package.json lleva la misma versión que el CHANGELOG ({paquete})")

r = subprocess.run(["node", "-e", f"""import('{(RAIZ / 'scripts/novedades.mjs').as_uri()}').then(m => console.log(JSON.stringify([
  'Hotfix: el asistente se corta', 'Arreglo de Personajes', 'Administración y seguridad de sesiones', 'Escalar y rendimiento',
  'Juegos y carpetas', 'Quita el diálogo viejo'].map(t => m.seccionDe({{title: t, body: ''}})))))"""], capture_output=True, text=True)
ok(json.loads(r.stdout) == ["Arreglado", "Arreglado", "Seguridad", "Cambiado", "Agregado", "Eliminado"], "el borrador clasifica los PRs por su título")
d = json.loads(node("json").stdout)
ok(d["version"] == py[0]["version"] and d["proyecto"] == "map-creator" and d["notas"], "json da lo que se reportará a StellarCode")
r = subprocess.run(["node", str(RAIZ / "scripts/novedades.mjs"), "reportar"], capture_output=True, text=True,
                   env={k: v for k, v in os.environ.items() if not k.startswith("STELLARCODE")})
ok(r.returncode == 0 and "sin configurar" in r.stdout, "sin la API de StellarCode, reportar avisa y no falla")

if len(sys.argv) > 1:
    import http.cookiejar
    import urllib.request
    base = sys.argv[1].rstrip("/")
    tarro = http.cookiejar.CookieJar()
    abrir = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(tarro)).open

    def pedir(metodo, ruta, datos=None):
        req = urllib.request.Request(base + ruta, method=metodo, data=json.dumps(datos).encode() if datos is not None else None,
                                     headers={"content-type": "application/json", "origin": base})
        try:
            with abrir(req) as r:
                return r.status, json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, None

    s, salud = pedir("GET", "/api/salud")
    ok(s == 200 and salud.get("version") == py[0]["version"] and "commit" in salud, f"/api/salud trae la versión ({salud and salud.get('version')}, commit {salud and salud.get('commit')!r})")
    s, _ = pedir("GET", "/api/novedades")
    ok(s == 401, "/api/novedades pide sesión")
    correo = os.environ.get("OO_PRUEBA_CORREO", "admin-prueba@prueba.test")
    s, _ = pedir("POST", "/api/cuenta/entrar", {"email": correo, "clave": os.environ.get("OO_PRUEBA_CLAVE", "clave-segura-1")})
    ok(s == 200, "entra la cuenta de prueba")
    pedir("PATCH", "/api/cuenta/yo", {"preferencias": {"novedades_vista": None, "novedades_aviso": None}})
    s, n = pedir("GET", "/api/novedades")
    ok(s == 200 and n["versiones"] == py and n["vista"] is None, "/api/novedades da el historial y que todavía no se vio")
    pedir("PATCH", "/api/cuenta/yo", {"preferencias": {"novedades_vista": n["version"]}})
    s, n2 = pedir("GET", "/api/novedades")
    ok(n2["vista"] == n["version"], "marcar como vista se guarda en la cuenta")
    pedir("PATCH", "/api/cuenta/yo", {"preferencias": {"novedades_vista": None, "novedades_aviso": None}})

print(f"fallos={fallos}")
sys.exit(1 if fallos else 0)
