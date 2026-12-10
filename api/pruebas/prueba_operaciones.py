"""Motor de operaciones por el MCP (aplicar_operaciones, listar_operaciones, deshacer), historial por lotes, papelera de objetos y
si_version. Escenarios 1 a 4 del encargo del MCP (docs/mcp/ENCARGO.md) contra un servidor de PRUEBA con el servicio «puerta» al lado
(OO_NUCLEO_URL) y OO_ADMINS=admin-prueba@prueba.test:
    python api/pruebas/prueba_operaciones.py http://127.0.0.1:8077
"""
import asyncio
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from prueba_mcp_permisos import ADMIN, Mcp, cuenta, permisos  # noqa: E402


def comprobar(cond, texto, extra=None):
    cliente.comprobar(cond, texto if cond or extra is None else "%s → %s" % (texto, str(extra)[:400]))


def objetos(lista):
    return {o["id"]: o for o in lista.get("objetos", [])}


async def main():
    adm, _ = cuenta("Admin", ADMIN)
    ana, ana_id = cuenta("ana")
    st, tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "Claude"})
    assert st == 201, (st, tok)
    st, p = ana.j("POST", "/api/proyectos", {"nombre": "Taller", "plantilla": "vacio"})
    assert st == 201, (st, p)
    pid = p["id"]

    async with Mcp(tok["token"]) as m:
        reg = await m.llamar("listar_operaciones")
        nombres = {o["nombre"] for o in reg.get("operaciones", [])}
        comprobar({"escalar", "mover_vertice", "actualizar_copias", "agrupar"} <= nombres, "listar_operaciones trae el registro del motor")
        comprobar(all(o.get("esquema", {}).get("type") == "object" for o in reg["operaciones"]), "cada operación lleva su esquema JSON")

        r = await m.llamar("colocar_objetos", proyecto=pid, objetos=[{"tipo": "banca", "x": x, "z": z} for x, z in ((0, 0), (0, 5), (3, 10))])
        ids = r["ids"]
        antes = objetos(await m.llamar("listar_objetos", proyecto=pid))

        # ── escenario 1: «+20» solo a la derecha en 3 objetos, con ensayo primero
        op = [{"op": "escalar", "ids": ids, "eje": "x", "valor": "+20", "ancla": "min"}]
        e = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=op, ensayo=True)
        comprobar(e.get("ensayo") and len(e.get("diff", [])) == 3, "ensayo: dice qué cambiaría (3 objetos)", e)
        comprobar(objetos(await m.llamar("listar_objetos", proyecto=pid)) == antes, "…y no toca nada")
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=op)
        comprobar("_error" not in r and r.get("lote") and r["cambios"] == 3, "escenario 1: escala los 3 en un lote", r)
        ancho = r["resultados"][0]
        despues = objetos(await m.llamar("listar_objetos", proyecto=pid))
        izq = lambda o: o["x"] - o["tamano_m"][0] / 2   # noqa: E731
        izq0 = min(izq(antes[i]) for i in ids)
        comprobar(abs(min(izq(despues[i]) for i in ids) - izq0) < 0.01, "…el lado izquierdo queda quieto")
        der = max(izq(despues[i]) + despues[i]["tamano_m"][0] for i in ids)
        comprobar(abs(der - izq0 - ancho) < 0.01 and ancho > 20, "…y el conjunto mide 20 m más (%s m)" % ancho)
        versiones = r["objetos"]
        comprobar(set(versiones) == set(ids), "devuelve la versión de cada objeto tocado")

        # ── si_version: con la versión de ahora sí; con una vieja, conflicto
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}],
                           si_version={ids[0]: versiones[ids[0]]})
        comprobar("_error" not in r, "si_version al día: aplica", r)
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}],
                           si_version={ids[0]: versiones[ids[0]]})
        comprobar("cambiaron" in r.get("_error", ""), "si_version vieja: no pisa y lo dice", r)

        # ── escenario 4: 15 operaciones, la décima falla → nada
        foto = objetos(await m.llamar("listar_objetos", proyecto=pid))
        ops = [{"op": "mover", "ids": [ids[1]], "dx": 1} for _ in range(15)]
        ops[9] = {"op": "mover_vertice", "id": ids[1], "indice": 0, "x": 1}
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=ops)
        comprobar("Operación 9" in r.get("_error", "") and "No se aplicó nada" in r["_error"], "escenario 4: dice cuál falló", r)
        comprobar(objetos(await m.llamar("listar_objetos", proyecto=pid)) == foto, "…y no se aplicó ninguna")

        # ── escenario 2: suelo rectangular → polígono de 5 puntos moviendo el nuevo
        r = await m.llamar("construir", proyecto=pid, pisos=[{"x": 20, "z": 20, "ancho": 10, "fondo": 6}])
        suelo = r["ids"][0]
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[
            {"op": "insertar_vertice", "id": suelo, "arista": 1}, {"op": "mover_vertice", "id": suelo, "indice": 2, "x": "+3"}])
        comprobar("_error" not in r and r["resultados"][0] == 2, "escenario 2: inserta el punto 2 y lo mueve", r)

        # ── deshacer: el último lote vuelve atrás; si alguien tocó después, avisa
        r = await m.llamar("deshacer", proyecto=pid)
        comprobar(r.get("deshecho") and r["cambios"] == 1, "deshacer el último lote (el suelo)", r)
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "girar", "ids": [ids[2]], "grados": 90, "pivote": "propio"}])
        lote = r["lote"]
        await m.llamar("editar_objetos", proyecto=pid, cambios=[{"id": ids[2], "x": 50}])
        r = await m.llamar("deshacer", proyecto=pid, lote=lote)
        comprobar("después cambiaron" in r.get("_error", ""), "deshacer no pisa lo que se cambió después", r)

        # ── borrar → papelera → restaurar; historial
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "borrar", "ids": [ids[2]]}])
        comprobar(r.get("borrados") == [ids[2]], "borrar por operaciones", r)
        st, pap = ana.j("GET", f"/api/proyectos/{pid}/papelera-objetos")
        en = [x for x in pap.get("objetos", []) if x["objeto"] == ids[2]]
        comprobar(st == 200 and len(en) == 1, "lo borrado queda en la papelera de objetos", pap)
        st, rr = ana.j("POST", f"/api/proyectos/{pid}/papelera-objetos/restaurar", {"ids": [en[0]["id"]]})
        comprobar(st == 200 and rr["restaurados"] == [ids[2]], "…y se restaura", rr)
        comprobar(ids[2] in objetos(await m.llamar("listar_objetos", proyecto=pid)), "…con su id de antes")
        st, h = ana.j("GET", f"/api/proyectos/{pid}/historial")
        lotes = h.get("lotes", [])
        comprobar(st == 200 and len(lotes) >= 6 and lotes[0]["herramienta"] == "restaurar", "historial: lotes del más nuevo al más viejo", lotes[:2])
        comprobar(any(x["deshecho"] for x in lotes) and all(x["via"] in ("mcp", "editor") for x in lotes), "…con quién lo hizo y si se deshizo")

        # ── grupos y capas
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[
            {"op": "crear_capa", "nombre": "Mobiliario"}, {"op": "editar", "ids": ids[:2], "capa": "Mobiliario"},
            {"op": "agrupar", "ids": ids[:2], "nombre": "Bancas"}])
        comprobar("_error" not in r and r["resultados"][0] == "capa-mobiliario", "crear capa, mover a ella y agrupar en un lote", r)
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "editar_capa", "capa": "Mobiliario", "bloqueada": True},
                                                                            {"op": "mover", "ids": [ids[0]], "dx": 1}])
        comprobar("bloqueada" in r.get("_error", ""), "una capa bloqueada no deja mover sus objetos", r)

        # ── permisos: con «Mapas: ver» no aplica; las operaciones de piezas piden «Piezas»
        permisos(adm, ana_id, {"mapas": "ver"})
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}])
        comprobar("_error" in r, "con «Mapas: ver» no se aplican operaciones")
        comprobar("_error" not in await m.llamar("listar_operaciones"), "…pero sí se listan")
        permisos(adm, ana_id, {"mapas": "editar", "piezas": "ninguno"})
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "insertar_pieza", "pieza": "x", "x": 0, "z": 0}])
        comprobar("_error" in r and "iezas" in r["_error"], "sin «Piezas» no inserta piezas", r)
        permisos(adm, ana_id, {"mapas": "editar", "piezas": "editar"})

        # ── escenario 3: pieza con copias; actualizar salta la que tiene cambios locales
        r = await m.llamar("guardar_pieza", proyecto=pid, ids=ids[:2], nombre="Par de bancas")
        comprobar("id" in r, "guardar una pieza desde el mapa", r)
        pieza = r.get("id", "")
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[
            {"op": "insertar_pieza", "pieza": pieza, "x": 60, "z": 0}, {"op": "insertar_pieza", "pieza": pieza, "x": 80, "z": 0}])
        comprobar("_error" not in r and len(r["resultados"]) == 2, "inserta dos copias enlazadas", r)
        c1, c2 = r["resultados"]
        await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "editar", "ids": [c2["ids"][0]], "datos": {"sx": "+1"}}])
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "aplicar_copia", "ins": c1["ins"]}])
        comprobar("_error" not in r and r["resultados"][0]["version"] == 2, "aplicar una copia a la pieza sube su versión", r)
        r = await m.llamar("aplicar_operaciones", proyecto=pid, operaciones=[{"op": "actualizar_copias", "pieza": pieza}])
        comprobar("_error" not in r and r["resultados"][0]["saltadas"] == [c2["ins"]], "actualizar_copias salta la que tiene cambios locales", r)


asyncio.run(main())
print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
