"""Carpetas y juegos: los datos y el contexto para el asistente. Las rutas (rutas/juegos.py) y el MCP (mcp_servidor.py) usan esto.

- Una **carpeta** junta mapas, assets, archivos de referencia y conversaciones del asistente con unas instrucciones comunes.
- Un **juego** es una carpeta con `es_juego`: sus mapas son los niveles en orden (un mapa está en un solo juego) y sus assets los
  recursos (los personajes son assets de categoría «personaje»). Detalles en docs/DISENO_JUEGOS.md y docs/DISENO_CARPETAS.md.
- Todo es privado: solo la dueña ve y cambia su carpeta. Quien colabora en un nivel recibe en el asistente el contexto del juego y de
  ese nivel, no el de los otros niveles.
- Permisos de la plataforma: un juego pide la sección «Juegos» (ver o editar); las carpetas sueltas, poder usar mapas.
"""
import json
import uuid

import asyncpg
from fastapi import HTTPException

from . import adjuntos as ADJ
from . import db, permisos
from .seguridad import parsear_uuid

MAX_CARPETAS = 200
MAX_MAPAS = 100
MAX_ASSETS = 300
MAX_ARCHIVOS = 10
CATEGORIA_PERSONAJE = "personaje"
TEXTOS = {"nombre": 120, "subtitulo": 200, "descripcion": 4000, "icono": 16, "instrucciones": 8000}
TEXTOS_NIVEL = {"nombre": 120, "subtitulo": 200, "descripcion": 4000, "objetivo": 1000}


def error(status: int, texto: str, code: str) -> HTTPException:
    return HTTPException(status, {"error": texto, "code": code})


NO_EXISTE = ("Esa carpeta no existe o no es tuya.", "not_found")
NO_EXISTE_JUEGO = ("Ese juego no existe o no es tuyo.", "not_found")


def limpio(t, largo: int, lineas: bool = True) -> str:
    t = str(t or "").replace("\x00", "").encode("utf-8", "ignore").decode()
    t = "\n".join(" ".join(x.split()) for x in t.strip().splitlines()) if lineas else " ".join(t.split())
    return t[:largo].strip()


def _iso(v):
    return v.isoformat() if v is not None else None


def ficha(f) -> dict:
    return {"id": str(f["id"]), "es_juego": f["es_juego"], "nombre": f["nombre"], "subtitulo": f["subtitulo"], "descripcion": f["descripcion"],
            "icono": f["icono"], "instrucciones": f["instrucciones"], "archivada": f["archivada"] is not None,
            "creado": _iso(f["creado"]), "actualizado": _iso(f["actualizado"]),
            "n_mapas": f["n_mapas"], "n_assets": f["n_assets"], "n_archivos": f["n_archivos"], "n_conversaciones": f["n_conversaciones"]}


_FICHA = """SELECT c.*,
  (SELECT count(*) FROM carpeta_mapas x JOIN proyectos p ON p.id = x.proyecto_id AND p.archivado IS NULL WHERE x.carpeta_id = c.id) AS n_mapas,
  (SELECT count(*) FROM carpeta_assets x WHERE x.carpeta_id = c.id) AS n_assets,
  (SELECT count(*) FROM carpeta_adjuntos x WHERE x.carpeta_id = c.id) AS n_archivos,
  (SELECT count(*) FROM asistente_sesiones x WHERE x.carpeta_id = c.id AND x.archivada IS NULL) AS n_conversaciones
  FROM carpetas c WHERE c.usuario_id = $1"""


def _exigir_seccion(usuario, es_juego: bool, escribir: bool) -> None:
    if es_juego:
        permisos.exigir(usuario, "juegos", "editar" if escribir else "ver")


async def cargar(con, cid, usuario, escribir: bool = False, juego: bool | None = None):
    """La carpeta de esta persona (404 si no existe, es de otra o no es del tipo pedido) con sus permisos comprobados."""
    u = cid if isinstance(cid, uuid.UUID) else parsear_uuid(cid)
    f = await con.fetchrow(_FICHA + " AND c.id = $2", usuario["id"], u) if u else None
    if not f or (juego is not None and f["es_juego"] != juego):
        raise error(404, *(NO_EXISTE_JUEGO if juego else NO_EXISTE))
    _exigir_seccion(usuario, f["es_juego"], escribir)
    return f


async def lista(usuario, archivadas: bool = False, solo_juegos: bool = False) -> list[dict]:
    sql = _FICHA + " AND c.archivada IS %sNULL" % ("NOT " if archivadas else "")
    if solo_juegos:
        permisos.exigir(usuario, "juegos", "ver")
        sql += " AND c.es_juego"
    elif not permisos.puede(usuario, "juegos", "ver"):
        sql += " AND NOT c.es_juego"
    async with db.pool.acquire() as con:
        fs = await con.fetch(sql + " ORDER BY c.es_juego DESC, c.actualizado DESC", usuario["id"])
    return [ficha(f) for f in fs]


async def detalle(con, f, usuario) -> dict:
    """La ficha con sus mapas (niveles en orden), assets, personajes y archivos."""
    uid = usuario["id"]
    mapas = await con.fetch(
        "SELECT x.*, p.nombre AS proyecto_nombre, p.mapa_inicial, p.actualizado AS proyecto_actualizado, m.rol "
        "FROM carpeta_mapas x JOIN proyectos p ON p.id = x.proyecto_id AND p.archivado IS NULL "
        "LEFT JOIN miembros m ON m.proyecto_id = p.id AND m.usuario_id = $2 AND (m.expira IS NULL OR m.expira > now()) "
        "WHERE x.carpeta_id = $1 ORDER BY x.orden, x.creado", f["id"], uid)
    assets = await con.fetch(
        "SELECT a.id, a.nombre, a.categoria, a.subcategoria, a.mini, a.tamano_m, a.visibilidad, a.autor_id, x.anadido_por "
        "FROM carpeta_assets x JOIN biblioteca_assets a ON a.id = x.asset_id AND a.estado <> 'papelera' "
        "WHERE x.carpeta_id = $1 ORDER BY x.creado", f["id"])
    archivos = await con.fetch("SELECT a.* FROM carpeta_adjuntos x JOIN asistente_adjuntos a ON a.id = x.adjunto_id "
                               "WHERE x.carpeta_id = $1 ORDER BY x.orden, a.creado", f["id"])
    out = ficha(f)
    out["mapas"] = [{"id": str(m["proyecto_id"]), "nivel": i + 1, "proyecto_nombre": m["proyecto_nombre"], "mapa_inicial": m["mapa_inicial"],
                     "rol": m["rol"], "nombre": m["nombre"] or m["proyecto_nombre"], "subtitulo": m["subtitulo"], "descripcion": m["descripcion"],
                     "objetivo": m["objetivo"], "actualizado": _iso(m["proyecto_actualizado"])} for i, m in enumerate(mapas)]
    out["assets"] = [{"id": str(a["id"]), "nombre": a["nombre"], "categoria": a["categoria"], "subcategoria": a["subcategoria"], "mini": a["mini"],
                      "tamano_m": json.loads(a["tamano_m"]) if isinstance(a["tamano_m"], str) else a["tamano_m"],
                      "personaje": a["categoria"] == CATEGORIA_PERSONAJE, "propio": a["autor_id"] == uid, "anadido_por": a["anadido_por"]}
                     for a in assets]
    out["archivos"] = [dict(ADJ.referencia(dict(a)), mini=a["mini"]) for a in archivos]
    return out


async def _tocar(con, cid) -> None:
    await con.execute("UPDATE carpetas SET actualizado = now() WHERE id = $1", cid)


def _textos(datos: dict, campos: dict) -> dict:
    out = {}
    for k, largo in campos.items():
        if datos.get(k) is not None:
            out[k] = limpio(datos[k], largo, lineas=k not in ("nombre", "icono"))
    return out


async def crear(usuario, datos: dict, es_juego: bool) -> dict:
    _exigir_seccion(usuario, es_juego, True)
    t = _textos(datos, TEXTOS)
    if not t.get("nombre"):
        raise error(400, "Ponle un nombre." if not es_juego else "Ponle un título al juego.", "invalid_argument")
    async with db.pool.acquire() as con, con.transaction():
        if await con.fetchval("SELECT count(*) FROM carpetas WHERE usuario_id = $1", usuario["id"]) >= MAX_CARPETAS:
            raise error(429, "Tienes demasiadas carpetas y juegos (máximo %d)." % MAX_CARPETAS, "resource_exhausted")
        cid = await con.fetchval(
            "INSERT INTO carpetas (usuario_id, es_juego, nombre, subtitulo, descripcion, icono, instrucciones) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", usuario["id"], es_juego, t["nombre"], t.get("subtitulo", ""),
            t.get("descripcion", ""), t.get("icono", ""), t.get("instrucciones", ""))
        for pid in datos.get("mapas") or []:
            await anadir_mapa(con, await cargar(con, cid, usuario, True), str(pid), usuario)
        for aid in datos.get("assets") or []:
            await anadir_asset(con, await cargar(con, cid, usuario, True), str(aid), usuario)
        return await detalle(con, await cargar(con, cid, usuario), usuario)


async def cambiar(con, f, usuario, datos: dict) -> None:
    t = _textos(datos, TEXTOS)
    if "nombre" in t and not t["nombre"]:
        raise error(400, "El nombre no puede quedar vacío.", "invalid_argument")
    sets, args = [], [f["id"]]
    for k, v in t.items():
        args.append(v)
        sets.append("%s = $%d" % (k, len(args)))
    if datos.get("archivada") is not None:
        sets.append("archivada = %s" % ("coalesce(archivada, now())" if datos["archivada"] else "NULL"))
    if sets:
        await con.execute("UPDATE carpetas SET %s, actualizado = now() WHERE id = $1" % ", ".join(sets), *args)


async def convertir_en_juego(con, f, usuario) -> None:
    """Una carpeta suelta pasa a ser juego: sus mapas se vuelven niveles (tienen que ser tuyos y no estar en otro juego)."""
    permisos.exigir(usuario, "juegos", "editar")
    if f["es_juego"]:
        return
    ajenos = await con.fetch("SELECT p.nombre FROM carpeta_mapas x JOIN proyectos p ON p.id = x.proyecto_id WHERE x.carpeta_id = $1 AND p.dueno_id <> $2",
                             f["id"], usuario["id"])
    if ajenos:
        raise error(409, "Para convertirla en juego, los mapas tienen que ser tuyos. Quita «%s» o duplícalo." % ajenos[0]["nombre"], "failed_precondition")
    try:
        async with con.transaction():
            await con.execute("UPDATE carpeta_mapas SET juego = true WHERE carpeta_id = $1", f["id"])
            await con.execute("UPDATE carpetas SET es_juego = true, actualizado = now() WHERE id = $1", f["id"])
    except asyncpg.UniqueViolationError:
        raise error(409, "Algún mapa de la carpeta ya es un nivel de otro juego. Un mapa está en un solo juego: quítalo de allí o duplícalo.",
                    "failed_precondition")


async def anadir_mapa(con, f, proyecto: str, usuario, datos: dict | None = None) -> None:
    pid = parsear_uuid(proyecto)
    rol = await con.fetchval("SELECT m.rol FROM miembros m JOIN proyectos p ON p.id = m.proyecto_id AND p.archivado IS NULL "
                             "WHERE m.proyecto_id = $1 AND m.usuario_id = $2 AND (m.expira IS NULL OR m.expira > now())", pid, usuario["id"]) if pid else None
    if rol is None:
        raise error(404, "Ese mapa no existe o no tienes acceso.", "not_found")
    if f["es_juego"] and rol != "dueno":
        raise error(403, "Solo puedes poner como nivel un mapa tuyo. Duplícalo y usa la copia.", "permission_denied")
    if await con.fetchval("SELECT 1 FROM carpeta_mapas WHERE carpeta_id = $1 AND proyecto_id = $2", f["id"], pid):
        return
    if f["n_mapas"] >= MAX_MAPAS:
        raise error(429, "Como mucho %d mapas por carpeta." % MAX_MAPAS, "resource_exhausted")
    if f["es_juego"]:
        otro = await con.fetchrow("SELECT c.nombre FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id WHERE x.proyecto_id = $1 AND x.juego", pid)
        if otro:
            raise error(409, "Ese mapa ya es un nivel de «%s». Un mapa está en un solo juego: quítalo de allí o duplícalo." % otro["nombre"], "failed_precondition")
    t = _textos(datos or {}, TEXTOS_NIVEL)
    orden = await con.fetchval("SELECT coalesce(max(orden), 0) + 1 FROM carpeta_mapas WHERE carpeta_id = $1", f["id"])
    try:
        await con.execute("INSERT INTO carpeta_mapas (carpeta_id, proyecto_id, juego, orden, nombre, subtitulo, descripcion, objetivo) "
                          "VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", f["id"], pid, f["es_juego"], orden, t.get("nombre", ""),
                          t.get("subtitulo", ""), t.get("descripcion", ""), t.get("objetivo", ""))
    except asyncpg.UniqueViolationError:
        raise error(409, "Ese mapa ya es un nivel de otro juego.", "failed_precondition")
    await _tocar(con, f["id"])


async def cambiar_mapa(con, f, proyecto: str, datos: dict) -> None:
    pid = parsear_uuid(proyecto)
    t = _textos(datos, TEXTOS_NIVEL)
    if not pid or not await con.fetchval("SELECT 1 FROM carpeta_mapas WHERE carpeta_id = $1 AND proyecto_id = $2", f["id"], pid):
        raise error(404, "Ese mapa no está en %s." % ("el juego" if f["es_juego"] else "la carpeta"), "not_found")
    for k, v in t.items():
        await con.execute("UPDATE carpeta_mapas SET %s = $3 WHERE carpeta_id = $1 AND proyecto_id = $2" % k, f["id"], pid, v)
    await _tocar(con, f["id"])


async def ordenar(con, f, orden: list) -> None:
    """Pone los mapas en este orden (los que falten quedan detrás, como estaban)."""
    actuales = [r["proyecto_id"] for r in await con.fetch("SELECT proyecto_id FROM carpeta_mapas WHERE carpeta_id = $1 ORDER BY orden, creado", f["id"])]
    pedidos = [parsear_uuid(str(x)) for x in orden or []]
    if not all(pedidos) or any(p not in actuales for p in pedidos) or len(set(pedidos)) != len(pedidos):
        raise error(400, "El orden tiene mapas que no están %s." % ("en el juego" if f["es_juego"] else "en la carpeta"), "invalid_argument")
    nuevo = pedidos + [p for p in actuales if p not in pedidos]
    await con.executemany("UPDATE carpeta_mapas SET orden = $3 WHERE carpeta_id = $1 AND proyecto_id = $2", [(f["id"], p, i + 1) for i, p in enumerate(nuevo)])
    await _tocar(con, f["id"])


async def quitar_mapa(con, f, proyecto: str) -> None:
    await con.execute("DELETE FROM carpeta_mapas WHERE carpeta_id = $1 AND proyecto_id = $2", f["id"], parsear_uuid(proyecto))
    await _tocar(con, f["id"])


async def anadir_asset(con, f, asset: str, usuario, por: str = "persona") -> None:
    aid = parsear_uuid(asset)
    ok = aid and await con.fetchval("SELECT 1 FROM biblioteca_assets WHERE id = $1 AND estado <> 'papelera' AND (autor_id = $2 OR autor_id IS NULL "
                                    "OR visibilidad = 'publica')", aid, usuario["id"])
    if not ok:
        raise error(404, "Ese asset no existe o no tienes acceso.", "not_found")
    if f["n_assets"] >= MAX_ASSETS:
        raise error(429, "Como mucho %d assets por carpeta." % MAX_ASSETS, "resource_exhausted")
    await con.execute("INSERT INTO carpeta_assets (carpeta_id, asset_id, anadido_por) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", f["id"], aid, por)
    await _tocar(con, f["id"])


async def quitar_asset(con, f, asset: str) -> None:
    await con.execute("DELETE FROM carpeta_assets WHERE carpeta_id = $1 AND asset_id = $2", f["id"], parsear_uuid(asset))
    await _tocar(con, f["id"])


async def anadir_archivo(con, f, adjunto: str, usuario) -> None:
    aid = parsear_uuid(adjunto)
    if f["n_archivos"] >= MAX_ARCHIVOS:
        raise error(429, "Como mucho %d archivos por carpeta." % MAX_ARCHIVOS, "resource_exhausted")
    # marcado como usado: así no se borra al limpiar los adjuntos que nunca se mandaron
    ok = aid and await con.fetchval("UPDATE asistente_adjuntos SET usado = true WHERE id = $1 AND usuario_id = $2 RETURNING 1", aid, usuario["id"])
    if not ok:
        raise error(404, "Ese archivo no existe: vuelve a subirlo.", "not_found")
    orden = await con.fetchval("SELECT coalesce(max(orden), 0) + 1 FROM carpeta_adjuntos WHERE carpeta_id = $1", f["id"])
    await con.execute("INSERT INTO carpeta_adjuntos (carpeta_id, adjunto_id, orden) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", f["id"], aid, orden)
    await _tocar(con, f["id"])


async def quitar_archivo(con, f, adjunto: str) -> None:
    """Lo quita de la carpeta; las conversaciones que ya lo vieron lo conservan (el historial no se reescribe)."""
    await con.execute("DELETE FROM carpeta_adjuntos WHERE carpeta_id = $1 AND adjunto_id = $2", f["id"], parsear_uuid(adjunto))
    await _tocar(con, f["id"])


async def borrar(con, f) -> None:
    """Las conversaciones quedan «Sin carpeta»; los mapas y los assets no se tocan."""
    await con.execute("DELETE FROM carpetas WHERE id = $1", f["id"])


# ───────────── el juego de un mapa (cabecera del editor y Mis mapas) ─────────────

async def juego_de_mapa(con, pid, uid) -> dict | None:
    """Título del juego, número de nivel y los niveles vecinos que esta persona puede abrir."""
    c = await con.fetchrow("SELECT c.id, c.nombre, c.subtitulo, c.usuario_id FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id "
                           "AND c.archivada IS NULL WHERE x.proyecto_id = $1 AND x.juego", pid)
    if not c:
        return None
    niveles = await con.fetch(
        "SELECT x.proyecto_id, x.nombre, p.nombre AS proyecto_nombre, p.mapa_inicial, "
        "EXISTS (SELECT 1 FROM miembros m WHERE m.proyecto_id = p.id AND m.usuario_id = $2 AND (m.expira IS NULL OR m.expira > now())) AS puede "
        "FROM carpeta_mapas x JOIN proyectos p ON p.id = x.proyecto_id AND p.archivado IS NULL WHERE x.carpeta_id = $1 ORDER BY x.orden, x.creado",
        c["id"], uid)
    i = next((k for k, n in enumerate(niveles) if n["proyecto_id"] == pid), None)
    if i is None:
        return None

    def vecino(k):
        if 0 <= k < len(niveles) and niveles[k]["puede"]:
            n = niveles[k]
            return {"id": str(n["proyecto_id"]), "mapa_inicial": n["mapa_inicial"], "nivel": k + 1, "nombre": n["nombre"] or n["proyecto_nombre"]}
        return None
    return {"id": str(c["id"]), "titulo": c["nombre"], "subtitulo": c["subtitulo"], "propio": c["usuario_id"] == uid,
            "nivel": i + 1, "total": len(niveles), "nombre": niveles[i]["nombre"] or niveles[i]["proyecto_nombre"],
            "anterior": vecino(i - 1), "siguiente": vecino(i + 1)}


async def juegos_de_mapas(con, pids: list) -> dict:
    """proyecto → {id, titulo, nivel, total} de los mapas que son nivel de un juego (para «Mis mapas»)."""
    if not pids:
        return {}
    filas = await con.fetch(
        "SELECT x.proyecto_id, c.id, c.nombre, "
        "row_number() OVER (PARTITION BY c.id ORDER BY x.orden, x.creado) AS nivel, count(*) OVER (PARTITION BY c.id) AS total "
        "FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.es_juego AND c.archivada IS NULL "
        "JOIN proyectos p ON p.id = x.proyecto_id AND p.archivado IS NULL "
        "WHERE x.carpeta_id IN (SELECT carpeta_id FROM carpeta_mapas WHERE proyecto_id = ANY($1::uuid[]) AND juego)", list(pids))
    return {f["proyecto_id"]: {"id": str(f["id"]), "titulo": f["nombre"], "nivel": f["nivel"], "total": f["total"]} for f in filas}


# ───────────── contexto para el asistente ─────────────

def _attr(t: str) -> str:
    return str(t).replace('"', "'").replace("\n", " ")


def _medidas(t) -> str:
    if isinstance(t, str):
        try:
            t = json.loads(t)
        except ValueError:
            t = None
    if isinstance(t, list) and len(t) == 3:
        return ", " + " × ".join(("%.2f" % float(v)).rstrip("0").rstrip(".").replace(".", ",") for v in t) + " m"
    return ""


async def carpeta_de_sesion(con, sesion, uid):
    """La carpeta (o juego) cuyo contexto lleva una conversación: la suya; si no tiene, el juego de su mapa o de su asset."""
    if sesion["carpeta_id"]:
        c = await con.fetchrow("SELECT * FROM carpetas WHERE id = $1 AND usuario_id = $2", sesion["carpeta_id"], uid)
        if c:
            return c
    if sesion["proyecto_id"]:
        c = await con.fetchrow("SELECT c.* FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.archivada IS NULL "
                               "WHERE x.proyecto_id = $1 AND x.juego", sesion["proyecto_id"])
        if c:
            return c
    if sesion["asset_id"]:
        return await con.fetchrow("SELECT c.* FROM carpeta_assets x JOIN carpetas c ON c.id = x.carpeta_id AND c.archivada IS NULL AND c.es_juego "
                                  "WHERE x.asset_id = $1 AND c.usuario_id = $2 ORDER BY c.actualizado DESC LIMIT 1", sesion["asset_id"], uid)
    return None


async def bloque_contexto(con, c, uid, proyecto_id=None, usuario=None) -> str:
    """El bloque <juego> o <carpeta> que lee el asistente. Siempre el mismo texto para los mismos datos (así solo se manda si cambia)."""
    if c is None:
        return ""
    if c["es_juego"] and usuario is not None and not permisos.puede(usuario, "juegos", "ver"):
        return ""
    propio = c["usuario_id"] == uid
    lineas = []
    if c["es_juego"]:
        if c["subtitulo"]:
            lineas.append("Subtítulo: " + c["subtitulo"])
        if c["descripcion"]:
            lineas.append("De qué trata: " + c["descripcion"])
        if c["instrucciones"]:
            lineas.append("Reglas e instrucciones del juego:\n" + c["instrucciones"])
    elif c["instrucciones"]:
        lineas.append("Instrucciones de la carpeta:\n" + c["instrucciones"])
    mapas = await con.fetch("SELECT x.*, p.nombre AS proyecto_nombre FROM carpeta_mapas x JOIN proyectos p ON p.id = x.proyecto_id AND p.archivado IS NULL "
                            "WHERE x.carpeta_id = $1 ORDER BY x.orden, x.creado LIMIT 60", c["id"])
    filas = []
    for i, m in enumerate(mapas):
        if not propio and m["proyecto_id"] != proyecto_id:
            continue
        t = "%s«%s»" % ("%d. " % (i + 1) if c["es_juego"] else "- ", m["nombre"] or m["proyecto_nombre"])
        if m["subtitulo"]:
            t += " — " + m["subtitulo"]
        t += " (proyecto %s)" % m["proyecto_id"]
        if m["descripcion"]:
            t += ". " + m["descripcion"]
        if m["objetivo"]:
            t += " Objetivo: " + m["objetivo"]
        if m["proyecto_id"] == proyecto_id:
            t += "  ← esta conversación es de este %s" % ("nivel" if c["es_juego"] else "mapa")
        filas.append(t)
    if filas:
        lineas.append(("Niveles en orden:\n" if c["es_juego"] else "Mapas de la carpeta:\n") + "\n".join(filas))
    if propio:
        assets = await con.fetch("SELECT a.id, a.nombre, a.categoria, a.tamano_m FROM carpeta_assets x JOIN biblioteca_assets a ON a.id = x.asset_id "
                                 "AND a.estado <> 'papelera' WHERE x.carpeta_id = $1 ORDER BY x.creado LIMIT 100", c["id"])
        pers = [a for a in assets if a["categoria"] == CATEGORIA_PERSONAJE]
        resto = [a for a in assets if a["categoria"] != CATEGORIA_PERSONAJE]
        fmt = lambda a: "- «%s» (asset %s, %s%s)" % (a["nombre"], a["id"], a["categoria"], _medidas(a["tamano_m"]))  # noqa: E731
        if resto:
            lineas.append(("Recursos del juego" if c["es_juego"] else "Assets de la carpeta") + ":\n" + "\n".join(fmt(a) for a in resto))
        if pers:
            lineas.append("Personajes:\n" + "\n".join(fmt(a) for a in pers))
    if c["es_juego"]:
        lineas.append("Mantén la coherencia con el juego (estilo, escala y reglas). Antes de crear algo, busca en los recursos del juego y "
                      "reutilízalo; si creas un asset nuevo para el juego, añádelo con editar_juego (anadir_recursos). Si algo que te piden no encaja con el "
                      "juego, dilo y ofrece opciones. El detalle completo está en ver_juego.")
    etiqueta = "juego" if c["es_juego"] else "carpeta"
    attr = 'titulo="%s"' % _attr(c["nombre"]) if c["es_juego"] else 'nombre="%s"' % _attr(c["nombre"])
    return "<%s %s>\n%s\n</%s>" % (etiqueta, attr, "\n\n".join(lineas) or "(sin instrucciones)", etiqueta)


async def archivos_nuevos(con, carpeta_id, vistos: list) -> list[dict]:
    """Referencias de los archivos de la carpeta que esta conversación aún no recibió."""
    filas = await con.fetch("SELECT a.* FROM carpeta_adjuntos x JOIN asistente_adjuntos a ON a.id = x.adjunto_id WHERE x.carpeta_id = $1 "
                            "AND NOT (a.id = ANY($2::uuid[])) ORDER BY x.orden", carpeta_id, list(vistos or []))
    return [ADJ.referencia(dict(f)) for f in filas]


async def carpeta_automatica(con, uid, proyecto_id=None, asset_id=None):
    """Una conversación nueva de un nivel (o de un asset) de un juego propio entra sola en ese juego."""
    if proyecto_id:
        c = await con.fetchval("SELECT c.id FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.archivada IS NULL "
                               "WHERE x.proyecto_id = $1 AND x.juego AND c.usuario_id = $2", proyecto_id, uid)
        if c:
            return c
    if asset_id:
        return await con.fetchval("SELECT c.id FROM carpeta_assets x JOIN carpetas c ON c.id = x.carpeta_id AND c.archivada IS NULL AND c.es_juego "
                                  "WHERE x.asset_id = $1 AND c.usuario_id = $2 ORDER BY c.actualizado DESC LIMIT 1", asset_id, uid)
    return None


# ───────────── exportar el juego entero (lo arma el navegador; aquí va la lista) ─────────────

async def manifiesto(con, f, usuario) -> dict:
    d = await detalle(con, f, usuario)
    return {"formato": "map-creator-juego", "version": 1, "titulo": d["nombre"], "subtitulo": d["subtitulo"], "descripcion": d["descripcion"],
            "instrucciones": d["instrucciones"],
            "niveles": [{"nivel": m["nivel"], "proyecto": m["id"], "mapa": m["mapa_inicial"], "nombre": m["nombre"], "subtitulo": m["subtitulo"],
                         "descripcion": m["descripcion"], "objetivo": m["objetivo"]} for m in d["mapas"] if m["rol"]],
            "recursos": [{"id": a["id"], "nombre": a["nombre"], "categoria": a["categoria"], "personaje": a["personaje"], "tamano_m": a["tamano_m"],
                          "archivo": "/api/biblioteca/assets/%s/archivo" % a["id"]} for a in d["assets"]]}
