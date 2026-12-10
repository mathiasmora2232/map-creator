"""Personajes: parámetros (cuerpo, cara, colores, pelo, barba, ropa y accesorios) → GLB con piel, esqueleto humanoide y animaciones.

- Los parámetros son un JSON pequeño; su tabla de rangos es `api/personajes/parametros.json`, copia exacta de
  `nucleo/src/personaje/parametros.json` (la prueba lo comprueba). `limpiar` hace las mismas cuentas que `Personaje::desde_valor` en Rust:
  números recortados a su rango, colores #rrggbb, estilos de la lista y una prenda por zona (la última). Si cambias una, cambia la otra.
- El GLB lo arma el motor (Rust → WASM) en el navegador y se sube al guardar; si la IA cambia los parámetros, `archivo` queda vacío hasta
  que alguien lo abre. Los mapas guardan su copia (como los assets).
- Igual que los assets: privados al crearlos; publicar (solo la persona, nunca la IA) guarda una versión fija; cada guardado queda en el
  historial para volver atrás. Los de la base salen de `api/personajes/base/*.json` al arrancar (autor NULL, se usan como punto de partida).
- Permisos: la sección «personajes» (ver / editar / publicar) la aplica el middleware a /api/personajes; el MCP la comprueba con `exigir`.
"""
import json
import re
import shutil
import uuid
from pathlib import Path

from fastapi import HTTPException

from . import config, db, permisos, plataforma, publicaciones
from .seguridad import exigir_rol, parsear_uuid

CARPETA = "_personajes"
MAX_GLB = 30 * 1024 * 1024
MAX_HISTORIAL = 60
DIR = Path(__file__).resolve().parent.parent / "personajes"
TABLA = json.loads((DIR / "parametros.json").read_text(encoding="utf-8"))
RANGOS = {f[0]: (float(f[1]), float(f[2]), float(f[3])) for grupo in ("cuerpo", "cara") for f in TABLA[grupo]}
GRUPO = {f[0]: g for g in ("cuerpo", "cara") for f in TABLA[g]}
COLORES = {c[0]: c[1] for c in TABLA["colores"]}
ROPA = {r[0]: {"zona": r[1], "color": r[2], "descripcion": r[3]} for r in TABLA["ropa"]}
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def error(codigo: int, texto: str, code: str = "invalid_argument") -> HTTPException:
    return HTTPException(codigo, {"error": texto, "code": code})


def _color(v) -> str | None:
    return v.lower() if isinstance(v, str) and _HEX.match(v) else None


def limpiar(p) -> dict:
    """Parámetros en su forma canónica (lo que se guarda). Lo desconocido se ignora; lo fuera de rango se recorta."""
    if isinstance(p, str):
        try:
            p = json.loads(p)
        except ValueError:
            raise error(400, "Los parámetros no son un JSON válido.")
    if not isinstance(p, dict):
        raise error(400, "Los parámetros tienen que ser un objeto: {cuerpo, cara, colores, pelo, barba, ropa}.")
    out = {"formato": 1, "cuerpo": {}, "cara": {}, "colores": {}}
    for g in ("cuerpo", "cara"):
        src = p.get(g) if isinstance(p.get(g), dict) else {}
        for k, v in src.items():
            if k in RANGOS and GRUPO[k] == g and isinstance(v, (int, float)) and not isinstance(v, bool) and v == v:
                a, b, _ = RANGOS[k]
                out[g][k] = round(min(b, max(a, float(v))), 4)
    cols = p.get("colores") if isinstance(p.get("colores"), dict) else {}
    for k in COLORES:
        c = _color(cols.get(k))
        if c:
            out["colores"][k] = c
    out["pelo"] = p.get("pelo") if p.get("pelo") in TABLA["pelo"] else "corto"
    out["barba"] = p.get("barba") if p.get("barba") in TABLA["barba"] else "ninguna"
    ropa: list[dict] = []
    for r in (p.get("ropa") if isinstance(p.get("ropa"), list) else [])[:16]:
        if isinstance(r, str):
            r = {"pieza": r}
        if not isinstance(r, dict) or r.get("pieza") not in ROPA:
            continue
        zona = ROPA[r["pieza"]]["zona"]
        ropa = [x for x in ropa if ROPA[x["pieza"]]["zona"] != zona]   # una prenda por zona: la última
        x = {"pieza": r["pieza"], "color": _color(r.get("color")) or ROPA[r["pieza"]]["color"]}
        if _color(r.get("color2")):
            x["color2"] = _color(r.get("color2"))
        ropa.append(x)
    out["ropa"] = ropa
    out["animacion"] = p.get("animacion") if p.get("animacion") in TABLA["animaciones"] else "quieto"
    # datos de juego (van al exportar a Unity): mismas reglas que juego::datos_juego en nucleo/src/personaje/juego.rs
    j = p.get("juego")
    if isinstance(j, dict):
        vmin, vmax, vdef = TABLA["juego"]["vida"]
        vida = j.get("vida")
        vida = vdef if not isinstance(vida, (int, float)) or isinstance(vida, bool) or vida != vida else vida
        out["juego"] = {"rol": j.get("rol") if j.get("rol") in TABLA["juego"]["roles"] else "npc",
                        "clase": (j.get("clase") if isinstance(j.get("clase"), str) else "").strip()[:40],
                        "vida": int(round(min(vmax, max(vmin, float(vida)))))}
    return out


def valor(params: dict, nombre: str) -> float:
    a, _, d = RANGOS[nombre]
    return float(params.get(GRUPO[nombre], {}).get(nombre, d))


def describir(params: dict) -> str:
    """Resumen corto en palabras (para la IA y las fichas)."""
    s = valor(params, "sexo")
    quien = "mujer" if s > 0.66 else "hombre" if s < 0.34 else "persona"
    partes = ["%s de %.2f m y %d años" % (quien, valor(params, "altura_m"), round(valor(params, "edad")))]
    partes.append("pelo " + params.get("pelo", "corto") + ("" if params.get("barba", "ninguna") == "ninguna" else ", barba " + params["barba"]))
    if params.get("ropa"):
        partes.append("con " + ", ".join(r["pieza"].replace("_", " ") for r in params["ropa"]))
    return "; ".join(partes)


def opciones() -> dict:
    """Lo que se puede elegir (la tabla tal cual, para la página y para la IA)."""
    return TABLA


# ───────────── base de datos ─────────────

CAMPOS = ("p.id, p.autor_id, u.nombre AS autor, p.nombre, p.descripcion, p.parametros, p.mini, p.bytes, p.visibilidad, p.version, p.estado, "
          "p.usos, p.creado, p.actualizado, (p.archivo IS NOT NULL) AS con_glb, p.publicado_en")


def _fila(r, uid) -> dict:
    d = dict(r)
    for k, v in list(d.items()):
        if hasattr(v, "isoformat"):
            d[k] = v.isoformat()
        elif isinstance(v, uuid.UUID):
            d[k] = str(v)
    if isinstance(d.get("parametros"), str):
        d["parametros"] = json.loads(d["parametros"])
    d["autor"] = d.get("autor") or "Map Creator"
    d["mio"] = d.get("autor_id") is not None and d["autor_id"] == str(uid)
    d["biblioteca"] = "base" if d.get("autor_id") is None else ("mio" if d["mio"] else "comunidad")
    d["publicado"] = d.get("visibilidad") == "publica"
    d["url"] = "/api/personajes/%s/archivo" % d["id"]
    d["resumen"] = describir(d.get("parametros") or {})
    return d


def publico(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith("_")}


async def obtener(pid, usuario, para_editar: bool = False) -> dict:
    """Uno que puede ver: suyo, de la base o publicado. Si no es suyo, los parámetros y el archivo son los de la última versión publicada."""
    u = parsear_uuid(pid)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT %s, p.archivo, v.parametros AS v_parametros, v.archivo AS v_archivo, v.mini AS v_mini, v.nombre AS v_nombre "
                               "FROM personajes p LEFT JOIN usuarios u ON u.id = p.autor_id LEFT JOIN personaje_versiones v "
                               "ON v.personaje_id = p.id AND v.version = p.version WHERE p.id = $1" % CAMPOS, u) if u else None
    mio = f is not None and f["autor_id"] == usuario["id"]
    visible = f is not None and (mio or usuario["es_admin"] or f["autor_id"] is None
                                 or (f["visibilidad"] == "publica" and f["estado"] != "papelera" and f["v_archivo"]))
    if not visible:
        raise error(404, "Ese personaje no existe o no es público.", "not_found")
    if para_editar and not mio and not usuario["es_admin"]:
        raise error(403, "Solo su autor puede cambiarlo. Puedes duplicarlo y cambiar tu copia.", "permission_denied")
    d = _fila(f, usuario["id"])
    d["_archivo"] = f["archivo"]
    if not mio and f["autor_id"] is not None and not usuario["es_admin"]:
        d["parametros"] = json.loads(f["v_parametros"]) if isinstance(f["v_parametros"], str) else f["v_parametros"]
        d["nombre"], d["mini"], d["_archivo"], d["con_glb"] = f["v_nombre"], f["v_mini"], f["v_archivo"], True
        d["resumen"] = describir(d["parametros"])
    return d


async def listar(usuario, biblioteca: str = "", texto: str = "", limite: int = 100, papelera: bool = False) -> list[dict]:
    """biblioteca: '' = los míos y los de la base; 'mio', 'base' o 'comunidad' (publicados por otras personas)."""
    cond, args = [], [usuario["id"]]
    if biblioteca == "mio":
        cond.append("p.autor_id = $1")
    elif biblioteca == "base":
        cond.append("p.autor_id IS NULL AND $1::uuid IS NOT NULL")   # $1 siempre se usa (si no, asyncpg no sabe su tipo)
    elif biblioteca == "comunidad":
        cond.append("p.autor_id IS DISTINCT FROM $1 AND p.autor_id IS NOT NULL AND p.visibilidad = 'publica' AND p.version > 0")
    else:
        cond.append("(p.autor_id = $1 OR p.autor_id IS NULL)")
    cond.append("p.estado = 'papelera'" if papelera else "p.estado <> 'papelera'")
    for w in [w for w in texto.split() if w][:5]:
        args.append("%" + w.replace("%", "") + "%")
        cond.append("(p.nombre ILIKE $%d OR p.descripcion ILIKE $%d)" % (len(args), len(args)))
    args.append(max(1, min(200, int(limite))))
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT %s FROM personajes p LEFT JOIN usuarios u ON u.id = p.autor_id WHERE %s "
                                "ORDER BY (p.autor_id IS NULL), p.actualizado DESC LIMIT $%d" % (CAMPOS, " AND ".join(cond), len(args)), *args)
    out = [_fila(f, usuario["id"]) for f in filas]
    if biblioteca == "comunidad":   # de otros: lo publicado (la versión fija)
        out = [publico(await obtener(d["id"], usuario)) for d in out]
    return out


def _mini_valida(mini) -> str | None:
    return mini if isinstance(mini, str) and mini.startswith("data:image/") and len(mini) <= 200_000 else None


def _guardar_glb(pid: uuid.UUID, bruto: bytes | None) -> str | None:
    if bruto is None:
        return None
    if len(bruto) > MAX_GLB:
        raise error(413, "El modelo pasa de %d MB." % (MAX_GLB // 1048576), "resource_exhausted")
    if bruto[:4] != b"glTF":
        raise error(400, "El archivo del personaje tiene que ser un .glb.")
    rel = "%s/%s-%s.glb" % (CARPETA, pid, uuid.uuid4().hex[:8])
    (config.DIR_ARCHIVOS / CARPETA).mkdir(parents=True, exist_ok=True)
    (config.DIR_ARCHIVOS / rel).write_bytes(bruto)
    return rel


async def _apuntar(con, pid, nombre: str, params: dict, mini, origen: str, nota: str = "") -> int:
    await con.execute("SELECT pg_advisory_xact_lock(hashtext($1::text))", "personaje:" + str(pid))
    n = await con.fetchval("SELECT COALESCE(max(n), 0) + 1 FROM personaje_historial WHERE personaje_id = $1", pid)
    await con.execute("INSERT INTO personaje_historial (personaje_id, n, nombre, parametros, mini, origen, nota) VALUES ($1, $2, $3, $4, $5, $6, $7)",
                      pid, n, nombre, json.dumps(params), mini, origen, (nota or "")[:200])
    await con.execute("DELETE FROM personaje_historial WHERE personaje_id = $1 AND n <= $2", pid, n - MAX_HISTORIAL)
    return n


async def crear(usuario, nombre: str, parametros, descripcion: str = "", glb: bytes | None = None, mini: str | None = None,
                origen: str = "creador") -> dict:
    """Siempre privado (publicar es un paso aparte de la persona)."""
    params = limpiar(parametros)
    pid = uuid.uuid4()
    rel = _guardar_glb(pid, glb)
    nombre = (nombre or "").strip()[:80] or "Personaje"
    mini = _mini_valida(mini)
    async with db.pool.acquire() as con:
        async with con.transaction():
            await con.execute("INSERT INTO personajes (id, autor_id, nombre, descripcion, parametros, archivo, mini, bytes) "
                              "VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", pid, usuario["id"], nombre, (descripcion or "")[:500],
                              json.dumps(params), rel, mini, len(glb or b""))
            await _apuntar(con, pid, nombre, params, mini, origen if origen in ("creador", "asistente") else "creador", "Creado")
    return await obtener(pid, usuario)


async def cambiar(pid, usuario, parametros=None, nombre: str | None = None, descripcion: str | None = None, glb: bytes | None = None,
                  mini: str | None = None, origen: str = "creador", nota: str = "") -> dict:
    """Guarda un cambio. Parámetros nuevos sin GLB dejan el archivo vacío (lo vuelve a armar quien lo abra). Cada cambio de parámetros o
    nombre queda en el historial."""
    d = await obtener(pid, usuario, para_editar=True)
    p = parsear_uuid(d["id"])
    params = limpiar(parametros) if parametros is not None else d["parametros"]
    nuevo_nombre = (nombre or "").strip()[:80] or d["nombre"]
    cambian = params != d["parametros"] or nuevo_nombre != d["nombre"]
    rel = _guardar_glb(p, glb)
    viejo = d["_archivo"]
    async with db.pool.acquire() as con:
        async with con.transaction():
            sets, args = ["nombre = $2", "parametros = $3", "actualizado = now()"], [p, nuevo_nombre, json.dumps(params)]
            if descripcion is not None:
                args.append(descripcion[:500])
                sets.append("descripcion = $%d" % len(args))
            if rel:
                args += [rel, len(glb or b"")]
                sets += ["archivo = $%d" % (len(args) - 1), "bytes = $%d" % len(args)]
            elif params != d["parametros"]:
                sets += ["archivo = NULL", "bytes = 0"]
            if _mini_valida(mini):
                args.append(mini)
                sets.append("mini = $%d" % len(args))
            await con.execute("UPDATE personajes SET %s WHERE id = $1" % ", ".join(sets), *args)
            n = await _apuntar(con, p, nuevo_nombre, params, _mini_valida(mini) or d.get("mini"), origen, nota) if cambian else None
    if viejo and (rel or params != d["parametros"]):
        await _borrar_si_libre(viejo)
    out = await obtener(pid, usuario)
    out["version_historial"] = n
    return out


async def _borrar_si_libre(rel: str) -> None:
    """Borra un GLB viejo si ninguna versión publicada lo usa."""
    async with db.pool.acquire() as con:
        usado = await con.fetchval("SELECT count(*) FROM personaje_versiones WHERE archivo = $1", rel)
    if not usado and rel.startswith(CARPETA + "/"):
        (config.DIR_ARCHIVOS / rel).unlink(missing_ok=True)


async def publicar(pid, usuario, via: str = "web") -> dict:
    """Versión fija (copia del GLB) y visible para las personas con cuenta. Hace falta el GLB: se arma al abrirlo en Personajes."""
    d = await obtener(pid, usuario, para_editar=True)
    if d["estado"] == "papelera":
        raise error(409, "Sácalo de la papelera antes de publicarlo.", "failed_precondition")
    if not d["_archivo"]:
        raise error(409, "Ábrelo en Personajes para armar su modelo antes de publicarlo.", "sin_glb")
    p = parsear_uuid(d["id"])
    n = int(d.get("version") or 0) + 1
    rel = "%s/versiones/%s-v%d.glb" % (CARPETA, p, n)
    (config.DIR_ARCHIVOS / CARPETA / "versiones").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(config.DIR_ARCHIVOS / d["_archivo"], config.DIR_ARCHIVOS / rel)
    async with db.pool.acquire() as con:
        async with con.transaction():
            await con.execute("INSERT INTO personaje_versiones (personaje_id, version, nombre, parametros, archivo, mini, bytes) "
                              "SELECT id, $2, nombre, parametros, $3, mini, bytes FROM personajes WHERE id = $1", p, n, rel)
            await con.execute("UPDATE personajes SET visibilidad = 'publica', version = $2, publicado_en = now(), actualizado = now() WHERE id = $1", p, n)
            await publicaciones.apuntar(con, "personaje", p, "actualizar" if d["publicado"] else "publicar", n, usuario["id"], via)
    return await obtener(pid, usuario)


async def despublicar(pid, usuario, via: str = "web") -> dict:
    d = await obtener(pid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        await con.execute("UPDATE personajes SET visibilidad = 'privada', actualizado = now() WHERE id = $1", parsear_uuid(d["id"]))
        if d["publicado"]:
            await publicaciones.apuntar(con, "personaje", parsear_uuid(d["id"]), "despublicar", d.get("version"), usuario["id"], via)
    return await obtener(pid, usuario)


async def duplicar(pid, usuario, nombre: str | None = None) -> dict:
    """Copia propia y privada (de la base, de lo publicado o de uno suyo)."""
    d = await obtener(pid, usuario)
    bruto = (config.DIR_ARCHIVOS / d["_archivo"]).read_bytes() if d.get("_archivo") and (config.DIR_ARCHIVOS / d["_archivo"]).is_file() else None
    base = d["nombre"] if d["mio"] else d["nombre"]
    return await crear(usuario, (nombre or ("Copia de " + base))[:80], d["parametros"], d.get("descripcion", ""), bruto, d.get("mini"))


async def borrar(pid, usuario, definitivo: bool = False) -> None:
    """Primero a la papelera; del todo solo desde la papelera. Los mapas que lo usan conservan su copia."""
    d = await obtener(pid, usuario, para_editar=True)
    p = parsear_uuid(d["id"])
    async with db.pool.acquire() as con:
        if not definitivo or d["estado"] != "papelera":
            await con.execute("UPDATE personajes SET estado = 'papelera', visibilidad = 'privada', actualizado = now() WHERE id = $1", p)
            return
        rutas = [r["archivo"] for r in await con.fetch("SELECT archivo FROM personaje_versiones WHERE personaje_id = $1", p)]
        await con.execute("DELETE FROM personajes WHERE id = $1", p)
    for rel in set(rutas + ([d["_archivo"]] if d["_archivo"] else [])):
        if rel.startswith(CARPETA + "/"):
            (config.DIR_ARCHIVOS / rel).unlink(missing_ok=True)


async def restaurar(pid, usuario) -> dict:
    d = await obtener(pid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        await con.execute("UPDATE personajes SET estado = 'guardado', actualizado = now() WHERE id = $1", parsear_uuid(d["id"]))
    return await obtener(pid, usuario)


async def historial(pid, usuario) -> list[dict]:
    """Los guardados, del más nuevo al más viejo (el primero es como está ahora)."""
    d = await obtener(pid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT n, nombre, parametros, mini, origen, nota, creado FROM personaje_historial WHERE personaje_id = $1 ORDER BY n DESC",
                                parsear_uuid(d["id"]))
    out = []
    for i, f in enumerate(filas):
        pr = json.loads(f["parametros"]) if isinstance(f["parametros"], str) else f["parametros"]
        out.append({"version": f["n"], "nombre": f["nombre"], "mini": f["mini"], "origen": f["origen"], "nota": f["nota"],
                    "resumen": describir(pr), "creado": f["creado"].isoformat(), "actual": i == 0})
    return out


async def volver_a(pid, version: int, usuario) -> dict:
    d = await obtener(pid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT nombre, parametros FROM personaje_historial WHERE personaje_id = $1 AND n = $2", parsear_uuid(d["id"]), int(version))
    if not f:
        raise error(404, "Esa versión no está en el historial.", "not_found")
    pr = json.loads(f["parametros"]) if isinstance(f["parametros"], str) else f["parametros"]
    return await cambiar(pid, usuario, pr, f["nombre"], origen="volver", nota="Vuelta a la versión %d" % int(version))


async def a_proyecto(pid, proyecto: str, usuario) -> dict:
    """Copia el GLB del personaje al mapa y crea su documento «assets» (el editor lo coloca como un modelo con animaciones)."""
    if not permisos.puede(usuario, "personajes", "ver"):
        raise permisos.denegado("personajes", "ver")
    await exigir_rol(proyecto, usuario, escritura=True)
    d = await obtener(pid, usuario)
    if not d.get("_archivo") or not (config.DIR_ARCHIVOS / d["_archivo"]).is_file():
        raise error(409, "Este personaje todavía no tiene su modelo armado: ábrelo en Personajes (o en el editor) y guárdalo.", "sin_glb")
    pr = parsear_uuid(proyecto)
    fid = uuid.uuid4()
    rel = "%s/%s.glb" % (pr, fid)
    destino = config.DIR_ARCHIVOS / rel
    destino.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(config.DIR_ARCHIVOS / d["_archivo"], destino)
    bytes_ = destino.stat().st_size
    nombre_arch = re.sub(r"[^A-Za-z0-9_.\-]", "_", d["nombre"])[:70] + ".glb"
    altura = valor(d["parametros"], "altura_m")
    async with db.pool.acquire() as con:
        await con.execute("INSERT INTO archivos (id, proyecto_id, tipo, nombre, content_type, tamano, ruta, subido_por) "
                          "VALUES ($1, $2, 'asset', $3, 'model/gltf-binary', $4, $5, $6)", fid, pr, nombre_arch, bytes_, rel, usuario["id"])
        await con.execute("UPDATE personajes SET usos = usos + 1 WHERE id = $1", parsear_uuid(d["id"]))
    doc_id = "as-" + uuid.uuid4().hex[:12]
    ident = "%s/%s" % (pr, fid)
    anim = d["parametros"].get("animacion") or "quieto"
    doc = {"tipo": "modelo", "nombre": d["nombre"], "archivo": ident, "url": "/_blob/" + ident, "d0": [0.6, round(altura + 0.05, 3), 0.4],
           "mini": d.get("mini") or "", "mallas": 0, "categoria": "personajes", "categoriaNombre": "Personajes", "escala": 1,
           "etiquetas": "personaje", "archivoOriginal": nombre_arch, "bytes": bytes_, "creado": plataforma.ahora_iso(),
           "personaje": d["id"], "animacion": anim, "animaciones": TABLA["animaciones"]}
    await plataforma.escribir(pr, {"assets": [(doc_id, doc)]}, usuario["id"])
    return {"asset_proyecto": doc_id, "tipo_para_colocar": "modelo:" + doc_id, "nombre": d["nombre"], "animacion": anim}


async def sincronizar_base() -> int:
    """Los personajes de la base (api/personajes/base/*.json: {nombre, descripcion, parametros, mini?}). Devuelve cuántos hay."""
    carpeta = DIR / "base"
    if not carpeta.is_dir():
        return 0
    n = 0
    async with db.pool.acquire() as con:
        for f in sorted(carpeta.glob("*.json")):
            try:
                j = json.loads(f.read_text(encoding="utf-8"))
                params = limpiar(j.get("parametros") or {})
            except (ValueError, HTTPException):
                continue
            await con.execute(
                "INSERT INTO personajes (clave, autor_id, nombre, descripcion, parametros, mini, visibilidad) VALUES ($1, NULL, $2, $3, $4, $5, 'publica') "
                "ON CONFLICT (clave) DO UPDATE SET nombre = excluded.nombre, descripcion = excluded.descripcion, parametros = excluded.parametros, "
                "mini = excluded.mini, actualizado = now()",
                "base/" + f.name, str(j.get("nombre") or f.stem)[:80], str(j.get("descripcion") or "")[:500], json.dumps(params),
                _mini_valida(j.get("mini")))
            n += 1
    return n


def exigir(usuario, minimo: str = "ver") -> None:
    """Para el MCP y el chat (no pasan por las reglas de /api/personajes)."""
    if not permisos.puede(usuario, "personajes", minimo):
        raise permisos.denegado("personajes", minimo)
