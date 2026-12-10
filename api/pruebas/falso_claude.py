"""Imita POST /v1/messages para probar el asistente sin gastar (nunca llama a la API real). Escucha en 127.0.0.1:18080.

    python falso_claude.py        y la app con ANTHROPIC_BASE_URL=http://127.0.0.1:18080 ANTHROPIC_API_KEY=sk-falso

Lo que hace depende del último mensaje: «crea …» → crear_mapa y al final enlaza su `editor`; «coloca <proyecto>» → coloca una silla flotando y dos coches metidos (para el revisor); «editor …» → pide estado_mapa (la ejecuta
el editor); «modelo …» → definir_modelo (la ejecuta el creador); «construye y mueve» → construir y después editar_objetos (vista en vivo del editor); «falla» → error 400; «lento [s]» → tarda 3 s (o los que diga); lo demás → repite el texto y dice cuántos mensajes recibió. GET / devuelve la última petición.

Firmas de los bloques thinking, como la API real: cada firma queda atada al modelo y a lo que había antes del bloque (system, tools y mensajes).
Si al reenviar ya no coincide, responde el mismo 400 que la API («bound to a different conversation»), salvo que la petición lleve la
cabecera thinking-binding-controls-2026-08-01 y thinking.block_binding.prefix_mismatch_behavior = "drop_block": entonces quita el bloque y
lo apunta en input_transformations. POST /_cambiar_firmas cambia la clave: imita un despliegue que cambió las herramientas.
POST /_rechazar_thinking: la próxima petición con bloques thinking da 400 igual (imita un cambio de modelo que no los acepta).
"""
import hashlib
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ultima = {}
clave = ["k0"]
rechazar = [False]   # POST /_rechazar_thinking: la próxima petición con thinking da 400 aunque pida drop_block (p. ej. otro modelo)
CABECERA = "thinking-binding-controls-2026-08-01"


def firma(c, n):
    previo = json.dumps([c.get("model"), c.get("system"), c.get("tools"), c["messages"][:n]], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256((clave[0] + previo).encode()).hexdigest()[:32]


def revisar_firmas(c, betas):
    """Devuelve (mensaje de error | None, transformaciones). Quita en su sitio los bloques que no valen si se pidió drop_block."""
    tirar = ((c.get("thinking") or {}).get("block_binding") or {}).get("prefix_mismatch_behavior") == "drop_block" and CABECERA in betas
    cambios = []
    if rechazar[0] and any(b.get("type") == "thinking" for m in c["messages"] if isinstance(m["content"], list) for b in m["content"]):
        rechazar[0] = False
        return "messages.1.content.0: Invalid `signature` in `thinking` block. The block was produced by a model that cannot be read here.", []
    for i, m in enumerate(c["messages"]):
        if m["role"] != "assistant" or not isinstance(m["content"], list):
            continue
        quedan = []
        for j, b in enumerate(m["content"]):
            if b.get("type") == "thinking" and b.get("signature") != firma(c, i):
                if not tirar:
                    return ("messages.%d.content.%d: Invalid `signature` in `thinking` block. The block is bound to a different conversation. "
                            "Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\"." % (i, j)), []
                cambios.append({"type": "thinking_dropped", "path": "messages.%d.content.%d" % (i, j), "reason": "prefix_binding_mismatch"})
                continue
            quedan.append(b)
        m["content"] = quedan
    return None, cambios


def texto(t):
    return [{"type": "thinking", "thinking": "", "signature": "firma"}, {"type": "text", "text": t}], "end_turn"


ultimo_proyecto = [""]


def siguientes(t, ms):
    return [{"type": "thinking", "thinking": "", "signature": "firma"}, {"type": "text", "text": t},
            {"type": "tool_use", "id": "tu_%d" % len(ms), "name": "proponer_mejoras", "input": {"tipo": "siguientes", "mejoras": [
                {"titulo": "Añadir árboles alrededor", "por_que": "da sombra"}, {"titulo": "Poner un camino de piedra", "por_que": "une la plaza"}]}}], "tool_use"


def responder(c):
    ms = c["messages"]
    u = ms[-1]["content"]
    bloques = [{"type": "text", "text": u}] if isinstance(u, str) else u
    res = [b for b in bloques if b["type"] == "tool_result"]
    # solo el último texto: si quedó uno sin respuesta (p. ej. tras un error), el servidor manda los dos juntos
    dice = ([b["text"] for b in bloques if b["type"] == "text" and not b["text"].startswith("<contexto>")] or [""])[-1].lower()
    # como la API real: cada tool_use necesita su tool_result en el mensaje siguiente
    for i, m in enumerate(ms):
        usos = {b["id"] for b in m["content"] if b["type"] == "tool_use"} if m["role"] == "assistant" else set()
        sig = ms[i + 1]["content"] if i + 1 < len(ms) else []
        hay = {b["tool_use_id"] for b in sig if isinstance(b, dict) and b["type"] == "tool_result"}
        if usos - hay:
            return None
    if "falla" in dice:
        return None
    if "lento" in dice:
        palabras = dice.split("lento", 1)[1].split()
        time.sleep(float(palabras[0]) if palabras and palabras[0].replace(".", "").isdigit() else 3)
    # adjuntos: dice cuántas imágenes y documentos le llegaron, de qué tipo y cuánto pesan (para comprobar que llegan bien)
    imgs = [b for b in bloques if b.get("type") == "image"]
    docs = [b for b in bloques if b.get("type") == "document"]
    if (imgs or docs) and not res:
        notas = " ".join(b["text"] for b in bloques if b.get("type") == "text" and b["text"].startswith("<adjunto>"))
        return texto("Veo %d imagen(es) %s y %d documento(s) %s. %s" % (
            len(imgs), [b["source"]["media_type"] + ":%d" % len(b["source"]["data"]) for b in imgs],
            len(docs), [b.get("title") for b in docs], notas))
    # «Proponer mejoras»: analizar → proponer (y esperar) → aplicar lo elegido → 2 o 3 ideas para seguir
    nombres = {t.get("name") for t in c.get("tools") or []}
    r0txt = res[0].get("content") if res and isinstance(res[0].get("content"), str) else ""
    if res and "zonas_vacias" in r0txt:
        prop = {"tipo": "mejoras", "titulo": "Mejoras para el mapa", "mejoras": [
            {"titulo": "Poner una banca en la plaza", "categoria": "detalles", "prioridad": "alta", "por_que": "la plaza está vacía",
             "como": "una banca en el centro", "zona": {"x": 0, "z": 0, "radio": 3}},
            {"titulo": "Añadir farolas", "categoria": "iluminacion", "prioridad": "media", "por_que": "no hay luces", "como": "4 farolas"},
            {"titulo": "Quitar objetos repetidos", "categoria": "rendimiento", "prioridad": "baja", "por_que": "sobran", "como": "borrar 2"}]}
        if "ver_mapa" in nombres:
            prop["proyecto"] = json.loads(r0txt).get("_proyecto", "") or ultimo_proyecto[0]
        return [{"type": "text", "text": "Revisé el mapa. Elige qué mejoras aplico:"},
                {"type": "tool_use", "id": "tu_%d" % len(ms), "name": "proponer_mejoras", "input": prop}], "tool_use"
    if res and "eligió aplicar" in r0txt:
        if "estado_mapa" in nombres:      # editor: lo aplica de verdad (para probar deshacer)
            return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "colocar_objetos", "input": {"objetos": [{"tipo": "banca", "x": 0, "z": 0, "nombre": "Banca mejora"}]}}], "tool_use"
        return siguientes("Apliqué lo elegido: " + r0txt.split("orden: ", 1)[-1].split(".", 1)[0] + ".", ms)
    if res and "no eligió ninguna" in r0txt:
        return texto("De acuerdo: no cambio nada.")
    if res and not dice and any(b.get("type") == "tool_use" and b.get("name") == "colocar_objetos" and (b.get("input") or {}).get("objetos", [{}])[0].get("nombre") == "Banca mejora"
                                for b in ms[-2]["content"] if isinstance(b, dict)):
        return siguientes("Puse la banca en la plaza.", ms)
    if "mejora este" in dice and "analizar_mapa" in nombres:
        if "ver_mapa" in nombres:
            ultimo_proyecto[0] = dice.split("mejora este mapa", 1)[-1].strip().split()[0] if dice.split("mejora este mapa", 1)[-1].strip() else ""
            return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "analizar_mapa", "input": {"mapa": ultimo_proyecto[0]}}], "tool_use"
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "analizar_mapa", "input": {}}], "tool_use"
    if res and not dice:
        # vista en vivo: tras construir, mueve la primera pared (dos pasos en un encargo)
        try:
            r0 = json.loads(res[0]["content"])
        except ValueError:
            r0 = {}
        if isinstance(r0, dict) and r0.get("creados") and r0.get("ids"):
            return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "editar_objetos", "input": {"cambios": [
                {"id": r0["ids"][0], "x": 1.5}]}}], "tool_use"
        try:
            ed = json.loads(res[0]["content"]).get("editor")
        except ValueError:
            ed = None
        return texto("Listo: [Abrir](%s)" % ed if ed else "Hecho.")
    if "construye y mueve" in dice:
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "construir", "input": {"paredes": [
            {"x1": 0, "z1": 0, "x2": 4, "z2": 0, "nombre": "Norte"}, {"x1": 4, "z1": 0, "x2": 4, "z2": 3, "nombre": "Este"}],
            "pisos": [{"x": 2, "z": 1.5, "ancho": 4, "fondo": 3}]}}], "tool_use"
    if "coloca " in dice:
        pid = dice.split("coloca ")[1].split()[0]
        panel = "colocar_asset" in nombres      # panel: herramientas del MCP; editor: las suyas
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "colocar_asset" if panel else "colocar_objetos", "input": {"mapa" if panel else "proyecto": pid, "objetos": [
            {"tipo": "silla", "x": 0, "z": 0, "y": 2, "nombre": "Silla volante"}, {"tipo": "sedan", "x": 8, "z": 0}, {"tipo": "sedan", "x": 9, "z": 0}]}}], "tool_use"
    if "crea " in dice:
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "crear_mapa", "input": {"nombre": "Parque falso", "ancho": 60, "largo": 40}}], "tool_use"
    if "modelo " in dice:
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "definir_modelo", "input": {"nombre": "Buzón", "piezas": [
            {"forma": "caja", "centro": [0, 0.5, 0], "tamano": [1, 1, 1], "color": "#c0392b"}]}}], "tool_use"
    if "editor " in dice:
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "estado_mapa", "input": {"z": 1, "a": 2}}], "tool_use"
    return texto("Eco (%d): %s" % (len(ms), dice[:80]))


class H(BaseHTTPRequestHandler):
    def _json(self, st, d):
        b = json.dumps(d).encode()
        self.send_response(st)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        self._json(200, ultima)

    def do_POST(self):
        c = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if self.path == "/_rechazar_thinking":
            rechazar[0] = True
            return self._json(200, {"ok": True})
        if self.path == "/_cambiar_firmas":
            clave[0] = "k%d" % (int(clave[0][1:]) + 1)
            return self._json(200, {"clave": clave[0]})
        betas = self.headers.get("anthropic-beta", "")
        ultima.clear()
        ultima.update(model=c.get("model"), system=c.get("system"), messages=json.loads(json.dumps(c["messages"])), thinking=c.get("thinking"), betas=betas, herramientas=[t.get("name") for t in c.get("tools") or []])
        error, cambios = revisar_firmas(c, betas)
        ultima["descartados"] = cambios
        if error:
            return self._json(400, {"type": "error", "error": {"type": "invalid_request_error", "message": error}})
        r = responder(c)
        if r is None:
            return self._json(400, {"type": "error", "error": {"type": "invalid_request_error", "message": "petición rechazada"}})
        for b in r[0]:
            if b.get("type") == "thinking":
                b["signature"] = firma(c, len(c["messages"]))
        cuerpo = {"id": "msg_falso", "type": "message", "role": "assistant", "model": c.get("model"), "content": r[0],
                  "stop_reason": r[1], "stop_sequence": None, "usage": {"input_tokens": 1000, "output_tokens": 100}}
        if CABECERA in betas:
            cuerpo["input_transformations"] = cambios
        self._json(200, cuerpo)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18080), H).serve_forever()
