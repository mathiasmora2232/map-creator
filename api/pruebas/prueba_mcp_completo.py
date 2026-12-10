"""Los 5 escenarios del encargo del MCP (docs/mcp/ENCARGO.md) y su criterio de terminado, con las herramientas del catálogo como las usaría
Claude desde el conector. Sin la API de Claude. Necesita el motor (servidor/ con OO_NUCLEO_URL), un servidor de PRUEBA con
OO_ADMINS=admin-prueba@prueba.test:
    python api/pruebas/prueba_mcp_completo.py http://127.0.0.1:8077

El escenario 5 visto desde la interfaz (el editor deshace un lote del MCP en Historial) está en
`node editor/pruebas/prueba_historial_nav.mjs <url>`; aquí se comprueba la misma ruta del servidor que usa ese botón.
"""
import asyncio
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
import json  # noqa: E402


def comprobar(cond, texto, extra=None):
    cliente.comprobar(bool(cond), texto + ("" if cond or extra is None else "  → " + json.dumps(extra, ensure_ascii=False, default=str)[:1500]))
from prueba_mcp_permisos import Mcp, cuenta  # noqa: E402


def caja(o):
    """(x mínima, x máxima) de un objeto de listar_objetos/ver_objeto, desde su huella."""
    xs = [p[0] for p in o["huella"]]
    return min(xs), max(xs)


async def main():
    ana, _ = cuenta("completo")
    tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "completo"})[1]["token"]
    async with Mcp(tok) as m:
        # ── criterio de terminado: listar, crear un mapa con assets, renderizar
        comprobar("_error" not in await m.llamar("listar_mapas"), "listar mapas")
        p = await m.llamar("crear_mapa", nombre="Escenarios", ancho=80, largo=60)
        pid = p["id"]
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": -10, "z": 0}, {"tipo": "banca", "x": 0, "z": 0},
                                                               {"tipo": "banca", "x": 10, "z": 0}, {"tipo": "farola", "x": 0, "z": 6}])
        comprobar(len(r.get("ids", [])) == 4 and isinstance(r.get("lote"), int), "crear un mapa con assets (un lote)", r)
        bancas, farola = r["ids"][:3], r["ids"][3]
        lotes = [r["lote"]]
        img = await m.s.call_tool("renderizar_mapa", {"mapa": pid, "px": 500})
        comprobar(any(getattr(c, "type", "") == "image" for c in img.content), "renderizar el mapa")

        # ── escenario 1: +20 m solo a la derecha en 3 objetos
        antes = {o["id"]: caja(o) for o in (await m.llamar("ver_objeto", mapa=pid, ids=bancas))["objetos"]}
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": i, "tamano": {"x": "+20"}, "ancla": "min"} for i in bancas])
        comprobar("_error" not in r and r.get("lote"), "escenario 1: +20 m a la derecha en 3 objetos, en un lote", r)
        lotes.append(r.get("lote"))
        despues = {o["id"]: caja(o) for o in (await m.llamar("ver_objeto", mapa=pid, ids=bancas))["objetos"]}
        bien = all(abs(despues[i][0] - antes[i][0]) < 0.01 and abs((despues[i][1] - despues[i][0]) - (antes[i][1] - antes[i][0]) - 20) < 0.01
                   for i in bancas)
        comprobar(bien, "…el lado izquierdo no se mueve y cada uno mide 20 m más", {"antes": antes, "despues": despues})

        # ── escenario 2: rectángulo → polígono de 5 puntos, moviendo el punto nuevo
        r = await m.llamar("crear_objeto", mapa=pid, tipo="plataforma", x=-20, z=-15, ancho=6, fondo=4)
        plat = r["ids"][0]
        lotes.append(r.get("lote"))
        v0 = (await m.llamar("ver_objeto", mapa=pid, ids=[plat]))["objetos"][0]["vertices_mundo"]
        r = await m.llamar("editar_vertices", mapa=pid, cambios=[{"id": plat, "accion": "insertar", "arista": 0, "t": 0.5},
                                                                 {"id": plat, "accion": "mover", "indice": 1, "dz": -2}])
        lotes.append(r.get("lote"))
        v1 = (await m.llamar("ver_objeto", mapa=pid, ids=[plat]))["objetos"][0]["vertices_mundo"]
        medio = [(v0[0][0] + v0[1][0]) / 2, (v0[0][1] + v0[1][1]) / 2 - 2]
        comprobar("_error" not in r and len(v0) == 4 and len(v1) == 5 and abs(v1[1][0] - medio[0]) < 0.01 and abs(v1[1][1] - medio[1]) < 0.01,
                  "escenario 2: el rectángulo pasa a 5 puntos y el nuevo se movió 2 m", {"antes": v0, "despues": v1})

        # ── escenario 3: prefab que actualiza sus copias menos las que tienen cambios locales
        r = await m.llamar("crear_asset_desde_seleccion", mapa=pid, ids=[bancas[0], farola], nombre="Banca con farola")
        pieza = r.get("id", "")
        comprobar(pieza, "crear un prefab desde la selección", r)
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"pieza": pieza, "x": -20, "z": 15}, {"pieza": pieza, "x": 0, "z": 15},
                                                               {"pieza": pieza, "x": 20, "z": 15}])
        lotes.append(r.get("lote"))
        copias = (await m.llamar("listar_objetos", mapa=pid, pieza=pieza))["objetos"]
        inst = {}
        for o in copias:
            inst.setdefault(o["pieza"]["copia"], []).append(o["id"])
        comprobar(len(inst) == 3, "tres copias enlazadas", copias)
        local, cambia, otra = sorted(inst)
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": inst[local][0], "color": "#aa0000"}])
        lotes.append(r.get("lote"))
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": i, "color": "#2255aa"} for i in inst[cambia]])
        lotes.append(r.get("lote"))
        r = await m.llamar("aplicar_override_a_prefab", mapa=pid, ins=cambia)
        comprobar("_error" not in r, "llevar los cambios de una copia al prefab", r)
        lotes.append(r.get("lote"))
        r = await m.llamar("editar_asset", asset=pieza, actualizar_copias=True)
        comprobar("_error" not in r, "actualizar las copias del prefab", r)
        lotes += [x.get("lote") for x in (r.get("copias") or r.get("actualizadas") or []) if isinstance(x, dict)]
        ahora = {}
        for o in (await m.llamar("listar_objetos", mapa=pid, pieza=pieza))["objetos"]:
            ahora.setdefault(o["pieza"]["copia"], []).append(o["id"])
        vs = {o["id"]: o for o in (await m.llamar("ver_objeto", mapa=pid, ids=ahora.get(local, []) + ahora.get(otra, [])))["objetos"]}

        def col(i):
            return vs[i].get("datos", {}).get("color")
        comprobar(inst[local][0] in vs and vs[inst[local][0]]["pieza"]["cambios_locales"] is True and col(inst[local][0]) == "#aa0000",
                  "escenario 3: la copia con cambios locales se salta y conserva su cambio", vs.get(inst[local][0]))
        comprobar(ahora.get(otra) and all(col(i) == "#2255aa" and vs[i]["pieza"]["cambios_locales"] is False for i in ahora[otra]),
                  "…y la otra copia se actualiza con el prefab", [vs.get(i) for i in ahora.get(otra, [])])

        # ── escenario 4: lote de 15 operaciones que falla en la 10 y no aplica nada
        n_antes = len((await m.llamar("listar_objetos", mapa=pid))["objetos"])
        v_antes = {o["id"]: o["v"] for o in (await m.llamar("listar_objetos", mapa=pid))["objetos"]}
        ops = [{"op": "mover", "ids": [bancas[j % 3]], "dx": 1} for j in range(9)] + [{"op": "mover", "ids": ["no-existe"], "dx": 1}] + \
              [{"op": "duplicar", "ids": [farola], "dx": 1} for _ in range(5)]
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=ops)
        lista = (await m.llamar("listar_objetos", mapa=pid))["objetos"]
        comprobar("_error" in r and ("Operación 9" in r["_error"] or "Operación 10" in r["_error"]) and len(lista) == n_antes
                  and {o["id"]: o["v"] for o in lista} == v_antes, "escenario 4: 15 operaciones, falla la 10 y no se aplica nada", r)

        # ── escenario 5: deshacer lo hecho por el MCP (la ruta que usa Historial del editor) y deshacer todo
        st, h = ana.j("GET", f"/api/proyectos/{pid}/historial")
        comprobar(st == 200 and any(x["id"] == lotes[1] for x in (h.get("lotes") if isinstance(h, dict) else h)), "Historial del editor ve los lotes del MCP", h)
        st, d = ana.j("POST", f"/api/proyectos/{pid}/historial/{lotes[1]}/deshacer")
        anchos = {o["id"]: caja(o) for o in (await m.llamar("ver_objeto", mapa=pid, ids=bancas))["objetos"]}
        comprobar(st == 200 and all(abs((anchos[i][1] - anchos[i][0]) - (antes[i][1] - antes[i][0])) < 0.01 for i in bancas),
                  "escenario 5: deshacer desde la interfaz el +20 m del MCP vuelve los anchos", d)
        lotes.remove(lotes[1])
        r = await m.llamar("deshacer", mapa=pid, lote=lotes[1])     # crear la plataforma: después se editaron sus vértices
        comprobar("_error" in r and "cambiaron" in r["_error"], "deshacer algo que se tocó después se niega y dice qué", r)
        fallos = []
        for lote in reversed([x for x in lotes if isinstance(x, int)]):
            r = await m.llamar("deshacer", mapa=pid, lote=lote)
            if "_error" in r:
                fallos.append((lote, r["_error"]))
        quedan = (await m.llamar("listar_objetos", mapa=pid))["objetos"]
        comprobar(not fallos and not quedan, "deshacer todo, del último al primero, deja el mapa vacío", {"fallos": fallos, "quedan": quedan})

    print("\nfallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    asyncio.run(main())
