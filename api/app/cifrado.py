"""Cifrado simétrico con una clave del servidor (AES-256-GCM), para guardar secretos que hay que poder volver a mostrar: hoy, el token
de los enlaces de invitación (el SHA-256 sigue siendo lo que se busca; esto solo sirve para enseñar el enlace otra vez).

La clave sale de `OO_CLAVE_SERVIDOR` (32 bytes en base64 urlsafe) o, si no está, de `<OO_DIR_ARCHIVOS>/.clave_servidor`, que se crea sola
la primera vez (permisos 600). Todos los procesos ven esa carpeta (como los adjuntos), así que todos usan la misma clave. Si la clave se
pierde, lo cifrado deja de leerse (`descifrar` devuelve None) y no se rompe nada más: los enlaces siguen funcionando, solo no se pueden
volver a ver.
"""
import base64
import os
import secrets
import time

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import config

_clave: bytes | None = None


def _leer_o_crear(ruta) -> bytes:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    try:
        fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)   # solo uno la crea aunque arranquen varios procesos a la vez
    except FileExistsError:
        pass
    else:
        with os.fdopen(fd, "w") as f:
            f.write(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())
    for _ in range(50):                                                  # otro proceso puede estar escribiéndola justo ahora
        texto = ruta.read_text().strip()
        if texto:
            return base64.urlsafe_b64decode(texto)
        time.sleep(0.02)
    raise RuntimeError(f"La clave del servidor en {ruta} está vacía.")


def clave() -> bytes:
    global _clave
    if _clave is None:
        env = os.environ.get("OO_CLAVE_SERVIDOR", "").strip()
        k = base64.urlsafe_b64decode(env + "=" * (-len(env) % 4)) if env else _leer_o_crear(config.DIR_ARCHIVOS / ".clave_servidor")
        if len(k) != 32:
            raise RuntimeError("OO_CLAVE_SERVIDOR tiene que ser de 32 bytes en base64.")
        _clave = k
    return _clave


def cifrar(texto: str, para: str) -> bytes:
    """`para` ata el cifrado a su uso (no se puede pegar un token cifrado para otra cosa)."""
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(clave()).encrypt(nonce, texto.encode(), para.encode())


def descifrar(dato: bytes | None, para: str) -> str | None:
    if not dato or len(dato) < 13:
        return None
    try:
        return AESGCM(clave()).decrypt(bytes(dato[:12]), bytes(dato[12:]), para.encode()).decode()
    except Exception:  # clave cambiada o dato dañado: no se puede mostrar, nada más
        return None
