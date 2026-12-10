"""Motor de operaciones por el MCP (aplicar_operaciones, listar_operaciones, deshacer), historial por lotes, papelera de objetos y
si_version. Escenarios 1 a 4 del encargo del MCP (docs/mcp/ENCARGO.md) contra un servidor de PRUEBA con el servicio «puerta» al lado
(OO_NUCLEO_URL) y OO_ADMINS=admin-prueba@prueba.test:
    python api/pruebas/prueba_operaciones.py http://127.0.0.1:8077
"""
import asyncio
import json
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

        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": x, "z": z} for x, z in ((0, 0), (0, 5), (3, 10))])
        ids = r["ids"]
        antes = objetos(await m.llamar("listar_objetos", mapa=pid))

        # ── escenario 1: «+20» solo a la derecha en 3 objetos, con ensayo primero
        op = [{"op": "escalar", "ids": ids, "eje": "x", "valor": "+20", "ancla": "min"}]
        e = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=op, dry_run=True)
        comprobar(e.get("ensayo") and len(e.get("diff", [])) == 3, "dry_run: dice qué cambiaría (3 objetos)", e)
        comprobar(objetos(await m.llamar("listar_objetos", mapa=pid)) == antes, "…y no toca nada")
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=op)
        comprobar("_error" not in r and r.get("lote") and r["cambios"] == 3, "escenario 1: escala los 3 en un lote", r)
        ancho = r["resultados"][0]
        despues = objetos(await m.llamar("listar_objetos", mapa=pid))
        izq = lambda o: o["x"] - o["tamano_m"][0] / 2   # noqa: E731
        izq0 = min(izq(antes[i]) for i in ids)
        comprobar(abs(min(izq(despues[i]) for i in ids) - izq0) < 0.01, "…el lado izquierdo queda quieto")
        der = max(izq(despues[i]) + despues[i]["tamano_m"][0] for i in ids)
        comprobar(abs(der - izq0 - ancho) < 0.01 and ancho > 20, "…y el conjunto mide 20 m más (%s m)" % ancho)
        versiones = r["objetos"]
        comprobar(set(versiones) == set(ids), "devuelve la versión de cada objeto tocado")

        # ── si_version: con la versión de ahora sí; con una vieja, conflicto
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}],
                           si_version={ids[0]: versiones[ids[0]]})
        comprobar("_error" not in r, "si_version al día: aplica", r)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}],
                           si_version={ids[0]: versiones[ids[0]]})
        comprobar("cambiaron" in r.get("_error", ""), "si_version vieja: no pisa y lo dice", r)

        # ── escenario 4: 15 operaciones, la décima falla → nada
        foto = objetos(await m.llamar("listar_objetos", mapa=pid))
        ops = [{"op": "mover", "ids": [ids[1]], "dx": 1} for _ in range(15)]
        ops[9] = {"op": "mover_vertice", "id": ids[1], "indice": 0, "x": 1}
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=ops)
        comprobar("Operación 10 de " in r.get("_error", "") and "No se aplicó nada" in r["_error"], "escenario 4: dice cuál falló", r)
        comprobar(objetos(await m.llamar("listar_objetos", mapa=pid)) == foto, "…y no se aplicó ninguna")

        # ── escenario 2: suelo rectangular → polígono de 5 puntos moviendo el nuevo
        r = await m.llamar("construir", mapa=pid, pisos=[{"x": 20, "z": 20, "ancho": 10, "fondo": 6}])
        suelo = r["ids"][0]
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[
            {"op": "insertar_vertice", "id": suelo, "arista": 1}, {"op": "mover_vertice", "id": suelo, "indice": 2, "x": "+3"}])
        comprobar("_error" not in r and r["resultados"][0] == 2, "escenario 2: inserta el punto 2 y lo mueve", r)

        # ── deshacer: el último lote vuelve atrás; si alguien tocó después, avisa
        r = await m.llamar("deshacer", mapa=pid)
        comprobar(r.get("deshecho") and r["cambios"] == 1, "deshacer el último lote (el suelo)", r)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "girar", "ids": [ids[2]], "grados": 90, "pivote": "propio"}])
        lote = r["lote"]
        await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[2], "x": 50}])
        r = await m.llamar("deshacer", mapa=pid, lote=lote)
        comprobar("después cambiaron" in r.get("_error", ""), "deshacer no pisa lo que se cambió después", r)

        # ── borrar → papelera → restaurar; historial
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "borrar", "ids": [ids[2]]}])
        comprobar(r.get("borrados") == [ids[2]], "borrar por operaciones", r)
        st, pap = ana.j("GET", f"/api/proyectos/{pid}/papelera-objetos")
        en = [x for x in pap.get("objetos", []) if x["objeto"] == ids[2]]
        comprobar(st == 200 and len(en) == 1, "lo borrado queda en la papelera de objetos", pap)
        st, rr = ana.j("POST", f"/api/proyectos/{pid}/papelera-objetos/restaurar", {"ids": [en[0]["id"]]})
        comprobar(st == 200 and rr["restaurados"] == [ids[2]], "…y se restaura", rr)
        comprobar(ids[2] in objetos(await m.llamar("listar_objetos", mapa=pid)), "…con su id de antes")
        st, h = ana.j("GET", f"/api/proyectos/{pid}/historial")
        lotes = h.get("lotes", [])
        comprobar(st == 200 and len(lotes) >= 6 and lotes[0]["herramienta"] == "restaurar", "historial: lotes del más nuevo al más viejo", lotes[:2])
        comprobar(any(x["deshecho"] for x in lotes) and all(x["via"] in ("mcp", "editor") for x in lotes), "…con quién lo hizo y si se deshizo")

        # ── grupos y capas
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[
            {"op": "crear_capa", "nombre": "Mobiliario"}, {"op": "editar", "ids": ids[:2], "capa": "Mobiliario"},
            {"op": "agrupar", "ids": ids[:2], "nombre": "Bancas"}])
        comprobar("_error" not in r and r["resultados"][0] == "capa-mobiliario", "crear capa, mover a ella y agrupar en un lote", r)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "editar_capa", "capa": "Mobiliario", "bloqueada": True},
                                                                            {"op": "mover", "ids": [ids[0]], "dx": 1}])
        comprobar("bloqueada" in r.get("_error", ""), "una capa bloqueada no deja mover sus objetos", r)

        # ── permisos: con «Mapas: ver» no aplica; las operaciones de piezas piden «Piezas»
        permisos(adm, ana_id, {"mapas": "ver"})
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "mover", "ids": [ids[0]], "dx": 1}])
        comprobar("_error" in r, "con «Mapas: ver» no se aplican operaciones")
        comprobar("_error" not in await m.llamar("listar_operaciones"), "…pero sí se listan")
        permisos(adm, ana_id, {"mapas": "editar", "piezas": "ninguno"})
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "insertar_pieza", "pieza": "x", "x": 0, "z": 0}])
        comprobar("_error" in r and "iezas" in r["_error"], "sin «Piezas» no inserta piezas", r)
        permisos(adm, ana_id, {"mapas": "editar", "piezas": "editar"})

        # ── escenario 3: pieza con copias; actualizar salta la que tiene cambios locales
        r = await m.llamar("crear_asset_desde_seleccion", mapa=pid, ids=ids[:2], nombre="Par de bancas")
        comprobar("id" in r, "guardar una pieza desde el mapa", r)
        pieza = r.get("id", "")
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[
            {"op": "insertar_pieza", "pieza": pieza, "x": 60, "z": 0}, {"op": "insertar_pieza", "pieza": pieza, "x": 80, "z": 0}])
        comprobar("_error" not in r and len(r["resultados"]) == 2, "inserta dos copias enlazadas", r)
        c1, c2 = r["resultados"]
        await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "editar", "ids": [c2["ids"][0]], "datos": {"sx": "+1"}}])
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "aplicar_copia", "ins": c1["ins"]}])
        comprobar("_error" not in r and r["resultados"][0]["version"] == 2, "aplicar una copia a la pieza sube su versión", r)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "actualizar_copias", "pieza": pieza}])
        comprobar("_error" not in r and r["resultados"][0]["saltadas"] == [c2["ins"]], "actualizar_copias salta la que tiene cambios locales", r)

        # ── fase 2: herramientas del catálogo que escriben con el motor
        v = await m.llamar("ver_objeto", mapa=pid, ids=[c2["ids"][0]])
        comprobar("_error" not in v and v["objetos"][0]["pieza"]["cambios_locales"] is True and v["objetos"][0]["v"], "ver_objeto: copia con cambios locales y versión", v)
        r = await m.llamar("editar_asset", asset=pieza, actualizar_copias=True)
        comprobar("_error" not in r and r["copias"] and r["copias"][0]["avisos"] is not None, "editar_asset(actualizar_copias) recorre los mapas con copias", r)
        r = await m.llamar("revertir_instancia", mapa=pid, ins=c2["ins"])
        nuevos = (r.get("resultados") or [[]])[0] or [""]
        v = await m.llamar("ver_objeto", mapa=pid, ids=nuevos[:1])
        comprobar("_error" not in r and v["objetos"] and v["objetos"][0]["pieza"]["cambios_locales"] is False, "revertir_instancia deja la copia como la pieza", r)
        r = await m.llamar("desvincular_instancia", mapa=pid, id=nuevos[0])
        v = await m.llamar("ver_objeto", mapa=pid, ids=nuevos[:1])
        comprobar("_error" not in r and "pieza" not in v["objetos"][0], "desvincular_instancia quita el enlace", r)
        a = await m.llamar("ver_asset", asset=pieza)
        comprobar(a.get("clase") == "pieza" and a["copias"] and a["copias"][0]["mapa"] == pid, "ver_asset de una pieza: dónde hay copias", a)
        la = await m.llamar("listar_assets", clase="pieza", de="mios")
        comprobar(any(x["id"] == pieza for x in la.get("piezas", [])), "listar_assets(clase=pieza) la encuentra", la)
        lo = await m.llamar("listar_objetos", mapa=pid, pieza=pieza)
        comprobar(lo.get("total") == 2, "listar_objetos filtra por pieza (la copia que queda enlazada)", lo)

        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "x": "+2", "giro": "+90", "tamano": {"x": 3}, "ancla": "min",
                                                                 "nombre": "Banca larga", "capa": "Mobiliario"}])
        o = objetos(await m.llamar("listar_objetos", mapa=pid))[ids[1]]
        comprobar("_error" not in r and r.get("lote") and o["nombre"] == "Banca larga" and o["capa"] == "Mobiliario" and abs(o["giro"] - 90) < 1e-6,
                  "editar_objetos: relativo, giro, tamaño con ancla, nombre y capa en un lote", r)
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "x": "abc"}])
        comprobar("número" in r.get("_error", ""), "un valor que no es número da un error claro", r)
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "x": 7}], si_version={ids[1]: "00000000"})
        comprobar("cambiaron" in r.get("_error", ""), "si_version también en editar_objetos", r)

        r = await m.llamar("crear_objeto", mapa=pid, tipo="plataforma", forma="estrella", x=30, z=-20, ancho=6, fondo=6, puntas=5, capa="Mobiliario")
        comprobar("_error" not in r and len(r["ids"]) == 1, "crear_objeto: plataforma en estrella", r)
        v = await m.llamar("ver_objeto", mapa=pid, ids=r["ids"])
        vert = v["objetos"][0].get("vertices_mundo") or []
        comprobar(len(vert) == 10 and v["objetos"][0]["capa"] == "Mobiliario", "…10 vértices en el mundo y en su capa", v)
        plat = r["ids"][0]
        r = await m.llamar("editar_vertices", mapa=pid, cambios=[{"id": plat, "accion": "quitar", "indice": 0},
                                                                 {"id": plat, "accion": "mover", "indice": 0, "dx": 1}])
        v = await m.llamar("ver_objeto", mapa=pid, ids=[plat])
        comprobar("_error" not in r and len(v["objetos"][0]["vertices_mundo"]) == 9, "editar_vertices quita y mueve en un lote", r)
        r = await m.llamar("crear_objeto", mapa=pid, tipo="suelo", puntos=[[40, 0], [46, 0], [46, 4], [40, 4]])
        comprobar("_error" not in r and len(r["ids"]) == 1, "crear_objeto: suelo con puntos", r)

        r = await m.llamar("duplicar_objetos", mapa=pid, ids=[ids[0]], dx=2, copias=3)
        comprobar("_error" not in r and len(r["ids"]) == 3, "duplicar_objetos: 3 copias", r)
        dup = r["ids"]
        r = await m.llamar("agrupar", mapa=pid, ids=dup, nombre="Fila")
        comprobar("_error" not in r and r.get("grupo"), "agrupar", r)
        lo = await m.llamar("listar_objetos", mapa=pid, grupo=r["grupo"])
        comprobar(lo.get("total") == 3, "listar_objetos filtra por grupo", lo)
        r = await m.llamar("desagrupar", mapa=pid, grupo=r["grupo"])
        comprobar("_error" not in r, "desagrupar", r)
        r = await m.llamar("crear_capa", mapa=pid, nombre="Fondo", color="#336699")
        r2 = await m.llamar("borrar_capa", mapa=pid, capa="Fondo")
        comprobar("_error" not in r and "_error" not in r2, "crear_capa y borrar_capa", (r, r2))
        vm = await m.llamar("ver_mapa", mapa=pid)
        comprobar(any(c["nombre"] == "Mobiliario" and c["objetos"] >= 2 for c in vm.get("capas", [])), "ver_mapa trae las capas con su recuento", vm.get("capas"))

        r = await m.llamar("borrar_objetos", mapa=pid, ids=dup + ["no-existe"])
        comprobar("_error" not in r and len(r["borrados"]) == 3 and r["no_encontrados"] == ["no-existe"], "borrar_objetos a la papelera", r)
        r = await m.llamar("restaurar_papelera", mapa=pid, lote=r["lote"])
        comprobar("_error" not in r and len(r.get("restaurados", [])) == 3, "restaurar_papelera por lote", r)
        h = await m.llamar("ver_historial", mapa=pid)
        comprobar(any(x["herramienta"] == "restaurar_papelera" for x in h.get("lotes", [])) and "versiones" in h, "ver_historial: lotes y versiones", h)

        crudo = await m.s.call_tool("renderizar_mapa", {"mapa": pid, "px": 400})
        img = [c for c in crudo.content if getattr(c, "type", "") == "image"]
        comprobar(img and img[0].mime_type == "image/png" and len(img[0].data) > 1000, "renderizar_mapa devuelve un PNG", crudo.content[:1])
        crudo = await m.s.call_tool("revisar_mapa", {"mapa": pid})
        comprobar(not crudo.is_error, "revisar_mapa por defecto solo informa")

        # ── fase 3: dry_run en todas, un lote por llamada, validadores
        antes = len((await m.llamar("listar_objetos", mapa=pid))["objetos"])
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 30, "z": 30}], dry_run=True)
        despues = len((await m.llamar("listar_objetos", mapa=pid))["objetos"])
        comprobar(r.get("ensayo") and r["cambiaria"]["crea"] == 1 and antes == despues, "colocar_asset con dry_run: dice qué crearía y no crea nada", r)
        r = await m.llamar("construir", mapa=pid, paredes=[{"x1": 20, "z1": 20, "x2": 24, "z2": 20}], pisos=[{"x": 22, "z": 22, "ancho": 4, "fondo": 4}], dry_run=True)
        comprobar(r.get("ensayo") and r["cambiaria"]["crea"] >= 2 and len((await m.llamar("listar_objetos", mapa=pid))["objetos"]) == antes,
                  "construir con dry_run tampoco escribe", r)
        r = await m.llamar("crear_objeto", mapa=pid, tipo="plataforma", forma="estrella", x=25, z=25, dry_run=True)
        comprobar(r.get("ensayo") and r["cambiaria"]["crea"] == 1, "crear_objeto con dry_run", r)
        r = await m.llamar("crear_capa", mapa=pid, nombre="Ensayo", dry_run=True)
        comprobar(r.get("ensayo") and "Ensayo" not in json.dumps((await m.llamar("ver_mapa", mapa=pid)).get("capas")), "crear_capa con dry_run", r)
        n = len((await m.llamar("listar_mapas"))["mapas"])
        r = await m.llamar("crear_mapa", nombre="No se crea", dry_run=True)
        comprobar(r.get("ensayo") and r.get("no_se_guardo_nada") and len((await m.llamar("listar_mapas"))["mapas"]) == n,
                  "crear_mapa con dry_run: no crea nada (y avisa que no simula)", r)
        r = await m.llamar("borrar_mapa", mapa=pid, dry_run=True)
        comprobar(r.get("ensayo") and "_error" not in await m.llamar("ver_mapa", mapa=pid), "borrar_mapa con dry_run no borra", r)
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 31, "z": 31}, {"tipo": "farola", "x": 33, "z": 31}])
        comprobar(isinstance(r.get("lote"), int) and len(r["ids"]) == 2, "colocar_asset devuelve el lote", r)
        d = await m.llamar("deshacer", mapa=pid, lote=r["lote"])
        comprobar("_error" not in d and len((await m.llamar("listar_objetos", mapa=pid))["objetos"]) == antes, "deshacer(lote) quita lo colocado", d)
        r = await m.llamar("crear_objeto", mapa=pid, tipo="plataforma", forma="estrella", x=25, z=25)
        h = await m.llamar("ver_historial", mapa=pid)
        comprobar(sum(1 for x in h["lotes"] if x["id"] == r.get("lote")) == 1 and isinstance(r.get("lote"), int),
                  "crear_objeto (crear + forma) es un solo lote", r)
        # validadores
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 1, "z": 1, "datos": {"y": -5}}])
        comprobar(r.get("colocados") == 0 and "y" in " ".join(r.get("errores", [])), "una y dentro de datos no entierra nada: se rechaza", r)
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 1, "z": 1, "datos": {"sx": "grande"}}])
        comprobar(r.get("colocados") == 0 and "número" in " ".join(r.get("errores", [])), "un campo numérico con texto se rechaza", r)
        o = (await m.llamar("listar_objetos", mapa=pid))["objetos"][0]["id"]
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": o, "datos": {"giroY": 90}}])
        comprobar("_error" in r and "giro" in r["_error"], "editar_objetos no acepta posición ni giro dentro de datos", r)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "editar", "ids": [o], "datos": {"sx": {"a": 1}}}])
        comprobar("_error" in r and "número" in r["_error"], "el motor rechaza un objeto donde va un número", r)


asyncio.run(main())
print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
