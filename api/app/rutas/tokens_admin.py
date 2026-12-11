"""Administración → Tokens de desarrollo: los tokens `mcadm_…` del MCP de administración (/mcp/admin, app/mcp_admin.py).

Solo un admin, y solo desde el navegador (con otro token no se fabrican más). El token completo se da una vez; en la base queda su sha256.
Vencen siempre (30 días como mucho), llevan scopes y, si se quiere, IPs o redes desde las que valen. Cualquier admin ve y revoca todos.
"""
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import config, db, mcp_admin
from ..seguridad import auditar, parsear_uuid, usuario_admin

router = APIRouter(prefix="/api/admin/tokens-desarrollo", tags=["admin"])
MAX_ACTIVOS = 20


class NuevoTokenAdmin(BaseModel):
    nombre: str = Field(min_length=1, max_length=60)
    scopes: list[str] = Field(min_length=1)
    dias: int = Field(default=30, ge=1, le=config.TOKEN_ADMIN_DIAS_MAX)
    ips: list[str] = Field(default_factory=list, max_length=20)


def _solo_navegador(request: Request):
    if getattr(request.state, "con_token", False):
        raise HTTPException(403, {"error": "Los tokens de desarrollo se gestionan desde Administración en el navegador.", "code": "permission_denied"})


def _base(request: Request) -> str:
    return config.URL_PUBLICA or "%s://%s" % ("https" if config.COOKIE_SEGURA else request.url.scheme, request.headers.get("host", "localhost"))


def conexion(request: Request, token: str | None = None) -> dict:
    url = _base(request) + "/mcp/admin"
    return {"url_mcp": url,
            "comando": 'claude mcp add --transport http map-creator-admin %s --header "Authorization: Bearer %s"' % (url, token or "<token>"),
            "enlace_claude": "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=%s&connectorUrl=%s"
                             % (quote("Map Creator admin"), quote(url, safe=""))}


def _fila(r) -> dict:
    ahora = datetime.now(timezone.utc)
    estado = "revocado" if r["revocado"] else ("vencido" if r["vence"] <= ahora else "activo")
    return {"id": str(r["id"]), "nombre": r["nombre"], "prefijo": r["prefijo"], "scopes": list(r["scopes"]), "ips": list(r["ips"] or []),
            "vence": r["vence"].isoformat(), "creado": r["creado"].isoformat(), "ultimo_uso": r["ultimo_uso"].isoformat() if r["ultimo_uso"] else None,
            "revocado": r["revocado"].isoformat() if r["revocado"] else None, "estado": estado, "dueno": r["dueno"], "dueno_id": str(r["usuario_id"])}


_SQL = ("SELECT t.id, t.usuario_id, t.nombre, t.prefijo, t.scopes, t.ips, t.vence, t.creado, t.ultimo_uso, t.revocado, u.nombre AS dueno "
        "FROM tokens_admin t JOIN usuarios u ON u.id = t.usuario_id ")


@router.get("")
async def listar(request: Request, _usuario=Depends(usuario_admin)):
    async with db.pool.acquire() as con:
        filas = await con.fetch(_SQL + "WHERE t.revocado IS NULL OR t.revocado > now() - interval '30 days' ORDER BY t.creado DESC LIMIT 200")
    return {"tokens": [_fila(f) for f in filas], "scopes": [{"id": k, "que": v} for k, v in mcp_admin.SCOPES.items()],
            "dias_max": config.TOKEN_ADMIN_DIAS_MAX, **conexion(request)}


@router.post("", status_code=201)
async def crear(datos: NuevoTokenAdmin, request: Request, usuario=Depends(usuario_admin)):
    _solo_navegador(request)
    malos = [s for s in datos.scopes if s not in mcp_admin.SCOPES]
    if malos:
        raise HTTPException(400, {"error": "Scopes desconocidos: %s." % ", ".join(malos), "code": "invalid_argument"})
    try:
        ips = mcp_admin.limpiar_ips(datos.ips)
    except ValueError as e:
        raise HTTPException(400, {"error": str(e), "code": "invalid_argument"}) from None
    token, h, prefijo = mcp_admin.nuevo_token()
    scopes = [s for s in mcp_admin.SCOPES if s in datos.scopes]
    async with db.pool.acquire() as con:
        n = await con.fetchval("SELECT count(*) FROM tokens_admin WHERE usuario_id = $1 AND revocado IS NULL AND vence > now()", usuario["id"])
        if n >= MAX_ACTIVOS:
            raise HTTPException(400, {"error": "Tienes %d tokens de desarrollo activos: revoca alguno." % n, "code": "resource_exhausted"})
        tid = await con.fetchval("INSERT INTO tokens_admin (usuario_id, nombre, hash, prefijo, scopes, ips, vence) VALUES ($1, $2, $3, $4, $5, $6, "
                                 "now() + make_interval(days => $7)) RETURNING id", usuario["id"], datos.nombre.strip(), h, prefijo, scopes, ips, datos.dias)
        f = await con.fetchrow(_SQL + "WHERE t.id = $1", tid)
        await auditar(con, "admin", "token_admin_crear", request, usuario_id=usuario["id"], actor_id=usuario["id"],
                      detalle={"token": f["nombre"], "scopes": scopes, "dias": datos.dias, "ips": ips})
    return _fila(f) | {"token": token} | conexion(request, token)


@router.delete("/{tid}")
async def revocar(tid: str, request: Request, usuario=Depends(usuario_admin)):
    _solo_navegador(request)
    async with db.pool.acquire() as con:
        f = await con.fetchrow("UPDATE tokens_admin SET revocado = now() WHERE id = $1 AND revocado IS NULL RETURNING nombre, usuario_id",
                               parsear_uuid(tid))
        if not f:
            raise HTTPException(404, {"error": "Ese token no existe o ya estaba revocado.", "code": "not_found"})
        await auditar(con, "admin", "token_admin_revocar", request, usuario_id=f["usuario_id"], actor_id=usuario["id"], detalle={"token": f["nombre"]})
    return {"ok": True}
