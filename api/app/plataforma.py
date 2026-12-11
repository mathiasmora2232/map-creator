"""Operaciones sobre los datos de un proyecto desde el servidor (sin editor): objetos del mapa, catálogo, versiones, petición de terreno,
exportar e importar. Las usan el servidor MCP (mcp_servidor.py) y la API REST.

Los documentos tienen el mismo formato que escribe el editor (editor/src/nucleo/editor.ts → docNuevo, limpiarDatos, guardarVersion), y
cada escritura sube la versión de la colección, así un editor abierto en ese proyecto ve los cambios al momento.
"""
import base64
import json
import math
import re
import secrets
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException

from . import config, db

COLS_VERSION = ["terreno", "grupos", "zonas", "guias", "calcos", "etiquetas", "reglas"]   # = productividad.ts
MAX_EXPORTAR_ARCHIVOS = 25 * 1024 * 1024


INSTRUCCIONES_ESPACIO = """Medidas: no calcules a ojo. medir_objetos, medir_distancias, altura_terreno, buscar_espacio_libre y alinear_objetos dan el dato exacto. Al
colocar o mover, el resultado trae «revision»: si hay algo pendiente, corrígelo (suele venir un sitio_libre). Al terminar, el servidor revisa
solo lo que creaste y apoya lo que quedó flotando o hundido; para lo que va en el aire a propósito pasa en_alto=true. No muevas objetos que
no creaste sin decirlo."""


def ahora_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def error(msg: str, code: str = "invalid_argument", status: int = 400):
    return HTTPException(status, {"error": msg, "code": code})


def _b36(n: int) -> str:
    s, a = "", "0123456789abcdefghijklmnopqrstuvwxyz"
    while True:
        n, r = divmod(n, 36)
        s = a[r] + s
        if n == 0:
            return s


def nuevo_id(mapa: str) -> str:
    """Igual que nuevoId() del editor: n-<mapa>-<tiempo en base 36><azar>."""
    return "n-%s-%s%s" % (mapa, _b36(int(time.time() * 1000)), "".join(secrets.choice("0123456789abcdefghijklmnopqrstuvwxyz") for _ in range(5)))


def r3(v):
    return round(v, 3) if isinstance(v, (int, float)) and not isinstance(v, bool) else v


# Claves de `datos` que no se aceptan sueltas: la posición y el giro van por sus parámetros (x, y, z, giro), que aplican la regla del
# terreno (una «y» dentro de datos enterraba el objeto); los extremos de un muro se calculan.
CLAVES_FIJAS = frozenset(("id", "x", "y", "z", "giroY", "x1", "z1", "x2", "z2", "origen"))


def _valor_seguro(v, ruta: str, hondo: int = 0):
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        if not math.isfinite(v):
            raise error("datos.%s: no es un número finito." % ruta)
        return v
    if isinstance(v, str):
        if len(v) > 2000:
            raise error("datos.%s: texto demasiado largo (máx. 2000)." % ruta)
        return v
    if hondo >= 4:
        raise error("datos.%s: demasiado anidado." % ruta)
    if isinstance(v, list):
        if len(v) > 500:
            raise error("datos.%s: lista demasiado larga (máx. 500)." % ruta)
        return [_valor_seguro(x, "%s[%d]" % (ruta, i), hondo + 1) for i, x in enumerate(v)]
    if isinstance(v, dict):
        return {str(k)[:60]: _valor_seguro(x, "%s.%s" % (ruta, k), hondo + 1) for k, x in list(v.items())[:100]}
    raise error("datos.%s: tipo no válido." % ruta)


def datos_seguros(d, base: dict | None = None) -> dict:
    """`datos` que manda la IA, comprobados: sin claves fijas (posición, giro, id), números finitos, tamaños razonables, y del mismo
    tipo que el valor que ya tiene el objeto (o el del catálogo): un número sigue siendo número."""
    if not isinstance(d, dict):
        return {}
    if len(d) > 100:
        raise error("datos: demasiadas claves (máx. 100).")
    fuera = sorted(k for k in d if k in CLAVES_FIJAS)
    if fuera:
        raise error("datos: %s no van en datos (usa x, y, z y giro)." % ", ".join(fuera))
    o = {}
    for k, v in d.items():
        k = str(k)
        if not k or len(k) > 60:
            raise error("datos: nombre de campo no válido.")
        v = _valor_seguro(v, k)
        prev = (base or {}).get(k)
        if isinstance(prev, (int, float)) and not isinstance(prev, bool) and v is not None and (isinstance(v, bool) or not isinstance(v, (int, float))):
            raise error("datos.%s: tiene que ser un número." % k)
        if k == "puntos" and v is not None:
            if not isinstance(v, list) or len(v) < 3 or not all(isinstance(p, list) and len(p) == 2 and all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in p) for p in v):
                raise error("datos.puntos: lista de al menos 3 puntos [x, z].")
        o[k] = v
    return o


def limpiar_datos(d: dict, tipo: str) -> dict:
    """= limpiarDatos() del editor para lo que se crea desde aquí (objetos y muros)."""
    o = {k: r3(v) for k, v in d.items() if v is not None}
    o.setdefault("giroY", 0)
    o.setdefault("origen", "base")
    if tipo.split(":")[0] == "muro":
        g, L = math.radians(o.get("giroY", 0)), o.get("sx", 0) / 2
        o["x1"], o["z1"] = r3(o["x"] - math.cos(g) * L), r3(o["z"] + math.sin(g) * L)
        o["x2"], o["z2"] = r3(o["x"] + math.cos(g) * L), r3(o["z"] - math.sin(g) * L)
    return o


def doc_nuevo(mapa: str, id_: str, tipo: str, datos: dict, autor: str, props: dict | None = None) -> dict:
    t = ahora_iso()
    d = {"esquema": 2, "mapa": mapa, "accion": "agregar", "ref": None, "id_objeto": id_, "tipo": tipo, "capa": "General",
         "datos": limpiar_datos(datos, tipo), "antes": None, "texto": "", "fotos": [], "creado": t, "actualizado": t, "autor": autor}
    if props:
        d["props"] = props
    return d


# ───────────── documentos ─────────────

async def leer_col(con, pid, col: str) -> dict:
    filas = await con.fetch("SELECT doc_id, datos FROM documentos WHERE proyecto_id = $1 AND coleccion = $2", pid, col)
    return {f["doc_id"]: json.loads(f["datos"]) for f in filas}


async def escribir(pid, cambios: dict[str, list[tuple[str, dict | None]]], usuario_id) -> None:
    """cambios = {coleccion: [(doc_id, datos o None para borrar)]}, todo en una transacción; sube la versión de cada colección.
    Dentro de una llamada del MCP o del chat del panel va al lote de la llamada (historial, deshacer) o, en un ensayo, no se escribe."""
    from . import operaciones
    if await operaciones.escribir_en_llamada(pid, cambios, usuario_id):
        return
    async with db.pool.acquire() as con, con.transaction():
        for col, docs in cambios.items():
            for doc_id, datos in docs:
                if datos is None:
                    await con.execute("DELETE FROM documentos WHERE proyecto_id = $1 AND coleccion = $2 AND doc_id = $3", pid, col, doc_id)
                else:
                    crudo = json.dumps(datos, ensure_ascii=False)
                    if len(crudo) > config.MAX_DOC_MB * 1024 * 1024:
                        raise error("El documento %s pasa de %d MB." % (doc_id, config.MAX_DOC_MB), "resource_exhausted", 413)
                    await con.execute(
                        "INSERT INTO documentos (proyecto_id, coleccion, doc_id, datos, actualizado_por) VALUES ($1, $2, $3, $4, $5) "
                        "ON CONFLICT (proyecto_id, coleccion, doc_id) DO UPDATE SET datos = excluded.datos, actualizado = now(), "
                        "actualizado_por = excluded.actualizado_por", pid, col, doc_id, crudo, usuario_id)
            await con.execute("INSERT INTO colecciones (proyecto_id, coleccion, version) VALUES ($1, $2, 1) "
                              "ON CONFLICT (proyecto_id, coleccion) DO UPDATE SET version = colecciones.version + 1", pid, col)
        await con.execute("UPDATE proyectos SET actualizado = now() WHERE id = $1", pid)


async def proyecto(con, pid) -> dict:
    p = await con.fetchrow("SELECT id, nombre, descripcion, plantilla, mapa_inicial, creado, actualizado FROM proyectos WHERE id = $1", pid)
    if not p:
        raise error("Ese proyecto no existe.", "not_found", 404)
    return dict(p)


# ───────────── catálogo (lo genera scripts/catalogo.mjs en el build) ─────────────

_catalogo: dict | None = None
_catalogo_mtime = 0.0


def catalogo() -> dict:
    global _catalogo, _catalogo_mtime
    ruta = Path(config.DIR_EDITOR) / "js" / "catalogo_items.json"
    try:
        m = ruta.stat().st_mtime
    except OSError:
        return {"categorias": {}, "items": []}
    if _catalogo is None or m != _catalogo_mtime:
        _catalogo, _catalogo_mtime = json.loads(ruta.read_text(encoding="utf-8")), m
    return _catalogo


def _sin_tilde(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn").lower()


def buscar_catalogo(texto: str = "", categoria: str = "", limite: int = 30) -> list[dict]:
    ws = _sin_tilde(texto).split()
    out = []
    for i in catalogo()["items"]:
        if categoria and i["categoria"] != categoria:
            continue
        t = _sin_tilde(" ".join([i["nombre"], i["categoria_nombre"], i["id"].replace("_", " ")]))
        if all(w in t for w in ws):
            d = i.get("datos") or {}
            out.append({"id": i["id"], "nombre": i["nombre"], "categoria": i["categoria_nombre"], "tipo": i["tipo"],
                        "tamano_m": [d.get("sx"), d.get("sy"), d.get("sz")]})
    return out[:max(1, min(200, limite))]


def item_catalogo(ident: str) -> dict | None:
    for i in catalogo()["items"]:
        if i["id"] == ident or i["tipo"] == ident:
            return i
    return None


# ───────────── objetos del mapa ─────────────

def _es_objeto(d: dict, mapa: str) -> bool:
    return isinstance(d, dict) and d.get("mapa") == mapa and d.get("accion") == "agregar" and d.get("tipo") != "nota"


async def objetos(pid, mapa: str, tipo: str = "", cerca: list | None = None, radio: float = 0, limite: int = 200) -> dict:
    async with db.pool.acquire() as con:
        docs = await leer_col(con, pid, "cambios")
    lista = []
    for doc_id, d in docs.items():
        if not _es_objeto(d, mapa):
            continue
        if tipo and not str(d.get("tipo", "")).startswith(tipo):
            continue
        x, z = d.get("datos", {}).get("x", 0), d.get("datos", {}).get("z", 0)
        if cerca and radio and math.hypot(x - cerca[0], z - cerca[1]) > radio:
            continue
        dd = d.get("datos", {})
        lista.append({"id": d.get("id_objeto") or doc_id, "doc": doc_id, "tipo": d.get("tipo"), "nombre": (d.get("props") or {}).get("nombre"),
                      "x": dd.get("x"), "y": dd.get("y"), "z": dd.get("z"), "giro": dd.get("giroY", 0),
                      "tamano_m": [dd.get("sx"), dd.get("sy"), dd.get("sz")], "capa": d.get("capa")})
    lista.sort(key=lambda o: o["id"])
    return {"total": len(lista), "objetos": lista[:max(1, min(2000, limite))]}


async def tipos_validos(pid) -> dict:
    """Tipos de modelos importados en el proyecto (modelo:<id> → nombre)."""
    async with db.pool.acquire() as con:
        assets = await leer_col(con, pid, "assets")
    return {"modelo:" + k: v.get("nombre", k) for k, v in assets.items() if isinstance(v, dict) and v.get("tipo") == "modelo"}


async def colocar(pid, mapa: str, objetos_: list[dict], usuario) -> dict:
    if not objetos_ or len(objetos_) > 500:
        raise error("Entre 1 y 500 objetos por llamada.")
    from . import espacio
    modelos = await tipos_validos(pid)
    m = await espacio.cargar(pid, mapa)
    async with db.pool.acquire() as con:
        assets = await leer_col(con, pid, "assets")
    docs, ids, errores = [], [], []
    for j, o in enumerate(objetos_):
        tipo = str(o.get("tipo", ""))
        it = item_catalogo(tipo)
        if not it and tipo not in modelos:
            errores.append("#%d: «%s» no está en el catálogo ni en los modelos del proyecto (usa buscar_catalogo)" % (j, tipo))
            continue
        try:
            x, z = float(o["x"]), float(o["z"])
        except (KeyError, TypeError, ValueError):
            errores.append("#%d: faltan x o z" % j)
            continue
        datos = dict(it["datos"]) if it else {}
        if not it:      # modelo importado: su tamaño de verdad, como lo coloca el editor
            a = assets.get(tipo[len("modelo:"):]) or {}
            d0, k0 = a.get("d0") or [1, 1, 1], a.get("escala") or 1
            datos = {"sx": d0[0] * k0, "sy": d0[1] * k0, "sz": d0[2] * k0, "color": "#ffffff"}
        suelo = m.altura(x, z)
        y = float(o["y"]) if isinstance(o.get("y"), (int, float)) else suelo
        if y < suelo - 0.01 and o.get("en_alto") is not True:      # una y por debajo del terreno (p. ej. y=0 en una loma) lo enterraría
            y = suelo
        datos.update({"x": x, "y": y, "z": z, "giroY": float(o.get("giro") or 0)})
        f = o.get("escala")
        if isinstance(f, (int, float)) and f > 0 and f != 1:
            for k in ("sx", "sy", "sz"):
                if isinstance(datos.get(k), (int, float)):
                    datos[k] = datos[k] * f
        if isinstance(o.get("datos"), dict):
            try:
                datos.update(datos_seguros(o["datos"], datos))
            except HTTPException as e:
                errores.append("#%d: %s" % (j, e.detail["error"]))
                continue
        id_ = nuevo_id(mapa) + str(j)
        props = dict({"ia": True}, **({"nombre": str(o["nombre"])[:80]} if o.get("nombre") else {}), **({"libre": True} if o.get("en_alto") is True else {}))
        docs.append((id_, doc_nuevo(mapa, id_, it["tipo"] if it else tipo, datos, usuario["nombre"], props)))
        ids.append(id_)
    if docs:
        await escribir(pid, {"cambios": docs}, usuario["id"])
    return {"colocados": len(ids), "ids": ids, "errores": errores}


# tipos de muro del editor (editor/src/catalogo/presets_muro.ts): alto, grosor, material y color de cada uno
PRESETS_MURO = {"exterior": (3.6, 0.5, "pintura", "#ecebe4"), "tabique": (2.6, 0.1, "pintura", "#e8e6df"), "bloque": (2.8, 0.2, "bloque", "#d9d6cf"),
                "bajo": (1.0, 0.15, "bloque", "#d9d6cf"), "malla": (2.0, 0.06, "metal", "#7d848b"), "reja": (1.8, 0.06, "metal", "#202428")}


def unir_extremos(tramos: list[list[float]], fijos: list[list[float]], tol: float = 0.3) -> list[list[float]]:
    """Paredes que casi se tocan: cada extremo nuevo se pega al extremo más cercano (de una pared que ya existía o de otra de la misma
    llamada) a menos de `tol`; si no hay ninguno, al cuerpo de la pared más cercana (unión en T). Solo a la misma altura (±0,3 m).
    tramos y fijos: [x1, z1, x2, z2, y]. Mismas cuentas que `OOUnionParedes.unirExtremos` (editor/src/nucleo/menu.ts)."""
    T = [list(t) for t in tramos]
    pegado = [[False, False] for _ in T]

    def cerca(a, b):
        return abs(a - b) <= 0.3
    for i in range(len(T)):
        for k in range(2):
            x, z, y = T[i][2 * k], T[i][2 * k + 1], T[i][4]
            mejor, dm = None, tol
            for f in list(fijos) + T[:i]:
                if not cerca(f[4], y):
                    continue
                for q in range(2):
                    d = math.hypot(f[2 * q] - x, f[2 * q + 1] - z)
                    if d < dm:
                        dm, mejor = d, (f[2 * q], f[2 * q + 1])
            if mejor:
                T[i][2 * k], T[i][2 * k + 1] = mejor
                pegado[i][k] = True
    for i in range(len(T)):
        for k in range(2):
            if pegado[i][k]:
                continue
            x, z, y = T[i][2 * k], T[i][2 * k + 1], T[i][4]
            mejor, dm = None, tol
            for j, s in [(-1, f) for f in fijos] + list(enumerate(T)):
                if j == i or not cerca(s[4], y):
                    continue
                dx, dz = s[2] - s[0], s[3] - s[1]
                L2 = dx * dx + dz * dz
                if L2 < 1e-6:
                    continue
                t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2
                if t <= 0.01 or t >= 0.99:
                    continue
                px, pz = s[0] + dx * t, s[1] + dz * t
                d = math.hypot(px - x, pz - z)
                if d < dm:
                    dm, mejor = d, (px, pz)
            if mejor:
                T[i][2 * k], T[i][2 * k + 1] = mejor
    return [list(tramos[i]) if math.hypot(t[2] - t[0], t[3] - t[1]) < 0.05 else [round(v, 3) for v in t[:4]] + [t[4]] for i, t in enumerate(T)]


def extremos_y_datos(x1: float, z1: float, x2: float, z2: float) -> dict:
    """Datos de un muro recto de (x1, z1) a (x2, z2) (centro, largo y giro como el editor)."""
    return {"x": (x1 + x2) / 2, "z": (z1 + z2) / 2, "sx": math.hypot(x2 - x1, z2 - z1), "giroY": math.degrees(math.atan2(-(z2 - z1), x2 - x1))}


def extremos_muro(d: dict) -> list[float]:
    """[x1, z1, x2, z2, y] de los datos de un muro (como `poligonosCerrados` del editor)."""
    g, L = math.radians(float(d.get("giroY") or 0)), float(d.get("sx") or 0) / 2
    x, z = float(d.get("x") or 0), float(d.get("z") or 0)
    ux, uz = math.cos(g), -math.sin(g)
    return [x - ux * L, z - uz * L, x + ux * L, z + uz * L, float(d.get("y") or 0)]


async def paredes(pid, mapa: str, tramos: list[dict], usuario) -> dict:
    """Muros rectos de (x1, z1) a (x2, z2). `tipo` (bajo, tabique, bloque, exterior, malla, reja) los hace como ese tipo del editor."""
    if not tramos or len(tramos) > 500:
        raise error("Entre 1 y 500 paredes por llamada.")
    base = item_catalogo("muro") or {"tipo": "muro", "datos": {"sy": 2.6, "sz": 0.15, "color": "#d8d4cc"}}
    docs, ids = [], []
    crudos = []
    for j, t in enumerate(tramos):
        try:
            crudos.append([float(t[k]) for k in ("x1", "z1", "x2", "z2")] + [float(t.get("y") or 0)])
            if not all(math.isfinite(v) for v in crudos[-1]):
                raise ValueError
        except (KeyError, TypeError, ValueError, AttributeError):
            raise error("Pared #%d: faltan x1, z1, x2 o z2." % j)
    # prevenir antes que arreglar: los extremos que casi se tocan se juntan (con las paredes que ya hay y entre sí)
    async with db.pool.acquire() as con:
        existentes = await leer_col(con, pid, "cambios")
    fijos = [extremos_muro(d.get("datos") or {}) for d in existentes.values()
             if isinstance(d, dict) and d.get("accion") == "agregar" and d.get("mapa") == mapa and (d.get("tipo") or "").split(":")[0] == "muro"
             and not (d.get("datos") or {}).get("curva")]
    unidos = unir_extremos(crudos, fijos)
    for j, t in enumerate(tramos):
        x1, z1, x2, z2 = unidos[j][:4]
        L = math.hypot(x2 - x1, z2 - z1)
        if L < 0.05:
            continue
        datos = dict(base["datos"])
        pre = PRESETS_MURO.get(t.get("tipo") or "")
        if pre:
            datos.update({"preset": t["tipo"], "sy": pre[0], "sz": pre[1], "material": pre[2], "color": pre[3]})
        datos.update(extremos_y_datos(x1, z1, x2, z2))
        for k in ("alto", "grosor"):
            if t.get(k) is not None and not (isinstance(t[k], (int, float)) and not isinstance(t[k], bool) and 0 < t[k] < 200):
                raise error("Pared #%d: %s tiene que ser un número mayor que 0 (m), no %r." % (j, k, t[k]))
        datos.update({"y": float(t.get("y") or 0), "sy": float(t.get("alto") or datos.get("sy") or 2.6), "sz": float(t.get("grosor") or datos.get("sz") or 0.15)})
        if t.get("color"):
            datos["color"] = str(t["color"])[:9]
        id_ = nuevo_id(mapa) + "m" + str(j)
        props = {"ia": True, **({"nombre": str(t["nombre"]).strip()[:80]} if str(t.get("nombre") or "").strip() else {})}   # auditoría 2, medio 10
        docs.append((id_, doc_nuevo(mapa, id_, base["tipo"], datos, usuario["nombre"], props)))
        ids.append(id_)
    if docs:
        await escribir(pid, {"cambios": docs}, usuario["id"])
    return {"creadas": len(ids), "ids": ids}


FORMAS_TECHO = ("plano", "una_pendiente", "dos_aguas", "cuatro_aguas", "galpon", "industrial")
FORMAS_ESCALERA = ("recta", "L", "U", "caracol")
PRESETS_ESCALERA = ("madera", "flotante", "industrial", "concreto", "caracol", "castillo", "oficina", "jardin")


def datos_losa(t: dict, techo: bool) -> dict:
    """Piso o techo como los del editor: contorno en `puntos` [[x, z], …], o un rectángulo con x, z (centro), ancho y fondo."""
    if t.get("puntos"):
        pts = [[float(a), float(b)] for a, b in t["puntos"]][:200]
        if len(pts) < 3:
            raise ValueError
    else:
        x, z, w, f = (float(t[k]) for k in ("x", "z", "ancho", "fondo"))
        if w <= 0 or f <= 0:
            raise ValueError
        pts = [[x - w / 2, z - f / 2], [x + w / 2, z - f / 2], [x + w / 2, z + f / 2], [x - w / 2, z + f / 2]]
    if any(not math.isfinite(v) for p in pts for v in p):
        raise ValueError
    cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    xs, zs = [p[0] for p in pts], [p[1] for p in pts]
    grosor = float(t.get("grosor") or (0.15 if techo else 0.03))
    d = {"x": cx, "y": float(t.get("y") or (2.6 if techo else 0)), "z": cz, "giroY": 0, "puntos": [[round(a - cx, 4), round(b - cz, 4)] for a, b in pts],
         "grosor": grosor, "color": str(t.get("color") or ("#b9b4aa" if techo else "#cfc7b8"))[:9],
         "sx": max(xs) - min(xs), "sy": grosor, "sz": max(zs) - min(zs)}
    area = abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
    if area < 0.05:
        raise ValueError     # puntos repetidos o en línea: no es un recinto
    if not techo:
        # como el editor (asistente.ts): sin `area` la habitación marcaba 0 m²
        d.update({"area": round(area, 3), "alto": float(t.get("alto") or 2.6)})
    if techo and t.get("forma") in FORMAS_TECHO:
        # sin el resto de campos: el editor usa los normales de cada forma
        d["forma"] = t["forma"]
        if not t.get("color"):
            del d["color"]   # sin color pedido, el de su cubierta (tejas, chapa…): como el editor (asistente.ts)
        if t.get("inclinacion") is not None:
            d["inclinacion"] = min(60.0, max(3.0, float(t["inclinacion"])))
    elif not techo:
        d["alto"] = float(t.get("alto") or 2.6)
    return d


ESTILOS_BARANDA = ("ninguna", "barrotes", "madera", "vidrio", "cables", "tubo", "muro", "almenas", "pared")


def datos_escalera(t: dict) -> dict:
    """Escalera nueva (`v: 2`, la de la herramienta del editor) a partir del pie (x, z), el rumbo en grados y lo que sube; o, con
    `llegada` [x, z], terminando justo ahí (el borde del piso de arriba) y subiendo desde el pie hacia ella. Mismas cuentas que
    editor/src/construccion/escalera_plan.ts (gemela en escalera_plan.py). El editor la dibuja con el preset y abre el hueco."""
    from . import escalera_plan as ep
    px, pz = float(t["x"]), float(t["z"])
    preset = t.get("preset") if t.get("preset") in ep.PRESETS else "madera"
    pr = ep.PRESETS[preset]
    forma = t.get("forma") if t.get("forma") in FORMAS_ESCALERA else (pr["forma"] if pr["forma"] != "auto" else "recta")
    d = {"v": 2, "preset": preset, "forma": forma, "giro": "der" if t.get("lado") == "der" else "izq", "y": float(t.get("y") or 0),
         "giroY": float(t.get("giro") or 0), "alto": min(30.0, max(0.15, float(t.get("alto") or 2.8))),
         "ancho": max(0.6, float(t.get("ancho") or pr["ancho"])), "estructura": pr["estructura"], "abierta": pr["abierta"],
         "color": str(t.get("color") or pr["color"])[:9]}
    baranda = {}
    estilo = t.get("baranda") if t.get("baranda") in ESTILOS_BARANDA else None
    lados = t.get("barandas") if t.get("barandas") in ("ninguna", "izq", "der", "ambas") else None
    for lado in ("izq", "der"):
        if lados and lados not in ("ambas", lado):
            baranda[lado] = {"estilo": "ninguna"}
        elif estilo:
            baranda[lado] = {"estilo": estilo}
    if baranda:
        d["baranda"] = baranda
    ll = t.get("llegada")
    if isinstance(ll, (list, tuple)) and len(ll) == 2:
        E = [float(ll[0]), float(ll[1])]
        dx, dz = E[0] - px, E[1] - pz
        L = math.hypot(dx, dz)
        return ep.colocar(d, E, [dx / L, dz / L] if L > 0.05 else [1.0, 0.0])
    return ep.con_pie(ep.normalizar(d), [px, pz])


ESTILOS_PUERTA = ("metal_oficina", "madera", "paneles", "doble", "simple", "vidrio_aluminio", "vidrio", "bano_gris", "corrediza", "granero", "bolsillo",
                  "persiana", "seccional", "basculante", "reja", "medieval", "porton_castillo", "moderna")
# modelos de ventana del editor (catalogo.ts y aberturas_pro.ts); "" es la clásica con parteluz. Los mismos en asistente.ts
MODELOS_VENTANA = ("", "fija", "dos_hojas", "corredera", "guillotina", "cuadricula", "contraventanas", "arco", "medieval", "aspillera")
# colores por defecto de cada estilo (marco, hoja): sin esto una puerta «madera» se guardaba con el gris de la metálica (auditoría 2, medio 14).
# Mismos en editor/src/nucleo/asistente.ts (COLORES_PUERTA)
_MADERA = ("#6b4a2f", "#9a6a42")
COLORES_PUERTA = {"madera": _MADERA, "paneles": _MADERA, "doble": _MADERA, "simple": ("#e8e4dc", "#f2efe8"), "granero": ("#5a3a24", "#8b4a2b"),
                  "medieval": ("#4a3220", "#6b4a2f"), "porton_castillo": ("#3e2a1a", "#5e4128"), "moderna": ("#2f3338", "#3a3f45")}
_ALIAS_VENTANA = {"clasica": "", "clásica": "", "normal": ""}


def _de_lista(t: dict, k: str, validos, defecto, alias=None, que: str = ""):
    """Un valor de una lista cerrada: falta → `defecto`; desconocido → error con la lista (antes se cambiaba sin avisar)."""
    v = t.get(k)
    if v is None or v == "":
        return defecto
    v = (alias or {}).get(str(v).strip().lower(), v)
    if v not in validos:
        raise error("%s: %s «%s» no existe. Usa uno de: %s." % (que, k, t.get(k), ", ".join(x or "clasica" for x in validos)))
    return v


class _SinPared(Exception):
    """La puerta apunta a algo que no es una pared nueva del mapa."""


TIPOS_TRAMPILLA = {"trampilla": "", "lisa": "lisa", "sotano": "sotano"}


def datos_puerta(t: dict, muro: dict, muro_id: str) -> dict:
    """Puerta encajada en una pared nueva, como la pone a mano el editor (colocarHueco de editor.ts): a `u` metros del centro de la pared,
    a lo largo de ella; la pared le abre el hueco sola. Mismas cuentas en editor/src/nucleo/asistente.ts (construir → puertas)."""
    g = math.radians(float(muro.get("giroY") or 0))
    largo, alto_muro = float(muro["sx"]), float(muro["sy"])
    w = min(max(0.4, float(t.get("ancho") or 0.9)), max(0.4, largo - 0.1))
    u = max(-(largo - w) / 2, min((largo - w) / 2, float(t.get("u") or 0)))
    estilo = _de_lista(t, "estilo", ESTILOS_PUERTA, "metal_oficina", que="Puerta")
    marco, hoja = COLORES_PUERTA.get(estilo, ("#5d666b", "#4a555a"))
    d = {"x": float(muro["x"]) + u * math.cos(g), "y": float(muro.get("y") or 0), "z": float(muro["z"]) - u * math.sin(g),
         "giroY": float(muro.get("giroY") or 0) + (180 if t.get("abre_al_otro_lado") else 0),
         "sx": w, "sy": min(float(t.get("alto") or 2.1), alto_muro - 0.1), "sz": float(muro.get("sz") or 0.15), "alfeizar": 0,
         "color": str(t.get("color") or marco)[:9], "hoja": str(t.get("hoja") or hoja)[:9], "muro": muro_id, "muro_alto": alto_muro, "estilo": estilo}
    if t.get("auto") in ("si", "no"):
        d["auto"] = t["auto"]
    if t.get("hojas") in (1, 2):
        d["hojas"] = t["hojas"]
    if d["sy"] < 0.5:
        raise ValueError
    return d


class _Interior(Exception):
    """La ventana cae en un muro interior (hay techo o piso encima a los dos lados)."""


def _poligono(d: dict) -> list:
    """Contorno en el mundo de un piso o un techo: `puntos` locales girados con giroY, o el rectángulo sx × sz."""
    g = math.radians(float(d.get("giroY") or 0))
    c, s_ = math.cos(g), math.sin(g)
    pts = d.get("puntos")
    if not pts:
        w, f = float(d.get("sx") or 0) / 2, float(d.get("sz") or 0) / 2
        pts = [[-w, -f], [w, -f], [w, f], [-w, f]]
    x0, z0 = float(d.get("x") or 0), float(d.get("z") or 0)
    return [(x0 + float(a) * c + float(b) * s_, z0 - float(a) * s_ + float(b) * c) for a, b in pts]


def _dentro(x: float, z: float, pts: list) -> bool:
    d, j = False, len(pts) - 1
    for i in range(len(pts)):
        (ax, az), (bx, bz) = pts[i], pts[j]
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            d = not d
        j = i
    return d


def lado_exterior(muro: dict, u: float, losas: list) -> int | None:
    """Qué cara de la pared da afuera en el punto `u` (metros desde su centro, a lo largo): +1 la +Z local (normal (sin g, cos g)),
    −1 la −Z, 0 si es un muro interior y None si no se sabe. Un lado está «dentro» si tiene un techo o un piso encima (entre 1,2 y 15 m
    sobre la base de la pared): así un patio abierto cuenta como fuera aunque tenga piso. Sin techos a ningún lado, decide el piso
    (habitación) a su altura, si solo hay uno. `losas`: [(tipo, datos)] de pisos («habitacion») y techos. Gemela de ladoExterior en
    editor/src/nucleo/asistente.ts: si cambias una, cambia la otra."""
    g = math.radians(float(muro.get("giroY") or 0))
    y = float(muro.get("y") or 0)
    px, pz = float(muro["x"]) + u * math.cos(g), float(muro["z"]) - u * math.sin(g)
    nx, nz, dd = math.sin(g), math.cos(g), float(muro.get("sz") or 0.15) / 2 + 0.5
    polis = [(tipo, d, _poligono(d)) for tipo, d in losas]

    def cubierto(qx, qz):
        return any(y + 1.2 < float(d.get("y") or 0) <= y + 15 and _dentro(qx, qz, pts) for _, d, pts in polis)

    def en_piso(qx, qz):
        return any(tipo == "habitacion" and abs(float(d.get("y") or 0) - y) <= 0.6 and _dentro(qx, qz, pts) for tipo, d, pts in polis)
    for f in (cubierto, en_piso):
        a, b = f(px + nx * dd, pz + nz * dd), f(px - nx * dd, pz - nz * dd)
        if a and b:
            return 0 if f is cubierto else None
        if a or b:
            return -1 if a else 1
    return None


def datos_ventana(t: dict, muro: dict, muro_id: str, losas: list) -> dict:
    """Ventana encajada en una pared que ya existe, con la cara de fuera (+Z local) hacia fuera. Solo en muros exteriores: si los dos
    lados están bajo techo lanza _Interior. Mismas cuentas en editor/src/nucleo/asistente.ts (construir → ventanas)."""
    g = float(muro.get("giroY") or 0)
    largo, alto_muro = float(muro["sx"]), float(muro["sy"])
    w = min(max(0.2, float(t.get("ancho") or 1.2)), max(0.2, largo - 0.3))
    u = max(-(largo - w) / 2 + 0.1, min((largo - w) / 2 - 0.1, float(t.get("u") or 0)))
    modelo = _de_lista(t, "modelo", MODELOS_VENTANA, "", _ALIAS_VENTANA, que="Ventana")
    al = max(0.0, float(t.get("alfeizar") if t.get("alfeizar") is not None else 0.9))
    h = min(float(t.get("alto") or 1.2), alto_muro - al - 0.15)
    if h < 0.2 or w <= 0:
        raise ValueError
    lado = lado_exterior(muro, u, losas)
    if lado == 0:
        raise _Interior
    a = math.radians(g)
    d = {"x": float(muro["x"]) + u * math.cos(a), "y": float(muro.get("y") or 0), "z": float(muro["z"]) - u * math.sin(a),
         "giroY": g + (180 if lado == -1 else 0), "sx": w, "sy": h, "sz": float(muro.get("sz") or 0.15), "alfeizar": al,
         "color": str(t.get("color") or ("#4a3220" if modelo in ("arco", "medieval") else "#f2efe8"))[:9],
         "hoja": str(t.get("hoja") or "#3f6b4a")[:9], "muro": muro_id, "muro_alto": alto_muro, "modeloVentana": modelo}
    return d        # sin colorMuro: el editor lo saca de la pared (`muro`), así no queda viejo al pintarla (auditoría 2, medio 11)


def datos_trampilla(t: dict) -> dict:
    """Trampilla en un piso (abre su hueco en la losa que tiene a su altura) o puerta de sótano (tipo «sotano»)."""
    tipo = TIPOS_TRAMPILLA.get(t.get("tipo") or "trampilla", "")
    return {"x": float(t["x"]), "y": float(t.get("y") or 0), "z": float(t["z"]), "giroY": float(t.get("giro") or 0),
            "sx": max(0.3, float(t.get("ancho") or (1.4 if tipo == "sotano" else 0.9))), "sz": max(0.3, float(t.get("largo") or (1.6 if tipo == "sotano" else 0.9))),
            "apertura": 0, "fondo": max(0.5, float(t.get("fondo") or 2.6)), "modeloTrampilla": tipo,
            "color": str(t.get("color") or "#55595e")[:9], "hoja": str(t.get("hoja") or "#7a5a3c")[:9]}


PRESETS_BALCON = ("moderno", "castillo", "clasico", "industrial", "madera")
_GROSOR_BALCON = {"moderno": 0.18, "castillo": 0.3, "clasico": 0.2, "industrial": 0.1, "madera": 0.12}
TIPOS_BALCON = ("balcon", "terraza", "pasarela", "almena")


def _r3(v: float) -> float:
    return math.floor(v * 1000 + 0.5) / 1000


def datos_balcon(t: dict, muro: dict | None, muro_id: str | None, piso: dict | None = None) -> tuple[dict, list[tuple[str, dict]]]:
    """Balcón, terraza, pasarela o almenas (objeto `balcon`, editor/src/construccion/balcones.ts). Gemela simple de `OOBalcones.pedido`:
    el editor además se estira hasta las paredes y pisos que tenga a menos de 60 cm y elige solo el nivel y el lado de fuera; aquí el nivel
    es `nivel` (o la base de la pared) y el lado, `lado` (izq = +Z de la pared, der = −Z; por defecto +Z). Devuelve los datos y la salida
    que hay que abrir en la pared: [(tipo, datos)] (puerta si el balcón está a la altura de la base de la pared; si no, un vano)."""
    tipo = t.get("tipo") if t.get("tipo") in TIPOS_BALCON else "balcon"
    preset = t.get("preset") if t.get("preset") in PRESETS_BALCON else ("castillo" if tipo == "almena" else "moderno")
    gro = max(0.05, float(t.get("grosor") or _GROSOR_BALCON[preset]))
    d: dict = {"variante": tipo, "preset": preset, "origen": "base"}
    if t.get("baranda") in ESTILOS_BARANDA:
        d["baranda"] = {"estilo": t["baranda"]}
    salida: list[tuple[str, dict]] = []
    if tipo in ("balcon", "almena"):
        if muro is None:
            raise _SinPared(str(t.get("pared") or ""))
        g = math.radians(float(muro.get("giroY") or 0))
        ux, uz, L = math.cos(g), -math.sin(g), float(muro.get("sx") or 1)
        espesor, base, alto_muro = max(0.05, float(muro.get("sz") or 0.15)), float(muro.get("y") or 0), float(muro.get("sy") or 2.5)
        lado = -1 if t.get("lado") == "der" else 1
        if tipo == "almena":
            d.update({"x": float(muro["x"]), "z": float(muro["z"]), "y": _r3(base + alto_muro), "giroY": _r3(float(muro.get("giroY") or 0) + (180 if lado < 0 else 0)),
                      "sx": L, "sz": max(0.2, espesor), "sy": 1.6, "muro": muro_id})
            return d, salida
        ancho = min(max(0.8, float(t.get("ancho") or 2.4)), L)
        fondo = max(0.6, float(t.get("fondo") or 1.2))
        u = max(-L / 2 + ancho / 2, min(L / 2 - ancho / 2, float(t.get("u") or 0)))
        nivel = float(t["nivel"]) if t.get("nivel") is not None else base
        n = (-uz * lado, ux * lado)
        F = fondo + espesor / 2
        d.update({"x": _r3(float(muro["x"]) + ux * u), "z": _r3(float(muro["z"]) + uz * u), "y": _r3(nivel - gro), "grosor": gro,
                  "giroY": _r3(math.degrees(math.atan2(n[0], n[1]))), "muro": muro_id,
                  "puntos": [[_r3(-ancho / 2), _r3(-espesor / 2)], [_r3(ancho / 2), _r3(-espesor / 2)], [_r3(ancho / 2), _r3(F)], [_r3(-ancho / 2), _r3(F)]],
                  "abiertos": [False, True, True, True], "sx": _r3(ancho), "sz": _r3(F + espesor / 2), "sy": _r3(gro + 1.1)})
        if t.get("puerta") is not False:
            comun = {"x": _r3(float(muro["x"]) + ux * u), "z": _r3(float(muro["z"]) + uz * u), "giroY": float(muro.get("giroY") or 0), "sz": espesor,
                     "muro": muro_id, "muro_alto": alto_muro, "y": base}
            sobre = nivel - base
            if sobre < 0.1:
                salida.append(("puerta", dict(comun, sx=0.9, sy=min(2.1, alto_muro - 0.1), alfeizar=0, color="#5d666b", hoja="#4a555a", estilo="vidrio_aluminio")))
            elif alto_muro - sobre >= 2.0:
                salida.append(("hueco", dict(comun, sx=1.0, sy=2.1, alfeizar=_r3(sobre))))
        return d, salida
    if tipo == "terraza":
        if piso is None:
            raise ValueError
        pts = piso.get("puntos") or []
        if len(pts) < 3:
            raise ValueError
        top = float(piso.get("y") or 0) + float(piso.get("grosor") or piso.get("sy") or 0.03) + 0.012
        d.update({"x": float(piso["x"]), "z": float(piso["z"]), "y": _r3(top), "giroY": float(piso.get("giroY") or 0), "sinLosa": True, "grosor": 0.05,
                  "puntos": [[float(p[0]), float(p[1])] for p in pts], "abiertos": [True] * len(pts), "sx": float(piso.get("sx") or 1), "sz": float(piso.get("sz") or 1), "sy": 1.1})
        return d, salida
    a, b = [float(v) for v in t["desde"]], [float(v) for v in t["hasta"]]
    if len(a) != 3 or len(b) != 3:
        raise ValueError
    dx, dz = b[0] - a[0], b[2] - a[2]
    L = math.hypot(dx, dz)
    if L < 0.3:
        raise ValueError
    W = max(0.6, float(t.get("ancho") or 1.5))
    dy = _r3(b[1] - a[1])
    L2 = L + 0.3   # entra 15 cm en cada piso
    d.update({"x": _r3((a[0] + b[0]) / 2), "z": _r3((a[2] + b[2]) / 2), "y": _r3(a[1] - gro), "giroY": _r3(math.degrees(math.atan2(-dz / L, dx / L))), "grosor": gro,
              "dy": dy if abs(dy) > 0.02 else 0, "puntos": [[_r3(-L2 / 2), _r3(-W / 2)], [_r3(L2 / 2), _r3(-W / 2)], [_r3(L2 / 2), _r3(W / 2)], [_r3(-L2 / 2), _r3(W / 2)]],
              "abiertos": [True, False, True, False], "sx": _r3(L2), "sz": _r3(W), "sy": _r3(gro + 1.1 + abs(dy))})
    return d, salida


async def construir(pid, mapa: str, pisos: list, techos: list, escaleras: list, usuario, puertas: list | None = None, trampillas: list | None = None,
                    balcones: list | None = None, ventanas: list | None = None) -> dict:
    """Pisos, techos, escaleras, puertas, trampillas, balcones y ventanas de verdad (los mismos objetos que hace una persona en el editor):
    cada uno por separado, y el editor abre solo los huecos donde una escalera o una trampilla llega a un piso o techo, y donde una puerta o
    una ventana está en su pared. Las ventanas solo van en muros exteriores (lado_exterior): las de un muro interior no se ponen y vuelven
    en `errores`."""
    docs, ids, errores = [], [], []
    puertas, trampillas, balcones, ventanas = puertas or [], trampillas or [], balcones or [], ventanas or []
    if not 1 <= len(pisos) + len(techos) + len(escaleras) + len(puertas) + len(trampillas) + len(balcones) + len(ventanas) <= 300:
        raise error("Entre 1 y 300 piezas por llamada.")
    muros: dict = {}
    losas: dict = {}         # id → datos (terrazas)
    losas_v: list = []       # [(tipo, datos)] de pisos y techos (qué cara de cada pared da afuera)
    if ventanas:   # todas las paredes, pisos y techos del mapa
        async with db.pool.acquire() as con:
            todos = await leer_col(con, pid, "cambios")
        for d in todos.values():
            if not isinstance(d, dict) or d.get("accion") != "agregar" or d.get("mapa") not in (None, mapa):
                continue
            tb_ = (d.get("tipo") or "").split(":")[0]
            if tb_ == "muro":
                muros[d.get("id_objeto")] = d.get("datos") or {}
            elif tb_ in ("habitacion", "techo", "fundacion"):
                losas[d.get("id_objeto")] = d.get("datos") or {}
                if tb_ != "fundacion":
                    losas_v.append((tb_, d.get("datos") or {}))
    elif puertas or balcones:
        pedidos = [str(t.get(k) or "") for t in puertas + balcones if isinstance(t, dict) for k in ("pared", "piso") if t.get(k)]
        for d in (await _docs_por_ids(pid, pedidos + [x[1:] for x in pedidos if x.startswith("n")])).values():
            tb_ = (d.get("tipo") or "").split(":")[0]
            if tb_ == "muro":
                muros[d.get("id_objeto")] = d.get("datos") or {}
            elif tb_ in ("habitacion", "techo", "fundacion"):
                losas[d.get("id_objeto")] = d.get("datos") or {}

    def pared(t: dict) -> str:
        mid = str(t.get("pared") or "")
        if mid not in muros and mid.startswith("n"):   # el id tal cual o con la «n» del editor delante
            mid = mid[1:]
        if mid not in muros:
            raise _SinPared(mid)
        return mid

    def puerta(t: dict) -> dict:
        mid = pared(t)
        return datos_puerta(t, muros[mid], mid)

    def ventana(t: dict) -> dict:
        mid = pared(t)
        return datos_ventana(t, muros[mid], mid, losas_v)

    def losa(t: dict, techo: bool) -> dict:
        d = datos_losa(t, techo)
        losas_v.append(("techo" if techo else "habitacion", d))   # las de esta misma llamada también cuentan para las ventanas
        return d
    for tipo, lista, nombre, hacer in (("habitacion", pisos, "Piso", lambda t: losa(t, False)), ("techo", techos, "Techo", lambda t: losa(t, True)),
                                       ("escalera", escaleras, "Escalera", datos_escalera), ("puerta", puertas, "Puerta", puerta),
                                       ("trampilla", trampillas, "Trampilla", datos_trampilla), ("ventana", ventanas, "Ventana", ventana)):
        for j, t in enumerate(lista):
            try:
                datos = hacer(t)
                if any(isinstance(v, float) and not math.isfinite(v) for v in datos.values()):
                    raise ValueError
            except _Interior:
                errores.append("Ventana #%d: la pared es interior (hay techo a los dos lados); las ventanas van en muros exteriores." % j)
                continue
            except _SinPared as e:
                raise error("%s #%d: «pared» tiene que ser el id de una pared nueva del mapa (n…), no «%s»." % (nombre, j, e.args[0] if e.args else ""))
            except (KeyError, TypeError, ValueError, AttributeError):
                raise error("%s #%d: faltan medidas o no son números." % (nombre, j))
            id_ = nuevo_id(mapa) + tipo[0] + str(j)
            docs.append((id_, doc_nuevo(mapa, id_, tipo, datos, usuario["nombre"], {"ia": True, "nombre": str(t.get("nombre") or nombre)[:80]})))
            ids.append(id_)

    def sin_n(k: str, en: dict) -> str:
        return k[1:] if k not in en and k.startswith("n") else k
    for j, t in enumerate(balcones):
        try:
            mid = sin_n(str(t.get("pared") or ""), muros)
            pis = sin_n(str(t.get("piso") or ""), losas)
            datos, salida = datos_balcon(t, muros.get(mid), mid, losas.get(pis))
        except _SinPared as e:
            raise error("Balcón #%d: «pared» tiene que ser el id de una pared nueva del mapa (n…), no «%s»." % (j, e.args[0] if e.args else ""))
        except (KeyError, TypeError, ValueError, AttributeError, IndexError):
            raise error("Balcón #%d: faltan medidas o no son números (terraza: «piso»; pasarela: «desde» y «hasta» [x, y, z])." % j)
        nombre = {"balcon": "Balcón", "terraza": "Terraza", "pasarela": "Pasarela", "almena": "Almenas"}[datos["variante"]]
        id_ = nuevo_id(mapa) + "b" + str(j)
        docs.append((id_, doc_nuevo(mapa, id_, "balcon", datos, usuario["nombre"], {"ia": True, "nombre": str(t.get("nombre") or nombre)[:80]})))
        ids.append(id_)
        for k, (tipo_s, ds) in enumerate(salida):
            id_s = nuevo_id(mapa) + "s" + str(j) + str(k)
            docs.append((id_s, doc_nuevo(mapa, id_s, tipo_s, ds, usuario["nombre"], {"ia": True, "nombre": "Salida al balcón"})))
            ids.append(id_s)
    if any(d.get("tipo") == "escalera" for _, d in docs):
        await _escaleras_hasta_el_piso(pid, mapa, docs)
    if docs:
        await escribir(pid, {"cambios": docs}, usuario["id"])
    return {"creados": len(ids), "ids": ids, **({"errores": errores} if errores else {})}


CAMPOS_LLEGADA = ("x", "z", "giroY", "alto", "n", "contrahuella", "huella", "sx", "sy", "sz")


async def _escaleras_hasta_el_piso(pid, mapa: str, docs: list) -> None:
    """El solucionador de escaleras (escalera_plan.llegada): cada escalera nueva termina en el borde del piso de arriba y a su nivel,
    con los pisos que ya hay y los que se crean en la misma llamada (informe de Unity del 2026-12-10, punto 9)."""
    from . import espacio
    em = await espacio.cargar(pid, mapa, {d.get("id_objeto") or k: d for k, d in docs})
    for j, (k, d) in enumerate(docs):
        o = em.objetos.get(d.get("id_objeto") or k) if d.get("tipo") == "escalera" else None
        r = espacio.llegada_escalera(em, o) if o else None
        if r:
            docs[j] = (k, dict(d, datos=dict(d["datos"], **{c: r["datos"][c] for c in CAMPOS_LLEGADA if c in r["datos"]})))


async def _docs_por_ids(pid, ids: list[str]) -> dict:
    async with db.pool.acquire() as con:
        docs = await leer_col(con, pid, "cambios")
    pedidos, out = set(ids), {}
    for doc_id, d in docs.items():
        if isinstance(d, dict) and d.get("accion") == "agregar" and (doc_id in pedidos or d.get("id_objeto") in pedidos):
            out[doc_id] = d
    return out


async def editar(pid, cambios_: list[dict], usuario) -> dict:
    if not cambios_ or len(cambios_) > 500:
        raise error("Entre 1 y 500 cambios por llamada.")
    docs = await _docs_por_ids(pid, [str(c.get("id")) for c in cambios_])
    por_id = {d.get("id_objeto") or k: (k, d) for k, d in docs.items()}
    escritos, no = [], []
    from . import espacio
    mapas_ = {}

    async def suelo(mapa, x, z):
        if mapa not in mapas_:
            mapas_[mapa] = await espacio.cargar(pid, mapa)
        return mapas_[mapa].altura(x, z)
    for c in cambios_:
        k_d = por_id.get(str(c.get("id")))
        if not k_d:
            no.append(str(c.get("id")))
            continue
        doc_id, d = k_d
        dd = dict(d.get("datos") or {})
        x0, z0 = dd.get("x"), dd.get("z")
        for k, kd in (("x", "x"), ("y", "y"), ("z", "z"), ("giro", "giroY")):
            if isinstance(c.get(k), (int, float)):
                dd[kd] = float(c[k])
        libre = c.get("en_alto") if isinstance(c.get("en_alto"), bool) else bool((d.get("props") or {}).get("libre"))
        if not libre and d.get("mapa") and all(isinstance(v, (int, float)) for v in (x0, z0, dd.get("x"), dd.get("z"), dd.get("y"))):
            s1 = await suelo(d["mapa"], dd["x"], dd["z"])
            if not isinstance(c.get("y"), (int, float)) and (dd["x"], dd["z"]) != (x0, z0):
                dd["y"] = dd["y"] + s1 - await suelo(d["mapa"], x0, z0)     # al moverlo en planta sigue igual de alto sobre el terreno
            if dd["y"] < s1 - 0.01:
                dd["y"] = s1
        if isinstance(c.get("escala"), (int, float)) and c["escala"] > 0:
            for k in ("sx", "sy", "sz"):
                if isinstance(dd.get(k), (int, float)):
                    dd[k] = dd[k] * c["escala"]
        if isinstance(c.get("datos"), dict):
            dd.update(c["datos"])
        nuevo = dict(d, datos=limpiar_datos(dd, d.get("tipo", "")), actualizado=ahora_iso())
        if c.get("nombre"):
            nuevo["props"] = dict(nuevo.get("props") or {}, nombre=str(c["nombre"])[:80])
        if isinstance(c.get("en_alto"), bool):
            nuevo["props"] = dict(nuevo.get("props") or {}, libre=c["en_alto"])
        if isinstance(c.get("animacion"), str) and c["animacion"]:   # personajes: qué animación hace esta copia (= editar_objetos del editor)
            nuevo["props"] = dict(nuevo.get("props") or {}, animacion=c["animacion"][:20])
        escritos.append((doc_id, nuevo))
    if escritos:
        await escribir(pid, {"cambios": escritos}, usuario["id"])
    return {"editados": len(escritos), "no_encontrados": no}


async def borrar(pid, ids: list[str], usuario) -> dict:
    docs = await _docs_por_ids(pid, ids)
    if docs:
        await escribir(pid, {"cambios": [(k, None) for k in docs]}, usuario["id"])
    return {"borrados": len(docs), "no_encontrados": sorted(set(ids) - {d.get("id_objeto") for d in docs.values()} - set(docs))}


# ───────────── terreno (lo genera el editor con el motor de Rust) ─────────────

async def pedir_terreno(pid, mapa: str, params: dict, usuario) -> dict:
    """Deja una petición en terreno/gen-<mapa>; el editor la aplica al abrir el mapa (o al momento si está abierto) y la borra."""
    from .rutas.proyectos import ESTILOS_RELIEVE
    if params.get("estilo") not in ESTILOS_RELIEVE:
        raise error("estilo tiene que ser uno de: " + ", ".join(sorted(ESTILOS_RELIEVE)))
    limpio = {k: v for k, v in params.items() if v is not None and k in
              ("estilo", "semilla", "margen", "altura", "escala", "rugosidad", "erosion", "nivelAgua", "humedad", "nieve", "densidad", "rio", "anchoRio", "transicion")}
    await escribir(pid, {"terreno": [("gen-" + mapa, {"mapa": mapa, "generar": limpio, "pedido": ahora_iso(), "por": usuario["nombre"]})]}, usuario["id"])
    return {"pendiente": True, "mapa": mapa, "parametros": limpio,
            "nota": "El terreno lo calcula el editor con el motor de Rust: se genera en cuanto alguien con permiso de edición abra el mapa "
                    "(o al momento si ya está abierto). Antes guarda una versión automática."}


# ───────────── versiones (mismo formato que productividad.ts) ─────────────

async def guardar_version(pid, mapa: str, nombre: str, usuario, auto: bool = False) -> dict:
    async with db.pool.acquire() as con:
        cambios = await leer_col(con, pid, "cambios")
        cols = {c: {k: v for k, v in (await leer_col(con, pid, c)).items() if isinstance(v, dict) and v.get("mapa") == mapa} for c in COLS_VERSION}
    docs = {k: v for k, v in cambios.items() if isinstance(v, dict) and v.get("mapa") == mapa}
    vid = "v-%s-%s%s" % (mapa, _b36(int(time.time() * 1000)), "a" if auto else "")
    data = {"mapa": mapa, "nombre": (nombre or "").strip()[:100] or "Versión " + ahora_iso()[:16], "fecha": ahora_iso(), "auto": auto,
            "docs": docs, "cols": cols, "formato": 2, "por": usuario["nombre"]}
    await escribir(pid, {"versiones": [(vid, data)]}, usuario["id"])
    return {"id": vid, "nombre": data["nombre"], "objetos": len(docs)}


async def versiones(pid, mapa: str) -> list[dict]:
    async with db.pool.acquire() as con:
        vs = await leer_col(con, pid, "versiones")
    out = [{"id": k, "nombre": v.get("nombre"), "fecha": v.get("fecha"), "auto": v.get("auto", False), "objetos": len(v.get("docs") or {}),
            "con_terreno": bool((v.get("cols") or {}).get("terreno"))} for k, v in vs.items() if isinstance(v, dict) and v.get("mapa") == mapa]
    return sorted(out, key=lambda v: v["fecha"] or "", reverse=True)


async def restaurar_version(pid, mapa: str, vid: str, usuario) -> dict:
    async with db.pool.acquire() as con:
        v = (await leer_col(con, pid, "versiones")).get(vid)
        if not v or v.get("mapa") != mapa:
            raise error("Esa versión no existe en este mapa.", "not_found", 404)
        actuales = {k: d for k, d in (await leer_col(con, pid, "cambios")).items() if isinstance(d, dict) and d.get("mapa") == mapa}
        cols_act = {c: {k: d for k, d in (await leer_col(con, pid, c)).items() if isinstance(d, dict) and d.get("mapa") == mapa} for c in COLS_VERSION}
    foto = v.get("docs") or {}
    cambios = {"cambios": [(k, None) for k in actuales if k not in foto] + [(k, d) for k, d in foto.items() if actuales.get(k) != d]}
    if v.get("cols"):
        for c in COLS_VERSION:
            fc = v["cols"].get(c) or {}
            cambios[c] = [(k, None) for k in cols_act[c] if k not in fc] + [(k, d) for k, d in fc.items() if cols_act[c].get(k) != d]
    cambios = {c: l for c, l in cambios.items() if l}
    if cambios:
        await escribir(pid, cambios, usuario["id"])
    return {"restaurada": v.get("nombre"), "cambios": sum(len(l) for l in cambios.values())}


# ───────────── exportar / importar un proyecto entero ─────────────

async def exportar(pid, incluir_archivos: bool = True) -> dict:
    async with db.pool.acquire() as con:
        p = await proyecto(con, pid)
        docs = await con.fetch("SELECT coleccion, doc_id, datos FROM documentos WHERE proyecto_id = $1 ORDER BY coleccion, doc_id", pid)
        arch = await con.fetch("SELECT id, tipo, nombre, content_type, tamano, ruta FROM archivos WHERE proyecto_id = $1", pid)
    archivos, total = [], 0
    for a in arch:
        e = {"id": str(a["id"]), "tipo": a["tipo"], "nombre": a["nombre"], "content_type": a["content_type"], "tamano": a["tamano"]}
        ruta = config.DIR_ARCHIVOS / a["ruta"]
        if incluir_archivos and total + a["tamano"] <= MAX_EXPORTAR_ARCHIVOS and ruta.is_file():
            e["base64"] = base64.b64encode(ruta.read_bytes()).decode()
            total += a["tamano"]
        archivos.append(e)
    return {"formato": "map-creator-proyecto", "version": 1, "exportado": ahora_iso(), "origen": str(pid),
            "proyecto": {"nombre": p["nombre"], "descripcion": p["descripcion"], "plantilla": p["plantilla"], "mapa_inicial": p["mapa_inicial"]},
            "documentos": [{"coleccion": d["coleccion"], "doc_id": d["doc_id"], "datos": json.loads(d["datos"])} for d in docs],
            "archivos": archivos}


async def importar(datos: dict, usuario, nombre: str | None = None) -> dict:
    if not isinstance(datos, dict) or datos.get("formato") != "map-creator-proyecto":
        raise error("No es una exportación de Map Creator (formato «map-creator-proyecto»).")
    p = datos.get("proyecto") or {}
    mapa = str(p.get("mapa_inicial") or "")
    if not re.fullmatch(r"[A-Za-z0-9_\-]{1,64}", mapa):
        raise error("mapa_inicial no válido en la exportación.")
    origen = str(datos.get("origen") or "")
    docs = datos.get("documentos") or []
    if len(docs) > 200000:
        raise error("Demasiados documentos.", "resource_exhausted", 413)
    async with db.pool.acquire() as con, con.transaction():
        n = await con.fetchval("SELECT count(*) FROM proyectos WHERE dueno_id = $1 AND archivado IS NULL", usuario["id"])
        if n >= config.MAX_PROYECTOS:
            raise error("Llegaste al máximo de %d proyectos." % config.MAX_PROYECTOS, "resource_exhausted")
        pid = await con.fetchval("INSERT INTO proyectos (nombre, descripcion, dueno_id, plantilla, mapa_inicial) VALUES ($1, $2, $3, $4, $5) RETURNING id",
                                 (nombre or p.get("nombre") or "Importado")[:80], str(p.get("descripcion") or "")[:500], usuario["id"], "importado", mapa)
        await con.execute("INSERT INTO miembros (proyecto_id, usuario_id, rol) VALUES ($1, $2, 'dueno')", pid, usuario["id"])
        cols = set()
        for d in docs:
            col, did = str(d.get("coleccion", "")), str(d.get("doc_id", ""))
            if not re.fullmatch(r"[a-z_]{1,40}", col) or not did or len(did) > 200:
                continue
            crudo = json.dumps(d.get("datos"), ensure_ascii=False)
            if origen:
                crudo = crudo.replace(origen + "/", "%s/" % pid)      # referencias a archivos (/_blob/<proyecto>/<archivo>)
            await con.execute("INSERT INTO documentos (proyecto_id, coleccion, doc_id, datos, actualizado_por) VALUES ($1, $2, $3, $4, $5) "
                              "ON CONFLICT DO NOTHING", pid, col, did, crudo, usuario["id"])
            cols.add(col)
        for col in cols:
            await con.execute("INSERT INTO colecciones (proyecto_id, coleccion, version) VALUES ($1, $2, 1) ON CONFLICT DO NOTHING", pid, col)
        n_arch = 0
        for a in datos.get("archivos") or []:
            if not a.get("base64"):
                continue
            try:
                aid, bruto = uuid.UUID(str(a["id"])), base64.b64decode(a["base64"])
            except (KeyError, ValueError):
                continue
            if len(bruto) > config.MAX_SUBIDA_MB * 1024 * 1024:
                continue
            nombre_a = re.sub(r"[^A-Za-z0-9_.\-]", "_", str(a.get("nombre") or "archivo"))[-80:]
            rel = "%s/%s%s" % (pid, aid, Path(nombre_a).suffix.lower())
            destino = config.DIR_ARCHIVOS / rel
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_bytes(bruto)
            await con.execute("INSERT INTO archivos (id, proyecto_id, tipo, nombre, content_type, tamano, ruta, subido_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                              aid, pid, str(a.get("tipo") or "asset")[:20], nombre_a, str(a.get("content_type") or "application/octet-stream")[:100], len(bruto), rel, usuario["id"])
            n_arch += 1
    return {"proyecto": str(pid), "mapa": mapa, "documentos": len(docs), "archivos": n_arch}


def triangulos_glb(bruto: bytes) -> int | None:
    """Triángulos de un .glb (índices o vértices / 3 de cada primitiva en modo triángulos), sin contar instancias de nodos. None si no se lee."""
    try:
        if bruto[:4] != b"glTF":
            return None
        n = int.from_bytes(bruto[12:16], "little")
        j = json.loads(bruto[20:20 + n])
        total = 0
        for m in j.get("meshes", []):
            for pr in m.get("primitives", []):
                if pr.get("mode", 4) != 4:
                    continue
                a = j["accessors"][pr["indices"]] if "indices" in pr else j["accessors"][pr["attributes"]["POSITION"]]
                total += int(a.get("count", 0)) // 3
        return total
    except Exception:
        return None


def tamano_glb(bruto: bytes) -> list[float] | None:
    """Caja aproximada de un .glb (unión de los min/max de POSITION, sin las transformaciones de los nodos)."""
    try:
        if bruto[:4] != b"glTF":
            return None
        n = int.from_bytes(bruto[12:16], "little")
        j = json.loads(bruto[20:20 + n])
        mn, mx = [math.inf] * 3, [-math.inf] * 3
        for m in j.get("meshes", []):
            for pr in m.get("primitives", []):
                a = j["accessors"][pr["attributes"]["POSITION"]]
                if "min" in a and "max" in a:
                    mn = [min(x, y) for x, y in zip(mn, a["min"])]
                    mx = [max(x, y) for x, y in zip(mx, a["max"])]
        if mn[0] == math.inf:
            return None
        return [round(mx[i] - mn[i], 3) for i in range(3)]
    except Exception:
        return None
