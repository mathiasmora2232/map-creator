"""Prueba del catálogo y las bibliotecas (parte F) contra un servidor de PRUEBA: crea cuentas y assets.

- Sin sesión, ninguna ruta de la biblioteca responde (ni listas, ni miniaturas, ni archivos, ni mapas).
- Lo privado no se ve ni se descarga con su id. Publicar guarda una versión fija; quien añade un asset a su catálogo se queda con esa
  versión, ve «hay versión nueva» y la conserva aunque el autor despublique. Duplicar respeta la licencia y deja crédito.
- Papelera, reportes (y retirar, si la primera cuenta es la del administrador).

    podman run --rm --pod <pod> -v ./api/pruebas:/pruebas:ro localhost/map-creator:dev python /pruebas/prueba_catalogo.py http://127.0.0.1:8000
"""
import sys
import time

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

sufijo = str(int(time.time() * 1000))
CAJA = [{"forma": "caja", "nombre": "Hoja", "centro": [0, 1.05, 0], "tamano": [0.9, 2.1, 0.05], "color": "#8a5a34", "acabado": "madera"}]


def cuenta(nombre):
    c = Cliente()
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": "%s-%s@prueba.test" % (nombre.lower(), sufijo), "clave": "clave-segura-1"})
    assert st == 200, (st, u)
    return c, u


def main():
    ana, ua = cuenta("Ana")
    beto, _ = cuenta("Beto")
    anon = Cliente()

    # ── ficha propuesta y creación (privado siempre) ──
    st, f = ana.j("POST", "/api/biblioteca/ficha-propuesta", {"nombre": "Puerta de roble", "piezas": CAJA})
    comprobar(st == 200 and f["uso"] == "puerta" and f["apoyo"] == "pared" and f["categoria"] != "general" and "madera" in f["materiales"],
              "ficha propuesta sin IA: puerta, en la pared, de madera")
    st, r = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Puerta de roble", "piezas": CAJA, "visibilidad": "publica"})
    comprobar(st == 400, "no se puede crear ya publicado (Publicar es aparte)")
    st, r = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Puerta de roble", "piezas": CAJA})
    a = r["asset"]
    comprobar(st == 200 and a["visibilidad"] == "privada" and a["uso"] == "puerta" and a["estado"] == "guardado", "creado privado, con la ficha propuesta")
    aid = a["id"]
    st, cat = ana.j("GET", "/api/biblioteca/assets")
    comprobar(any(x["id"] == aid for x in cat), "lo creado sale en el catálogo de su autora (listo para los mapas)")

    # ── sin sesión: nada ──
    rutas = ["/api/biblioteca/assets", "/api/biblioteca/assets?biblioteca=comunidad", "/api/biblioteca/assets/%s" % aid,
             "/api/biblioteca/assets/%s/archivo" % aid, "/api/biblioteca/assets/%s/piezas" % aid, "/api/biblioteca/assets/%s/historial" % aid,
             "/api/biblioteca/mapas", "/api/biblioteca/mapas/comunidad", "/api/biblioteca/opciones", "/api/plantillas"]
    malas = [x for x in rutas if anon.pedir("GET", x)[0] not in (401, 404, 405)]
    comprobar(not malas, "sin sesión ninguna ruta de la biblioteca responde con datos %s" % (malas or ""))
    st, _, _ = anon.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(st == 401, "sin sesión, el archivo pide entrar (401)")
    st, _, _ = anon.pedir("POST", "/api/biblioteca/assets/%s/publicar" % aid)
    comprobar(st == 401, "sin sesión no se publica")

    # ── privado: nadie más lo ve, ni con el id ──
    st, _ = beto.j("GET", "/api/biblioteca/assets/%s" % aid)
    st2, _, _ = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(st == 404 and st2 == 404, "otra persona no ve ni descarga lo privado aunque sepa el id")
    st, _ = beto.j("POST", "/api/biblioteca/catalogo/%s" % aid)
    comprobar(st == 404, "no puede añadir a su catálogo algo privado")

    # ── publicar: versión 1 ──
    st, p = ana.j("POST", "/api/biblioteca/assets/%s/publicar" % aid)
    comprobar(st == 200 and p["publicado"] and p["version"] == 1, "Publicar guarda la versión 1")
    st, com = beto.j("GET", "/api/biblioteca/assets?biblioteca=comunidad&q=roble")
    comprobar(any(x["id"] == aid for x in com), "otra persona la ve en la Comunidad")
    st, cat = beto.j("GET", "/api/biblioteca/assets?q=roble")
    comprobar(not any(x["id"] == aid for x in cat), "sin añadirla no le aparece al construir")
    st, c = beto.j("POST", "/api/biblioteca/catalogo/%s" % aid)
    comprobar(st == 200 and c["en_catalogo"] == 1, "la añade a su catálogo (versión 1)")
    st, cat = beto.j("GET", "/api/biblioteca/assets?q=roble")
    comprobar(any(x["id"] == aid and not x["hay_version_nueva"] for x in cat), "ahora sí le aparece al construir")
    st, _, v1 = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)

    # ── la autora cambia el modelo y publica la versión 2 ──
    pz2 = CAJA + [{"forma": "cilindro", "nombre": "Pomo", "centro": [0.35, 1, 0.05], "tamano": [0.06, 0.06, 0.06], "color": "#c8a94a"}]
    st, _ = ana.j("PUT", "/api/biblioteca/modelos/%s" % aid, {"piezas": pz2})
    st, _, v1b = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(st == 200 and v1b == v1, "cambiar el modelo no toca la versión que otros tienen")
    ana.j("POST", "/api/biblioteca/assets/%s/publicar" % aid)
    st, cat = beto.j("GET", "/api/biblioteca/assets?q=roble")
    x = next((x for x in cat if x["id"] == aid), {})
    comprobar(x.get("hay_version_nueva") is True and x.get("en_catalogo") == 1, "sale «hay versión nueva» y no cambia sola")
    st, _, sigue = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(sigue == v1, "mientras no la actualice, descarga su versión 1")
    st, h = beto.j("GET", "/api/biblioteca/assets/%s/historial" % aid)
    comprobar(st == 200 and [v["version"] for v in h] == [2, 1], "historial con las dos versiones")
    beto.j("POST", "/api/biblioteca/catalogo/%s" % aid)
    st, _, v2 = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(v2 != v1, "al actualizar, pasa a la versión 2")

    # ── despublicar no rompe a quien ya lo tiene ──
    st, d = ana.j("POST", "/api/biblioteca/assets/%s/despublicar" % aid)
    comprobar(st == 200 and not d["publicado"], "Despublicar")
    st, com = beto.j("GET", "/api/biblioteca/assets?biblioteca=comunidad&q=roble")
    st2, _, sigue = beto.pedir("GET", "/api/biblioteca/assets/%s/archivo" % aid)
    comprobar(not any(x["id"] == aid for x in com) and st2 == 200 and sigue == v2, "ya no sale en la Comunidad, pero quien lo tenía lo conserva")
    carlos, _ = cuenta("Carlos")
    st, _ = carlos.j("GET", "/api/biblioteca/assets/%s" % aid)
    comprobar(st == 404, "quien no lo tenía ya no lo ve")

    # ── duplicar con crédito y licencia ──
    st, dup = beto.j("POST", "/api/biblioteca/assets/%s/duplicar" % aid, {})
    comprobar(st == 200 and dup["mio"] and dup["origen_autor"] == "Ana" and dup["visibilidad"] == "privada", "duplicar: copia propia con crédito a la autora")
    ana.j("PATCH", "/api/biblioteca/assets/%s" % aid, {"licencia": "sin-copias"})
    st, _ = beto.j("POST", "/api/biblioteca/assets/%s/duplicar" % aid, {})
    comprobar(st == 403, "con licencia «sin copias» no se puede duplicar")

    # ── ficha, estados y papelera ──
    st, e = ana.j("PATCH", "/api/biblioteca/assets/%s" % aid, {"subcategoria": "interior", "apoyo": "pared", "estilo": "rústico", "estado": "archivado"})
    comprobar(st == 200 and e["estado"] == "archivado" and e["estilo"] == "rústico", "cambiar la ficha y archivar")
    st, arch = ana.j("GET", "/api/biblioteca/assets?biblioteca=mio&estado=archivado")
    comprobar(any(x["id"] == aid for x in arch), "filtro por estado: archivados")
    st, _ = beto.j("DELETE", "/api/biblioteca/assets/%s" % dup["id"])
    st, pap = beto.j("GET", "/api/biblioteca/assets?biblioteca=mio&estado=papelera")
    comprobar(any(x["id"] == dup["id"] for x in pap), "borrar lo manda a la papelera")
    st, _ = beto.j("PATCH", "/api/biblioteca/assets/%s" % dup["id"], {"estado": "guardado"})
    st, _ = beto.j("DELETE", "/api/biblioteca/assets/%s" % dup["id"])
    st, _ = beto.j("DELETE", "/api/biblioteca/assets/%s?definitivo=true" % dup["id"])
    st2, _ = beto.j("GET", "/api/biblioteca/assets/%s" % dup["id"])
    comprobar(st == 200 and st2 == 404, "restaurar y luego borrar del todo desde la papelera")

    # ── reportes ──
    st, n = ana.j("POST", "/api/biblioteca/modelos", {"nombre": "Silla rara", "piezas": CAJA})
    sid = n["asset"]["id"]
    st, _ = beto.j("POST", "/api/biblioteca/reportes", {"tipo": "asset", "id": sid, "motivo": "no me gusta"})
    comprobar(st == 404, "no se reporta lo que no está publicado")
    ana.j("POST", "/api/biblioteca/assets/%s/publicar" % sid)
    st, rep = beto.j("POST", "/api/biblioteca/reportes", {"tipo": "asset", "id": sid, "motivo": "contenido ofensivo"})
    comprobar(st == 201, "reportar un asset publicado")
    st, _ = beto.j("GET", "/api/biblioteca/reportes")
    comprobar(st == 403, "solo un administrador ve los reportes")
    st, yo = ana.j("GET", "/api/cuenta/yo")
    if yo and yo.get("es_admin"):
        st, lst = ana.j("GET", "/api/biblioteca/reportes")
        rid = next(x["id"] for x in lst if x["objeto"] == sid)
        ana.j("POST", "/api/biblioteca/reportes/%s/retirar" % rid)
        st, com = beto.j("GET", "/api/biblioteca/assets?biblioteca=comunidad&q=silla")
        comprobar(not any(x["id"] == sid for x in com), "el administrador retira el asset y deja de verse")
    else:
        print("(sin probar retirar: la primera cuenta de esta base no es de la prueba)")

    # ── mapas: Base, Comunidad y Lo mío ──
    st, base = beto.j("GET", "/api/biblioteca/mapas/base")
    st2, mio = beto.j("GET", "/api/biblioteca/mapas/mio")
    comprobar(st == 200 and len(base) > 0 and st2 == 200 and all(m.get("mia") for m in mio), "biblioteca de mapas: Base y Lo mío")

    print("\nFallos:", cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


main()
