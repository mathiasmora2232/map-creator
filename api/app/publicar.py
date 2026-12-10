"""Publicar y despublicar desde el MCP (`publicar_assets`, docs/mcp/ENCARGO_PUBLICAR.md): modelos, piezas y personajes.

- Solo lo que es de quien llama (aunque sea admin) y con el nivel «publicar» de su sección (assets, piezas o personajes).
- Publicar pide además el permiso «Publicar» del token (tokens_api.publicar / oauth_conexiones.publicar): lo mira el MCP, no este módulo.
- Antes de publicar se valida la ficha, la miniatura (si falta y se puede, se dibuja con el mismo render que renderizar_asset), la
  revisión del modelo (sin piezas sueltas ni flotando) y el tope de triángulos; un personaje tiene que tener su modelo armado.
- `ensayo`: lo mismo sin escribir nada.
- Ya publicado con cambios sin publicar (modelos y personajes guardan una versión fija): `actualizar_publica` decide; sin él, aviso.
Lo publicado queda en asset_publicaciones (vía «mcp») y en la auditoría.
"""
import asyncio
import base64
import hashlib
import json

from fastapi import HTTPException

from . import config, db, modelos, permisos, plataforma
from . import personajes as PJ
from . import piezas as PZ
from .rutas import biblioteca as BIB
from .seguridad import auditar, parsear_uuid

SECCION = {"modelo": "assets", "pieza": "piezas", "personaje": "personajes"}
MIN_ETIQUETAS = 2
EVENTO = {("modelo", True): "asset_publicar", ("modelo", False): "asset_despublicar", ("pieza", True): "pieza_publicar",
          ("pieza", False): "pieza_publicar", ("personaje", True): "personaje_publicar", ("personaje", False): "personaje_despublicar"}


class Rechazo(Exception):
    def __init__(self, motivos: list[str]):
        super().__init__("; ".join(motivos))
        self.motivos = motivos


def _msg(e: Exception) -> str:
    d = getattr(e, "detail", None)
    return d.get("error") if isinstance(d, dict) else str(d or e)


async def _buscar(i) -> tuple[str, dict | None]:
    """(clase, fila con dueño y estado) o ("", None)."""
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT id, autor_id AS dueno, nombre, descripcion, categoria, subcategoria, etiquetas, mini, piezas, archivo, estado, "
                               "retirado, visibilidad, version, publicado_en FROM biblioteca_assets WHERE id = $1", i)
        if f:
            return "modelo", dict(f)
        f = await con.fetchrow("SELECT id, dueno, nombre, descripcion, categoria, etiquetas, miniatura AS mini, contenido, version, publicada, "
                               "publicado_en FROM piezas WHERE id = $1", i)
        if f:
            return "pieza", dict(f)
        f = await con.fetchrow("SELECT id, autor_id AS dueno, nombre, descripcion, mini, archivo, parametros, estado, visibilidad, version, "
                               "publicado_en FROM personajes WHERE id = $1", i)
        if f:
            return "personaje", dict(f)
    return "", None


def _json(v):
    return json.loads(v) if isinstance(v, str) else v


def _publicado(clase: str, f: dict) -> bool:
    if clase == "pieza":
        return bool(f["publicada"])
    return f["visibilidad"] == "publica" and not f.get("retirado")


def _hash(rel: str | None) -> str | None:
    if not rel:
        return None
    p = config.DIR_ARCHIVOS / rel
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None


async def _hay_version_nueva(clase: str, f: dict) -> bool:
    """¿Lo de trabajo es distinto de la versión pública? Las piezas no tienen versión fija (se ve siempre la última)."""
    if clase == "pieza" or not f.get("version"):
        return False
    async with db.pool.acquire() as con:
        if clase == "modelo":
            v = await con.fetchrow("SELECT archivo FROM asset_versiones WHERE asset_id = $1 AND version = $2", f["id"], f["version"])
        else:
            v = await con.fetchrow("SELECT archivo, parametros FROM personaje_versiones WHERE personaje_id = $1 AND version = $2", f["id"], f["version"])
    if not v:
        return True
    if clase == "personaje" and _json(v["parametros"]) != _json(f["parametros"]):
        return True
    return await asyncio.to_thread(lambda: _hash(f["archivo"]) != _hash(v["archivo"]))


def _ficha(clase: str, f: dict) -> list[str]:
    falta = []
    if not (f.get("nombre") or "").strip():
        falta.append("nombre")
    if not (f.get("descripcion") or "").strip():
        falta.append("descripción")
    if clase != "personaje":     # los personajes no tienen categoría ni etiquetas
        if (f.get("categoria") or "general") == "general":
            falta.append("categoría (que no sea «general»)")
        if clase == "modelo" and not (f.get("subcategoria") or "").strip():
            falta.append("subcategoría")
        if len([e for e in (f.get("etiquetas") or []) if str(e).strip()]) < MIN_ETIQUETAS:
            falta.append("al menos %d etiquetas" % MIN_ETIQUETAS)
    return ["Le falta en la ficha: " + ", ".join(falta) + " (cámbialo con editar_asset)"] if falta else []


def _revisar_piezas(piezas: list, nombre: str) -> tuple[list[str], str | None]:
    """(motivos, miniatura PNG en data URL). Mismo camino que renderizar_asset: validar → revisar sin arreglar → aligerar → imagen."""
    try:
        rev = modelos.revisar(modelos.validar(piezas), nombre or "Modelo", False)
        ps, _tri, _bajado = modelos.aligerar(rev["piezas"])      # lanza si pasa del tope de triángulos
    except modelos.ErrorModelo as e:
        return [str(e)], None
    motivos = ["La revisión del modelo encontró: " + "; ".join(rev["pendiente"][:6]) + " (corrígelo con editar_asset)"] if rev["pendiente"] else []
    mini = None
    try:
        mini = "data:image/png;base64," + base64.b64encode(modelos.imagen(modelos.construir(ps), 256)).decode()
    except Exception:  # noqa: BLE001 — sin imagen se dice abajo
        mini = None
    return motivos, mini


async def _validar(clase: str, f: dict) -> tuple[list[str], str | None]:
    """(motivos para no publicar, miniatura nueva si hay que guardarla)."""
    motivos = _ficha(clase, f)
    nueva = None
    if clase in ("modelo", "personaje") and f.get("estado") in ("papelera", "borrador"):
        motivos.append("Está en %s: guárdalo antes de publicarlo." % ("la papelera" if f["estado"] == "papelera" else "borrador"))
    if clase == "modelo":
        if f.get("retirado"):
            motivos.append("Un administrador lo retiró: no se puede volver a publicar.")
        piezas = _json(f.get("piezas"))
        if piezas:
            m, nueva = await asyncio.to_thread(_revisar_piezas, piezas, f["nombre"])
            motivos += m
        else:   # modelo subido (.glb): no hay piezas que revisar; sí el tope de triángulos
            ruta = config.DIR_ARCHIVOS / (f.get("archivo") or "")
            tri = plataforma.triangulos_glb(ruta.read_bytes()) if f.get("archivo") and ruta.is_file() else None
            if tri is None:
                motivos.append("No se pudo leer su archivo .glb.")
            elif tri > modelos.TOPE["alto"]:
                motivos.append("Pesa demasiado: %d triángulos (máximo %d)." % (tri, modelos.TOPE["alto"]))
    elif clase == "pieza":
        c = _json(f["contenido"]) or {}
        if c.get("partes"):
            m, nueva = await asyncio.to_thread(_revisar_piezas, c["partes"], f["nombre"])
            motivos += m
        elif c.get("objetos"):
            nueva = PZ.mini_svg(c["objetos"])
    else:
        if not f.get("archivo"):
            motivos.append("Su modelo no está armado: ábrelo en Personajes (se arma solo al abrirlo) y vuelve a intentarlo.")
        if not f.get("mini"):
            motivos.append("No tiene miniatura: se hace al abrirlo en Personajes.")
    if clase != "personaje" and not f.get("mini"):
        if not nueva:
            motivos.append("No tiene miniatura y no se puede dibujar aquí (modelo subido): ábrelo en Mis assets para que se haga.")
    else:
        nueva = None      # ya tiene: no se toca
    return motivos, nueva


async def _guardar_mini(clase: str, i, mini: str) -> None:
    async with db.pool.acquire() as con:
        if clase == "modelo":
            await con.execute("UPDATE biblioteca_assets SET mini = $2 WHERE id = $1 AND mini IS NULL", i, mini)
        else:
            await con.execute("UPDATE piezas SET miniatura = $2 WHERE id = $1 AND miniatura IS NULL", i, mini)


async def uno(u, ident: str, publico: bool, actualizar_publica: bool | None = None, ensayo: bool = False) -> dict:
    """Resultado de un id: {id, clase, nombre, estado, …}. estado: publicado, actualizado, ya_publicado, despublicado, ya_privado o
    rechazado (con motivos); en ensayo, se_publicaria, se_actualizaria o se_despublicaria en vez de los que escriben."""
    i = parsear_uuid(ident)
    clase, f = await _buscar(i) if i else ("", None)
    out: dict = {"id": ident}
    if not f:
        return {**out, "estado": "rechazado", "motivos": ["No existe ningún modelo, pieza ni personaje con ese id."]}
    out.update(clase=clase, nombre=f["nombre"])
    if f["dueno"] is None or f["dueno"] != u["id"]:
        return {**out, "estado": "rechazado", "motivos": ["No es tuyo: solo su dueño puede publicarlo o despublicarlo."]}
    sec = SECCION[clase]
    if not permisos.puede(u, sec, "publicar"):
        return {**out, "estado": "rechazado", "motivos": [_msg(permisos.denegado(sec, "publicar"))]}
    ya = _publicado(clase, f)
    if not publico:
        if not ya:
            return {**out, "estado": "ya_privado"}
        if ensayo:
            return {**out, "estado": "se_despublicaria"}
        await _escribir(u, clase, ident, False)
        return {**out, "estado": "despublicado", "nota": "Quien ya lo añadió a su catálogo conserva su versión; los mapas, su copia."}
    nueva_version = ya and await _hay_version_nueva(clase, f)
    if ya and not nueva_version:
        return {**out, "estado": "ya_publicado", "version_publica": f.get("version"), "publicado_en": _fecha(f)}
    if nueva_version and actualizar_publica is None:
        return {**out, "estado": "ya_publicado", "version_publica": f["version"], "publicado_en": _fecha(f), "hay_version_nueva": True,
                "aviso": "Ya estaba publicado y tiene cambios sin publicar. ¿Actualizo la versión pública? Vuelve a llamar con "
                         "actualizar_publica=true para publicar la versión nueva o actualizar_publica=false para dejar la anterior."}
    if nueva_version and actualizar_publica is False:
        return {**out, "estado": "ya_publicado", "version_publica": f["version"], "publicado_en": _fecha(f), "hay_version_nueva": True,
                "nota": "Se queda pública la versión anterior; los cambios siguen solo en tu versión de trabajo."}
    motivos, mini = await _validar(clase, f)
    if motivos:
        return {**out, "estado": "rechazado", "motivos": motivos}
    if mini:
        out["miniatura"] = "se_generaria" if ensayo else "generada"
    if ensayo:
        return {**out, "estado": "se_actualizaria" if nueva_version else "se_publicaria",
                **({"version_publica": (f.get("version") or 0) + 1} if clase != "pieza" else {})}
    if mini:
        await _guardar_mini(clase, f["id"], mini)
    r = await _escribir(u, clase, ident, True)
    estado = "actualizado" if nueva_version else "publicado"
    return {**out, "estado": estado, "version_publica": r.get("version"), "publicado_en": r.get("publicado_en"),
            **({"aviso": "Versión nueva publicada: quien ya lo tenía en su catálogo verá que hay versión nueva (no cambia sola)."} if nueva_version else {})}


def _fecha(f: dict):
    v = f.get("publicado_en")
    return v.isoformat() if hasattr(v, "isoformat") else v


async def _escribir(u, clase: str, ident: str, publico: bool) -> dict:
    try:
        if clase == "modelo":
            r = await (BIB.publicar(ident, u, via="mcp") if publico else BIB.despublicar(ident, u, via="mcp"))
        elif clase == "pieza":
            r = await PZ.publicar(u, ident, publico, via="mcp")
        else:
            r = await (PJ.publicar(ident, u, via="mcp") if publico else PJ.despublicar(ident, u, via="mcp"))
    except HTTPException as e:
        raise Rechazo([_msg(e)]) from e
    async with db.pool.acquire() as con:
        await auditar(con, "plataforma", EVENTO[(clase, publico)], usuario_id=u["id"],
                      detalle={"via": "mcp", "clase": clase, "id": ident, "nombre": r.get("nombre"), "publicado": publico, "version": r.get("version")})
    return r


async def lote(u, ids: list[str], publico: bool, actualizar_publica: bool | None = None, ensayo: bool = False) -> list[dict]:
    res = []
    for ident in dict.fromkeys(str(x).strip() for x in ids if str(x).strip()):   # sin repetidos, en orden
        try:
            res.append(await uno(u, ident, publico, actualizar_publica, ensayo))
        except Rechazo as e:
            res.append({"id": ident, "estado": "rechazado", "motivos": e.motivos})
    return res
