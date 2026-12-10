"""Invitaciones por enlace (/invitacion/<token>).

- Del dueño de un proyecto: quien abre el enlace entra al proyecto con el rol elegido. Si no tiene cuenta, puede crearla aunque el
  registro esté cerrado (cuenta.py, registro con `invitacion`).
- Del administrador, sin proyecto: solo permiten crear una cuenta.

Cada enlace puede caducar (días) y tener un máximo de usos; se puede revocar. Se busca por el SHA-256 del token; además va
cifrado con la clave del servidor (`cifrado.py`) para poder mostrar y copiar el enlace siempre, solo a quien lo puede gestionar (el
admin los de registro; el dueño los de su mapa). Los creados antes de la migración 024 no lo tienen: se ofrece «crear uno igual».
Un enlace de registro dice con qué rol y permisos por sección entra la cuenta (`cuenta_rol`, `cuenta_permisos`).
"""
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import cifrado, config, correo, db, permisos
from ..seguridad import _hash_token, exigir_rol, parsear_uuid, usuario_actual, usuario_admin
from .proyectos import _fila as _fila_base
import json as _json


PARA = "invitacion"


def _fila(r):
    d = _fila_base(r)
    if isinstance(d.get("usado_por"), str):
        d["usado_por"] = _json.loads(d["usado_por"])
    if isinstance(d.get("cuenta_permisos"), str):
        d["cuenta_permisos"] = _json.loads(d["cuenta_permisos"])
    d.pop("token_cifrado", None)
    token = cifrado.descifrar(r["token_cifrado"], PARA) if "token_cifrado" in r.keys() else None
    d["recuperable"] = token is not None
    if token:
        d["token"], d["ruta"] = token, "/invitacion/" + token
    return d


def _permisos_validos(p: dict | None) -> dict:
    """Permisos propios de una cuenta: solo secciones y niveles que existen; vacío o None = «como el rol»."""
    limpio = {}
    for sec, niv in (p or {}).items():
        if niv in (None, ""):
            continue
        if sec not in permisos.SECCIONES or niv not in permisos.SECCIONES[sec][1]:
            raise HTTPException(400, {"error": f"Permiso no válido: {sec} = {niv}.", "code": "invalid_argument"})
        limpio[sec] = niv
    return limpio

router = APIRouter(prefix="/api", tags=["invitaciones"])

# Condición de «se puede usar»: ni revocada, ni caducada, ni agotada, y su proyecto (si tiene) no está en la papelera.
VALIDA = ("i.revocada IS NULL AND (i.expira IS NULL OR i.expira > now()) AND (i.usos_max IS NULL OR i.usos < i.usos_max) "
          "AND (i.proyecto_id IS NULL OR EXISTS (SELECT 1 FROM proyectos p WHERE p.id = i.proyecto_id AND p.archivado IS NULL))")
NO_VALIDA = {"error": "Esta invitación ya no sirve: caducó, se usó todas las veces o la revocaron. Pide un enlace nuevo.",
             "code": "failed_precondition"}
RANGO = {"editor": 2, "lector": 1}

SQL_FICHA = """
SELECT i.id, i.proyecto_id, i.rol, i.nota, i.creado, i.expira, i.usos_max, i.usos, i.revocada, i.acceso_dias, u.nombre AS creado_por_nombre,
       i.token_cifrado, i.cuenta_rol, i.cuenta_permisos,
       coalesce((SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre, 'email', x.email, 'fecha', iu.creado) ORDER BY iu.creado)
                 FROM invitaciones_usos iu JOIN usuarios x ON x.id = iu.usuario_id WHERE iu.invitacion_id = i.id), '[]') AS usado_por,
       CASE WHEN i.revocada IS NOT NULL THEN 'revocada'
            WHEN i.expira IS NOT NULL AND i.expira <= now() THEN 'caducada'
            WHEN i.usos_max IS NOT NULL AND i.usos >= i.usos_max THEN 'agotada'
            ELSE 'activa' END AS estado
FROM invitaciones i JOIN usuarios u ON u.id = i.creado_por
"""


class NuevaInvitacion(BaseModel):
    rol: str = Field(default="editor", pattern="^(editor|lector)$")
    dias: int | None = Field(default=7, ge=1, le=365)          # None: no caduca
    usos_max: int | None = Field(default=None, ge=1, le=1000)  # None: sin límite
    nota: str = Field(default="", max_length=120)
    email: str | None = Field(default=None, max_length=254)    # si viene, se le envía el enlace por correo
    acceso_dias: int | None = Field(default=None, ge=1, le=3650)  # el acceso que da dura estos días (None: sin plazo)


class CambioInvitacion(BaseModel):
    dias: int | None = Field(default=None, ge=1, le=365)        # caduca dentro de N días desde ahora
    sin_caducidad: bool = False
    mas_usos: int | None = Field(default=None, ge=1, le=1000)    # suma usos al máximo
    sin_limite: bool = False                                     # usos sin límite
    acceso_dias: int | None = Field(default=None, ge=1, le=3650)
    acceso_sin_plazo: bool = False
    reactivar: bool = False                                      # deshace la revocación
    nota: str | None = Field(default=None, max_length=120)
    cuenta_rol: str | None = Field(default=None, pattern="^(editor|lector)$")   # solo enlaces de registro
    cuenta_permisos: dict[str, str | None] | None = None                       # solo enlaces de registro (sustituye los anteriores)


class NuevaInvitacionRegistro(BaseModel):
    dias: int | None = Field(default=7, ge=1, le=365)
    usos_max: int | None = Field(default=1, ge=1, le=1000)
    nota: str = Field(default="", max_length=120)
    email: str | None = Field(default=None, max_length=254)
    cuenta_rol: str = Field(default="editor", pattern="^(editor|lector)$")
    cuenta_permisos: dict[str, str | None] = Field(default_factory=dict)


class RehacerInvitacion(BaseModel):
    revocar_vieja: bool = False


async def _crear(usuario, proyecto_id, rol, dias, usos_max, nota, acceso_dias=None, cuenta_rol=None, cuenta_permisos=None, expira=None):
    token = secrets.token_urlsafe(18)
    if expira is None and dias:
        expira = datetime.now(timezone.utc) + timedelta(days=dias)
    async with db.pool.acquire() as con:
        iid = await con.fetchval(
            "INSERT INTO invitaciones (token_hash, token_cifrado, proyecto_id, rol, creado_por, nota, expira, usos_max, acceso_dias, "
            "cuenta_rol, cuenta_permisos) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) RETURNING id",
            _hash_token(token), cifrado.cifrar(token, PARA), proyecto_id, rol, usuario["id"], nota.strip(), expira, usos_max, acceso_dias,
            cuenta_rol, _json.dumps(cuenta_permisos or {}))
        fila = await con.fetchrow(SQL_FICHA + "WHERE i.id = $1", iid)
    return _fila(fila) | {"token": token, "ruta": "/invitacion/" + token}


async def _exigir_dueno(pid, usuario):
    if await exigir_rol(pid, usuario) != "dueno":
        raise HTTPException(403, {"error": "Solo el dueño puede crear o ver los enlaces de invitación.", "code": "permission_denied"})
    return parsear_uuid(pid)


# ───────────────────────── Enlaces de un proyecto ─────────────────────────
async def enviar_invitacion(request, usuario, ficha, email, proyecto_nombre=None) -> bool:
    """Manda por correo el enlace recién creado. Lanza 400 si el correo no está configurado o la dirección no vale."""
    if not config.CORREO_ACTIVO:
        raise HTTPException(400, {"error": "Este servidor no tiene el correo configurado: copia el enlace y envíalo tú.", "code": "failed_precondition"})
    url = correo.url_base(request) + ficha["ruta"]
    dias = None
    if ficha.get("expira"):
        dias = max(1, round((datetime.fromisoformat(ficha["expira"]) - datetime.now(timezone.utc)).total_seconds() / 86400))
    return await correo.enviar(email, *correo.invitacion(usuario["nombre"], proyecto_nombre, ficha["rol"], url, dias))


def _email_valido(email: str) -> str:
    from .cuenta import EMAIL
    e = email.strip().lower()
    if not EMAIL.match(e):
        raise HTTPException(400, {"error": "Ese correo no parece válido.", "code": "invalid_argument"})
    return e


@router.post("/proyectos/{pid}/invitaciones", status_code=201)
async def crear_de_proyecto(pid: str, datos: NuevaInvitacion, request: Request, usuario=Depends(usuario_actual)):
    p = await _exigir_dueno(pid, usuario)
    email = _email_valido(datos.email) if datos.email else None
    if email and not config.CORREO_ACTIVO:
        raise HTTPException(400, {"error": "Este servidor no tiene el correo configurado: copia el enlace y envíalo tú.", "code": "failed_precondition"})
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM invitaciones i WHERE i.proyecto_id = $1 AND " + VALIDA, p)
        nombre = await con.fetchval("SELECT nombre FROM proyectos WHERE id = $1", p)
    if n >= 50:
        raise HTTPException(400, {"error": "Este mapa ya tiene 50 enlaces activos. Revoca alguno.", "code": "resource_exhausted"})
    ficha = await _crear(usuario, p, datos.rol, datos.dias, 1 if email else datos.usos_max, datos.nota or (email or ""), datos.acceso_dias)
    if email:
        ficha["enviado"] = await enviar_invitacion(request, usuario, ficha, email, nombre)
    return ficha


@router.get("/proyectos/{pid}/invitaciones")
async def listar_de_proyecto(pid: str, usuario=Depends(usuario_actual)):
    p = await _exigir_dueno(pid, usuario)
    async with db.pool.acquire() as con:
        filas = await con.fetch(SQL_FICHA + "WHERE i.proyecto_id = $1 AND (" + VALIDA + " OR i.creado > now() - interval '60 days') ORDER BY i.creado DESC LIMIT 100", p)
    return [_fila(r) for r in filas]


# ───────────────────────── Enlaces de registro (administrador) ─────────────────────────
@router.post("/invitaciones", status_code=201)
async def crear_de_registro(datos: NuevaInvitacionRegistro, request: Request, usuario=Depends(usuario_admin)):
    email = _email_valido(datos.email) if datos.email else None
    if email and not config.CORREO_ACTIVO:
        raise HTTPException(400, {"error": "Este servidor no tiene el correo configurado: copia el enlace y envíalo tú.", "code": "failed_precondition"})
    ficha = await _crear(usuario, None, None, datos.dias, 1 if email else datos.usos_max, datos.nota or (email or ""),
                         cuenta_rol=datos.cuenta_rol, cuenta_permisos=_permisos_validos(datos.cuenta_permisos))
    if email:
        ficha["enviado"] = await enviar_invitacion(request, usuario, ficha, email)
    return ficha


@router.get("/invitaciones")
async def listar_de_registro(usuario=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        filas = await con.fetch(SQL_FICHA + "WHERE i.proyecto_id IS NULL ORDER BY i.creado DESC LIMIT 100")
    return [_fila(r) for r in filas]


@router.delete("/invitaciones/{iid}")
async def revocar(iid: str, usuario=Depends(usuario_actual)):
    """La revoca quien la creó, el dueño del proyecto o el administrador."""
    i = parsear_uuid(iid)
    async with db.pool.acquire() as con:
        fila = await con.fetchrow("SELECT i.creado_por, p.dueno_id FROM invitaciones i LEFT JOIN proyectos p ON p.id = i.proyecto_id "
                                  "WHERE i.id = $1", i) if i else None
        if fila is None or usuario["id"] not in (fila["creado_por"], fila["dueno_id"]) and not usuario["es_admin"]:
            raise HTTPException(404, {"error": "Esa invitación no existe.", "code": "not_found"})
        await con.execute("UPDATE invitaciones SET revocada = coalesce(revocada, now()) WHERE id = $1", i)
    return {"ok": True}


@router.patch("/invitaciones/{iid}")
async def cambiar(iid: str, datos: CambioInvitacion, usuario=Depends(usuario_actual)):
    """Extender o cambiar un enlace: caducidad, usos, plazo del acceso que da o reactivarlo. Quien lo creó, el dueño o el admin."""
    i = parsear_uuid(iid)
    async with db.pool.acquire() as con:
        fila = await con.fetchrow("SELECT i.creado_por, i.proyecto_id, p.dueno_id FROM invitaciones i LEFT JOIN proyectos p ON p.id = i.proyecto_id WHERE i.id = $1", i) if i else None
        if fila is None or usuario["id"] not in (fila["creado_por"], fila["dueno_id"]) and not usuario["es_admin"]:
            raise HTTPException(404, {"error": "Esa invitación no existe.", "code": "not_found"})
        if datos.sin_caducidad:
            await con.execute("UPDATE invitaciones SET expira = NULL WHERE id = $1", i)
        elif datos.dias:
            await con.execute("UPDATE invitaciones SET expira = greatest(coalesce(expira, now()), now()) + make_interval(days => $2) WHERE id = $1", i, datos.dias)
        if datos.sin_limite:
            await con.execute("UPDATE invitaciones SET usos_max = NULL WHERE id = $1", i)
        elif datos.mas_usos:
            await con.execute("UPDATE invitaciones SET usos_max = greatest(coalesce(usos_max, 0), usos) + $2 WHERE id = $1", i, datos.mas_usos)
        if datos.acceso_sin_plazo:
            await con.execute("UPDATE invitaciones SET acceso_dias = NULL WHERE id = $1", i)
        elif datos.acceso_dias:
            await con.execute("UPDATE invitaciones SET acceso_dias = $2 WHERE id = $1", i, datos.acceso_dias)
        if datos.reactivar:
            await con.execute("UPDATE invitaciones SET revocada = NULL WHERE id = $1", i)
        if datos.nota is not None:
            await con.execute("UPDATE invitaciones SET nota = $2 WHERE id = $1", i, datos.nota.strip())
        if datos.cuenta_rol is not None or datos.cuenta_permisos is not None:
            if fila["proyecto_id"] is not None or not usuario["es_admin"]:
                raise HTTPException(400, {"error": "El rol y los permisos de la cuenta solo se eligen en los enlaces de registro.", "code": "invalid_argument"})
            if datos.cuenta_rol is not None:
                await con.execute("UPDATE invitaciones SET cuenta_rol = $2 WHERE id = $1", i, datos.cuenta_rol)
            if datos.cuenta_permisos is not None:
                await con.execute("UPDATE invitaciones SET cuenta_permisos = $2::jsonb WHERE id = $1", i, _json.dumps(_permisos_validos(datos.cuenta_permisos)))
        f = await con.fetchrow(SQL_FICHA + "WHERE i.id = $1", i)
    return _fila(f)


@router.post("/invitaciones/{iid}/rehacer", status_code=201)
async def rehacer(iid: str, datos: RehacerInvitacion, usuario=Depends(usuario_actual)):
    """Enlace nuevo con lo mismo que otro (nota, rol, permisos, caducidad y los usos que le quedaban). Sirve para los enlaces viejos, que
    no se pueden volver a mostrar. Si se pide, revoca el anterior."""
    i = parsear_uuid(iid)
    async with db.pool.acquire() as con:
        v = await con.fetchrow("SELECT i.*, p.dueno_id FROM invitaciones i LEFT JOIN proyectos p ON p.id = i.proyecto_id WHERE i.id = $1", i) if i else None
    if v is None or not (usuario["es_admin"] if v["proyecto_id"] is None else usuario["id"] in (v["creado_por"], v["dueno_id"])):
        raise HTTPException(404, {"error": "Esa invitación no existe.", "code": "not_found"})
    quedan = None if v["usos_max"] is None else max(1, v["usos_max"] - v["usos"])
    expira = v["expira"] if v["expira"] and v["expira"] > datetime.now(timezone.utc) else None
    dias = None if v["expira"] is None or expira else 7    # caducado: le da 7 días
    permisos_v = v["cuenta_permisos"]
    ficha = await _crear(usuario, v["proyecto_id"], v["rol"], dias, quedan, v["nota"], v["acceso_dias"], v["cuenta_rol"],
                         _json.loads(permisos_v) if isinstance(permisos_v, str) else permisos_v, expira)
    if datos.revocar_vieja:
        async with db.pool.acquire() as con:
            await con.execute("UPDATE invitaciones SET revocada = coalesce(revocada, now()) WHERE id = $1", i)
    return ficha


# ───────────────────────── Abrir y aceptar un enlace ─────────────────────────
async def buscar(con, token: str):
    """Invitación válida con los datos que ve quien abre el enlace, o None."""
    return await con.fetchrow(
        "SELECT i.id, i.proyecto_id, i.rol, i.acceso_dias, i.cuenta_rol, i.cuenta_permisos, u.nombre AS invita, p.nombre AS proyecto, p.descripcion, p.plantilla "
        "FROM invitaciones i JOIN usuarios u ON u.id = i.creado_por LEFT JOIN proyectos p ON p.id = i.proyecto_id "
        "WHERE i.token_hash = $1 AND " + VALIDA, _hash_token(token))


async def consumir(con, token: str, usuario_id):
    """Gasta un uso y da acceso al proyecto (dentro de la transacción de quien llama). Devuelve la invitación o None si ya no vale.
    Nunca baja el rol de quien ya es miembro (un enlace de «solo ver» no quita la edición a un editor)."""
    inv = await con.fetchrow("UPDATE invitaciones i SET usos = usos + 1 WHERE i.token_hash = $1 AND " + VALIDA +
                             " RETURNING i.id, i.proyecto_id, i.rol, i.acceso_dias, i.cuenta_rol, i.cuenta_permisos", _hash_token(token))
    if inv:
        await con.execute("INSERT INTO invitaciones_usos (invitacion_id, usuario_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", inv["id"], usuario_id)
    if inv and inv["proyecto_id"]:
        # acceso con plazo si el enlace lo dice; nunca acorta un plazo vigente ni quita «sin plazo»
        await con.execute(
            "INSERT INTO miembros (proyecto_id, usuario_id, rol, expira, invitacion_id) "
            "VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(days => $4::int) END, $5) "
            "ON CONFLICT (proyecto_id, usuario_id) DO UPDATE SET "
            "  rol = CASE WHEN miembros.rol = 'lector' AND excluded.rol = 'editor' THEN 'editor' ELSE miembros.rol END, "
            "  expira = CASE WHEN miembros.expira IS NULL THEN NULL WHEN excluded.expira IS NULL THEN NULL ELSE greatest(miembros.expira, excluded.expira) END, "
            "  invitacion_id = coalesce(miembros.invitacion_id, excluded.invitacion_id) "
            "WHERE miembros.rol <> 'dueno'",
            inv["proyecto_id"], usuario_id, inv["rol"], inv["acceso_dias"], inv["id"])
    return inv


@router.get("/invitacion/{token}")
async def ver_enlace(token: str):
    """Público: lo que muestra la página de la invitación antes de entrar o crear la cuenta."""
    async with db.pool.acquire() as con:
        inv = await buscar(con, token[:100])
    if inv is None:
        raise HTTPException(404, NO_VALIDA)
    return {"tipo": "proyecto" if inv["proyecto_id"] else "registro", "invita": inv["invita"], "proyecto": inv["proyecto"],
            "descripcion": inv["descripcion"] or "", "plantilla": inv["plantilla"], "rol": inv["rol"], "acceso_dias": inv["acceso_dias"],
            "registro_abierto": config.REGISTRO_ABIERTO,
            "cuenta": None if inv["proyecto_id"] else resumen_cuenta(inv["cuenta_rol"], inv["cuenta_permisos"])}


def resumen_cuenta(rol, propios) -> dict:
    """Lo que podrá hacer quien se registre con un enlace de registro: rol y nivel efectivo por sección."""
    if isinstance(propios, str):
        propios = _json.loads(propios)
    falso = {"rol": rol or "editor", "permisos": propios or {}, "es_admin": False}
    return {"rol": falso["rol"], "permisos": permisos.todos(falso)}


@router.post("/invitacion/{token}/aceptar")
async def aceptar(token: str, usuario=Depends(usuario_actual)):
    token = token[:100]
    async with db.pool.acquire() as con, con.transaction():
        inv = await buscar(con, token)
        if inv is None:
            raise HTTPException(404, NO_VALIDA)
        if inv["proyecto_id"] is None:
            return {"proyecto": None}  # enlace de registro: quien ya tiene cuenta no necesita nada más
        actual = await con.fetchval("SELECT rol FROM miembros WHERE proyecto_id = $1 AND usuario_id = $2 AND (expira IS NULL OR expira > now())", inv["proyecto_id"], usuario["id"])
        # Si ya tiene ese acceso (o más), no gasta un uso del enlace.
        if actual is None or (actual != "dueno" and RANGO[inv["rol"]] > RANGO.get(actual, 0)):
            if await consumir(con, token, usuario["id"]) is None:
                raise HTTPException(404, NO_VALIDA)
        fila = await con.fetchrow("SELECT id, mapa_inicial FROM proyectos WHERE id = $1", inv["proyecto_id"])
    return {"proyecto": {"id": str(fila["id"]), "mapa_inicial": fila["mapa_inicial"]}}
