"""Versión de la app y Novedades: salen de CHANGELOG.md (formato Keep a Changelog en español, docs/VERSIONES.md).

La versión es la primera «## [X.Y.Z] - AAAA-MM-DD» publicada (la sección «Sin publicar», si la hay, no cuenta y no se muestra).
El commit corto lo pone el despliegue en OO_COMMIT; en desarrollo se lee de git si se puede.
Gemela: `leer` de scripts/novedades.mjs (misma salida; prueba_novedades.py lo comprueba). Si cambias una, cambia la otra.
"""
import os
import re
import subprocess
from functools import lru_cache
from pathlib import Path

SECCIONES = ("Agregado", "Cambiado", "Arreglado", "Eliminado", "Seguridad")
_RAIZ = Path(__file__).resolve().parents[2]          # repo (desarrollo) o /srv (imagen: COPY CHANGELOG.md /srv/)
_VERSION = re.compile(r"^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})\s*$")
_PUNTO = re.compile(r"^\*\*(.+?)\*\*\s*(.*)$")


def ruta() -> Path:
    return Path(os.environ.get("OO_CHANGELOG") or _RAIZ / "CHANGELOG.md")


def leer(texto: str) -> list[dict]:
    """Versiones publicadas, de la más nueva a la más vieja: [{version, fecha, secciones: [{nombre, puntos: [{titulo, texto}]}]}]."""
    versiones: list[dict] = []
    actual = seccion = None
    for linea in texto.splitlines():
        linea = linea.rstrip()
        if linea.startswith("## "):
            m = _VERSION.match(linea)
            actual = {"version": m.group(1), "fecha": m.group(2), "secciones": []} if m else None
            if actual:
                versiones.append(actual)
            seccion = None
        elif actual is None:
            continue
        elif linea.startswith("### "):
            nombre = linea[4:].strip()
            seccion = {"nombre": nombre, "puntos": []} if nombre in SECCIONES else None
            if seccion:
                actual["secciones"].append(seccion)
        elif seccion is not None and linea.startswith("- "):
            t = re.sub(r"<!--.*?-->", "", linea[2:]).strip()
            m = _PUNTO.match(t)
            seccion["puntos"].append({"titulo": m.group(1), "texto": m.group(2)} if m else {"titulo": "", "texto": t})
    return versiones


@lru_cache(maxsize=1)
def _commit() -> str:
    c = os.environ.get("OO_COMMIT", "").strip()
    if c:
        return c[:7]
    if (_RAIZ / ".git").exists():
        try:
            r = subprocess.run(["git", "-C", str(_RAIZ), "rev-parse", "--short=7", "HEAD"], capture_output=True, text=True, timeout=3)
            return r.stdout.strip() if r.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            return ""
    return ""


_cache: dict = {"mtime": None, "versiones": []}


def versiones() -> list[dict]:
    """Lee CHANGELOG.md (con caché por fecha de modificación). Sin archivo, lista vacía: la app sigue funcionando."""
    p = ruta()
    try:
        mtime = p.stat().st_mtime
    except OSError:
        return []
    if _cache["mtime"] != mtime:
        _cache["versiones"] = leer(p.read_text(encoding="utf-8"))
        _cache["mtime"] = mtime
    return _cache["versiones"]


def actual() -> dict:
    """{version, fecha, commit}: lo que muestran /api/salud, el pie del panel y el menú Ayuda."""
    v = versiones()
    return {"version": v[0]["version"] if v else "0.0.0", "fecha": v[0]["fecha"] if v else None, "commit": _commit()}
