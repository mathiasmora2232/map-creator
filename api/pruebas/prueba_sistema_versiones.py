"""Modelos de sistema de la Biblioteca: cada cambio de archivo deja una versión fija nueva y no pisa la anterior.
Se corre dentro del contenedor de la app (usa su base): podman cp api/pruebas/prueba_sistema_versiones.py <app>:/tmp/ && podman exec -w /srv/api <app> python /tmp/prueba_sistema_versiones.py
(con nucleo/pruebas/mueble.glb copiado a /tmp/bib-prueba/silla_base.glb)."""
import asyncio, os, sys
sys.path.insert(0, '/srv/api')
from app import config, db
from app.rutas import biblioteca as b
async def main():
    await db.abrir()
    async with db.pool.acquire() as c: await c.execute("DELETE FROM biblioteca_assets WHERE clave='sistema/silla_base.glb'")
    from pathlib import Path; config.DIR_BIBLIOTECA = Path('/tmp/bib-prueba')
    q = "SELECT a.version, (SELECT array_agg(v.version ORDER BY v.version) FROM asset_versiones v WHERE v.asset_id=a.id) FROM biblioteca_assets a WHERE clave='sistema/silla_base.glb'"
    await b.sincronizar_sistema()
    async with db.pool.acquire() as c: r1 = await c.fetchrow(q)
    await b.sincronizar_sistema()
    async with db.pool.acquire() as c: r2 = await c.fetchrow(q)
    open('/tmp/bib-prueba/silla_base.glb', 'ab').write(b'    ')
    await b.sincronizar_sistema()
    async with db.pool.acquire() as c:
        r3 = await c.fetchrow(q); arch = await c.fetch("SELECT v.version, v.archivo FROM asset_versiones v JOIN biblioteca_assets a ON a.id=v.asset_id WHERE clave='sistema/silla_base.glb'")
        ok_arch = all((config.DIR_ARCHIVOS / x['archivo']).is_file() for x in arch)
        distintos = len({(config.DIR_ARCHIVOS / x['archivo']).stat().st_size for x in arch}) == 2
        await c.execute("DELETE FROM biblioteca_assets WHERE clave='sistema/silla_base.glb'")
    print(tuple(r1), tuple(r2), tuple(r3), ok_arch, distintos)
    assert r1[0] == 1 and r2[0] == 1 and r3[0] == 2 and list(r3[1]) == [1, 2] and ok_arch and distintos
    print('BIEN versiones de sistema')
asyncio.run(main())
