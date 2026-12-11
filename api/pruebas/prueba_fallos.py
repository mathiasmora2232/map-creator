"""Reportes de fallos (api/app/fallos.py, rutas/fallos.py, migración 028): reportar con captura, el contexto llega limpio (sin tokens,
correos ni «?…»), validaciones, tamaño de imágenes, límite por persona, «Mis reportes» y sus comentarios, que nadie ve los ajenos, que un
lector también reporta, la parte de administración (filtros, abrir = visto, estado, respuesta con aviso, duplicados) y las herramientas
del MCP admin (scope «fallos»: listar_fallos, ver_fallo con imágenes, cambiar_fallo con dry_run).

Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test:
    python api/pruebas/prueba_fallos.py http://127.0.0.1:8000
"""
import asyncio
import base64
import struct
import sys
import zlib

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente  # noqa: E402
from prueba_mcp_admin import Mcp, comprobar, nuevo_token  # noqa: E402
from prueba_mcp_permisos import ADMIN, cuenta  # noqa: E402


def png(w=64, h=48) -> bytes:
    """PNG de prueba sin dependencias: un degradado."""
    filas = b"".join(b"\x00" + b"".join(bytes((x * 4 % 256, y * 5 % 256, 120)) for x in range(w)) for y in range(h))

    def trozo(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b"")


URL_PNG = "data:image/png;base64," + base64.b64encode(png()).decode()
SECRETO = "mc_" + "A1b2C3d4E5f6G7h8I9j0" * 3
CONTEXTO = {
    "donde": "editor", "motor": 12, "pagina": "/editor/?p=123&token=" + SECRETO, "navegador": "Prueba/1.0",
    "token": SECRETO, "email": "ana@prueba.test", "cookie": "mc_acceso=xyz", "pantalla": {"ancho": 1920, "alto": 1080, "dpr": 1},
    "mapa": {"id": "11111111-2222-3333-4444-555555555555", "nombre": "Casa"},
    "errores": [{"t": "2026-12-11T10:00:00Z", "tipo": "consola", "msg": "fallo con Bearer abcdefghijklmnop y " + SECRETO}],
    "red": [{"t": "2026-12-11T10:00:01Z", "metodo": "GET", "url": "/api/proyectos/1/db?clave=secreta", "estado": 500, "ms": 12}],
}


def reporte(c, **k):
    cuerpo = {"que_paso": "Al mover la pared la puerta quedó flotando.", "esperaba": "Que la puerta siguiera a la pared.",
              "gravedad": "bloquea", "contexto": CONTEXTO, "captura": URL_PNG}
    cuerpo.update(k)
    return c.j("POST", "/api/fallos", cuerpo)


async def mcp(adm, n_ana, id_beto_fallo):
    t = nuevo_token(adm, "fallos", scopes=["fallos"])
    sin = nuevo_token(adm, "sin fallos", scopes=["registros"])
    async with Mcp(t["token"]) as m:
        nombres = await m.herramientas()
        comprobar(all(n in nombres for n in ("listar_fallos", "ver_fallo", "cambiar_fallo")), "MCP admin: listar_fallos, ver_fallo y cambiar_fallo")
        r = await m.llamar("listar_fallos", estado="")
        comprobar(isinstance(r, dict) and any(f["numero"] == n_ana for f in r.get("fallos", [])) and all("autor_email" not in f for f in r["fallos"]),
                  "listar_fallos los da (sin correos)", r)
        v = await m.llamar("ver_fallo", fallo="#%d" % n_ana)
        comprobar(v.get("numero") == n_ana and "contexto" in v and v.get("hilo") is not None, "ver_fallo con #número trae contexto y conversación", v)
        crudo = await m.s.call_tool("ver_fallo", {"fallo": str(n_ana), "con_imagenes": True})
        tipos = [c.type for c in crudo.content]
        comprobar("image" in tipos and "text" in tipos, "ver_fallo con_imagenes devuelve la captura como imagen", tipos)
        e = await m.llamar("cambiar_fallo", fallo=id_beto_fallo, estado="arreglado", respuesta="Arreglado en la próxima versión.", dry_run=True)
        comprobar(e.get("ensayo") and e.get("cambio"), "cambiar_fallo con dry_run solo cuenta qué haría", e)
        v2 = await m.llamar("ver_fallo", fallo=id_beto_fallo)
        comprobar(v2.get("estado") != "arreglado", "…y no cambió nada", v2.get("estado"))
        h = await m.llamar("cambiar_fallo", fallo=id_beto_fallo, estado="arreglado", respuesta="Arreglado en la próxima versión.")
        comprobar(h.get("estado") == "arreglado" and h["hilo"][-1]["equipo"], "cambiar_fallo lo marca arreglado con la respuesta", h)
        mal = await m.llamar("cambiar_fallo", fallo=id_beto_fallo, estado="inventado")
        comprobar("_error" in mal, "un estado que no existe da error", mal)
    async with Mcp(sin["token"]) as m:
        r = await m.llamar("listar_fallos")
        comprobar("_error" in r and "fallos" in r["_error"], "un token sin el scope «fallos» no puede", r)
    st, ev = adm.j("GET", "/api/admin/auditoria?evento=mcp_admin")
    comprobar(st == 200 and any((e.get("detalle") or {}).get("herramienta") == "cambiar_fallo" for e in (ev.get("eventos") if isinstance(ev, dict) else ev) or []),
              "cambiar_fallo por el MCP queda en el registro", str(ev)[:300])


def main():
    anon = Cliente()
    comprobar(anon.j("POST", "/api/fallos", {"que_paso": "x", "gravedad": "molesto"})[0] == 401, "sin sesión no se reporta")
    ana, ana_id = cuenta("ana")
    beto, beto_id = cuenta("beto")
    adm, _ = cuenta("admin", ADMIN)

    st, f = reporte(ana)
    comprobar(st == 201 and f["numero"] > 0 and f["captura"] and f["estado"] == "nuevo" and f["version_app"], "reporte con captura (#%s)" % f.get("numero"), f)
    st, d = ana.j("GET", "/api/fallos/" + f["id"])
    ctx = d.get("contexto", {})
    plano = str(ctx)
    comprobar(st == 200 and "token" not in ctx and "email" not in ctx and "cookie" not in ctx, "el contexto pierde las claves sensibles", ctx)
    comprobar(SECRETO not in plano and "Bearer abcdef" not in plano and "secreta" not in plano and "?…" in ctx.get("pagina", ""),
              "y los tokens, el «Bearer» y la parte «?…» de las direcciones", plano[:400])
    comprobar(ctx.get("mapa", {}).get("id") == CONTEXTO["mapa"]["id"] and ctx.get("pantalla", {}).get("ancho") == 1920 and d["version_motor"] == "12",
              "se queda lo útil: mapa, pantalla y motor", ctx)
    st, h, img = ana.pedir("GET", "/api/fallos/%s/captura" % f["id"])
    comprobar(st == 200 and h.get("Content-Type", h.get("content-type", "")).startswith("image/") and img[:4] in (b"\x89PNG", b"\xff\xd8\xff\xe0", b"\xff\xd8\xff\xdb"),
              "la captura la ve su autor (reprocesada)", (st, h.get("Content-Type")))

    # validaciones
    for cuerpo, que in (({"gravedad": "terrible"}, "una gravedad que no existe"), ({"que_paso": "  "}, "sin contar qué pasó"),
                        ({"captura": "data:image/png;base64," + base64.b64encode(b"hola, no soy imagen").decode()}, "una captura que no es imagen"),
                        ({"captura": "data:image/png;base64," + "A" * (7 * 1024 * 1024)}, "una captura de más de 5 MB"),
                        ({"imagen": "esto no es base64 !!"}, "una imagen mal codificada")):
        st, r = reporte(beto, **cuerpo)
        comprobar(st in (400, 413, 415, 422), "se rechaza %s (%s)" % (que, st), r)

    # nadie ve lo ajeno
    comprobar(beto.j("GET", "/api/fallos/" + f["id"])[0] == 404, "otra persona no ve el reporte")
    comprobar(beto.pedir("GET", "/api/fallos/%s/captura" % f["id"])[0] == 404, "ni su captura")
    comprobar(beto.j("POST", "/api/fallos/%s/comentarios" % f["id"], {"texto": "hola"})[0] == 404, "ni lo comenta")
    comprobar(beto.j("GET", "/api/admin/fallos")[0] == 403 and beto.j("PATCH", "/api/admin/fallos/" + f["id"], {"estado": "visto"})[0] == 403,
              "solo los administradores ven la lista y cambian estados")

    # un lector también reporta
    st, r = adm.j("PATCH", f"/api/admin/usuarios/{beto_id}", {"rol": "lector"})
    st, fb = reporte(beto, gravedad="molesto", captura=None, que_paso="El botón de exportar no responde.")
    comprobar(st == 201 and not fb["captura"], "un lector también reporta (sin captura)", fb)
    st, fb2 = reporte(beto, gravedad="molesto", captura=None, que_paso="Exportar no hace nada al pulsar.")

    # límite por persona (5 por hora): ana ya mandó 1
    codigos = [reporte(ana, captura=None, que_paso="Otro fallo %d" % i)[0] for i in range(5)]
    comprobar(codigos[:4] == [201] * 4 and codigos[4] == 429, "límite: 5 reportes por hora y luego 429", codigos)

    st, mios = ana.j("GET", "/api/fallos")
    comprobar(st == 200 and len(mios["fallos"]) == 5 and mios["sin_leer"] == 0, "Mis reportes: los 5, sin novedades", mios.get("sin_leer"))

    # administración
    st, lista = adm.j("GET", "/api/admin/fallos?estado=nuevo&usuario=" + ana_id)
    comprobar(st == 200 and len(lista["fallos"]) == 5 and all(x["autor"] == "ana" for x in lista["fallos"]) and lista["nuevos"] >= 7,
              "lista filtrada por estado y persona", lista.get("nuevos"))
    st, l2 = adm.j("GET", "/api/admin/fallos?gravedad=bloquea&texto=puerta%20qued")
    comprobar(st == 200 and any(x["id"] == f["id"] for x in l2["fallos"]) and all(x["gravedad"] == "bloquea" for x in l2["fallos"]),
              "filtros de gravedad y texto")
    st, l3 = adm.j("GET", "/api/admin/fallos?version=" + f["version_app"].split(" ")[0] + "&estado=")
    comprobar(st == 200 and any(x["id"] == f["id"] for x in l3["fallos"]) and f["version_app"].split(" ")[0] in l3["versiones"], "filtro por versión")
    comprobar(adm.j("GET", "/api/admin/fallos?estado=raro")[0] in (400, 422), "un estado de filtro que no existe da 422")
    st, res = adm.j("GET", "/api/admin/resumen")
    comprobar(st == 200 and res.get("fallos_nuevos", 0) >= 7, "el resumen cuenta los nuevos (insignia de la pestaña)", res.get("fallos_nuevos"))

    st, da = adm.j("GET", "/api/admin/fallos/" + f["id"])
    comprobar(st == 200 and da["estado"] == "visto" and da["autor_email"], "abrirlo lo deja «visto» (y el admin ve el correo)", da.get("estado"))
    comprobar(adm.pedir("GET", "/api/fallos/%s/captura" % f["id"])[0] == 200, "el admin ve la captura")
    st, dc = adm.j("PATCH", "/api/admin/fallos/" + f["id"], {"estado": "en_arreglo", "respuesta": "Gracias, ya lo estamos arreglando."})
    comprobar(st == 200 and dc["estado"] == "en_arreglo" and dc["hilo"][-1]["equipo"] and "En arreglo" in (dc["hilo"][-1]["cambio"] or ""),
              "cambiar estado y responder deja la respuesta del equipo con el cambio", dc.get("hilo"))
    comprobar(ana.j("GET", "/api/fallos/sin-leer")[1]["sin_leer"] == 1, "el autor ve el punto de novedades")
    st, dv = ana.j("GET", "/api/fallos/" + f["id"])
    comprobar(dv["hilo"][-1]["autor"] == "Equipo de Map Creator" and ana.j("GET", "/api/fallos/sin-leer")[1]["sin_leer"] == 0,
              "al abrirlo ve la respuesta del equipo y se quita el punto")
    comprobar(adm.j("PATCH", "/api/admin/fallos/" + f["id"], {})[0] in (400, 422), "un cambio vacío da 422")

    # duplicados
    st, dd = adm.j("PATCH", "/api/admin/fallos/" + fb2["id"], {"duplicado_de": "#%d" % fb["numero"]})
    comprobar(st == 200 and dd["estado"] == "duplicado" and dd["duplicado_numero"] == fb["numero"], "marcar duplicado de #n", dd)
    st, do = adm.j("GET", "/api/admin/fallos/" + fb["id"])
    comprobar(any(x["numero"] == fb2["numero"] for x in do.get("duplicados", [])), "el original lista sus duplicados")
    comprobar(adm.j("PATCH", "/api/admin/fallos/" + fb["id"], {"duplicado_de": fb["id"]})[0] in (400, 422), "no puede ser duplicado de sí mismo")
    comprobar(adm.j("PATCH", "/api/admin/fallos/" + fb["id"], {"estado": "duplicado"})[0] in (400, 422), "duplicado sin decir de cuál da 422")
    comprobar(adm.j("PATCH", "/api/admin/fallos/" + fb["id"], {"duplicado_de": "#999999999"})[0] in (400, 422), "duplicado de uno que no existe da 422")

    # el autor comenta lo ya arreglado: no lo reabre, pero el equipo lo ve como comentario nuevo
    adm.j("PATCH", "/api/admin/fallos/" + f["id"], {"estado": "arreglado"})
    st, dk = ana.j("POST", "/api/fallos/%s/comentarios" % f["id"], {"texto": "Me sigue pasando con las ventanas."})
    comprobar(st == 200 and dk["estado"] == "arreglado" and dk["hilo"][-1]["texto"].startswith("Me sigue"), "el autor comenta sin cambiar el estado", dk.get("estado"))
    st, la = adm.j("GET", "/api/admin/fallos?estado=arreglado&usuario=" + ana_id)
    comprobar(any(x["id"] == f["id"] and x["comentario_nuevo"] for x in la["fallos"]), "el equipo lo ve como «comentario nuevo»")
    st, lab = adm.j("GET", "/api/admin/fallos?estado=abiertos&usuario=" + ana_id)
    comprobar(any(x["id"] == f["id"] for x in lab["fallos"]), "y sale entre los abiertos aunque esté arreglado")
    adm.j("PATCH", "/api/admin/fallos/" + f["id"], {"respuesta": "Lo miramos."})
    st, la = adm.j("GET", "/api/admin/fallos?estado=arreglado&usuario=" + ana_id)
    comprobar(not any(x["id"] == f["id"] and x["comentario_nuevo"] for x in la["fallos"]), "al responder deja de estar pendiente")
    comprobar(ana.j("POST", "/api/fallos/%s/comentarios" % f["id"], {"texto": ""})[0] in (400, 422), "un comentario vacío da 422")

    asyncio.run(mcp(adm, f["numero"], fb["id"]))
    print("\n%s" % ("TODO BIEN" if not cliente.fallos else "%d FALLOS" % cliente.fallos))
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    main()
