"""Historial de publicaciones de modelos, piezas y personajes (tabla asset_publicaciones, migración 025): quién, cuándo, desde dónde
(web o MCP) y qué versión quedó pública. Lo apuntan las funciones de publicar/despublicar de biblioteca, piezas y personajes."""
from . import db


async def apuntar(con, clase: str, asset_id, accion: str, version, usuario_id, via: str = "web") -> None:
    await con.execute("INSERT INTO asset_publicaciones (clase, asset_id, accion, version, usuario_id, via) VALUES ($1, $2, $3, $4, $5, $6)",
                      clase, asset_id, accion, version, usuario_id, via if via in ("web", "mcp") else "web")


async def de(asset_id, n: int = 30) -> list[dict]:
    """Del más nuevo al más viejo."""
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT p.accion, p.version, p.via, p.creado, COALESCE(u.nombre, u.email) AS usuario FROM asset_publicaciones p "
                                "LEFT JOIN usuarios u ON u.id = p.usuario_id WHERE p.asset_id = $1 ORDER BY p.creado DESC, p.id DESC LIMIT $2",
                                asset_id, n)
    return [{"accion": f["accion"], "version": f["version"], "via": "MCP" if f["via"] == "mcp" else "web", "usuario": f["usuario"],
             "fecha": f["creado"].isoformat()} for f in filas]
