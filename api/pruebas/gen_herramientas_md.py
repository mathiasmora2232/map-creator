"""Genera docs/mcp/herramientas.md desde las herramientas registradas (tools/list) y prueba cada ejemplo contra un servidor de PRUEBA
(las que escriben, con dry_run; los ids de ejemplo se cambian por los de un mapa de prueba):
    python api/pruebas/gen_herramientas_md.py http://127.0.0.1:8077 [docs/mcp/herramientas.md]
Sale con error si un ejemplo no encaja con el esquema de su herramienta."""
import asyncio
import json
import re
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from prueba_mcp_permisos import Mcp, cuenta  # noqa: E402

M = "\"mapa\": \"<id del mapa>\""
EJ = {
 "quien_soy": "{}",
 "listar_mapas": '{"texto": "castillo", "limite": 20}',
 "crear_mapa": '{"nombre": "Plaza", "ancho": 80, "largo": 60, "relieve": "colinas"}',
 "ver_mapa": '{%s, "detalle": "completo"}' % M,
 "editar_mapa": '{%s, "nombre": "Plaza mayor", "ancho": 120}' % M,
 "duplicar_mapa": '{%s}' % M,
 "borrar_mapa": '{%s}' % M,
 "restaurar_papelera": '{%s, "lote": 412}' % M,
 "listar_plantillas": '{"texto": "casa"}',
 "guardar_plantilla": '{%s, "nombre": "Casa base"}' % M,
 "buscar_catalogo": '{"texto": "banca", "limite": 5}',
 "listar_objetos": '{%s, "tipo": "muro", "x": 0, "z": 0, "radio": 15}' % M,
 "ver_objeto": '{%s, "ids": ["n-mapa-abc1"]}' % M,
 "medir_objetos": '{%s, "ids": ["n-mapa-abc1", "n-mapa-abc2"]}' % M,
 "medir_distancias": '{%s, "pares": [["n-mapa-abc1", "n-mapa-abc2"]]}' % M,
 "altura_terreno": '{%s, "puntos": [[0, 0], [10, -5]]}' % M,
 "buscar_espacio_libre": '{%s, "ancho": 4, "fondo": 2, "x": 0, "z": 0, "radio": 20}' % M,
 "analizar_mapa": '{%s}' % M,
 "revisar_mapa": '{%s, "dry_run": false}' % M,
 "renderizar_mapa": '{%s, "x": 0, "z": 0, "radio": 25, "px": 900}' % M,
 "bajar_a_caminable": '{%s, "ids": ["n-mapa-llave3"], "dry_run": true}' % M,
 "marcar_intencional": '{%s, "avisos": [{"clase": "se_meten", "id": "n-mapa-abc1", "con": "n-mapa-abc2"}]}' % M,
 "ordenar_mapa": '{%s, "dry_run": true}' % M,
 "crear_efectos": '{%s, "efectos": [{"clase": "particulas", "x": 4, "z": 2, "fx": {"preset": "fuego"}}, {"clase": "postpro", "x": 0, "z": 0, "tamano": [12, 5, 12], "fx": {"bloom": 1, "vineta": 0.3}}, {"clase": "foco", "en_objeto": "n-mapa-coche1", "p": [2.2, 0.7, 0.6], "fx": {"alcance": 30}}]}' % M,
 "marcar_utilizable": '{%s, "ids": ["n-mapa-abc1"], "utilizable": {"clase": "arma", "tipo": "pistola", "dano": 30, "municion": 60, "disparo": [0.25, 0.1, 0]}}' % M,
 "colocar_asset": '{%s, "objetos": [{"tipo": "banca", "x": 3, "z": 2, "giro": 90}, {"pieza": "<id de pieza>", "x": 10, "z": 0}]}' % M,
 "crear_objeto": '{%s, "tipo": "plataforma", "forma": "estrella", "x": 0, "z": 0, "ancho": 6, "fondo": 6, "puntas": 5}' % M,
 "construir": '{%s, "paredes": [{"x1": 0, "z1": 0, "x2": 6, "z2": 0}, {"x1": 6, "z1": 0, "x2": 6, "z2": 4}], "pisos": [{"x": 3, "z": 2, "ancho": 6, "fondo": 4}]}' % M,
 "editar_objetos": '{%s, "cambios": [{"id": "n-mapa-abc1", "tamano": {"x": "+20"}, "ancla": "min"}], "si_version": {"n-mapa-abc1": "95e1ba0b"}}' % M,
 "editar_vertices": '{%s, "cambios": [{"id": "n-mapa-abc1", "accion": "insertar", "arista": 0, "t": 0.5}, {"id": "n-mapa-abc2", "accion": "deformar", "esquina": 7, "y": "+1"}]}' % M,
 "alinear_objetos": '{%s, "ids": ["a", "b", "c"], "eje": "x", "modo": "repartir", "separacion": 2}' % M,
 "duplicar_objetos": '{%s, "ids": ["n-mapa-abc1"], "dx": 3, "copias": 4}' % M,
 "borrar_objetos": '{%s, "ids": ["n-mapa-abc1"], "dry_run": true}' % M,
 "agrupar": '{%s, "ids": ["a", "b"], "nombre": "Kiosco"}' % M,
 "desagrupar": '{%s, "grupo": "grp-mapa-xyz0"}' % M,
 "crear_capa": '{%s, "nombre": "Mobiliario", "color": "#aa3300"}' % M,
 "editar_capa": '{%s, "capa": "Mobiliario", "bloqueada": true}' % M,
 "borrar_capa": '{%s, "capa": "Mobiliario", "destino": "General"}' % M,
 "listar_operaciones": '{"familia": "transformar"}',
 "aplicar_operaciones": '{%s, "operaciones": [{"op": "seleccionar", "nombre": "farola"}, {"op": "duplicar_circulo", "ids": "$0", "centro": [0, 0], "copias": 5}]}' % M,
 "deshacer": '{%s, "lote": 412}' % M,
 "generar_terreno": '{%s, "estilo": "montanas", "semilla": 7}' % M,
 "guardar_version": '{%s, "nombre": "Antes de la plaza"}' % M,
 "ver_historial": '{%s, "limite": 20}' % M,
 "restaurar_version": '{%s, "version": "<id de versión>"}' % M,
 "exportar_mapa": '{%s}' % M,
 "importar_mapa": '{"exportacion_json": "<JSON de exportar_mapa>", "nombre": "Copia importada"}',
 "listar_assets": '{"clase": "pieza", "de": "mios"}',
 "ver_asset": '{"asset": "<id>"}',
 "renderizar_asset": '{"asset": "<id>", "px": 512}',
 "crear_asset": '{"nombre": "Farol", "piezas": [{"forma": "cilindro", "centro": [0, 1.5, 0], "tamano": [0.12, 3, 0.12], "color": "#333333"}, {"forma": "esfera", "centro": [0, 3.15, 0], "tamano": [0.4, 0.4, 0.4], "material": "luz"}]}',
 "crear_asset_desde_seleccion": '{%s, "ids": ["a", "b"], "nombre": "Banca con farola"}' % M,
 "editar_asset": '{"asset": "<id de pieza>", "actualizar_copias": true}',
 "publicar_assets": '{"ids": ["<id de modelo, pieza o personaje>"], "dry_run": true}',
 "aplicar_override_a_prefab": '{%s, "ins": "<copia>"}' % M,
 "revertir_instancia": '{%s, "ins": "<copia>"}' % M,
 "desvincular_instancia": '{%s, "id": "n-mapa-abc1"}' % M,
 "crear_personaje": '{"nombre": "Guardia", "parametros": {"cuerpo": {"altura_m": 1.85, "complexion": 0.6}, "pelo": "corto", "ropa": [{"id": "chaqueta"}, {"id": "pantalon"}, {"id": "botas"}]}}',
 "buscar_personajes": '{"texto": "guardia"}',
 "leer_personaje": '{"personaje": "<id>"}',
 "cambiar_personaje": '{"personaje": "<id>", "parametros": {"cuerpo": {"altura_m": 1.9}}, "nota": "más alto"}',
 "historial_personaje": '{"personaje": "<id>"}',
 "volver_personaje": '{"personaje": "<id>", "version": 2}',
 "personaje_a_proyecto": '{"personaje": "<id>", %s}' % M,
 "ver_juego": '{"juego": "<id>"}',
 "crear_juego": '{"titulo": "La torre", "mapas": ["<mapa 1>", "<mapa 2>"]}',
 "editar_juego": '{"juego": "<id>", "anadir_niveles": ["<mapa 3>"], "anadir_recursos": ["<asset>"]}',
}
GRUPOS = [
 ("Cuenta", ["quien_soy"]),
 ("Mapas", ["listar_mapas", "crear_mapa", "ver_mapa", "editar_mapa", "duplicar_mapa", "borrar_mapa", "restaurar_papelera", "listar_plantillas", "guardar_plantilla"]),
 ("Leer y medir", ["buscar_catalogo", "listar_objetos", "ver_objeto", "medir_objetos", "medir_distancias", "altura_terreno", "buscar_espacio_libre", "analizar_mapa", "revisar_mapa", "marcar_intencional", "bajar_a_caminable", "renderizar_mapa"]),
 ("Escribir objetos", ["colocar_asset", "crear_objeto", "construir", "editar_objetos", "editar_vertices", "alinear_objetos", "duplicar_objetos", "borrar_objetos", "agrupar", "desagrupar", "crear_capa", "editar_capa", "borrar_capa", "ordenar_mapa", "generar_terreno"]),
 ("Utilizables y efectos", ["crear_efectos", "marcar_utilizable"]),
 ("Motor e historial", ["listar_operaciones", "aplicar_operaciones", "deshacer", "guardar_version", "ver_historial", "restaurar_version"]),
 ("Intercambio", ["exportar_mapa", "importar_mapa"]),
 ("Assets y piezas", ["listar_assets", "ver_asset", "renderizar_asset", "crear_asset", "crear_asset_desde_seleccion", "editar_asset", "publicar_assets", "aplicar_override_a_prefab", "revertir_instancia", "desvincular_instancia"]),
 ("Personajes", ["crear_personaje", "buscar_personajes", "leer_personaje", "cambiar_personaje", "historial_personaje", "volver_personaje", "personaje_a_proyecto"]),
 ("Juegos", ["ver_juego", "crear_juego", "editar_juego"]),
]
vistos = {n for _, ns in GRUPOS for n in ns}
def generar(l: dict, destino: str) -> None:
    def frase(d):
        d = re.sub(r"\s+", " ", d or "").strip()
        m = re.match(r"(.+?[.!?])(\s|$)", d)
        return (m.group(1) if m else d)[:400]
    out = ["# Herramientas del MCP", "",
     "Lo genera `api/pruebas/gen_herramientas_md.py` a partir de las herramientas registradas (`tools/list`), así que la frase de cada una es la",
     "misma que ve Claude. Un ejemplo por herramienta. Conceptos comunes en [docs/MCP.md](../MCP.md) y el porqué en [catalogo.md](catalogo.md).", "",
     "- **mapa** = id del mapa (lo que devuelven `listar_mapas` y `crear_mapa`); **submapa** = un mapa interno, casi nunca hace falta.",
     "- Metros y grados. X hacia el este, Z hacia el sur, Y es la altura.",
     "- **Todas las que escriben aceptan `dry_run`**. Las de objetos del mapa devuelven `cambiaria` (cuántos se crean, cambian o borran, y los ids) sin",
     "  guardar nada; las demás (mapas, assets, personajes, juegos, versiones) solo comprueban permisos y acceso, y lo dicen.",
     "- Las que cambian objetos aceptan `si_version` (`{id: v}` de `listar_objetos`/`ver_objeto`): si alguien tocó el objeto, conflicto y nada cambia.",
     "- Cada llamada que escribe en un mapa es **un lote** del historial: viene en `lote` y se deshace con `deshacer` o desde Historial del editor.",
     "- Lo borrado va a la papelera (`restaurar_papelera`). Solo `publicar_assets` (y `editar_asset(publicar=true)`) publica, y solo con el",
     "  permiso «Publicar» del token, que la persona activa en Cuenta → Conexiones (viene apagado). Pruébalo antes con `dry_run`.", "",
     "Escritura: ✏️ · Solo lectura: 👁️", ""]
    for titulo, ns in GRUPOS:
        out += ["## " + titulo, ""]
        for n in ns:
            x = l[n]
            pars = ", ".join(("**%s**" % p) if p in x["r"] else p for p in x["p"])
            out += ["### `%s` %s" % (n, "👁️" if x["ro"] else "✏️"), "", frase(x["d"]), "", "Parámetros: " + (pars or "ninguno") + ".", "",
                    "```json", json.dumps(json.loads(EJ[n]), ensure_ascii=False), "```", ""]

    open(destino, "w").write("\n".join(out))


async def main():
    destino = sys.argv[2] if len(sys.argv) > 2 else "docs/mcp/herramientas.md"
    ana, _ = cuenta("herramientas-md")
    tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "doc"})[1]["token"]
    malos = []
    async with Mcp(tok) as m:
        lista = (await m.s.list_tools()).tools
        l = {x.name: {"n": x.name, "d": x.description, "p": list((x.input_schema or {}).get("properties", {}).keys()),
                      "r": (x.input_schema or {}).get("required", []), "ro": bool(x.annotations and x.annotations.read_only_hint)} for x in lista}
        vistos = {n for _, ns in GRUPOS for n in ns}
        if not (vistos == set(l) == set(EJ)):
            sys.exit("faltan o sobran herramientas: %s" % sorted((set(l) ^ vistos) | (set(l) ^ set(EJ))))
        # un mapa con objetos para probar los ejemplos
        pid = (await m.llamar("crear_mapa", nombre="Ejemplos de la documentación"))["id"]
        ids = (await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "banca", "x": 0, "z": 0}, {"tipo": "banca", "x": 3, "z": 0},
                                                                   {"tipo": "farola", "x": 6, "z": 0}]))["ids"]
        cambio = {"<id del mapa>": pid, "n-mapa-abc1": ids[0], "n-mapa-abc2": ids[1], '"a"': '"%s"' % ids[0], '"b"': '"%s"' % ids[1],
                  '"c"': '"%s"' % ids[2]}
        for n in sorted(l):
            texto = EJ[n]
            for a, b in cambio.items():
                texto = texto.replace(a, b)
            args = json.loads(texto)
            if not l[n]["ro"]:
                args["dry_run"] = True
            if n in ("exportar_mapa", "renderizar_asset", "renderizar_mapa"):
                continue           # devuelven archivos o imágenes; las prueban prueba_mcp y prueba_operaciones
            r = await m.s.call_tool(n, args)
            txt = " ".join(getattr(c, "text", "") for c in r.content)
            if r.is_error and "-v" in sys.argv:
                print("ERROR", n, txt[:200])
            if r.is_error and re.search(r"validation error|Input should|Field required|Unexpected keyword|unexpected", txt, re.I):
                malos.append((n, txt[:300]))
    generar(l, destino)
    for n, t in malos:
        print("EJEMPLO MALO", n, t)
    print("herramientas: %d, ejemplos malos: %d" % (len(l), len(malos)))
    sys.exit(1 if malos else 0)


if __name__ == "__main__":
    asyncio.run(main())
