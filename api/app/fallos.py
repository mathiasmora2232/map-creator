"""Reportes de fallos: el botón «Reportar un fallo» (editor, panel, creador, Personajes), «Mis reportes» de cada persona, Administración →
Fallos reportados y las herramientas del MCP admin (scope «fallos»). Migración 028. Rutas en rutas/fallos.py.

- El contexto técnico lo manda el navegador, pero aquí se limpia otra vez (`limpiar_contexto`): solo datos cortos, sin claves que
  suenen a secreto, sin la parte «?…» de las direcciones y sin nada con pinta de token. La versión de la app la pone el servidor.
- Capturas e imágenes: tipo por el contenido, giradas, sin metadatos y como mucho 1568 px (`adjuntos.procesar_imagen`); entran hasta
  MAX_IMAGEN bytes cada una. Se guardan en OO_DIR_ARCHIVOS/fallos/.
- Anti-spam: POR_HORA y POR_DIA reportes por persona, COMENTARIOS_HORA comentarios.
- Cuando el equipo responde o cambia el estado, el autor ve un punto en «Mis reportes» (`respuesta` > `leido`) y, con correo, un aviso.
"""
import asyncio
import base64
import binascii
import json
import logging
import re
import uuid

from fastapi import HTTPException

from . import adjuntos as ADJ
from . import config, correo, db, errores, novedades
from .seguridad import auditar, parsear_uuid

log = logging.getLogger("mapcreator.fallos")

ESTADOS = {"nuevo": "Nuevo", "visto": "Visto", "en_arreglo": "En arreglo", "arreglado": "Arreglado", "no_se_reproduce": "No se reproduce",
           "duplicado": "Duplicado"}
GRAVEDADES = {"molesto": "Molesto", "bloquea": "No puedo seguir", "datos": "Perdí datos"}
POR_HORA, POR_DIA, COMENTARIOS_HORA = 5, 20, 30
MAX_IMAGEN = 5 * 1024 * 1024          # bytes de cada imagen tal como llega (antes de reducirla)
MAX_CONTEXTO = 24 * 1024              # JSON del contexto ya limpio
CARPETA = "fallos"


def _err(codigo: int, texto: str, code: str) -> HTTPException:
    return HTTPException(codigo, {"error": texto, "code": code})


# ───────────── contexto técnico ─────────────
_CLAVE_SENSIBLE = re.compile(r"token|password|contrase|clave|secret|cookie|authorization|autorizacion|sesion|session|email|correo|api_?key", re.I)
_QUERY = re.compile(r"\?[^\s#\"']*")
_LARGO = re.compile(r"[A-Za-z0-9_\-]{40,}")          # pinta de token (un uuid tiene 36 con guiones: se queda)


def _texto(s: str, largo: int = 500) -> str:
    s = errores.limpiar(str(s))
    s = _QUERY.sub("?…", s)
    s = _LARGO.sub("[oculto]", s)
    return s[:largo]


def _limpio(v, hondo: int = 0):
    if hondo > 4:
        return None
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, (int, float)):
        return v if abs(v) < 1e12 else None
    if isinstance(v, str):
        return _texto(v)
    if isinstance(v, list):
        return [x for x in (_limpio(x, hondo + 1) for x in v[:25]) if x is not None]
    if isinstance(v, dict):
        out = {}
        for k, x in list(v.items())[:40]:
            k = str(k)[:40]
            if _CLAVE_SENSIBLE.search(k):
                continue
            x = _limpio(x, hondo + 1)
            if x is not None:
                out[k] = x
        return out
    return None


def limpiar_contexto(ctx) -> dict:
    """Contexto que se guarda: un dict corto y sin secretos. Si pasa de MAX_CONTEXTO, se recortan primero los errores y la red."""
    d = _limpio(ctx if isinstance(ctx, dict) else {}) or {}
    for k in ("red", "errores", "consola"):
        while len(json.dumps(d, ensure_ascii=False)) > MAX_CONTEXTO and isinstance(d.get(k), list) and d[k]:
            d[k] = d[k][1:]          # se quedan los más recientes (van al final)
    if len(json.dumps(d, ensure_ascii=False)) > MAX_CONTEXTO:
        d = {k: d[k] for k in ("pagina", "navegador", "pantalla", "mapa", "asset") if k in d}
    return d


# ───────────── imágenes ─────────────
def leer_imagen(dato: str | None) -> bytes | None:
    """data URL (o base64 suelto) → bytes de la imagen ya reducida. None si no viene; ErrorAdjunto si no sirve."""
    if not dato:
        return None
    b64 = dato.split(",", 1)[1] if dato.startswith("data:") else dato
    if len(b64) > MAX_IMAGEN * 4 // 3 + 8:
        raise ADJ.ErrorAdjunto("La imagen pesa más de %d MB." % (MAX_IMAGEN // 1048576))
    try:
        crudo = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise ADJ.ErrorAdjunto("La imagen no llegó bien (no es base64).") from None
    if ADJ.clasificar(crudo)[0] != "imagen":
        raise ADJ.ErrorAdjunto("Eso no es una imagen (PNG, JPG, WebP o GIF).")
    return ADJ.procesar_imagen(crudo)["datos"]


def _guardar(fid: uuid.UUID, cual: str, datos: bytes) -> str:
    ext = "png" if datos[:4] == b"\x89PNG" else "jpg"
    rel = "%s/%s-%s.%s" % (CARPETA, fid, cual, ext)
    (config.DIR_ARCHIVOS / CARPETA).mkdir(parents=True, exist_ok=True)
    (config.DIR_ARCHIVOS / rel).write_bytes(datos)
    return rel


def archivo(rel: str | None):
    """(ruta, mime) de una captura guardada, o None."""
    if not rel or ".." in rel:
        return None
    p = config.DIR_ARCHIVOS / rel
    return (p, "image/png" if rel.endswith(".png") else "image/jpeg") if p.is_file() else None


# ───────────── fichas ─────────────
SQL = ("SELECT f.*, u.nombre AS autor, u.email AS autor_email, d.numero AS duplicado_numero, "
       "(SELECT count(*) FROM fallo_comentarios c WHERE c.fallo_id = f.id AND c.texto <> '') AS comentarios, "
       "(SELECT max(c.creado) FROM fallo_comentarios c WHERE c.fallo_id = f.id AND NOT c.equipo) AS ultimo_autor "
       "FROM fallos f LEFT JOIN usuarios u ON u.id = f.usuario_id LEFT JOIN fallos d ON d.id = f.duplicado_de")


def _iso(v):
    return v.isoformat() if v is not None and hasattr(v, "isoformat") else v


def ficha(f, admin: bool = False) -> dict:
    d = {"id": str(f["id"]), "numero": f["numero"], "que_paso": f["que_paso"], "esperaba": f["esperaba"], "gravedad": f["gravedad"],
         "estado": f["estado"], "duplicado_de": str(f["duplicado_de"]) if f["duplicado_de"] else None, "duplicado_numero": f["duplicado_numero"],
         "pagina": f["pagina"], "version_app": f["version_app"], "version_motor": f["version_motor"], "creado": _iso(f["creado"]),
         "actualizado": _iso(f["actualizado"]), "respuesta": _iso(f["respuesta"]), "comentarios": f["comentarios"],
         "captura": bool(f["captura"]), "imagen": bool(f["imagen"]),
         "sin_leer": bool(f["respuesta"] and (f["leido"] is None or f["respuesta"] > f["leido"]))}
    if admin:
        d.update(usuario_id=str(f["usuario_id"]) if f["usuario_id"] else None, autor=f["autor"], autor_email=f["autor_email"],
                 comentario_nuevo=bool(f["ultimo_autor"] and (f["respuesta"] is None or f["ultimo_autor"] > f["respuesta"])))
    return d


def _comentario(c) -> dict:
    return {"id": str(c["id"]), "equipo": c["equipo"], "texto": c["texto"], "cambio": c["cambio"], "autor": c["autor"], "creado": _iso(c["creado"])}


async def _fila(con, fid) -> dict | None:
    u = fid if isinstance(fid, uuid.UUID) else parsear_uuid(str(fid))
    if u is None and re.fullmatch(r"#?\d{1,12}", str(fid).strip()):
        return await con.fetchrow(SQL + " WHERE f.numero = $1", int(str(fid).strip().lstrip("#")))
    return u and await con.fetchrow(SQL + " WHERE f.id = $1", u)


async def detalle(con, f, admin: bool) -> dict:
    d = ficha(f, admin)
    d["contexto"] = json.loads(f["contexto"]) if isinstance(f["contexto"], str) else (f["contexto"] or {})
    cs = await con.fetch("SELECT c.*, CASE WHEN c.equipo THEN 'Equipo de Map Creator' ELSE u.nombre END AS autor FROM fallo_comentarios c "
                         "LEFT JOIN usuarios u ON u.id = c.usuario_id WHERE c.fallo_id = $1 ORDER BY c.creado", f["id"])
    d["hilo"] = [_comentario(c) for c in cs]
    if admin:
        d["duplicados"] = [{"id": str(x["id"]), "numero": x["numero"]} for x in
                           await con.fetch("SELECT id, numero FROM fallos WHERE duplicado_de = $1 ORDER BY numero", f["id"])]
    return d


# ───────────── lo que hace cada persona ─────────────
async def crear(usuario, que_paso: str, esperaba: str, gravedad: str, contexto, captura: str | None, imagen: str | None) -> dict:
    que_paso, esperaba = (que_paso or "").strip(), (esperaba or "").strip()
    if len(que_paso) < 3:
        raise _err(422, "Cuenta qué pasó (al menos unas palabras).", "invalid_argument")
    if gravedad not in GRAVEDADES:
        raise _err(422, "Gravedad: molesto, bloquea (no puedo seguir) o datos (perdí datos).", "invalid_argument")
    async with db.pool.acquire() as con:
        h, d = await con.fetchrow("SELECT count(*) FILTER (WHERE creado > now() - interval '1 hour'), count(*) FROM fallos "
                                  "WHERE usuario_id = $1 AND creado > now() - interval '1 day'", usuario["id"])
    if h >= POR_HORA or d >= POR_DIA:
        raise _err(429, "Ya mandaste muchos reportes seguidos (%d por hora, %d por día). Si es el mismo fallo, agrega un comentario al que ya "
                   "enviaste en «Mis reportes»." % (POR_HORA, POR_DIA), "resource_exhausted")
    try:
        cap, img = await asyncio.gather(asyncio.to_thread(leer_imagen, captura), asyncio.to_thread(leer_imagen, imagen))
    except ADJ.ErrorAdjunto as e:
        raise _err(415, str(e), "invalid_argument") from None
    ctx = limpiar_contexto(contexto)
    v = novedades.actual()
    version = v["version"] + (" (" + v["commit"][:7] + ")" if v.get("commit") else "")
    fid = uuid.uuid4()
    rcap = _guardar(fid, "captura", cap) if cap else None
    rimg = _guardar(fid, "imagen", img) if img else None
    async with db.pool.acquire() as con:
        await con.execute(
            "INSERT INTO fallos (id, usuario_id, que_paso, esperaba, gravedad, pagina, version_app, version_motor, contexto, captura, imagen) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)", fid, usuario["id"], que_paso[:4000], esperaba[:2000], gravedad,
            str(ctx.get("donde") or "")[:40], version[:60], str(ctx.get("motor") or "")[:20], json.dumps(ctx, ensure_ascii=False), rcap, rimg)
        await auditar(con, "plataforma", "fallo_reportar", usuario_id=usuario["id"], detalle={"fallo": str(fid), "gravedad": gravedad})
        f = await _fila(con, fid)
        admins = [r["email"] for r in await con.fetch("SELECT email FROM usuarios WHERE (rol = 'admin' OR es_admin) AND suspendido IS NULL")]
    if gravedad != "molesto" and config.CORREO_ACTIVO:       # lo grave avisa a los administradores
        url = (config.URL_PUBLICA or "") + "/app#admin?pestana=fallos&fallo=" + str(fid)
        for a in sorted(set(admins) | config.ADMINS):
            await correo.enviar(a, *correo.aviso_fallo_nuevo(f["numero"], usuario["nombre"], GRAVEDADES[gravedad], que_paso, url))
    return ficha(f)


async def mios(usuario) -> dict:
    async with db.pool.acquire() as con:
        filas = await con.fetch(SQL + " WHERE f.usuario_id = $1 ORDER BY f.creado DESC LIMIT 200", usuario["id"])
    lista = [ficha(f) for f in filas]
    return {"fallos": lista, "sin_leer": sum(1 for f in lista if f["sin_leer"])}


async def sin_leer(usuario) -> int:
    async with db.pool.acquire() as con:
        return await con.fetchval("SELECT count(*) FROM fallos WHERE usuario_id = $1 AND respuesta IS NOT NULL "
                                  "AND (leido IS NULL OR respuesta > leido)", usuario["id"])


async def _propio_o_admin(con, fid: str, usuario):
    f = await _fila(con, fid)
    if not f or (f["usuario_id"] != usuario["id"] and usuario["rol"] != "admin"):
        raise _err(404, "Ese reporte no existe.", "not_found")
    return f


async def ver(fid: str, usuario) -> dict:
    async with db.pool.acquire() as con:
        f = await _propio_o_admin(con, fid, usuario)
        if f["usuario_id"] == usuario["id"]:
            await con.execute("UPDATE fallos SET leido = now() WHERE id = $1", f["id"])
        return await detalle(con, f, admin=False)


async def comentar(fid: str, usuario, texto: str) -> dict:
    """Comentario del autor en su propio reporte (lo que vio después, otra captura en palabras…)."""
    texto = (texto or "").strip()
    if not texto:
        raise _err(422, "Escribe el comentario.", "invalid_argument")
    async with db.pool.acquire() as con:
        f = await _fila(con, fid)
        if not f or f["usuario_id"] != usuario["id"]:
            raise _err(404, "Ese reporte no existe.", "not_found")
        n = await con.fetchval("SELECT count(*) FROM fallo_comentarios c JOIN fallos f ON f.id = c.fallo_id WHERE c.usuario_id = $1 "
                               "AND NOT c.equipo AND c.creado > now() - interval '1 hour'", usuario["id"])
        if n >= COMENTARIOS_HORA:
            raise _err(429, "Demasiados comentarios seguidos. Prueba en un rato.", "resource_exhausted")
        await con.execute("INSERT INTO fallo_comentarios (fallo_id, usuario_id, texto) VALUES ($1, $2, $3)", f["id"], usuario["id"], texto[:2000])
        # no cambia el estado (un «gracias» no reabre nada): el equipo lo ve como «comentario nuevo» en la lista
        await con.execute("UPDATE fallos SET actualizado = now(), leido = now() WHERE id = $1", f["id"])
        return await detalle(con, await _fila(con, f["id"]), admin=False)


# ───────────── administración (panel y MCP admin) ─────────────
async def listar(estado: str = "", gravedad: str = "", usuario: str = "", version: str = "", texto: str = "", limite: int = 200) -> dict:
    cond, args = [], []
    if estado:
        if estado == "abiertos":
            cond.append("(f.estado IN ('nuevo', 'visto', 'en_arreglo') OR EXISTS (SELECT 1 FROM fallo_comentarios c WHERE c.fallo_id = f.id "
                        "AND NOT c.equipo AND c.creado > coalesce(f.respuesta, '-infinity')))")
        elif estado not in ESTADOS:
            raise ValueError("estado: " + ", ".join(ESTADOS) + " o abiertos.")
        else:
            args.append(estado)
            cond.append(f"f.estado = ${len(args)}")
    if gravedad:
        if gravedad not in GRAVEDADES:
            raise ValueError("gravedad: " + ", ".join(GRAVEDADES) + ".")
        args.append(gravedad)
        cond.append(f"f.gravedad = ${len(args)}")
    if usuario.strip():
        u = parsear_uuid(usuario.strip())
        if u:
            args.append(u)
            cond.append(f"f.usuario_id = ${len(args)}")
        else:
            args.append("%" + usuario.strip().lower()[:100] + "%")
            cond.append(f"(lower(u.nombre) LIKE ${len(args)} OR lower(u.email) LIKE ${len(args)})")
    if version.strip():
        args.append(version.strip()[:60] + "%")
        cond.append(f"f.version_app LIKE ${len(args)}")
    if texto.strip():
        args.append("%" + texto.strip().lower()[:200] + "%")
        cond.append(f"(lower(f.que_paso) LIKE ${len(args)} OR lower(f.esperaba) LIKE ${len(args)})")
    lim = max(1, min(500, int(limite or 200)))
    async with db.pool.acquire() as con:
        filas = await con.fetch(SQL + (" WHERE " + " AND ".join(cond) if cond else "") +
                                " ORDER BY f.estado = 'nuevo' DESC, f.creado DESC LIMIT %d" % lim, *args)
        cuenta = {r["estado"]: r["n"] for r in await con.fetch("SELECT estado, count(*) AS n FROM fallos GROUP BY estado")}
        versiones = [r["v"] for r in await con.fetch("SELECT DISTINCT split_part(version_app, ' ', 1) AS v FROM fallos WHERE version_app <> '' "
                                                     "ORDER BY 1 DESC LIMIT 30")]
    return {"fallos": [ficha(f, admin=True) for f in filas], "por_estado": cuenta, "nuevos": cuenta.get("nuevo", 0), "versiones": versiones}


async def ver_admin(fid: str) -> dict:
    async with db.pool.acquire() as con:
        f = await _fila(con, fid)
        if not f:
            raise _err(404, "Ese reporte no existe.", "not_found")
        if f["estado"] == "nuevo":          # abrirlo es verlo
            await con.execute("UPDATE fallos SET estado = 'visto', actualizado = now() WHERE id = $1", f["id"])
            f = await _fila(con, f["id"])
        return await detalle(con, f, admin=True)


async def cambiar(fid: str, admin, estado: str | None = None, respuesta: str | None = None, duplicado_de: str | None = None,
                  via: str = "panel", ensayo: bool = False) -> dict:
    """Cambia el estado, responde al autor y/o lo marca como duplicado de otro (#n o id). Al autor le llega el punto y, con correo, un aviso."""
    respuesta = (respuesta or "").strip()[:2000]
    if estado is not None and estado not in ESTADOS:
        raise ValueError("estado: " + ", ".join(ESTADOS) + ".")
    if duplicado_de and estado not in (None, "duplicado"):
        raise ValueError("Un duplicado queda con estado «duplicado».")
    if estado == "duplicado" and not duplicado_de:
        raise ValueError("Di de qué reporte es duplicado (duplicado_de: #número o id).")
    if not (estado or respuesta or duplicado_de):
        raise ValueError("Nada que cambiar: pasa estado, respuesta o duplicado_de.")
    async with db.pool.acquire() as con:
        f = await _fila(con, fid)
        if not f:
            raise _err(404, "Ese reporte no existe.", "not_found")
        orig = None
        if duplicado_de:
            orig = await _fila(con, duplicado_de)
            if not orig:
                raise ValueError("No existe el reporte %s." % duplicado_de)
            if orig["duplicado_de"]:                # el original de un duplicado
                orig = await _fila(con, orig["duplicado_de"]) or orig
            if orig["id"] == f["id"]:
                raise ValueError("Un reporte no puede ser duplicado de sí mismo.")
            estado = "duplicado"
        nuevo_estado = estado or f["estado"]
        cambio = None
        if nuevo_estado != f["estado"]:
            cambio = "%s → %s" % (ESTADOS[f["estado"]], ESTADOS[nuevo_estado])
            if orig:
                cambio += " (#%d)" % orig["numero"]
        if ensayo:
            return {"fallo": f["numero"], "cambio": cambio, "respuesta": respuesta or None, "aviso_por_correo": bool(config.CORREO_ACTIVO and f["autor_email"])}
        async with con.transaction():
            await con.execute("UPDATE fallos SET estado = $2::text, duplicado_de = CASE WHEN $2::text = 'duplicado' THEN $3::uuid ELSE NULL END, "
                              "actualizado = now(), respuesta = CASE WHEN $4::boolean THEN now() ELSE respuesta END WHERE id = $1",
                              f["id"], nuevo_estado, orig["id"] if orig else f["duplicado_de"], bool(cambio or respuesta))
            if cambio or respuesta:
                await con.execute("INSERT INTO fallo_comentarios (fallo_id, usuario_id, equipo, texto, cambio) VALUES ($1, $2, true, $3, $4)",
                                  f["id"], admin["id"], respuesta, cambio)
            await auditar(con, "admin", "fallo_cambiar", usuario_id=f["usuario_id"], actor_id=admin["id"],
                          detalle={"fallo": f["numero"], "cambio": cambio, "responde": bool(respuesta), "via": via})
        f2 = await _fila(con, f["id"])
        d = await detalle(con, f2, admin=True)
    if (cambio or respuesta) and config.CORREO_ACTIVO and f["autor_email"]:
        url = (config.URL_PUBLICA or "") + "/app#fallos?id=" + str(f["id"])
        await correo.enviar(f["autor_email"], *correo.aviso_fallo_respuesta(f["autor"] or "", f["numero"], ESTADOS[nuevo_estado], respuesta, url))
    return d


async def nuevos() -> int:
    async with db.pool.acquire() as con:
        return await con.fetchval("SELECT count(*) FROM fallos WHERE estado = 'nuevo'")
