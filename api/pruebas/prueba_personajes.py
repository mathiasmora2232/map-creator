"""Personajes de punta a punta: crear, leer, cambiar (historial y volver), GLB, publicar, duplicar, papelera, llevar a un mapa, la base,
permisos por sección (rol lector y nivel propio), y las herramientas del MCP (crear/leer/cambiar/buscar, sin publicar nunca).
También comprueba que la tabla del servidor sea la misma que la de Rust y que `limpiar` haga lo mismo que `Personaje::desde_valor`.

Contra un servidor de PRUEBA (crea usuarios), dentro del pod para tener `mcp` y la base:
    podman run --rm --pod <pod> -v ./api/pruebas:/pruebas:ro -v ./nucleo/src/personaje:/nucleo:ro -e DATABASE_URL=… \
        localhost/map-creator:dev python /pruebas/prueba_personajes.py http://127.0.0.1:8000
DATABASE_URL hace falta para cambiar roles y permisos (no hay administrador en el servidor de prueba).
"""
import asyncio
import base64
import json
import os
import struct
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import BASE, Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), suf), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    return c, c.j("GET", "/api/cuenta/yo")[1]["id"]


def glb_minimo() -> bytes:
    j = json.dumps({"asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}], "nodes": [{"name": "P"}]}).encode()
    j += b" " * (-len(j) % 4)
    return b"glTF" + struct.pack("<II", 2, 12 + 8 + len(j)) + struct.pack("<I", len(j)) + b"JSON" + j


async def sql(q, *a):
    import asyncpg
    con = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        await con.execute(q, *a)
    finally:
        await con.close()


def tabla_igual():
    rust = Path("/nucleo/parametros.json")
    if not rust.is_file():
        rust = Path(__file__).parents[2] / "nucleo/src/personaje/parametros.json"
    st, t = Cliente().j("GET", "/api/personajes/opciones")
    comprobar(st == 401, "sin sesión no se ven ni las opciones")
    return json.loads(rust.read_text(encoding="utf-8")) if rust.is_file() else None


async def main():
    ana, ana_id = cuenta("Ana")
    beto, beto_id = cuenta("Beto")
    b64 = base64.b64encode(glb_minimo()).decode()

    # ── tabla gemela
    rust = tabla_igual()
    st, t = ana.j("GET", "/api/personajes/opciones")
    comprobar(st == 200 and t["animaciones"] == ["quieto", "caminar", "correr", "sentarse", "saludar", "atacar", "lanzar_hechizo", "golpeado", "morir"],
              "opciones: la tabla con las 9 animaciones (también atacar, lanzar_hechizo, golpeado y morir)")
    comprobar(st == 200 and "enemigo" in t["juego"]["roles"], "opciones: roles de juego")
    st, r = ana.j("POST", "/api/personajes/limpiar", {"parametros": {"juego": {"rol": "dios", "clase": "  Hechicero  ", "vida": 10 ** 9}}})
    comprobar(st == 200 and r["parametros"].get("juego") == {"rol": "npc", "clase": "Hechicero", "vida": 100000},
              "limpiar: los datos de juego se recortan (rol válido, clase sin espacios, vida en su rango)")
    st, r = ana.j("POST", "/api/personajes/limpiar", {"parametros": {"juego": {"rol": "enemigo", "vida": 150}}})
    comprobar(st == 200 and r["parametros"]["juego"] == {"rol": "enemigo", "clase": "", "vida": 150}, "limpiar: enemigo con 150 de vida")
    if rust is not None:
        comprobar(t == rust, "la tabla del servidor (api/personajes) es idéntica a la de Rust (nucleo/src/personaje)")

    # ── limpiar (gemela de Personaje::desde_valor)
    st, r = ana.j("POST", "/api/personajes/limpiar", {"parametros": {"cuerpo": {"altura_m": 3, "edad": 5, "sexo": "x"}, "colores": {"piel": "#ABCDEF", "pelo": "rojo"},
                                                                      "pelo": "cresta", "barba": "bigote", "ropa": ["camiseta", {"pieza": "camisa", "color": "#112233"},
                                                                                                                  {"pieza": "nave"}, "botas"], "animacion": "volar"}})
    p = r["parametros"]
    comprobar(p["cuerpo"]["altura_m"] == 2.05 and p["cuerpo"]["edad"] == 18 and "sexo" not in p["cuerpo"], "limpiar recorta a los rangos y quita lo que no es número")
    comprobar(p["colores"].get("piel") == "#abcdef" and "pelo" not in p["colores"], "colores #rrggbb en minúsculas; lo que no es color se quita")
    comprobar(p["pelo"] == "corto" and p["barba"] == "bigote" and p["animacion"] == "quieto", "estilos que no existen quedan en el de por defecto")
    comprobar([x["pieza"] for x in p["ropa"]] == ["camisa", "botas"] and p["ropa"][0]["color"] == "#112233",
              "ropa: una prenda por zona (la última), piezas desconocidas fuera, prenda escrita como texto")

    # ── crear y leer
    st, a = ana.j("POST", "/api/personajes", {"nombre": "Obrera", "parametros": {"cuerpo": {"sexo": 1}, "ropa": [{"pieza": "casco_obra"}]}})
    comprobar(st == 201 and a["mio"] and not a["con_glb"] and not a["publicado"] and a["visibilidad"] == "privada", "crea un personaje privado sin modelo")
    pid = a["id"]
    st, a = ana.j("PUT", f"/api/personajes/{pid}", {"glb_base64": b64, "mini": "data:image/webp;base64,AAAA"})
    comprobar(st == 200 and a["con_glb"] and a["bytes"] > 0 and a["mini"].startswith("data:image/"), "sube su GLB y su miniatura")
    st, cab, datos = ana.pedir("GET", f"/api/personajes/{pid}/archivo")
    comprobar(st == 200 and datos[:4] == b"glTF" and "gltf-binary" in cab.get("content-type", ""), "descarga el .glb")
    comprobar(ana.j("PUT", f"/api/personajes/{pid}", {"glb_base64": base64.b64encode(b"hola").decode()})[0] == 400, "un archivo que no es GLB se rechaza")
    comprobar(beto.j("GET", f"/api/personajes/{pid}")[0] == 404 and beto.pedir("GET", f"/api/personajes/{pid}/archivo")[0] == 404,
              "otra persona no ve un personaje privado ni su archivo")
    comprobar(beto.j("PUT", f"/api/personajes/{pid}", {"nombre": "Mío"})[0] in (403, 404), "otra persona no lo puede cambiar")

    # ── cambiar, historial y volver
    st, a = ana.j("PUT", f"/api/personajes/{pid}", {"parametros": {"cuerpo": {"sexo": 1}, "barba": "ninguna", "ropa": [{"pieza": "gorra"}]}, "nota": "gorra"})
    comprobar(st == 200 and not a["con_glb"] and a["version_historial"] == 2, "cambiar los parámetros guarda una versión y deja el modelo por armar")
    st, h = ana.j("GET", f"/api/personajes/{pid}/historial")
    comprobar(st == 200 and [v["version"] for v in h] == [2, 1] and h[0]["actual"] and h[0]["nota"] == "gorra", "historial del más nuevo al más viejo")
    st, a = ana.j("POST", f"/api/personajes/{pid}/historial/1/volver")
    comprobar(st == 200 and a["parametros"]["ropa"][0]["pieza"] == "casco_obra", "volver a la versión 1")
    comprobar(len(ana.j("GET", f"/api/personajes/{pid}/historial")[1]) == 3, "volver no borra: queda como versión nueva")

    # ── publicar: pide el modelo, y entonces lo ve otra persona
    st, r = ana.j("POST", f"/api/personajes/{pid}/publicar")
    comprobar(st == 409 and r.get("code") == "sin_glb", "no se publica sin el modelo armado")
    ana.j("PUT", f"/api/personajes/{pid}", {"glb_base64": b64})
    st, a = ana.j("POST", f"/api/personajes/{pid}/publicar")
    comprobar(st == 200 and a["publicado"] and a["version"] == 1, "publica la versión 1")
    st, vb = beto.j("GET", f"/api/personajes/{pid}")
    comprobar(st == 200 and not vb["mio"] and vb["biblioteca"] == "comunidad", "publicado: otra persona con cuenta lo ve")
    comprobar(any(x["id"] == pid for x in beto.j("GET", "/api/personajes?biblioteca=comunidad")[1]), "…y aparece en la comunidad")
    ana.j("PUT", f"/api/personajes/{pid}", {"parametros": {"pelo": "largo"}})
    st, vb = beto.j("GET", f"/api/personajes/{pid}")
    comprobar(vb["parametros"]["ropa"][0]["pieza"] == "casco_obra" and vb.get("parametros", {}).get("pelo") != "largo",
              "lo que la autora cambia después no llega a los demás hasta que vuelva a publicar")
    st, cb = beto.j("POST", f"/api/personajes/{pid}/duplicar", {})
    comprobar(st == 201 and cb["mio"] and cb["id"] != pid, "otra persona hace su copia")
    comprobar(beto.j("POST", f"/api/personajes/{pid}/despublicar")[0] in (403, 404), "solo la autora despublica")
    st, a = ana.j("POST", f"/api/personajes/{pid}/despublicar")
    comprobar(st == 200 and not a["publicado"] and beto.j("GET", f"/api/personajes/{pid}")[0] == 404, "despublicado: ya no lo ve")

    # ── la base
    st, base = ana.j("GET", "/api/personajes?biblioteca=base")
    comprobar(st == 200 and len(base) >= 6 and all(x["biblioteca"] == "base" and not x["mio"] for x in base), "los personajes de la base están para todos")
    comprobar(ana.j("PUT", f"/api/personajes/{base[0]['id']}", {"nombre": "x"})[0] == 403, "la base no se cambia: se duplica")
    st, c = ana.j("POST", f"/api/personajes/{base[0]['id']}/duplicar", {})
    comprobar(st == 201 and c["mio"] and c["parametros"] == base[0]["parametros"], "duplicar uno de la base da una copia propia")

    # ── llevar a un mapa
    st, pr = ana.j("POST", "/api/proyectos", {"nombre": "Mapa con gente", "plantilla": "vacio"})
    st, r = ana.j("POST", f"/api/personajes/{c['id']}/a-proyecto", {"proyecto": pr["id"]})
    comprobar(st == 409 and r.get("code") == "sin_glb", "sin modelo armado no se lleva a un mapa (motivo claro)")
    ana.j("PUT", f"/api/personajes/{pid}", {"glb_base64": b64})
    st, r = ana.j("POST", f"/api/personajes/{pid}/a-proyecto", {"proyecto": pr["id"]})
    comprobar(st == 200 and r["tipo_para_colocar"].startswith("modelo:as-"), "lleva un personaje a su mapa")
    st, docs = ana.j("GET", "/api/db/assets", cab={"X-OO-Proyecto": pr["id"]})
    doc = next((d["data"] for d in docs["docs"] if d["data"].get("personaje") == pid), None) if st == 200 else None
    comprobar(st == 200 and doc and doc["animaciones"][0] == "quieto" and doc["categoria"] == "personajes", "el mapa tiene su asset con las animaciones")
    comprobar(beto.j("POST", f"/api/personajes/{cb['id']}/a-proyecto", {"proyecto": pr["id"]})[0] in (403, 404), "no se lleva a un mapa ajeno")

    # ── papelera
    st, _ = ana.j("DELETE", f"/api/personajes/{c['id']}")
    comprobar(st == 200 and not any(x["id"] == c["id"] for x in ana.j("GET", "/api/personajes?biblioteca=mio")[1]), "borrar lo manda a la papelera")
    comprobar(any(x["id"] == c["id"] for x in ana.j("GET", "/api/personajes?biblioteca=mio&papelera=true")[1]), "…y está en la papelera")
    comprobar(ana.j("POST", f"/api/personajes/{c['id']}/restaurar")[0] == 200, "restaurar")
    ana.j("DELETE", f"/api/personajes/{c['id']}?definitivo=true")
    comprobar(ana.j("GET", f"/api/personajes/{c['id']}")[0] == 200, "«para siempre» fuera de la papelera solo lo manda a la papelera")
    comprobar(ana.j("DELETE", f"/api/personajes/{c['id']}?definitivo=true")[0] == 200 and ana.j("GET", f"/api/personajes/{c['id']}")[0] == 404,
              "desde la papelera, borrar para siempre")

    # ── permisos por sección
    if os.environ.get("DATABASE_URL"):
        await sql("UPDATE usuarios SET rol = 'lector' WHERE id = $1::uuid", beto_id)
        comprobar(beto.j("GET", "/api/personajes")[0] == 200, "lector: ve los personajes")
        st, r = beto.j("POST", "/api/personajes", {"nombre": "No", "parametros": {}})
        comprobar(st == 403 and r.get("seccion") == "personajes", "lector: no crea personajes (sección personajes)")
        comprobar(beto.j("POST", "/api/personajes/limpiar", {"parametros": {}})[0] == 200, "lector: sí puede comprobar parámetros")
        await sql("UPDATE usuarios SET rol = 'editor', permisos = '{\"personajes\": \"editar\"}' WHERE id = $1::uuid", beto_id)
        st, r = beto.j("POST", f"/api/personajes/{cb['id']}/publicar")
        comprobar(st == 403 and r.get("seccion") == "personajes", "con «personajes: editar» no puede publicar")
        await sql("UPDATE usuarios SET permisos = '{\"personajes\": \"ninguno\"}' WHERE id = $1::uuid", beto_id)
        comprobar(beto.j("GET", "/api/personajes")[0] == 403, "sin la sección no ve nada")
        await sql("UPDATE usuarios SET permisos = '{}' WHERE id = $1::uuid", beto_id)
    else:
        print("(sin DATABASE_URL: no se prueban los roles)")

    # ── MCP (y por tanto el chat del panel)
    try:
        from mcp import ClientSession
        from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client
    except ImportError:
        print("(sin el paquete mcp: no se prueba el MCP)")
        return
    st, tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "pruebas"})
    async with create_mcp_http_client(headers={"Authorization": "Bearer " + tok["token"]}) as http:
        async with streamable_http_client(BASE + "/mcp", http_client=http) as (r, w, *_):
            async with ClientSession(r, w) as s:
                await s.initialize()
                nombres = {t.name for t in (await s.list_tools()).tools}
                comprobar({"crear_personaje", "leer_personaje", "cambiar_personaje", "buscar_personajes", "personaje_a_proyecto"} <= nombres,
                          "el MCP tiene las herramientas de personajes")

                async def llamar(h, **a):
                    res = await s.call_tool(h, a)
                    txt = "".join(getattr(x, "text", "") for x in res.content)
                    return {"_error": txt} if getattr(res, "is_error", False) else json.loads(txt)

                r = await llamar("crear_personaje", nombre="Guarda", parametros={"cuerpo": {"altura_m": 1.9}, "ropa": ["chaqueta", "gorra"]})
                comprobar("personaje" in r and r["parametros"]["cuerpo"]["altura_m"] == 1.9 and "/personajes?id=" in r["personaje"]["editar"],
                          "crear_personaje lo guarda y da el enlace para editarlo")
                gid = r["personaje"]["id"]
                r2 = await llamar("crear_personaje", nombre="X", parametros={}, publicar=True)
                comprobar("_error" in r2 and "publica" in r2["_error"], "el asistente no puede publicar")
                r = await llamar("leer_personaje", personaje=gid)
                comprobar(r["parametros"]["ropa"][1]["pieza"] == "gorra" and r["version"] == 1, "leer_personaje")
                p2 = dict(r["parametros"], barba="corta")
                r = await llamar("cambiar_personaje", personaje=gid, parametros=p2, nota="barba")
                comprobar(r["parametros"]["barba"] == "corta" and r["version"] == 2, "cambiar_personaje guarda una versión nueva")
                r = await llamar("buscar_personajes", texto="Guarda", biblioteca="mio")
                comprobar(any(x["id"] == gid for x in r["personajes"]), "buscar_personajes")
                r = await llamar("cambiar_personaje", personaje=base[0]["id"], parametros={}, nota="x")
                comprobar("_error" in r, "no cambia uno de la base")
                r = await llamar("personaje_a_proyecto", personaje=gid, mapa=pr["id"])
                comprobar("_error" in r and "armado" in r["_error"], "a un mapa sin modelo: avisa que hay que armarlo")
                if os.environ.get("DATABASE_URL"):
                    await sql("UPDATE usuarios SET permisos = '{\"personajes\": \"ver\"}' WHERE id = $1::uuid", ana_id)
                    r = await llamar("crear_personaje", nombre="No", parametros={})
                    comprobar("_error" in r, "MCP: con «personajes: ver» no crea")
                    comprobar("personajes" in await llamar("buscar_personajes"), "MCP: …pero sí busca")
                    await sql("UPDATE usuarios SET permisos = '{}' WHERE id = $1::uuid", ana_id)


asyncio.run(main())
print("\n%s" % ("TODO BIEN" if not cliente.fallos else "%d FALLOS" % cliente.fallos))
sys.exit(1 if cliente.fallos else 0)
