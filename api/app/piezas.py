"""Piezas reutilizables (docs/DISENO_PIEZAS.md): una selección guardada (objetos del editor y/o partes del creador) que se inserta en
cualquier mapa o asset. Es de la cuenta; publicada, la ven todas las cuentas con la sección «Piezas».

Lo usan las rutas (rutas/piezas.py), el MCP y el asistente del panel (mcp_servidor.py). Los permisos de la sección los mira el
middleware para las rutas; aquí se vuelven a mirar (`_exigir`) porque el MCP llama directo.

Copias enlazadas: cada objeto insertado lleva props.pieza = {id, v, ins, o} (o = [x, y, z, giro] de esa copia); el editor y el creador
las actualizan cuando la pieza sube de versión.
"""
import asyncio
import base64
import json
import math
import re

from fastapi import HTTPException

from . import db, modelos, permisos, plataforma, publicaciones
from .seguridad import parsear_uuid

MAX_OBJETOS = 500
MAX_CONTENIDO = 2 * 1024 * 1024
MAX_MINI = 400 * 1024
CATEGORIAS = ("general", "ventanas", "puertas", "escaleras", "torres", "muros", "techos", "muebles", "decoracion", "iluminacion",
              "vegetacion", "vehiculos", "estructuras", "exteriores")
_MINI = re.compile(r"^data:image/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$")


def error(msg: str, code: str = "invalid_argument", status: int = 400) -> HTTPException:
    return HTTPException(status, {"error": msg, "code": code})


async def _con_permisos(usuario):
    """El MCP y el asistente pasan una fila sin rol ni permisos: se leen aquí."""
    keys = usuario.keys() if hasattr(usuario, "keys") else []
    if "permisos" in keys and "rol" in keys:
        return usuario
    async with db.pool.acquire() as con:
        u = await con.fetchrow("SELECT id, nombre, email, es_admin, rol, permisos FROM usuarios WHERE id = $1", usuario["id"])
    if not u:
        raise error("Usuario desconocido.", "unauthenticated", 401)
    return u


async def _exigir(usuario, minimo: str):
    u = await _con_permisos(usuario)
    permisos.exigir(u, "piezas", minimo)
    return u


# ───────────── validación ─────────────

def _texto(v, largo: int, defecto: str = "") -> str:
    return re.sub(r"\s+", " ", str(v if v is not None else defecto)).strip()[:largo]


def _etiquetas(v) -> list[str]:
    if isinstance(v, str):
        v = re.split(r"[,\s]+", v)
    if not isinstance(v, (list, tuple)):
        return []
    out = []
    for e in v:
        e = _texto(e, 30).lower()
        if e and e not in out:
            out.append(e)
    return out[:20]


def _categoria(v) -> str:
    c = _texto(v, 40, "general").lower() or "general"
    return c


def _miniatura(v) -> str | None:
    if v in (None, ""):
        return None
    if not isinstance(v, str) or len(v) > MAX_MINI or not _MINI.match(v):
        raise error("La miniatura tiene que ser una imagen pequeña (data URL de PNG, JPEG, WebP o SVG, máx. 400 KB).")
    return v


def _num_ok(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _objetos(v) -> list[dict]:
    if v is None:
        return []
    if not isinstance(v, list) or len(v) > MAX_OBJETOS:
        raise error("objetos: una lista de hasta %d objetos del editor." % MAX_OBJETOS)
    out = []
    for i, o in enumerate(v):
        if not isinstance(o, dict) or not isinstance(o.get("tipo"), str) or not isinstance(o.get("datos"), dict):
            raise error("objetos[%d]: cada objeto es {tipo, datos, props?}." % i)
        d = o["datos"]
        if not all(_num_ok(d.get(k, 0)) for k in ("x", "y", "z")):
            raise error("objetos[%d]: x, y y z tienen que ser números." % i)
        q = {"tipo": o["tipo"][:80], "datos": d}
        if o.get("id"):
            q["id"] = str(o["id"])[:120]
        props = o.get("props")
        if isinstance(props, dict):
            q["props"] = {k: w for k, w in props.items() if k != "pieza"}   # el enlace lo pone cada inserción
        out.append(q)
    return out


def _partes(v) -> list[dict]:
    if v in (None, []):
        return []
    try:
        return modelos.a_json(modelos.validar(v))
    except modelos.ErrorModelo as e:
        raise error("partes: %s" % e)


def _tamano_objetos(objs: list[dict]) -> list[float] | None:
    xs, ys, zs = [], [], []
    for o in objs:
        d = o["datos"]
        sx, sy, sz = (abs(float(d.get(k) or 0)) if _num_ok(d.get(k)) else 0 for k in ("sx", "sy", "sz"))
        x, y, z = float(d.get("x") or 0), float(d.get("y") or 0), float(d.get("z") or 0)
        xs += [x - sx / 2, x + sx / 2]
        zs += [z - sz / 2, z + sz / 2]
        ys += [y, y + sy]
    if not xs:
        return None
    return [round(max(xs) - min(xs), 3), round(max(ys) - min(ys), 3), round(max(zs) - min(zs), 3)]


def _tamano_partes(ps: list[dict]) -> list[float] | None:
    if not ps:
        return None
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    for p in ps:
        c, s = p["centro"], p["tamano"]
        r = max(s) / 2 if p.get("giro") else None
        for k in range(3):
            h = r if r is not None else s[k] / 2
            lo[k], hi[k] = min(lo[k], c[k] - h), max(hi[k], c[k] + h)
    return [round(hi[k] - lo[k], 3) for k in range(3)]


def contenido(origen: str, c) -> tuple[dict, list[float] | None]:
    """Contenido limpio y su tamaño. origen 'mapa' necesita objetos; 'modelo', partes."""
    if not isinstance(c, dict):
        raise error("contenido: {objetos: [...], partes: [...]}.")
    objs, ps = _objetos(c.get("objetos")), _partes(c.get("partes"))
    if origen == "mapa" and not objs:
        raise error("Una pieza de mapa necesita al menos un objeto.")
    if origen == "modelo" and not ps:
        raise error("Una pieza de modelo necesita al menos una parte.")
    out = {"objetos": objs, "partes": ps}
    if len(json.dumps(out)) > MAX_CONTENIDO:
        raise error("La pieza es demasiado grande (máx. 2 MB).", "resource_exhausted", 413)
    return out, (_tamano_objetos(objs) if objs else _tamano_partes(ps))


# ───────────── consultas ─────────────

_CAMPOS = "p.id, p.dueno, u.nombre AS autor, p.nombre, p.categoria, p.etiquetas, p.descripcion, p.origen, p.tamano, p.miniatura, p.version, p.publicada, p.usos, p.creado, p.actualizado, p.publicado_en"


def _fila(f, uid, con_contenido: bool = False) -> dict:
    d = {"id": str(f["id"]), "nombre": f["nombre"], "categoria": f["categoria"], "etiquetas": list(f["etiquetas"] or []),
         "descripcion": f["descripcion"], "origen": f["origen"], "tamano": json.loads(f["tamano"]) if f["tamano"] else None,
         "miniatura": f["miniatura"], "version": f["version"], "publicada": f["publicada"], "usos": f["usos"], "autor": f["autor"],
         "mia": f["dueno"] == uid, "creado": f["creado"].isoformat(), "actualizado": f["actualizado"].isoformat(),
         "publicado_en": f["publicado_en"].isoformat() if f["publicada"] and f["publicado_en"] else None}
    if con_contenido:
        c = json.loads(f["contenido"])
        d["contenido"] = c
        d["n_objetos"], d["n_partes"] = len(c.get("objetos") or []), len(c.get("partes") or [])
    return d


async def copias(ids: list[str]) -> dict[str, int]:
    """Copias de verdad de cada pieza en los mapas (cada `ins` distinto). «usos» solo contaba lo insertado desde el editor: una pieza con
    dos copias puestas por el MCP decía 0 (auditoría 2)."""
    if not ids:
        return {}
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT datos->'props'->'pieza'->>'id' AS p, count(DISTINCT datos->'props'->'pieza'->>'ins') AS n FROM documentos "
                                "WHERE coleccion = 'cambios' AND datos->'props'->'pieza'->>'id' = ANY($1::text[]) GROUP BY 1", ids)
    return {f["p"]: f["n"] for f in filas}


async def lista(usuario, texto: str = "", categoria: str = "", de: str = "todas", limite: int = 200) -> list[dict]:
    """de: 'todas' (mías y publicadas), 'mias' o 'publicadas'. texto busca en nombre, categoría, etiquetas y descripción (sin tildes)."""
    u = await _exigir(usuario, "ver")
    cond, args = [], [u["id"]]
    if de == "mias":
        cond.append("p.dueno = $1")
    elif de == "publicadas":
        cond.append("p.publicada")
    else:
        cond.append("(p.dueno = $1 OR p.publicada)")
    if categoria:
        args.append(categoria.lower())
        cond.append("p.categoria = $%d" % len(args))
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT %s FROM piezas p JOIN usuarios u ON u.id = p.dueno WHERE %s ORDER BY (p.dueno = $1) DESC, p.actualizado DESC LIMIT 1000"
                                % (_CAMPOS, " AND ".join(cond)), *args)
    ws = [plataforma._sin_tilde(w) for w in (texto or "").split()]
    out = []
    for f in filas:
        hay = plataforma._sin_tilde(" ".join([f["nombre"], f["categoria"], f["descripcion"], " ".join(f["etiquetas"] or [])]))
        if all(w in hay for w in ws):
            out.append(_fila(f, u["id"]))
    out = out[:max(1, min(int(limite or 200), 500))]
    n = await copias([d["id"] for d in out])
    for d in out:
        d["copias"] = n.get(d["id"], 0)
        d["usos"] = max(d["usos"] or 0, d["copias"])
    return out


async def categorias(usuario) -> list[dict]:
    u = await _exigir(usuario, "ver")
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT categoria, count(*) AS n FROM piezas WHERE dueno = $1 OR publicada GROUP BY categoria ORDER BY categoria", u["id"])
    vistas = {f["categoria"]: f["n"] for f in filas}
    return [{"id": c, "n": vistas.get(c, 0)} for c in sorted(set(CATEGORIAS) | set(vistas))]


async def _leer(pid_, uid, para_editar: bool = False):
    p = parsear_uuid(pid_)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT %s, p.contenido FROM piezas p JOIN usuarios u ON u.id = p.dueno WHERE p.id = $1" % _CAMPOS, p) if p else None
    if not f or not (f["dueno"] == uid or (f["publicada"] and not para_editar)):
        if f and para_editar and f["publicada"]:
            raise error("Esa pieza es de otra persona: cópiala a tus piezas para cambiarla.", "permission_denied", 403)
        raise error("Esa pieza no existe o no la puedes ver.", "not_found", 404)
    return f


async def obtener(usuario, pieza_id: str) -> dict:
    u = await _exigir(usuario, "ver")
    d = _fila(await _leer(pieza_id, u["id"]), u["id"], True)
    d["copias"] = (await copias([d["id"]])).get(d["id"], 0)
    d["usos"] = max(d["usos"] or 0, d["copias"])
    return d


# ───────────── escribir ─────────────

async def crear(usuario, nombre: str, contenido_: dict, origen: str = "mapa", categoria: str = "general", etiquetas=None,
                descripcion: str = "", miniatura: str | None = None) -> dict:
    u = await _exigir(usuario, "editar")
    if origen not in ("mapa", "modelo"):
        raise error("origen es 'mapa' o 'modelo'.")
    nombre = _texto(nombre, 80)
    if not nombre:
        raise error("Ponle un nombre a la pieza.")
    c, tam = contenido(origen, contenido_)
    mini = _miniatura(miniatura)
    if not mini and c["partes"]:
        mini = await _mini_partes(c["partes"])
    if not mini and c["objetos"]:
        mini = mini_svg(c["objetos"])
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM piezas WHERE dueno = $1", u["id"])
        if n >= 2000:
            raise error("Ya tienes 2000 piezas: borra alguna antes de guardar otra.", "resource_exhausted", 429)
        pid_ = await con.fetchval(
            "INSERT INTO piezas (dueno, nombre, categoria, etiquetas, descripcion, origen, contenido, tamano, miniatura) VALUES "
            "($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
            u["id"], nombre, _categoria(categoria), _etiquetas(etiquetas), _texto(descripcion, 500), origen, json.dumps(c),
            json.dumps(tam) if tam else None, mini)
    return await obtener(u, str(pid_))


async def cambiar(usuario, pieza_id: str, cambios: dict) -> dict:
    """nombre, categoria, etiquetas, descripcion, miniatura y contenido (este sube la versión). Solo el dueño."""
    u = await _exigir(usuario, "editar")
    f = await _leer(pieza_id, u["id"], para_editar=True)
    sets, args = [], [f["id"]]

    def pon(campo, valor):
        args.append(valor)
        sets.append("%s = $%d" % (campo, len(args)))
    if "nombre" in cambios:
        n = _texto(cambios["nombre"], 80)
        if not n:
            raise error("El nombre no puede quedar vacío.")
        pon("nombre", n)
    if "categoria" in cambios:
        pon("categoria", _categoria(cambios["categoria"]))
    if "etiquetas" in cambios:
        pon("etiquetas", _etiquetas(cambios["etiquetas"]))
    if "descripcion" in cambios:
        pon("descripcion", _texto(cambios["descripcion"], 500))
    if "miniatura" in cambios:
        pon("miniatura", _miniatura(cambios["miniatura"]))
    if cambios.get("contenido") is not None:
        origen = f["origen"]
        c, tam = contenido(origen, cambios["contenido"])
        pon("contenido", json.dumps(c))
        pon("tamano", json.dumps(tam) if tam else None)
        sets.append("version = version + 1")
        if "miniatura" not in cambios:
            pon("miniatura", await _mini_partes(c["partes"]) if origen == "modelo" else (mini_svg(c["objetos"]) if not f["miniatura"] else f["miniatura"]))
    if not sets:
        raise error("Nada que cambiar.")
    sets.append("actualizado = now()")
    async with db.pool.acquire() as con:
        await con.execute("UPDATE piezas SET %s WHERE id = $1" % ", ".join(sets), *args)
    return await obtener(u, pieza_id)


async def borrar(usuario, pieza_id: str) -> dict:
    u = await _exigir(usuario, "editar")
    f = await _leer(pieza_id, u["id"], para_editar=True)
    async with db.pool.acquire() as con:
        await con.execute("DELETE FROM piezas WHERE id = $1", f["id"])
    return {"borrada": str(f["id"])}


async def publicar(usuario, pieza_id: str, publicada: bool, via: str = "web") -> dict:
    """Las piezas no guardan una versión fija: publicada, quien tiene la sección ve siempre la última."""
    u = await _exigir(usuario, "publicar")
    f = await _leer(pieza_id, u["id"], para_editar=True)
    async with db.pool.acquire() as con:
        await con.execute("UPDATE piezas SET publicada = $2, actualizado = now(), publicado_en = CASE WHEN $2 THEN now() ELSE publicado_en END "
                          "WHERE id = $1", f["id"], bool(publicada))
        if bool(publicada) != bool(f["publicada"]):
            await publicaciones.apuntar(con, "pieza", f["id"], "publicar" if publicada else "despublicar", f.get("version"), u["id"], via)
    return await obtener(u, pieza_id)


async def copiar(usuario, pieza_id: str) -> dict:
    """Una pieza publicada de otra persona (o una mía) → una pieza mía nueva, independiente."""
    u = await _exigir(usuario, "editar")
    f = await _leer(pieza_id, u["id"])
    return await crear(u, (f["nombre"] + " (copia)")[:80], json.loads(f["contenido"]), f["origen"], f["categoria"], list(f["etiquetas"] or []),
                       f["descripcion"], f["miniatura"])


async def usada(pieza_id: str) -> None:
    p = parsear_uuid(pieza_id)
    if p:
        async with db.pool.acquire() as con:
            await con.execute("UPDATE piezas SET usos = usos + 1 WHERE id = $1", p)


# ───────────── miniaturas y GLB ─────────────

async def _mini_partes(partes: list[dict]) -> str | None:
    try:
        _, mini, _ = await asyncio.to_thread(modelos.generar, partes, "Pieza", False, {})
        return mini
    except Exception:  # noqa: BLE001 — sin miniatura no se rompe nada
        return None


def mini_svg(objetos: list[dict]) -> str:
    """Vista cenital sencilla (cajas de los objetos en planta, giradas y con su color) para lo que se guarda sin navegador."""
    cajas = []
    for o in objetos:
        d = o["datos"]
        sx, sz = (abs(float(d.get(k) or 0)) if _num_ok(d.get(k)) else 0 for k in ("sx", "sz"))
        if sx <= 0 or sz <= 0:
            sx = sz = 0.4
        cajas.append((float(d.get("x") or 0), float(d.get("z") or 0), sx, sz, float(d.get("giroY") or 0), float(d.get("y") or 0) + float(d.get("sy") or 0),
                      str(d.get("color") or "#9aa3ad")))
    xs = [c[0] - max(c[2], c[3]) / 2 for c in cajas] + [c[0] + max(c[2], c[3]) / 2 for c in cajas]
    zs = [c[1] - max(c[2], c[3]) / 2 for c in cajas] + [c[1] + max(c[2], c[3]) / 2 for c in cajas]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    L = max(x1 - x0, z1 - z0, 0.5) * 1.1
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    k = 120 / L
    partes = []
    for x, z, sx, sz, g, _, col in sorted(cajas, key=lambda c: c[5]):
        col = col if re.match(r"^#[0-9a-fA-F]{3,8}$", col) else "#9aa3ad"
        partes.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s" stroke="#2b2f33" stroke-width="0.6" transform="rotate(%.1f %.1f %.1f)"/>'
                      % (64 + (x - cx) * k - sx * k / 2, 64 + (z - cz) * k - sz * k / 2, sx * k, sz * k, col, -g, 64 + (x - cx) * k, 64 + (z - cz) * k))
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="10" fill="#eef1f4"/>%s</svg>' % "".join(partes)
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode()


async def glb(usuario, pieza_id: str) -> tuple[bytes, str]:
    """GLB de las partes de una pieza (para ponerla en un mapa como modelo)."""
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT id, dueno, publicada, nombre, contenido FROM piezas WHERE id = $1", parsear_uuid(pieza_id))
    if not f or not (f["dueno"] == usuario["id"] or f["publicada"]):
        raise error("Esa pieza no existe o no la puedes ver.", "not_found", 404)
    ps = json.loads(f["contenido"]).get("partes") or []
    if not ps:
        raise error("Esta pieza no tiene partes de modelo.", "failed_precondition", 409)
    try:
        bruto, _, _ = await asyncio.to_thread(modelos.generar, ps, f["nombre"], False, {})
    except modelos.ErrorModelo as e:
        raise error(str(e))
    return bruto, f["nombre"]


# ───────────── insertar en un mapa (servidor: MCP y asistente del panel) ─────────────

async def insertar_en_mapa(usuario, pid, mapa: str, pieza_id: str, x: float, z: float, y: float | None = None, giro: float = 0,
                           via: str = "mcp", herramienta: str = "insertar_pieza") -> dict:
    u = await _exigir(usuario, "ver")
    f = await _leer(pieza_id, u["id"])
    c = json.loads(f["contenido"])
    if not c.get("objetos"):
        raise error("Esta pieza es de un modelo (solo partes): insértala desde el editor (entra como modelo) o en un asset.", "failed_precondition", 409)
    if y is None:
        from . import espacio
        m = await espacio.cargar(pid, mapa)
        y = m.altura(x, z)
    # las cuentas de la copia son del motor en Rust (las mismas que usa el editor por WASM): queda como un lote del historial
    from . import operaciones
    r = await operaciones.aplicar(pid, mapa, [{"op": "insertar_pieza", "pieza": str(f["id"]), "x": float(x), "y": float(y), "z": float(z),
                                               "giro": float(giro or 0)}], u, via=via, herramienta=herramienta)
    await usada(pieza_id)
    ids = r["resultados"][0]["ids"]
    return {"insertados": len(ids), "ids": ids, "pieza": f["nombre"], "version": f["version"], "lote": r["lote"]}


async def guardar_desde_mapa(usuario, pid, ids: list[str], nombre: str, categoria: str = "general", etiquetas=None, descripcion: str = "") -> dict:
    """Objetos de un mapa (por id) → pieza nueva (origen en el centro de su base, giro 0)."""
    if not ids or len(ids) > MAX_OBJETOS:
        raise error("Entre 1 y %d ids." % MAX_OBJETOS)
    pedidos = {str(i)[1:] if str(i).startswith("n") and not str(i).startswith("n-") else str(i) for i in ids}
    pedidos |= {str(i) for i in ids}
    async with db.pool.acquire() as con:
        docs = await plataforma.leer_col(con, pid, "cambios")
    elegidos = [d for d in docs.values() if isinstance(d, dict) and d.get("accion") == "agregar" and d.get("id_objeto") in pedidos]
    if not elegidos:
        raise error("Ninguno de esos ids es un objeto nuevo del mapa (los ids de listar_objetos, n-…).", "not_found", 404)
    # origen = centro de la caja REAL (por los bordes, como guardar del editor en piezas.ts), no de los centros: con muros de 25 cm las
    # copias quedaban corridas medio grosor, y giradas 90° el error pasaba a Z (auditoría 2, medio 12)
    from . import espacio
    xs, zs, ys = [], [], []
    for d in elegidos:
        o = espacio.objeto(d["id_objeto"], d)
        if o:
            ps = o.get("contorno") or o["huella"]
            xs += [p[0] for p in ps]
            zs += [p[1] for p in ps]
            ys.append(o["y0"])
        else:
            dd = d.get("datos") or {}
            xs.append(float(dd.get("x") or 0))
            zs.append(float(dd.get("z") or 0))
            ys.append(float(dd.get("y") or 0))
    cx, cz, y0 = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2, min(ys)
    objs = []
    for d in elegidos:
        dd = dict(d.get("datos") or {})
        dd["x"], dd["z"], dd["y"] = round(float(dd.get("x") or 0) - cx, 3), round(float(dd.get("z") or 0) - cz, 3), round(float(dd.get("y") or 0) - y0, 3)
        for k in ("x1", "z1", "x2", "z2"):
            dd.pop(k, None)
        props = {k: v for k, v in (d.get("props") or {}).items() if k not in ("pieza", "ia")}
        objs.append({"id": d["id_objeto"], "tipo": d.get("tipo") or "objeto", "datos": dd, **({"props": props} if props else {})})
    return await crear(usuario, nombre, {"objetos": objs}, "mapa", categoria, etiquetas, descripcion, None)



async def modelo_a_proyecto(usuario, pieza_id: str, pid) -> dict:
    """GLB de las partes → archivo del proyecto + documento «assets» (como a_proyecto de la biblioteca). El editor lo coloca como
    `asset:<doc>` y marca la copia con props.pieza."""
    import uuid as _uuid
    from . import config
    bruto, nombre = await glb(usuario, pieza_id)
    f = await _leer(pieza_id, usuario["id"])
    fid = _uuid.uuid4()
    rel = "%s/%s.glb" % (pid, fid)
    destino = config.DIR_ARCHIVOS / rel
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(bruto)
    nombre_arch = re.sub(r"[^A-Za-z0-9_.\-]", "_", nombre)[:70] + ".glb"
    async with db.pool.acquire() as con:
        await con.execute("INSERT INTO archivos (id, proyecto_id, tipo, nombre, content_type, tamano, ruta, subido_por) VALUES ($1, $2, 'asset', $3, 'model/gltf-binary', $4, $5, $6)",
                          fid, pid, nombre_arch, len(bruto), rel, usuario["id"])
    tam = plataforma.tamano_glb(bruto) or (json.loads(f["tamano"]) if f["tamano"] else [1, 1, 1])
    doc_id = "as-" + _uuid.uuid4().hex[:12]
    ident = "%s/%s" % (pid, fid)
    doc = {"tipo": "modelo", "nombre": nombre, "archivo": ident, "url": "/_blob/" + ident, "d0": tam, "mini": f["miniatura"] or "", "mallas": 0,
           "categoria": "piezas", "categoriaNombre": "Piezas", "escala": 1, "etiquetas": " ".join(f["etiquetas"] or []), "archivoOriginal": nombre_arch,
           "bytes": len(bruto), "creado": plataforma.ahora_iso(), "pieza": {"id": str(f["id"]), "v": f["version"]}}
    await plataforma.escribir(pid, {"assets": [(doc_id, doc)]}, usuario["id"])
    await usada(pieza_id)
    return {"asset_proyecto": doc_id, "tipo_para_colocar": "modelo:" + doc_id, "nombre": nombre, "version": f["version"], "tamano": tam}
