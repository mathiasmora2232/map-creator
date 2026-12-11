"""Permisos de la plataforma por persona: rol (admin, editor, lector) y nivel por sección, que decide el administrador.

Cada sección tiene niveles ordenados: ninguno < ver < editar (crear y cambiar lo suyo) < publicar. Sin dato propio vale el del rol.
Las reglas de qué ruta pide qué nivel están aquí juntas (`REGLAS`) y las aplica el middleware de `main.py` a todo; en el MCP solo ve la
sección «mcp»: cada herramienta declara lo suyo en `mcp_servidor.PERMISOS_HERRAMIENTAS`.
Lo que se hace en la plataforma (crear o borrar mapas, publicar, tokens, exportar…) se apunta en `auditoria` (`EVENTOS`).
"""
import json
import re

from fastapi import HTTPException

NIVELES = ("ninguno", "ver", "editar", "publicar")

# sección → (nombre visible, niveles que admite)
SECCIONES = {
    "mapas": ("Mapas", ("ver", "editar")),
    "biblioteca": ("Biblioteca", ("ninguno", "ver", "editar", "publicar")),
    "assets": ("Mis assets", ("ninguno", "ver", "editar", "publicar")),
    "piezas": ("Piezas", ("ninguno", "ver", "editar", "publicar")),
    "juegos": ("Juegos", ("ninguno", "ver", "editar", "publicar")),
    "personajes": ("Personajes", ("ninguno", "ver", "editar", "publicar")),
    "exportar": ("Exportar e importar", ("ninguno", "editar")),
    "mcp": ("MCP y tokens API", ("ninguno", "editar")),
    "asistente": ("Asistente (IA)", ("ninguno", "editar")),
}
ROLES = ("admin", "editor", "lector")
_TODO = {s: niv[-1] for s, (_, niv) in SECCIONES.items()}
POR_ROL = {
    "admin": dict(_TODO),
    "editor": dict(_TODO),                                  # como hasta ahora: todo
    "lector": {"mapas": "ver", "biblioteca": "ver", "assets": "ver", "piezas": "ver", "juegos": "ver", "personajes": "ver",
               "exportar": "ninguno", "mcp": "ninguno", "asistente": "ninguno"},
}


def _propios(usuario) -> dict:
    p = usuario["permisos"] if usuario is not None and "permisos" in usuario.keys() else None
    if isinstance(p, str):
        try:
            p = json.loads(p)
        except ValueError:
            p = None
    return p if isinstance(p, dict) else {}


def rol_de(usuario) -> str:
    r = usuario["rol"] if usuario is not None and "rol" in usuario.keys() else None
    return r if r in ROLES else ("admin" if usuario is not None and usuario["es_admin"] else "editor")


def nivel(usuario, seccion: str) -> str:
    rol = rol_de(usuario)
    if rol == "admin":
        return _TODO[seccion]
    admite = SECCIONES[seccion][1]
    n = _propios(usuario).get(seccion) or POR_ROL[rol][seccion]
    if n not in admite:  # un nivel que la sección no tiene: el más alto que no lo pase
        n = max((x for x in admite if NIVELES.index(x) <= NIVELES.index(n)), key=NIVELES.index, default=admite[0])
    return n


def todos(usuario) -> dict:
    return {s: nivel(usuario, s) for s in SECCIONES}


def puede(usuario, seccion: str, minimo: str) -> bool:
    return NIVELES.index(nivel(usuario, seccion)) >= NIVELES.index(minimo)


_TEXTO = {"ver": "ver", "editar": "crear o cambiar cosas en", "publicar": "publicar en"}


def denegado(seccion: str, minimo: str) -> HTTPException:
    return HTTPException(403, {"error": f"No tienes permiso para {_TEXTO.get(minimo, 'usar')} «{SECCIONES[seccion][0]}». Lo decide el administrador.",
                               "code": "permiso_denegado", "seccion": seccion, "nivel": minimo})


def exigir(usuario, seccion: str, minimo: str) -> None:
    if not puede(usuario, seccion, minimo):
        raise denegado(seccion, minimo)


def limpiar(permisos: dict | None) -> dict:
    """Solo secciones y niveles válidos; None o '' quita el dato propio (vuelve al del rol)."""
    out = {}
    for s, n in (permisos or {}).items():
        if s in SECCIONES and n in SECCIONES[s][1]:
            out[s] = n
    return out


# ───────────── reglas: (métodos, ruta, sección, nivel). La primera que encaja manda. ─────────────
_L, _E = ("GET", "HEAD"), ("POST", "PUT", "PATCH", "DELETE")
_R = [
    # «Pedir acceso» desde la portada: pública (sin sesión), con su propio tope por correo y por IP
    (_E, r"/api/acceso", None, None),
    # libres: lo que hace falta para ver un mapa que usa assets o texturas (archivo, miniatura, ficha) y el análisis del editor
    (_L, r"/api/biblioteca/(assets/[^/]+(/archivo)?|texturas/.*|opciones)", None, None),
    (_E, r"/api/proyectos/[^/]+/espacio", None, None),
    # biblioteca (lo publicado por todos) y Mis assets (lo propio)
    (_L, r"/api/biblioteca/assets", ("biblioteca", "assets"), "ver"),            # la lista sirve a las dos vistas
    (_L, r"/api/biblioteca/(mapas|reportes)(/.*)?", "biblioteca", "ver"),
    (_L, r"/api/biblioteca/.*", "assets", "ver"),
    (_E, r"/api/biblioteca/assets/[^/]+/(publicar|despublicar)", "assets", "publicar"),
    (_E, r"/api/biblioteca/catalogo(/.*)?", "biblioteca", "editar"),
    (_E, r"/api/biblioteca/reportes", "biblioteca", "ver"),
    (_E, r"/api/biblioteca/assets/[^/]+/a-proyecto", "mapas", "editar"),
    (_E, r"/api/biblioteca/.*", "assets", "editar"),
    (_E, r"/api/proyectos/[^/]+/publicar", "biblioteca", "publicar"),           # mapa como plantilla
    (_E, r"/api/plantillas/.*", "biblioteca", "publicar"),
    # piezas reutilizables (el GLB de una pieza de modelo lo carga cualquiera que vea un mapa que la usa, como el archivo de un asset)
    (_L, r"/api/piezas/[^/]+/glb", None, None),
    (_L, r"/api/piezas(/.*)?", "piezas", "ver"),
    (_E, r"/api/piezas/[^/]+/publicar", "piezas", "publicar"),
    (_E, r"/api/piezas/[^/]+/a-proyecto", "mapas", "editar"),
    (_E, r"/api/piezas/[^/]+/usada", "piezas", "ver"),
    (_E, r"/api/piezas(/.*)?", "piezas", "editar"),
    # exportar e importar (el editor exporta en el navegador: también se oculta allí)
    (_L, r"/api/proyectos/[^/]+/exportar", "exportar", "editar"),
    (_E, r"/api/proyectos/importar", "exportar", "editar"),
    (_L, r"/api/juegos/[^/]+/exportar", "exportar", "editar"),                # el juego entero (lo arma el navegador)
    # MCP y tokens de acceso personal
    (_E + _L, r"/mcp(/.*)?", "mcp", "editar"),
    (_E + _L, r"/api/cuenta/tokens(/.*)?", "mcp", "editar"),
    (_E + _L, r"/api/cuenta/conexiones(/.*)?", "mcp", "editar"),
    # asistente (los límites de llamadas y gasto los mira asistente.py al llamar a Claude)
    (_E, r"/api/proyectos/[^/]+/asistente", "asistente", "editar"),
    (_E, r"/api/asistente(/.*)?", "asistente", "editar"),
    # mapas: crear, cambiar, borrar, compartir y todo lo que escribe el editor
    (_E, r"/api/proyectos(/.*)?", "mapas", "editar"),
    (_E, r"/api/(db|fotos|assets)(/.*)?", "mapas", "editar"),
    # carpetas sueltas (agrupan mapas, assets y conversaciones); si la carpeta es un juego, app/juegos.py pide además «Juegos»
    (_E, r"/api/carpetas(/.*)?", ("mapas", "assets", "asistente"), "editar"),
    (_L, r"/api/carpetas(/.*)?", "mapas", "ver"),
    # juegos (un juego es una carpeta con niveles) y personajes (cuando existan sus rutas)
    (_E, r"/api/juegos(/.*)?", "juegos", "editar"),
    (_L, r"/api/juegos(/.*)?", "juegos", "ver"),
    (_E, r"/api/personajes/[^/]+/(publicar|despublicar)", "personajes", "publicar"),
    (_E, r"/api/personajes/[^/]+/a-proyecto", "mapas", "editar"),               # y personajes:ver (lo mira la ruta)
    (_E, r"/api/personajes/limpiar", "personajes", "ver"),
    (_E, r"/api/personajes(/.*)?", "personajes", "editar"),
    (_L, r"/api/personajes(/.*)?", "personajes", "ver"),
]
REGLAS = [(m, re.compile(p + r"/?$"), s, n) for m, p, s, n in _R]


def regla(metodo: str, ruta: str):
    """(secciones, nivel) que pide la ruta (basta con una de las secciones), o None si es libre."""
    for m, rx, s, n in REGLAS:
        if metodo in m and rx.match(ruta):
            return ((s,) if isinstance(s, str) else s, n) if s else None
    return None


def permitido(usuario, metodo: str, ruta: str):
    """None si puede; si no, la HTTPException para responder."""
    r = regla(metodo, ruta)
    if r is None or usuario is None:
        return None          # sin sesión: lo decide la ruta (401)
    secciones, n = r
    if any(puede(usuario, s, n) for s in secciones):
        return None
    return denegado(secciones[0], n)


# ───────────── lo que se apunta en el registro de la plataforma (tipo 'plataforma') ─────────────
_EV = [
    ("POST", r"/api/proyectos", "mapa_crear"),
    ("DELETE", r"/api/proyectos/[^/]+", "mapa_papelera"),
    ("POST", r"/api/proyectos/[^/]+/restaurar", "mapa_restaurar"),
    ("POST", r"/api/proyectos/[^/]+/duplicar", "mapa_duplicar"),
    ("POST", r"/api/proyectos/[^/]+/miembros", "mapa_compartir"),
    ("PATCH", r"/api/proyectos/[^/]+/miembros/[^/]+", "mapa_cambiar_acceso"),
    ("DELETE", r"/api/proyectos/[^/]+/miembros/[^/]+", "mapa_quitar_acceso"),
    ("POST", r"/api/proyectos/[^/]+/publicar", "plantilla_publicar"),
    ("DELETE", r"/api/plantillas/[^/]+", "plantilla_borrar"),
    ("POST", r"/api/biblioteca/assets/[^/]+/publicar", "asset_publicar"),
    ("POST", r"/api/biblioteca/assets/[^/]+/despublicar", "asset_despublicar"),
    ("POST", r"/api/biblioteca/(assets|modelos|modelos/glb|assets/desde-proyecto)", "asset_crear"),
    ("DELETE", r"/api/biblioteca/assets/[^/]+", "asset_borrar"),
    ("POST", r"/api/piezas", "pieza_crear"),
    ("POST", r"/api/piezas/[^/]+/copiar", "pieza_crear"),
    ("DELETE", r"/api/piezas/[^/]+", "pieza_borrar"),
    ("POST", r"/api/piezas/[^/]+/publicar", "pieza_publicar"),
    ("GET", r"/api/proyectos/[^/]+/exportar", "exportar"),
    ("POST", r"/api/proyectos/importar", "importar"),
    ("POST", r"/api/cuenta/tokens", "token_crear"),
    ("DELETE", r"/api/cuenta/tokens/[^/]+", "token_revocar"),
    ("POST", r"/api/proyectos/[^/]+/invitaciones", "mapa_invitar"),
    ("POST", r"/api/invitaciones(/.*)?", "invitacion_crear"),
    ("PATCH", r"/api/invitaciones/[^/]+", "invitacion_cambiar"),
    ("DELETE", r"/api/invitaciones/[^/]+", "invitacion_revocar"),
    ("DELETE", r"/api/cuenta", "cuenta_borrar"),
    ("POST", r"/api/personajes", "personaje_crear"),
    ("POST", r"/api/personajes/[^/]+/duplicar", "personaje_crear"),
    ("POST", r"/api/personajes/[^/]+/publicar", "personaje_publicar"),
    ("POST", r"/api/personajes/[^/]+/despublicar", "personaje_despublicar"),
    ("DELETE", r"/api/personajes/[^/]+", "personaje_borrar"),
    ("POST", r"/api/juegos", "juego_crear"),
    ("DELETE", r"/api/juegos/[^/]+", "juego_borrar"),
    ("GET", r"/api/juegos/[^/]+/exportar", "juego_exportar"),
    ("POST", r"/api/carpetas", "carpeta_crear"),
    ("DELETE", r"/api/carpetas/[^/]+", "carpeta_borrar"),
]
EVENTOS = [(m, re.compile(p + r"/?$"), e) for m, p, e in _EV]


def evento(metodo: str, ruta: str) -> str | None:
    for m, rx, e in EVENTOS:
        if m == metodo and rx.match(ruta):
            return e
    return None


# Textos para el registro del panel (los de sesión están en rutas/cuenta.py → EVENTOS_SESION)
NOMBRES_EVENTOS = {
    "fallo_reportar": "Reportó un fallo", "fallo_cambiar": "Respondió o cambió el estado de un fallo reportado",
    "acceso_pedido": "Pidió acceso desde la portada", "acceso_con_cuenta": "Pidió acceso (ya tenía cuenta)",
    "solicitud_atendida": "Marcó una solicitud de acceso como atendida", "solicitud_descartada": "Descartó una solicitud de acceso",
    "solicitud_pendiente": "Volvió a dejar pendiente una solicitud de acceso",
    "usuario_cambiar": "Cambió el usuario", "usuario_cerrar_sesiones": "Cerró sus sesiones", "usuario_borrar": "Borró la cuenta",
    "mapa_crear": "Creó un mapa", "mapa_papelera": "Mandó un mapa a la papelera", "mapa_restaurar": "Restauró un mapa",
    "mapa_duplicar": "Duplicó un mapa", "mapa_compartir": "Compartió un mapa", "mapa_cambiar_acceso": "Cambió el acceso a un mapa",
    "mapa_quitar_acceso": "Quitó el acceso a un mapa", "mapa_invitar": "Invitó a un mapa", "plantilla_publicar": "Publicó una plantilla",
    "plantilla_borrar": "Borró una plantilla", "asset_publicar": "Publicó un asset", "asset_despublicar": "Retiró un asset publicado",
    "asset_crear": "Creó un asset", "asset_borrar": "Borró un asset", "pieza_crear": "Guardó una pieza", "pieza_borrar": "Borró una pieza",
    "pieza_publicar": "Publicó o retiró una pieza", "exportar": "Exportó un mapa", "importar": "Importó un mapa",
    "token_crear": "Creó un token de acceso (MCP)", "token_revocar": "Revocó un token de acceso", "invitacion_crear": "Creó una invitación",
    "invitacion_cambiar": "Cambió una invitación", "invitacion_revocar": "Revocó una invitación",
    "cuenta_borrar": "Borró su cuenta", "token_permiso": "Cambió el permiso «Publicar» de un token o una app conectada", "personaje_crear": "Creó un personaje", "personaje_publicar": "Publicó un personaje",
    "personaje_despublicar": "Retiró un personaje publicado", "personaje_borrar": "Borró un personaje",
    "juego_crear": "Creó un juego", "juego_borrar": "Borró un juego",
    "juego_exportar": "Exportó un juego entero", "carpeta_crear": "Creó una carpeta", "carpeta_borrar": "Borró una carpeta",
    "mcp_herramienta": "Cambió algo por el MCP o el asistente",
    "mcp_admin": "Usó el MCP de administración (vía MCP admin, con el nombre del token)",
    "token_admin_crear": "Creó un token de desarrollo (MCP admin)", "token_admin_revocar": "Revocó un token de desarrollo (MCP admin)",
    "oauth_conectar": "Conectó una aplicación (OAuth)", "oauth_revocar": "Quitó una aplicación conectada (OAuth)",   # lo apunta mcp_servidor.herramienta (detalle: herramienta, via, proyecto…)
}
