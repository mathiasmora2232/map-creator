"""Imita POST /v1/messages para probar el asistente sin gastar (nunca llama a la API real). Escucha en 127.0.0.1:18080.

    python falso_claude.py        y la app con ANTHROPIC_BASE_URL=http://127.0.0.1:18080 ANTHROPIC_API_KEY=sk-falso

Lo que hace depende del último mensaje: «crea …» → crear_proyecto y al final enlaza su `editor`; «coloca <proyecto>» → coloca una silla flotando y dos coches metidos (para el revisor); «editor …» → pide estado_mapa (la ejecuta
el editor); «modelo …» → definir_modelo (la ejecuta el creador); «falla» → error 400; «lento» → tarda 3 s; lo demás → repite el texto y dice cuántos mensajes recibió. GET / devuelve la última petición.
"""
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ultima = {}


def texto(t):
    return [{"type": "thinking", "thinking": "", "signature": "firma"}, {"type": "text", "text": t}], "end_turn"


def responder(c):
    ms = c["messages"]
    u = ms[-1]["content"]
    bloques = [{"type": "text", "text": u}] if isinstance(u, str) else u
    res = [b for b in bloques if b["type"] == "tool_result"]
    dice = " ".join(b["text"] for b in bloques if b["type"] == "text" and not b["text"].startswith("<contexto>")).lower()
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
        time.sleep(3)
    if res and not dice:
        try:
            ed = json.loads(res[0]["content"]).get("editor")
        except ValueError:
            ed = None
        return texto("Listo: [Abrir](%s)" % ed if ed else "Hecho.")
    if "coloca " in dice:
        pid = dice.split("coloca ")[1].split()[0]
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "colocar_objetos", "input": {"proyecto": pid, "objetos": [
            {"tipo": "silla", "x": 0, "z": 0, "y": 2, "nombre": "Silla volante"}, {"tipo": "sedan", "x": 8, "z": 0}, {"tipo": "sedan", "x": 9, "z": 0}]}}], "tool_use"
    if "crea " in dice:
        return [{"type": "tool_use", "id": "tu_%d" % len(ms), "name": "crear_proyecto", "input": {"nombre": "Parque falso", "ancho": 60, "largo": 40}}], "tool_use"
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
        ultima.clear()
        ultima.update(system=c.get("system"), messages=c["messages"])
        r = responder(c)
        if r is None:
            return self._json(400, {"type": "error", "error": {"type": "invalid_request_error", "message": "petición rechazada"}})
        self._json(200, {"id": "msg_falso", "type": "message", "role": "assistant", "model": "claude-opus-5-5", "content": r[0],
                         "stop_reason": r[1], "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18080), H).serve_forever()
