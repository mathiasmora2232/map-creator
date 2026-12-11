"""Biblioteca: assets (modelos GLB) que se publican y se añaden a cualquier proyecto, y los mapas publicados (plantillas).

- Assets del sistema: la carpeta api/biblioteca/ (configurable con OO_DIR_BIBLIOTECA). Cada .glb puede llevar un .json con el mismo nombre
  ({nombre, descripcion, categoria, etiquetas, escala, tamano_m}). Al arrancar se sincronizan como públicos (autor_id NULL): para hacer
  crecer la biblioteca basta con añadir archivos y reiniciar.
- Assets de los usuarios: privados al crearlos. Publicar los comparte con las personas que tienen cuenta (todas las rutas piden sesión) y
  guarda una versión fija (asset_versiones). Nada se publica solo; la IA, solo con publicar_assets y el permiso «Publicar» del token (publicar.py).
- Catálogo de cada persona: lo suyo (guardado), los de la base y los de otros que añadió (catalogo_usuario, con la versión que añadió).
  Si el autor publica otra versión se avisa; nunca cambia sola. Despublicar o borrar no rompe nada: los mapas guardan su copia.
- Estados: borrador, guardado, archivado y papelera. Duplicar crea una copia propia con crédito (si la licencia lo permite).
- Añadir un asset a un proyecto copia el archivo al proyecto y crea el documento «assets» que usa el catálogo del editor (Importados).
"""
import asyncio
import json
import re
import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .. import componentes, config, db, modelos, plataforma, publicaciones, texturas
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual

router = APIRouter(prefix="/api/biblioteca", tags=["biblioteca"])
CARPETA = "_biblioteca"
MAX_GLB = 50 * 1024 * 1024
CAMPOS = ("a.id, a.nombre, a.descripcion, a.categoria, a.etiquetas, a.visibilidad, a.tamano_m, a.escala, a.mini, a.bytes, a.usos, a.creado, "
          "a.actualizado, a.autor_id, u.nombre AS autor, (a.piezas IS NOT NULL) AS con_piezas, a.estado, a.subcategoria, a.uso, a.apoyo, a.estilo, "
          "a.materiales, a.licencia, a.version, a.origen_id, a.origen_autor, a.retirado, a.utilizable, a.publicado_en")
ESTADOS = ("borrador", "guardado", "archivado", "papelera")
LICENCIAS = {"cc-by": "Se puede usar y duplicar citando al autor", "cc-by-sa": "Se puede duplicar citando al autor y compartiendo igual",
             "cc0": "Libre, sin condiciones", "sin-copias": "Se puede usar, pero no duplicar"}
APOYOS = ("", "suelo", "pared", "techo", "mesa", "agua")
USOS = ("", "puerta", "ventana", "baranda", "mueble", "decoracion", "iluminacion", "vegetacion", "vehiculo", "estructura", "señal", "equipo", "otro")


def _fila(r, uid=None) -> dict:
    d = dict(r)
    for k, v in list(d.items()):
        if hasattr(v, "isoformat"):
            d[k] = v.isoformat()
        elif isinstance(v, uuid.UUID):
            d[k] = str(v)
    if isinstance(d.get("tamano_m"), str):
        d["tamano_m"] = json.loads(d["tamano_m"])
    if isinstance(d.get("utilizable"), str):
        d["utilizable"] = json.loads(d["utilizable"])
    d["autor"] = d.get("autor") or "Map Creator"
    d["mio"] = uid is not None and d.get("autor_id") == str(uid)
    d["url"] = "/api/biblioteca/assets/%s/archivo" % d["id"]
    if d.get("autor_id") is None:
        d["biblioteca"] = "base"
    elif d["mio"]:
        d["biblioteca"] = "mio"
    else:
        d["biblioteca"] = "comunidad"
    d["publicado"] = d.get("visibilidad") == "publica" and not d.get("retirado")
    if "en_catalogo" in d and d["en_catalogo"] is not None:
        d["hay_version_nueva"] = bool(d["publicado"] and d.get("version", 0) > d["en_catalogo"])
    return d


def _etiquetas(v) -> list[str]:
    if isinstance(v, str):
        v = v.split(",")
    return [str(x).strip()[:30] for x in (v or []) if str(x).strip()][:20]


# Ficha propuesta sin IA: palabras del nombre → categoría, uso y dónde se apoya. La persona (o la IA) puede corregirla.
_REGLAS = [  # (palabras, categoria, subcategoria, uso, apoyo)
    (("puerta", "porton", "portón"), "construccion", "puertas", "puerta", "pared"),
    (("ventana", "ventanal", "claraboya"), "construccion", "ventanas", "ventana", "pared"),
    (("baranda", "barandal", "pasamanos", "valla", "cerca", "reja"), "construccion", "barandas", "baranda", "suelo"),
    (("columna", "viga", "pilar", "escalera", "arco"), "construccion", "estructura", "estructura", "suelo"),
    (("lampara", "lámpara", "foco", "farol", "luz", "aplique"), "iluminacion", "lamparas", "iluminacion", "techo"),
    (("cuadro", "espejo", "reloj", "estante", "repisa", "cartel", "letrero"), "decoracion", "pared", "decoracion", "pared"),
    (("silla", "sillon", "sillón", "sofa", "sofá", "banco", "taburete"), "muebles", "asientos", "mueble", "suelo"),
    (("mesa", "escritorio", "mostrador", "barra"), "muebles", "mesas", "mueble", "suelo"),
    (("cama", "armario", "ropero", "cajonera", "comoda", "cómoda", "librero", "estanteria", "estantería"), "muebles", "almacenaje", "mueble", "suelo"),
    (("taza", "vaso", "botella", "plato", "libro", "florero", "jarron", "jarrón", "teclado", "monitor"), "objetos", "sobremesa", "decoracion", "mesa"),
    (("arbol", "árbol", "planta", "maceta", "arbusto", "flor", "palmera"), "vegetacion", "plantas", "vegetacion", "suelo"),
    (("coche", "auto", "camion", "camión", "moto", "bicicleta", "bus", "furgoneta"), "vehiculos", "", "vehiculo", "suelo"),
    (("barco", "bote", "boya", "muelle"), "vehiculos", "agua", "vehiculo", "agua"),
    (("casa", "caseta", "kiosco", "garita", "cabaña", "edificio", "galpon", "galpón"), "construccion", "edificios", "estructura", "suelo"),
    (("señal", "senal", "semaforo", "semáforo", "poste"), "urbano", "señales", "señal", "suelo"),
]
_MATERIALES = {"madera": "madera", "metal": "metal", "metalico": "metal", "vidrio": "vidrio", "cristal": "vidrio", "plastico": "plástico",
               "tela": "tela", "cuero": "cuero", "piedra": "piedra", "ladrillo": "ladrillo", "ceramica": "cerámica", "hormigon": "hormigón"}


def proponer_ficha(nombre: str, piezas=None, categoria: str = "") -> dict:
    """Categoría, subcategoría, uso, apoyo y materiales deducidos del nombre y de las piezas (nunca «general» si se puede deducir)."""
    t = plataforma._sin_tilde(str(nombre or "")).lower()
    out = {"categoria": categoria if categoria and categoria != "general" else "general", "subcategoria": "", "uso": "", "apoyo": "", "materiales": []}
    for palabras, cat, sub, uso, apoyo in _REGLAS:
        if any(re.search(r"\b%s" % re.escape(plataforma._sin_tilde(w)), t) for w in palabras):
            if out["categoria"] == "general":
                out["categoria"] = cat
            out.update(subcategoria=sub, uso=uso, apoyo=apoyo)
            break
    mats = set()
    for p in piezas or []:
        if not isinstance(p, dict):
            continue
        txt = plataforma._sin_tilde(" ".join(str(p.get(k) or "") for k in ("acabado", "material", "nombre"))).lower()
        tx = p.get("textura") if isinstance(p.get("textura"), dict) else {}
        txt += " " + str(tx.get("preset") or "")
        for k, v in _MATERIALES.items():
            if k in txt:
                mats.add(v)
    out["materiales"] = sorted(mats)[:8]
    if not out["apoyo"] and piezas:
        out["apoyo"] = "suelo"
    return out


def utilizable_limpio(v):
    """None/False/'' = prop; si no, el utilizable limpio (componentes.utilizable) o 400 con el motivo."""
    if v in (None, False, "", "prop"):
        return None
    if isinstance(v, str):
        v = {"clase": v}
    u = componentes.utilizable(v) if isinstance(v, dict) else None
    if u is None:
        raise HTTPException(400, {"error": "Utilizable no válido: la clase tiene que ser una de %s." % ", ".join(componentes.UTILIZABLES), "code": "invalid_argument"})
    return u


def campos_utilizable(u) -> dict:
    """Columnas que acompañan al utilizable: categoría «utilizables» y subcategoría en plural (armas, vehiculos…)."""
    if not u:
        return {"utilizable": None}
    return {"utilizable": json.dumps(u, ensure_ascii=False), "categoria": "utilizables", "subcategoria": componentes.PLURAL.get(u["clase"], u["clase"])}


def ficha_limpia(d: dict) -> dict:
    """Solo los campos válidos de la ficha, recortados."""
    out = {}
    for k, n in (("categoria", 40), ("subcategoria", 40), ("estilo", 40), ("origen_autor", 80)):
        if d.get(k) is not None:
            out[k] = str(d[k]).strip()[:n]
    if d.get("uso") is not None:
        out["uso"] = str(d["uso"]).strip().lower()[:30]
    if d.get("apoyo") is not None and str(d["apoyo"]) in APOYOS:
        out["apoyo"] = str(d["apoyo"])
    if d.get("licencia") is not None and str(d["licencia"]) in LICENCIAS:
        out["licencia"] = str(d["licencia"])
    if d.get("materiales") is not None:
        out["materiales"] = _etiquetas(d["materiales"])[:8]
    if d.get("origen_id"):
        out["origen_id"] = str(d["origen_id"])
    return out


async def separar_barras_guardadas() -> int:
    """Los modelos de piezas guardados antes de separar la barra de vida (informe de Unity, punto 7) la tienen fundida en la malla del
    cuerpo. Se arreglan al arrancar con `modelos.separar_barra_glb` (solo parte los índices: el modelo se ve igual): el archivo de
    trabajo de cada asset que habla de barra de vida y las copias que los proyectos tienen de él (o de cualquier modelo con ese nombre).
    Las versiones publicadas no se tocan: una versión fija nunca cambia. Devuelve cuántos archivos cambió; si ya están, ninguno."""
    async with db.pool.acquire() as con:
        assets = await con.fetch("SELECT id, nombre, archivo, piezas::text AS piezas FROM biblioteca_assets WHERE piezas IS NOT NULL")
        fijos = {r["archivo"] for r in await con.fetch("SELECT archivo FROM asset_versiones")}
        copias = await con.fetch(
            "SELECT d.datos->>'nombre' AS nombre, d.datos->>'biblioteca' AS biblioteca, a.ruta FROM documentos d "
            "JOIN archivos a ON a.proyecto_id = d.proyecto_id AND a.id::text = split_part(d.datos->>'archivo', '/', 2) "
            "WHERE d.coleccion = 'assets' AND d.datos->>'tipo' = 'modelo'")
    con_barra = {str(a["id"]) for a in assets if modelos.es_barra_vida(a["nombre"]) or modelos.es_barra_vida(a["piezas"])}
    rutas = [a["archivo"] for a in assets if str(a["id"]) in con_barra and a["archivo"] not in fijos]
    rutas += [c["ruta"] for c in copias if c["biblioteca"] in con_barra or modelos.es_barra_vida(c["nombre"])]

    def arreglar(rutas_) -> int:
        n = 0
        for rel in dict.fromkeys(rutas_):
            f = config.DIR_ARCHIVOS / rel
            try:
                bruto = f.read_bytes()
            except OSError:
                continue
            if b'"BarraVida"' in bruto:
                continue
            nuevo = modelos.separar_barra_glb(bruto)
            if nuevo:
                tmp = f.with_suffix(".tmp")
                tmp.write_bytes(nuevo)
                tmp.replace(f)
                n += 1
        return n
    return await asyncio.to_thread(arreglar, rutas)


async def sincronizar_sistema() -> int:
    """Carga los .glb de la carpeta de la biblioteca (autor del sistema). Devuelve cuántos hay.
    Cada vez que cambia el archivo de un modelo de sistema queda una versión fija nueva (asset_versiones, archivo propio que no se
    pisa): el catálogo de cada persona y las copias que ya están en los mapas siguen apuntando a la suya hasta que decidan actualizar."""
    origen = Path(config.DIR_BIBLIOTECA)
    if not origen.is_dir():
        return 0
    destino_dir = config.DIR_ARCHIVOS / CARPETA
    destino_dir.mkdir(parents=True, exist_ok=True)
    n = 0
    async with db.pool.acquire() as con:
        for glb in sorted(origen.glob("*.glb")):
            meta = {}
            j = glb.with_suffix(".json")
            if j.is_file():
                try:
                    meta = json.loads(j.read_text(encoding="utf-8"))
                except ValueError:
                    meta = {}
            clave = "sistema/" + glb.name
            rel = "%s/sistema-%s" % (CARPETA, re.sub(r"[^A-Za-z0-9_.\-]", "_", glb.name))
            shutil.copyfile(glb, config.DIR_ARCHIVOS / rel)
            bruto = glb.read_bytes()
            tam = meta.get("tamano_m") or plataforma.tamano_glb(bruto)
            await con.execute(
                "INSERT INTO biblioteca_assets (clave, nombre, descripcion, categoria, etiquetas, visibilidad, tamano_m, escala, archivo, bytes) "
                "VALUES ($1, $2, $3, $4, $5, 'publica', $6, $7, $8, $9) ON CONFLICT (clave) DO UPDATE SET nombre = excluded.nombre, "
                "descripcion = excluded.descripcion, categoria = excluded.categoria, etiquetas = excluded.etiquetas, tamano_m = excluded.tamano_m, "
                "escala = excluded.escala, archivo = excluded.archivo, bytes = excluded.bytes, actualizado = now()",
                clave, str(meta.get("nombre") or glb.stem.replace("_", " "))[:80], str(meta.get("descripcion") or "")[:500],
                str(meta.get("categoria") or "general")[:40], _etiquetas(meta.get("etiquetas")), json.dumps(tam) if tam else None,
                float(meta.get("escala") or 1), rel, len(bruto))
            await _version_sistema(con, clave, bruto)
            n += 1
    return n


async def _version_sistema(con, clave: str, bruto: bytes) -> int:
    """Versión fija de un modelo de sistema si su archivo cambió desde la última (o si nunca tuvo). Devuelve la versión vigente."""
    fila = await con.fetchrow("SELECT id, version FROM biblioteca_assets WHERE clave = $1", clave)
    if not fila:
        return 0
    ultima = await con.fetchval("SELECT archivo FROM asset_versiones WHERE asset_id = $1 AND version = $2", fila["id"], fila["version"])
    if ultima:
        try:
            if (config.DIR_ARCHIVOS / ultima).read_bytes() == bruto:
                return int(fila["version"])
        except OSError:
            pass
    n = int(fila["version"] or 0) + 1
    rel = "%s/versiones/%s-v%d.glb" % (CARPETA, fila["id"], n)
    (config.DIR_ARCHIVOS / CARPETA / "versiones").mkdir(parents=True, exist_ok=True)
    (config.DIR_ARCHIVOS / rel).write_bytes(bruto)
    async with con.transaction():
        await con.execute("INSERT INTO asset_versiones (asset_id, version, nombre, archivo, piezas, mini, tamano_m, bytes) "
                          "SELECT id, $2, nombre, $3, piezas, mini, tamano_m, bytes FROM biblioteca_assets WHERE id = $1", fila["id"], n, rel)
        await con.execute("UPDATE biblioteca_assets SET version = $2 WHERE id = $1", fila["id"], n)
    return n


# ───────────── operaciones (las usan las rutas y el MCP) ─────────────

async def buscar(usuario, texto: str = "", categoria: str = "", solo_mios: bool = False, limite: int = 60, biblioteca: str = "",
                 estado: str = "", uso: str = "", desde: int = 0) -> list[dict]:
    """desde: cuántos saltar (paginado). biblioteca: '' = mi catálogo (base + lo mío guardado + lo que añadí), 'base', 'comunidad' (publicado por todos), 'mio' (todo lo mío,
    filtrable por estado). Lo privado de otros nunca sale."""
    args = [usuario["id"]]
    visible = "(a.autor_id IS NULL OR a.autor_id = $1 OR (a.visibilidad = 'publica' AND NOT a.retirado AND a.estado <> 'papelera') OR c.usuario_id IS NOT NULL)"
    if solo_mios or biblioteca == "mio":
        cond = ["a.autor_id = $1"]
        if estado in ESTADOS:
            args.append(estado)
            cond.append("a.estado = $%d" % len(args))
        elif estado == "publicado":
            cond.append("a.visibilidad = 'publica' AND a.estado <> 'papelera'")
        else:
            cond.append("a.estado <> 'papelera'")
    elif biblioteca == "base":
        cond = ["a.autor_id IS NULL"]
    elif biblioteca == "comunidad":
        cond = ["a.autor_id IS NOT NULL AND a.visibilidad = 'publica' AND NOT a.retirado AND a.estado <> 'papelera'"]
    else:
        cond = ["(a.autor_id IS NULL OR (a.autor_id = $1 AND a.estado = 'guardado') OR c.usuario_id IS NOT NULL)", visible]
    if categoria:
        args.append(categoria)
        cond.append("a.categoria = $%d" % len(args))
    if uso == "utilizables":
        cond.append("a.utilizable IS NOT NULL")
    elif uso == "props":
        cond.append("a.utilizable IS NULL")
    elif uso in componentes.UTILIZABLES:
        args.append(uso)
        cond.append("a.utilizable->>'clase' = $%d" % len(args))
    elif uso:
        args.append(uso)
        cond.append("a.uso = $%d" % len(args))
    for w in str(texto).split()[:6]:
        args.append("%" + w.lower() + "%")
        cond.append("(lower(a.nombre) LIKE $%d OR lower(a.descripcion) LIKE $%d OR lower(array_to_string(a.etiquetas, ' ')) LIKE $%d OR lower(a.subcategoria) LIKE $%d)" % ((len(args),) * 4))
    args.append(max(1, min(200, limite)))
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT %s, c.version AS en_catalogo FROM biblioteca_assets a LEFT JOIN usuarios u ON u.id = a.autor_id "
                                "LEFT JOIN catalogo_usuario c ON c.asset_id = a.id AND c.usuario_id = $1 WHERE %s ORDER BY a.usos DESC, a.creado DESC, a.id LIMIT $%d OFFSET %d"
                                % (CAMPOS, " AND ".join(cond), len(args), max(0, int(desde or 0))), *args)
    return [_fila(f, usuario["id"]) for f in filas]


async def obtener(aid, usuario, para_editar: bool = False) -> dict:
    """Un asset si lo puede ver: suyo, de la base, publicado (sin retirar) o en su catálogo. Si no es suyo y lo tiene en el catálogo, el
    archivo es el de la versión que añadió. Lo demás responde 404, también con un id adivinado."""
    u = parsear_uuid(aid)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT %s, a.archivo, c.version AS en_catalogo, v.archivo AS archivo_version FROM biblioteca_assets a "
                               "LEFT JOIN usuarios u ON u.id = a.autor_id LEFT JOIN catalogo_usuario c ON c.asset_id = a.id AND c.usuario_id = $2 "
                               "LEFT JOIN asset_versiones v ON v.asset_id = a.id AND v.version = COALESCE(c.version, a.version) WHERE a.id = $1"
                               % CAMPOS, u, usuario["id"]) if u else None
    mio = f is not None and f["autor_id"] == usuario["id"]
    publico = f is not None and f["visibilidad"] == "publica" and not f["retirado"] and f["estado"] != "papelera"
    if not f or not (mio or usuario["es_admin"] or f["autor_id"] is None or publico or f["en_catalogo"] is not None):
        raise HTTPException(404, {"error": "Ese asset no existe o no es público.", "code": "not_found"})
    if para_editar and not mio and not usuario["es_admin"]:
        raise HTTPException(403, {"error": "Solo su autor (o el administrador) puede cambiarlo.", "code": "permission_denied"})
    d = _fila(f, usuario["id"])
    d["_archivo"] = f["archivo"] if (mio or f["autor_id"] is None or not f["archivo_version"]) else f["archivo_version"]
    return d


async def crear(usuario, bruto: bytes, nombre: str, descripcion: str = "", categoria: str = "general", etiquetas=None,
                visibilidad: str = "privada", escala: float = 1, mini: str | None = None, piezas: list | None = None, ficha: dict | None = None,
                estado: str = "guardado", utilizable=None) -> dict:
    """Siempre privado: publicar es un paso aparte (publicar()). `visibilidad` queda por compatibilidad y se ignora."""
    if len(bruto) > MAX_GLB:
        raise HTTPException(413, {"error": "El modelo pasa de %d MB." % (MAX_GLB // 1048576), "code": "resource_exhausted"})
    if bruto[:4] != b"glTF":
        raise HTTPException(400, {"error": "Tiene que ser un modelo .glb (glTF binario).", "code": "invalid_argument"})
    nombre = (nombre or "").strip()[:80] or "Modelo"
    aid = uuid.uuid4()
    rel = "%s/%s.glb" % (CARPETA, aid)
    (config.DIR_ARCHIVOS / CARPETA).mkdir(parents=True, exist_ok=True)
    (config.DIR_ARCHIVOS / rel).write_bytes(bruto)
    tam = plataforma.tamano_glb(bruto)
    if mini and (not mini.startswith("data:image/") or len(mini) > 200_000):
        mini = None
    fi = ficha_limpia(dict(proponer_ficha(nombre, piezas, categoria), **{k: v for k, v in (ficha or {}).items() if v not in (None, "")}))
    if categoria and categoria != "general":
        fi["categoria"] = categoria
    ut = campos_utilizable(utilizable_limpio(utilizable))
    if ut["utilizable"]:
        fi["categoria"], fi["subcategoria"] = ut["categoria"], ut["subcategoria"]
    async with db.pool.acquire() as con:
        await con.execute(
            "INSERT INTO biblioteca_assets (id, autor_id, nombre, descripcion, categoria, etiquetas, visibilidad, tamano_m, escala, mini, archivo, bytes, piezas, "
            "subcategoria, uso, apoyo, estilo, materiales, licencia, estado, origen_id, origen_autor) "
            "VALUES ($1, $2, $3, $4, $5, $6, 'privada', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)",
            aid, usuario["id"], nombre, (descripcion or "")[:500], fi.get("categoria") or "general", _etiquetas(etiquetas),
            json.dumps(tam) if tam else None, float(escala or 1), mini, rel, len(bruto), json.dumps(piezas) if piezas else None,
            fi.get("subcategoria", ""), fi.get("uso", ""), fi.get("apoyo", ""), fi.get("estilo", ""), fi.get("materiales", []), fi.get("licencia", "cc-by"),
            estado if estado in ESTADOS else "guardado", parsear_uuid(fi["origen_id"]) if fi.get("origen_id") else None, fi.get("origen_autor", ""))
        if ut["utilizable"]:
            await con.execute("UPDATE biblioteca_assets SET utilizable = $2 WHERE id = $1", aid, ut["utilizable"])
    return await obtener(aid, usuario)


async def cambiar(aid, usuario, cambios: dict) -> dict:
    """Ficha y estado. visibilidad 'publica' / 'privada' pasa por publicar() / despublicar() (versión fija)."""
    a = await obtener(aid, usuario, para_editar=True)
    vis = cambios.get("visibilidad")
    if vis == "publica" and not a["publicado"]:
        await publicar(aid, usuario)
    elif vis == "privada" and a["visibilidad"] == "publica":
        await despublicar(aid, usuario)
    fi = ficha_limpia({k: cambios.get(k) for k in ("subcategoria", "uso", "apoyo", "estilo", "materiales", "licencia") if cambios.get(k) is not None})
    sets, args = [], [parsear_uuid(a["id"])]
    for k, conv in (("nombre", lambda v: str(v).strip()[:80] or a["nombre"]), ("descripcion", lambda v: str(v)[:500]),
                    ("categoria", lambda v: str(v)[:40] or "general"), ("etiquetas", _etiquetas), ("escala", lambda v: float(v) or 1)):
        if cambios.get(k) is not None:
            args.append(conv(cambios[k]))
            sets.append("%s = $%d" % (k, len(args)))
    for k, v in fi.items():
        args.append(v)
        sets.append("%s = $%d" % (k, len(args)))
    if "utilizable" in cambios:
        ut = campos_utilizable(utilizable_limpio(cambios["utilizable"]))
        if not ut["utilizable"] and a.get("categoria") == "utilizables":
            ut.update(categoria="general", subcategoria="")
        for k, v in ut.items():
            if k in ("categoria", "subcategoria") and cambios.get(k) is not None:
                continue
            args.append(v)
            sets.append("%s = $%d" % (k, len(args)))
    est = cambios.get("estado")
    if est in ESTADOS:
        args.append(est)
        sets.append("estado = $%d" % len(args))
        sets.append("papelera_desde = %s" % ("now()" if est == "papelera" else "NULL"))
        if est in ("papelera", "archivado"):
            sets.append("visibilidad = 'privada'")
    if sets:
        async with db.pool.acquire() as con:
            await con.execute("UPDATE biblioteca_assets SET %s, actualizado = now() WHERE id = $1" % ", ".join(sets), *args)
    return await obtener(aid, usuario)


async def publicar(aid, usuario, via: str = "web") -> dict:
    """Guarda una versión fija (copia del archivo) y lo comparte con las personas con cuenta. Si ya estaba publicado, la versión nueva
    pasa a ser la pública (accion «actualizar» en el historial de publicaciones)."""
    a = await obtener(aid, usuario, para_editar=True)
    if a["retirado"] and not usuario["es_admin"]:
        raise HTTPException(403, {"error": "Un administrador retiró este asset; no se puede volver a publicar.", "code": "permission_denied"})
    if a["estado"] in ("papelera", "borrador"):
        raise HTTPException(409, {"error": "Guárdalo (no como borrador ni en la papelera) antes de publicarlo.", "code": "failed_precondition"})
    p = parsear_uuid(a["id"])
    n = int(a.get("version") or 0) + 1
    rel = "%s/versiones/%s-v%d.glb" % (CARPETA, p, n)
    (config.DIR_ARCHIVOS / CARPETA / "versiones").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(config.DIR_ARCHIVOS / a["_archivo"], config.DIR_ARCHIVOS / rel)
    async with db.pool.acquire() as con:
        async with con.transaction():
            await con.execute("INSERT INTO asset_versiones (asset_id, version, nombre, archivo, piezas, mini, tamano_m, bytes) "
                              "SELECT id, $2, nombre, $3, piezas, mini, tamano_m, bytes FROM biblioteca_assets WHERE id = $1", p, n, rel)
            await con.execute("UPDATE biblioteca_assets SET visibilidad = 'publica', version = $2, estado = 'guardado', publicado_en = now(), "
                              "actualizado = now() WHERE id = $1", p, n)
            await publicaciones.apuntar(con, "modelo", p, "actualizar" if a["publicado"] else "publicar", n, usuario["id"], via)
            # sus texturas subidas ya van dentro del .glb: se publican con él para que quien lo duplique pueda seguir editándolo
            pz = await con.fetchval("SELECT piezas FROM biblioteca_assets WHERE id = $1", p)
            tids = [u for u in (texturas.uuid_de(t) for t in texturas.ids_de(json.loads(pz) if isinstance(pz, str) else pz or [])) if u]
            if tids:
                await con.execute("UPDATE texturas SET publicada = true WHERE id = ANY($1::uuid[]) AND autor_id = $2", tids, usuario["id"])
    return await obtener(aid, usuario)


async def despublicar(aid, usuario, via: str = "web") -> dict:
    """Deja de salir en la Comunidad. Quien ya lo añadió a su catálogo conserva su versión; los mapas, su copia."""
    a = await obtener(aid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        await con.execute("UPDATE biblioteca_assets SET visibilidad = 'privada', actualizado = now() WHERE id = $1", parsear_uuid(a["id"]))
        if a["publicado"]:
            await publicaciones.apuntar(con, "modelo", parsear_uuid(a["id"]), "despublicar", a.get("version"), usuario["id"], via)
    return await obtener(aid, usuario)


async def anadir_catalogo(aid, usuario) -> dict:
    a = await obtener(aid, usuario)
    if a["mio"] or a["autor_id"] is None:
        return a
    if not a["publicado"]:
        raise HTTPException(409, {"error": "Ese asset ya no está publicado.", "code": "failed_precondition"})
    async with db.pool.acquire() as con:
        await con.execute("INSERT INTO catalogo_usuario (usuario_id, asset_id, version) VALUES ($1, $2, $3) "
                          "ON CONFLICT (usuario_id, asset_id) DO UPDATE SET version = excluded.version, anadido = now()",
                          usuario["id"], parsear_uuid(a["id"]), int(a["version"]))
    return await obtener(aid, usuario)


async def quitar_catalogo(aid, usuario) -> None:
    u = parsear_uuid(aid)
    async with db.pool.acquire() as con:
        await con.execute("DELETE FROM catalogo_usuario WHERE usuario_id = $1 AND asset_id = $2", usuario["id"], u)


async def duplicar(aid, usuario, nombre: str | None = None) -> dict:
    """Copia propia y privada. De otra persona solo si su licencia lo permite, y con crédito al autor."""
    a = await obtener(aid, usuario)
    if not a["mio"] and a["autor_id"] is not None and a["licencia"] == "sin-copias" and not usuario["es_admin"]:
        raise HTTPException(403, {"error": "Su autor no permite duplicarlo (licencia «sin copias»). Puedes usarlo tal cual.", "code": "permission_denied"})
    u = parsear_uuid(a["id"])
    async with db.pool.acquire() as con:
        piezas = await con.fetchval("SELECT COALESCE(v.piezas, a.piezas) FROM biblioteca_assets a LEFT JOIN asset_versiones v ON v.asset_id = a.id "
                                    "AND v.archivo = $2 WHERE a.id = $1", u, a["_archivo"])
    bruto = (config.DIR_ARCHIVOS / a["_archivo"]).read_bytes()
    credito = {} if a["mio"] else {"origen_id": a["id"], "origen_autor": a["autor"]}
    ficha = {k: a.get(k) for k in ("subcategoria", "uso", "apoyo", "estilo", "materiales", "licencia")}
    ficha.update(credito)
    return await crear(usuario, bruto, (nombre or ("Copia de " + a["nombre"]))[:80], a["descripcion"], a["categoria"], a["etiquetas"], "privada",
                       a["escala"], a.get("mini"), json.loads(piezas) if isinstance(piezas, str) else piezas, ficha, utilizable=a.get("utilizable"))


async def historial(aid, usuario) -> list[dict]:
    a = await obtener(aid, usuario)
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT version, nombre, bytes, creado FROM asset_versiones WHERE asset_id = $1 ORDER BY version DESC", parsear_uuid(a["id"]))
    if not a["mio"] and not usuario["es_admin"]:
        filas = [f for f in filas if f["version"] <= max(int(a["version"]), int(a.get("en_catalogo") or 0))]
    return [{"version": f["version"], "nombre": f["nombre"], "bytes": f["bytes"], "creado": f["creado"].isoformat()} for f in filas]


async def borrar_asset(aid, usuario, definitivo: bool = False) -> None:
    """Primero a la papelera (se puede restaurar). Borrar del todo solo desde la papelera; las versiones publicadas que alguien añadió a su
    catálogo se quedan hasta que nadie las use."""
    a = await obtener(aid, usuario, para_editar=True)
    if not definitivo or a["estado"] != "papelera":
        await cambiar(aid, usuario, {"estado": "papelera"})
        return
    p = parsear_uuid(a["id"])
    async with db.pool.acquire() as con:
        usado = await con.fetchval("SELECT count(*) FROM catalogo_usuario WHERE asset_id = $1", p)
        if usado:
            await con.execute("UPDATE biblioteca_assets SET visibilidad = 'privada', estado = 'papelera', retirado = retirado WHERE id = $1", p)
            raise HTTPException(409, {"error": "Hay %d personas que lo tienen en su catálogo: queda en la papelera, oculto, para no romperles nada." % usado,
                                      "code": "failed_precondition"})
        rutas = [r["archivo"] for r in await con.fetch("SELECT archivo FROM asset_versiones WHERE asset_id = $1", p)]
        await con.execute("DELETE FROM biblioteca_assets WHERE id = $1", p)
    for rel in set(rutas + [a["_archivo"]]):
        if not rel.startswith(CARPETA + "/sistema-"):
            (config.DIR_ARCHIVOS / rel).unlink(missing_ok=True)


async def a_proyecto(aid, pid: str, usuario) -> dict:
    """Copia el asset al proyecto y crea su documento «assets» (catálogo del editor → Importados → Biblioteca)."""
    await exigir_rol(pid, usuario, escritura=True)
    a = await obtener(aid, usuario)
    p = parsear_uuid(pid)
    fid = uuid.uuid4()
    rel = "%s/%s.glb" % (p, fid)
    destino = config.DIR_ARCHIVOS / rel
    destino.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(config.DIR_ARCHIVOS / a["_archivo"], destino)
    nombre_arch = re.sub(r"[^A-Za-z0-9_.\-]", "_", a["nombre"])[:70] + ".glb"
    async with db.pool.acquire() as con:
        await con.execute("INSERT INTO archivos (id, proyecto_id, tipo, nombre, content_type, tamano, ruta, subido_por) VALUES ($1, $2, 'asset', $3, 'model/gltf-binary', $4, $5, $6)",
                          fid, p, nombre_arch, a["bytes"], rel, usuario["id"])
        await con.execute("UPDATE biblioteca_assets SET usos = usos + 1 WHERE id = $1", parsear_uuid(a["id"]))
    doc_id = "as-" + uuid.uuid4().hex[:12]
    ident = "%s/%s" % (p, fid)
    doc = {"tipo": "modelo", "nombre": a["nombre"], "archivo": ident, "url": "/_blob/" + ident, "d0": a.get("tamano_m") or [1, 1, 1],
           "mini": a.get("mini") or "", "mallas": 0, "categoria": "biblioteca", "categoriaNombre": "Biblioteca", "escala": a.get("escala") or 1,
           "etiquetas": " ".join(a.get("etiquetas") or []), "archivoOriginal": nombre_arch, "bytes": a["bytes"], "creado": plataforma.ahora_iso(),
           "biblioteca": a["id"]}
    if a.get("utilizable"):
        doc["utilizable"] = a["utilizable"]
    await plataforma.escribir(p, {"assets": [(doc_id, doc)]}, usuario["id"])
    return {"asset_proyecto": doc_id, "tipo_para_colocar": "modelo:" + doc_id, "nombre": a["nombre"]}


async def desde_proyecto(pid: str, asset_doc: str, usuario, visibilidad: str = "publica", nombre: str | None = None,
                         descripcion: str = "", categoria: str = "general", etiquetas=None) -> dict:
    """Publica en la biblioteca un modelo importado en un proyecto."""
    await exigir_rol(pid, usuario, escritura=True)
    p = parsear_uuid(pid)
    async with db.pool.acquire() as con:
        docs = await plataforma.leer_col(con, p, "assets")
        d = docs.get(asset_doc)
        if not d or d.get("tipo") != "modelo":
            raise HTTPException(404, {"error": "Ese modelo no está en el proyecto.", "code": "not_found"})
        aid = str(d.get("archivo", "")).split("/")[-1]
        f = await con.fetchrow("SELECT ruta FROM archivos WHERE proyecto_id = $1 AND id = $2", p, parsear_uuid(aid))
    if not f or not (config.DIR_ARCHIVOS / f["ruta"]).is_file():
        raise HTTPException(404, {"error": "No encuentro el archivo del modelo.", "code": "not_found"})
    bruto = (config.DIR_ARCHIVOS / f["ruta"]).read_bytes()
    a = await crear(usuario, bruto, nombre or d.get("nombre") or "Modelo", descripcion, categoria, etiquetas or d.get("etiquetas"),
                    visibilidad, d.get("escala") or 1, d.get("mini"))
    if d.get("d0"):
        async with db.pool.acquire() as con:
            await con.execute("UPDATE biblioteca_assets SET tamano_m = $2 WHERE id = $1", parsear_uuid(a["id"]), json.dumps(d["d0"]))
    return await obtener(a["id"], usuario)


async def texturas_propias(piezas, usuario) -> dict:
    """Imágenes de las texturas subidas que usan las piezas y que esta persona puede usar (suyas o ya publicadas con un asset).
    Las que no puede usar se quedan fuera: la pieza sale con su color."""
    ids = [u for u in (texturas.uuid_de(t) for t in texturas.ids_de(piezas)) if u]
    if not ids:
        return {}
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT id, archivo, archivo_normal, color_medio FROM texturas WHERE id = ANY($1::uuid[]) AND (autor_id = $2 OR publicada)",
                                ids, usuario["id"])
    out = {}
    for f in filas:
        try:
            out["u:%s" % f["id"]] = {"color": (config.DIR_ARCHIVOS / f["archivo"]).read_bytes(), "medio": f["color_medio"], "rugosidad": 0.8,
                                     "normal": (config.DIR_ARCHIVOS / f["archivo_normal"]).read_bytes() if f["archivo_normal"] else None}
        except OSError:
            continue
    return out


async def _generar(piezas, nombre: str, estilo: str | None = None, detalle: str | None = None, usuario=None):
    """estilo None = lo diseñó una persona: no se le cambia nada. En un hilo: dibujar la miniatura tarda cerca de un segundo."""
    try:
        if estilo or detalle:
            piezas = modelos.aplicar_estilo(piezas, estilo or "caricatura", detalle)
        propias = await texturas_propias(piezas, usuario) if usuario else {}
        return await asyncio.to_thread(modelos.generar, piezas, nombre or "Modelo", estilo is not None, propias)
    except modelos.ErrorModelo as e:
        raise HTTPException(400, {"error": str(e), "code": "invalid_argument"})


MAX_HISTORIAL = 50   # entradas por asset; las más viejas se borran


async def _apuntar(aid, nombre: str, piezas, mini, tam, origen: str, nota: str = "") -> int:
    """Añade el estado recién guardado al historial del asset. Devuelve su número."""
    p = parsear_uuid(aid)
    async with db.pool.acquire() as con:
        async with con.transaction():
            await con.execute("SELECT pg_advisory_xact_lock(hashtext($1::text))", str(p))   # dos guardados a la vez no repiten número
            n = await con.fetchval("SELECT COALESCE(max(n), 0) + 1 FROM asset_historial WHERE asset_id = $1", p)
            await con.execute("INSERT INTO asset_historial (asset_id, n, nombre, piezas, mini, tamano_m, origen, nota) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                              p, n, nombre, json.dumps(piezas), mini, json.dumps(tam) if tam else None, origen, (nota or "")[:200])
            await con.execute("DELETE FROM asset_historial WHERE asset_id = $1 AND n <= $2", p, n - MAX_HISTORIAL)
    return n


async def historial_trabajo(aid, usuario) -> list[dict]:
    """Los guardados de un asset tuyo, del más nuevo al más viejo. El primero es como está ahora."""
    a = await obtener(aid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT n, nombre, mini, tamano_m, origen, nota, creado, jsonb_array_length(piezas) AS n_piezas FROM asset_historial "
                                "WHERE asset_id = $1 ORDER BY n DESC", parsear_uuid(a["id"]))
    return [{"version": f["n"], "nombre": f["nombre"], "mini": f["mini"], "tamano_m": json.loads(f["tamano_m"]) if f["tamano_m"] else None,
             "origen": f["origen"], "nota": f["nota"], "piezas": f["n_piezas"], "creado": f["creado"].isoformat(), "actual": i == 0}
            for i, f in enumerate(filas)]


async def volver_a(aid, version: int, usuario, origen: str = "volver") -> dict:
    """Deja el asset como estaba en esa entrada del historial. No borra nada: se apunta como un guardado más."""
    a = await obtener(aid, usuario, para_editar=True)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT nombre, piezas FROM asset_historial WHERE asset_id = $1 AND n = $2", parsear_uuid(a["id"]), int(version))
    if not f:
        raise HTTPException(404, {"error": "Esa versión no está en el historial.", "code": "not_found"})
    piezas = json.loads(f["piezas"]) if isinstance(f["piezas"], str) else f["piezas"]
    return await actualizar_modelo(aid, usuario, piezas, f["nombre"], origen=origen, nota="Vuelta a la versión %d" % int(version))


async def crear_modelo(usuario, nombre: str, piezas, descripcion: str = "", categoria: str = "general", etiquetas=None,
                       visibilidad: str = "privada", proyecto: str | None = None, estilo: str | None = None, detalle: str | None = None,
                       ficha: dict | None = None, estado: str = "guardado", origen: str = "creador", nota: str = "", utilizable=None) -> dict:
    """Modelo hecho con piezas simples (ver modelos.py) → asset de la biblioteca; con proyecto, además lo añade a ese proyecto."""
    if proyecto:
        await exigir_rol(proyecto, usuario, escritura=True)
    bruto, mini, resumen = await _generar(piezas, nombre, estilo, detalle, usuario)
    etq = _etiquetas(etiquetas) + ["piezas"]
    pj = resumen.pop("piezas_json")
    a = _publico(await crear(usuario, bruto, nombre, descripcion, categoria, etq, "privada", 1, mini, pj, ficha, estado, utilizable=utilizable))
    await _apuntar(a["id"], a["nombre"], pj, mini, a.get("tamano_m"), origen, nota or "Creado")
    r = {"asset": a, "resumen": resumen, "piezas": pj, "version": 1}
    if proyecto:
        r["proyecto"] = await a_proyecto(a["id"], proyecto, usuario)
    return r


async def actualizar_modelo(aid, usuario, piezas, nombre: str | None = None, descripcion: str | None = None,
                            categoria: str | None = None, proyecto: str | None = None, origen: str = "creador", nota: str = "") -> dict:
    """Vuelve a generar un modelo con piezas (solo su autor) y apunta el guardado en su historial. Los proyectos que ya lo tenían guardan su copia: con proyecto, se añade
    la versión nueva a ese proyecto."""
    a = await obtener(aid, usuario, para_editar=True)
    if not a.get("con_piezas"):
        raise HTTPException(409, {"error": "Este modelo se subió como archivo .glb: no se puede cambiar con piezas.", "code": "failed_precondition"})
    if proyecto:
        await exigir_rol(proyecto, usuario, escritura=True)
    nombre = (nombre or "").strip()[:80] or a["nombre"]
    bruto, mini, resumen = await _generar(piezas, nombre, usuario=usuario)
    p = parsear_uuid(a["id"])
    async with db.pool.acquire() as con:   # una versión publicada nunca cambia: si usa este archivo, el nuevo va a otro
        compartido = await con.fetchval("SELECT count(*) FROM asset_versiones WHERE asset_id = $1 AND archivo = $2", p, a["_archivo"])
    rel = "%s/%s-%s.glb" % (CARPETA, p, uuid.uuid4().hex[:8]) if compartido else a["_archivo"]
    (config.DIR_ARCHIVOS / rel).write_bytes(bruto)
    tam = plataforma.tamano_glb(bruto)
    pj = resumen.pop("piezas_json")
    async with db.pool.acquire() as con:
        await con.execute(
            "UPDATE biblioteca_assets SET nombre = $2, descripcion = $3, categoria = $4, tamano_m = $5, mini = $6, bytes = $7, piezas = $8, "
            "archivo = $9, actualizado = now() WHERE id = $1",
            p, nombre, (a["descripcion"] if descripcion is None else descripcion)[:500],
            ((a["categoria"] if categoria is None else categoria) or "general")[:40], json.dumps(tam) if tam else None, mini, len(bruto),
            json.dumps(pj), rel)
    n = await _apuntar(a["id"], nombre, pj, mini, tam, origen, nota)
    r = {"asset": _publico(await obtener(aid, usuario)), "resumen": resumen, "piezas": pj, "version": n}
    if proyecto:
        r["proyecto"] = await a_proyecto(a["id"], proyecto, usuario)
    return r


async def piezas_de(aid, usuario) -> dict:
    """Las piezas de un modelo (suyo o público) para abrirlo en el creador de assets."""
    a = await obtener(aid, usuario)
    async with db.pool.acquire() as con:
        p = await con.fetchval("SELECT COALESCE(v.piezas, a.piezas) FROM biblioteca_assets a LEFT JOIN asset_versiones v ON v.asset_id = a.id "
                               "AND v.archivo = $2 WHERE a.id = $1", parsear_uuid(a["id"]), a["_archivo"])
    if p is None:
        raise HTTPException(409, {"error": "Este modelo no se hizo con piezas: no se puede abrir en el creador.", "code": "failed_precondition"})
    return {"id": a["id"], "nombre": a["nombre"], "descripcion": a["descripcion"], "categoria": a["categoria"],
            "visibilidad": a["visibilidad"], "mio": a["mio"], "piezas": json.loads(p) if isinstance(p, str) else p}


# ───────────── rutas REST ─────────────

class CambioAsset(BaseModel):
    nombre: str | None = Field(default=None, max_length=80)
    descripcion: str | None = Field(default=None, max_length=500)
    categoria: str | None = Field(default=None, max_length=40)
    etiquetas: list[str] | str | None = None
    visibilidad: str | None = Field(default=None, pattern="^(privada|publica)$")
    escala: float | None = None
    subcategoria: str | None = Field(default=None, max_length=40)
    uso: str | None = Field(default=None, max_length=30)
    apoyo: str | None = Field(default=None, max_length=10)
    estilo: str | None = Field(default=None, max_length=40)
    materiales: list[str] | str | None = None
    licencia: str | None = Field(default=None, pattern="^(cc-by|cc-by-sa|cc0|sin-copias)$")
    estado: str | None = Field(default=None, pattern="^(borrador|guardado|archivado|papelera)$")
    utilizable: dict | str | bool | None = None   # null/false = prop; {clase, ...} (api/app/componentes.py)


class Ficha(BaseModel):
    subcategoria: str | None = Field(default=None, max_length=40)
    uso: str | None = Field(default=None, max_length=30)
    apoyo: str | None = Field(default=None, max_length=10)
    estilo: str | None = Field(default=None, max_length=40)
    materiales: list[str] | str | None = None
    licencia: str | None = Field(default=None, pattern="^(cc-by|cc-by-sa|cc0|sin-copias)$")


class Propuesta(BaseModel):
    nombre: str = Field(default="", max_length=80)
    piezas: list[dict] = []


class Duplicar(BaseModel):
    nombre: str | None = Field(default=None, max_length=80)


class Reporte(BaseModel):
    tipo: str = Field(pattern="^(asset|mapa)$")
    id: str
    motivo: str = Field(min_length=1, max_length=500)


class AProyecto(BaseModel):
    proyecto: str


class DesdeProyecto(BaseModel):
    proyecto: str
    asset: str
    nombre: str | None = Field(default=None, max_length=80)
    descripcion: str = Field(default="", max_length=500)
    categoria: str = Field(default="general", max_length=40)
    visibilidad: str = Field(default="publica", pattern="^(privada|publica)$")


class NuevoModelo(BaseModel):
    nombre: str = Field(min_length=1, max_length=80)
    piezas: list[dict]
    descripcion: str = Field(default="", max_length=500)
    categoria: str = Field(default="general", max_length=40)
    etiquetas: list[str] | str | None = None
    visibilidad: str = Field(default="privada", pattern="^(privada|publica)$")
    proyecto: str | None = None
    estilo: str | None = Field(default=None, pattern="^(realista|caricatura)$")
    detalle: str | None = Field(default=None, pattern="^(basico|medio|alto)$")
    ficha: Ficha | None = None
    borrador: bool = False
    utilizable: dict | str | None = None


class CambioModelo(BaseModel):
    piezas: list[dict]
    nombre: str | None = Field(default=None, max_length=80)
    descripcion: str | None = Field(default=None, max_length=500)
    categoria: str | None = Field(default=None, max_length=40)
    proyecto: str | None = None


class VistaModelo(BaseModel):
    piezas: list[dict]
    nombre: str = Field(default="Modelo", max_length=80)
    estilo: str | None = Field(default=None, pattern="^(realista|caricatura)$")
    detalle: str | None = Field(default=None, pattern="^(basico|medio|alto)$")


def _publico(a: dict) -> dict:
    return {k: v for k, v in a.items() if not k.startswith("_")}


@router.get("/assets")
async def listar(q: str = "", categoria: str = "", mios: bool = False, limite: int = Query(60, ge=1, le=200),
                 biblioteca: str = Query("", pattern="^(|base|comunidad|mio)$"), estado: str = "", uso: str = "", usuario=Depends(usuario_actual)):
    """Sin biblioteca: mi catálogo (lo que sale al construir). base / comunidad / mio: las pestañas de la biblioteca."""
    return await buscar(usuario, q, categoria, mios, limite, biblioteca, estado, uso)


# ───────────── texturas (base y subidas) ─────────────

@router.get("/texturas")
async def listar_texturas(usuario=Depends(usuario_actual)):
    """Las de la base y las tuyas. Las imágenes piden sesión, como todo en la biblioteca."""
    out = [{"id": k, "nombre": v["nombre"], "base": True, "color_medio": v["color_medio"], "escala": v["escala"],
            "color": "/api/biblioteca/texturas/%s/color.jpg" % k} for k, v in texturas.base().items()]
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT id, nombre, color_medio, ancho, alto, bytes, publicada FROM texturas WHERE autor_id = $1 ORDER BY creado DESC",
                                usuario["id"])
    for f in filas:
        tid = "u:%s" % f["id"]
        out.append({"id": tid, "nombre": f["nombre"], "base": False, "mia": True, "color_medio": f["color_medio"], "escala": 1,
                    "ancho": f["ancho"], "alto": f["alto"], "bytes": f["bytes"], "publicada": f["publicada"],
                    "color": "/api/biblioteca/texturas/%s/color.jpg" % tid})
    return out


@router.get("/texturas/{tid}/{tipo}.jpg")
async def imagen_textura(tid: str, tipo: str, usuario=Depends(usuario_actual)):
    if tipo not in ("color", "normal"):
        raise HTTPException(404, {"error": "No existe.", "code": "not_found"})
    cab = {"Cache-Control": "private, max-age=86400"}
    if texturas.es_base(tid):
        c, n = texturas.archivos_base(tid)
        ruta = c if tipo == "color" else n
        if ruta is None:
            raise HTTPException(404, {"error": "Esta textura no tiene relieve.", "code": "not_found"})
        return FileResponse(ruta, media_type="image/jpeg", headers=cab)
    u = texturas.uuid_de(tid)
    if not u:
        raise HTTPException(404, {"error": "No existe esa textura.", "code": "not_found"})
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT archivo, archivo_normal FROM texturas WHERE id = $1 AND (autor_id = $2 OR publicada)", parsear_uuid(u), usuario["id"])
    rel = f and (f["archivo"] if tipo == "color" else f["archivo_normal"])
    if not rel or not (config.DIR_ARCHIVOS / rel).exists():
        raise HTTPException(404, {"error": "No existe esa textura.", "code": "not_found"})
    return FileResponse(config.DIR_ARCHIVOS / rel, media_type="image/jpeg", headers=cab)


@router.post("/texturas", status_code=201)
async def subir_textura(request: Request, usuario=Depends(usuario_actual)):
    """Sube una imagen propia (cuerpo = la imagen; nombre en X-Nombre). Se comprueba, se recomprime sin metadatos y queda privada."""
    datos = b""
    async for trozo in request.stream():
        datos += trozo
        if len(datos) > texturas.MAX_SUBIDA:
            raise HTTPException(413, {"error": "La imagen pesa más de %d MB." % (texturas.MAX_SUBIDA // 1024 // 1024), "code": "too_large"})
    from urllib.parse import unquote
    return await crear_textura(usuario, datos, unquote(request.headers.get("x-nombre") or ""))


async def crear_textura(usuario, datos: bytes, nombre: str) -> dict:
    """Textura propia a partir de una imagen (también la usan los adjuntos del chat: «guardar como textura»)."""
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM texturas WHERE autor_id = $1", usuario["id"])
    if n >= texturas.MAX_POR_PERSONA:
        raise HTTPException(409, {"error": "Tienes %d texturas, el máximo: borra alguna que no uses." % n, "code": "resource_exhausted"})
    try:
        color, normal, ancho, alto = await asyncio.to_thread(texturas.procesar, datos)
    except texturas.ErrorTextura as e:
        raise HTTPException(400, {"error": str(e), "code": "invalid_argument"})
    nombre = re.sub(r"\.(jpe?g|png|webp)$", "", nombre or "", flags=re.I).strip()[:80] or "Mi textura"
    tid = uuid.uuid4()
    carpeta = config.DIR_ARCHIVOS / CARPETA / "texturas"
    carpeta.mkdir(parents=True, exist_ok=True)
    rc, rn = "%s/texturas/%s_color.jpg" % (CARPETA, tid), "%s/texturas/%s_normal.jpg" % (CARPETA, tid)
    (config.DIR_ARCHIVOS / rc).write_bytes(color)
    (config.DIR_ARCHIVOS / rn).write_bytes(normal)
    medio = await asyncio.to_thread(texturas.color_medio, color)
    async with db.pool.acquire() as con:
        await con.execute("INSERT INTO texturas (id, autor_id, nombre, archivo, archivo_normal, ancho, alto, bytes, color_medio) "
                          "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", tid, usuario["id"], nombre, rc, rn, ancho, alto, len(color) + len(normal), medio)
    return {"id": "u:%s" % tid, "nombre": nombre, "base": False, "mia": True, "color_medio": medio, "escala": 1, "ancho": ancho, "alto": alto,
            "bytes": len(color) + len(normal), "publicada": False, "color": "/api/biblioteca/texturas/u:%s/color.jpg" % tid}


@router.delete("/texturas/{tid}")
async def borrar_textura(tid: str, usuario=Depends(usuario_actual)):
    """Borra una textura tuya que no esté publicada. Los modelos que la usaban la llevan dentro de su .glb; al volver a editarlos, esas
    piezas quedan con su color."""
    u = texturas.uuid_de(tid)
    async with db.pool.acquire() as con:
        f = u and await con.fetchrow("SELECT archivo, archivo_normal, publicada FROM texturas WHERE id = $1 AND autor_id = $2", parsear_uuid(u), usuario["id"])
        if not f:
            raise HTTPException(404, {"error": "No existe esa textura.", "code": "not_found"})
        if f["publicada"]:
            raise HTTPException(409, {"error": "Va con un asset publicado: otras personas la usan. No se puede borrar.", "code": "failed_precondition"})
        await con.execute("DELETE FROM texturas WHERE id = $1", parsear_uuid(u))
    for rel in (f["archivo"], f["archivo_normal"]):
        if rel:
            (config.DIR_ARCHIVOS / rel).unlink(missing_ok=True)
    return {"ok": True}


@router.get("/opciones")
async def opciones(usuario=Depends(usuario_actual)):
    """Listas para la ficha: usos, apoyos y licencias."""
    return {"usos": [u for u in USOS if u], "apoyos": [a for a in APOYOS if a], "licencias": LICENCIAS, "estados": list(ESTADOS),
            "utilizables": {k: v["nombre"] for k, v in componentes.TABLA["utilizables"].items()}}


@router.post("/ficha-propuesta")
async def ficha_propuesta(d: Propuesta, usuario=Depends(usuario_actual)):
    return proponer_ficha(d.nombre, d.piezas)


@router.post("/assets/{aid}/publicar")
async def ruta_publicar(aid: str, usuario=Depends(usuario_actual)):
    return _publico(await publicar(aid, usuario))


@router.post("/assets/{aid}/despublicar")
async def ruta_despublicar(aid: str, usuario=Depends(usuario_actual)):
    return _publico(await despublicar(aid, usuario))


@router.post("/assets/{aid}/duplicar")
async def ruta_duplicar(aid: str, d: Duplicar, usuario=Depends(usuario_actual)):
    return _publico(await duplicar(aid, usuario, d.nombre))


@router.get("/assets/{aid}/historial")
async def ruta_historial(aid: str, usuario=Depends(usuario_actual)):
    return await historial(aid, usuario)


@router.post("/catalogo/{aid}")
async def ruta_anadir_catalogo(aid: str, usuario=Depends(usuario_actual)):
    """Añade a mi catálogo la versión publicada ahora (también sirve para pasar a la versión nueva)."""
    return _publico(await anadir_catalogo(aid, usuario))


@router.delete("/catalogo/{aid}")
async def ruta_quitar_catalogo(aid: str, usuario=Depends(usuario_actual)):
    await quitar_catalogo(aid, usuario)
    return {"ok": True}


@router.post("/reportes", status_code=201)
async def reportar(d: Reporte, usuario=Depends(usuario_actual)):
    """Cualquiera con cuenta reporta un asset o un mapa publicado; lo revisa un administrador."""
    oid = parsear_uuid(d.id.removeprefix("u:"))
    if not oid:
        raise HTTPException(404, {"error": "No existe.", "code": "not_found"})
    async with db.pool.acquire() as con:
        tabla = "biblioteca_assets" if d.tipo == "asset" else "plantillas"
        ok = await con.fetchval("SELECT 1 FROM %s WHERE id = $1 AND visibilidad = 'publica'" % tabla, oid)
        if not ok:
            raise HTTPException(404, {"error": "Solo se puede reportar lo publicado.", "code": "not_found"})
        rid = await con.fetchval("INSERT INTO reportes (tipo, objeto_id, usuario_id, motivo) VALUES ($1, $2, $3, $4) RETURNING id", d.tipo, oid, usuario["id"], d.motivo.strip())
    return {"id": str(rid)}


def _admin(usuario):
    if not usuario["es_admin"]:
        raise HTTPException(403, {"error": "Solo un administrador.", "code": "permission_denied"})


@router.get("/reportes")
async def ver_reportes(usuario=Depends(usuario_actual)):
    _admin(usuario)
    async with db.pool.acquire() as con:
        filas = await con.fetch(
            "SELECT r.id, r.tipo, r.objeto_id, r.motivo, r.creado, u.nombre AS quien, COALESCE(a.nombre, t.nombre) AS nombre "
            "FROM reportes r JOIN usuarios u ON u.id = r.usuario_id LEFT JOIN biblioteca_assets a ON r.tipo = 'asset' AND a.id = r.objeto_id "
            "LEFT JOIN plantillas t ON r.tipo = 'mapa' AND t.id = r.objeto_id WHERE r.resuelto IS NULL ORDER BY r.creado DESC LIMIT 200")
    return [{"id": str(f["id"]), "tipo": f["tipo"], "objeto": str(f["objeto_id"]), "nombre": f["nombre"] or "(ya no existe)", "motivo": f["motivo"],
             "quien": f["quien"], "creado": f["creado"].isoformat()} for f in filas]


@router.post("/reportes/{rid}/{accion}")
async def resolver_reporte(rid: str, accion: str, usuario=Depends(usuario_actual)):
    """accion: retirar (deja de estar publicado y no se puede volver a publicar) o descartar."""
    _admin(usuario)
    if accion not in ("retirar", "descartar"):
        raise HTTPException(404, {"error": "Acción desconocida.", "code": "not_found"})
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT tipo, objeto_id FROM reportes WHERE id = $1", parsear_uuid(rid))
        if not f:
            raise HTTPException(404, {"error": "No existe.", "code": "not_found"})
        async with con.transaction():
            if accion == "retirar":
                tabla = "biblioteca_assets" if f["tipo"] == "asset" else "plantillas"
                await con.execute("UPDATE %s SET visibilidad = 'privada', retirado = true WHERE id = $1" % tabla, f["objeto_id"])
            await con.execute("UPDATE reportes SET resuelto = now(), resolucion = $3 WHERE tipo = $1 AND objeto_id = $2 AND resuelto IS NULL",
                              f["tipo"], f["objeto_id"], "retirado" if accion == "retirar" else "descartado")
    return {"ok": True}


@router.post("/assets")
async def subir(request: Request, usuario=Depends(usuario_actual)):
    """Cuerpo: el .glb en bruto. Metadatos en la query: nombre, descripcion, categoria, etiquetas (coma), visibilidad."""
    if int(request.headers.get("content-length") or 0) > MAX_GLB:
        raise HTTPException(413, {"error": "El modelo pasa de %d MB." % (MAX_GLB // 1048576), "code": "resource_exhausted"})
    bruto = await request.body()
    q = request.query_params
    a = await crear(usuario, bruto, q.get("nombre", ""), q.get("descripcion", ""), q.get("categoria", "general"), q.get("etiquetas", ""), q.get("visibilidad", "privada"))
    return _publico(a)


@router.post("/modelos")
async def nuevo_modelo(datos: NuevoModelo, usuario=Depends(usuario_actual)):
    """Crea un modelo con piezas. Ver app/modelos.py."""
    if datos.visibilidad == "publica":
        raise HTTPException(400, {"error": "Guárdalo primero y luego usa Publicar (muestra antes cómo lo verán los demás).", "code": "invalid_argument"})
    return await crear_modelo(usuario, datos.nombre, datos.piezas, datos.descripcion, datos.categoria, datos.etiquetas, "privada", datos.proyecto,
                              datos.estilo, datos.detalle, datos.ficha.model_dump() if datos.ficha else None, "borrador" if datos.borrador else "guardado",
                              utilizable=datos.utilizable)


@router.post("/modelos/validar")
async def validar_modelo(d: VistaModelo, usuario=Depends(usuario_actual)):
    """Comprueba unas piezas sin guardar nada y las devuelve limpias (las usa el chat del creador)."""
    try:
        return await asyncio.to_thread(modelos.preparar, d.piezas, d.nombre, d.estilo, d.detalle)
    except modelos.ErrorModelo as e:
        raise HTTPException(400, {"error": str(e), "code": "invalid_argument"})


@router.post("/modelos/glb")
async def modelo_glb(datos: VistaModelo, usuario=Depends(usuario_actual)):
    """El .glb de unas piezas sin guardarlo (Descargar del creador de assets)."""
    bruto, _mini, _r = await _generar(datos.piezas, datos.nombre, usuario=usuario)
    nombre = re.sub(r"[^A-Za-z0-9_.\-]", "_", datos.nombre)[:70] or "modelo"
    return Response(bruto, media_type="model/gltf-binary", headers={"Content-Disposition": 'attachment; filename="%s.glb"' % nombre})


@router.put("/modelos/{aid}")
async def cambiar_modelo(aid: str, datos: CambioModelo, usuario=Depends(usuario_actual)):
    return await actualizar_modelo(aid, usuario, datos.piezas, datos.nombre, datos.descripcion, datos.categoria, datos.proyecto)


@router.get("/assets/{aid}/guardados")
async def ruta_guardados(aid: str, usuario=Depends(usuario_actual)):
    """Historial de trabajo (privado del autor): cada guardado del creador o del asistente."""
    return await historial_trabajo(aid, usuario)


@router.post("/assets/{aid}/guardados/{version}/volver")
async def ruta_volver(aid: str, version: int, usuario=Depends(usuario_actual)):
    return await volver_a(aid, version, usuario)


@router.get("/assets/{aid}/piezas")
async def ver_piezas(aid: str, usuario=Depends(usuario_actual)):
    return await piezas_de(aid, usuario)


@router.post("/assets/desde-proyecto")
async def publicar_desde_proyecto(datos: DesdeProyecto, usuario=Depends(usuario_actual)):
    return _publico(await desde_proyecto(datos.proyecto, datos.asset, usuario, datos.visibilidad, datos.nombre, datos.descripcion, datos.categoria))


@router.get("/assets/{aid}")
async def ver(aid: str, usuario=Depends(usuario_actual)):
    return _publico(await obtener(aid, usuario))


@router.get("/assets/{aid}/archivo")
async def archivo(aid: str, usuario=Depends(usuario_actual)):
    a = await obtener(aid, usuario)
    nombre = re.sub(r"[^A-Za-z0-9_.\-]", "_", a["nombre"])[:70] + ".glb"
    return FileResponse(config.DIR_ARCHIVOS / a["_archivo"], media_type="model/gltf-binary", filename=nombre)


@router.patch("/assets/{aid}")
async def editar(aid: str, datos: CambioAsset, usuario=Depends(usuario_actual)):
    return _publico(await cambiar(aid, usuario, datos.model_dump(exclude_unset=True)))


@router.delete("/assets/{aid}")
async def eliminar(aid: str, definitivo: bool = False, usuario=Depends(usuario_actual)):
    """Sin definitivo: a la papelera. Con definitivo (y ya en la papelera): se borra."""
    await borrar_asset(aid, usuario, definitivo)
    return {"ok": True}


@router.post("/assets/{aid}/a-proyecto")
async def anadir(aid: str, datos: AProyecto, usuario=Depends(usuario_actual)):
    return await a_proyecto(aid, datos.proyecto, usuario)


@router.get("/mapas")
async def mapas(q: str = "", usuario=Depends(usuario_actual)):
    """Los mapas de la biblioteca son las plantillas (las del sistema y las publicadas)."""
    from . import plantillas as PL
    ws = [plataforma._sin_tilde(w) for w in q.split()]
    lista = await PL.lista(usuario)
    return [p for p in lista if all(w in plataforma._sin_tilde(p.get("nombre", "") + " " + p.get("descripcion", "")) for w in ws)]


@router.get("/mapas/{biblioteca}")
async def mapas_de(biblioteca: str, q: str = "", usuario=Depends(usuario_actual)):
    """Pestañas de la biblioteca de mapas: base (del sistema), comunidad (publicados por personas con cuenta) y mio."""
    if biblioteca not in ("base", "comunidad", "mio"):
        raise HTTPException(404, {"error": "Biblioteca desconocida.", "code": "not_found"})
    todos = await mapas(q, usuario)
    if biblioteca == "base":
        return [p for p in todos if p.get("origen") != "usuario"]
    if biblioteca == "mio":
        return [p for p in todos if p.get("mia")]
    return [p for p in todos if p.get("origen") == "usuario" and p.get("visibilidad") == "publica"]
