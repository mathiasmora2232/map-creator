"""Comprobación después de desplegar, sin datos personales: cuántos assets hay y si sus archivos siguen en disco.

    docker compose exec -T app python scripts/comprobar_despliegue.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import asyncpg  # noqa: E402

from app import config  # noqa: E402


async def main():
    c = await asyncpg.connect(os.environ["DATABASE_URL"])
    filas = await c.fetch("SELECT archivo FROM biblioteca_assets")
    vers = await c.fetch("SELECT archivo FROM asset_versiones")
    await c.close()
    falta = lambda rs: sum(1 for r in rs if not (config.DIR_ARCHIVOS / r["archivo"]).exists())  # noqa: E731
    print("archivos de assets: %d, faltan %d · versiones publicadas: %d, faltan %d" % (len(filas), falta(filas), len(vers), falta(vers)))
    print("texturas base: %d" % len(__import__("app.texturas", fromlist=["base"]).base()))


asyncio.run(main())
