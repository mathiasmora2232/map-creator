"""Errores recientes del servidor para el MCP de administración (ver_errores_recientes): los últimos registros de nivel ERROR o más de
este proceso, en memoria (se pierden al reiniciar; cada proceso tiene los suyos). Solo la primera línea del mensaje, recortada, y el
tipo de la excepción: nunca el traceback entero ni variables (podrían llevar datos)."""
import collections
import logging
import re
from datetime import datetime, timezone

MAX = 200
_ultimos: collections.deque = collections.deque(maxlen=MAX)
_RE_SECRETO = re.compile(r"(mc[a-z]*_[A-Za-z0-9_\-]{8,}|sk-[A-Za-z0-9_\-]{8,}|Bearer\s+\S+|password=\S+|://[^/\s:]+:[^@\s]+@)", re.I)


def limpiar(t: str) -> str:
    return _RE_SECRETO.sub("[oculto]", t)


class Recolector(logging.Handler):
    def emit(self, r: logging.LogRecord) -> None:
        try:
            msg = r.getMessage().splitlines()[0][:300] if r.getMessage() else ""
            exc = r.exc_info[0].__name__ if r.exc_info and r.exc_info[0] else None
            _ultimos.append({"fecha": datetime.fromtimestamp(r.created, timezone.utc).isoformat(), "nivel": r.levelname, "origen": r.name,
                             "mensaje": limpiar(msg), **({"excepcion": exc} if exc else {})})
        except Exception:  # noqa: BLE001 — recoger errores nunca puede romper nada
            pass


_instalado = False


def instalar() -> None:
    global _instalado
    if not _instalado:
        h = Recolector(level=logging.ERROR)
        logging.getLogger().addHandler(h)
        for nombre in ("uvicorn.error", "uvicorn"):
            logging.getLogger(nombre).addHandler(h)
        _instalado = True


def recientes(n: int = 50) -> list[dict]:
    return list(_ultimos)[-n:][::-1]
