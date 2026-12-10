"""Permisos por sección y registro de actividad en las herramientas del MCP (por token y desde el chat del panel). Con el Claude falso.

Antes, las herramientas no miraban los permisos por sección: alguien con «Mapas: ver» podía editar por el MCP, y lo que se hacía por el
MCP no quedaba en el registro. Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test y el Claude falso:
    python api/pruebas/prueba_mcp_permisos.py http://127.0.0.1:8077
"""
import asyncio
import json
import sys
import time

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import BASE, Cliente, comprobar  # noqa: E402

from mcp import ClientSession  # noqa: E402
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
ADMIN = "admin-prueba@prueba.test"
SES = "/api/asistente/sesiones"


def cuenta(nombre, email=None):
    c, email = Cliente(), email or f"{nombre}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    if st == 409:
        st, u = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, c.j("GET", "/api/cuenta/yo")[1]["id"]


class Mcp:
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

    async def llamar(self, _h, **args):
        try:
            r = await self.s.call_tool(_h, args)
        except Exception as e:   # p. ej. 401 de la cuenta suspendida: ni llega a la herramienta
            return {"_error": "rechazada: %s" % e}
        texto = "".join(getattr(c, "text", "") for c in r.content)
        if getattr(r, "is_error", False):
            return {"_error": texto}
        sc = getattr(r, "structured_content", None)
        if isinstance(sc, dict) and "result" in sc and len(sc) == 1:
            sc = sc["result"]
        return sc if isinstance(sc, dict) else json.loads(texto)


def permisos(adm, uid, p):
    st, _ = adm.j("PATCH", f"/api/admin/usuarios/{uid}", {"permisos": p})
    assert st == 200, st


def turno(c, texto):
    st, s = c.j("POST", SES, {})
    assert st == 201, (st, s)
    st, r = c.j("POST", "/api/asistente", {"version": 2, "sesion": s["id"], "desde": 0, "mensaje": texto})
    assert st == 202, (st, r)
    fin = time.time() + 30
    while time.time() < fin:
        v = c.j("GET", SES + "/" + s["id"])[1]
        if v.get("encargo") and v["encargo"]["estado"] in ("terminado", "detenido", "error", "esperando"):
            return v
        time.sleep(0.25)
    return None


async def main():
    adm, _ = cuenta("Admin", ADMIN)
    cami, cami_id = cuenta("cami")
    st, tok = cami.j("POST", "/api/cuenta/tokens", {"nombre": "Claude Code"})
    assert st == 201, (st, tok)
    st, p = cami.j("POST", "/api/proyectos", {"nombre": "Plaza", "plantilla": "vacio"})
    assert st == 201, (st, p)
    pid = p["id"]

    async with Mcp(tok["token"]) as m:
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 1, "z": 1}])
        comprobar("_error" not in r and r.get("colocados") == 1, "con todos los permisos, coloca por el MCP")
        oid = (r.get("ids") or [""])[0]

        # ── «Mapas: ver»: solo leer
        permisos(adm, cami_id, {"mapas": "ver"})
        comprobar("_error" not in await m.llamar("ver_mapa", mapa=pid), "con «Mapas: ver» sigue viendo el mapa")
        comprobar("_error" not in await m.llamar("listar_objetos", mapa=pid), "…y listando sus objetos")
        for h, args in (("colocar_asset", {"mapa": pid, "objetos": [{"tipo": "banca", "x": 3, "z": 3}]}),
                        ("editar_objetos", {"mapa": pid, "cambios": [{"id": oid, "x": 5}]}),
                        ("borrar_objetos", {"mapa": pid, "ids": [oid]}),
                        ("crear_mapa", {"nombre": "Otro"}),
                        ("editar_mapa", {"mapa": pid, "nombre": "Cambiado"}),
                        ("guardar_version", {"mapa": pid, "nombre": "v"}),
                        ("revisar_mapa", {"mapa": pid, "dry_run": False}),
                        ("crear_capa", {"mapa": pid, "nombre": "Fondo"}),
                        ("deshacer", {"mapa": pid})):
            r = await m.llamar(h, **args)
            comprobar("Mapas" in r.get("_error", "") and "administrador" in r.get("_error", ""), f"…pero no {h} (mensaje claro): " + str(r.get("_error", r))[:150])
        comprobar("_error" not in await m.llamar("revisar_mapa", mapa=pid), "…revisar sin aplicar sí (solo lee)")
        objs = (await m.llamar("listar_objetos", mapa=pid)).get("objetos", [])
        comprobar(len(objs) == 1 and objs[0]["x"] == 1, "el mapa quedó igual")

        # ── otras secciones
        permisos(adm, cami_id, {"mapas": None, "assets": "ver"})
        r = await m.llamar("crear_asset", nombre="Cubo", piezas=[{"forma": "caja", "centro": [0, 0.5, 0], "tamano": [1, 1, 1]}])
        comprobar("Mis assets" in r.get("_error", ""), "con «Mis assets: ver» no crea modelos por el MCP")
        permisos(adm, cami_id, {"biblioteca": "ninguno", "assets": "ninguno"})
        comprobar("_error" in await m.llamar("listar_assets", clase="modelo"), "sin biblioteca ni assets no busca en la biblioteca")
        permisos(adm, cami_id, {"biblioteca": None, "assets": None, "exportar": "ninguno"})
        comprobar("Exportar" in (await m.llamar("exportar_mapa", mapa=pid)).get("_error", ""), "sin «Exportar» no exporta por el MCP")
        permisos(adm, cami_id, {"exportar": None, "piezas": "ninguno"})
        comprobar("Piezas" in (await m.llamar("listar_assets", clase="pieza")).get("_error", ""), "sin «Piezas» no busca piezas")
        permisos(adm, cami_id, {"piezas": None, "juegos": "ver"})
        comprobar("Juegos" in (await m.llamar("crear_juego", titulo="J")).get("_error", ""), "con «Juegos: ver» no crea juegos")
        permisos(adm, cami_id, {"juegos": None, "personajes": "ninguno"})
        comprobar("Personajes" in (await m.llamar("buscar_personajes")).get("_error", ""), "sin «Personajes» no busca personajes")
        permisos(adm, cami_id, {"personajes": None})

        # ── vuelve a poder, sin tocar el token
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": oid, "x": 4}], dry_run=True)
        comprobar("_error" not in r and r.get("ensayo"), "dry_run dice qué cambiaría…")
        objs = (await m.llamar("listar_objetos", mapa=pid)).get("objetos", [])
        comprobar(objs and objs[0]["x"] == 1, "…sin tocar nada")
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": oid, "x": 4}])
        comprobar("_error" not in r, "con los permisos de vuelta, edita (los permisos se leen en cada llamada)")

        # ── cuenta suspendida: el token deja de valer también dentro de una sesión ya abierta
        adm.j("PATCH", f"/api/admin/usuarios/{cami_id}", {"suspendido": True})
        comprobar("_error" in await m.llamar("listar_mapas"), "con la cuenta suspendida, el MCP no responde nada")
        adm.j("PATCH", f"/api/admin/usuarios/{cami_id}", {"suspendido": False})
    cami, _ = cuenta("cami")   # suspender cierra sus sesiones: vuelve a entrar

    # ── chat del panel (no pasa por el middleware): mismas reglas
    def parques():
        return sum(1 for x in cami.j("GET", "/api/proyectos")[1] if x["nombre"].startswith("Parque falso"))
    permisos(adm, cami_id, {"mapas": "ver"})
    v = turno(cami, "crea un mapa")
    comprobar(v is not None, "el chat del panel responde (Claude falso)")
    comprobar(parques() == 0, "desde el chat del panel, con «Mapas: ver», la IA no crea mapas")
    permisos(adm, cami_id, {"mapas": None})
    turno(cami, "crea un mapa")
    comprobar(parques() == 1, "con «Mapas: editar», la IA del chat sí lo crea")

    # ── registro de actividad
    st, a = adm.j("GET", f"/api/admin/auditoria?tipo=plataforma&usuario={cami_id}&evento=mcp_herramienta&limite=50")
    evs = a.get("eventos", []) if st == 200 else []
    herr = [(e["detalle"] or {}).get("herramienta") for e in evs]
    comprobar("colocar_asset" in herr and "editar_objetos" in herr, "lo que hizo por el MCP queda en el registro, con la herramienta: " + str(herr))
    comprobar(any((e["detalle"] or {}).get("via") == "asistente" and (e["detalle"] or {}).get("herramienta") == "crear_mapa" for e in evs),
              "…y lo del chat del panel, marcado como asistente")
    comprobar(any((e["detalle"] or {}).get("mapa") == pid for e in evs), "…con el mapa")
    comprobar(not any(h in ("listar_objetos", "ver_mapa", "revisar_mapa") for h in herr), "leer no llena el registro")
    comprobar(herr.count("editar_objetos") == 1, "lo denegado no se apunta como hecho")
    st, op = adm.j("GET", "/api/admin/opciones")
    comprobar(st != 200 or "mcp_herramienta" in json.dumps(op), "el panel tiene el texto del evento")


if __name__ == "__main__":
    asyncio.run(main())
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)
