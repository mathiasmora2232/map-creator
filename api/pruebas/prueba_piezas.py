"""Piezas reutilizables (docs/DISENO_PIEZAS.md) contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test.

- Crear (de mapa y de modelo), miniatura, categorías, búsqueda sin tildes, cambiar (el contenido sube la versión), copiar, borrar.
- Privada: nadie más la ve ni con el id; publicada la ven todos, pero solo el dueño la cambia.
- Sin sesión, nada. Permisos de la sección «Piezas»: lector solo ve; sin nivel no ve; publicar pide «publicar».
- Pieza de modelo → GLB y → modelo del mapa (documento «assets»).

    podman run --rm --pod <pod> -v ./api/pruebas:/pruebas:ro localhost/map-creator:dev python /pruebas/prueba_piezas.py http://127.0.0.1:8000
"""
import sys
import time

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
MARCO = [{"forma": "caja", "nombre": "Marco", "centro": [0, 0.75, 0], "tamano": [1.2, 1.5, 0.1], "color": "#6b4a2f"},
         {"forma": "caja", "nombre": "Vidrio", "centro": [0, 0.75, 0], "tamano": [1.0, 1.3, 0.02], "color": "#a8c8e0", "opacidad": 0.4}]
TORRE = {"objetos": [
    {"id": "n-m-a1", "tipo": "muro", "datos": {"x": 0, "y": 0, "z": -2, "sx": 4, "sy": 6, "sz": 0.4, "giroY": 0, "color": "#bbb"}},
    {"id": "n-m-a2", "tipo": "puerta", "datos": {"x": 0, "y": 0, "z": -2, "sx": 1, "sy": 2.1, "sz": 0.1, "muro": "n-m-a1"}, "props": {"nombre": "Entrada", "pieza": {"id": "x"}}},
    {"tipo": "farola", "datos": {"x": 1.5, "y": 0, "z": 0}},
]}
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


def cuenta(nombre, email=None):
    c, email = Cliente(), email or f"{nombre.lower()}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    if st == 409:
        st, u = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, c.j("GET", "/api/cuenta/yo")[1]["id"]


def main():
    adm, _ = cuenta("Admin", "admin-prueba@prueba.test")
    ana, _ = cuenta("Ana")
    beto, beto_id = cuenta("Beto")
    anon = Cliente()

    # ── crear ──
    st, p = ana.j("POST", "/api/piezas", {"nombre": "Torre de guardia", "origen": "mapa", "contenido": TORRE, "categoria": "Torres",
                                          "etiquetas": "medieval, piedra  medieval", "miniatura": PNG})
    comprobar(st == 200 and p["version"] == 1 and p["categoria"] == "torres" and p["etiquetas"] == ["medieval", "piedra"] and p["miniatura"] == PNG
              and p["n_objetos"] == 3 and not p["publicada"] and p["mia"], "crear pieza de mapa (categoría y etiquetas limpias, miniatura)")
    torre = p["id"]
    comprobar("pieza" not in (p["contenido"]["objetos"][1].get("props") or {}) and p["contenido"]["objetos"][1]["props"]["nombre"] == "Entrada",
              "el enlace props.pieza no se guarda dentro de la pieza (lo pone cada copia)")
    comprobar(p["tamano"] == [4.0, 6.0, 2.4] or p["tamano"][1] == 6.0, "tamaño calculado (%s)" % p["tamano"])
    st, v = ana.j("POST", "/api/piezas", {"nombre": "Ventana de madera", "origen": "modelo", "contenido": {"partes": MARCO}, "categoria": "ventanas"})
    comprobar(st == 200 and v["n_partes"] == 2 and (v["miniatura"] or "").startswith("data:image/"), "crear pieza de modelo (miniatura dibujada en el servidor)")
    ventana = v["id"]
    comprobar(ana.j("POST", "/api/piezas", {"nombre": "", "origen": "mapa", "contenido": TORRE})[0] == 400, "sin nombre: 400")
    comprobar(ana.j("POST", "/api/piezas", {"nombre": "x", "origen": "mapa", "contenido": {"objetos": []}})[0] == 400, "pieza de mapa vacía: 400")
    st, e = ana.j("POST", "/api/piezas", {"nombre": "x", "origen": "modelo", "contenido": {"partes": [{"forma": "rombo"}]}})
    comprobar(st == 400 and "rombo" in e["error"], "parte con forma inventada: 400 con motivo")
    comprobar(ana.j("POST", "/api/piezas", {"nombre": "x", "origen": "mapa", "contenido": TORRE, "miniatura": "javascript:alert(1)"})[0] == 400,
              "miniatura que no es imagen: 400")
    st, _ = ana.j("POST", "/api/piezas", {"nombre": "Ventana gótica", "origen": "modelo", "contenido": {"partes": MARCO}, "categoria": "ventanas", "etiquetas": ["arco"]})

    # ── búsqueda y categorías ──
    st, r = ana.j("GET", "/api/piezas?q=GUARDIA")
    comprobar(st == 200 and [x["id"] for x in r["piezas"]] == [torre] and "contenido" not in r["piezas"][0], "buscar por nombre (sin mayúsculas, sin contenido en la lista)")
    st, r = ana.j("GET", "/api/piezas?q=piedra")
    comprobar([x["id"] for x in r["piezas"]] == [torre], "buscar por etiqueta")
    st, r = ana.j("GET", "/api/piezas?categoria=ventanas")
    comprobar(len(r["piezas"]) == 2 and all(x["categoria"] == "ventanas" for x in r["piezas"]), "filtrar por categoría")
    st, r = ana.j("GET", "/api/piezas?q=gotica")
    comprobar(len(r["piezas"]) == 1, "buscar sin tildes")
    st, c = ana.j("GET", "/api/piezas/categorias")
    cats = {x["id"]: x["n"] for x in c["categorias"]}
    comprobar(cats.get("ventanas") == 2 and cats.get("torres") == 1 and "escaleras" in cats, "categorías con su cuenta (y las de siempre)")

    # ── privada ──
    comprobar(beto.j("GET", "/api/piezas/" + torre)[0] == 404, "otra cuenta no ve una pieza privada ni con el id")
    comprobar(not beto.j("GET", "/api/piezas?q=guardia")[1]["piezas"], "ni en su búsqueda")
    comprobar(beto.j("PATCH", "/api/piezas/" + torre, {"nombre": "mía"})[0] == 404, "ni la cambia")
    rutas = ["/api/piezas", "/api/piezas/categorias", "/api/piezas/" + torre, "/api/piezas/%s/glb" % ventana]
    comprobar(all(anon.pedir("GET", x)[0] == 401 for x in rutas) and anon.j("POST", "/api/piezas", {"nombre": "x", "origen": "mapa", "contenido": TORRE})[0] == 401,
              "sin sesión no responde nada")

    # ── cambiar: el contenido sube la versión ──
    st, p = ana.j("PATCH", "/api/piezas/" + torre, {"nombre": "Torre alta", "etiquetas": ["piedra"]})
    comprobar(st == 200 and p["nombre"] == "Torre alta" and p["version"] == 1, "renombrar no cambia la versión")
    t2 = {"objetos": TORRE["objetos"] + [{"tipo": "farola", "datos": {"x": -1.5, "y": 0, "z": 0}}]}
    st, p = ana.j("PATCH", "/api/piezas/" + torre, {"contenido": t2})
    comprobar(st == 200 and p["version"] == 2 and p["n_objetos"] == 4 and p["miniatura"] == PNG, "cambiar el contenido sube la versión (y conserva la miniatura)")

    # ── publicar y copiar ──
    st, p = ana.j("POST", "/api/piezas/%s/publicar" % torre, {"publicada": True})
    comprobar(st == 200 and p["publicada"], "publicar")
    st, r = beto.j("GET", "/api/piezas?q=torre")
    comprobar([x["id"] for x in r["piezas"]] == [torre] and not r["piezas"][0]["mia"] and r["piezas"][0]["autor"] == "Ana", "publicada: la ve otra cuenta (con su autora)")
    comprobar(beto.j("GET", "/api/piezas?q=torre&de=mias")[1]["piezas"] == [], "pero no entre las suyas")
    st, e = beto.j("PATCH", "/api/piezas/" + torre, {"nombre": "mía"})
    comprobar(st == 403 and "cópiala" in e["error"], "no la puede cambiar: le dice que la copie")
    comprobar(beto.j("DELETE", "/api/piezas/" + torre)[0] == 403, "ni borrarla")
    st, cp = beto.j("POST", "/api/piezas/%s/copiar" % torre)
    comprobar(st == 200 and cp["mia"] and cp["version"] == 1 and cp["n_objetos"] == 4 and cp["id"] != torre and not cp["publicada"], "copiar a mis piezas: nueva, privada, versión 1")
    comprobar(beto.j("PATCH", "/api/piezas/" + cp["id"], {"categoria": "muros"})[1]["categoria"] == "muros", "la copia sí la cambia")

    # ── modelo: GLB y al mapa ──
    st, cab, glb = ana.pedir("GET", "/api/piezas/%s/glb" % ventana)
    comprobar(st == 200 and glb[:4] == b"glTF" and cab.get("content-type", cab.get("Content-Type", "")).startswith("model/gltf-binary"), "GLB de una pieza de modelo")
    comprobar(ana.pedir("GET", "/api/piezas/%s/glb" % torre)[0] == 409, "una pieza de mapa no tiene GLB (409)")
    st, pr = ana.j("POST", "/api/proyectos", {"nombre": "Con piezas", "plantilla": "vacio"})
    pid = pr["id"]
    st, a = ana.j("POST", "/api/piezas/%s/a-proyecto" % ventana, {"proyecto": pid})
    comprobar(st == 200 and a["asset_proyecto"].startswith("as-") and a["tipo_para_colocar"] == "modelo:" + a["asset_proyecto"], "pieza de modelo → modelo del mapa")
    st, docs = ana.j("GET", "/api/db/assets", cab={"X-OO-Proyecto": pid})
    texto = str(docs)
    comprobar(st == 200 and a["asset_proyecto"] in texto and ventana in texto, "el documento «assets» guarda de qué pieza viene (%s)" % st)
    comprobar(beto.j("POST", "/api/piezas/%s/a-proyecto" % ventana, {"proyecto": pid})[0] == 404, "en un mapa ajeno: no")

    # ── permisos de la sección ──
    adm.j("PATCH", f"/api/admin/usuarios/{beto_id}", {"rol": "lector"})
    st, r = beto.j("GET", "/api/piezas?q=torre")
    comprobar(st == 200 and r["piezas"], "lector: ve las piezas publicadas")
    st, e = beto.j("POST", "/api/piezas", {"nombre": "x", "origen": "mapa", "contenido": TORRE})
    comprobar(st == 403 and e.get("seccion") == "piezas", "lector: no crea (403, sección piezas)")
    comprobar(beto.j("PATCH", "/api/piezas/" + cp["id"], {"nombre": "y"})[0] == 403, "lector: no cambia ni sus piezas")
    adm.j("PATCH", f"/api/admin/usuarios/{beto_id}", {"rol": "editor", "permisos": {"piezas": "ninguno"}})
    comprobar(beto.j("GET", "/api/piezas")[0] == 403, "sin nivel en Piezas: ni la lista")
    adm.j("PATCH", f"/api/admin/usuarios/{beto_id}", {"permisos": {"piezas": "editar"}})
    comprobar(beto.j("POST", "/api/piezas/%s/publicar" % cp["id"], {"publicada": True})[0] == 403, "con «editar» no publica (pide «publicar»)")
    comprobar(beto.j("PATCH", "/api/piezas/" + cp["id"], {"nombre": "Torre de Beto"})[0] == 200, "con «editar» sí cambia las suyas")
    adm.j("PATCH", f"/api/admin/usuarios/{beto_id}", {"permisos": {"piezas": None}})
    st, cuentaB = beto.j("GET", "/api/cuenta/yo")
    comprobar(cuentaB["permisos"].get("piezas") == "publicar", "su cuenta muestra el nivel de Piezas (editor: publicar)")
    st, ev = adm.j("GET", "/api/admin/auditoria?tipo=plataforma")
    comprobar(st == 200 and "pieza_crear" in str(ev), "auditoría: guardar una pieza queda apuntado")

    # ── borrar ──
    comprobar(ana.j("POST", "/api/piezas/%s/publicar" % torre, {"publicada": False})[1]["publicada"] is False, "retirar la publicación")
    comprobar(beto.j("GET", "/api/piezas/" + torre)[0] == 404, "retirada: otra cuenta ya no la ve")
    comprobar(ana.j("DELETE", "/api/piezas/" + torre)[0] == 200 and ana.j("GET", "/api/piezas/" + torre)[0] == 404, "borrar")

    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)


if __name__ == "__main__":
    main()
