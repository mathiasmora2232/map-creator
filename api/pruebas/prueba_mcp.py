"""Prueba de punta a punta del servidor MCP con el cliente MCP oficial (paquete `mcp`) y de los tokens de acceso y la biblioteca.

Contra un servidor de PRUEBA (crea usuarios y proyectos). Necesita el paquete `mcp`, que ya trae la imagen de la app:
    podman run --rm --pod <pod> -v ./api/pruebas:/pruebas:ro localhost/map-creator:dev python /pruebas/prueba_mcp.py http://127.0.0.1:8000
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


def glb_triangulo() -> bytes:
    """Un .glb mínimo válido: un triángulo de 2 × 1 m."""
    pos = struct.pack("<9f", 0, 0, 0, 2, 0, 0, 0, 1, 0)
    j = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "tri"}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [2, 1, 0]}],
         "bufferViews": [{"buffer": 0, "byteLength": 36}], "buffers": [{"byteLength": 36}]}
    js = json.dumps(j).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(pos)
    return b"glTF" + struct.pack("<II", 2, total) + struct.pack("<I", len(js)) + b"JSON" + js + struct.pack("<I", len(pos)) + b"BIN\0" + pos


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


async def main():
    ana, ta = cuenta("Ana")
    beto, tb = cuenta("Beto")

    # ── tokens en la API REST ──
    st, ps = Cliente().j("GET", "/api/proyectos", cab={"Authorization": "Bearer " + ta["token"]})
    comprobar(st == 200 and isinstance(ps, list), "la API REST acepta el token")
    st, _ = Cliente().j("POST", "/api/cuenta/tokens", {"nombre": "otro"}, cab={"Authorization": "Bearer " + ta["token"]})
    comprobar(st == 403, "un token no puede crear más tokens")
    st, lst = ana.j("GET", "/api/cuenta/tokens")
    comprobar(st == 200 and len(lst) == 1 and "token" not in lst[0] and lst[0]["prefijo"] == ta["token"][:10], "la lista de tokens no enseña el token")
    st, _ = Cliente().j("GET", "/api/proyectos", cab={"Authorization": "Bearer mc_inventado"})
    comprobar(st == 401, "token inventado: 401")

    async with Mcp(ta["token"]) as m:
        herramientas = [t.name for t in (await m.s.list_tools()).tools]
        comprobar(len(herramientas) >= 25 and {"crear_mapa", "colocar_asset", "listar_assets", "exportar_mapa", "renderizar_mapa", "editar_vertices"} <= set(herramientas),
                  "MCP: %d herramientas" % len(herramientas))
        comprobar({"crear_personaje", "leer_personaje", "cambiar_personaje", "buscar_personajes"} <= set(herramientas),
                  "MCP: herramientas de personajes (a fondo en prueba_personajes.py)")
        yo = await m.llamar("quien_soy")
        comprobar(yo.get("nombre") == "Ana" and yo.get("permisos", {}).get("mapas") == "editar", "MCP: quien_soy (con sus permisos por sección)")

        p = await m.llamar("crear_mapa", nombre="Plaza MCP", ancho=200, largo=160, relieve="colinas", rio=True)
        pid = p.get("id")
        comprobar(bool(pid) and p.get("relieve"), "MCP: crear_mapa con relieve")
        v = await m.llamar("ver_mapa", mapa=pid)
        comprobar(v.get("relieve", {}).get("estilo") == "colinas" and v["suelo_base_m"]["ancho"] == 70 and "/editor/?p=" in v["editor"], "MCP: ver_mapa (zona plana 70 m)")

        cat = await m.llamar("buscar_catalogo", texto="banca")
        banca = next((o["id"] for o in cat["objetos"] if o["id"] == "banca"), None)
        comprobar(banca == "banca" and cat["categorias"], "MCP: buscar_catalogo")
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 0, "z": -3, "giro": 0, "nombre": "Banca norte"},
                                                                      {"tipo": "banca", "x": 0, "z": 3, "giro": 180}, {"tipo": "no_existe", "x": 0, "z": 0}])
        comprobar(r.get("colocados") == 2 and len(r["errores"]) == 1, "MCP: colocar_asset (2 y un error explicado)")
        bancas = r["ids"]
        r = await m.llamar("construir", mapa=pid, paredes=[{"x1": -5, "z1": -5, "x2": 5, "z2": -5}, {"x1": 5, "z1": -5, "x2": 5, "z2": 5, "alto": 3},
                                                                   {"x1": 5, "z1": 5, "x2": -5, "z2": 5}, {"x1": -5, "z1": 5, "x2": -5, "z2": -5}])
        comprobar(r.get("creadas") == 4, "MCP: construir paredes (habitación de 10 × 10)")
        lo = await m.llamar("listar_objetos", mapa=pid)
        muro = next(o for o in lo["objetos"] if o["tipo"].startswith("muro") and abs(o["z"] + 5) < 0.01)
        comprobar(lo["total"] == 6 and abs(muro["tamano_m"][0] - 10) < 0.01 and abs(muro["giro"]) < 0.01, "MCP: listar_objetos (6, muro de 10 m)")
        # prevenir: un tabique que empieza a 12 cm de la pared se pega a ella (unión en T) y el recinto se cierra
        r = await m.llamar("construir", mapa=pid, paredes=[{"x1": 0, "z1": -4.88, "x2": 0, "z2": 5}])
        lo3 = await m.llamar("listar_objetos", mapa=pid)
        tab = next(o for o in lo3["objetos"] if o["id"] == r["ids"][0])
        comprobar(abs(tab["tamano_m"][2] - 10) < 0.02 or abs(tab["tamano_m"][0] - 10) < 0.02, "MCP: el tabique que no llegaba por 12 cm se une a las paredes (%s)" % tab["tamano_m"])
        await m.llamar("borrar_objetos", mapa=pid, ids=r["ids"])
        r = await m.llamar("editar_objetos", mapa=pid, cambios=[{"id": bancas[0], "x": 2, "giro": 90, "nombre": "Banca movida"}])
        lo2 = await m.llamar("listar_objetos", mapa=pid, tipo="objeto:banca")
        movida = next(o for o in lo2["objetos"] if o["id"] == bancas[0])
        comprobar(r.get("lote") and movida["x"] == 2 and movida["giro"] == 90 and movida["nombre"] == "Banca movida", "MCP: editar_objetos")

        # medidas exactas y revisor
        p2 = (await m.llamar("crear_mapa", nombre="Medidas", ancho=60, largo=40))["id"]
        r = await m.llamar("colocar_asset", mapa=p2, objetos=[{"tipo": "caja_madera", "x": 0, "z": 0}, {"tipo": "caja_madera", "x": 3, "z": 4}, {"tipo": "silla", "x": -5, "z": 0, "y": 1.5},
                                                                   {"tipo": "farola", "x": 10, "z": 0, "y": 2, "en_alto": True}, {"tipo": "proc_semaforo", "x": -10, "z": 5}])
        ca, cb, si, fa, se = r["ids"]
        comprobar("flota" in json.dumps(r["revision"], ensure_ascii=False) and len(r["revision"]["pendiente"]) == 1, "MCP: colocar dice qué quedó flotando (y no lo marcado en_alto)")
        d = await m.llamar("medir_distancias", mapa=p2, pares=[[ca, cb]], cerca_de=ca, limite=2)
        comprobar(d["distancias"][0]["centro_a_centro_m"] == 5 and len(d["vecinos"]) == 2, "MCP: medir_distancias")
        d = await m.llamar("medir_objetos", mapa=p2, ids=[si, se])
        comprobar(d["objetos"][0]["separacion_del_apoyo_m"] == 1.5 and d["objetos"][1]["tamano_propio_m"][1] > 3, "MCP: medir_objetos (y el semáforo mide 3 m, no 1 cm)")
        d = await m.llamar("altura_terreno", mapa=p2, puntos=[[0, 0], [500, 0]])
        comprobar(d["puntos"][0]["altura_m"] == 0 and d["puntos"][1]["fuera_del_mapa"], "MCP: altura_terreno")
        r = await m.llamar("construir", mapa=p2, pisos=[{"x": 20, "z": 10, "ancho": 6, "fondo": 6}, {"x": 20, "z": 10, "ancho": 6, "fondo": 6, "y": 2.8, "grosor": 0.2}], techos=[{"x": 20, "z": 10, "ancho": 6, "fondo": 6, "y": 5.4, "forma": "dos_aguas"}], escaleras=[{"x": 18, "z": 10, "alto": 2.8}])
        o = [q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"] if q["id"] in r["ids"]]
        comprobar(r["creados"] == 4 and sorted(q["tipo"] for q in o) == ["escalera", "habitacion", "habitacion", "techo"] and not r["revision"].get("pendiente"), "MCP: construir pisos, techo y escalera, cada uno por separado (%s)" % r.get("revision"))
        mal = await m.llamar("construir", mapa=p2, pisos=[{"x": 1}])
        comprobar("faltan medidas" in mal.get("_error", ""), "MCP: construir sin medidas da un error claro")
        # puertas en su pared, trampilla en un piso, muro bajo y sótano
        mw = await m.llamar("construir", mapa=p2, paredes=[{"x1": -25, "z1": -10, "x2": -19, "z2": -10, "alto": 3}, {"x1": -25, "z1": -6, "x2": -21, "z2": -6, "tipo": "bajo"}])
        bajo = next(q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"] if q["id"] == mw["ids"][1])
        comprobar(abs(bajo["tamano_m"][1] - 1.0) < 0.01, "MCP: crear_paredes tipo bajo hace un muro de 1 m (%s)" % bajo["tamano_m"])
        r = await m.llamar("construir", mapa=p2, puertas=[{"pared": "n" + mw["ids"][0], "u": 1.5, "ancho": 2.6, "alto": 2.2, "estilo": "seccional"},
                                                              {"pared": mw["ids"][0], "u": -2, "estilo": "granero", "auto": "si"}],
                           trampillas=[{"x": 20, "z": 11, "y": 2.8, "ancho": 0.8, "largo": 0.8}],
                           pisos=[{"x": -15, "z": 12, "ancho": 4, "fondo": 4, "y": -2.8}], escaleras=[{"x": -16, "z": 12, "alto": 2.8, "y": -2.8}])
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"] if q["id"] in r.get("ids", [])}
        pu = [q for q in o.values() if q["tipo"] == "puerta"]
        comprobar(r.get("creados") == 5 and len(pu) == 2 and any(q["tipo"] == "trampilla" for q in o.values()), "MCP: construir puertas, trampilla y sótano (%s)" % (r.get("_error") or r.get("revision")))
        sec = next((q for q in pu if abs(q["tamano_m"][0] - 2.6) < 0.01), None)
        comprobar(sec is not None and abs(sec["x"] + 20.5) < 0.01 and abs(sec["z"] + 10) < 0.01, "MCP: la puerta queda a u metros del centro de su pared (%s)" % str(sec and (sec["x"], sec["z"])))
        mal = await m.llamar("construir", mapa=p2, puertas=[{"pared": "nnoexiste", "u": 0}])
        comprobar("pared nueva" in mal.get("_error", ""), "MCP: puerta sin pared da un error claro (%s)" % mal.get("_error"))
        # balcones de verdad: desde una pared (abre la puerta), uno más alto (abre un vano), almenas y pasarela
        r = await m.llamar("construir", mapa=p2, balcones=[{"tipo": "balcon", "pared": "n" + mw["ids"][0], "u": 0, "lado": "der", "preset": "clasico"},
                                                               {"tipo": "balcon", "pared": mw["ids"][0], "u": 2, "nivel": 0.9, "ancho": 1.2},
                                                               {"tipo": "almena", "pared": mw["ids"][0]},
                                                               {"tipo": "pasarela", "desde": [0, 2.8, 14], "hasta": [6, 2.8, 14], "preset": "industrial"}])
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"] if q["id"] in r.get("ids", [])}
        tipos = sorted(q["tipo"] for q in o.values())
        comprobar(r.get("creados") == 6 and tipos.count("balcon") == 4 and "puerta" in tipos and "hueco" in tipos,
                  "MCP: construir balcones (con puerta y vano de salida), almenas y pasarela (%s)" % (r.get("_error") or tipos))
        mal = await m.llamar("construir", mapa=p2, balcones=[{"tipo": "balcon", "pared": "nnoexiste"}])
        comprobar("pared nueva" in mal.get("_error", ""), "MCP: balcón sin pared da un error claro (%s)" % mal.get("_error"))
        # piezas reutilizables: guardar una pared con su puerta, buscarla e insertarla girada en otro sitio
        pu = [i for i in r.get("ids", []) if o.get(i, {}).get("tipo") == "puerta"][:1]
        g = await m.llamar("crear_asset_desde_seleccion", mapa=p2, ids=[mw["ids"][0]] + pu, nombre="Pared con salida %s" % sufijo, categoria="muros", etiquetas=["prueba"])
        comprobar(g.get("id") and g["n_objetos"] == 1 + len(pu) and g["origen"] == "mapa" and not g["publicada"], "MCP: crear_asset_desde_seleccion → pieza privada (%s)" % (g.get("_error") or g.get("n_objetos")))
        b = await m.llamar("listar_assets", clase="pieza", texto="salida %s" % sufijo)
        comprobar([x["id"] for x in b["piezas"]] == [g.get("id")] and "miniatura" not in b["piezas"][0], "MCP: listar_assets(clase=pieza) la encuentra (sin la miniatura)")
        r = await m.llamar("colocar_asset", mapa=p2, objetos=[{"pieza": g["id"], "x": 25, "z": -20, "giro": 90}])
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"] if q["id"] in r.get("ids", [])}
        pared = next((q for q in o.values() if q["tipo"] != "puerta"), {})
        comprobar(r.get("colocados") == 1 + len(pu) and len(o) == r["colocados"] and abs((pared.get("x") or 0) - 25) < 4,
                  "MCP: colocar_asset(pieza) crea sus objetos en el sitio pedido (%s)" % (r.get("_error") or pared.get("x")))
        mal = await m.llamar("colocar_asset", mapa=p2, objetos=[{"pieza": "00000000-0000-0000-0000-000000000000", "x": 0, "z": 0}])
        comprobar("no existe" in mal.get("_error", ""), "MCP: insertar una pieza que no existe da un error claro")
        d = await m.llamar("buscar_espacio_libre", mapa=p2, ancho=4, fondo=2, x=0, z=0)
        comprobar(len(d["sitios"]) == 3, "MCP: buscar_espacio_libre")
        d = await m.llamar("alinear_objetos", mapa=p2, ids=[ca, cb], eje="z")
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"]}
        comprobar(len(d["cambios"]) == 1 and o[cb]["z"] == 0, "MCP: alinear_objetos")
        d = await m.llamar("revisar_mapa", mapa=p2)
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"]}
        comprobar(not d["aplicado"] and o[si]["y"] == 1.5, "MCP: revisar_mapa sin aplicar no cambia nada")
        d = await m.llamar("revisar_mapa", mapa=p2, dry_run=False)
        o = {q["id"]: q for q in (await m.llamar("listar_objetos", mapa=p2))["objetos"]}
        comprobar(d["aplicado"] and o[si]["y"] == 0 and o[fa]["y"] == 2 and not d["pendiente"], "MCP: revisar_mapa apoya la silla y respeta la farola en alto (%s)" % d["resumen"])
        mal = await m.llamar("medir_distancias", mapa=p2, cerca_de="nada")
        comprobar("No encuentro" in mal.get("_error", ""), "MCP: medir algo que no existe da un error claro")

        ver = await m.llamar("guardar_version", mapa=pid, nombre="Con bancas y habitación")
        comprobar(ver.get("objetos") == 6, "MCP: guardar_version")
        r = await m.llamar("borrar_objetos", mapa=pid, ids=[bancas[1]])
        comprobar(len(r.get("borrados") or []) == 1 and r.get("lote"), "MCP: borrar_objetos (a la papelera, en un lote)")
        r = await m.llamar("restaurar_version", mapa=pid, version=ver["id"])
        lo3 = await m.llamar("listar_objetos", mapa=pid)
        comprobar(lo3["total"] == 6, "MCP: restaurar_version devuelve el objeto borrado")
        an = await m.llamar("analizar_mapa", mapa=pid)
        comprobar(isinstance(an.get("objetos"), int) and "zonas_vacias" in an and "problemas" in an, "MCP: analizar_mapa (datos para proponer mejoras)")
        vs = await m.llamar("ver_historial", mapa=pid)
        comprobar(len(vs["versiones"]) >= 2, "MCP: ver_historial (versiones: la suya y la automática)")

        t = await m.llamar("generar_terreno", mapa=pid, estilo="montanas", nieve=20)
        v2 = await m.llamar("ver_mapa", mapa=pid)
        comprobar(t.get("pendiente") and v2["terreno_pendiente"], "MCP: generar_terreno queda pedido para el editor")
        mal = await m.llamar("generar_terreno", mapa=pid, estilo="volcanes")
        comprobar("_error" in mal, "MCP: estilo de terreno inválido da error")

        ex = await m.llamar("exportar_mapa", mapa=pid)
        comprobar(ex.get("exportacion", {}).get("formato") == "map-creator-proyecto" and ex["documentos"] > 6, "MCP: exportar_mapa")
        im = await m.llamar("importar_mapa", exportacion_json=json.dumps(ex["exportacion"]), nombre="Plaza importada")
        lo4 = await m.llamar("listar_objetos", mapa=im["proyecto"])
        comprobar(lo4["total"] == 6, "MCP: importar_mapa (mismos 6 objetos)")
        st, cab, d = Cliente().pedir("GET", "/api/proyectos/%s/exportar" % pid, cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200 and json.loads(d)["formato"] == "map-creator-proyecto", "REST: exportar con el token")

        # ── biblioteca ──
        a = await m.llamar("crear_asset", nombre="Triángulo de prueba", glb_base64=base64.b64encode(glb_triangulo()).decode(), categoria="pruebas", etiquetas=["test"])
        a = a.get("asset", a)
        comprobar(a.get("id") and a["visibilidad"] == "privada" and a["tamano_m"] == [2, 1, 0], "MCP: crear_asset con un GLB (privado, tamaño leído del GLB)")
        mal = await m.llamar("crear_asset", nombre="x", glb_base64=base64.b64encode(b"no soy un glb").decode())
        comprobar("_error" in mal, "MCP: crear_asset rechaza lo que no es GLB")
        async with Mcp(tb["token"]) as mb:
            b1 = await mb.llamar("listar_assets", clase="modelo", texto="triángulo")
            comprobar(not any(x["id"] == a["id"] for x in b1["modelos"]), "otro usuario no ve el asset privado")
            nop = await mb.llamar("ver_mapa", mapa=pid)
            comprobar("_error" in nop, "otro usuario no ve un proyecto ajeno")
        e = await m.llamar("editar_asset", asset=a["id"], publicar=True, descripcion="Triángulo para pruebas")
        comprobar("_error" in e, "MCP: el asistente no puede publicar")
        e = await m.llamar("editar_asset", asset=a["id"], descripcion="Triángulo para pruebas", uso="decoracion")
        comprobar(e.get("ficha", {}).get("uso") == "decoracion", "MCP: editar_asset cambia la ficha")
        st, cab, d = Cliente().pedir("POST", "/api/biblioteca/assets/%s/publicar" % a["id"], cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200 and json.loads(d)["visibilidad"] == "publica" and json.loads(d)["version"] == 1, "REST: Publicar (versión 1)")
        async with Mcp(tb["token"]) as mb:
            b2 = await mb.llamar("listar_assets", clase="modelo", texto="triángulo", de="publicados", limite=200)
            comprobar(any(x["id"] == a["id"] for x in b2["modelos"]), "otro usuario ve el asset publicado en la Comunidad")
            b3 = await mb.llamar("listar_assets", clase="modelo", texto="triángulo")
            comprobar(not any(x["id"] == a["id"] for x in b3["modelos"]), "sin añadirlo, no sale en su catálogo")
            nop = await mb.llamar("editar_asset", asset=a["id"], nombre="mío")
            comprobar("_error" in nop, "otro usuario no puede cambiar un asset ajeno")
        st, cab, d = Cliente().pedir("GET", "/api/biblioteca/assets/%s/archivo" % a["id"], cab={"Authorization": "Bearer " + tb["token"]})
        comprobar(st == 200 and d[:4] == b"glTF", "REST: descargar el GLB publicado")
        r2 = await m.llamar("colocar_asset", mapa=pid, objetos=[{"asset": a["id"], "x": 10, "z": 10}, {"asset": a["id"], "x": 12, "z": 10}])
        mods = (await m.llamar("ver_mapa", mapa=pid, detalle="completo"))["modelos_importados"]
        comprobar(r2.get("colocados") == 2 and len(mods) == 1, "MCP: colocar_asset(asset) añade el modelo al mapa una sola vez y lo coloca")
        r3 = await m.llamar("crear_asset_desde_seleccion", mapa=pid, modelo=list(mods)[0], nombre="Triángulo republicado")
        comprobar(r3.get("asset", {}).get("nombre") == "Triángulo republicado" and r3["asset"]["visibilidad"] == "privada", "MCP: crear_asset_desde_seleccion(modelo)")

        piezas = [{"forma": "caja", "centro": [0, 0.45, 0], "tamano": [1.8, 0.06, 0.5], "color": "#8a5a2b"},
                  {"forma": "cilindro", "centro": [-0.8, 0.22, 0], "tamano": [0.06, 0.44, 0.06], "color": "#333333", "metal": 0.8},
                  {"forma": "prisma", "centro": [0, 1.2, 0], "tamano": [2, 0.5, 1], "giro": [0, 90, 0], "color": "#aa3322"},
                  {"forma": "esfera", "centro": [0.5, 1.6, 0], "tamano": 0.3, "color": "#88ccff", "opacidad": 0.4, "brillo": True},
                  {"forma": "cupula", "centro": [0, 2, 0], "tamano": [0.4, 0.2, 0.4]}, {"forma": "cono", "centro": [0.8, 0.3, 0], "tamano": [0.2, 0.6, 0.2]}]
        cm = await m.llamar("crear_asset", nombre="Banca IA", piezas=piezas, mapa=pid, categoria="pruebas")
        comprobar(cm.get("tipo_para_colocar", "").startswith("modelo:as-") and cm["asset"]["visibilidad"] == "privada"
                  and any("cupula" in x and "se apoyó" in x for x in cm["resumen"]["revision"]["corregido"]) and cm["resumen"]["tamano_m"][1] < 2.1,
                  "MCP: crear_asset (piezas → GLB en la biblioteca y en el proyecto; la cúpula que flotaba baja al tejado) %s" % cm["resumen"]["revision"])
        comprobar(cm["asset"]["ver"].endswith("/app#assets?a=" + cm["asset"]["id"]) and "/creador?id=" + cm["asset"]["id"] in cm["asset"]["editar"]
                  and "volver=" in cm["asset"]["editar"], "crear_asset: enlaces a Mis assets y al creador (no a la biblioteca)")
        st, cab, d = Cliente().pedir("GET", "/api/biblioteca/assets/%s/archivo" % cm["asset"]["id"], cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200 and d[:4] == b"glTF" and len(d) == cm["resumen"]["bytes"], "crear_asset: el GLB se descarga")
        st, ax = Cliente().j("GET", "/api/biblioteca/assets/%s" % cm["asset"]["id"], cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200 and str(ax.get("mini", "")).startswith("data:image/png;base64,"), "crear_asset: miniatura PNG")
        ct = await m.llamar("crear_asset", nombre="Mesa con textura", piezas=[
            {"forma": "caja", "centro": [0, 0.75, 0], "tamano": [1.2, 0.04, 0.7], "color": "#8a5a2b", "textura": {"id": "madera_clara", "escala": 0.6}},
            {"forma": "caja", "centro": [0, 0.37, 0], "tamano": [0.06, 0.74, 0.06], "color": "#333333", "material": "acero", "espejo": "xz"}])
        st, cab, d = Cliente().pedir("GET", "/api/biblioteca/assets/%s/archivo" % ct["asset"]["id"], cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200 and b'"images"' in d[:4000] and b"TEXCOORD_0" in d[:4000], "MCP: crear_asset con textura (la imagen va dentro del GLB)")
        r4 = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": cm["tipo_para_colocar"], "x": -10, "z": 5}])
        comprobar(r4.get("colocados") == 1, "MCP: colocar el modelo creado")
        cm2 = await m.llamar("crear_asset", nombre="Columna", detalle="alto", piezas=[
            {"forma": "torno", "centro": [0, 1.5, 0], "tamano": [0.6, 3, 0.6], "perfil": [[1, 0], [0.7, 0.1], [0.6, 0.9], [1, 1]], "material": "marmol"},
            {"forma": "caja", "centro": [0.5, 0.1, 0.5], "tamano": [0.2, 0.2, 0.2], "color": "#ff0000", "espejo": "xz"}, {"forma": "esfera", "nombre": "Bola", "centro": [0, 5, 0], "tamano": [0.3, 0.3, 0.3]}])
        comprobar(cm2["resumen"]["piezas"] == 6 and any("Bola" in t for t in cm2["resumen"]["revision"]["pendiente"]) and cm2["resumen"]["triangulos"] <= 70000, "MCP: crear_asset con torno, espejo y aviso de pieza suelta")
        mal = await m.llamar("crear_asset", nombre="x", piezas=[{"forma": "extrusion", "perfil": [[0, 0], [1, 0.6], [1, 0], [0, 0.3]]}])
        comprobar("se cruza" in mal.get("_error", ""), "MCP: un perfil que se cruza da un error claro")
        # creador de assets: las piezas se guardan, el autor las cambia, otro solo las copia
        A, B = {"Authorization": "Bearer " + ta["token"]}, {"Authorization": "Bearer " + tb["token"]}
        st, pz = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % cm["asset"]["id"], cab=A)
        comprobar(st == 200 and len(pz["piezas"]) == 6 and pz["mio"] and pz["piezas"][3].get("brillo") is True
                  and pz["piezas"][0]["color"] == "#8a5a2b" and "rugosidad" not in pz["piezas"][0], "creador: las piezas se guardan con el modelo")
        cambio = pz["piezas"][:2] + [{"forma": "caja", "centro": [0, 1.5, 0], "tamano": [0.4, 3, 0.4], "color": "#123456", "nombre": "Torre"}]
        st, up = Cliente().j("PUT", "/api/biblioteca/modelos/%s" % cm["asset"]["id"], {"piezas": cambio, "nombre": "Banca IA v2"}, cab=A)
        comprobar(st == 200 and up["asset"]["nombre"] == "Banca IA v2" and abs(up["resumen"]["tamano_m"][1] - 3) < 0.01 and up["asset"]["con_piezas"],
                  "creador: el autor actualiza el modelo (%s)" % (up if st != 200 else "ok"))
        st, d = Cliente().pedir("GET", "/api/biblioteca/assets/%s/archivo" % cm["asset"]["id"], cab=A)[::2]
        comprobar(st == 200 and len(d) == up["resumen"]["bytes"], "creador: el GLB nuevo sustituye al anterior")
        st, pz2 = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % cm["asset"]["id"], cab=A)
        comprobar(st == 200 and len(pz2["piezas"]) == 3 and pz2["piezas"][2]["nombre"] == "Torre", "creador: las piezas nuevas (con nombre) quedan guardadas")
        st, _ = Cliente().j("PUT", "/api/biblioteca/modelos/%s" % cm["asset"]["id"], {"piezas": cambio}, cab=B)
        comprobar(st in (403, 404), "creador: otro usuario no puede cambiar el modelo (%d)" % st)
        st, _ = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % cm["asset"]["id"], cab=B)
        comprobar(st == 404, "creador: las piezas de un modelo privado no se ven desde otra cuenta")
        st, _ = Cliente().j("PUT", "/api/biblioteca/modelos/%s" % cm["asset"]["id"], {"piezas": [{"forma": "toro"}]}, cab=A)
        comprobar(st == 400, "creador: actualizar con piezas no válidas da 400")
        st, cab_, d = Cliente().pedir("POST", "/api/biblioteca/modelos/glb", {"piezas": cambio, "nombre": "Vista"}, cab=A)
        comprobar(st == 200 and d[:4] == b"glTF", "creador: descargar el .glb sin guardar")
        st, _ = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % a["id"], cab=A)
        comprobar(st == 409, "creador: un .glb subido no se abre en el creador (409)")

        # versiones en vez de duplicados: «mejora la banca» cambia el mismo asset y queda historial para volver atrás
        aid = cm["asset"]["id"]
        lm = await m.llamar("ver_asset", asset=aid)
        comprobar(lm.get("mio") and lm["version_historial"] == 2 and len(lm["piezas"]) == 3, "versiones: ver_asset da las piezas y la versión de ahora (%s)" % lm.get("version_historial"))
        n_antes = len((await m.llamar("listar_assets", clase="modelo", de="mios", limite=100))["modelos"])
        cv = await m.llamar("editar_asset", asset=aid, piezas=lm["piezas"] + [{"forma": "esfera", "centro": [0, 3.2, 0], "tamano": 0.4, "nombre": "Bola"}],
                            nota="Bola arriba")
        comprobar(cv["asset"]["id"] == aid and cv["asset"]["version"] == 3 and cv["asset"]["ver"].endswith("?a=" + aid),
                  "versiones: editar_asset(piezas) guarda la versión 3 del mismo asset (%s)" % cv.get("asset", cv))
        n_despues = len((await m.llamar("listar_assets", clase="modelo", de="mios", limite=100))["modelos"])
        comprobar(n_despues == n_antes, "versiones: cambiar no crea un asset nuevo (%d → %d)" % (n_antes, n_despues))
        hm = (await m.llamar("ver_historial", asset=aid))["versiones"]
        comprobar([v["version"] for v in hm] == [3, 2, 1] and hm[0]["actual"] and hm[0]["origen"] == "asistente" and hm[0]["nota"] == "Bola arriba"
                  and hm[1]["origen"] == "creador" and hm[2]["piezas"] == 6, "versiones: historial con origen y nota (%s)" % [(v["version"], v["origen"]) for v in hm])
        vv = await m.llamar("restaurar_version", asset=aid, version="1")
        st, pz3 = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % aid, cab=A)
        comprobar(vv["asset"]["version"] == 4 and len(pz3["piezas"]) == 6, "versiones: volver a la 1 deja sus 6 piezas como versión 4 (no borra nada)")
        st, g = Cliente().j("GET", "/api/biblioteca/assets/%s/guardados" % aid, cab=A)
        comprobar(st == 200 and len(g) == 4 and g[0]["nota"] == "Vuelta a la versión 1" and g[0]["mini"], "versiones: el panel lee el historial con miniaturas")
        st, _ = Cliente().j("POST", "/api/biblioteca/assets/%s/guardados/2/volver" % aid, cab=A)
        st2, pz4 = Cliente().j("GET", "/api/biblioteca/assets/%s/piezas" % aid, cab=A)
        comprobar(st == 200 and len(pz4["piezas"]) == 3, "versiones: «Volver a esta» desde el panel")
        st, _ = Cliente().j("GET", "/api/biblioteca/assets/%s/guardados" % aid, cab=B)
        st2, _ = Cliente().j("POST", "/api/biblioteca/assets/%s/guardados/1/volver" % aid, cab=B)
        comprobar(st in (403, 404) and st2 in (403, 404), "versiones: otra cuenta no ve ni toca el historial (%d, %d)" % (st, st2))
        st, _ = Cliente().j("POST", "/api/biblioteca/assets/%s/guardados/99/volver" % aid, cab=A)
        comprobar(st == 404, "versiones: una versión que no existe da 404")
        no = await m.llamar("editar_asset", asset=a["id"], piezas=lm["piezas"], nota="x")
        comprobar("_error" in no, "versiones: un .glb subido no se cambia con piezas")

        mal = await m.llamar("crear_asset", nombre="Mala", piezas=[{"forma": "toro"}])
        comprobar("_error" in mal and "toro" in mal["_error"], "crear_asset rechaza formas que no existen")

        n_objs = (await m.llamar("listar_objetos", mapa=pid))["total"]
        pm = await m.llamar("guardar_plantilla", mapa=pid, nombre="Plaza con habitación %s" % sufijo[-4:], descripcion="Desde MCP")
        bm = await m.llamar("listar_plantillas", texto="habitación")
        comprobar(pm.get("id", "").startswith("u:") and any(x["id"] == pm["id"] for x in bm["plantillas"]), "MCP: guardar_plantilla y listar_plantillas")
        async with Mcp(tb["token"]) as mb:
            nop = await mb.llamar("crear_mapa", nombre="Sin publicar", plantilla=pm["id"])
            comprobar("_error" in nop, "otro usuario no puede usar un mapa sin publicar")
        st, cab, d = Cliente().pedir("PATCH", "/api/plantillas/%s" % pm["id"], {"visibilidad": "publica"}, cab={"Authorization": "Bearer " + ta["token"]})
        comprobar(st == 200, "REST: Publicar el mapa")
        async with Mcp(tb["token"]) as mb:
            np_ = await mb.llamar("crear_mapa", nombre="Desde la biblioteca", plantilla=pm["id"])
            lo5 = await mb.llamar("listar_objetos", mapa=np_["id"])
            comprobar(lo5["total"] == n_objs, "otro usuario crea un proyecto desde el mapa publicado (%d objetos)" % n_objs)

        r = await m.llamar("duplicar_mapa", mapa=pid)
        comprobar(r.get("id") and r["id"] != pid, "MCP: duplicar_mapa")
        r = await m.llamar("editar_mapa", mapa=pid, nombre="Plaza MCP renombrada", ancho=80)
        comprobar(r.get("nombre") == "Plaza MCP renombrada" and r.get("suelo_base_m", {}).get("ancho") == 80, "MCP: editar_mapa (nombre y suelo)")
        r = await m.llamar("borrar_mapa", mapa=im["proyecto"])
        lp = await m.llamar("listar_mapas", papelera=True)
        comprobar(any(x["id"] == im["proyecto"] for x in lp["mapas"]), "MCP: borrar_mapa (a la papelera)")
        r = await m.llamar("restaurar_papelera", mapa=im["proyecto"])
        lp = await m.llamar("listar_mapas", texto="importada")
        comprobar(r.get("restaurado") and any(x["id"] == im["proyecto"] for x in lp["mapas"]), "MCP: restaurar_papelera recupera el mapa")

    # ── juegos: agrupar mapas como niveles, textos, recursos (app/juegos.py) ──
    pa = [ana.j("POST", "/api/proyectos", {"nombre": n, "plantilla": "vacio"})[1]["id"] for n in ("Nivel uno", "Nivel dos")]
    async with Mcp(ta["token"]) as m:
        j = await m.llamar("crear_juego", titulo="Juego MCP", subtitulo="Prueba", mapas=pa)
        comprobar(j.get("titulo") == "Juego MCP" and [n["mapa"] for n in j["niveles"]] == pa and "sin objetivo" in j["niveles"][0]["objetivo"]
                  and len(j["avisos"]) == 2, "MCP: crear_juego con dos niveles (avisa de los que no tienen objetivo)")
        r = await m.llamar("editar_juego", juego=j["id"], orden=[pa[1], pa[0]], niveles=[{"mapa": pa[0], "objetivo": "Llegar a la meta", "subtitulo": "El final"}])
        comprobar([n["mapa"] for n in r["niveles"]] == [pa[1], pa[0]] and r["niveles"][1]["objetivo"] == "Llegar a la meta",
                  "MCP: editar_juego reordena y cambia los textos de un nivel")
        a = await m.llamar("crear_asset", nombre="Farol", piezas=[{"forma": "caja", "pos": [0, 0.5, 0], "tam": [0.3, 1, 0.3]}])
        aid = (a.get("asset") or a).get("id")
        r = await m.llamar("editar_juego", juego=j["id"], anadir_recursos=[aid])
        comprobar([x["nombre"] for x in r["recursos"]] == ["Farol"], "MCP: editar_juego(anadir_recursos)")
        v = await m.llamar("ver_juego", mapa=pa[0])
        lst = await m.llamar("ver_juego")
        comprobar(v.get("id") == j["id"] and any(x["id"] == j["id"] for x in lst["juegos"]), "MCP: ver_juego por un nivel y la lista de juegos")
    async with Mcp(tb["token"]) as m:
        r = await m.llamar("ver_juego", juego=j["id"])
        r2 = await m.llamar("editar_juego", juego=j["id"], titulo="robado")
        comprobar("_error" in r and "_error" in r2, "MCP: otra persona no ve ni cambia el juego")

    # ── revocar ──
    st, _ = ana.j("DELETE", "/api/cuenta/tokens/%s" % ta["id"])
    try:
        async with Mcp(ta["token"]) as m:
            await m.llamar("quien_soy")
        comprobar(False, "token revocado: el MCP lo rechaza")
    except BaseException:
        comprobar(st == 200, "token revocado: el MCP lo rechaza")
    st, _ = Cliente().j("GET", "/api/proyectos", cab={"Authorization": "Bearer " + ta["token"]})
    comprobar(st == 401, "token revocado: la API REST lo rechaza")


asyncio.run(main())
print("fallos=%d" % cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
