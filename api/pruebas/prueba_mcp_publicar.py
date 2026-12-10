"""Publicar desde el MCP (docs/mcp/ENCARGO_PUBLICAR.md), contra un servidor de PRUEBA:
    podman exec <app> python /p/prueba_mcp_publicar.py http://127.0.0.1:8000

- sin el permiso «Publicar» del token: error que dice cuál y dónde se activa (dry_run y despublicar sí van)
- dry_run: qué se publicaría y qué falla, sin cambiar nada
- validaciones: ficha, miniatura (se dibuja si falta), revisión del modelo, personaje sin armar
- solo lo propio; un id que no existe
- historial de publicaciones (vía MCP), registro de actividad, estado y fecha en listar_assets y ver_asset
- versión nueva de algo ya publicado: aviso, actualizar_publica=false y true
- editar_asset(publicar=true) con la misma lógica; piezas y personajes
"""
import asyncio
import base64
import json
import struct
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from prueba_mcp_mejoras import Mcp, comprobar, cuenta  # noqa: E402
import cliente  # noqa: E402

PIEZAS = [{"forma": "caja", "centro": [0, 0.45, 0], "tamano": [1.8, 0.06, 0.5], "color": "#8a5a2b"},
          {"forma": "cilindro", "centro": [-0.8, 0.21, 0], "tamano": [0.06, 0.42, 0.06], "color": "#333333"},
          {"forma": "cilindro", "centro": [0.8, 0.21, 0], "tamano": [0.06, 0.42, 0.06], "color": "#333333"}]
FICHA = {"descripcion": "Banca de parque de madera", "categoria": "mobiliario", "subcategoria": "bancas", "etiquetas": ["banca", "parque"]}
PNG = "data:image/png;base64," + base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000" "1f15c4890000000d49444154789c6360f80f0000010100005a4d6f4a0000000049454e44ae426082")).decode()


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
    return b"glTF" + struct.pack("<II", 2, total) + struct.pack("<I", len(js)) + b"JSON" + js + struct.pack("<I", len(pos)) + b"BIN\0" + pos   # = prueba_mcp.py (importarla la correría entera)


def permiso(c, tid, on):
    st, r = c.j("PATCH", "/api/cuenta/tokens/" + tid, {"publicar": on})
    assert st == 200, (st, r)
    return r


async def main():
    ana, ta = cuenta("Publica")
    bea, tb = cuenta("Ajena")
    st, lista = ana.j("GET", "/api/cuenta/tokens")
    comprobar(st == 200 and lista[0].get("publicar") is False, "el permiso «Publicar» viene apagado en un token nuevo", lista)

    async with Mcp(tb["token"]) as mb:
        ajeno = (await mb.llamar("crear_asset", nombre="Banca de Bea", piezas=PIEZAS, **FICHA))["asset"]["id"]

    async with Mcp(ta["token"]) as m:
        nombres = {t.name for t in (await m.s.list_tools()).tools}
        comprobar("publicar_assets" in nombres, "publicar_assets está en el MCP")
        buena = (await m.llamar("crear_asset", nombre="Banca de parque", piezas=PIEZAS, **FICHA))["asset"]["id"]
        coja = (await m.llamar("crear_asset", nombre="Banca sin ficha", piezas=PIEZAS, categoria="general", etiquetas=["banca"]))["asset"]["id"]
        larga = (await m.llamar("crear_asset", nombre="Mustang 1969", **FICHA,
                                piezas=[{"forma": "caja", "centro": [0, 5, 0], "tamano": [18, 10, 40], "color": "#aa2222"}]))["asset"]["id"]
        subido = (await m.llamar("crear_asset", nombre="Triángulo", glb_base64=base64.b64encode(glb_triangulo()).decode(), **FICHA))["asset"]["id"]

        # sin permiso: error claro; dry_run sí (y lo avisa)
        e = await m.llamar("publicar_assets", ids=[buena])
        comprobar("_error" in e and "«Publicar»" in e["_error"] and "Cuenta → Conexiones" in e["_error"],
                  "sin el permiso del token: dice cuál falta y dónde se activa", e)
        d = await m.llamar("publicar_assets", ids=[buena, coja, larga, subido, ajeno, "00000000-0000-0000-0000-000000000000"], dry_run=True)
        est = {r["id"]: r for r in d["resultados"]}
        comprobar(d.get("no_se_guardo_nada") and d.get("permiso_publicar") is False and "Cuenta → Conexiones" in d.get("aviso_permiso", ""),
                  "dry_run sin permiso: simula y avisa del permiso", d)
        comprobar(est[buena]["estado"] == "se_publicaria" and est[buena].get("version_publica") == 1, "dry_run: la buena se publicaría", est[buena])
        comprobar(est[coja]["estado"] == "rechazado" and all(x in est[coja]["motivos"][0] for x in ("descripción", "categoría", "subcategoría")),
                  "dry_run: a la de ficha incompleta le falta descripción, categoría y subcategoría", est[coja])
        comprobar(est[larga]["estado"] == "rechazado" and any("revisión" in x for x in est[larga]["motivos"]),
                  "dry_run: un modelo con la revisión pendiente no se publica", est[larga])
        comprobar(est[subido]["estado"] == "rechazado" and est[subido]["motivos"] and all("miniatura" in x for x in est[subido]["motivos"]),
                  "dry_run: un .glb subido sin miniatura no se publica (no se puede dibujar aquí)", est[subido])
        comprobar(est[ajeno]["estado"] == "rechazado" and "No es tuyo" in est[ajeno]["motivos"][0], "dry_run: lo de otra persona se rechaza", est[ajeno])
        comprobar(est["00000000-0000-0000-0000-000000000000"]["estado"] == "rechazado", "un id que no existe se rechaza")
        va = await m.llamar("ver_asset", asset=buena)
        comprobar(va.get("publicacion") == "privado" and va.get("publicaciones") == [], "dry_run no cambió nada", va.get("publicacion"))
        print("EJEMPLO dry_run:", d)

        # con permiso (se lee en cada llamada: no hace falta reconectar)
        comprobar(permiso(ana, ta["id"], True).get("publicar") is True, "el permiso se activa desde la cuenta (PATCH)")
        r = await m.llamar("publicar_assets", ids=[buena, coja])
        est = {x["id"]: x for x in r["resultados"]}
        comprobar(est[buena]["estado"] == "publicado" and est[buena]["version_publica"] == 1 and est[buena].get("publicado_en"),
                  "publica la buena (versión 1, con fecha)", est[buena])
        comprobar(est[coja]["estado"] == "rechazado", "la coja sigue sin publicarse (el resto del lote sí)", est[coja])
        va = await m.llamar("ver_asset", asset=buena)
        pubs = va.get("publicaciones") or []
        comprobar(va.get("publicacion") == "publicado" and va.get("publicado_en") and pubs and pubs[0]["accion"] == "publicar"
                  and pubs[0]["via"] == "MCP" and pubs[0]["usuario"], "ver_asset: estado, fecha e historial (vía MCP, usuario)", va)
        la = await m.llamar("listar_assets", de="mios", clase="modelo")
        fila = next(x for x in la["modelos"] if x["id"] == buena)
        comprobar(fila["publicacion"] == "publicado" and fila["publicado_en"], "listar_assets: estado real y fecha", fila)
        h = await m.llamar("ver_historial", asset=buena)
        comprobar(h.get("publicaciones") and h["publicaciones"][0]["via"] == "MCP", "ver_historial(asset) trae las publicaciones", h.get("publicaciones"))
        r = await m.llamar("publicar_assets", ids=[buena])
        comprobar(r["resultados"][0]["estado"] == "ya_publicado", "publicar otra vez sin cambios: ya_publicado", r)

        # versión nueva de algo publicado
        ed = await m.llamar("editar_asset", asset=buena, piezas=PIEZAS + [{"forma": "caja", "centro": [0, 0.72, -0.22], "tamano": [1.8, 0.5, 0.05],
                                                                            "color": "#8a5a2b"}], nota="respaldo")
        comprobar("publicada" in (ed.get("aviso") or "") or "publicado" in (ed.get("aviso") or ""), "editar un modelo publicado avisa", ed.get("aviso"))
        r = (await m.llamar("publicar_assets", ids=[buena]))["resultados"][0]
        comprobar(r["estado"] == "ya_publicado" and r.get("hay_version_nueva") and "actualizar_publica" in r.get("aviso", ""),
                  "versión nueva sin decidir: avisa y pregunta", r)
        r = (await m.llamar("publicar_assets", ids=[buena], actualizar_publica=False))["resultados"][0]
        comprobar(r["estado"] == "ya_publicado" and r["version_publica"] == 1, "actualizar_publica=false: se queda la anterior", r)
        r = (await m.llamar("publicar_assets", ids=[buena], actualizar_publica=True, dry_run=True))["resultados"][0]
        comprobar(r["estado"] == "se_actualizaria" and r["version_publica"] == 2, "dry_run de actualizar: dice la versión que quedaría", r)
        r = (await m.llamar("publicar_assets", ids=[buena], actualizar_publica=True))["resultados"][0]
        comprobar(r["estado"] == "actualizado" and r["version_publica"] == 2 and r.get("aviso"), "actualizar_publica=true: versión 2 pública", r)
        h = await m.llamar("ver_historial", asset=buena)
        comprobar([p["accion"] for p in h["publicaciones"][:2]] == ["actualizar", "publicar"], "historial: actualizar y publicar", h["publicaciones"])

        # editar_asset(publicar=…) con la misma lógica: completa la ficha y publica en una llamada; luego despublica
        r = await m.llamar("editar_asset", asset=coja, categoria="mobiliario", subcategoria="bancas", etiquetas=["banca", "madera"],
                           descripcion="Banca sencilla", publicar=True)
        comprobar((r.get("publicacion") or {}).get("estado") == "publicado", "editar_asset completa la ficha y publica", r)
        r = await m.llamar("editar_asset", asset=coja, publicar=False)
        comprobar((r.get("publicacion") or {}).get("estado") == "despublicado", "editar_asset(publicar=false) despublica", r)
        r = await m.llamar("publicar_assets", ids=[coja], publico=False)
        comprobar(r["resultados"][0]["estado"] == "ya_privado", "despublicar lo privado: ya_privado", r)

        # piezas: miniatura que se dibuja, ficha y despublicar sin el permiso
        pid = (await m.llamar("crear_mapa", nombre="Piezas a publicar", ancho=30, largo=30))["id"]
        mu = await m.llamar("construir", mapa=pid, paredes=[{"x1": 0, "z1": 0, "x2": 4, "z2": 0}, {"x1": 4, "z1": 0, "x2": 4, "z2": 3}])
        pz = (await m.llamar("crear_asset_desde_seleccion", mapa=pid, ids=mu["paredes"], nombre="Esquina"))["id"]
        r = (await m.llamar("publicar_assets", ids=[pz], dry_run=True))["resultados"][0]
        comprobar(r["estado"] == "rechazado" and "2 etiquetas" in r["motivos"][0] and "subcategoría" not in r["motivos"][0],
                  "pieza sin ficha: rechazada (las piezas no piden subcategoría)", r)
        await m.llamar("editar_asset", asset=pz, descripcion="Esquina de dos muros", categoria="muros", etiquetas=["esquina", "muro"])
        r = (await m.llamar("publicar_assets", ids=[pz]))["resultados"][0]
        comprobar(r["estado"] == "publicado", "pieza con ficha: publicada", r)
        vp = await m.llamar("ver_asset", asset=pz)
        comprobar(vp.get("publicacion") == "publicado" and vp.get("publicado_en") and vp["publicaciones"][0]["via"] == "MCP",
                  "ver_asset de la pieza: estado, fecha e historial", vp.get("publicaciones"))
        ed = await m.llamar("editar_asset", asset=pz, objetos=[{"tipo": "caja_madera", "datos": {"x": 0, "y": 0, "z": 0}}])
        comprobar("publicada" in (ed.get("aviso") or ""), "cambiar una pieza publicada avisa que ya lo ven los demás", ed)

        # personajes: sin armar se rechaza; armado (GLB y miniatura), se publica
        pj = (await m.llamar("crear_personaje", nombre="Guarda", parametros={"cuerpo": {"altura_m": 1.9}}, descripcion="Guarda del castillo"))
        pj = pj["personaje"]["id"]
        r = (await m.llamar("publicar_assets", ids=[pj]))["resultados"][0]
        comprobar(r["estado"] == "rechazado" and any("armado" in x for x in r["motivos"]), "personaje sin armar: rechazado", r)
        st, _ = ana.j("PUT", "/api/personajes/" + pj, {"glb_base64": base64.b64encode(glb_triangulo()).decode(), "mini": PNG})
        comprobar(st == 200, "subo el modelo armado del personaje", st)
        r = (await m.llamar("publicar_assets", ids=[pj]))["resultados"][0]
        comprobar(r["clase"] == "personaje" and r["estado"] == "publicado" and r["version_publica"] == 1, "personaje armado: publicado", r)
        lp = await m.llamar("leer_personaje", personaje=pj)
        comprobar("publicado" in str(lp.get("personaje") or lp), "leer_personaje: publicado", lp)
        hp = await m.llamar("historial_personaje", personaje=pj)
        comprobar(hp.get("publicaciones") and hp["publicaciones"][0]["accion"] == "publicar", "historial_personaje: publicaciones", hp.get("publicaciones"))

        # sin el permiso: despublicar sí, publicar no
        permiso(ana, ta["id"], False)
        r = await m.llamar("publicar_assets", ids=[pz], publico=False)
        comprobar(r["resultados"][0]["estado"] == "despublicado", "despublicar no necesita el permiso del token", r)
        e = await m.llamar("editar_asset", asset=pz, publicar=True)
        comprobar("_error" in e and "«Publicar»" in e["_error"], "editar_asset(publicar=true) sin el permiso: el mismo error", e)

    # el nivel «publicar» de la sección también cuenta (permiso por sección del panel, «Editar y publicar»)
    adm = cliente.Cliente()
    st, _ = adm.j("POST", "/api/cuenta/registro", {"nombre": "Admin", "email": "admin-prueba@prueba.test", "clave": "clave-segura-1"})
    if st != 200:
        st, _ = adm.j("POST", "/api/cuenta/entrar", {"email": "admin-prueba@prueba.test", "clave": "clave-segura-1"})
    uid = ana.j("GET", "/api/cuenta/yo")[1]["id"]
    st, _ = adm.j("PATCH", "/api/admin/usuarios/" + uid, {"permisos": {"assets": "editar"}})
    if st == 200:
        permiso(ana, ta["id"], True)
        async with Mcp(ta["token"]) as m:
            r = await m.llamar("publicar_assets", ids=[buena], publico=False)
            comprobar(r["resultados"][0]["estado"] == "rechazado" and "permiso para publicar" in r["resultados"][0]["motivos"][0],
                      "sin el nivel «publicar» de la sección (solo editar): rechazado y dice por qué", r)
        st, act = adm.j("GET", "/api/admin/usuarios/%s/actividad" % uid)
        txt = str(act)
        comprobar(st == 200 and "asset_publicar" in txt and "'via': 'mcp'" in txt, "el registro de actividad apunta la publicación (vía MCP)", txt[:400])
        adm.j("PATCH", "/api/admin/usuarios/" + uid, {"permisos": {"assets": None}})
    else:
        print("(sin OO_ADMINS=admin-prueba@prueba.test: salto el caso del nivel por sección)")


if __name__ == "__main__":
    asyncio.run(main())
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)
