"""Utilizables (armas, vehículos, herramientas, llaves, consumibles, recogibles) y efectos (estelas, luces, partículas, decals, niebla
y postprocesado): el limpiador de la tabla `api/componentes.json` (copia idéntica de `nucleo/src/componentes.json`;
docs/DISENO_UTILIZABLES_EFECTOS.md).

Gemelos: `nucleo/src/componentes.rs` y `sitio/src/componentes.ts`; los tres pasan `nucleo/src/casos_componentes.json`
(api/pruebas/prueba_componentes.py). Devuelve siempre todos los campos de la clase, recorta al rango y nunca falla."""
import json
import math
import re
from pathlib import Path

RUTA = Path(__file__).resolve().parent.parent / "componentes.json"
TABLA: dict = json.loads(RUTA.read_text(encoding="utf-8"))
MAX_PUNTOS = 16
MAX_COMPONENTES = 8
UTILIZABLES = tuple(TABLA["utilizables"])
PLURAL = {"arma": "armas", "vehiculo": "vehiculos", "herramienta": "herramientas", "llave": "llaves", "consumible": "consumibles", "recogible": "recogibles"}
EFECTOS = tuple(TABLA["efectos"])
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


def r3(x: float) -> float:
    """= r3 del editor (Math.round: la mitad sube)."""
    r = math.floor(x * 1000 + 0.5) / 1000
    return 0.0 if r == 0 else r


def _num(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return float(v)


def _rango(d: dict, x: float) -> float:
    return max(d.get("min", -math.inf), min(d.get("max", math.inf), x))


def _punto(v):
    if not isinstance(v, list) or len(v) < 3:
        return None
    out = []
    for x in v[:3]:
        n = _num(x)
        if n is None:
            return None
        out.append(r3(max(-50.0, min(50.0, n))))
    return out


def _rueda(v):
    if not isinstance(v, dict):
        return None
    p = _punto(v.get("p"))
    if p is None:
        return None
    r = _num(v.get("radio"))
    return {"p": p, "radio": 0.35 if r is None else r3(max(0.05, min(5.0, r))), "motriz": v.get("motriz") is True, "gira": v.get("gira") is True}


def _copia(v):
    return json.loads(json.dumps(v))


def _campo(d: dict, v, defecto_extra=None):
    defecto = _copia(defecto_extra if defecto_extra is not None else d.get("def"))
    t = d.get("t")
    if t == "num":
        n = _num(v)
        return defecto if n is None else r3(_rango(d, n))
    if t == "entero":
        n = _num(v)
        return defecto if n is None else int(_rango(d, math.floor(n + 0.5)))
    if t == "bool":
        return v if isinstance(v, bool) else defecto
    if t == "texto":
        return v.strip()[:60] if isinstance(v, str) else defecto
    if t == "opcion":
        return v if isinstance(v, str) and v in d.get("opciones", []) else defecto
    if t == "color":
        return v.lower() if isinstance(v, str) and _COLOR.match(v) else defecto
    if t == "punto":
        p = _punto(v)
        return defecto if p is None else p
    if t == "puntos":
        return [p for p in map(_punto, v) if p is not None][:MAX_PUNTOS] if isinstance(v, list) else defecto
    if t == "ruedas":
        return [r for r in map(_rueda, v) if r is not None][:MAX_PUNTOS] if isinstance(v, list) else defecto
    return None


def _campos(defs: dict, v, extra: dict | None = None) -> dict:
    v = v if isinstance(v, dict) else {}
    extra = extra or {}
    return {k: _campo(d, v.get(k), extra.get(k)) for k, d in defs.items()}


def utilizable(v) -> dict | None:
    """{clase, …campos, peso, recoger} de un utilizable, o None si la clase no existe."""
    if not isinstance(v, dict) or not isinstance(v.get("clase"), str) or v["clase"] not in TABLA["utilizables"]:
        return None
    d = TABLA["utilizables"][v["clase"]]
    out = {"clase": v["clase"], **_campos(d["campos"], v)}
    extra = {"recoger": d["recoger"]} if isinstance(d.get("recoger"), bool) else None
    out.update(_campos(TABLA["comunes_utilizable"], v, extra))
    return out


def fx(clase: str, v) -> dict | None:
    """Los campos de un efecto (sin la clase), o None si la clase no existe."""
    d = TABLA["efectos"].get(clase) if isinstance(clase, str) else None
    if d is None:
        return None
    extra = None
    if clase == "particulas":
        preset = v.get("preset") if isinstance(v, dict) and isinstance(v.get("preset"), str) else "fuego"
        extra = TABLA["presets_particulas"].get(preset)
    return _campos(d["campos"], v, extra)


def _lista_num(v, n: int, defecto: float, mn: float, mx: float) -> list:
    v = v if isinstance(v, list) else []
    out = []
    for i in range(n):
        x = _num(v[i]) if i < len(v) else None
        out.append(defecto if x is None else r3(max(mn, min(mx, x))))
    return out


def componente(v) -> dict | None:
    """Un efecto pegado a un objeto: {clase, p, giro, tam, fx}."""
    if not isinstance(v, dict) or not isinstance(v.get("clase"), str):
        return None
    f = fx(v["clase"], v.get("fx"))
    if f is None:
        return None
    return {"clase": v["clase"], "p": _punto(v.get("p")) or [0.0, 0.0, 0.0], "giro": _lista_num(v.get("giro"), 2, 0.0, -360, 360),
            "tam": _lista_num(v.get("tam"), 3, 1.0, 0.01, 200), "fx": f}


def componentes(v) -> list:
    return [c for c in map(componente, v if isinstance(v, list) else []) if c is not None][:MAX_COMPONENTES]


def _valida(v) -> bool:
    return isinstance(v, dict) and isinstance(v.get("clase"), str) and v["clase"] in TABLA["utilizables"]


def utilizable_de(props, asset=None, catalogo=None) -> dict | None:
    """props.utilizable (gana campo a campo), si no el del asset, si no el del catálogo; con props.utilizable = false (o null) es un prop."""
    props = props if isinstance(props, dict) else {}
    if "utilizable" in props and props["utilizable"] in (None, False):      # prop a propósito (false: el editor no guarda null)
        return None
    fuentes = [catalogo, asset, props.get("utilizable")]
    top = next((f for f in reversed(fuentes) if _valida(f)), None)
    if top is None:
        return None
    junto: dict = {}
    for f in fuentes:
        if _valida(f) and f["clase"] == top["clase"]:
            junto.update(f)
    return utilizable(junto)


def de_catalogo(subtipo: str) -> dict | None:
    it = TABLA["catalogo_utilizables"].get(str(subtipo or ""))
    return _copia(it["u"]) if it else None


def efecto_de_doc(d: dict) -> dict | None:
    """El efecto de un objeto `efecto` (datos.efecto + datos.fx), limpio."""
    datos = d.get("datos") or {}
    clase = datos.get("efecto")
    f = fx(clase, datos.get("fx"))
    return {"clase": clase, "fx": f} if f is not None else None


def resumen_tabla() -> dict:
    """Para las descripciones del MCP: cada clase con sus campos y opciones."""
    def campos(defs):
        return {k: (d["opciones"] if d["t"] == "opcion" else d["t"]) for k, d in defs.items()}
    return {"utilizables": {k: campos(v["campos"]) for k, v in TABLA["utilizables"].items()},
            "efectos": {k: campos(v["campos"]) for k, v in TABLA["efectos"].items()}}
