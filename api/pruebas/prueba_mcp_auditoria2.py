"""Medios y bajos de la segunda auditoría del MCP (docs/mcp/AUDITORIA_2.md), contra un servidor de PRUEBA con `puerta` al lado:
    podman exec <app> python /p/prueba_mcp_auditoria2.py http://127.0.0.1:8000
Cada punto con su caso malo (lo que fallaba) y, donde aplica, el bueno."""
import asyncio
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from prueba_mcp_mejoras import Mcp, comprobar, cuenta  # noqa: E402
import cliente  # noqa: E402


async def main():
    ana, ta = cuenta("Auditoria")
    async with Mcp(ta["token"]) as m:
        pid = (await m.llamar("crear_mapa", nombre="Auditoría 2", ancho=60, largo=60))["id"]

        # 10: las paredes guardan su nombre (crear_objeto y construir)
        r = await m.llamar("crear_objeto", mapa=pid, tipo="pared", x1=0, z1=0, x2=6, z2=0, nombre="Muro norte")
        r2 = await m.llamar("construir", mapa=pid, paredes=[{"x1": 0, "z1": 4, "x2": 6, "z2": 4, "nombre": "Muro sur"}])
        vo = (await m.llamar("ver_objeto", mapa=pid, ids=[r["ids"][0], r2["paredes"][0]]))["objetos"]
        comprobar([o.get("nombre") for o in vo] == ["Muro norte", "Muro sur"], "10: las paredes guardan nombre", vo)

        # 13: medidas imposibles se rechazan (también en dry_run) y tamano.y = −2 no se vuelve 0,05
        for args, que in (({"ancho": -3}, "ancho −3"), ({"fondo": 0}, "fondo 0")):
            e = await m.llamar("crear_objeto", mapa=pid, tipo="suelo", x=20, z=20, dry_run=True, **{"ancho": 4, "fondo": 4, **args})
            comprobar("_error" in e and "mayores que 0" in e["_error"], "13: %s se rechaza en el dry_run" % que, e)
        e = await m.llamar("crear_objeto", mapa=pid, tipo="pared", x1=10, z1=0, x2=14, z2=0, alto=-1)
        comprobar("_error" in e, "13: una pared de alto −1 se rechaza", e)
        e = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": r["ids"][0], "tamano": {"y": -2}}])
        comprobar("_error" in e and "mayor que 0" in e["_error"] and "Operación" not in e["_error"],
                  "13 y bajo: tamano.y = −2 se rechaza diciendo por qué (sin «Operación 0»)", e)

        # 14: estilo de puerta y modelo de ventana: se respetan o se rechazan, nunca se cambian sin avisar
        c = await m.llamar("construir", mapa=pid, puertas=[{"pared": r["ids"][0], "u": -1.5, "estilo": "madera"}],
                           ventanas=[{"pared": r["ids"][0], "u": 1.5, "modelo": "clasica"}])
        d = {o["tipo"]: o for o in (await m.llamar("ver_objeto", mapa=pid, ids=c["ids"]))["objetos"]}
        pu, ve = d.get("puerta") or {}, d.get("ventana") or {}
        comprobar((pu.get("datos") or {}).get("color") == "#6b4a2f", "14: la puerta «madera» sale con color de madera", pu.get("datos"))
        comprobar("colorMuro" not in (ve.get("datos") or {}), "11: la ventana no guarda colorMuro (lo toma de su pared)", ve.get("datos"))
        e = await m.llamar("construir", mapa=pid, ventanas=[{"pared": r["ids"][0], "u": 0, "modelo": "gotica"}])
        comprobar("_error" in e and "no existe" in e["_error"], "14: un modelo de ventana desconocido se rechaza con la lista", e)

        # 15: borrar de un grupo de 2 lo deshace avisando
        cj = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "caja_madera", "x": 30, "z": 30}, {"tipo": "caja_madera", "x": 33, "z": 30}])
        ids = cj["ids"]
        await m.llamar("agrupar", mapa=pid, ids=ids, nombre="Par de cajas")
        b = await m.llamar("borrar_objetos", mapa=pid, ids=[ids[0]])
        comprobar(any("Par de cajas" in a for a in b.get("avisos") or []), "15: borrar de un grupo de 2 avisa que se deshace", b)

        # 12: la pieza se guarda con el origen en el centro de su caja real; la copia queda donde estaba
        mu = await m.llamar("construir", mapa=pid, paredes=[{"x1": -20, "z1": -20, "x2": -14, "z2": -20, "grosor": 0.5},
                                                            {"x1": -14, "z1": -20, "x2": -14, "z2": -16, "grosor": 0.5}])
        pz = await m.llamar("crear_asset_desde_seleccion", mapa=pid, ids=mu["paredes"], nombre="Esquina gruesa")
        caja0 = [o["caja_m"] for o in (await m.llamar("medir_objetos", mapa=pid, ids=mu["paredes"]))["objetos"]]
        x0 = (min(c["desde"][0] for c in caja0) + max(c["hasta"][0] for c in caja0)) / 2
        z0 = (min(c["desde"][2] for c in caja0) + max(c["hasta"][2] for c in caja0)) / 2
        co = await m.llamar("colocar_asset", mapa=pid, objetos=[{"pieza": pz["id"], "x": x0, "z": z0}])
        caja1 = [o["caja_m"] for o in (await m.llamar("medir_objetos", mapa=pid, ids=co["ids"]))["objetos"]]
        dx = min(c["desde"][0] for c in caja1) - min(c["desde"][0] for c in caja0)
        dz = min(c["desde"][2] for c in caja1) - min(c["desde"][2] for c in caja0)
        comprobar(abs(dx) < 0.01 and abs(dz) < 0.01, "12: la copia en el centro de la caja cae justo encima (desfase %.3f, %.3f)" % (dx, dz))

        # bajos: ver_historial y usos de una pieza propia; version_publicada / version_trabajo
        h = await m.llamar("ver_historial", mapa=pid, asset=pz["id"])
        comprobar(h.get("clase") == "pieza" and h.get("copias") == 1, "bajo: ver_historial con una pieza propia (y sus copias)", h)
        await m.llamar("colocar_asset", mapa=pid, objetos=[{"pieza": pz["id"], "x": 20, "z": -20}])
        va = await m.llamar("ver_asset", asset=pz["id"])
        comprobar(va.get("usos") == 2, "bajo: usos cuenta las copias de verdad (2)", {k: va.get(k) for k in ("usos", "copias")})

        # bajo: coordenadas sin ruido de coma flotante
        await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "x": "+0.1"}, {"id": ids[1], "x": "+0.2"}])
        lo = (await m.llamar("ver_objeto", mapa=pid, ids=[ids[1]]))["objetos"][0]
        txt = repr(lo)
        comprobar("9999999" not in txt and "0000000" not in txt, "bajo: coordenadas redondeadas", lo.get("centro"))

        # bajo: deshacer con dry_run simula y muestra los conflictos
        lotes = (await m.llamar("ver_historial", mapa=pid))["lotes"]
        sim = await m.llamar("deshacer", mapa=pid, lote=lotes[0]["id"], dry_run=True)
        resp = sim.get("respuesta") or sim
        comprobar(resp.get("se_puede") is True and resp.get("cambiaria", 0) > 0, "bajo: deshacer dry_run simula", sim)
        lote_pared = min(x["id"] for x in lotes if x["herramienta"] == "colocar_asset")     # las dos cajas; una se movió después
        sim = await m.llamar("deshacer", mapa=pid, lote=lote_pared, dry_run=True)
        resp = sim.get("respuesta") or sim
        comprobar(resp.get("se_puede") is False and resp.get("conflictos"), "bajo: deshacer dry_run muestra los conflictos", sim)
        comprobar(any(x["id"] == lote_pared and not x["deshecho"] for x in (await m.llamar("ver_historial", mapa=pid))["lotes"]),
                  "bajo: y no deshizo nada")

        # bajo: el render no dibuja las capas ocultas
        await m.llamar("crear_capa", mapa=pid, nombre="Escondida")
        await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": ids[1], "capa": "Escondida"}])
        await m.llamar("editar_capa", mapa=pid, capa="Escondida", visible=False)
        r = await m.s.call_tool("renderizar_mapa", {"mapa": pid})
        ley = [c.text for c in r.content if getattr(c, "text", None)]
        r2 = await m.s.call_tool("renderizar_mapa", {"mapa": pid, "capas_ocultas": True})
        ley2 = [c.text for c in r2.content if getattr(c, "text", None)]
        comprobar(ley and ley2 and ley[0] != ley2[0], "bajo: el render sin las capas ocultas (y con capas_ocultas=true, con ellas)")


if __name__ == "__main__":
    asyncio.run(main())
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)
