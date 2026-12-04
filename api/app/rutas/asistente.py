"""Asistente del editor: Claude con herramientas que se ejecutan en el editor del usuario (generar terreno, colocar objetos…).

El bucle lo lleva el navegador (`editor/src/nucleo/asistente.ts`): manda el mensaje nuevo, este endpoint carga la sesión, llama a la API de Claude con
el prompt del sistema y las herramientas, y devuelve la respuesta tal cual. Si Claude pide herramientas, el editor las ejecuta y vuelve
a llamar con los resultados. Así la API key se queda en el servidor y el estado del mapa en el editor.

- Desactivado sin ANTHROPIC_API_KEY (config.ASISTENTE_ACTIVO).
- Solo para quien puede editar el proyecto. Límite de llamadas por usuario y hora (en memoria).
- La conversación se reenvía sin tocar (incluidos los bloques de razonamiento), como pide la API.
"""
import asyncio
import json
import logging
import re
import time
from collections import defaultdict, deque

import anthropic
import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import config, db, espacio, modelos, plataforma
from ..mcp_servidor import INSTRUCCIONES_MODELO
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual
from . import sesiones_asistente as SES

router = APIRouter(prefix="/api/proyectos", tags=["asistente"])
log = logging.getLogger("uvicorn.error")

MAX_CUERPO = 4 * 1024 * 1024      # la conversación entera (con resultados de herramientas)
MAX_MENSAJES = 400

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

Antes de un cambio grande (generar terreno, colocar muchos objetos, borrar) guarda una versión con un nombre que diga qué vas a hacer, \
para que el usuario pueda volver atrás. Si una petición es ambigua y el cambio es grande, pregunta antes. Cuando termines, cuenta en \
pocas frases qué hiciste y cómo deshacerlo. Escribe todo en el idioma del usuario (normalmente español), también los comentarios breves entre herramientas."""

N = {"type": "number"}
PUNTOS = {"type": "array", "items": {"type": "array", "items": N}}
_LOSA = {"type": "object", "properties": {
    "x": {**N, "description": "centro"}, "z": N, "ancho": N, "fondo": N, "puntos": {"type": "array", "items": {"type": "array", "items": N}, "description": "contorno [[x, z], …] en vez del rectángulo"},
    "y": {**N, "description": "techo: altura de los aleros"}, "grosor": N, "color": {"type": "string"}, "nombre": {"type": "string"}}}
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
         "tipo": {"type": "string", "description": "id del catálogo (de buscar_catalogo)"}, "x": N, "z": N, "y": N,
         "giro": {**N, "description": "grados alrededor de Y"}, "escala": {**N, "description": "multiplica el tamaño (1 = normal)"},
         "nombre": {"type": "string"}, "en_alto": {"type": "boolean", "description": "va en el aire a propósito"}},
         "required": ["tipo", "x", "z"], "additionalProperties": False}}},
         "required": ["objetos"], "additionalProperties": False}},
    {"name": "construir", "description": "Crea paredes, pisos, techos y escaleras con el mismo sistema que la construcción a mano: cada pieza se edita por separado y donde una escalera llega a un piso o techo se abre solo el hueco. No los imites con cajas.",
     "input_schema": {"type": "object", "properties": {
         "paredes": {"type": "array", "items": {"type": "object", "properties": {"x1": N, "z1": N, "x2": N, "z2": N, "alto": N, "grosor": N, "y": N, "color": {"type": "string"}}, "required": ["x1", "z1", "x2", "z2"]}},
         "pisos": {"type": "array", "items": _LOSA},
         "techos": {"type": "array", "items": {"type": "object", "properties": {**_LOSA["properties"], "forma": {"type": "string", "enum": list(plataforma.FORMAS_TECHO)}, "inclinacion": N}}},
         "escaleras": {"type": "array", "items": {"type": "object", "properties": {
             "x": {**N, "description": "pie"}, "z": N, "y": N, "giro": {**N, "description": "grados: 0 sube hacia +X, 90 hacia −Z"}, "alto": {**N, "description": "lo que sube, hasta el piso de arriba"},
             "ancho": N, "forma": {"type": "string", "enum": list(plataforma.FORMAS_ESCALERA)}, "lado": {"type": "string", "enum": ["izq", "der"]},
             "barandas": {"type": "string", "enum": ["ninguna", "izq", "der", "ambas"]}, "color": {"type": "string"}}, "required": ["x", "z", "alto"]}}},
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
     "(privado), lo añade al proyecto y devuelve el tipo para colocar_objetos. " + INSTRUCCIONES_MODELO.replace("con proyecto, lo añade", "aquí siempre lo añade"),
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
             "espejo": {"type": "string", "enum": ["x", "z", "xz"]}},
             "required": ["forma", "centro", "tamano"]}}},
         "required": ["nombre", "piezas"], "additionalProperties": False}},
    {"name": "editar_objetos", "description": "Mueve, gira, escala o renombra objetos añadidos (ids «n…»). Solo lo que cambia: x, y, z, giro, escala (multiplica), nombre, en_alto.",
     "input_schema": {"type": "object", "properties": {"cambios": {"type": "array", "items": {"type": "object", "properties": {
         "id": {"type": "string"}, "x": N, "y": N, "z": N, "giro": N, "escala": N, "nombre": {"type": "string"}, "en_alto": {"type": "boolean"}}, "required": ["id"]}}},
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
]

_cliente: anthropic.AsyncAnthropic | None = None
_llamadas: dict[str, deque] = defaultdict(deque)


def cliente() -> anthropic.AsyncAnthropic:
    global _cliente
    if _cliente is None:
        _cliente = anthropic.AsyncAnthropic(api_key=config.ANTHROPIC_API_KEY, timeout=300.0, max_retries=2)
    return _cliente


def _limitar(uid: str):
    ahora, cola = time.monotonic(), _llamadas[uid]
    while cola and ahora - cola[0] > 3600:
        cola.popleft()
    if len(cola) >= config.ASISTENTE_LIMITE_HORA:
        espera = int(3600 - (ahora - cola[0])) + 1
        raise HTTPException(429, {"error": f"Llegaste al límite del asistente ({config.ASISTENTE_LIMITE_HORA} llamadas por hora). Prueba en {espera // 60 + 1} min.",
                                  "code": "resource_exhausted"})
    cola.append(ahora)


# ───────────── un turno de conversación ─────────────
# El historial vive en la base (rutas/sesiones_asistente.py) y solo crece. El navegador manda el id de la sesión, cuántos mensajes tiene
# («desde», para detectar que otra pestaña siguió) y el mensaje nuevo; el servidor añade, llama a Claude y guarda la respuesta.
# Un texto del usuario se guarda junto con la respuesta (si Claude falla, no queda a medias); los resultados de herramientas, antes de
# llamar, porque ya se ejecutaron.

# Conversaciones con un turno en marcha (en este proceso): id → evento que se avisa al terminar. Una petición que llega mientras otra
# trabaja ESPERA a que termine (con latidos) en vez de fallar: así un reenvío del navegador o de la red no da «ocupada».
_ocupadas: dict = {}
_tareas: set = set()
MAX_ESPERA = 300


def _tomar(sid) -> bool:
    if sid in _ocupadas:
        return False
    _ocupadas[sid] = asyncio.Event()
    return True


def _soltar(sid) -> None:
    ev = _ocupadas.pop(sid, None)
    if ev:
        ev.set()


async def _esperar_libre(sid) -> None:
    fin = time.monotonic() + MAX_ESPERA
    while sid in _ocupadas:
        resta = fin - time.monotonic()
        if resta <= 0:
            raise HTTPException(409, {"error": "Esta conversación lleva mucho rato trabajando. Espera a que termine y recarga.", "code": "ocupada"})
        try:
            await asyncio.wait_for(_ocupadas[sid].wait(), resta)
        except asyncio.TimeoutError:
            pass


def _repeticion(mensajes: list, desde, bloques, f) -> dict | None:
    """La misma petición ya la atendió otra copia (el navegador o la red la reenviaron). Devuelve lo que quedó guardado, igual que si
    esta copia lo hubiera hecho, en vez de un 409. Solo si lo guardado desde «desde» empieza justo por lo que pide esta petición."""
    if not isinstance(desde, int) or not 0 <= desde < len(mensajes):
        return None
    resto = mensajes[desde:]
    if bloques:      # texto o resultados: el primer mensaje guardado tiene que ser el de esta petición
        primero = resto[0]["content"] if resto[0]["role"] == "user" and isinstance(resto[0]["content"], list) else []
        if not all(b in primero for b in bloques):
            return None
        resto = resto[1:]
    if not resto or resto[0]["role"] != "assistant" or len(resto) > 2:
        return None
    contenido = resto[0]["content"] if isinstance(resto[0]["content"], list) else [{"type": "text", "text": resto[0]["content"]}]
    resultados = resto[1]["content"] if len(resto) == 2 and isinstance(resto[1]["content"], list) else []
    pide = any(b.get("type") == "tool_use" for b in contenido)
    return {"content": contenido, "stop_reason": "tool_use" if pide else "end_turn", "resultados": resultados, "acciones": [],
            "n": len(mensajes), "titulo": f["titulo"], "revision": "", "repetida": True}
MAX_TEXTO = 20_000


def _mensaje_nuevo(m) -> list | None:
    """Los bloques del mensaje del usuario, o None si solo hay que continuar."""
    if m is None:
        return None
    if isinstance(m, str):
        if not m.strip() or len(m) > MAX_TEXTO:
            raise HTTPException(400, {"error": "Mensaje vacío o demasiado largo.", "code": "invalid_argument"})
        return [{"type": "text", "text": m.strip()}]
    if isinstance(m, list) and m and all(isinstance(b, dict) and b.get("type") == "tool_result" and isinstance(b.get("tool_use_id"), str)
                                         and isinstance(b.get("content"), str) for b in m):
        return [{"type": "tool_result", "tool_use_id": b["tool_use_id"], "content": b["content"], **({"is_error": True} if b.get("is_error") else {})}
                for b in m]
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


async def _turno(request: Request, usuario, origen: str, pid=None) -> StreamingResponse:
    cuerpo = await _cuerpo(request)
    if not isinstance(cuerpo, dict) or "sesion" not in cuerpo:
        raise HTTPException(400, {"error": "El asistente se actualizó: recarga la página.", "code": "invalid_argument"})
    bloques = _mensaje_nuevo(cuerpo.get("mensaje"))
    sid = parsear_uuid(cuerpo["sesion"])
    if sid not in _ocupadas:
        return _con_latidos(await _preparar(cuerpo, bloques, sid, usuario, origen, pid))

    async def tras_esperar() -> dict:
        while True:
            await _esperar_libre(sid)
            if sid not in _ocupadas:     # sin await entre la comprobación y _tomar (dentro de _preparar): nadie se cuela
                return await (await _preparar(cuerpo, bloques, sid, usuario, origen, pid))
    return _con_latidos(tras_esperar())


async def _preparar(cuerpo: dict, bloques, sid, usuario, origen: str, pid):
    """Comprueba la petición, guarda lo que toque y devuelve la corrutina que llama a Claude (o la repetición de lo ya guardado)."""
    uid = usuario["id"]
    if not _tomar(sid):
        raise HTTPException(409, {"error": "Esta conversación está trabajando en otra pestaña o dispositivo. Espera a que termine.", "code": "ocupada"})
    try:
        async with db.pool.acquire() as con:
            f = await SES.ficha(con, sid, uid)
            mensajes = await SES.mensajes_de(con, sid)
            guardado = await con.fetchrow("SELECT sistema, contexto, revisiones FROM asistente_sesiones WHERE id = $1", sid)
        if f["origen"] != origen or (pid and f["proyecto_id"] != pid):
            raise HTTPException(409, {"error": "Esta conversación es de otro sitio: ábrela desde allí.", "code": "failed_precondition"})
        if cuerpo.get("desde") != len(mensajes):
            repetida = _repeticion(mensajes, cuerpo.get("desde"), bloques, f)
            if repetida:
                _soltar(sid)

                async def ya() -> dict:
                    return repetida
                return ya()
            raise HTTPException(409, {"error": "La conversación siguió en otra pestaña o dispositivo. Ya está al día: vuelve a enviar tu mensaje.", "code": "desactualizada"})
        if len(mensajes) >= MAX_MENSAJES or sum(len(json.dumps(m["content"])) for m in mensajes) > MAX_CUERPO:
            raise HTTPException(413, {"error": "La conversación es demasiado larga: empieza una nueva.", "code": "resource_exhausted"})
        pendientes, contexto = _sin_responder(mensajes), guardado["contexto"]
        hay_texto = bool(bloques) and bloques[0]["type"] == "text"
        dados = {} if hay_texto or not bloques else {b["tool_use_id"]: b for b in bloques}
        if set(dados) - set(pendientes):
            raise HTTPException(409, {"error": "Esos resultados no corresponden a la conversación.", "code": "desactualizada"})
        if bloques is None and (not mensajes or pendientes):
            raise HTTPException(400, {"error": "No hay nada que continuar.", "code": "invalid_argument"})
        nuevo = [dados.get(i) or {"type": "tool_result", "tool_use_id": i, "is_error": True,
                                  "content": "Se interrumpió antes de terminar. Comprueba cómo quedó antes de repetirlo."} for i in pendientes]
        if hay_texto:
            if origen == "panel" and _contexto(f) != contexto:
                contexto = _contexto(f)
                nuevo.append({"type": "text", "text": SES.INICIO_CONTEXTO + (contexto or "Esta conversación ya no es sobre nada en concreto.") + "</contexto>"})
            aviso = (json.loads(guardado["revisiones"]) or {}).get(str(len(mensajes)))
            if aviso:
                nuevo.append({"type": "text", "text": SES.INICIO_CONTEXTO + "Al terminar tu respuesta anterior, el revisor automático dijo: " + aviso + "</contexto>"})
            nuevo += bloques
        sistema = guardado["sistema"] or (SISTEMA if origen == "editor" else SISTEMA_CREADOR if origen == "creador" else SISTEMA_PANEL + "\n\nUsuario: %s. La conversación empezó el %s."
                                          % (usuario["nombre"] or "sin nombre", f["creado"].strftime("%Y-%m-%d")))
        _limitar(str(uid))
        n = len(mensajes)
        nuevos = [{"role": "user", "content": nuevo}] if nuevo else []
        if nuevos and not hay_texto:
            async with db.pool.acquire() as con, con.transaction():
                await SES.anadir(con, sid, n, nuevos)
    except asyncpg.UniqueViolationError:
        _soltar(sid)
        raise HTTPException(409, {"error": "La conversación siguió en otra pestaña o dispositivo.", "code": "desactualizada"})
    except BaseException:
        _soltar(sid)
        raise

    async def seguir() -> dict:
        nonlocal n
        try:
            r = await _llamar_claude(sistema, HERRAMIENTAS if origen == "editor" else HERRAMIENTAS_CREADOR if origen == "creador" else await herramientas_panel(), mensajes + nuevos)
            if hay_texto:
                guardar = nuevos
            else:
                guardar, n = [], n + len(nuevos)
            if r["content"]:     # la API no acepta un mensaje vacío en el historial
                guardar = guardar + [{"role": "assistant", "content": r["content"]}]
            titulo = f["titulo"] or (SES.titulo_de(bloques) if hay_texto else "")
            async with db.pool.acquire() as con, con.transaction():
                await SES.anadir(con, sid, n, guardar)
                await con.execute("UPDATE asistente_sesiones SET sistema = $2, contexto = $3, titulo = CASE WHEN titulo = '' THEN $4 ELSE titulo END, "
                                  "titulo_buscar = CASE WHEN titulo = '' THEN $5 ELSE titulo_buscar END WHERE id = $1",
                                  sid, sistema, contexto, titulo, SES.normalizar(titulo))
            n += len(guardar)
            resultados, acciones = [], []
            if origen == "panel" and r.get("stop_reason") == "tool_use":
                for b in r["content"]:
                    if b.get("type") != "tool_use":
                        continue
                    texto, error = await ejecutar_herramienta(str(uid), b.get("name", ""), b.get("input") or {})
                    resultados.append({"type": "tool_result", "tool_use_id": b.get("id"), "content": texto, **({"is_error": True} if error else {})})
                    acciones.append({"herramienta": b.get("name"), "ok": not error, "detalle": texto[:300] if error else ""})
                if resultados:
                    async with db.pool.acquire() as con, con.transaction():
                        await SES.anadir(con, sid, n, [{"role": "user", "content": resultados}])
                    n += 1
            revision = ""
            if origen == "panel" and not resultados and r.get("stop_reason") not in ("pause_turn", "refusal"):
                try:
                    revision = await _revisar_encargo(usuario, mensajes + nuevos)
                    if revision:
                        await SES.guardar_revision(sid, n, revision)
                except Exception:      # la respuesta ya está guardada: que falle el revisor no la estropea
                    log.exception("revisor automático")
            return dict(r, resultados=resultados, acciones=acciones, n=n, titulo=titulo, revision=revision)
        except asyncpg.UniqueViolationError:
            raise HTTPException(409, {"error": "La conversación siguió en otra pestaña o dispositivo.", "code": "desactualizada"})
        finally:
            _soltar(sid)
    return seguir()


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
                if nombre in ("colocar_objetos", "crear_paredes", "construir"):
                    creados.setdefault(str(ent.get("proyecto")), []).extend(espacio.ids_de(b.get("content") or ""))
    frases = []
    for proy, ids in list(creados.items())[:5]:
        pid = parsear_uuid(proy)
        if not pid or not ids:
            continue
        await exigir_rol(proy, usuario, escritura=True)
        async with db.pool.acquire() as con:
            p = await plataforma.proyecto(con, pid)
        r = await espacio.revisar_y_guardar(pid, p["mapa_inicial"], usuario, ids, set(ids))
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


@router.post("/{pid}/asistente")
async def asistente(pid: str, request: Request, usuario=Depends(usuario_actual)):
    if not config.ASISTENTE_ACTIVO:
        raise HTTPException(503, {"error": "El asistente no está configurado en este servidor (falta ANTHROPIC_API_KEY).", "code": "unavailable"})
    await exigir_rol(pid, usuario, escritura=True)
    return await _turno(request, usuario, "editor", parsear_uuid(pid))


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


async def _llamar_claude(sistema: str, herramientas: list, mensajes: list) -> dict:
    try:
        return await _llamar_una_vez(sistema, herramientas, mensajes)
    except anthropic.BadRequestError as e:
        # Red de seguridad: si aun así la API rechaza un bloque thinking (firma, modelo distinto…), se reintenta una vez sin ninguno.
        # Se pierde ese razonamiento viejo, no la conversación, y la persona no ve el error de la API.
        if "thinking" not in str(e.message):
            raise _error_api(e)
        log.warning("asistente: la API rechazó un bloque thinking; reintento sin ellos (%s)", str(e.message)[:200])
        try:
            return await _llamar_una_vez(sistema, herramientas, _sin_thinking(mensajes))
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


async def _llamar_una_vez(sistema: str, herramientas: list, mensajes: list) -> dict:
    r = await cliente().beta.messages.create(
        model=config.ASISTENTE_MODELO,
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
Estás en el panel del usuario y trabajas con las herramientas de la plataforma, con sus mismos permisos: crear y organizar proyectos \
(mapas en blanco con relieve, desde plantillas o desde la biblioteca), colocar objetos del catálogo, levantar paredes, pedir terreno \
procedural, guardar y restaurar versiones, buscar y publicar en la biblioteca, y crear modelos 3D nuevos (assets) con piezas simples.

Cómo trabajar:
- Para cosas de un mapa: identifica el proyecto (listar_proyectos; si hay varios posibles, pregunta), mira ver_proyecto (tamaño del suelo \
base, centrado en 0,0) y busca los ids en buscar_catalogo antes de colocar. Distribuye con criterio (separaciones reales, alineado a \
caminos o paredes, sin amontonar) y respeta los límites del mapa.
- Si el catálogo no tiene lo que pide, diseña el objeto con crear_modelo (pasa proyecto para añadirlo y colócalo con su tipo modelo:<id>). \
Piensa las medidas reales y hazlo realista (formas curvas, bordes suaves, materiales creíbles, detalle por capas), no de caricatura salvo que \
la pida. Si pide mucho detalle, detalle="alto".
- Usa las medidas exactas de las herramientas (medir_objetos, medir_distancias, buscar_espacio_libre, altura_terreno, alinear_objetos) en vez \
de calcular a ojo, y corrige lo que digan las «revision» de los resultados antes de terminar.
- Antes de cambios grandes en un mapa existente (muchos objetos, borrar, restaurar) guarda una versión. Pregunta antes de borrar o mandar \
a la papelera algo que el usuario no haya nombrado claramente.
- El terreno y las exportaciones 3D los calcula el editor del navegador: dilo y da el enlace del editor que devuelven las herramientas.
- Responde en el idioma del usuario (normalmente español), breve y claro, también en los comentarios entre herramientas. Al terminar, \
resume qué hiciste y deja los enlaces al editor en formato [texto](url), con la url tal cual la devuelve la herramienta (es una ruta como \
/editor/?p=…: no le pongas dominio delante). Si creas o cambias un asset, enlaza sus «ver» (Mis assets) y «editar» (creador), no la biblioteca. No inventes ids: salen de las herramientas."""

# Herramientas del MCP que no tienen sentido en el chat (JSON enormes o archivos en base64)
FUERA_DEL_PANEL = {"exportar_proyecto", "importar_proyecto", "subir_asset"}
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


@panel.post("")
async def asistente_panel(request: Request, usuario=Depends(usuario_actual)):
    """Una vuelta: llama a Claude y, si pide herramientas, las ejecuta. Devuelve la respuesta y los resultados (el navegador los añade
    a la conversación y vuelve a llamar mientras stop_reason sea tool_use)."""
    if not config.ASISTENTE_ACTIVO:
        raise HTTPException(503, {"error": "El asistente no está configurado en este servidor (falta ANTHROPIC_API_KEY).", "code": "unavailable"})
    return await _turno(request, usuario, "panel")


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


async def _disenar(pedido: str, piezas: list | None, nombre: str, seleccion: list) -> dict:
    texto = "Pedido: " + pedido
    if piezas:
        texto = ("Modelo actual «%s» (%d piezas):\n%s\n\n" % (nombre or "Modelo", len(piezas), json.dumps(piezas, ensure_ascii=False, separators=(",", ":")))
                 + ("Piezas seleccionadas (índices desde 0): %s\n\n" % seleccion if seleccion else "") + texto)
    mensajes = [{"role": "user", "content": texto}]
    for intento in range(2):
        r = await _llamar_claude(SISTEMA_PIEZAS, [HERRAMIENTA_PIEZAS], mensajes)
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
    _limitar(str(usuario["id"]))
    return _con_latidos(_disenar(pedido, piezas, str(cuerpo.get("nombre") or "")[:80], seleccion))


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
- No puedes guardar: dile que pulse Guardar cuando le guste, o Deshacer si no.
- Responde en el idioma del usuario (normalmente español), breve y claro."""

HERRAMIENTAS_CREADOR = [
    {"name": "ver_modelo", "description": "El modelo abierto: nombre, piezas (en orden) e índices de las seleccionadas.",
     "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "definir_modelo", "description": "Sustituye el modelo abierto por este (todas las piezas). El usuario puede deshacerlo.",
     "input_schema": {"type": "object", "properties": {k: v for k, v in HERRAMIENTA_PIEZAS["input_schema"]["properties"].items() if k != "mensaje"},
                      "required": ["piezas"], "additionalProperties": False}},
]


@panel.post("/creador")
async def asistente_creador(request: Request, usuario=Depends(usuario_actual)):
    if not config.ASISTENTE_ACTIVO:
        raise HTTPException(503, {"error": "La IA no está configurada en este servidor (falta ANTHROPIC_API_KEY).", "code": "unavailable"})
    return await _turno(request, usuario, "creador")
