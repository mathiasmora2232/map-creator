"""Configuración por variables de entorno (ver .env.example en la raíz)."""
import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def _bool(nombre, defecto):
    return os.environ.get(nombre, str(defecto)).strip().lower() in ("1", "true", "si", "sí", "yes", "on")


DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://mapcreator:mapcreator@localhost:5432/mapcreator")
DIR_EDITOR = Path(os.environ.get("OO_DIR_EDITOR", RAIZ / "editor"))
DIR_SITIO = Path(os.environ.get("OO_DIR_SITIO", RAIZ / "sitio"))
DIR_ARCHIVOS = Path(os.environ.get("OO_DIR_ARCHIVOS", RAIZ / ".datos" / "archivos"))
DIR_MIGRACIONES = Path(__file__).resolve().parents[1] / "migraciones"

COOKIE_SESION = "mc_sesion"                                # la de antes (solo para borrarla)
COOKIE_ACCESO = "mc_acceso"                                # token de acceso
COOKIE_RENOVAR = "mc_renovar"                              # token de renovación (rota en cada uso)
COOKIE_SEGURA = _bool("OO_COOKIE_SEGURA", False)          # True detrás de HTTPS
# Sesiones (seguridad.py): el acceso dura 15 h; la sesión cae tras 2 h sin uso (7 días con «Mantener sesión»). Decimales para las pruebas.
ACCESO_HORAS = float(os.environ.get("OO_ACCESO_HORAS", "15"))
INACTIVIDAD_HORAS = float(os.environ.get("OO_INACTIVIDAD_HORAS", "2"))
MANTENER_DIAS = float(os.environ.get("OO_MANTENER_DIAS", "7"))
GRACIA_RENOVAR_S = float(os.environ.get("OO_GRACIA_RENOVAR_S", "30"))   # peticiones a la vez con la misma renovación: no es robo
REGISTRO_ABIERTO = _bool("OO_REGISTRO_ABIERTO", True)
MAX_SUBIDA_MB = int(os.environ.get("OO_MAX_SUBIDA_MB", "50"))
MAX_DOC_MB = int(os.environ.get("OO_MAX_DOC_MB", "8"))       # un documento (p. ej. el mapa de alturas del terreno)
MAX_PROYECTOS = int(os.environ.get("OO_MAX_PROYECTOS", "50"))  # por usuario
# Correos de administradores, separados por comas. Si está vacío, el usuario más antiguo es el administrador.
ADMINS = {e.strip().lower() for e in os.environ.get("OO_ADMINS", "").split(",") if e.strip()}

# ── Correo (SMTP). Sin SMTP_HOST el envío queda desactivado: no se piden códigos y las cuentas nuevas quedan verificadas. ──
# En producción las inyecta el panel desde la bóveda (grupo map-creator-app → comun). Nunca en el código ni en el repo.
def _sin_comillas(nombre, defecto=""):
    """Algunos .env llegan con el valor entre comillas («"Nombre <a@b.c>"») según quién los lea: se quitan."""
    v = os.environ.get(nombre, defecto).strip()
    return v[1:-1] if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'" else v


SMTP_HOST = _sin_comillas("SMTP_HOST")
SMTP_PORT = int(_sin_comillas("SMTP_PORT", "587") or 587)
SMTP_USER = _sin_comillas("SMTP_USER")
SMTP_PASS = _sin_comillas("SMTP_PASS")
SMTP_FROM = _sin_comillas("SMTP_FROM") or SMTP_USER
# Solo para pruebas: escribe cada correo como JSON en esta carpeta en vez de enviarlo (y cuenta como correo activo).
CORREO_ARCHIVO = os.environ.get("OO_CORREO_ARCHIVO", "").strip()
CORREO_ACTIVO = bool(SMTP_HOST or CORREO_ARCHIVO)
# Dirección pública para los enlaces de los correos (p. ej. https://map-creator.stellarcodestudio.com). Si falta, se deduce de la
# cabecera Host de la petición.
URL_PUBLICA = os.environ.get("OO_URL_PUBLICA", "").strip().rstrip("/")
# Cabecera con la IP real del visitante cuando hay un proxy delante (p. ej. cf-connecting-ip con Cloudflare). Vacía: la IP de la
# conexión. Solo se usa para limitar intentos.
IP_CABECERA = os.environ.get("OO_IP_CABECERA", "").strip().lower()

# ── Asistente (bot del editor con Claude). Sin ANTHROPIC_API_KEY queda desactivado. En producción la inyecta el panel desde la bóveda
#    (grupo map-creator-app), como el SMTP: nunca en el código ni en el repo. ──
# Se acepta también CLAUDE_API (el nombre que tiene en el grupo «comun» de la bóveda).
ANTHROPIC_API_KEY = _sin_comillas("ANTHROPIC_API_KEY") or _sin_comillas("CLAUDE_API")
ASISTENTE_ACTIVO = bool(ANTHROPIC_API_KEY)
ASISTENTE_MODELO = os.environ.get("OO_ASISTENTE_MODELO", "claude-opus-5-5").strip() or "claude-opus-5-5"
ASISTENTE_ESFUERZO = os.environ.get("OO_ASISTENTE_ESFUERZO", "medium").strip() or "medium"   # low | medium | high | xhigh | max
ASISTENTE_LIMITE_HORA = int(os.environ.get("OO_ASISTENTE_LIMITE_HORA", "120"))               # llamadas por usuario y hora (0 = sin límite)
ASISTENTE_LIMITE_DIA = int(os.environ.get("OO_ASISTENTE_LIMITE_DIA", "0"))                    # llamadas por usuario y día (0 = sin límite)
ASISTENTE_TOPE_MES = float(os.environ.get("OO_ASISTENTE_TOPE_MES", "0"))                      # US$ por usuario y mes (0 = sin tope)
ASISTENTE_TOKENS_MES = int(os.environ.get("OO_ASISTENTE_TOKENS_MES", "0"))                    # tokens por usuario y mes (0 = sin tope)
# Encargos (el trabajo de cada mensaje corre en el servidor: rutas/encargos.py)
ASISTENTE_TOPE_PASOS = int(os.environ.get("OO_ASISTENTE_TOPE_PASOS", "40"))                  # llamadas a Claude por encargo
ASISTENTE_TOPE_GASTO = float(os.environ.get("OO_ASISTENTE_TOPE_GASTO", "3"))                 # dólares estimados por encargo
ASISTENTE_CANDADO = int(os.environ.get("OO_ASISTENTE_CANDADO", "60"))                        # s: si el trabajador no lo renueva, otro lo retoma
ASISTENTE_PLAZO_NAVEGADOR = int(os.environ.get("OO_ASISTENTE_PLAZO_NAVEGADOR", "90"))        # s: pestaña que tomó herramientas y no responde
# Precio por millón de tokens (entrada, salida, lectura de caché) para estimar el gasto. Escribir en caché = 1,25 × entrada.
PRECIOS_MODELO = {"claude-opus-5-5": (4, 20, 0.2), "claude-sonnet-5-5": (2, 10, 0.1), "claude-fable-5-2": (8, 40, 0.2)}

# ── Biblioteca y MCP ──
# Carpeta con los assets del sistema (.glb + .json opcional): se cargan al arrancar como públicos. Añade archivos y reinicia.
DIR_BIBLIOTECA = Path(os.environ.get("OO_DIR_BIBLIOTECA", RAIZ / "api" / "biblioteca"))
MAX_TOKENS_USUARIO = int(os.environ.get("OO_MAX_TOKENS", "20"))
# ── MCP de administración (/mcp/admin, docs/mcp/ADMIN.md) ──
MCP_ADMIN_LIMITE_MIN = int(os.environ.get("OO_MCP_ADMIN_LIMITE_MIN", "120"))    # peticiones por minuto y token (editable en caliente)
TOKEN_ADMIN_DIAS_MAX = 30                                                       # vencimiento obligatorio de los tokens de desarrollo
# Carpeta con los respaldos de la base (pg_dump del despliegue), si está montada en el contenedor: estado_servidor los lista.
DIR_RESPALDOS = os.environ.get("OO_DIR_RESPALDOS", "").strip()
