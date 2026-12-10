"""Colocar y mover objetos sobre terreno con relieve (bug: los zombies quedaban bajo el suelo).

- Una y por debajo del terreno (p. ej. y=0 en una loma) se sube al terreno; sin y, va al terreno; «en_alto» respeta la y.
- Al moverlo en planta sigue igual de alto sobre el terreno, nunca debajo.
- El revisor encuentra lo enterrado y lo sube solo.

Contra un servidor de PRUEBA (crea un usuario y un proyecto); necesita el paquete `mcp` (la imagen de la app lo trae):
    python prueba_relieve.py http://127.0.0.1:8000
"""
import asyncio
import base64
import json
import struct
import sys
import time

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import BASE, Cliente, comprobar  # noqa: E402

from mcp import ClientSession  # noqa: E402
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client  # noqa: E402

sufijo = str(int(time.time() * 1000))


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    st, t = c.j("POST", "/api/cuenta/tokens", {"nombre": "Claude Code"})
    comprobar(st == 201 and t["token"].startswith("mc_") and len(t["token"]) > 30, "%s crea un token de acceso" % nombre)
    return c, t


class Mcp:
    """Una sesión MCP con un token."""
    def __init__(self, token):
        self.token = token

    async def __aenter__(self):
        self.http = create_mcp_http_client(headers={"Authorization": "Bearer " + self.token})
        self._t = streamable_http_client(BASE + "/mcp", http_client=self.http)
        r, w = (await self._t.__aenter__())[:2]
        self.s = ClientSession(r, w)
        await self.s.__aenter__()
        await self.s.initialize()
        return self

    async def __aexit__(self, *a):
        await self.s.__aexit__(*a)
        await self._t.__aexit__(*a)
        await self.http.aclose()

    async def llamar(self, _herramienta, **args):
        r = await self.s.call_tool(_herramienta, args)
        texto = "".join(getattr(c, "text", "") for c in r.content)
        if getattr(r, "is_error", False):
            return {"_error": texto}
        sc = getattr(r, "structured_content", None)
        if isinstance(sc, dict) and "result" in sc and len(sc) == 1:
            sc = sc["result"]
        return sc if isinstance(sc, dict) else json.loads(texto)


def loma(x, z):
    """Una loma de 3 m en (10, 0) que baja hasta 0 a 8 m del centro."""
    d = ((x - 10) ** 2 + z ** 2) ** 0.5
    return max(0.0, 3 * (1 - d / 8))


def terreno(lado=60, paso=1):
    n = lado // paso + 1
    a = [round(loma(-lado / 2 + i * paso, -lado / 2 + j * paso) * 100) for j in range(n) for i in range(n)]
    return {"x0": -lado / 2, "z0": -lado / 2, "paso": paso, "nx": n, "nz": n, "alturas": base64.b64encode(struct.pack("<%dh" % len(a), *a)).decode(), "agua": -1}


async def main():
    ana, t = cuenta("Relieve")
    async with Mcp(t["token"]) as m:
        p = await m.llamar("crear_mapa", nombre="Loma", ancho=60, largo=40)
        pid, mapa = p["id"], p["mapa_interno"]
        st, _ = ana.j("PUT", "/api/db/terreno/hm-" + mapa, dict(terreno(), mapa=mapa), cab={"X-OO-Proyecto": pid})
        comprobar(st == 200, "guarda un terreno con una loma de 3 m (%s)" % st)

        r = await m.llamar("colocar_asset", mapa=pid, objetos=[
            {"tipo": "banca", "x": 10, "z": 0, "y": 0, "nombre": "Con y=0 en la cima"},
            {"tipo": "banca", "x": 12, "z": 0, "nombre": "Sin y en la ladera"},
            {"tipo": "banca", "x": 10, "z": 0, "y": 6, "en_alto": True, "nombre": "En alto"},
            {"tipo": "banca", "x": -10, "z": 0, "y": 0, "nombre": "En el llano"}])
        comprobar(r.get("colocados") == 4, "coloca 4 objetos (%s)" % str(r)[:200])
        ids = r["ids"]
        v = await m.llamar("listar_objetos", mapa=pid)
        ys = {o["id"]: o.get("y") for o in v["objetos"]}
        comprobar(abs(ys[ids[0]] - 3) < 0.05, "y=0 en la cima de la loma: queda apoyado a 3 m, no enterrado (%s)" % ys[ids[0]])
        comprobar(abs(ys[ids[1]] - loma(12, 0)) < 0.1, "sin y en la ladera: a la altura del terreno (%s)" % ys[ids[1]])
        comprobar(abs(ys[ids[2]] - 6) < 0.01, "en_alto respeta la y pedida (%s)" % ys[ids[2]])
        comprobar(abs(ys[ids[3]]) < 0.01, "en el llano, y=0 sigue en 0 (%s)" % ys[ids[3]])

        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[3], "x": 10, "z": 0}, {"id": ids[0], "x": -10}])
        v = await m.llamar("listar_objetos", mapa=pid)
        ys = {o["id"]: o.get("y") for o in v["objetos"]}
        comprobar(abs(ys[ids[3]] - 3) < 0.05, "mover del llano a la cima: sube con el terreno (%s)" % ys[ids[3]])
        comprobar(abs(ys[ids[0]]) < 0.05, "mover de la cima al llano: baja con el terreno, no queda flotando (%s)" % ys[ids[0]])
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "y": -2}])
        v = await m.llamar("listar_objetos", mapa=pid)
        y1 = next(o["y"] for o in v["objetos"] if o["id"] == ids[1])
        comprobar(abs(y1 - loma(12, 0)) < 0.1, "pedir una y bajo el terreno no lo entierra (%s)" % y1)

        # algo enterrado que no puso por estas rutas (p. ej. guardado por el editor): el revisor lo encuentra y lo sube solo
        st, _ = ana.j("PUT", "/api/db/cambios/zombi", {"esquema": 2, "mapa": mapa, "accion": "agregar", "id_objeto": "zombi", "tipo": "objeto:caja",
                                                       "datos": {"x": 9, "y": 0, "z": 0, "sx": 0.5, "sy": 1.8, "sz": 0.4, "giroY": 0},
                                                       "props": {"ia": True, "nombre": "Zombi"}}, cab={"X-OO-Proyecto": pid})
        rv = await m.llamar("revisar_mapa", mapa=pid, dry_run=False)
        txt = str(rv)
        v = await m.llamar("listar_objetos", mapa=pid)
        yz = next((o["y"] for o in v["objetos"] if o["id"] == "zombi"), None)
        comprobar("hundido" in txt or "apoyado" in txt, "el revisor ve el zombi enterrado (%s)" % txt[:300])
        comprobar(yz is not None and abs(yz - loma(9, 0)) < 0.15, "…y lo sube al terreno solo (%s)" % yz)

        # objetos de juego en una ladera de 60° (informe de Unity, punto 8): aviso al colocar y bajar_a_caminable
        p2 = await m.llamar("crear_mapa", nombre="Acantilado", ancho=60, largo=40)
        pid2, mapa2 = p2["id"], p2["mapa_interno"]
        cuesta = lambda x, z: 0 if x < 5 else min(5, x - 5) * 1.732  # noqa: E731
        n = 61
        a2 = [round(cuesta(-30 + i, -30 + j) * 100) for j in range(n) for i in range(n)]
        st, _ = ana.j("PUT", "/api/db/terreno/hm-" + mapa2, {"x0": -30, "z0": -30, "paso": 1, "nx": n, "nz": n, "agua": -1, "mapa": mapa2,
                                                            "alturas": base64.b64encode(struct.pack("<%dh" % len(a2), *a2)).decode()}, cab={"X-OO-Proyecto": pid2})
        comprobar(st == 200, "guarda un terreno con una cuesta de 60° (%s)" % st)
        r = await m.llamar("colocar_asset", mapa=pid2, objetos=[{"tipo": "caja_madera", "x": 7.5, "z": 0, "nombre": "LLAVE 3"},
                                                                {"tipo": "caja_madera", "x": -5, "z": 0, "nombre": "Cofre del patio"}])
        comprobar("ladera" in json.dumps(r, ensure_ascii=False) and "LLAVE 3" in json.dumps(r, ensure_ascii=False),
                  "al colocar la llave en la cuesta avisa de la ladera (%s)" % str(r.get("revision"))[:300])
        llave = r["ids"][0]
        e = await m.llamar("bajar_a_caminable", mapa=pid2, dry_run=True)
        comprobar(len(e.get("movidos", [])) == 1 and e["movidos"][0]["id"] == llave, "dry_run: movería solo la llave (%s)" % str(e)[:300])
        v = await m.llamar("listar_objetos", mapa=pid2)
        comprobar(abs(next(o["x"] for o in v["objetos"] if o["id"] == llave) - 7.5) < 0.01, "dry_run no mueve nada")
        e = await m.llamar("bajar_a_caminable", mapa=pid2)
        v = await m.llamar("listar_objetos", mapa=pid2)
        o = next(o for o in v["objetos"] if o["id"] == llave)
        comprobar((o["x"] <= 4.5 or o["x"] >= 10.5) and abs(o["y"] - cuesta(o["x"], o["z"])) < 0.1,
                  "bajar_a_caminable la deja fuera de la cuesta y apoyada en el terreno (%s, %s)" % (o["x"], o["y"]))
        rv = await m.llamar("revisar_mapa", mapa=pid2)
        comprobar("ladera" not in json.dumps(rv, ensure_ascii=False), "después, revisar_mapa ya no avisa de laderas")
        e = await m.llamar("deshacer", mapa=pid2)
        v = await m.llamar("listar_objetos", mapa=pid2)
        comprobar(abs(next(o["x"] for o in v["objetos"] if o["id"] == llave) - 7.5) < 0.01, "deshacer la devuelve (%s)" % str(e)[:200])

    print("\nfallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    asyncio.run(main())
