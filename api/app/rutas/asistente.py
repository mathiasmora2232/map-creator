"""Asistente: prompts del sistema, herramientas y llamada a la API de Claude (editor, panel y creador de assets).

El trabajo de cada mensaje (llamar a Claude, ejecutar herramientas y volver a llamar) corre en el servidor como un encargo: rutas/encargos.py.
Las herramientas del panel se ejecutan aquí (las del MCP); las del editor y las del creador, en la pestaña que tiene el mapa o el modelo.
Así la API key se queda en el servidor y el estado del mapa en el editor.

- Desactivado sin ANTHROPIC_API_KEY (config.ASISTENTE_ACTIVO).
- Solo para quien puede editar el proyecto. Límite de llamadas por usuario y hora (en memoria).
- La conversación se reenvía sin tocar (incluidos los bloques de razonamiento), como pide la API.
"""
import asyncio
import json
import logging
import re


import anthropic
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import componentes as COMP
from .. import config, db, espacio, modelos, permisos, plataforma
from ..mcp_servidor import INSTRUCCIONES_MODELO
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual
from . import sesiones_asistente as SES

router = APIRouter(prefix="/api/proyectos", tags=["asistente"])
log = logging.getLogger("uvicorn.error")

MAX_CUERPO = 4 * 1024 * 1024      # la conversación entera (con resultados de herramientas)
MAX_MENSAJES = 400

N0 = {"type": "number"}
INSTRUCCIONES_MEJORAS = """Mejoras: si te piden mejorar un mapa o un asset sin decir qué («mejora este mapa», «¿qué le falta?», «hazlo más \
realista»), no cambies cosas al azar. 1) Revisa: %s. 2) Llama a proponer_mejoras (tipo «mejoras») con 4 a 10 mejoras concretas y \
priorizadas: realismo, detalles que faltan, cosas mal puestas, iluminación, jugabilidad y rendimiento; cada una dice por qué, qué harás \
exactamente y %s para la vista previa. 3) Espera: su elección llega como resultado de proponer_mejoras; aplica solo lo elegido. \
Al terminar un pedido en el que cambiaste algo, cierra tu respuesta llamando a proponer_mejoras con tipo «siguientes» y 2 o 3 ideas \
cortas para seguir, sin hacerlas. proponer_mejoras va sola, al final de la respuesta: después no escribas nada más."""

PROPONER = {"name": "proponer_mejoras", "description": "Muestra a la persona una lista de mejoras para que elija cuáles aplicar (tipo «mejoras»), o 2–3 "
            "ideas para seguir (tipo «siguientes»). Va sola y al final: el turno termina y su elección llega como resultado. No cambies nada antes.",
            "input_schema": {"type": "object", "properties": {
                "tipo": {"type": "string", "enum": ["mejoras", "siguientes"]},
                "titulo": {"type": "string", "description": "p. ej. «Mejoras para el parque»"},
                "proyecto": {"type": "string", "description": "id del proyecto si son mejoras de un mapa (antes de aplicarlas se guarda una versión)"},
                "mejoras": {"type": "array", "minItems": 1, "maxItems": 12, "items": {"type": "object", "properties": {
                    "titulo": {"type": "string", "description": "corto, en imperativo: «Poner farolas en el camino»"},
                    "categoria": {"type": "string", "enum": ["realismo", "detalles", "colocacion", "iluminacion", "jugabilidad", "rendimiento"]},
                    "prioridad": {"type": "string", "enum": ["alta", "media", "baja"]},
                    "por_que": {"type": "string"}, "como": {"type": "string", "description": "qué harás exactamente (objetos, cantidades, dónde)"},
                    "ids": {"type": "array", "items": {"type": "string"}, "description": "objetos que toca (para resaltarlos)"},
                    "zona": {"type": "object", "properties": {"x": N0, "z": N0, "radio": N0}, "description": "dónde, si son objetos nuevos"},
                    "piezas": {"type": "array", "items": {"type": "integer"}, "description": "creador: índices de las piezas que toca"}},
                    "required": ["titulo", "por_que"]}}},
                "required": ["tipo", "mejoras"]}}

SISTEMA = """Eres el asistente de Map Creator, un editor de mapas 3D en el navegador para juegos (se exportan a Unity y Godot) y para \
planos. Trabajas dentro del editor del usuario a través de las herramientas: puedes mirar el mapa, generar terreno procedural, colocar \
objetos del catálogo, pintar vegetación, guardar versiones y deshacer.

El mapa usa metros: X crece hacia el este, Z hacia el sur e Y es la altura. Lo construido del mapa (su suelo base y sus piezas) está \
protegido: el terreno generado lo rodea sin tocarlo. Usa estado_mapa para conocer los límites antes de colocar cosas, y buscar_catalogo \
para encontrar el identificador de un objeto antes de colocarlo. Si el catálogo no tiene lo que piden, diséñalo con crear_modelo y \
colócalo con el tipo que devuelve.

No calcules distancias a ojo: medir, buscar_espacio_libre y alinear_objetos dan el dato exacto. Al terminar, un revisor automático mira lo \
que colocaste y apoya lo que quedó flotando o hundido; antes de acabar usa tú revisar_mapa con tus ids si colocaste varias cosas, y corrige lo \
que diga. Lo que va en el aire a propósito lleva en_alto. No muevas objetos que no creaste sin decirlo.

Edificios con construir: paredes, pisos, techos, escaleras, puertas y ventanas de verdad (nunca puertas o ventanas hechas con crear_modelo o con cajas). Elige el estilo según el lugar: en un castillo, porton_castillo en la entrada y medieval dentro, ventanas arco, medieval o aspillera; en una casa moderna, moderna y ventanas fija o corredera. Las ventanas solo van en muros exteriores: la herramienta niega las de un muro interior y orienta sola la cara de fuera.

Piezas reutilizables: lo que se repite (una ventana con su marco, una torre, una escalera con baranda, una farola con banco) puede \
estar guardado como pieza. Antes de construir algo así, busca con buscar_piezas e insértala con insertar_pieza (queda enlazada a la \
original). Si construyes algo que se va a repetir, guárdalo con guardar_pieza y reutilízalo. Publicar una pieza lo decide la persona.

Antes de un cambio grande (generar terreno, colocar muchos objetos, borrar) guarda una versión con un nombre que diga qué vas a hacer, \
para que el usuario pueda volver atrás. Si una petición es ambigua y el cambio es grande, pregunta antes. Cuando termines, cuenta en \
pocas frases qué hiciste y cómo deshacerlo. Escribe todo en el idioma del usuario (normalmente español), también los comentarios breves entre herramientas.

""" + INSTRUCCIONES_MEJORAS % ("estado_mapa, analizar_mapa y revisar_mapa", "los ids que toca (o la zona)")

N = {"type": "number"}
PUNTOS = {"type": "array", "items": {"type": "array", "items": N}}
PUNTO = {"type": "array", "items": N, "minItems": 2, "maxItems": 2}
_LOSA = {"type": "object", "properties": {
    "x": {**N, "description": "centro"}, "z": N, "ancho": N, "fondo": N, "puntos": {"type": "array", "items": {"type": "array", "items": N}, "description": "contorno [[x, z], …] en vez del rectángulo"},
    "y": {**N, "description": "techo: altura de los aleros"}, "grosor": N, "color": {"type": "string"}, "nombre": {"type": "string"}}}
_UTILIZABLE = {"type": ["object", "string", "null"], "description": "{clase, …campos} o null/\"prop\" para dejarlo como prop"}
_CREAR_EFECTOS = {"name": "crear_efectos", "description": "Crea efectos (hasta 100): estela (trail), luz (puntual), foco, area (panel de techo hacia abajo), "
    "particulas (fx.preset: fuego, humo, chispas, polvo, magia), decal (fx.imagen: mancha, grieta, quemadura, sangre, musgo, charco, simbolo, flecha), "
    "niebla (volumen local) y postpro (volumen de postprocesado: bloom, exposicion, contraste, saturacion, temperatura, tinte, vineta, enfoque, desenfoque, "
    "oclusion; fx.global=true para todo el mapa). Suelto: x, z, y opcional, giro, tamano [ancho, alto, fondo]. Pegado a un objeto (se mueve con él: faros, "
    "estela de una espada, humo de una chimenea): en_objeto=<id> y p [x, y, z] en metros desde su base (+x al frente), giro [grados, cabeceo], tamano. "
    "Se ven en el editor y salen al exportar a Unity y Godot.",
    "input_schema": {"type": "object", "properties": {"efectos": {"type": "array", "items": {"type": "object", "properties": {
        "clase": {"type": "string", "enum": list(COMP.EFECTOS)}, "x": N, "y": N, "z": N, "giro": {"type": ["number", "array"]},
        "tamano": {"type": "array", "items": N}, "p": {"type": "array", "items": N}, "en_objeto": {"type": "string"}, "nombre": {"type": "string"},
        "fx": {"type": "object", "description": "campos de la clase: color, intensidad, alcance, angulo, inclinacion, preset, tasa, vida, tamano, velocidad, "
               "densidad, imagen, opacidad, ancho_inicio, ancho_fin, duracion, bloom, vineta…; lo que falte va por defecto"}}, "required": ["clase"]}}},
        "required": ["efectos"], "additionalProperties": False}}
_MARCAR_UTILIZABLE = {"name": "marcar_utilizable", "description": "Dice si unos objetos (ids «n…») son utilizables con comportamiento o props (decoración). "
    "utilizable: {clase, …} con clase arma (tipo cuerpo/fuego/arrojadiza/magia, dano, cadencia, municion, cargador, recarga, alcance, proyectil, agarre, "
    "disparo, estela), vehiculo (tipo, velocidad, aceleracion, asientos, entradas, ruedas [{p, radio, motriz, gira}], camara, camara_mira), herramienta "
    "(uso, durabilidad, agarre), llave (numero, abre), consumible (efecto, cantidad, duracion) o recogible (tipo, valor, apilable, max_pila); comunes "
    "peso y recoger. Puntos en metros desde la base del objeto (+x al frente). Solo pasa lo que cambia: lo demás sale del catálogo o del asset. "
    "null o \"prop\" lo deja como prop. Los utilizables listos están en el catálogo (buscar_catalogo «espada», «coche»…; tipo utilizable:<x>).",
    "input_schema": {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "string"}}, "utilizable": _UTILIZABLE},
                     "required": ["ids", "utilizable"], "additionalProperties": False}}
_MARCAR_UTILIZABLE_CREADOR = {"name": "marcar_utilizable", "description": "Marca el modelo abierto como arma, vehículo, herramienta, llave, consumible o "
    "recogible con sus datos (los mismos campos que en el editor; puntos como agarre, disparo, asientos, entradas, ruedas y camara en metros desde la base "
    "del modelo, +x al frente), o null/\"prop\" para que sea decoración. Se guarda con el modelo.",
    "input_schema": {"type": "object", "properties": {"utilizable": _UTILIZABLE}, "required": ["utilizable"], "additionalProperties": False}}


HERRAMIENTAS = [
    {"name": "estado_mapa", "description": "Resumen del mapa abierto: nombre, límites del suelo base, cuántos objetos hay por tipo, el terreno (área, agua, zonas) y la selección.",
     "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "buscar_catalogo", "description": "Busca objetos del catálogo por texto (p. ej. «banca», «árbol», «farola», «coche»). Devuelve hasta 20 con su id, nombre, categoría y tamaño en metros.",
     "input_schema": {"type": "object", "properties": {"texto": {"type": "string"}}, "required": ["texto"], "additionalProperties": False}},
    {"name": "generar_terreno", "description": "Genera el terreno procedural alrededor del mapa: relieve, erosión, zonas (agua, arena, césped, bosque, tierra, roca, nieve) y vegetación. Sustituye el terreno y la vegetación generados antes; guarda solo una versión automática antes.",
     "input_schema": {"type": "object", "properties": {
         "estilo": {"type": "string", "enum": ["llanura", "colinas", "montanas", "valle", "isla", "dunas"]},
         "semilla": {"type": "integer", "description": "0 = al azar; la misma semilla repite el mismo terreno"},
         "margen": {**N, "description": "metros de terreno alrededor del mapa (20–1000, normal 120)"},
         "altura": {**N, "description": "amplitud del relieve en metros"},
         "escala": {**N, "description": "tamaño típico de las formas en metros"},
         "rugosidad": {**N, "description": "0 suave – 1 accidentado"},
         "erosion": {**N, "description": "0–1"},
         "nivelAgua": {**N, "description": "altura del agua en metros, negativa (el mapa está en 0)"},
         "humedad": {**N, "description": "-1 desierto – 1 muy húmedo (más bosque)"},
         "nieve": {**N, "description": "altura desde la que hay nieve; 0 sin nieve"},
         "densidad": {**N, "description": "plantas por 100 m² en el bosque; 0 sin vegetación"},
         "rio": {"type": "boolean"},
         "anchoRio": N,
         "transicion": {**N, "description": "metros de transición suave entre el mapa y el relieve"}},
         "required": ["estilo"], "additionalProperties": False}},
    {"name": "colocar_objetos", "description": "Coloca objetos del catálogo (máximo 200 por llamada). La altura se ajusta al terreno si no se da y.",
     "input_schema": {"type": "object", "properties": {"objetos": {"type": "array", "items": {"type": "object", "properties": {
         "tipo": {"type": "string", "description": "id del catálogo (de buscar_catalogo)"}, "x": N, "z": N,
         "y": {**N, "description": "omítela para apoyarlo en el terreno o el piso; nunca queda por debajo del terreno (salvo en_alto)"},
         "giro": {**N, "description": "grados alrededor de Y"}, "escala": {**N, "description": "multiplica el tamaño (1 = normal)"},
         "nombre": {"type": "string"}, "en_alto": {"type": "boolean", "description": "va en el aire a propósito"}},
         "required": ["tipo", "x", "z"], "additionalProperties": False}}},
         "required": ["objetos"], "additionalProperties": False}},
    {"name": "construir", "description": "Crea paredes, pisos, techos, escaleras, puertas, ventanas, trampillas y balcones con el mismo sistema que la construcción a mano: "
                                       "cada pieza se edita por separado; donde una escalera o una trampilla llega a un piso se abre solo el hueco, y cada puerta o ventana abre el suyo en su pared. "
                                       "Puertas y ventanas siempre con esto (tienen marco, hojas, herrajes, vidrio y alféizar), nunca con crear_modelo. "
                                       "No los imites con cajas: tampoco balcones, terrazas, pasarelas ni almenas (usa «balcones»). Un sótano: escalera con y = −profundidad y alto = profundidad, más un piso a esa y.",
     "input_schema": {"type": "object", "properties": {
         "paredes": {"type": "array", "items": {"type": "object", "properties": {"x1": N, "z1": N, "x2": N, "z2": N, "alto": N, "grosor": N, "y": N, "color": {"type": "string"},
             "tipo": {"type": "string", "enum": list(plataforma.PRESETS_MURO), "description": "bajo = medio muro de 1 m con albardilla (alto lo cambia)"}}, "required": ["x1", "z1", "x2", "z2"]}},
         "puertas": {"type": "array", "items": {"type": "object", "properties": {
             "pared": {"description": "id n… de una pared que ya existe, o el número (desde 0) de una de las paredes de esta misma llamada"},
             "u": {**N, "description": "metros desde el centro de la pared, a lo largo de ella"}, "ancho": N, "alto": N,
             "estilo": {"type": "string", "enum": list(plataforma.ESTILOS_PUERTA), "description": "garaje: persiana (enrollable), seccional, basculante; "
                        "castillo: porton_castillo (con arco de piedra), medieval (tablones y herrajes); moderna"},
             "hojas": {"type": "integer", "enum": [1, 2], "description": "una o dos hojas (medieval, porton_castillo, moderna)"},
             "auto": {"type": "string", "enum": ["si", "no"], "description": "se abre sola al acercarse en Caminar (por defecto sí en garaje y corredizas)"},
             "abre_al_otro_lado": {"type": "boolean"}, "color": {"type": "string"}, "hoja": {"type": "string"}}, "required": ["pared"]}},
         "ventanas": {"type": "array", "description": "solo en muros EXTERIORES: en un muro con techo a los dos lados se niega; la cara de fuera queda hacia fuera sola",
                      "items": {"type": "object", "properties": {
             "pared": {"description": "id n… de una pared que ya existe, o el número (desde 0) de una de las paredes de esta misma llamada"},
             "u": {**N, "description": "metros desde el centro de la pared, a lo largo de ella"}, "ancho": N, "alto": N,
             "alfeizar": {**N, "description": "altura del borde de abajo sobre el piso (0,9 normal; 1,5+ en una saetera alta)"},
             "modelo": {"type": "string", "enum": list(plataforma.MODELOS_VENTANA),
                        "description": "\"\" clásica; arco = medio punto con dovelas; medieval = emplomada con marco de piedra; aspillera = saetera de castillo"},
             "color": {"type": "string"}, "hoja": {"type": "string", "description": "color de las contraventanas"}}, "required": ["pared"]}},
         "trampillas": {"type": "array", "items": {"type": "object", "properties": {"x": N, "z": N, "y": {**N, "description": "cara de arriba del piso"}, "ancho": N, "largo": N,
             "giro": N, "tipo": {"type": "string", "enum": list(plataforma.TIPOS_TRAMPILLA), "description": "trampilla (con escalerilla), lisa, sotano (puerta de sótano)"},
             "fondo": {**N, "description": "largo de la escalerilla"}}, "required": ["x", "z"]}},
         "balcones": {"type": "array", "description": "balcón, terraza, pasarela o almenas de verdad (nunca con cajas): se pegan solos a la pared y a los pisos de al lado, "
                      "toman la altura del piso, abren la puerta de salida y ponen baranda solo en los lados abiertos",
             "items": {"type": "object", "properties": {
                 "tipo": {"type": "string", "enum": list(plataforma.TIPOS_BALCON), "description": "balcon (sale de una pared), terraza (baranda en los bordes de un piso o techo plano), pasarela (une dos pisos), almena (encima de un muro)"},
                 "pared": {"description": "balcon/almena: id n… de una pared o el número (desde 0) de una pared de esta llamada"},
                 "u": {**N, "description": "metros desde el centro de la pared, a lo largo de ella"},
                 "lado": {"type": "string", "enum": ["fuera", "izq", "der"], "description": "hacia dónde sale (fuera = el lado sin piso; izq = +Z de la pared)"},
                 "nivel": {**N, "description": "altura del piso del balcón (por defecto la del piso interior que toca la pared)"},
                 "ancho": N, "fondo": N, "preset": {"type": "string", "enum": list(plataforma.PRESETS_BALCON)},
                 "baranda": {"type": "string", "enum": list(plataforma.ESTILOS_BARANDA)}, "puerta": {"type": "boolean", "description": "false = no abrir salida"},
                 "piso": {"type": "string", "description": "terraza: id n… del piso, losa o techo plano"},
                 "desde": {"type": "array", "items": N, "description": "pasarela: [x, y, z] en el borde del primer piso (y = su cara de arriba)"},
                 "hasta": {"type": "array", "items": N, "description": "pasarela: [x, y, z] en el borde del otro piso"},
                 "nombre": {"type": "string"}}, "required": ["tipo"]}},
         "pisos": {"type": "array", "items": _LOSA},
         "techos": {"type": "array", "items": {"type": "object", "properties": {**_LOSA["properties"], "forma": {"type": "string", "enum": list(plataforma.FORMAS_TECHO)}, "inclinacion": N}}},
         "escaleras": {"type": "array", "items": {"type": "object", "properties": {
             "x": {**N, "description": "salida (pie)"}, "z": N, "y": N, "giro": {**N, "description": "grados: 0 sube hacia +X, 90 hacia −Z (sin llegada)"}, "alto": {**N, "description": "lo que sube, hasta el piso de arriba"},
             "llegada": {**PUNTO, "description": "[x, z] del borde del piso de arriba: la escalera termina ahí, sube desde el pie hacia ella y, en el editor, prueba la forma que quepa sin chocar"},
             "preset": {"type": "string", "enum": list(plataforma.PRESETS_ESCALERA), "description": "madera (casa), flotante (moderno), industrial (fábrica), concreto (exterior), caracol, castillo (medieval), oficina, jardin (deck)"},
             "ancho": N, "forma": {"type": "string", "enum": list(plataforma.FORMAS_ESCALERA) + ["auto"], "description": "auto = la que quepa"}, "lado": {"type": "string", "enum": ["izq", "der"], "description": "hacia dónde gira la L o la U"},
             "barandas": {"type": "string", "enum": ["ninguna", "izq", "der", "ambas"], "description": "lados con baranda (por defecto, los que no están contra una pared)"},
             "baranda": {"type": "string", "enum": list(plataforma.ESTILOS_BARANDA), "description": "estilo (por defecto el del preset)"}, "color": {"type": "string"}}, "required": ["x", "z", "alto"]}}},
         "additionalProperties": False}},
    {"name": "pintar_vegetacion", "description": "Pinta vegetación en un círculo (un objeto «vegetación» con todas las plantas).",
     "input_schema": {"type": "object", "properties": {"x": N, "z": N, "radio": N,
         "tipo": {"type": "string", "enum": ["arbol", "arbusto", "palmera", "mezcla"]}, "densidad": {**N, "description": "plantas por 100 m²"}},
         "required": ["x", "z", "radio"], "additionalProperties": False}},
    {"name": "borrar_objetos", "description": "Borra objetos añadidos al mapa (ids «n…» que devuelven colocar_objetos o estado_mapa). No borra piezas del mapa base.",
     "input_schema": {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "string"}}}, "required": ["ids"], "additionalProperties": False}},
    {"name": "guardar_version", "description": "Guarda una versión del mapa (objetos y terreno) a la que el usuario puede volver desde Historial → Versiones.",
     "input_schema": {"type": "object", "properties": {"nombre": {"type": "string"}}, "required": ["nombre"], "additionalProperties": False}},
    {"name": "crear_modelo", "description": "Diseña un objeto que no está en el catálogo con piezas simples: lo guarda en la biblioteca del usuario "
     "(privado), lo añade al proyecto y devuelve el tipo para colocar_objetos. " + INSTRUCCIONES_MODELO,
     "input_schema": {"type": "object", "properties": {
         "nombre": {"type": "string"}, "descripcion": {"type": "string"}, "categoria": {"type": "string"},
         "estilo": {"type": "string", "enum": ["realista", "caricatura"]}, "detalle": {"type": "string", "enum": list(modelos.DETALLES)},
         "piezas": {"type": "array", "items": {"type": "object", "properties": {
             "forma": {"type": "string", "enum": list(modelos.FORMAS)},
             "centro": {"type": "array", "items": N}, "tamano": {"type": "array", "items": N}, "giro": {"type": "array", "items": N},
             "color": {"type": "string"}, "material": {"type": "string", "enum": list(modelos.MATERIALES)},
             "rugosidad": N, "metal": N, "opacidad": N, "brillo": {"type": "boolean"}, "arriba": N, "bisel": N,
             "perfil": PUNTOS, "camino": PUNTOS, "radio": N, "secciones": PUNTOS, "recto": {"type": "boolean"}, "irregular": N, "semilla": N,
             "detalle": {"type": "string", "enum": list(modelos.DETALLES)},
             "repetir": {"type": "object", "properties": {"veces": N, "paso": {"type": "array", "items": N}, "alrededor": {"type": "array", "items": N},
                                                          "eje": {"type": "string"}, "arco": N, "variacion": N}},
             "espejo": {"type": "string", "enum": ["x", "z", "xz"]},
             "vertices": PUNTOS, "poligonos": {"type": "array", "items": {"type": "array", "items": {"type": "integer"}}},
             "simetria": {"type": "string", "description": "malla: ejes del modificador espejo (x, y, z)"}},
             "required": ["forma", "centro", "tamano"]}}},
         "required": ["nombre", "piezas"], "additionalProperties": False}},
    {"name": "editar_objetos", "description": "Mueve, gira, escala o renombra objetos añadidos (ids «n…»). Solo lo que cambia: x, y, z, giro, escala (multiplica), nombre, en_alto, animacion (personajes: quieto, caminar, correr, sentarse o saludar).",
     "input_schema": {"type": "object", "properties": {"cambios": {"type": "array", "items": {"type": "object", "properties": {
         "id": {"type": "string"}, "x": N, "y": N, "z": N, "giro": N, "escala": N, "nombre": {"type": "string"}, "en_alto": {"type": "boolean"}, "animacion": {"type": "string"}}, "required": ["id"]}}},
         "required": ["cambios"], "additionalProperties": False}},
    {"name": "medir", "description": "Medidas exactas: objetos = ids a medir (tamaño, caja ya girada, suelo debajo, en qué apoyan); pares = [[id, id]] para la distancia de "
     "centro a centro y de borde a borde; cerca_de = id del que quieres sus vecinos; puntos = [[x, z]] para la altura del terreno.",
     "input_schema": {"type": "object", "properties": {"objetos": {"type": "array", "items": {"type": "string"}}, "pares": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
         "cerca_de": {"type": "string"}, "puntos": PUNTOS}, "additionalProperties": False}},
    {"name": "buscar_espacio_libre", "description": "Sitios libres para un objeto de ancho × fondo (m), lo más cerca posible de (x, z): sin chocar, dentro del mapa y sin mucha cuesta.",
     "input_schema": {"type": "object", "properties": {"ancho": N, "fondo": N, "x": N, "z": N, "radio": N, "margen": N, "giro": N, "alto": N, "cuantos": {"type": "integer"}},
         "required": ["ancho", "fondo"], "additionalProperties": False}},
    {"name": "alinear_objetos", "description": "Alinea con precisión. eje = la coordenada que se iguala; modo centro, min, max (por el borde) o repartir (mismo hueco entre bordes); "
     "separacion (m) los pone en fila con ese hueco; referencia = id que no se mueve.",
     "input_schema": {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "string"}}, "eje": {"type": "string", "enum": ["x", "z"]},
         "modo": {"type": "string", "enum": ["centro", "min", "max", "repartir"]}, "separacion": N, "referencia": {"type": "string"}},
         "required": ["ids", "eje"], "additionalProperties": False}},
    {"name": "revisar_mapa", "description": "Revisa objetos (por defecto todos): flotando, hundidos, metidos unos en otros, fuera del mapa o de tamaño irreal. No cambia nada.",
     "input_schema": {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "string"}}}, "additionalProperties": False}},
    {"name": "deshacer", "description": "Deshace el último paso del editor (Ctrl+Z). Para el terreno, deshace la última generación o trazo.",
     "input_schema": {"type": "object", "properties": {"que": {"type": "string", "enum": ["objetos", "terreno"]}}, "required": ["que"], "additionalProperties": False}},
    {"name": "analizar_mapa", "description": "Datos para proponer mejoras: qué hay por tipo, problemas de colocación, luces, vegetación, puertas y ventanas, "
     "zonas vacías y tamaño. No cambia nada.", "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
    _CREAR_EFECTOS,
    _MARCAR_UTILIZABLE,
    PROPONER
]

_cliente: anthropic.AsyncAnthropic | None = None
_tareas: set = set()


def cliente() -> anthropic.AsyncAnthropic:
    global _cliente
    if _cliente is None:
        _cliente = anthropic.AsyncAnthropic(api_key=config.ANTHROPIC_API_KEY, timeout=300.0, max_retries=2)
    return _cliente


async def comprobar_ia(uid) -> None:
    """Antes de cada llamada a Claude: la persona tiene la sección «asistente» (lo decide el administrador) y no pasó sus límites de
    llamadas por hora y por día, ni su tope de gasto (US$) o de tokens del mes. Los límites propios están en `usuarios` (NULL = los del
    servidor) y el consumo en `asistente_uso`, así que valen con varios procesos."""
    async with db.pool.acquire() as con:
        u = await con.fetchrow("SELECT rol, es_admin, permisos, suspendido, ia_llamadas_hora, ia_llamadas_dia, ia_tope_mes, ia_tokens_mes "
                               "FROM usuarios WHERE id = $1", uid)
        if u is None or u["suspendido"]:
            raise HTTPException(403, {"error": "Tu cuenta está suspendida.", "code": "cuenta_suspendida"})
        if not permisos.puede(u, "asistente", "editar"):
            raise HTTPException(403, {"error": "El administrador no te dio acceso al asistente.", "code": "permiso_denegado", "seccion": "asistente"})
        uso = await con.fetchrow(
            "SELECT count(*) FILTER (WHERE creado > now() - interval '1 hour') AS hora, count(*) FILTER (WHERE creado > now() - interval '1 day') AS dia, "
            "coalesce(sum(gasto) FILTER (WHERE creado >= date_trunc('month', now())), 0) AS gasto, "
            "coalesce(sum(tokens_entrada + tokens_salida) FILTER (WHERE creado >= date_trunc('month', now())), 0) AS tokens, "
            "min(creado) FILTER (WHERE creado > now() - interval '1 hour') AS primera_hora "
            "FROM asistente_uso WHERE usuario_id = $1 AND creado > least(now() - interval '1 day', date_trunc('month', now()))", uid)
    # el límite propio manda (0 = nada); sin límite propio vale el del servidor, donde 0 = sin límite
    lim = lambda propio, servidor: (servidor or None) if propio is None else propio  # noqa: E731
    hora, dia = lim(u["ia_llamadas_hora"], config.ASISTENTE_LIMITE_HORA), lim(u["ia_llamadas_dia"], config.ASISTENTE_LIMITE_DIA)
    tope, tokens = lim(u["ia_tope_mes"], config.ASISTENTE_TOPE_MES), lim(u["ia_tokens_mes"], config.ASISTENTE_TOKENS_MES)
    if hora is not None and uso["hora"] >= hora:
        raise HTTPException(429, {"error": f"Llegaste a tu límite del asistente ({hora} llamadas por hora). Prueba en un rato.", "code": "resource_exhausted"})
    if dia is not None and uso["dia"] >= dia:
        raise HTTPException(429, {"error": f"Llegaste a tu límite del asistente ({dia} llamadas por día). Prueba mañana.", "code": "resource_exhausted"})
    if tope is not None and float(uso["gasto"]) >= float(tope):
        raise HTTPException(429, {"error": f"Llegaste a tu tope de gasto del asistente de este mes ({float(tope):.2f} US$). Habla con el administrador.",
                                  "code": "resource_exhausted"})
    if tokens is not None and int(uso["tokens"]) >= int(tokens):
        raise HTTPException(429, {"error": f"Llegaste a tu tope de tokens del asistente de este mes ({int(tokens):,}).".replace(",", "."),
                                  "code": "resource_exhausted"})


async def registrar_uso(uid, origen: str, modelo: str, uso: dict | None, gasto: float, con=None) -> None:
    u = uso or {}
    entrada = (u.get("input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0)
    sql = "INSERT INTO asistente_uso (usuario_id, origen, modelo, tokens_entrada, tokens_salida, gasto) VALUES ($1, $2, $3, $4, $5, $6)"
    args = (uid, origen[:40], (modelo or "")[:80], int(entrada), int(u.get("output_tokens") or 0), gasto)
    if con is not None:
        await con.execute(sql, *args)
    else:
        async with db.pool.acquire() as c:
            await c.execute(sql, *args)


# ───────────── piezas de un turno ─────────────
# El historial vive en la base (rutas/sesiones_asistente.py) y solo crece. El trabajo de cada mensaje (llamar a Claude, ejecutar
# herramientas y volver a llamar) lo hace un encargo en el servidor: rutas/encargos.py. Aquí quedan las piezas que usa.
MAX_TEXTO = 20_000


def _mensaje_nuevo(m) -> list | None:
    """Los bloques del texto del usuario, o None si solo hay que continuar. Los resultados de herramientas llegan por su propia ruta."""
    if m is None:
        return None
    if isinstance(m, str):
        if not m.strip() or len(m) > MAX_TEXTO:
            raise HTTPException(400, {"error": "Mensaje vacío o demasiado largo.", "code": "invalid_argument"})
        return [{"type": "text", "text": m.strip()}]
    raise HTTPException(400, {"error": "Mensaje con formato no válido.", "code": "invalid_argument"})


def _sin_responder(mensajes: list) -> list[str]:
    """Herramientas que pidió el último mensaje y que aún no tienen resultado."""
    if not mensajes or mensajes[-1]["role"] != "assistant" or isinstance(mensajes[-1]["content"], str):
        return []
    return [b["id"] for b in mensajes[-1]["content"] if b.get("type") == "tool_use"]


def _contexto(f) -> str:
    partes = []
    if f["proyecto_nombre"]:
        partes.append("proyecto «%s» (id %s, mapa %s)" % (f["proyecto_nombre"], f["proyecto_id"], f["mapa"] or f["mapa_inicial"]))
    if f["asset_nombre"]:
        partes.append("modelo de la biblioteca «%s» (id %s)" % (f["asset_nombre"], f["asset_id"]))
    return "Esta conversación es sobre: " + " y ".join(partes) + "." if partes else ""


def sistema_para(origen: str, nombre: str | None, creado) -> str:
    """Instrucciones con las que empieza una conversación (después quedan guardadas y no cambian)."""
    if origen == "editor":
        return SISTEMA
    if origen == "creador":
        return SISTEMA_CREADOR
    return SISTEMA_PANEL + "\n\nUsuario: %s. La conversación empezó el %s." % (nombre or "sin nombre", creado.strftime("%Y-%m-%d"))


async def herramientas_de(origen: str) -> list:
    return HERRAMIENTAS if origen == "editor" else HERRAMIENTAS_CREADOR if origen == "creador" else await herramientas_panel()


def unir_turnos(mensajes: list) -> list:
    """La API pide turnos alternos: dos mensajes seguidos del usuario (p. ej. un texto que quedó sin respuesta por un error y el
    siguiente) se mandan como uno. No cambia lo guardado y siempre da lo mismo, así no rompe las firmas de los bloques thinking."""
    out: list = []
    for m in mensajes:
        if out and m["role"] == "user" == out[-1]["role"]:
            a, b = out[-1]["content"], m["content"]
            lista = lambda c: [{"type": "text", "text": c}] if isinstance(c, str) else list(c)
            out[-1] = {"role": "user", "content": lista(a) + lista(b)}
        else:
            out.append(m)
    return out


# Herramientas del MCP que crean objetos (lo que revisa _revisar_encargo al terminar)
CREAN = ("colocar_asset", "crear_objeto", "construir", "duplicar_objetos")


async def _revisar_encargo(usuario, mensajes: list) -> str:
    """Al terminar un encargo del panel: revisa lo que se creó desde el último texto del usuario y arregla lo seguro. No llama a Claude."""
    usos, creados = {}, {}
    ini = max((i for i, m in enumerate(mensajes) if m["role"] == "user" and (isinstance(m["content"], str) or any(b.get("type") == "text" for b in m["content"]))), default=0)
    for m in mensajes[ini:]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_use":
                usos[b["id"]] = (b.get("name"), b.get("input") or {})
            elif b.get("type") == "tool_result" and not b.get("is_error"):
                nombre, ent = usos.get(b["tool_use_id"], ("", {}))
                if nombre in CREAN:
                    clave = (str(ent.get("mapa") or ent.get("proyecto")), str(ent.get("submapa") or ""))
                    creados.setdefault(clave, []).extend(espacio.ids_de(b.get("content") or ""))
    frases = []
    for (proy, sub), ids in list(creados.items())[:5]:
        pid = parsear_uuid(proy)
        if not pid or not ids:
            continue
        await exigir_rol(proy, usuario, escritura=True)
        async with db.pool.acquire() as con:
            p = await plataforma.proyecto(con, pid)
        r = await espacio.revisar_y_guardar(pid, sub or p["mapa_inicial"], usuario, ids, set(ids))
        frases.append(("«%s»: " % p["nombre"] if len(creados) > 1 else "") + r["resumen"])
    return " ".join(frases)


class Espacio(BaseModel):
    op: str
    datos: dict = {}
    docs: dict[str, dict | None] = {}
    sesion: str | None = None
    n: int | None = None


@router.post("/{pid}/espacio")
async def medidas_editor(pid: str, d: Espacio, usuario=Depends(usuario_actual)):
    """Medidas y revisor para el editor. docs = objetos que el editor tiene y quizá no ha guardado aún. No escribe en el mapa: los cambios los
    aplica el editor, así se pueden deshacer. revisar con sesion y n guarda la frase en la conversación."""
    await exigir_rol(pid, usuario, escritura=True)
    if len(d.docs) > 2000:
        raise HTTPException(400, {"error": "Demasiados objetos.", "code": "invalid_argument"})
    p = parsear_uuid(pid)
    async with db.pool.acquire() as con:
        mapa = str(d.datos.get("mapa") or (await plataforma.proyecto(con, p))["mapa_inicial"])
    m = await espacio.cargar(p, mapa, d.docs)
    e = d.datos
    try:
        if d.op == "medir":
            r = {}
            if e.get("objetos"):
                r.update(espacio.medir(m, [str(i) for i in e["objetos"]][:300]))
            if e.get("pares") or e.get("cerca_de"):
                r.update(espacio.distancias(m, e.get("pares") or [], e.get("cerca_de")))
            if e.get("puntos"):
                r.update(espacio.alturas(m, e["puntos"]))
            return r
        if d.op == "libre":
            nums = {k: float(e[k]) for k in ("ancho", "fondo", "x", "z", "radio", "margen", "giro", "alto") if isinstance(e.get(k), (int, float))}
            return espacio.espacio_libre(m, **nums, cuantos=int(e.get("cuantos") or 3))
        if d.op == "alinear":
            return espacio.alinear(m, [str(i) for i in e.get("ids") or []][:300], str(e.get("eje")), str(e.get("modo") or "centro"), e.get("separacion"), e.get("referencia"))
        if d.op == "analizar":
            return espacio.analizar(m)
        if d.op == "revisar":
            ids = [str(i) for i in e["ids"]] if isinstance(e.get("ids"), list) else None
            r = espacio.revisar(m, ids, set(ids or []) if e.get("propios") else set(), espacio.RONDAS if e.get("propios") else 1)
            r["resumen"] = espacio.resumen(r)
            if d.sesion and d.n:
                sid = parsear_uuid(d.sesion)
                async with db.pool.acquire() as con:
                    await SES.ficha(con, sid, usuario["id"])
                await SES.guardar_revision(sid, d.n, r["resumen"])
            return r
    except (TypeError, ValueError):
        raise HTTPException(400, {"error": "Datos no válidos.", "code": "invalid_argument"})
    raise HTTPException(400, {"error": "Operación no válida.", "code": "invalid_argument"})


async def _cuerpo(request: Request) -> dict:
    crudo = await request.body()
    if len(crudo) > MAX_CUERPO:
        raise HTTPException(413, {"error": "La conversación es demasiado grande: empieza una nueva.", "code": "resource_exhausted"})
    try:
        return json.loads(crudo)
    except ValueError:
        raise HTTPException(400, {"error": "JSON no válido.", "code": "invalid_argument"})


def _sin_thinking(mensajes: list) -> list:
    """Copia del historial sin ningún bloque thinking (la API acepta quitar todos: es un tramo seguido). Solo para reintentar."""
    out = []
    for m in mensajes:
        c = m["content"]
        if m["role"] == "assistant" and isinstance(c, list):
            c = [b for b in c if b.get("type") not in ("thinking", "redacted_thinking")] or [{"type": "text", "text": "…"}]
        out.append({**m, "content": c})
    return out


async def _llamar_claude(sistema: str, herramientas: list, mensajes: list, modelo: str | None = None) -> dict:
    try:
        return await _llamar_una_vez(sistema, herramientas, mensajes, modelo)
    except anthropic.BadRequestError as e:
        # Red de seguridad: si aun así la API rechaza un bloque thinking (firma, modelo distinto…), se reintenta una vez sin ninguno.
        # Se pierde ese razonamiento viejo, no la conversación, y la persona no ve el error de la API.
        if "thinking" not in str(e.message):
            raise _error_api(e)
        log.warning("asistente: la API rechazó un bloque thinking; reintento sin ellos (%s)", str(e.message)[:200])
        try:
            return await _llamar_una_vez(sistema, herramientas, _sin_thinking(mensajes), modelo)
        except anthropic.APIError as e2:
            raise _error_api(e2)
    except anthropic.APIError as e:
        raise _error_api(e)


def _error_api(e: Exception) -> HTTPException:
    if isinstance(e, anthropic.AuthenticationError):
        return HTTPException(503, {"error": "La API key del asistente no es válida. Revísala en la bóveda del panel.", "code": "unavailable"})
    if isinstance(e, anthropic.PermissionDeniedError):
        return HTTPException(503, {"error": "La API key del asistente no tiene permiso para este modelo.", "code": "unavailable"})
    if isinstance(e, anthropic.RateLimitError):
        return HTTPException(429, {"error": "La API de Claude está saturada o se acabó el saldo. Prueba en un momento.", "code": "resource_exhausted"})
    if isinstance(e, anthropic.BadRequestError):
        log.warning("asistente: la API rechazó la petición: %s", str(e.message)[:300])
        return HTTPException(400, {"error": "El asistente no pudo procesar este mensaje. Prueba a reformularlo o empieza una conversación nueva.", "code": "invalid_argument"})
    if isinstance(e, anthropic.APIStatusError):
        return HTTPException(502, {"error": f"Error de la API de Claude ({e.status_code}). Prueba otra vez.", "code": "unavailable"})
    return HTTPException(502, {"error": "No se pudo conectar con la API de Claude. Prueba otra vez.", "code": "unavailable"})


async def _llamar_una_vez(sistema: str, herramientas: list, mensajes: list, modelo: str | None = None) -> dict:
    r = await cliente().beta.messages.create(
        model=modelo or config.ASISTENTE_MODELO,
        max_tokens=16000,
        system=sistema,
        tools=herramientas,
        messages=mensajes,
        output_config={"effort": config.ASISTENTE_ESFUERZO},
        cache_control={"type": "ephemeral"},
        # Cada bloque thinking va atado a lo que había antes de él (system, tools y mensajes). Si un despliegue cambia las
        # herramientas, los bloques de conversaciones viejas dejan de valer: con drop_block la API quita solo esos bloques
        # (se pierde ese razonamiento viejo, no la conversación) en vez de rechazar la petición con un 400.
        thinking={"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}},
        betas=["server-side-fallback-2026-07-01", "thinking-binding-controls-2026-08-01"],
        fallbacks="default",
    )
    d = r.model_dump(mode="json", exclude_none=True)
    tirados = [t.get("path") for t in d.get("input_transformations") or [] if isinstance(t, dict) and t.get("type") == "thinking_dropped"]
    if tirados:
        log.info("asistente: la API quitó %d bloque(s) thinking de una conversación vieja (%s)", len(tirados), ", ".join(map(str, tirados[:5])))
    return {"content": d.get("content", []), "stop_reason": d.get("stop_reason"), "stop_details": d.get("stop_details"),
            "model": d.get("model"), "usage": d.get("usage")}


# ───────────── asistente del panel ─────────────
# Mismo bucle (lo lleva el navegador), pero las herramientas son las del servidor MCP y se ejecutan aquí, con la sesión del usuario:
# crear proyectos y mapas con relieve, colocar objetos y paredes, versiones, biblioteca, publicar y crear modelos con piezas.

panel = APIRouter(prefix="/api/asistente", tags=["asistente"])

SISTEMA_PANEL = """Eres el asistente de Map Creator, una plataforma para crear mapas 3D de juegos (se exportan a Unity y Godot) y planos. \
Estás en el panel del usuario y trabajas con las herramientas de la plataforma, con sus mismos permisos: crear y organizar mapas (en \
blanco con relieve, desde plantillas o desde la biblioteca), colocar objetos del catálogo, modelos y piezas, construir paredes, pisos, \
techos, escaleras, puertas y ventanas, editar con precisión, pedir terreno procedural, guardar y restaurar versiones, deshacer, buscar en \
la biblioteca, crear modelos 3D nuevos (assets) con piezas simples y crear personajes.

Cómo trabajar:
- Para cosas de un mapa: identifica el mapa (listar_mapas; si hay varios posibles, pregunta), mira ver_mapa (tamaño del suelo base, \
centrado en 0,0, capas y qué hay) y busca los ids en buscar_catalogo o listar_assets antes de colocar. Distribuye con criterio \
(separaciones reales, alineado a caminos o paredes, sin amontonar) y respeta los límites del mapa.
- Coloca con colocar_asset (tipo del catálogo, asset de la biblioteca o pieza reutilizable). Antes de construir algo que se repite, mira \
listar_assets(clase="pieza") e insértala con colocar_asset(pieza=…); lo que vayas a repetir, guárdalo con crear_asset_desde_seleccion.
- Si el catálogo no tiene lo que pide, diseña el objeto con crear_asset (pasa mapa para añadirlo y colócalo con su tipo modelo:<id>). \
Piensa las medidas reales y hazlo realista (formas curvas, bordes suaves, materiales creíbles, detalle por capas), no de caricatura salvo que \
la pida. Si pide mucho detalle, detalle="alto".
- Cambia lo que ya está con editar_objetos (valores exactos o relativos «+2», tamaño por lado con ancla, giro con pivote, capa, material), \
editar_vertices, duplicar_objetos, agrupar y las capas. Usa las medidas exactas de las herramientas (ver_objeto, medir_objetos, \
medir_distancias, buscar_espacio_libre, altura_terreno, alinear_objetos) en vez de calcular a ojo, y corrige lo que digan las «revision» de \
los resultados antes de terminar.
- Antes de cambios grandes en un mapa existente (muchos objetos, borrar, restaurar) guarda una versión o prueba con dry_run=true. Si algo \
salió mal, deshacer vuelve atrás el último cambio. Pregunta antes de borrar o mandar a la papelera algo que el usuario no haya nombrado \
claramente.
- El terreno y las exportaciones 3D los calcula el editor del navegador: dilo y da el enlace del editor que devuelven las herramientas.
- Responde en el idioma del usuario (normalmente español), breve y claro, también en los comentarios entre herramientas. Al terminar, \
resume qué hiciste y deja los enlaces al editor en formato [texto](url), con la url tal cual la devuelve la herramienta (es una ruta como \
/editor/?p=…: no le pongas dominio delante). Si creas o cambias un asset, enlaza sus «ver» (Mis assets) y «editar» (creador), no la biblioteca. Si la persona pide \
cambios sobre un asset que ya existe («mejora el Mustang»), búscalo (listar_assets con de="mios"), léelo con ver_asset y guárdalo con \
editar_asset (piezas y nota): es una versión nueva del mismo asset, con historial. Crea otro solo si lo pide. No inventes ids: salen de las herramientas.
- Personajes (personas realistas con esqueleto y animaciones): se hacen con parámetros, no con piezas. Créalos con crear_personaje, cámbialos con leer_personaje + cambiar_personaje (versión nueva, con historial) y llévalos a un mapa con personaje_a_proyecto cuando su modelo esté armado (si no, da el enlace «editar» para abrirlo en Personajes). Nunca copies la cara de una persona real a partir de una foto.

""" + INSTRUCCIONES_MEJORAS % ("ver_mapa, analizar_mapa y revisar_mapa (o ver_asset si es un asset)", "los ids que toca (o la zona) y el mapa")

# Herramientas del MCP que no tienen sentido en el chat (JSON enormes o archivos en base64)
# y las que devuelven imágenes (el chat del panel guarda solo texto en la conversación)
FUERA_DEL_PANEL = {"exportar_mapa", "importar_mapa", "renderizar_mapa", "renderizar_asset"}
MAX_RESULTADO = 60_000
_herr_panel: list | None = None


async def herramientas_panel() -> list:
    global _herr_panel
    if _herr_panel is None:
        from .. import mcp_servidor
        _herr_panel = []
        for t in await mcp_servidor.mcp.list_tools():
            if t.name in FUERA_DEL_PANEL:
                continue
            esquema = dict(t.input_schema or {"type": "object", "properties": {}})
            esquema.pop("title", None)
            _herr_panel.append({"name": t.name, "description": (t.description or "")[:4000], "input_schema": esquema})
        _herr_panel.append(PROPONER)      # no es del MCP: la muestra el chat y espera la elección (encargos.py)
    return _herr_panel


async def ejecutar_herramienta(uid: str, nombre: str, entrada: dict) -> tuple[str, bool]:
    from .. import mcp_servidor
    if nombre in FUERA_DEL_PANEL or nombre not in {h["name"] for h in await herramientas_panel()}:
        return "Esa herramienta no existe.", True
    marca = mcp_servidor.usuario_sesion.set(uid)
    try:
        r = await mcp_servidor.mcp.call_tool(nombre, entrada if isinstance(entrada, dict) else {})
    except Exception as e:      # ToolError (mensaje para el usuario) o UnexpectedToolError (fallo interno: el detalle va en la causa)
        causa = e if type(e).__name__ == "ToolError" else (e.__cause__ or e)
        return re.sub(r"^Error executing tool \w+: ", "", str(causa))[:2000] or "La herramienta falló.", True
    finally:
        mcp_servidor.usuario_sesion.reset(marca)
    if getattr(r, "structured_content", None) is not None:
        texto = json.dumps(r.structured_content, ensure_ascii=False, default=str)
    else:
        texto = "\n".join(getattr(c, "text", "") for c in (getattr(r, "content", None) or []))
    if len(texto) > MAX_RESULTADO:
        texto = texto[:MAX_RESULTADO] + "… (recortado)"
    return texto, bool(getattr(r, "is_error", False))


# ───────────── IA del creador de assets ─────────────
# Una petición = un modelo: el usuario describe un objeto nuevo o un cambio y Claude devuelve la lista completa de piezas con la
# herramienta definir_modelo (no se guarda nada: el creador la pinta y el usuario decide). Si las piezas no valen, se le devuelve el
# error una vez para que las corrija. La respuesta va con «latidos» (espacios) mientras Claude piensa: así Cloudflare no corta a los 100 s.

SISTEMA_PIEZAS = """Eres el diseñador 3D del creador de assets de Map Creator. Construyes objetos para mapas de juegos con piezas y \
respondes SIEMPRE llamando a la herramienta definir_modelo con el modelo completo.

""" + INSTRUCCIONES_MODELO + """

Cómo diseñar:
- Piensa primero en las medidas reales del objeto (una puerta mide 2 m, una silla 0,45 m de asiento, un coche 4,2 × 1,8 m) y en sus partes \
reconocibles. Compón con suficientes piezas para que se vea real (entre 6 y 120), sin piezas sueltas flotando: las que \
se tocan se solapan un poco.
- La base del objeto en y = 0, centrado en X y Z, el frente mirando a +Z.
- Pon a cada pieza un nombre corto en el idioma del usuario («Pata delantera izq.», «Tejado»): se ven en la lista del editor.
- Realista salvo que pidan caricatura. Usa material, bisel, torno, loft y tubo; las repeticiones con repetir y lo simétrico con espejo.
- Si te dan el modelo actual y piden un cambio, devuelve el modelo ENTERO con el cambio aplicado y conserva lo demás igual (mismas piezas, \
medidas y colores). Si hay piezas seleccionadas y el cambio es ambiguo («hazlo rojo», «más grande»), aplícalo solo a esas.
- En mensaje cuenta en una o dos frases, en el idioma del usuario, qué hiciste."""

_BUSCAR_PIEZAS = {"name": "buscar_piezas", "description": "Busca piezas reutilizables (selecciones guardadas por la persona o publicadas: ventanas con marco, "
                  "torres, escaleras con baranda, farolas…): id, nombre, categoría, tamaño y origen ('mapa' = objetos del editor, 'modelo' = hecha en el creador).",
                  "input_schema": {"type": "object", "properties": {"texto": {"type": "string"}, "categoria": {"type": "string"}}, "additionalProperties": False}}
HERRAMIENTAS += [
    _BUSCAR_PIEZAS,
    {"name": "insertar_pieza", "description": "Inserta una pieza (id de buscar_piezas) en el mapa: el centro de su base va en x, z; y opcional (sin ella, sobre lo "
     "que haya debajo); giro en grados. Sus objetos quedan enlazados a la pieza y agrupados. Devuelve los ids «n…».",
     "input_schema": {"type": "object", "properties": {"pieza": {"type": "string"}, "x": N, "z": N, "y": N, "giro": N}, "required": ["pieza", "x", "z"], "additionalProperties": False}},
    {"name": "guardar_pieza", "description": "Guarda como pieza reutilizable los objetos del mapa con esos ids «n…» (p. ej. lo que acabas de construir) para "
     "insertarlos otra vez aquí o en otros mapas. Queda privada.",
     "input_schema": {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "string"}}, "nombre": {"type": "string"},
                                                       "categoria": {"type": "string"}, "etiquetas": {"type": "array", "items": {"type": "string"}}},
                      "required": ["ids", "nombre"], "additionalProperties": False}},
]
_PIEZA = next(h for h in HERRAMIENTAS if h["name"] == "crear_modelo")["input_schema"]["properties"]["piezas"]["items"]
HERRAMIENTA_PIEZAS = {
    "name": "definir_modelo",
    "description": "Entrega el modelo completo (todas las piezas) para que el creador lo pinte.",
    "input_schema": {"type": "object", "properties": {
        "nombre": {"type": "string", "description": "nombre corto del objeto"},
        "mensaje": {"type": "string", "description": "qué hiciste, en una o dos frases"},
        "estilo": {"type": "string", "enum": ["realista", "caricatura"]}, "detalle": {"type": "string", "enum": list(modelos.DETALLES)},
        "piezas": {"type": "array", "items": {"type": "object", "properties": dict(_PIEZA["properties"], nombre={"type": "string"}),
                                              "required": _PIEZA["required"]}}},
        "required": ["nombre", "mensaje", "piezas"], "additionalProperties": False},
}
MAX_PIEZAS_IA = 200


async def _disenar(pedido: str, piezas: list | None, nombre: str, seleccion: list, uid=None) -> dict:
    texto = "Pedido: " + pedido
    if piezas:
        texto = ("Modelo actual «%s» (%d piezas):\n%s\n\n" % (nombre or "Modelo", len(piezas), json.dumps(piezas, ensure_ascii=False, separators=(",", ":")))
                 + ("Piezas seleccionadas (índices desde 0): %s\n\n" % seleccion if seleccion else "") + texto)
    mensajes = [{"role": "user", "content": texto}]
    for intento in range(2):
        if intento and uid is not None:
            await comprobar_ia(uid)
        r = await _llamar_claude(SISTEMA_PIEZAS, [HERRAMIENTA_PIEZAS], mensajes)
        if uid is not None:
            from .encargos import _costo
            await registrar_uso(uid, "piezas", r.get("model") or config.ASISTENTE_MODELO, r.get("usage"), _costo(r.get("model") or config.ASISTENTE_MODELO, r.get("usage")))
        uso = next((b for b in r.get("content") or [] if b.get("type") == "tool_use" and b.get("name") == "definir_modelo"), None)
        if uso is None:
            charla = " ".join(b.get("text", "") for b in r.get("content") or [] if b.get("type") == "text").strip()
            return {"piezas": None, "mensaje": charla or "La IA no devolvió un modelo. Prueba a describirlo de otra forma."}
        e = uso.get("input") or {}
        try:
            ps = e.get("piezas") or []
            if len(ps) > MAX_PIEZAS_IA:
                raise modelos.ErrorModelo("Máximo %d piezas." % MAX_PIEZAS_IA)
            prep = await asyncio.to_thread(modelos.preparar, ps, str(e.get("nombre") or nombre or "Modelo"), e.get("estilo") or "realista", e.get("detalle"))
            limpias = prep["piezas"]
        except modelos.ErrorModelo as err:
            if intento:
                return {"piezas": None, "mensaje": "La IA devolvió piezas no válidas (%s). Prueba otra vez." % err}
            mensajes += [{"role": "assistant", "content": r["content"]},
                         {"role": "user", "content": [{"type": "tool_result", "tool_use_id": uso.get("id"), "is_error": True,
                                                       "content": "Piezas no válidas: %s. Corrígelo y vuelve a llamar a definir_modelo." % err}]}]
            continue
        return {"piezas": limpias, "nombre": str(e.get("nombre") or nombre or "Modelo")[:80], "mensaje": (str(e.get("mensaje") or "")[:600] + " " + prep["resumen"]).strip(), "revision": prep["revision"]}
    return {"piezas": None, "mensaje": "No se pudo generar el modelo."}


def _con_latidos(tarea_coro) -> StreamingResponse:
    """La tarea arranca ya y termina aunque el navegador se vaya."""
    tarea = asyncio.ensure_future(tarea_coro)
    _tareas.add(tarea)
    tarea.add_done_callback(_tareas.discard)

    async def flujo():
        while True:
            hecho, _ = await asyncio.wait({tarea}, timeout=10)
            if hecho:
                break
            yield b" "
        try:
            res = tarea.result()
        except HTTPException as e:
            d = e.detail if isinstance(e.detail, dict) else {"error": str(e.detail)}
            res = dict(d, status=e.status_code)
        except Exception:
            res = {"error": "Falló la generación. Prueba otra vez.", "code": "internal", "status": 500}
        yield json.dumps(res, ensure_ascii=False).encode()
    # Content-Encoding: identity → sin gzip (GZipMiddleware y Caddy no la tocan). Comprimida, los espacios se quedaban en el búfer del gzip,
    # no salía nada mientras Claude trabajaba y Cloudflare cortaba el turno a los 100 s («se agotó el tiempo»).
    return StreamingResponse(flujo(), media_type="application/json",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no", "Content-Encoding": "identity"})


@panel.post("/piezas")
async def asistente_piezas(request: Request, usuario=Depends(usuario_actual)):
    """{pedido, piezas?, nombre?, seleccion?} → {piezas, nombre, mensaje} (o {error, status} si falla a mitad)."""
    if not config.ASISTENTE_ACTIVO:
        raise HTTPException(503, {"error": "La IA no está configurada en este servidor (falta ANTHROPIC_API_KEY).", "code": "unavailable"})
    cuerpo = await _cuerpo(request)
    pedido = str(cuerpo.get("pedido") or "").strip()[:2000]
    if not pedido:
        raise HTTPException(400, {"error": "Describe qué quieres crear o cambiar.", "code": "invalid_argument"})
    piezas = cuerpo.get("piezas") or None
    if piezas is not None and (not isinstance(piezas, list) or len(piezas) > modelos.MAX_PIEZAS):
        raise HTTPException(400, {"error": "Piezas no válidas.", "code": "invalid_argument"})
    seleccion = [i for i in (cuerpo.get("seleccion") or []) if isinstance(i, int)][:200]
    await comprobar_ia(usuario["id"])
    return _con_latidos(_disenar(pedido, piezas, str(cuerpo.get("nombre") or "")[:80], seleccion, usuario["id"]))


# ───────────── chat del creador de assets ─────────────
# La burbuja de /creador: una conversación guardada, como las demás. Las herramientas las ejecuta el navegador sobre el modelo abierto
# (sitio/src/creador/chat.ts); cada cambio se puede deshacer y no se guarda en la biblioteca hasta que el usuario pulsa Guardar.

SISTEMA_CREADOR = """Eres el asistente del creador de assets de Map Creator y conversas con el usuario mientras diseña un objeto 3D con piezas \
simples. Ves y cambias el modelo abierto con las herramientas.

""" + INSTRUCCIONES_MODELO + """

Cómo trabajar:
- El usuario también cambia el modelo a mano entre mensajes: antes de cambiar algo, llama a ver_modelo.
- definir_modelo sustituye el modelo ENTERO: devuelve todas las piezas y conserva igual lo que no te pidieron cambiar. Si hay piezas \
seleccionadas y el pedido es ambiguo («hazlo rojo»), aplícalo solo a esas.
- Medidas reales, base en y = 0, centrado en X y Z, el frente mirando a +Z. Entre 6 y 120 piezas, sin piezas sueltas flotando y con un nombre \
corto cada una en el idioma del usuario. Realista salvo que pidan caricatura.
- El resultado de definir_modelo trae revision: si queda algo pendiente (piezas sueltas, medidas raras), corrígelo y vuelve a llamarla, como \
mucho dos veces.
- Si solo pregunta algo (cómo usar el creador, ideas, medidas), responde sin cambiar el modelo.
- Piezas reutilizables: buscar_piezas e insertar_pieza añaden al modelo partes ya guardadas (una ventana, una rueda…); guardar_pieza guarda \
las piezas elegidas (o las que digas) para reutilizarlas en otros modelos y mapas.
- No puedes guardar: dile que pulse Guardar cuando le guste, o Deshacer si no.
- Responde en el idioma del usuario (normalmente español), breve y claro.

""" + INSTRUCCIONES_MEJORAS % ("ver_modelo", "los índices de las piezas que toca")

HERRAMIENTAS_CREADOR = [
    {"name": "ver_modelo", "description": "El modelo abierto: nombre, piezas (en orden) e índices de las seleccionadas.",
     "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "definir_modelo", "description": "Sustituye el modelo abierto por este (todas las piezas). El usuario puede deshacerlo.",
     "input_schema": {"type": "object", "properties": {k: v for k, v in HERRAMIENTA_PIEZAS["input_schema"]["properties"].items() if k != "mensaje"},
                      "required": ["piezas"], "additionalProperties": False}},
    _BUSCAR_PIEZAS,
    {"name": "insertar_pieza", "description": "Añade al modelo las partes de una pieza (id de buscar_piezas) con el centro de su base en x, y, z (por defecto, "
     "al lado del modelo). Quedan enlazadas a la pieza. Las piezas de un mapa entran aproximadas con cajas.",
     "input_schema": {"type": "object", "properties": {"pieza": {"type": "string"}, "x": N, "y": N, "z": N}, "required": ["pieza"], "additionalProperties": False}},
    {"name": "guardar_pieza", "description": "Guarda como pieza reutilizable las piezas del modelo con esos índices (sin índices: las elegidas, o todo el modelo).",
     "input_schema": {"type": "object", "properties": {"indices": {"type": "array", "items": {"type": "integer"}}, "nombre": {"type": "string"},
                                                       "categoria": {"type": "string"}, "etiquetas": {"type": "array", "items": {"type": "string"}}},
                      "required": ["nombre"], "additionalProperties": False}},
    _MARCAR_UTILIZABLE_CREADOR,
    PROPONER
]
