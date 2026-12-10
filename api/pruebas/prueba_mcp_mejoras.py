"""Prueba de las mejoras del MCP (rama mcp-mejoras) y de los críticos de la segunda auditoría (docs/mcp/AUDITORIA_2.md), contra un
servidor de PRUEBA con `puerta` (el motor) al lado:
    podman exec <app> python /p/prueba_mcp_mejoras.py http://127.0.0.1:8000

- crítico 1: aplicar_copia + actualizar_copias en el mismo lote ponen la pieza nueva en las otras copias
- crítico 3: actualizar una copia conserva los ids (si_version sigue valiendo y deshacer funciona)
- crítico 4: la estrella de crear_objeto con interno 0,4 tiene el radio interno del 40 %
- crítico 2 y lo de antes: analizar_mapa cuadra con ver_mapa y cuenta por tipo; revisar_mapa sin ruido y con «intencional»
- deformar caja (editar_vertices), ordenar_mapa (dry_run y de verdad), capas y grupos al construir, operaciones nuevas y «$N»
"""
import asyncio
import math
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402


def comprobar(cond, texto, extra=None):
    cliente.comprobar(cond, texto if cond or extra is None else "%s  → %s" % (texto, str(extra)[:400]))

from cliente import Cliente  # noqa: E402
import json  # noqa: E402
import time  # noqa: E402

from mcp import ClientSession  # noqa: E402
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client  # noqa: E402

sufijo = str(int(time.time() * 1000))


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    st, t = c.j("POST", "/api/cuenta/tokens", {"nombre": "Claude Code"})
    assert st == 201, (st, t)
    return c, t


class Mcp:
    """Una sesión MCP con un token (= la de prueba_mcp.py)."""
    def __init__(self, token):
        self.token = token

    async def __aenter__(self):
        self.http = create_mcp_http_client(headers={"Authorization": "Bearer " + self.token})
        self._t = streamable_http_client(cliente.BASE + "/mcp", http_client=self.http)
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


async def main():
    ana, ta = cuenta("Mejoras")
    async with Mcp(ta["token"]) as m:
        p = await m.llamar("crear_mapa", nombre="Castillo de pruebas", ancho=80, largo=80)
        pid = p["id"]

        # ── crítico 4: estrella con interno 0,4 (antes salía al 0,4 % → 0,15 m) ──
        r = await m.llamar("crear_objeto", mapa=pid, tipo="suelo", forma="estrella", x=0, z=0, ancho=6, fondo=6, puntas=5, interno=0.4)
        sid = r["ids"][0]
        v = (await m.llamar("ver_objeto", mapa=pid, ids=[sid]))["objetos"][0]
        rmin = min(math.hypot(x - 0, z - 0) for x, z in v["vertices_mundo"])
        comprobar(abs(rmin - 1.2) < 0.1, "crítico 4: estrella con interno 0,4 → radio interno 1,2 m (%.2f)" % rmin)
        mal = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "forma", "id": sid, "forma": "estrella", "interno": 150}])
        comprobar("_error" in mal and "interno" in mal["_error"], "crítico 4: interno fuera de escala se rechaza diciendo por qué")

        # ── construir: capas por tipo y un grupo con lo construido; la puerta nueva entra en el grupo de su pared ──
        r = await m.llamar("construir", mapa=pid, paredes=[{"x1": 10, "z1": 10, "x2": 20, "z2": 10}, {"x1": 20, "z1": 10, "x2": 20, "z2": 20}])
        paredes = r["paredes"]
        comprobar((r.get("ordenado") or {}).get("a_capas", {}).get("Murallas") == 2 and r["ordenado"]["grupos"][0]["objetos"] == 2,
                  "construir pone las paredes en «Murallas» y las agrupa", r.get("ordenado"))
        r2 = await m.llamar("construir", mapa=pid, puertas=[{"pared": paredes[0], "u": 0, "ancho": 1}])
        vm = await m.llamar("ver_mapa", mapa=pid, detalle="completo")
        grupos = vm.get("grupos") or []
        comprobar(any(set(paredes) | set(r2["ids"]) <= {str(x).lstrip("n") for x in (g.get("miembros") or [])} for g in grupos) or
                  any(len(g.get("miembros") or []) == 3 for g in grupos), "la puerta nueva entra en el grupo de su pared", grupos)
        dz = await m.llamar("deshacer", mapa=pid)
        comprobar("_error" not in dz, "deshacer el construir que también ordenó (un solo lote)", dz)

        # ── analizar cuadra con ver_mapa y cuenta por tipo ──
        await m.llamar("construir", mapa=pid, ventanas=[{"pared": paredes[1], "u": 0, "ancho": 1}], puertas=[{"pared": paredes[0], "u": 2, "ancho": 1}])
        await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "caja_madera", "x": 30, "z": 30, "nombre": "Brasero puerta test"}])
        vm = await m.llamar("ver_mapa", mapa=pid)
        an = await m.llamar("analizar_mapa", mapa=pid)
        total_ver = vm["objetos"]["total"]
        comprobar(an["objetos"] == total_ver, "analizar_mapa cuenta lo mismo que ver_mapa (%s y %s)" % (an["objetos"], total_ver))
        comprobar(an["construccion"]["puertas"] == 1 and an["construccion"]["ventanas"] == 1,
                  "crítico 2: puertas y ventanas por tipo («Brasero puerta test» no es una puerta)", an["construccion"])

        # ── revisar sin ruido e «intencional» ──
        c = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "caja_madera", "x": -20, "z": -20}, {"tipo": "caja_madera", "x": -19.8, "z": -20}])
        rv = await m.llamar("revisar_mapa", mapa=pid, ids=c["ids"])
        meten = [x for x in rv["pendiente"] if x["clase"] == "se_meten"]
        comprobar(len(meten) == 1, "revisar_mapa: el par que se mete sale una vez", meten)
        if meten:
            mk = await m.llamar("marcar_intencional", mapa=pid, avisos=[meten[0]])
            rv2 = await m.llamar("revisar_mapa", mapa=pid, ids=c["ids"])
            comprobar("_error" not in mk and not [x for x in rv2["pendiente"] if x["clase"] == "se_meten"] and rv2["intencionales"] == 1,
                      "marcar_intencional lo calla (y lo cuenta)", (mk, rv2))
            await m.llamar("marcar_intencional", mapa=pid, avisos=[meten[0]], desmarcar=True)
            rv3 = await m.llamar("revisar_mapa", mapa=pid, ids=c["ids"])
            comprobar(len([x for x in rv3["pendiente"] if x["clase"] == "se_meten"]) == 1, "desmarcar lo vuelve a mostrar")

        # ── deformar caja con editar_vertices: cualquier objeto, también en altura ──
        mur = paredes[1]
        ve = (await m.llamar("ver_objeto", mapa=pid, ids=[mur]))["objetos"][0]
        comprobar(len(ve.get("esquinas_mundo") or []) == 8, "ver_objeto da las 8 esquinas de un muro")
        alto = ve["esquinas_mundo"][7][1]
        ed = await m.llamar("editar_vertices", mapa=pid, cambios=[{"id": mur, "accion": "mover", "indice": 7, "y": "+1.5"}])
        ve2 = (await m.llamar("ver_objeto", mapa=pid, ids=[mur]))["objetos"][0]
        comprobar("_error" not in ed and abs(ve2["esquinas_mundo"][7][1] - (alto + 1.5)) < 1e-3 and ve2.get("deformado"),
                  "editar_vertices mueve la esquina de un muro hacia arriba (deformar caja)", ed)
        comprobar(abs(ve2["y1"] - (alto + 1.5)) < 1e-3, "y su caja ya mide hasta allí")
        ed = await m.llamar("editar_vertices", mapa=pid, cambios=[{"id": mur, "accion": "recto"}])
        comprobar(not (await m.llamar("ver_objeto", mapa=pid, ids=[mur]))["objetos"][0].get("deformado"), "accion recto lo deja como estaba")

        # ── operaciones nuevas y «$N» en aplicar_operaciones ──
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[
            {"op": "seleccionar", "tipo": "caja"},
            {"op": "duplicar_circulo", "ids": "$0", "centro": [0, 0], "copias": 3},
            {"op": "restar", "id": mur, "u": 0, "ancho": 1, "alto": 1, "alfeizar": 1},
            {"op": "alinear", "ids": c["ids"], "eje": "z", "modo": "min"}])
        comprobar("_error" not in r and len(r["resultados"][1]) == 3 * len(r["resultados"][0]), "seleccionar → duplicar_circulo con «$0», restar y alinear", r)
        dr = await m.llamar("aplicar_operaciones", mapa=pid, dry_run=True, operaciones=[{"op": "espejo", "ids": c["ids"], "eje": "x", "copiar": True}])
        comprobar(dr.get("ensayo") and "_error" not in dr, "espejo con copiar en dry_run", dr)

        # ── ordenar_mapa: dry_run no toca nada; de verdad, todo en capas ──
        o1 = await m.llamar("ordenar_mapa", mapa=pid, dry_run=True)
        vm1 = await m.llamar("ver_mapa", mapa=pid, detalle="completo")
        o2 = await m.llamar("ordenar_mapa", mapa=pid)
        vm2 = await m.llamar("ver_mapa", mapa=pid, detalle="completo")
        comprobar("_error" not in o1 and "_error" not in o2 and o2.get("a_capas"), "ordenar_mapa (dry_run y de verdad)", (o1, o2))
        nombres = {str(cp.get("nombre")) for cp in (vm2.get("capas") or [])}
        general = lambda vm: next((cp["objetos"] for cp in vm.get("capas") or [] if cp.get("nombre") == "General"), 0)  # noqa: E731
        comprobar({"Murallas", "Decoración"} <= nombres and general(vm1) > 0 and general(vm2) == 0,
                  "ordenar_mapa vacía «General» (y el dry_run no tocó nada)", (vm1.get("capas"), vm2.get("capas")))
        o3 = await m.llamar("ordenar_mapa", mapa=pid)
        comprobar(o3.get("nota", "").startswith("Ya estaba ordenado"), "ordenar dos veces no hace nada la segunda", o3)

        # ── críticos 1 y 3: una pieza con dos copias ──
        pieza = {"objetos": [{"id": "a1", "tipo": "muro", "datos": {"x": 0, "y": 0, "z": 0, "sx": 4, "sy": 3, "sz": 0.3, "giroY": 0, "color": "#888888"}},
                             {"id": "a2", "tipo": "objeto:caja", "datos": {"x": 0, "y": 0, "z": 1, "sx": 1, "sy": 1, "sz": 1, "giroY": 0, "color": "#888888"}}]}
        st, pz = ana.j("POST", "/api/piezas", {"nombre": "Tramo", "origen": "mapa", "contenido": pieza})
        comprobar(st == 200, "pieza creada", pz)
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "insertar_pieza", "pieza": pz["id"], "x": -30, "z": 30},
                                                                          {"op": "insertar_pieza", "pieza": pz["id"], "x": -30, "z": 20}])
        a_ids, b_ids = r["resultados"][0]["ids"], r["resultados"][1]["ids"]
        caja_a = a_ids[1]
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "editar", "ids": [caja_a], "datos": {"color": "#ff0000"}}])
        versiones_b = {o["id"]: o["v"] for o in (await m.llamar("ver_objeto", mapa=pid, ids=b_ids))["objetos"]}
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "aplicar_copia", "id": caja_a},
                                                                          {"op": "actualizar_copias", "pieza": pz["id"]}])
        comprobar("_error" not in r, "aplicar_copia + actualizar_copias en un lote", r)
        vb = {o["id"]: o for o in (await m.llamar("ver_objeto", mapa=pid, ids=b_ids))["objetos"]}
        comprobar(set(vb) == set(b_ids), "crítico 3: la copia B conserva sus ids al actualizarse", (list(vb), b_ids))
        caja_b = vb.get(b_ids[1]) or {}
        comprobar((caja_b.get("datos") or {}).get("color") == "#ff0000", "crítico 1: la copia B recibe el rojo de la pieza nueva", caja_b.get("datos"))
        r = await m.llamar("aplicar_operaciones", mapa=pid, operaciones=[{"op": "actualizar_copias", "pieza": pz["id"]}])
        comprobar("_error" not in r and r["resultados"][0]["actualizadas"] == [] and r["resultados"][0]["saltadas"] == [],
                  "crítico 1: después no queda nada que actualizar (ni marcado con cambios locales)", r)
        viejo = list(versiones_b.items())[0]
        sv = await m.llamar("aplicar_operaciones", mapa=pid, si_version={viejo[0]: viejo[1]}, operaciones=[{"op": "mover", "ids": [viejo[0]], "dx": 1}])
        comprobar("_error" in sv and "cambiaron" in sv["_error"], "si_version con la versión de antes de actualizar avisa (el id sigue siendo el mismo)", sv)
        dz = await m.llamar("deshacer", mapa=pid)
        vb2 = {o["id"]: o for o in (await m.llamar("ver_objeto", mapa=pid, ids=b_ids))["objetos"]}
        comprobar("_error" not in dz and (vb2[b_ids[1]].get("datos") or {}).get("color") == "#888888", "deshacer la actualización devuelve la copia B", dz)

        # ── auditoría 2, alto 8: lo que guarda el editor (a mano o su asistente) entra en el historial y se deshace ──
        cab = {"X-OO-Proyecto": pid, "X-OO-Paso": "Mover%20caja"}
        doc = {"mapa": vm["mapa_interno"], "accion": "agregar", "id_objeto": "n-ed-1", "tipo": "objeto:caja", "capa": "General",
               "datos": {"x": 1, "y": 0, "z": 1, "sx": 1, "sy": 1, "sz": 1}}
        antes_h = len((await m.llamar("ver_historial", mapa=pid))["lotes"])
        st1, _ = ana.j("PUT", "/api/db/cambios/n-ed-1", doc, cab=cab)
        for x in (2, 3, 4):         # arrastrar: varias escrituras seguidas del mismo documento
            st2, _ = ana.j("PUT", "/api/db/cambios/n-ed-1", dict(doc, datos=dict(doc["datos"], x=x)), cab=cab)
        h = (await m.llamar("ver_historial", mapa=pid))["lotes"]
        comprobar(st1 == 200 and st2 == 200 and len(h) == antes_h + 1 and h[0].get("via") == "editor" and h[0].get("cambios") == 1,
                  "las escrituras seguidas del editor son un lote del historial (un cambio por documento)", h[:1])
        st, _ = ana.j("PUT", "/api/db/cambios/n-ed-2", dict(doc, id_objeto="n-ed-2"), cab={"X-OO-Proyecto": pid, "X-OO-Via": "asistente"})
        h = (await m.llamar("ver_historial", mapa=pid))["lotes"]
        comprobar(h[0].get("via") == "asistente", "lo que guarda el asistente del editor sale como del asistente", h[:1])
        dz = await m.llamar("deshacer", mapa=pid, lote=h[1]["id"])
        objs = await m.llamar("ver_objeto", mapa=pid, ids=["n-ed-1"])
        comprobar("_error" not in dz and objs.get("no_encontrados") == ["n-ed-1"], "deshacer el lote del editor quita lo que puso", (dz, objs))
        nv = len((await m.llamar("ver_historial", mapa=pid))["lotes"])
        await m.llamar("guardar_version", mapa=pid, nombre="Antes de seguir")
        comprobar(len((await m.llamar("ver_historial", mapa=pid))["lotes"]) == nv, "guardar una versión no cuenta como un cambio del mapa")


if __name__ == "__main__":
    asyncio.run(main())
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)
