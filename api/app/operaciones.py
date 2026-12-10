"""Operaciones sobre los objetos de un mapa con el motor en Rust (`nucleo/src/operaciones/`, servido por `servidor/` en
`/interno/operaciones`). Aquí queda lo que el motor no hace: leer y guardar los documentos, el historial por lotes
(`historial_lotes`/`historial_cambios`), la papelera de objetos, `si_version` y las piezas.

    r = await aplicar(pid, mapa, [{"op": "escalar", "ids": [...], "eje": "x", "valor": "+20"}], usuario, via="mcp", herramienta="...")

Todo o nada: si una operación falla no se escribe nada y el error dice cuál (`indice`). Con `ensayo=True` devuelve lo que
cambiaría sin escribirlo. Cada llamada que escribe es un lote que se puede deshacer (`deshacer`) mientras nadie toque después
los mismos documentos.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
from contextvars import ContextVar

import httpx2 as httpx
from fastapi import HTTPException

from . import db, plataforma

URL = os.environ.get("OO_NUCLEO_URL", "http://puerta:8080").rstrip("/")
MAX_OPERACIONES = 500
MAX_IDS = 20000

# Llamada en curso del MCP o del chat del panel (lo pone mcp_servidor.herramienta): todo lo que escribe esa llamada, por el motor o por
# plataforma.escribir, va a UN lote del historial (se deshace entero). Con «ensayo», nada se escribe: los cambios se juntan aquí.
#   {"via", "herramienta", "ensayo": bool, "cambios": [...], "lotes": {pid: lote}}
contexto: ContextVar[dict | None] = ContextVar("llamada_mcp", default=None)


def en_ensayo() -> bool:
    c = contexto.get()
    return bool(c and c.get("ensayo"))


def resumen_cambios(cambios: list) -> dict:
    """Lo que cambiaría un ensayo, en corto: cuántos documentos se crean, cambian o borran, por colección, y los ids."""
    r: dict = {"crea": 0, "cambia": 0, "borra": 0, "por_coleccion": {}, "ids": []}
    for col, doc_id, antes, despues in cambios:
        k = "crea" if antes is None else "borra" if despues is None else "cambia"
        r[k] += 1
        r["por_coleccion"].setdefault(col, {"crea": 0, "cambia": 0, "borra": 0})[k] += 1
        if col == "cambios" and len(r["ids"]) < 50:
            d = despues or antes or {}
            r["ids"].append({"id": d.get("id_objeto") or doc_id, "tipo": d.get("tipo"), "accion": k})
    return r


async def escribir_en_llamada(pid, cambios: dict, usuario_id) -> bool:
    """plataforma.escribir dentro de una llamada del MCP: con ensayo junta los cambios sin escribir; si no, los escribe en el lote de la
    llamada (con su «antes», para poder deshacer). False si no hay llamada en curso (escribe plataforma como siempre)."""
    ctx = contexto.get()
    if ctx is None:
        return False
    if set(cambios) <= {"versiones"} and not ctx.get("ensayo"):
        return False        # guardar una versión no cambia el mapa: no es un lote del historial (auditoría 2: contaba como «1 nuevo»)
    async with db.pool.acquire() as con, con.transaction():
        lista = []
        for col, docs in cambios.items():
            for doc_id, datos in docs:
                antes = await con.fetchval("SELECT datos FROM documentos WHERE proyecto_id = $1 AND coleccion = $2 AND doc_id = $3 FOR UPDATE",
                                           pid, col, doc_id)
                lista.append((col, doc_id, json.loads(antes) if antes is not None else None, datos))
        if ctx.get("ensayo"):
            ctx.setdefault("cambios", []).extend(lista)
            return True
        mapa = next((d.get("mapa") for _, _, a, d in lista for d in (d, a) if isinstance(d, dict) and isinstance(d.get("mapa"), str)), "")
        await _escribir_con(con, pid, mapa, lista, usuario_id, ctx.get("via") or "mcp", ctx.get("herramienta") or "", _resumen_docs(lista))
    return True


def _resumen_docs(lista: list) -> str:
    r = resumen_cambios(lista)
    partes = ["%d %s" % (r[k], t) for k, t in (("crea", "nuevos"), ("cambia", "cambiados"), ("borra", "borrados")) if r[k]]
    return ", ".join(partes) or "sin cambios"


_cliente: httpx.AsyncClient | None = None
_registro: tuple[float, list[dict]] | None = None


def error(msg: str, code: str = "invalid_argument", status: int = 400, **extra) -> HTTPException:
    return HTTPException(status, {"error": msg, "code": code, **extra})


def cliente() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=5.0))
    return _cliente


async def _motor(metodo: str, ruta: str, cuerpo: bytes | None = None):
    try:
        r = await cliente().request(metodo, URL + ruta, content=cuerpo, headers={"content-type": "application/json"})
    except httpx.HTTPError:
        raise error("El motor de operaciones no responde (servicio «puerta»). Prueba en un momento.", "unavailable", 503)
    if r.status_code != 200:
        raise error("El motor de operaciones respondió %d." % r.status_code, "unavailable", 503)
    return r.json()


async def registro() -> list[dict]:
    """[{nombre, familia, descripcion, esquema}] de cada operación (se guarda 5 min)."""
    global _registro
    if _registro and time.monotonic() - _registro[0] < 300:
        return _registro[1]
    reg = await _motor("GET", "/interno/operaciones")
    _registro = (time.monotonic(), reg)
    return reg


async def calcular(pedido: dict) -> dict:
    """Cuentas sueltas del motor (caja, puntos, formas, firma de copias). Ver `nucleo/src/operaciones/calc.rs`."""
    r = await _motor("POST", "/interno/operaciones/calcular", json.dumps(pedido, ensure_ascii=False).encode())
    if not r.get("ok"):
        raise error(r.get("error") or "No se pudo calcular.")
    return r


def version_de(doc) -> str:
    """Versión corta de un documento (para `si_version`): cambia con cualquier cambio del documento."""
    crudo = json.dumps(doc, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(crudo.encode()).hexdigest()[:8]


def _es_obj(d, mapa: str) -> bool:
    return isinstance(d, dict) and d.get("mapa") == mapa and d.get("accion") == "agregar"


def _ids_necesarios(ops: list[dict], n_objetos: int) -> int:
    n = 0
    for o in ops:
        op = o.get("op") if isinstance(o, dict) else None
        # ids «$N» (lo que devolvió la operación N, p. ej. seleccionar): no se sabe cuántos son hasta aplicarla
        cuantos = len(o["ids"]) if isinstance(o.get("ids"), list) else n_objetos if isinstance(o.get("ids"), str) and o["ids"].startswith("$") else 1
        if op == "duplicar":
            c = o.get("copias") if isinstance(o.get("copias"), int) else 1
            n += cuantos * max(1, min(50, c))
        elif op == "duplicar_circulo":
            c = o.get("copias") if isinstance(o.get("copias"), int) else 4
            n += cuantos * max(1, min(64, c))
        elif op == "espejo" and o.get("copiar"):
            n += cuantos
        elif op == "restar":
            n += 1
        elif op in ("actualizar_copias", "revertir_copia"):
            n += n_objetos + 1
        elif op == "insertar_pieza":
            n += 1
    return min(MAX_IDS, n)


async def _piezas(con, ops: list[dict], objetos: dict, usuario) -> list[dict]:
    """Las piezas que tocan estas operaciones (las propias y las publicadas), con su contenido."""
    ids = {str(o["pieza"]) for o in ops if isinstance(o, dict) and o.get("pieza")}
    if any(isinstance(o, dict) and o.get("op") in ("revertir_copia", "desvincular_copia", "aplicar_copia") for o in ops):
        for d in objetos.values():
            p = (d.get("props") or {}).get("pieza")
            if isinstance(p, dict) and p.get("id"):
                ids.add(str(p["id"]))
    from .seguridad import parsear_uuid
    uuids = [u for u in (parsear_uuid(i) for i in ids) if u]
    if not uuids:
        return []
    filas = await con.fetch("SELECT id, nombre, version, contenido, dueno, publicada FROM piezas WHERE id = ANY($1::uuid[])", uuids)
    out = []
    for f in filas:
        if f["dueno"] != usuario["id"] and not f["publicada"]:
            continue
        c = json.loads(f["contenido"]) if isinstance(f["contenido"], str) else f["contenido"]
        out.append({"id": str(f["id"]), "version": f["version"], "nombre": f["nombre"], "objetos": c.get("objetos") or [],
                    "_tuya": f["dueno"] == usuario["id"]})
    return out


def _doc_de(despues: dict, antes_doc: dict | None, mapa: str, doc_id: str, autor: str) -> dict:
    """Lo que devuelve el motor ({tipo, datos, props, capa}) → documento de la colección `cambios`."""
    tipo, props = despues.get("tipo") or "", despues.get("props") or {}
    if antes_doc is None:
        d = plataforma.doc_nuevo(mapa, doc_id, tipo, despues.get("datos") or {}, autor, props or None)
    else:
        d = dict(antes_doc, tipo=tipo, datos=plataforma.limpiar_datos(despues.get("datos") or {}, tipo), actualizado=plataforma.ahora_iso())
        if props:
            d["props"] = props
        else:
            d.pop("props", None)
    d["capa"] = despues.get("capa") or "General"
    return d


def _resumen(ops: list[dict]) -> str:
    nombres = [str(o.get("op")) for o in ops if isinstance(o, dict)]
    vistos = []
    for n in nombres:
        if n not in vistos:
            vistos.append(n)
    s = ", ".join(vistos)
    return (s if len(nombres) == len(vistos) else "%s (%d operaciones)" % (s, len(nombres)))[:300]


async def aplicar(pid, mapa: str, ops: list[dict], usuario, *, via: str = "mcp", herramienta: str = "", ensayo: bool = False,
                  si_version: dict | None = None) -> dict:
    """Aplica las operaciones del motor a un mapa (todo o nada). Devuelve {lote, cambios, resultados, avisos, objetos: {id: v}}
    (con `ensayo`, además `diff` sin escribir nada)."""
    if not isinstance(ops, list) or not ops:
        raise error("operaciones: una lista con al menos una operación.")
    if len(ops) > MAX_OPERACIONES:
        raise error("Como mucho %d operaciones por llamada." % MAX_OPERACIONES)
    async with db.pool.acquire() as con:
        col = await plataforma.leer_col(con, pid, "cambios")
        grupos = {k: g for k, g in (await plataforma.leer_col(con, pid, "grupos")).items() if isinstance(g, dict) and g.get("mapa") == mapa}
        capas = await plataforma.leer_col(con, pid, "capas")
        objetos = {k: d for k, d in col.items() if _es_obj(d, mapa)}
        assets = await plataforma.leer_col(con, pid, "assets") if any(isinstance(o, dict) and o.get("op") == "seleccionar" for o in ops) else {}
        piezas_ = await _piezas(con, ops, objetos, usuario)
    por_id = {(d.get("id_objeto") or k): k for k, d in objetos.items()}
    if si_version:
        if not isinstance(si_version, dict):
            raise error("si_version: {id del objeto: versión}, como la devuelven las herramientas.")
        distintos = [i for i, v in si_version.items() if i not in por_id or version_de(objetos[por_id[i]]) != str(v)]
        if distintos:
            raise error("Estos objetos cambiaron (o ya no están) desde que los leíste: %s. Vuelve a leerlos." % ", ".join(distintos[:20]),
                        "conflict", 409, cambiados=distintos)
    n_ids = _ids_necesarios(ops, len(objetos))
    entrada = {
        "mapa": mapa,
        "objetos": [{"id": i, "tipo": objetos[k].get("tipo") or "", "datos": objetos[k].get("datos") or {},
                     "props": objetos[k].get("props") or {}, "capa": objetos[k].get("capa") or "General"} for i, k in por_id.items()],
        "grupos": [dict(g, id=k) for k, g in grupos.items()],
        "capas": [dict(c, id=k) for k, c in capas.items() if isinstance(c, dict)],
        "piezas": [{k: v for k, v in p.items() if not k.startswith("_")} for p in piezas_],
        "ids": [plataforma.nuevo_id(mapa) for _ in range(n_ids)],
        "ids_grupos": ["grp-%s-%s%d" % (mapa, plataforma._b36(int(time.time() * 1000)), j) for j in range(sum(1 for o in ops if isinstance(o, dict) and o.get("op") == "agrupar"))],
        "operaciones": ops,
        # el nombre de los modelos importados (el motor solo ve «modelo:<doc>»): para seleccionar por nombre
        "nombres": {i: str(assets[objetos[k]["tipo"][7:]].get("nombre") or "") for i, k in por_id.items()
                    if str(objetos[k].get("tipo") or "").startswith("modelo:") and isinstance(assets.get(objetos[k]["tipo"][7:]), dict)},
    }
    r = await _motor("POST", "/interno/operaciones/aplicar", json.dumps(entrada, ensure_ascii=False).encode())
    if not r.get("ok"):
        # numeradas desde 1 y solo en los lotes: en una herramienta suelta «Operación 0» no decía nada (auditoría 2)
        i = int(r.get("indice", 0) or 0)
        donde = "Operación %d de %d (%s): " % (i + 1, len(ops), r.get("op") or "?") if len(ops) > 1 else ""
        raise error("%s%s. No se aplicó nada." % (donde, r.get("error") or "no se pudo"), "invalid_argument", 400, indice=i)

    autor = usuario["nombre"] if "nombre" in (usuario.keys() if hasattr(usuario, "keys") else []) else ""
    cambios: list[tuple[str, str, dict | None, dict | None]] = []   # (coleccion, doc_id, antes, despues)
    for c in r.get("objetos") or []:
        oid = c["id"]
        doc_id = por_id.get(oid, oid)
        antes_doc = objetos.get(doc_id)
        despues = None if c.get("despues") is None else _doc_de(c["despues"], antes_doc, mapa, doc_id, autor)
        cambios.append(("cambios", doc_id, antes_doc, despues))
    ahora = plataforma.ahora_iso()
    for c in r.get("grupos") or []:
        d = c.get("despues")
        if d is not None:
            d = dict(d)
            d.setdefault("creado", ahora)
            d.setdefault("autor", autor)
        cambios.append(("grupos", c["id"], grupos.get(c["id"]), d))
    for c in r.get("capas") or []:
        d = c.get("despues")
        if d is not None:
            d = dict(d)
            d.setdefault("creado", ahora)
        cambios.append(("capas", c["id"], capas.get(c["id"]), d))

    piezas_nuevas = r.get("piezas") or []
    for p in piezas_nuevas:
        dueno = next((x for x in piezas_ if x["id"] == p["id"]), None)
        if not dueno or not dueno["_tuya"]:
            raise error("Esa pieza es de otra persona: cópiala a tus piezas para cambiarla. No se aplicó nada.", "permission_denied", 403)

    versiones = {}
    for colec, doc_id, _, d in cambios:
        if colec == "cambios" and d is not None:
            versiones[d.get("id_objeto") or doc_id] = version_de(d)
    salida = {"cambios": len(cambios), "resultados": r.get("resultados") or [], "avisos": r.get("avisos") or [], "objetos": versiones,
              "creados": [d.get("id_objeto") or k for c_, k, a, d in cambios if c_ == "cambios" and a is None and d is not None],
              "borrados": [(a.get("id_objeto") or k) for c_, k, a, d in cambios if c_ == "cambios" and d is None and a is not None]}
    ctx = contexto.get()
    if ctx is not None and ctx.get("ensayo"):
        ctx.setdefault("cambios", []).extend(cambios)
        ensayo = True
    if ensayo:
        salida["ensayo"] = True
        salida["diff"] = [{"coleccion": c, "id": k, "antes": a, "despues": d} for c, k, a, d in cambios]
        return salida
    if not cambios and not piezas_nuevas:
        salida["lote"] = None
        return salida

    if piezas_nuevas:
        from . import piezas as piezas_mod
        for p in piezas_nuevas:
            await piezas_mod.cambiar(usuario, p["id"], {"contenido": {"objetos": p["objetos"]}})
    salida["lote"] = await _escribir(pid, mapa, cambios, usuario["id"], via, herramienta, _resumen(ops))
    return salida


async def _escribir(pid, mapa: str, cambios: list, usuario_id, via: str, herramienta: str, resumen: str) -> int:
    """Escribe los documentos, el lote del historial y la papelera en una sola transacción."""
    async with db.pool.acquire() as con, con.transaction():
        return await _escribir_con(con, pid, mapa, cambios, usuario_id, via, herramienta, resumen)


async def _escribir_con(con, pid, mapa: str, cambios: list, usuario_id, via: str, herramienta: str, resumen: str) -> int:
    """= _escribir con la transacción ya abierta. Dentro de una llamada del MCP, todo lo que escribe va al mismo lote."""
    ctx = contexto.get()
    lote = (ctx or {}).get("lotes", {}).get(str(pid))
    if lote is None:
        lote = await con.fetchval(
            "INSERT INTO historial_lotes (proyecto_id, mapa, usuario_id, via, herramienta, resumen, cambios) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", pid, mapa, usuario_id, via if via in ("mcp", "asistente", "editor", "api") else "api",
            herramienta[:80], resumen, len(cambios))
        base = 0
    else:
        base = await con.fetchval("SELECT coalesce(max(orden) + 1, 0) FROM historial_cambios WHERE lote_id = $1", lote)
        await con.execute("UPDATE historial_lotes SET cambios = cambios + $2, resumen = left(resumen || '; ' || $3, 300) WHERE id = $1",
                          lote, len(cambios), resumen)
    for i, (colec, doc_id, antes, despues) in enumerate(cambios, start=base):
        await con.execute("INSERT INTO historial_cambios (lote_id, orden, coleccion, doc_id, antes, despues) VALUES ($1, $2, $3, $4, $5, $6)",
                          lote, i, colec, doc_id, _j(antes), _j(despues))
        if colec == "cambios" and despues is None and antes is not None:
            await con.execute("INSERT INTO papelera_objetos (proyecto_id, mapa, doc_id, datos, lote_id, usuario_id) VALUES ($1, $2, $3, $4, $5, $6)",
                              pid, mapa, doc_id, _j(antes), lote, usuario_id)
    await _poner_docs(con, pid, [(c, k, d) for c, k, _, d in cambios], usuario_id)
    if ctx is not None and base == 0:
        ctx.setdefault("lotes", {})[str(pid)] = lote     # (solo si salió bien: un lote de una transacción deshecha no existe)
    return lote


# ───────────── lo que guarda el editor (auditoría 2, alto 8) ─────────────
# El editor escribe documento a documento (/api/db), a veces decenas por segundo al arrastrar. Cada escritura en objetos, grupos o capas
# entra en el lote abierto de esa persona (el mismo mientras no pasen JUNTAR_S sin escribir, como mucho ABIERTO_S): una fila por documento,
# con el «antes» de la primera vez y el «después» de la última. Así se ve en el historial y se deshace como lo del MCP.
COLECCIONES_HISTORIAL = ("cambios", "grupos", "capas")
JUNTAR_S, ABIERTO_S = 4, 120


async def apuntar_editor(con, pid, usuario_id, col: str, doc_id: str, antes, despues, via: str = "editor", paso: str = "") -> int | None:
    """Dentro de la transacción de la escritura: la apunta en el lote abierto del editor (o abre uno). None si no es de un mapa."""
    if col not in COLECCIONES_HISTORIAL or antes == despues:
        return None
    via = via if via in ("editor", "asistente") else "editor"
    d = despues if isinstance(despues, dict) else antes if isinstance(antes, dict) else {}
    mapa = str(d.get("mapa") or "")
    lote = await con.fetchval(
        "SELECT id FROM historial_lotes WHERE proyecto_id = $1 AND usuario_id = $2 AND via = $3 AND mapa = $4 AND deshecho IS NULL "
        "AND ultimo > now() - make_interval(secs => $5) AND creado > now() - make_interval(secs => $6) AND herramienta = $7 "
        "ORDER BY id DESC LIMIT 1 FOR UPDATE", pid, usuario_id, via, mapa, JUNTAR_S, ABIERTO_S, (paso or via)[:80])
    if lote is None:
        lote = await con.fetchval(
            "INSERT INTO historial_lotes (proyecto_id, mapa, usuario_id, via, herramienta, resumen, cambios) VALUES ($1, $2, $3, $4, $5, $6, 0) "
            "RETURNING id", pid, mapa, usuario_id, via, (paso or via)[:80], (paso or "cambios en el editor")[:300])
    previo = await con.fetchrow("SELECT orden, antes FROM historial_cambios WHERE lote_id = $1 AND coleccion = $2 AND doc_id = $3", lote, col, doc_id)
    if previo:
        await con.execute("UPDATE historial_cambios SET despues = $4 WHERE lote_id = $1 AND coleccion = $2 AND doc_id = $3",
                          lote, col, doc_id, _j(despues))
    else:
        orden = await con.fetchval("SELECT coalesce(max(orden) + 1, 0) FROM historial_cambios WHERE lote_id = $1", lote)
        await con.execute("INSERT INTO historial_cambios (lote_id, orden, coleccion, doc_id, antes, despues) VALUES ($1, $2, $3, $4, $5, $6)",
                          lote, orden, col, doc_id, _j(antes), _j(despues))
    if col == "cambios" and despues is None and antes is not None:
        await con.execute("INSERT INTO papelera_objetos (proyecto_id, mapa, doc_id, datos, lote_id, usuario_id) VALUES ($1, $2, $3, $4, $5, $6)",
                          pid, mapa, doc_id, _j(antes), lote, usuario_id)
    await con.execute("UPDATE historial_lotes SET ultimo = now(), cambios = (SELECT count(*) FROM historial_cambios WHERE lote_id = $1) "
                      "WHERE id = $1", lote)
    return lote


def _j(v):
    return None if v is None else json.dumps(v, ensure_ascii=False)


async def _poner_docs(con, pid, docs: list[tuple[str, str, dict | None]], usuario_id) -> None:
    """= plataforma.escribir dentro de una transacción ya abierta."""
    from . import config
    cols = set()
    for col, doc_id, datos in docs:
        cols.add(col)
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
    for col in sorted(cols):
        await con.execute("INSERT INTO colecciones (proyecto_id, coleccion, version) VALUES ($1, $2, 1) "
                          "ON CONFLICT (proyecto_id, coleccion) DO UPDATE SET version = colecciones.version + 1", pid, col)
    await con.execute("UPDATE proyectos SET actualizado = now() WHERE id = $1", pid)


# ───────────── historial ─────────────

async def historial(pid, mapa: str | None = None, limite: int = 50) -> list[dict]:
    limite = max(1, min(200, int(limite or 50)))
    async with db.pool.acquire() as con:
        filas = await con.fetch(
            "SELECT l.id, l.mapa, l.via, l.herramienta, l.resumen, l.cambios, l.creado, l.deshecho, u.nombre AS usuario "
            "FROM historial_lotes l LEFT JOIN usuarios u ON u.id = l.usuario_id "
            "WHERE l.proyecto_id = $1 AND ($2::text IS NULL OR l.mapa = $2) ORDER BY l.id DESC LIMIT $3", pid, mapa, limite)
    return [{"id": f["id"], "mapa": f["mapa"], "via": f["via"], "herramienta": f["herramienta"], "resumen": f["resumen"],
             "cambios": f["cambios"], "usuario": f["usuario"], "creado": f["creado"].isoformat(),
             "deshecho": f["deshecho"].isoformat() if f["deshecho"] else None} for f in filas]


async def deshacer(pid, lote: int, usuario, ensayo: bool = False) -> dict:
    """Vuelve atrás un lote si cada documento sigue igual que lo dejó; si alguien lo cambió después, no toca nada y lo dice.
    Con `ensayo` (dry_run) hace las mismas comprobaciones sin escribir y devuelve qué pasaría, conflictos incluidos (auditoría 2)."""
    async with db.pool.acquire() as con, con.transaction():
        l = await con.fetchrow("SELECT id, mapa, deshecho FROM historial_lotes WHERE id = $1 AND proyecto_id = $2 FOR UPDATE", int(lote), pid)
        if not l:
            raise error("Ese cambio no está en el historial de este mapa.", "not_found", 404)
        if l["deshecho"]:
            raise error("Ese cambio ya se deshizo.", "failed_precondition", 409)
        filas = await con.fetch("SELECT coleccion, doc_id, antes, despues FROM historial_cambios WHERE lote_id = $1 ORDER BY orden DESC", l["id"])
        tocados = []
        docs = []
        vistos: set = set()
        for f in filas:
            # un documento que el lote cambió varias veces (crear y luego ponerle capa): se compara solo con lo último que dejó; al
            # devolverlo manda el «antes» más viejo (se escriben en orden, del último cambio al primero)
            clave = (f["coleccion"], f["doc_id"])
            if clave in vistos:
                docs.append((f["coleccion"], f["doc_id"], json.loads(f["antes"]) if f["antes"] is not None else None))
                continue
            vistos.add(clave)
            actual = await con.fetchval("SELECT datos FROM documentos WHERE proyecto_id = $1 AND coleccion = $2 AND doc_id = $3",
                                        pid, f["coleccion"], f["doc_id"])
            act = json.loads(actual) if actual is not None else None
            desp = json.loads(f["despues"]) if f["despues"] is not None else None
            if act != desp:
                tocados.append(f["doc_id"])
            docs.append((f["coleccion"], f["doc_id"], json.loads(f["antes"]) if f["antes"] is not None else None))
        if ensayo:
            ids = sorted({d[1] for d in docs})
            return {"dry_run": True, "lote": l["id"], "se_puede": not tocados, "cambiaria": len(ids), "ids": ids[:200],
                    **({"conflictos": tocados, "motivo": "después cambiaron %s: deshaz esos cambios antes, o arréglalo a mano" % ", ".join(tocados[:10])}
                       if tocados else {})}
        if tocados:
            raise error("No se puede deshacer: después cambiaron %s. Deshaz esos cambios antes, o arréglalo a mano." % ", ".join(tocados[:10]),
                        "conflict", 409, cambiados=tocados)
        await _poner_docs(con, pid, docs, usuario["id"])
        await con.execute("UPDATE historial_lotes SET deshecho = now(), deshecho_por = $2 WHERE id = $1", l["id"], usuario["id"])
        await con.execute("DELETE FROM papelera_objetos WHERE lote_id = $1", l["id"])
    return {"deshecho": l["id"], "cambios": len(docs)}


# ───────────── papelera ─────────────

async def papelera(pid, mapa: str | None = None, limite: int = 100) -> list[dict]:
    async with db.pool.acquire() as con:
        await con.execute("DELETE FROM papelera_objetos WHERE borrado < now() - interval '30 days'")
        filas = await con.fetch("SELECT id, mapa, doc_id, datos, borrado FROM papelera_objetos WHERE proyecto_id = $1 AND ($2::text IS NULL OR mapa = $2) "
                                "ORDER BY id DESC LIMIT $3", pid, mapa, max(1, min(500, int(limite or 100))))
    out = []
    for f in filas:
        d = json.loads(f["datos"])
        out.append({"id": f["id"], "mapa": f["mapa"], "objeto": d.get("id_objeto") or f["doc_id"], "tipo": d.get("tipo"),
                    "nombre": (d.get("props") or {}).get("nombre"), "borrado": f["borrado"].isoformat()})
    return out


async def restaurar(pid, ids: list[int], usuario, via: str = "mcp", herramienta: str = "restaurar_papelera") -> dict:
    """Devuelve objetos de la papelera a su mapa (con su id de antes, si sigue libre). Queda como un lote del historial."""
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT id, mapa, doc_id, datos FROM papelera_objetos WHERE proyecto_id = $1 AND id = ANY($2::bigint[])",
                                pid, [int(i) for i in ids])
        ocupados = {r["doc_id"] for r in await con.fetch(
            "SELECT doc_id FROM documentos WHERE proyecto_id = $1 AND coleccion = 'cambios' AND doc_id = ANY($2::text[])", pid, [f["doc_id"] for f in filas])}
    if not filas:
        raise error("No hay nada con esos ids en la papelera.", "not_found", 404)
    libres = [f for f in filas if f["doc_id"] not in ocupados]
    por_mapa: dict[str, list] = {}
    for f in libres:
        por_mapa.setdefault(f["mapa"], []).append(f)
    lotes = []
    for mapa, fs in por_mapa.items():
        cambios = [("cambios", f["doc_id"], None, json.loads(f["datos"])) for f in fs]
        lotes.append(await _escribir(pid, mapa, cambios, usuario["id"], via, herramienta, "restaurar de la papelera"))
        async with db.pool.acquire() as con:
            await con.execute("DELETE FROM papelera_objetos WHERE id = ANY($1::bigint[])", [f["id"] for f in fs])
    return {"restaurados": [json.loads(f["datos"]).get("id_objeto") or f["doc_id"] for f in libres],
            "ocupados": sorted(ocupados), "lotes": lotes}
