"""Antes y después del estilo realista: python api/pruebas/muestras_modelos.py [carpeta]  → PNG de cada objeto (sin servidor).
«antes» = como los diseñaba el asistente (cajas y colores puros); «después» = con las formas y materiales nuevos."""
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "api"))
from app import modelos as M   # noqa: E402

C = lambda centro, tamano, color, **k: dict({"forma": "caja", "centro": centro, "tamano": tamano, "color": color}, **k)

ANTES = {
    "mustang": [C([0, .55, 0], [1.8, .6, 4.2], "#e01010"), C([0, 1.12, -.25], [1.6, .56, 2.2], "#e01010"), C([0, 1.15, -.25], [1.62, .38, 1.95], "#1e2a35", opacidad=.75)]
    + [{"forma": "cilindro", "centro": [a * .82, .33, b * 1.35], "tamano": [.66, .26, .66], "giro": [0, 0, 90], "color": "#1c1c1c"} for a in (-1, 1) for b in (-1, 1)]
    + [C([a, .66, 2.11], [.32, .12, .04], "#fff000", brillo=True) for a in (-.6, .6)] + [C([a, .66, -2.11], [.32, .1, .04], "#ff0000", brillo=True) for a in (-.6, .6)],
    "banco": [C([0, .45, z], [1.8, .05, .13], "#a0522d") for z in (-.15, 0, .15)] + [C([0, y, -.24], [1.8, .12, .04], "#a0522d", giro=[-12, 0, 0]) for y in (.62, .8)]
    + [C([x, .21, 0], [.06, .42, .46], "#222222") for x in (-.8, .8)],
    "arbol": [{"forma": "cilindro", "centro": [0, 1.1, 0], "tamano": [.38, 2.2, .38], "color": "#8b4513"}]
    + [{"forma": "esfera", "centro": c, "tamano": [d] * 3, "color": "#22aa22"} for c, d in (([0, 2.9, 0], 2.2), ([.7, 3.4, .3], 1.5), ([-.6, 3.3, -.35], 1.5))],
    "farola": [{"forma": "cilindro", "centro": [0, 2, 0], "tamano": [.12, 4, .12], "color": "#111111"}, C([0, .1, 0], [.4, .2, .4], "#111111"), C([0, 4.2, 0], [.35, .45, .35], "#ffff00", brillo=True),
               {"forma": "cono", "centro": [0, 4.55, 0], "tamano": [.5, .25, .5], "color": "#111111"}],
}

ROJO = {"material": "pintura_coche", "color": "#70191c"}
NEGRO = {"color": "#161718", "rugosidad": .6}
LADO = {"espejo": "x"}

mustang = [
    # carrocería: capó largo y trasera corta (z = 0 es la trasera); 4,72 × 1,88 × 1,38 m
    {"forma": "loft", "nombre": "Carrocería", "centro": [0, .565, 0], "tamano": [1.88, .75, 4.7], **ROJO, "secciones": [
        [0, .86, .3, .86, .9, .25], [.03, .93, .12, .95, .92, .2], [.1, .97, .06, .99, .9, .18], [.2, 1, .04, .99, .88, .16], [.32, .98, .04, .95, .86, .16], [.5, .97, .04, .93, .86, .16],
        [.62, .98, .04, .93, .87, .16], [.75, 1, .05, .9, .88, .16], [.88, .98, .07, .83, .88, .18], [.96, .93, .12, .76, .9, .22], [1, .84, .26, .68, .92, .3]]},
    {"forma": "loft", "nombre": "Abultado del capó", "centro": [0, .905, 1.15], "tamano": [.85, .12, 1.7], **ROJO, "secciones": [[0, 1, .2, .95, .7, .5], [.5, .95, .1, .8, .7, .5], [1, .7, 0, .25, .7, .5]]},
    # cabina fastback: cristales tintados y techo encima
    {"forma": "loft", "nombre": "Cristales", "centro": [0, 1.11, -.55], "tamano": [1.56, .5, 2.75], "material": "vidrio_tintado", "opacidad": 1, "secciones": [
        [0, .9, 0, .2, .9, .25], [.15, .95, 0, .48, .82, .2], [.38, 1, 0, .93, .74, .15], [.55, 1, 0, 1, .73, .15], [.7, 1, 0, .93, .74, .15], [.87, .99, 0, .42, .84, .2], [1, .95, 0, .06, .95, .3]]},
    {"forma": "loft", "nombre": "Techo", "centro": [0, 1.315, -.62], "tamano": [1.2, .13, 1.62], **ROJO, "secciones": [[0, .95, 0, .18, .95, .4], [.25, .98, .1, .55, .93, .4], [.6, 1, .35, 1, .92, .4], [.88, 1, .3, .85, .92, .4], [1, .98, .25, .65, .95, .4]]},
    {"forma": "tubo", "nombre": "Pilar delantero", "centro": [.63, 1.135, .53], "tamano": [.17, .43, .62], "camino": [[1, 0, 1], [.5, .5, .5], [0, 1, 0]], "radio": .024, **ROJO, **LADO},
    {"forma": "extrusion", "nombre": "Pilar trasero", "centro": [.645, 1.07, -1.4], "tamano": [.95, .38, .07], "giro": [0, 90, 14], "perfil": [[0, 0], [.8, 0], [.55, .8], [.35, .9], [.15, .45]], **ROJO, **LADO},
    # alerón y trasera
    {"forma": "loft", "nombre": "Alerón", "centro": [0, 1.0, -2.2], "tamano": [1.5, .1, .28], **ROJO, "secciones": [[0, .97, .5, 1, 1, .5], [.6, 1, .2, .65, 1, .5], [1, .98, 0, .25, 1, .5]]},
    C([0, .74, -2.335], [1.46, .2, .06], "#121314", rugosidad=.4, bisel=.015, nombre="Panel trasero"),
    {"forma": "caja", "nombre": "Piloto", "centro": [.36, .74, -2.36], "tamano": [.1, .17, .04], "color": "#8e1216", "rugosidad": .18, "bisel": .015, "repetir": {"veces": 3, "paso": [.135, 0, 0]}, **LADO},
    C([0, .5, -2.34], [.34, .12, .03], "#cfcfca", rugosidad=.5, bisel=.006, nombre="Matrícula"),
    C([0, .33, -2.27], [1.5, .16, .16], "#191a1b", rugosidad=.7, bisel=.04, nombre="Difusor"),
    {"forma": "torno", "nombre": "Escape", "centro": [.55, .31, -2.35], "tamano": [.11, .16, .11], "giro": [90, 0, 0], "perfil": [[.75, 0], [1, 0], [1, 1], [.75, 1], [.75, 0]], "material": "cromo", **LADO},
    # frente
    {"forma": "extrusion", "nombre": "Parrilla", "centro": [0, .66, 2.325], "tamano": [1.0, .26, .1], "perfil": [[.04, .1], [.5, 0], [.96, .1], [1, .85], [.9, 1], [.1, 1], [0, .85]], "bisel": .02, **NEGRO},
    {"forma": "caja", "nombre": "Lama", "centro": [0, .59, 2.375], "tamano": [.84, .014, .02], "material": "plastico", "color": "#2a2c2e", "bisel": .004, "repetir": {"veces": 5, "paso": [0, .037, 0]}},
    {"forma": "extrusion", "nombre": "Emblema", "centro": [0, .67, 2.395], "tamano": [.2, .1, .02], "perfil": [[0, .55], [.3, .7], [.5, .6], [.75, .95], [1, .8], [.85, .65], [.75, .3], [.6, .35], [.45, .15], [.3, .35], [.15, .3]], "material": "cromo"},
    {"forma": "loft", "nombre": "Faro", "centro": [.6, .705, 2.2], "tamano": [.34, .14, .3], "giro": [0, 8, 0], "color": "#15181a", "rugosidad": .08, "secciones": [[0, 1, 0, 1, .9, .3], [.8, 1, .05, .95, .9, .3], [1, .85, .15, .8, .9, .4]], **LADO},
    {"forma": "caja", "nombre": "Luz", "centro": [.53, .705, 2.352], "tamano": [.04, .085, .02], "giro": [0, 8, 14], "material": "luz", "bisel": .006, "repetir": {"veces": 3, "paso": [.065, 0, -.009]}, **LADO},
    {"forma": "loft", "nombre": "Parachoques", "centro": [0, .4, 2.2], "tamano": [1.72, .26, .32], **ROJO, "secciones": [[0, 1, 0, 1, .95, .3], [.6, .97, 0, .9, .95, .3], [1, .85, .15, .75, .95, .4]]},
    C([0, .4, 2.345], [1.1, .12, .06], "#131415", rugosidad=.7, bisel=.03, nombre="Toma de aire"),
    C([0, .255, 2.24], [1.66, .04, .34], "#17181a", rugosidad=.5, bisel=.015, nombre="Labio"),
    # laterales
    {"forma": "caja", "nombre": "Estribo", "centro": [.89, .27, 0], "tamano": [.1, .1, 1.85], **NEGRO, "bisel": .03, **LADO},
    {"forma": "tubo", "nombre": "Línea de la puerta", "centro": [.945, .6, -.12], "tamano": [.01, .5, 1.2], "camino": [[0, 1, 0], [.6, .5, .02], [.3, 0, .06], [.3, 0, .94], [.6, .5, .98], [0, 1, 1]], "radio": .004, "recto": True, **NEGRO, **LADO},
    {"forma": "caja", "nombre": "Manija", "centro": [.835, .77, -.5], "tamano": [.03, .03, .18], **ROJO, "bisel": .01, **LADO},
    {"forma": "loft", "nombre": "Espejo", "centro": [.9, 1.0, .55], "tamano": [.2, .13, .14], **ROJO, "secciones": [[0, 1, .1, 1, .9, .5], [.7, .9, .1, .9, .9, .7], [1, .4, .3, .6, .9, 1]], **LADO},
    {"forma": "tubo", "nombre": "Brazo del espejo", "centro": [.82, .94, .56], "tamano": [.12, .05, .02], "camino": [[0, 0, .5], [1, 1, .5]], "radio": .018, **NEGRO, **LADO},
]
for z in (1.42, -1.38):
    mustang += [
        {"forma": "torno", "nombre": "Paso de rueda", "centro": [.845, .39, z], "tamano": [.84, .21, .84], "giro": [0, 0, 90], "perfil": [[0, 0], [1, 0], [1, 1], [0, 1]], "color": "#0c0c0d", "rugosidad": .95, **LADO},
        {"forma": "tubo", "nombre": "Aleta", "centro": [.93, .5, z], "tamano": [.05, .42, .88], "camino": [[.1, 0, 0], [.6, .55, .12], [1, 1, .5], [.6, .55, .88], [.1, 0, 1]], "radio": .035, **ROJO, **LADO},
        {"forma": "torno", "nombre": "Neumático", "centro": [.84, .345, z], "tamano": [.69, .255, .69], "giro": [0, 0, 90], "material": "goma",
         "perfil": [[.7, .06], [.82, 0], [.94, .05], [.99, .16], [1, .3], [1, .7], [.99, .84], [.94, .95], [.82, 1], [.7, .94], [.7, .06]], **LADO},
        {"forma": "torno", "nombre": "Llanta", "centro": [.845, .345, z], "tamano": [.5, .24, .5], "giro": [0, 0, 90], "material": "aluminio", "color": "#6d7074",
         "perfil": [[.86, 0], [1, 0], [1, 1], [.86, 1], [.86, 0]], **LADO},
        {"forma": "torno", "nombre": "Disco de freno", "centro": [.86, .345, z], "tamano": [.36, .05, .36], "giro": [0, 0, 90], "perfil": [[0, 0], [1, 0], [1, 1], [0, 1]], "material": "acero", **LADO},
        {"forma": "caja", "nombre": "Radio", "centro": [.935, .455, z], "tamano": [.035, .2, .038], "material": "aluminio", "color": "#85888c", "bisel": .008,
         "repetir": {"veces": 10, "alrededor": [.935, .345, z], "eje": "x"}, **LADO},
        {"forma": "torno", "nombre": "Buje", "centro": [.945, .345, z], "tamano": [.11, .05, .11], "giro": [0, 0, -90], "perfil": [[1, 0], [1, .5], [.7, 1], [0, 1]], "material": "acero_pulido", **LADO},
    ]

banco = [
    {"forma": "caja", "nombre": "Listón del asiento", "centro": [0, .44, -.17], "tamano": [1.8, .032, .072], "material": "madera", "bisel": .007, "repetir": {"veces": 5, "paso": [0, .003, .084], "variacion": .35}},
    {"forma": "caja", "nombre": "Listón del respaldo", "centro": [0, .54, -.25], "tamano": [1.8, .07, .03], "giro": [-14, 0, 0], "material": "madera", "bisel": .007, "repetir": {"veces": 4, "paso": [0, .085, -.021], "variacion": .35}},
    {"forma": "tubo", "nombre": "Costado de hierro", "centro": [.74, .43, -.03], "tamano": [.02, .86, .56], "camino": [[.5, 0, .86], [.5, .3, .8], [.5, .46, .92], [.5, .46, .3], [.5, .62, .12], [.5, 1, 0]], "radio": .019, "material": "hierro_forjado", **LADO},
    {"forma": "tubo", "nombre": "Pata trasera", "centro": [.74, .215, -.2], "tamano": [.02, .43, .22], "camino": [[.5, 0, 0], [.5, .5, .55], [.5, 1, 1]], "radio": .02, "material": "hierro_forjado", **LADO},
    {"forma": "tubo", "nombre": "Reposabrazos", "centro": [.74, .56, .02], "tamano": [.02, .26, .5], "camino": [[.5, .65, 0], [.5, .9, .45], [.5, .92, .85], [.5, .65, 1], [.5, .45, .88], [.5, .05, .84]], "radio": .016, "material": "hierro_forjado", **LADO},
    {"forma": "torno", "nombre": "Pie", "centro": [.74, .012, .21], "tamano": [.09, .024, .09], "perfil": [[1, 0], [1, .4], [.5, 1]], "material": "hierro_forjado", **LADO},
    {"forma": "torno", "nombre": "Pie", "centro": [.74, .012, -.31], "tamano": [.09, .024, .09], "perfil": [[1, 0], [1, .4], [.5, 1]], "material": "hierro_forjado", **LADO},
    {"forma": "tubo", "nombre": "Travesaño", "centro": [0, .2, -.2], "tamano": [1.48, .02, .02], "camino": [[0, .5, .5], [1, .5, .5]], "radio": .011, "material": "hierro_forjado"},
    {"forma": "esfera", "nombre": "Tornillo", "centro": [.74, .459, -.17], "tamano": [.016, .01, .016], "material": "acero", "detalle": "basico", "repetir": {"veces": 5, "paso": [0, .003, .084]}, **LADO},
]

arbol = [
    {"forma": "loft", "nombre": "Tronco", "centro": [0, 1.25, 0], "tamano": [.62, .6, 2.5], "giro": [-90, 0, 0], "material": "corteza", "secciones": [[0, 1, 0, 1, 1, .9], [.06, .75, .12, .88, 1, 1], [.2, .56, .2, .76, 1, 1], [.6, .46, .24, .72, 1, 1], [1, .36, .3, .68, 1, 1]]},
    {"forma": "tubo", "nombre": "Raíz", "centro": [.27, .06, 0], "tamano": [.34, .2, .08], "camino": [[0, 1, .5], [.4, .45, .6], [1, 0, .4]], "radio": .05, "material": "corteza", "repetir": {"veces": 5, "alrededor": [0, 0, 0], "variacion": .4}},
    {"forma": "tubo", "nombre": "Rama", "centro": [.42, 2.55, 0], "tamano": [.85, .9, .25], "camino": [[0, 0, .5], [.35, .45, .6], [1, 1, .4]], "radio": .06, "material": "corteza", "repetir": {"veces": 5, "alrededor": [0, 0, 0], "variacion": .5}},
    {"forma": "tubo", "nombre": "Guía", "centro": [.03, 3.0, 0], "tamano": [.2, 1.4, .2], "camino": [[.4, 0, .5], [.7, .5, .3], [.5, 1, .6]], "radio": .075, "material": "corteza"},
    {"forma": "esfera", "nombre": "Copa", "centro": [.95, 3.15, 0], "tamano": [1.5, 1.05, 1.4], "irregular": .42, "semilla": 3, "material": "follaje", "detalle": "alto", "repetir": {"veces": 6, "alrededor": [0, 0, 0], "variacion": .5}},
    {"forma": "esfera", "nombre": "Copa", "centro": [.6, 3.75, .3], "tamano": [1.35, 1.0, 1.35], "irregular": .42, "semilla": 20, "material": "follaje", "color": "#56693e", "detalle": "alto", "repetir": {"veces": 5, "alrededor": [0, 0, 0], "variacion": .5}},
    {"forma": "esfera", "nombre": "Copa", "centro": [.05, 4.25, 0], "tamano": [1.4, 1.0, 1.4], "irregular": .4, "semilla": 41, "material": "follaje", "color": "#5f7245", "detalle": "alto"},
    {"forma": "esfera", "nombre": "Copa interior", "centro": [0, 3.45, 0], "tamano": [1.9, 1.4, 1.9], "irregular": .35, "semilla": 9, "material": "follaje", "color": "#3f5030"},
]

H = {"material": "hierro_forjado"}
farola = [
    {"forma": "torno", "nombre": "Zócalo", "centro": [0, .06, 0], "tamano": [.5, .12, .5], "material": "hormigon", "perfil": [[1, 0], [1, .8], [.94, 1]]},
    {"forma": "torno", "nombre": "Poste", "centro": [0, 1.87, 0], "tamano": [.34, 3.5, .34], **H, "perfil": [[1, 0], [1, .02], [.85, .03], [.85, .1], [.95, .11], [.7, .13], [.5, .2], [.62, .21], [.62, .22], [.42, .235], [.3, .6], [.26, .9], [.42, .905], [.42, .925], [.28, .94], [.28, .97], [.5, .985], [.5, 1]]},
    {"forma": "torno", "nombre": "Estría", "centro": [.052, 1.85, 0], "tamano": [.018, 2.3, .018], "giro": [0, 0, -.2], **H, "perfil": [[1, 0], [.6, 1]], "detalle": "basico", "repetir": {"veces": 8, "alrededor": [0, 0, 0]}},
    {"forma": "tubo", "nombre": "Voluta", "centro": [.14, 3.45, 0], "tamano": [.2, .26, .02], "camino": [[0, 0, .5], [.6, .2, .5], [1, .65, .5], [.75, 1, .5], [.45, .8, .5], [.6, .6, .5]], "radio": .012, **H, "repetir": {"veces": 4, "alrededor": [0, 0, 0]}},
    {"forma": "torno", "nombre": "Plato", "centro": [0, 3.64, 0], "tamano": [.3, .05, .3], **H, "perfil": [[.5, 0], [1, .6], [1, 1]]},
    {"forma": "torno", "nombre": "Cristal", "centro": [0, 3.88, 0], "tamano": [.4, .44, .4], "material": "vidrio", "color": "#e6dcc3", "perfil": [[.6, 0], [1, 1]]},
    {"forma": "esfera", "nombre": "Bombilla", "centro": [0, 3.83, 0], "tamano": [.11, .16, .11], "material": "luz"},
    {"forma": "cilindro", "nombre": "Casquillo", "centro": [0, 3.7, 0], "tamano": [.06, .12, .06], "material": "laton"},
    {"forma": "tubo", "nombre": "Varilla", "centro": [.162, 3.88, 0], "tamano": [.08, .45, .02], "camino": [[0, 0, .5], [1, 1, .5]], "radio": .009, **H, "repetir": {"veces": 6, "alrededor": [0, 0, 0]}},
    {"forma": "torno", "nombre": "Aro", "centro": [0, 4.11, 0], "tamano": [.46, .03, .46], **H, "perfil": [[.82, 0], [1, 0], [1, 1], [.82, 1], [.82, 0]]},
    {"forma": "torno", "nombre": "Tapa", "centro": [0, 4.22, 0], "tamano": [.52, .22, .52], **H, "perfil": [[1, 0], [.96, .12], [.6, .42], [.42, .7], [.4, .85], [.2, 1]]},
    {"forma": "torno", "nombre": "Remate", "centro": [0, 4.39, 0], "tamano": [.09, .16, .09], **H, "perfil": [[.6, 0], [.4, .2], [1, .45], [.8, .65], [.2, .85], [0, 1]]},
]
DESPUES = {"mustang": mustang, "banco": banco, "arbol": arbol, "farola": farola}

if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else RAIZ / ".datos" / "muestras")
    out.mkdir(parents=True, exist_ok=True)
    for nombre in ANTES:
        for cual, ps in (("antes", ANTES[nombre]), ("despues", M.aplicar_estilo(DESPUES[nombre]))):
            t = time.time()
            rev = M.revisar(M.validar(ps), nombre, arreglar=cual == "despues")
            piezas, tri, baj = M.aligerar(rev["piezas"])
            g = M.construir(piezas)
            img = M.imagen(g, 384)
            (out / ("%s_%s.png" % (nombre, cual))).write_bytes(img)
            print("%-8s %-8s %3d piezas %6d triángulos %4d KB GLB %.1f s" % (nombre, cual, len(piezas), tri, len(M.glb(g)) // 1024, time.time() - t), "(bajado)" if baj else "", rev["corregido"], rev["pendiente"])
