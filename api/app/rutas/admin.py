"""Administración (solo rol admin): resumen, usuarios (rol, permisos por sección, IA, suspender, cerrar sesiones, borrar),
consumo del asistente y registro de auditoría filtrable. Cada cambio queda apuntado en `auditoria` (tipo 'admin').
Invitar: los enlaces de registro están en rutas/invitaciones.py (POST /api/invitaciones, también por correo)."""
import json
import shutil
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import config, db, permisos
from ..seguridad import auditar, parsear_uuid, revocar_sesiones, usuario_admin
from .proyectos import _fila
from .cuenta import EVENTOS_SESION, _dispositivo

router = APIRouter(prefix="/api/admin", tags=["admin"])

_VIVAS = ("s.revocada IS NULL AND s.ultimo_uso > now() - CASE WHEN u.mantener_sesion THEN make_interval(secs => $1::float8 * 86400) "
          "ELSE make_interval(secs => $2::float8 * 3600) END")


def _ficha(r) -> dict:
    d = _fila(r)
    propios = r["permisos"] if isinstance(r["permisos"], dict) else json.loads(r["permisos"] or "{}")
    d["permisos_propios"] = propios
    d["permisos"] = permisos.todos(r)
    d["gasto_mes"] = float(r["gasto_mes"] or 0)
    d["fijo_admin"] = r["email"].lower() in config.ADMINS
    return d


@router.get("/resumen")
async def resumen(_usuario=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        fila = await con.fetchrow("""
            SELECT (SELECT count(*) FROM usuarios) AS usuarios,
                   (SELECT count(*) FROM usuarios WHERE ultimo_acceso > now() - interval '7 days') AS activos_7d,
                   (SELECT count(*) FROM usuarios WHERE suspendido IS NOT NULL) AS suspendidos,
                   (SELECT count(*) FROM proyectos WHERE archivado IS NULL) AS proyectos,
                   (SELECT count(*) FROM documentos) AS documentos,
                   (SELECT coalesce(sum(tamano), 0) FROM archivos) AS bytes_archivos,
                   (SELECT coalesce(sum(gasto), 0) FROM asistente_uso WHERE creado >= date_trunc('month', now())) AS gasto_ia_mes,
                   (SELECT count(*) FROM asistente_uso WHERE creado >= date_trunc('month', now())) AS llamadas_ia_mes,
                   (SELECT count(*) FROM fallos WHERE estado = 'nuevo') AS fallos_nuevos,
                   pg_database_size(current_database()) AS bytes_base""")
    d = dict(fila)
    d["gasto_ia_mes"] = float(d["gasto_ia_mes"])
    return d | {"registro_abierto": config.REGISTRO_ABIERTO, "correo": config.CORREO_ACTIVO, "ia": config.ASISTENTE_ACTIVO}


@router.get("/opciones")
async def opciones(_usuario=Depends(usuario_admin)):
    """Lo que el panel necesita para pintar los permisos: secciones, niveles, valores por rol y límites del servidor."""
    return {"roles": list(permisos.ROLES), "secciones": [{"id": s, "nombre": n, "niveles": list(niv)} for s, (n, niv) in permisos.SECCIONES.items()],
            "por_rol": permisos.POR_ROL, "limites_servidor": {"llamadas_hora": config.ASISTENTE_LIMITE_HORA, "llamadas_dia": config.ASISTENTE_LIMITE_DIA,
                                                              "tope_mes": config.ASISTENTE_TOPE_MES, "tokens_mes": config.ASISTENTE_TOKENS_MES},
            "eventos": {**EVENTOS_SESION, **permisos.NOMBRES_EVENTOS},
            "sesion": {"acceso_horas": config.ACCESO_HORAS, "inactividad_horas": config.INACTIVIDAD_HORAS, "mantener_dias": config.MANTENER_DIAS}}


SQL_USUARIOS = f"""
    SELECT u.id, u.nombre, u.email, u.es_admin, u.rol, u.permisos, u.suspendido, u.creado, u.ultimo_acceso, u.mantener_sesion,
           u.ia_llamadas_hora, u.ia_llamadas_dia, u.ia_tope_mes, u.ia_tokens_mes,
           (SELECT count(*) FROM proyectos p WHERE p.dueno_id = u.id AND p.archivado IS NULL) AS proyectos,
           (SELECT max(a.creado) FROM auditoria a WHERE a.usuario_id = u.id AND a.evento = 'entrar_ok') AS ultimo_login,
           (SELECT count(*) FROM sesiones s WHERE s.usuario_id = u.id AND {_VIVAS}) AS sesiones_activas,
           (SELECT count(*) FROM asistente_uso x WHERE x.usuario_id = u.id AND x.creado >= date_trunc('month', now())) AS llamadas_mes,
           (SELECT coalesce(sum(x.tokens_entrada + x.tokens_salida), 0) FROM asistente_uso x WHERE x.usuario_id = u.id AND x.creado >= date_trunc('month', now())) AS tokens_mes,
           (SELECT coalesce(sum(x.gasto), 0) FROM asistente_uso x WHERE x.usuario_id = u.id AND x.creado >= date_trunc('month', now())) AS gasto_mes
    FROM usuarios u"""


@router.get("/usuarios")
async def usuarios(_usuario=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        filas = await con.fetch(SQL_USUARIOS + " ORDER BY u.creado DESC LIMIT 1000", config.MANTENER_DIAS, config.INACTIVIDAD_HORAS)
    return [_ficha(r) for r in filas]


async def _objetivo(con, uid: str):
    u = parsear_uuid(uid)
    fila = await con.fetchrow(SQL_USUARIOS + " WHERE u.id = $3", config.MANTENER_DIAS, config.INACTIVIDAD_HORAS, u) if u else None
    if fila is None:
        raise HTTPException(404, {"error": "Ese usuario no existe.", "code": "not_found"})
    return fila


async def _admins_activos(con) -> int:
    return await con.fetchval("SELECT count(*) FROM usuarios WHERE rol = 'admin' AND suspendido IS NULL")


class CambioUsuario(BaseModel):
    rol: str | None = None
    permisos: dict | None = None                 # {seccion: nivel | null}; null quita el propio (vuelve al del rol)
    suspendido: bool | None = None
    ia_llamadas_hora: int | None = Field(None, ge=0, le=100000)
    ia_llamadas_dia: int | None = Field(None, ge=0, le=1000000)
    ia_tope_mes: float | None = Field(None, ge=0, le=100000)
    ia_tokens_mes: int | None = Field(None, ge=0, le=10**12)


class _Ensayo(Exception):
    """Para ensayar un cambio (dry_run del MCP de administración): se hace todo dentro de la transacción y se deshace al final."""
    def __init__(self, resultado):
        self.resultado = resultado


@router.patch("/usuarios/{uid}")
async def cambiar_usuario(uid: str, datos: CambioUsuario, request: Request, admin=Depends(usuario_admin)):
    """Cambia rol, permisos, suspensión y límites de IA. Un campo que llega con null en los límites vuelve al valor del servidor."""
    return await aplicar_cambio_usuario(uid, datos, request, admin)


async def aplicar_cambio_usuario(uid: str, datos: CambioUsuario, request: Request | None, admin, ensayo: bool = False,
                                 detalle_extra: dict | None = None) -> dict:
    """Lo de cambiar_usuario, también para el MCP de administración. Con `ensayo` comprueba todo (último admin, OO_ADMINS…) y no guarda."""
    try:
        return await _cambio_usuario(uid, datos, request, admin, ensayo, detalle_extra)
    except _Ensayo as e:
        return e.resultado


async def _cambio_usuario(uid, datos, request, admin, ensayo, detalle_extra):
    dados = datos.model_fields_set
    async with db.pool.acquire() as con, con.transaction():
        u = await _objetivo(con, uid)
        es_yo, cambios = u["id"] == admin["id"], {}
        if "rol" in dados and datos.rol is not None and datos.rol != u["rol"]:
            if datos.rol not in permisos.ROLES:
                raise HTTPException(400, {"error": "Rol no válido.", "code": "invalid_argument"})
            if u["rol"] == "admin":
                if u["email"].lower() in config.ADMINS:
                    raise HTTPException(400, {"error": "Este administrador está fijado en el servidor (OO_ADMINS): quítalo de ahí para cambiar su rol.",
                                              "code": "failed_precondition"})
                if await _admins_activos(con) <= 1:
                    raise HTTPException(400, {"error": ("Eres el último administrador: nombra a otro antes de quitarte el rol." if es_yo else
                                                        "Es el último administrador: nombra a otro antes."), "code": "failed_precondition"})
            await con.execute("UPDATE usuarios SET rol = $2, es_admin = ($2 = 'admin') WHERE id = $1", u["id"], datos.rol)
            cambios["rol"] = [u["rol"], datos.rol]
        if "permisos" in dados and datos.permisos is not None:
            antes = u["permisos"] if isinstance(u["permisos"], dict) else json.loads(u["permisos"] or "{}")
            nuevos = dict(antes)
            for s, n in datos.permisos.items():
                if s not in permisos.SECCIONES:
                    raise HTTPException(400, {"error": f"Sección desconocida: {s}.", "code": "invalid_argument"})
                if n is None or n == "":
                    nuevos.pop(s, None)
                elif n in permisos.SECCIONES[s][1]:
                    nuevos[s] = n
                else:
                    raise HTTPException(400, {"error": f"«{n}» no es un nivel de {permisos.SECCIONES[s][0]}.", "code": "invalid_argument"})
            if nuevos != antes:
                await con.execute("UPDATE usuarios SET permisos = $2::jsonb WHERE id = $1", u["id"], json.dumps(nuevos))
                cambios["permisos"] = [antes, nuevos]
        if "suspendido" in dados and datos.suspendido is not None and datos.suspendido != (u["suspendido"] is not None):
            if datos.suspendido:
                if es_yo:
                    raise HTTPException(400, {"error": "No puedes suspender tu propia cuenta.", "code": "failed_precondition"})
                if u["rol"] == "admin" and await _admins_activos(con) <= 1:
                    raise HTTPException(400, {"error": "Es el último administrador: no se puede suspender.", "code": "failed_precondition"})
                await con.execute("UPDATE usuarios SET suspendido = now() WHERE id = $1", u["id"])
                await revocar_sesiones(con, u["id"], "suspendida", request, actor_id=admin["id"])
            else:
                await con.execute("UPDATE usuarios SET suspendido = NULL WHERE id = $1", u["id"])
            cambios["suspendido"] = [u["suspendido"] is not None, datos.suspendido]
        for k in ("ia_llamadas_hora", "ia_llamadas_dia", "ia_tope_mes", "ia_tokens_mes"):
            if k in dados:
                v = getattr(datos, k)
                antes = float(u[k]) if k == "ia_tope_mes" and u[k] is not None else u[k]
                if v != antes:
                    await con.execute(f"UPDATE usuarios SET {k} = $2 WHERE id = $1", u["id"], v)
                    cambios[k] = [antes, v]
        if cambios and not ensayo:
            await auditar(con, "admin", "usuario_cambiar", request, usuario_id=u["id"], actor_id=admin["id"],
                          detalle=cambios | (detalle_extra or {}))
        u = await _objetivo(con, uid)
        if ensayo:
            raise _Ensayo(_ficha(u) | {"cambios": list(cambios), "detalle": json.loads(json.dumps(cambios, default=str))})
    return _ficha(u) | {"cambios": list(cambios)}


@router.post("/usuarios/{uid}/cerrar-sesiones")
async def cerrar_sesiones(uid: str, request: Request, admin=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        u = await _objetivo(con, uid)
        n = await revocar_sesiones(con, u["id"], "admin", request, actor_id=admin["id"])
        await auditar(con, "admin", "usuario_cerrar_sesiones", request, usuario_id=u["id"], actor_id=admin["id"], detalle={"sesiones": n})
    return {"ok": True, "cerradas": n}


class Borrar(BaseModel):
    confirmar: str = Field(..., max_length=254)   # el correo de la cuenta, escrito a mano


@router.delete("/usuarios/{uid}")
async def borrar_usuario(uid: str, datos: Borrar, request: Request, admin=Depends(usuario_admin)):
    """Borra la cuenta, sus mapas y archivos y su acceso a los de otros. Hay que escribir su correo para confirmar. No se puede deshacer."""
    async with db.pool.acquire() as con, con.transaction():
        u = await _objetivo(con, uid)
        if u["id"] == admin["id"]:
            raise HTTPException(400, {"error": "Tu propia cuenta se borra desde Cuenta.", "code": "failed_precondition"})
        if datos.confirmar.strip().lower() != u["email"].lower():
            raise HTTPException(400, {"error": "Para confirmar, escribe el correo de la cuenta tal cual.", "code": "invalid_argument"})
        if u["rol"] == "admin" and await _admins_activos(con) <= 1:
            raise HTTPException(400, {"error": "Es el último administrador: no se puede borrar.", "code": "failed_precondition"})
        if u["email"].lower() in config.ADMINS:
            raise HTTPException(400, {"error": "Este administrador está fijado en el servidor (OO_ADMINS).", "code": "failed_precondition"})
        pids = [r["id"] for r in await con.fetch("SELECT id FROM proyectos WHERE dueno_id = $1", u["id"])]
        await auditar(con, "admin", "usuario_borrar", request, usuario_id=None, actor_id=admin["id"],
                      detalle={"usuario": str(u["id"]), "nombre": u["nombre"], "email": u["email"], "mapas": len(pids)})
        await con.execute("DELETE FROM usuarios WHERE id = $1", u["id"])
    for pid in pids:
        shutil.rmtree(config.DIR_ARCHIVOS / str(pid), ignore_errors=True)
    from .cuenta import _borrar_avatar
    _borrar_avatar(u["id"])
    return {"ok": True, "mapas_borrados": len(pids)}


@router.get("/usuarios/{uid}/actividad")
async def actividad_usuario(uid: str, _admin=Depends(usuario_admin)):
    """Sesiones activas, últimos eventos (de cualquier tipo) y consumo del asistente por mes."""

    async with db.pool.acquire() as con:
        u = await _objetivo(con, uid)
        ses = await con.fetch(f"SELECT s.id, s.creado, s.ultimo_uso, s.user_agent, host(s.ip) AS ip FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id "
                              f"WHERE s.usuario_id = $3 AND {_VIVAS} ORDER BY s.ultimo_uso DESC", config.MANTENER_DIAS, config.INACTIVIDAD_HORAS, u["id"])
        uso = await con.fetch("SELECT to_char(date_trunc('month', creado), 'YYYY-MM') AS mes, count(*) AS llamadas, "
                              "sum(tokens_entrada) AS entrada, sum(tokens_salida) AS salida, sum(gasto) AS gasto FROM asistente_uso "
                              "WHERE usuario_id = $1 AND creado > now() - interval '6 months' GROUP BY 1 ORDER BY 1 DESC", u["id"])
    return {"usuario": _ficha(u),
            "sesiones": [{"id": str(s["id"]), "dispositivo": _dispositivo(s["user_agent"]), "ip": s["ip"], "creado": s["creado"].isoformat(),
                          "ultimo_uso": s["ultimo_uso"].isoformat()} for s in ses],
            "eventos": (await auditoria(usuario=uid, limite=100, _admin=_admin))["eventos"],
            "uso": [{"mes": r["mes"], "llamadas": r["llamadas"], "tokens_entrada": int(r["entrada"] or 0), "tokens_salida": int(r["salida"] or 0),
                     "gasto": round(float(r["gasto"] or 0), 4)} for r in uso]}


@router.get("/auditoria")
async def auditoria(tipo: str = "", evento: str = "", usuario: str = "", q: str = "", desde: str = "", hasta: str = "", limite: int = 200,
                    antes_de: int = 0, _admin=Depends(usuario_admin)):
    """Registro filtrable: tipo (sesion, admin, plataforma), evento, usuario (id), q (nombre, correo o IP), fechas (AAAA-MM-DD) y paginación
    hacia atrás con antes_de (id del último que se vio)."""
    cond, args = [], []

    def arg(v):
        args.append(v)
        return f"${len(args)}"
    if tipo:
        cond.append(f"a.tipo = {arg(tipo)}")
    if evento:
        cond.append(f"a.evento = {arg(evento)}")
    if usuario:
        u = parsear_uuid(usuario)
        if u is None:
            raise HTTPException(400, {"error": "Usuario no válido.", "code": "invalid_argument"})
        cond.append(f"(a.usuario_id = {arg(u)} OR a.actor_id = ${len(args)})")
    if q:
        p = arg("%" + q.strip().lower()[:100] + "%")
        cond.append(f"(lower(coalesce(x.nombre, '')) LIKE {p} OR lower(coalesce(x.email, a.email, '')) LIKE {p} OR host(a.ip) LIKE {p} "
                    f"OR lower(coalesce(y.nombre, '')) LIKE {p})")
    for k, v, op in (("desde", desde, ">="), ("hasta", hasta, "<")):
        if v:
            try:
                d = datetime.fromisoformat(v)
            except ValueError:
                raise HTTPException(400, {"error": f"Fecha no válida en «{k}» (AAAA-MM-DD).", "code": "invalid_argument"})
            cond.append(f"a.creado {op} {arg(d)}::timestamptz" + (" + interval '1 day'" if k == "hasta" and len(v) == 10 else ""))
    if antes_de:
        cond.append(f"a.id < {arg(antes_de)}")
    lim = max(1, min(500, limite))
    sql = ("SELECT a.id, a.creado, a.tipo, a.evento, a.usuario_id, x.nombre AS usuario_nombre, coalesce(x.email, a.email) AS usuario_email, "
           "a.actor_id, y.nombre AS actor_nombre, host(a.ip) AS ip, a.user_agent, a.detalle FROM auditoria a "
           "LEFT JOIN usuarios x ON x.id = a.usuario_id LEFT JOIN usuarios y ON y.id = a.actor_id "
           + ("WHERE " + " AND ".join(cond) if cond else "") + f" ORDER BY a.id DESC LIMIT {lim}")

    async with db.pool.acquire() as con:
        filas = await con.fetch(sql, *args)
    eventos = []
    for f in filas:
        d = _fila(f)
        d["detalle"] = json.loads(f["detalle"]) if isinstance(f["detalle"], str) else f["detalle"]
        d["dispositivo"] = _dispositivo(f["user_agent"]) if f["user_agent"] else ""
        d.pop("user_agent", None)
        eventos.append(d)
    return {"eventos": eventos, "mas": len(filas) == lim, "siguiente": filas[-1]["id"] if filas else None}
