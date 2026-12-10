"""Servidor MCP de Map Creator (Model Context Protocol): Claude Code, Claude Desktop, Cursor o cualquier cliente MCP manejan la plataforma
con un token de acceso personal (Cuenta → Tokens de acceso). Transporte HTTP «streamable» en /mcp, sin estado.

    claude mcp add --transport http map-creator https://<servidor>/mcp --header "Authorization: Bearer mc_…"

Las herramientas trabajan sobre los datos del servidor con los mismos permisos que la web (dueño, editor, lector). Lo que necesita el
motor 3D del navegador (calcular el terreno, exportar GLB/Unity/Godot) se deja pedido y lo hace el editor al abrir el mapa.
"""
import functools
import json
import re
from contextvars import ContextVar
from typing import Any, Literal

from fastapi import HTTPException
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations

from . import config, db, espacio, permisos, personajes as PJ, plataforma, texturas
from . import operaciones as OPS
from . import piezas as PZ
from .rutas import biblioteca as BIB
from .seguridad import auditar, exigir_rol, parsear_uuid, usuario_de_token

INSTRUCCIONES_MODELO = """crear_modelo arma un modelo 3D con piezas y lo guarda en Mis assets, siempre privado (publicar lo decide la persona);
con proyecto, lo añade también al proyecto y devuelve el tipo 'modelo:<id>' para colocar_objetos. Piezas en metros, con la base del modelo
en y = 0: cada pieza tiene forma, centro [x, y, z] (el centro de la pieza, así que una caja de alto 1 apoyada en el suelo va en y = 0.5),
tamano [ancho X, alto Y, fondo Z], giro [rx, ry, rz] en grados, y material o color #rrggbb, rugosidad, metal, opacidad, brillo (luces).
Formas (los puntos van de 0 a 1 dentro del tamaño de la pieza):
- caja, cilindro (arriba = radio de arriba / radio de abajo), cono, esfera, cupula, prisma (tejado a dos aguas, cumbrera a lo largo de Z).
  bisel (m) redondea los bordes de caja, cilindro, cono y extrusion.
- torno: perfil [[radio, y], …] de abajo arriba, girado alrededor de Y (copas, balaustres, ruedas, columnas, lámparas). Si el último punto
  repite el primero, es un aro (neumático: girar 90° en Z). radio 1 = medio tamaño.
- extrusion: perfil [[x, y], …] = contorno cerrado en orden, con el fondo en Z (soportes, cartelas, emblemas, escaleras de perfil).
- tubo: camino [[x, y, z], …] que se recorre en curva (recto=true sin curva), radio en metros (barandillas, marcos, cables, ramas, asas).
- loft: secciones [[z, ancho, y0, y1, estrecho, redondo], …] a lo largo de Z: carrocerías, cascos, fuselajes, cojines. estrecho = ancho de
  arriba / abajo (1 = igual); redondo 0 = casi rectangular, 1 = elipse.
- irregular (0–0.5) y semilla deforman esfera, cupula y torno: rocas, copas de árbol, telas.
- malla: vertices [[x, y, z], …] de −0.5 a 0.5 y poligonos [[i, j, k, l], …] (índices, antihorario visto desde fuera); simetria "x" (o "y",
  "z", "xz"…) refleja la malla en el plano 0 de la pieza. Es la forma que deja el modelado del creador (extruir, biselar, cortar en bucle):
  para cambiar una existente, conserva sus vertices y poligonos.
Para no escribir de más: repetir {"veces": n, "paso": [dx, dy, dz]} o {"veces": n, "alrededor": [x, y, z], "eje": "y", "arco": 360}, con
variacion 0–0.5 (pequeñas diferencias de tono, tamaño y giro); espejo "x", "z" o "xz" añade la copia simétrica.
material: madera, madera_oscura, madera_clara, corteza, acero, acero_pulido, cromo, hierro_forjado, aluminio, laton, cobre, oxido,
pintura_coche, pintura_mate, goma, plastico, vidrio, vidrio_tintado, agua, piedra, hormigon, ladrillo, marmol, ceramica, teja, yeso, tela,
cuero, follaje, tierra, luz (trae color, rugosidad y metal; color lo cambia).
textura (imagen de verdad sobre la pieza, con relieve): {"id": …, "escala": metros que ocupa la imagen, "giro": grados, "tinte": "#rrggbb"
que la oscurece o colorea, "brillo": 0–1}. Ids: """ + ", ".join(texturas.base()) + """ (o "u:<id>" de una que subió la persona).
En una caja, caras {"arriba"|"abajo"|"frente"|"atras"|"izquierda"|"derecha": textura} cambia solo esas caras (tablero de madera sobre
patas de metal, muro de ladrillo con remate de piedra). Úsala en superficies grandes que se vean (suelos, muros, tableros, telas, cuero);
en lo pequeño basta el material. Como mucho 8 texturas distintas por modelo.
Realismo (salvo que pidan caricatura, entonces estilo="caricatura"): medidas y proporciones reales, bordes suaves en vez de cubos, formas
curvas donde el objeto las tiene (loft y torno antes que cajas para coches, muebles torneados o plantas), detalle por capas (volumen
principal, luego juntas, marcos y molduras, luego tornillos, manijas y rejillas), colores naturales y apagados, vidrio y metal de verdad,
copias con variacion. Las piezas que se tocan se solapan un poco; nada suelto en el aire.
Interiores (coches, casas, cabinas): arma primero lo que sostiene y apoya cada pieza en algo de verdad. Un coche: piso de la cabina
(caja plana a ~0,25 m), asientos encima del piso (base del cojín sobre el piso, cojín a ~0,5 m, respaldo pegado detrás), tablero delante
justo debajo del parabrisas (de puerta a puerta, a ~0,85-1 m), volante delante del asiento del conductor (centro a ~0,95 m, ~0,4 m por
delante del respaldo, inclinado ~20 grados hacia la persona) unido al tablero con una columna, palanca entre los asientos, franjas del
techo apoyadas en el techo (no encima del vidrio). Una casa: piso, paredes sobre el piso, muebles sobre el piso o contra la pared.
Ventanas y parabrisas: vidrio fino (0,5-1 cm, material vidrio) dentro del hueco de su marco; nada de dentro lo atraviesa.
detalle: basico (fondo, muchos iguales; hasta 6 000 triángulos), medio (normal, 25 000) o alto (si piden mucho detalle o es el objeto
principal, 70 000). Si se pasa del tope, el servidor baja el detalle de lo pequeño. Entre 3 y 150 entradas de piezas (400 ya repetidas).
El resultado trae revision: si hay algo pendiente (piezas sueltas o flotando, hundidas, un vidrio que corta algo, medidas raras),
corrígelo antes de dar el modelo por terminado."""

INSTRUCCIONES = """Map Creator es un editor de mapas 3D para juegos (exporta a Unity y Godot) y planos. Un proyecto tiene un mapa
principal (`mapa_inicial`). Coordenadas en metros: X hacia el este, Z hacia el sur, Y es la altura; el giro es en grados alrededor de Y.

Flujo típico: listar_proyectos o crear_proyecto → ver_proyecto (límites y objetos) → buscar_catalogo → colocar_objetos / crear_paredes
→ guardar_version antes de cambios grandes. El terreno procedural (generar_terreno) y las exportaciones 3D los calcula el editor del
navegador: quedan pedidos y se hacen al abrir el mapa (enlace `editor` de ver_proyecto). La biblioteca tiene mapas (plantillas) y modelos
GLB que se pueden añadir a un proyecto y colocar con tipo `modelo:<id>`.

""" + plataforma.INSTRUCCIONES_ESPACIO + "\n\n" + INSTRUCCIONES_MODELO


# Los errores de las herramientas son ToolError: el SDK solo pasa al cliente el mensaje de ToolError (los demás salen como
# «Error executing tool …»).

class Verificador:
    async def verify_token(self, token: str) -> AccessToken | None:
        if not token.startswith("mc_"):
            return None
        u = await usuario_de_token(token)
        return AccessToken(token=token, client_id="map-creator", scopes=[], subject=str(u["id"])) if u else None


# Dirección absoluta solo para quien la tiene configurada. Nunca se inventa una (localhost): sin OO_URL_PUBLICA los enlaces salen del origen
# de cada petición (ver base_enlaces) y el SDK no anuncia ninguna. El emisor es obligatorio en AuthSettings, pero no se publica en ningún sitio.
mcp = MCPServer("Map Creator", title="Map Creator", instructions=INSTRUCCIONES, website_url=config.URL_PUBLICA or None, version="1.0",
                token_verifier=Verificador(),
                auth=AuthSettings(issuer_url=config.URL_PUBLICA or "https://map-creator.invalid",
                                  resource_server_url=config.URL_PUBLICA + "/mcp" if config.URL_PUBLICA else None,
                                  required_scopes=[], validate_token_resource=False))

# Origen («https://host») de la petición en curso. Lo pone el middleware de main.py después de validarlo con origen_valido.
origen_peticion: ContextVar[str] = ContextVar("origen_peticion", default="")
_RE_HOST = re.compile(r"[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?", re.I)


def origen_valido(esquema: str, host: str | None) -> str:
    """Origen para los enlaces, o "" (enlaces relativos) si la cabecera Host no es un host normal o, en producción, apunta a la propia máquina."""
    host = (host or "").strip()
    if not _RE_HOST.fullmatch(host):
        return ""
    if config.COOKIE_SEGURA:
        nombre = host.rsplit(":", 1)[0].lower()
        if nombre == "localhost" or nombre.endswith(".localhost") or re.fullmatch(r"[\d.]+", nombre):
            return ""
        esquema = "https"
    return "%s://%s" % (esquema if esquema in ("http", "https") else "https", host)


def base_enlaces() -> str:
    """Lo que va delante de «/editor/…» en los enlaces. En el chat de la web, nada: son rutas de la misma página."""
    if usuario_sesion.get():
        return ""
    return config.URL_PUBLICA or origen_peticion.get()


LEER = ToolAnnotations(read_only_hint=True, destructive_hint=False, open_world_hint=False)
CREAR = ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=False)
CAMBIAR = ToolAnnotations(read_only_hint=False, destructive_hint=True, open_world_hint=False)


# El asistente del panel (rutas/asistente.py) llama a estas mismas herramientas sin token: deja aquí el id del usuario de la sesión.
usuario_sesion: ContextVar[str | None] = ContextVar("usuario_sesion", default=None)


# ───────────── permisos por sección y registro de actividad, herramienta por herramienta ─────────────
# Las REGLAS del middleware solo ven «POST /mcp/» (sección mcp) y el chat del panel ni pasa por él: cada herramienta declara aquí qué pide.
# Cada entrada es una lista de requisitos (todos obligatorios); un requisito es (sección, nivel) o ((secciones…), nivel) si basta una.
# Una herramienta sin entrada no se puede registrar (falla al arrancar): nada queda abierto por olvido.
_V, _ED = "ver", "editar"
PERMISOS_HERRAMIENTAS: dict[str, list] = {
    "quien_soy": [],
    # mapas
    **{h: [("mapas", _V)] for h in ("listar_proyectos", "ver_proyecto", "buscar_catalogo", "listar_objetos", "medir_objetos", "medir_distancias",
                                     "altura_terreno", "buscar_espacio_libre", "analizar_mapa", "listar_versiones", "revisar_mapa",
                                     "listar_operaciones")},
    **{h: [("mapas", _ED)] for h in ("crear_proyecto", "renombrar_proyecto", "duplicar_proyecto", "mover_a_papelera", "colocar_objetos",
                                      "crear_paredes", "construir", "editar_objetos", "borrar_objetos", "alinear_objetos", "generar_terreno",
                                      "guardar_version", "restaurar_version", "aplicar_operaciones", "deshacer")},
    "exportar_proyecto": [("mapas", _V), ("exportar", _ED)],
    "importar_proyecto": [("mapas", _ED), ("exportar", _ED)],
    "publicar_mapa": [("mapas", _V), ("biblioteca", "publicar")],         # como POST /api/proyectos/<id>/publicar
    # piezas
    "buscar_piezas": [("piezas", _V)],
    "insertar_pieza": [("piezas", _V), ("mapas", _ED)],
    "guardar_pieza": [("piezas", _ED), ("mapas", _V)],
    # biblioteca y Mis assets
    "buscar_biblioteca": [(("biblioteca", "assets"), _V)],
    **{h: [("assets", _V)] for h in ("leer_modelo", "historial_modelo")},
    **{h: [("assets", _ED)] for h in ("subir_asset", "crear_modelo", "cambiar_modelo", "volver_a_version", "editar_asset")},
    "publicar_asset_de_proyecto": [("assets", _ED), ("mapas", _V)],
    "anadir_asset_a_proyecto": [("mapas", _ED)],                           # como POST /api/biblioteca/assets/<id>/a-proyecto
    # personajes
    **{h: [("personajes", _V)] for h in ("buscar_personajes", "leer_personaje", "historial_personaje")},
    **{h: [("personajes", _ED)] for h in ("crear_personaje", "cambiar_personaje", "volver_personaje")},
    "personaje_a_proyecto": [("personajes", _V), ("mapas", _ED)],
    # juegos
    "ver_juego": [("juegos", _V)],
    **{h: [("juegos", _ED)] for h in ("crear_juego", "cambiar_juego", "anadir_al_juego")},
}
# Las de solo lectura que, con un argumento, escriben (y piden más nivel): herramienta → (argumento, requisitos extra).
_ESCRIBE_SI = {"revisar_mapa": ("aplicar", [("mapas", _ED)])}


def _comprobar(u, requisitos) -> None:
    for secciones, minimo in requisitos:
        secciones = (secciones,) if isinstance(secciones, str) else secciones
        if not any(permisos.puede(u, s, minimo) for s in secciones):
            raise ToolError(_msg(permisos.denegado(secciones[0], minimo)))


def herramienta(**opciones):
    """@mcp.tool con los permisos de PERMISOS_HERRAMIENTAS y, si escribe y sale bien, una línea en el registro de actividad."""
    def decorar(f):
        nombre = f.__name__
        requisitos = PERMISOS_HERRAMIENTAS[nombre]       # KeyError al arrancar si falta: a propósito
        anot = opciones.get("annotations")
        solo_lee = bool(anot and anot.read_only_hint)
        extra = _ESCRIBE_SI.get(nombre)

        @functools.wraps(f)
        async def envuelta(*a, **k):
            u = await _usuario()
            escribe = not solo_lee and (extra is None or bool(k.get(extra[0])))
            _comprobar(u, requisitos + (extra[1] if extra and k.get(extra[0]) else []))
            r = await f(*a, **k)
            if escribe:
                detalle = {"herramienta": nombre, "via": "asistente" if usuario_sesion.get() else "mcp"}
                for clave in ("proyecto", "asset", "pieza", "personaje", "juego"):
                    if isinstance(k.get(clave), str):
                        detalle[clave] = k[clave][:80]
                async with db.pool.acquire() as con:
                    await auditar(con, "plataforma", "mcp_herramienta", usuario_id=u["id"], detalle=detalle)
            return r
        return mcp.tool(**opciones)(envuelta)
    return decorar


async def _usuario():
    """El usuario de la llamada (token o chat del panel), con rol y permisos leídos ahora. Una cuenta suspendida no entra."""
    sesion = usuario_sesion.get()
    t = None if sesion else get_access_token()
    uid = parsear_uuid(sesion or (t.subject if t else None))
    async with db.pool.acquire() as con:
        u = await con.fetchrow("SELECT id, email, nombre, es_admin, email_verificado, dos_pasos, rol, permisos FROM usuarios "
                               "WHERE id = $1 AND suspendido IS NULL", uid) if uid else None
    if not u:
        raise ToolError("Token no válido o revocado.")
    return u


def _msg(e: HTTPException) -> str:
    d = e.detail
    return d.get("error") if isinstance(d, dict) else str(d)


async def _proy(proyecto: str, escritura: bool = False):
    u = await _usuario()
    try:
        rol = await exigir_rol(proyecto, u, escritura=escritura)
    except HTTPException as e:
        raise ToolError(_msg(e))
    pid = parsear_uuid(proyecto)
    async with db.pool.acquire() as con:
        p = await plataforma.proyecto(con, pid)
    return u, pid, p, rol


def _editor(p) -> str:
    return "%s/editor/?p=%s&m=%s" % (base_enlaces(), p["id"], p["mapa_inicial"])


async def _llamar(f, *a, **k):
    try:
        return await f(*a, **k)
    except HTTPException as e:
        raise ToolError(_msg(e))


def _sin_internos(d):
    return {k: v for k, v in d.items() if not k.startswith("_")} if isinstance(d, dict) else d


# ───────────── cuenta y proyectos ─────────────

@herramienta(description="Quién eres en Map Creator (nombre, correo, si eres administrador).", annotations=LEER)
async def quien_soy() -> dict:
    u = await _usuario()
    return {"id": str(u["id"]), "nombre": u["nombre"], "email": u["email"], "admin": u["es_admin"], "servidor": base_enlaces()}


@herramienta(description="Tus proyectos y los compartidos contigo (id, nombre, rol, mapa, última edición). papelera=true lista los borrados.", annotations=LEER)
async def listar_proyectos(papelera: bool = False) -> dict:
    from .rutas import proyectos as P
    u = await _usuario()
    lista = await P.listar(papelera=papelera, usuario=u)
    return {"proyectos": [{"id": p["id"], "nombre": p["nombre"], "rol": p["rol"], "mapa": p["mapa_inicial"], "plantilla": p["plantilla"],
                           "actualizado": p["actualizado"], "editor": "%s/editor/?p=%s&m=%s" % (base_enlaces(), p["id"], p["mapa_inicial"])} for p in lista]}


@herramienta(description="Crea un proyecto. plantilla: 'vacio' (en blanco, con ancho/largo en metros), una plantilla del sistema (complejo, "
                      "parqueadero, casa, oficina…) o el id de un mapa de la biblioteca (buscar_biblioteca). relieve (solo en blanco): "
                      "'llanura'|'colinas'|'montanas'|'valle'|'isla'|'dunas' — el centro queda plano para construir y el relieve lo rodea; "
                      "se genera al abrir el mapa.", annotations=CREAR)
async def crear_proyecto(nombre: str, plantilla: str = "vacio", ancho: float = 120, largo: float = 80,
                         terreno: Literal["cesped", "tierra", "concreto", "asfalto"] = "cesped", relieve: str | None = None,
                         rio: bool = False, vegetacion: float = 3, humedad: float = 0, nieve: float = 0, semilla: int = 0) -> dict:
    from .rutas import proyectos as P
    u = await _usuario()
    gen = {"estilo": relieve, "rio": rio, "densidad": vegetacion, "humedad": humedad, "nieve": nieve, "semilla": semilla} if relieve else None
    try:
        p = await P.crear(P.NuevoProyecto(nombre=nombre, plantilla=plantilla, ancho=ancho, largo=largo, terreno=terreno, generar=gen), u)
    except HTTPException as e:
        raise ToolError(_msg(e))
    return {"id": p["id"], "nombre": p["nombre"], "mapa": p["mapa_inicial"], "editor": "%s/editor/?p=%s&m=%s" % (base_enlaces(), p["id"], p["mapa_inicial"]),
            "relieve": "se generará al abrir el editor" if gen else None}


@herramienta(description="Detalle de un proyecto: mapa, límites del suelo base (si es un mapa en blanco), cuántos objetos hay por tipo, "
                      "modelos importados, terreno, versiones y el enlace al editor.", annotations=LEER)
async def ver_proyecto(proyecto: str) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    mapa = p["mapa_inicial"]
    async with db.pool.acquire() as con:
        mapas = await plataforma.leer_col(con, pid, "mapas")
        terr = await plataforma.leer_col(con, pid, "terreno")
    objs = await plataforma.objetos(pid, mapa, limite=100000)
    por_tipo: dict[str, int] = {}
    for o in objs["objetos"]:
        por_tipo[o["tipo"]] = por_tipo.get(o["tipo"], 0) + 1
    m = mapas.get(mapa) or {}
    hm = terr.get("hm-" + mapa)
    return {"id": str(pid), "nombre": p["nombre"], "descripcion": p["descripcion"], "tu_rol": rol, "mapa": mapa, "plantilla": p["plantilla"],
            "suelo_base_m": {"ancho": m.get("ancho"), "fondo": m.get("largo"), "centro": [0, 0]} if m else None,
            "relieve": m.get("generar"), "relieve_generado": bool(m.get("generado")),
            "terreno": {"x0": hm.get("x0"), "z0": hm.get("z0"), "paso_m": hm.get("paso"), "celdas": [hm.get("nx"), hm.get("nz")], "agua": hm.get("agua")} if hm else None,
            "terreno_pendiente": bool(terr.get("gen-" + mapa)),
            "objetos": {"total": objs["total"], "por_tipo": por_tipo}, "modelos_importados": await plataforma.tipos_validos(pid),
            "versiones": (await plataforma.versiones(pid, mapa))[:10], "editor": _editor(p)}


@herramienta(description="Cambia el nombre o la descripción de un proyecto (dueño o editor).", annotations=CAMBIAR)
async def renombrar_proyecto(proyecto: str, nombre: str | None = None, descripcion: str | None = None) -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(P.cambiar, str(pid), P.CambioProyecto(nombre=nombre, descripcion=descripcion), u)
    return {"id": str(pid), "nombre": r["nombre"], "descripcion": r["descripcion"]}


@herramienta(description="Hace una copia completa de un proyecto (objetos, terreno y archivos) y devuelve la nueva.", annotations=CREAR)
async def duplicar_proyecto(proyecto: str) -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol = await _proy(proyecto)
    r = await _llamar(P.duplicar, str(pid), u)
    return {"id": r["id"], "nombre": r["nombre"], "editor": "%s/editor/?p=%s&m=%s" % (base_enlaces(), r["id"], r["mapa_inicial"])}


@herramienta(description="Manda un proyecto tuyo a la papelera (se puede restaurar desde la web).", annotations=CAMBIAR)
async def mover_a_papelera(proyecto: str) -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol = await _proy(proyecto)
    await _llamar(P.borrar, str(pid), False, u)
    return {"papelera": True, "id": str(pid)}


# ───────────── objetos del mapa ─────────────

@herramienta(description="Busca en el catálogo de objetos (muebles, vehículos, señalización, vegetación, estructuras…). Devuelve id, nombre, "
                      "categoría y tamaño en metros. Sin texto, lista por categoría.", annotations=LEER)
async def buscar_catalogo(texto: str = "", categoria: str = "", limite: int = 30) -> dict:
    await _usuario()
    cat = plataforma.catalogo()
    return {"categorias": cat.get("categorias", {}), "objetos": plataforma.buscar_catalogo(texto, categoria, limite)}


@herramienta(description="Lista los objetos añadidos al mapa (no las piezas del mapa base): id, tipo, nombre, posición, giro y tamaño. "
                      "Filtra por tipo (prefijo) o por cercanía (x, z, radio).", annotations=LEER)
async def listar_objetos(proyecto: str, tipo: str = "", x: float | None = None, z: float | None = None, radio: float = 0, limite: int = 200) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return await plataforma.objetos(pid, p["mapa_inicial"], tipo, [x, z] if x is not None and z is not None else None, radio, limite)


@herramienta(description="Coloca objetos (máx. 500). Cada uno: tipo (id del catálogo o 'modelo:<id>' de un modelo del proyecto), x, z, "
                      "y opcional (altura; sin ella se apoya en el terreno; nunca queda por debajo del terreno salvo en_alto), giro (grados), escala (1 = normal), nombre, en_alto=true (va en el aire a "
                      "propósito) y datos (campos propios del tipo, p. ej. color). Devuelve revision con lo que quedó mal.", annotations=CREAR)
async def colocar_objetos(proyecto: str, objetos: list[dict[str, Any]]) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(plataforma.colocar, pid, p["mapa_inicial"], objetos, u)
    return dict(r, revision=await _revision(pid, p, r["ids"]))


@herramienta(description="Crea paredes rectas de (x1, z1) a (x2, z2). Opcional por pared: alto (m, 2.6), grosor (m, 0.15), y (base), color (#rrggbb). "
                      "tipo: bajo (medio muro de 1 m con albardilla; su alto se cambia con alto), tabique, bloque, exterior, malla, reja. "
                      "Para una habitación cerrada, encadena las esquinas. Las puertas van después con construir (puertas, con el id de la pared).", annotations=CREAR)
async def crear_paredes(proyecto: str, paredes: list[dict[str, Any]]) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(plataforma.paredes, pid, p["mapa_inicial"], paredes, u)
    return dict(r, revision=await _revision(pid, p, r["ids"]))


@herramienta(description="Crea pisos, techos, escaleras, puertas, ventanas, trampillas y balcones de verdad, cada uno editable por separado. Donde una escalera llega a un piso o techo se abre solo el hueco: "
                      "no lo imites con piezas. piso/techo: x, z (centro), ancho, fondo, o puntos [[x, z], …]; y (techo: altura de los aleros), grosor, color, nombre; "
                      "techo.forma: plano, una_pendiente, dos_aguas, cuatro_aguas, galpon, industrial; inclinacion. escalera: x, z (pie), giro (grados, 0 = sube hacia +X, "
                      "90 = hacia −Z), alto (lo que sube: hasta el piso de arriba), llegada ([x, z] del borde del piso de arriba: termina ahí y sube desde el pie hacia ella), "
                      "preset (" + ", ".join(plataforma.PRESETS_ESCALERA) + "), ancho, forma (recta, L, U, caracol), lado (izq, der: hacia dónde gira), "
                      "barandas (ninguna, izq, der, ambas), baranda (estilo: " + ", ".join(plataforma.ESTILOS_BARANDA) + "), y. Los peldaños se calculan solos (≤ 18 cm, "
                      "descanso cada 16). "
                      "Un sótano: escalera con y = −profundidad y alto = profundidad, y un piso a esa y (el piso de arriba se abre solo). "
                      "puerta: pared (id n… de una pared nueva, de crear_paredes), u (metros desde el centro de la pared, a lo largo), ancho, alto, estilo ("
                      + ", ".join(plataforma.ESTILOS_PUERTA) + "; garaje: persiana = enrollable, seccional, basculante), auto (si/no: se abre sola al acercarse en Caminar; "
                      "por defecto sí en garaje y corredizas), abre_al_otro_lado, color, hoja, nombre: la pared le abre el hueco sola. "
                      "trampilla: x, z, y (la cara de arriba del piso), ancho, largo, giro, tipo (trampilla con escalerilla, lisa, sotano = puerta de sótano de dos hojas), "
                      "fondo (largo de la escalerilla): abre su hueco en el piso. "
                      "balcon (en vez de cajas): tipo (balcon: sale de una pared; terraza: baranda en los bordes de un piso; pasarela: une dos pisos; almena: encima de un muro), "
                      "pared (id n…), u (metros desde el centro de la pared), lado (izq = +Z de la pared, der), nivel (altura del piso del balcón; por defecto la base de la pared), "
                      "ancho, fondo, preset (" + ", ".join(plataforma.PRESETS_BALCON) + "), baranda, puerta (false = sin salida; si no, abre puerta o vano), "
                      "piso (terraza: id), desde y hasta ([x, y, z], pasarela). En el editor además se pega a las paredes y pisos de al lado. "
                      "Puertas medieval, porton_castillo (con arco de piedra) y moderna admiten hojas (1 o 2). "
                      "ventana: pared (id n…), u, ancho, alto, alfeizar (altura del borde de abajo), modelo (" + ", ".join(m or "clasica" for m in plataforma.MODELOS_VENTANA)
                      + "; arco = medio punto de piedra, medieval = emplomada, aspillera = saetera de castillo), color, hoja (contraventanas): solo en muros "
                      "EXTERIORES (las de un muro con techo a los dos lados se niegan) y con la cara de fuera hacia fuera sola. Para puertas y ventanas usa "
                      "esto, no modelos hechos con crear_modelo.",
          annotations=CREAR)
async def construir(proyecto: str, pisos: list[dict[str, Any]] | None = None, techos: list[dict[str, Any]] | None = None,
                    escaleras: list[dict[str, Any]] | None = None, puertas: list[dict[str, Any]] | None = None,
                    trampillas: list[dict[str, Any]] | None = None, balcones: list[dict[str, Any]] | None = None,
                    ventanas: list[dict[str, Any]] | None = None) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(plataforma.construir, pid, p["mapa_inicial"], pisos or [], techos or [], escaleras or [], u, puertas or [], trampillas or [],
                      balcones or [], ventanas or [])
    return dict(r, revision=await _revision(pid, p, r["ids"]))


@herramienta(description="Mueve, gira, escala, renombra o cambia datos de objetos añadidos. Cada cambio: id y lo que cambia "
                      "(x, y, z, giro, escala multiplicativa, nombre, en_alto, animacion de un personaje, datos). Devuelve revision con lo que quedó mal.", annotations=CAMBIAR)
async def editar_objetos(proyecto: str, cambios: list[dict[str, Any]]) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(plataforma.editar, pid, cambios, u)
    return dict(r, revision=await _revision(pid, p, [str(c.get("id")) for c in cambios]))


@herramienta(description="Borra objetos añadidos por id (no toca el mapa base). Se puede volver atrás restaurando una versión.", annotations=CAMBIAR)
async def borrar_objetos(proyecto: str, ids: list[str]) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    return await _llamar(plataforma.borrar, pid, ids, u)


@herramienta(description="Las operaciones del motor de edición (para aplicar_operaciones): nombre, familia, descripción y esquema de sus "
                      "parámetros. Unidades: metros y grados; donde lo dice, un texto «+20» suma a lo que hay.", annotations=LEER)
async def listar_operaciones(familia: str = "") -> dict:
    reg = await _llamar(OPS.registro)
    return {"operaciones": [o for o in reg if not familia or o.get("familia") == familia]}


# piezas: qué nivel de la sección «Piezas» piden sus operaciones (además de editar el mapa)
_OPS_PIEZAS = {"insertar_pieza": _V, "actualizar_copias": _V, "revertir_copia": _V, "desvincular_copia": _V, "aplicar_copia": _ED}


@herramienta(description="Aplica una lista de operaciones del motor (ver listar_operaciones) a los objetos de un mapa, todo o nada: si una "
                      "falla no se aplica ninguna y se dice cuál y por qué. Cada objeto devuelto lleva su versión (objetos: {id: v}); "
                      "pásala en si_version para no pisar cambios de otra persona. ensayo=true dice qué cambiaría sin tocar nada. "
                      "Devuelve el lote del historial (se deshace con deshacer).", annotations=CAMBIAR)
async def aplicar_operaciones(proyecto: str, operaciones: list[dict[str, Any]], ensayo: bool = False,
                              si_version: dict[str, str] | None = None, mapa: str = "") -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=not ensayo)
    for o in operaciones or []:
        nivel = _OPS_PIEZAS.get(o.get("op")) if isinstance(o, dict) else None
        if nivel:
            _comprobar(u, [("piezas", nivel)])
    return await _llamar(OPS.aplicar, pid, mapa or p["mapa_inicial"], operaciones, u,
                         via="asistente" if usuario_sesion.get() else "mcp", herramienta="aplicar_operaciones", ensayo=ensayo,
                         si_version=si_version)


@herramienta(description="Deshace un cambio hecho por el MCP o el asistente: el lote indicado o, sin lote, el último que no esté deshecho. Solo "
                      "si nadie tocó después esos objetos (si no, dice cuáles).", annotations=CAMBIAR)
async def deshacer(proyecto: str, lote: int | None = None) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    if lote is None:
        lotes = [x for x in await OPS.historial(pid, None, 50) if not x["deshecho"]]
        if not lotes:
            raise ToolError("No hay cambios del MCP o del asistente que deshacer en este proyecto.")
        lote = lotes[0]["id"]
    return await _llamar(OPS.deshacer, pid, lote, u)


async def _revision(pid, p, ids: list[str]) -> dict:
    """Lo que está mal en esos objetos, sin tocar nada (para corregirlo en el mismo encargo)."""
    if not ids:
        return {"todo_bien": True}
    m = await espacio.cargar(pid, p["mapa_inicial"])
    return espacio.corto(espacio.revisar(m, ids, set()))


@herramienta(description="Medidas exactas de objetos (por id): tamaño propio, caja que ocupan ya girados y escalados, esquinas en planta, altura del "
                      "suelo debajo, en qué apoyan y a cuánto quedan de ese apoyo. Úsala en vez de calcular a ojo.", annotations=LEER)
async def medir_objetos(proyecto: str, ids: list[str]) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return espacio.medir(await espacio.cargar(pid, p["mapa_inicial"]), ids[:300])


@herramienta(description="Distancias exactas entre objetos, de centro a centro y de borde a borde (en planta y en 3D), y cuánto se meten si se tocan. "
                      "pares: [[id, id], …]. Con cerca_de=<id>, además sus vecinos más próximos.", annotations=LEER)
async def medir_distancias(proyecto: str, pares: list[list[str]] | None = None, cerca_de: str | None = None, limite: int = 10) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return await _espacio(espacio.distancias, await espacio.cargar(pid, p["mapa_inicial"]), pares or [], cerca_de, limite)


@herramienta(description="Altura exacta del terreno (y pendiente, y si está bajo el agua o fuera del mapa) en puntos [[x, z], …].", annotations=LEER)
async def altura_terreno(proyecto: str, puntos: list[list[float]]) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return await _espacio(espacio.alturas, await espacio.cargar(pid, p["mapa_inicial"]), puntos)


@herramienta(description="Sitios libres para un objeto de ancho × fondo (m) lo más cerca posible de (x, z): sin chocar con nada, dentro del mapa, fuera "
                      "del agua y sin mucha cuesta. margen = hueco alrededor; cuantos = cuántos sitios.", annotations=LEER)
async def buscar_espacio_libre(proyecto: str, ancho: float, fondo: float, x: float = 0, z: float = 0, radio: float = 30, margen: float = 0.3,
                               giro: float = 0, alto: float = 3, cuantos: int = 3) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return await _espacio(espacio.espacio_libre, await espacio.cargar(pid, p["mapa_inicial"]), ancho, fondo, x, z, radio, margen, giro, cuantos, alto)


@herramienta(description="Alinea objetos con precisión. eje 'x' o 'z' = la coordenada que se iguala; modo 'centro', 'min' o 'max' (por el borde) o 'repartir' "
                      "(mismo hueco entre bordes a lo largo del eje). separacion (m) los pone en fila con ese hueco. referencia = id que no se mueve.", annotations=CAMBIAR)
async def alinear_objetos(proyecto: str, ids: list[str], eje: Literal["x", "z"], modo: Literal["centro", "min", "max", "repartir"] = "centro",
                          separacion: float | None = None, referencia: str | None = None) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _espacio(espacio.alinear, await espacio.cargar(pid, p["mapa_inicial"]), ids[:300], eje, modo, separacion, referencia)
    if r["cambios"]:
        await _llamar(plataforma.editar, pid, r["cambios"], u)
    return dict(r, revision=await _revision(pid, p, ids[:300]))


@herramienta(description="Datos para proponer mejoras de un mapa: qué hay por tipo, problemas de colocación, luces, vegetación, puertas y "
                      "ventanas, zonas vacías y tamaño. No cambia nada.", annotations=LEER)
async def analizar_mapa(proyecto: str) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return espacio.analizar(await espacio.cargar(pid, p["mapa_inicial"]))


@herramienta(description="Revisa el mapa: objetos que flotan o están hundidos, que se meten unos en otros, fuera del mapa o con un tamaño irreal. Con "
                      "aplicar=true apoya lo que tiene que estar apoyado, pero solo si lo creó el asistente; del resto avisa. ids: solo esos (por "
                      "defecto, todo). Úsala al terminar un encargo.", annotations=CAMBIAR)
async def revisar_mapa(proyecto: str, ids: list[str] | None = None, aplicar: bool = False) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=aplicar)
    return await espacio.revisar_y_guardar(pid, p["mapa_inicial"], u, ids, None, aplicar)


async def _espacio(f, *a):
    try:
        return f(*a)
    except HTTPException as e:
        raise ToolError(_msg(e))


@herramienta(description="Pide terreno procedural alrededor del mapa: estilo 'llanura'|'colinas'|'montanas'|'valle'|'isla'|'dunas' y opcionales "
                      "semilla, margen (m), altura (m), escala (m), rugosidad (0-1), erosion (0-1), nivelAgua (m, negativo), humedad (-1 a 1), "
                      "nieve (m), densidad (plantas/100 m²), rio, anchoRio, transicion. Lo calcula el editor (motor de Rust) al abrir el mapa.", annotations=CAMBIAR)
async def generar_terreno(proyecto: str, estilo: str, semilla: int | None = None, margen: float | None = None, altura: float | None = None,
                          escala: float | None = None, rugosidad: float | None = None, erosion: float | None = None, nivelAgua: float | None = None,
                          humedad: float | None = None, nieve: float | None = None, densidad: float | None = None, rio: bool | None = None,
                          anchoRio: float | None = None, transicion: float | None = None) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    params = dict(estilo=estilo, semilla=semilla, margen=margen, altura=altura, escala=escala, rugosidad=rugosidad, erosion=erosion,
                  nivelAgua=nivelAgua, humedad=humedad, nieve=nieve, densidad=densidad, rio=rio, anchoRio=anchoRio, transicion=transicion)
    r = await _llamar(plataforma.pedir_terreno, pid, p["mapa_inicial"], params, u)
    r["editor"] = _editor(p)
    return r


# ───────────── versiones ─────────────

@herramienta(description="Guarda una versión del mapa (objetos, terreno, grupos, zonas…) para poder volver a ella.", annotations=CREAR)
async def guardar_version(proyecto: str, nombre: str) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    return await plataforma.guardar_version(pid, p["mapa_inicial"], nombre, u)


@herramienta(description="Versiones guardadas del mapa (las más nuevas primero).", annotations=LEER)
async def listar_versiones(proyecto: str) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    return {"versiones": await plataforma.versiones(pid, p["mapa_inicial"])}


@herramienta(description="Vuelve el mapa a una versión guardada (objetos y colecciones del mapa). Guarda antes una versión automática de lo actual.", annotations=CAMBIAR)
async def restaurar_version(proyecto: str, version: str) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    await plataforma.guardar_version(pid, p["mapa_inicial"], "Antes de restaurar (MCP)", u, auto=True)
    return await _llamar(plataforma.restaurar_version, pid, p["mapa_inicial"], version, u)


# ───────────── exportar / importar ─────────────

@herramienta(description="Exporta un proyecto entero (documentos y archivos) en JSON «map-creator-proyecto», para copia de seguridad o para importarlo "
                      "en otro servidor. Si pasa de ~1 MB devuelve solo el resumen y la URL de descarga (GET con el mismo token). "
                      "Las exportaciones 3D (GLB, Unity, Godot) se hacen desde el menú Exportar del editor.", annotations=LEER)
async def exportar_proyecto(proyecto: str, incluir_archivos: bool = False) -> dict:
    u, pid, p, rol = await _proy(proyecto)
    d = await plataforma.exportar(pid, incluir_archivos)
    url = "%s/api/proyectos/%s/exportar%s" % (base_enlaces(), pid, "?archivos=1" if incluir_archivos else "")
    crudo = json.dumps(d, ensure_ascii=False)
    resumen = {"documentos": len(d["documentos"]), "archivos": len(d["archivos"]), "bytes": len(crudo), "url_descarga": url}
    return dict(resumen, exportacion=d) if len(crudo) <= 1_000_000 else resumen


@herramienta(description="Crea un proyecto nuevo a partir de una exportación «map-creator-proyecto» (el JSON en texto).", annotations=CREAR)
async def importar_proyecto(exportacion_json: str, nombre: str | None = None) -> dict:
    u = await _usuario()
    try:
        datos = json.loads(exportacion_json)
    except ValueError:
        raise ToolError("exportacion_json no es JSON válido.")
    r = await _llamar(plataforma.importar, datos, u, nombre)
    r["editor"] = "%s/editor/?p=%s&m=%s" % (base_enlaces(), r["proyecto"], r["mapa"])
    return r


# ───────────── biblioteca ─────────────
# ───────────── piezas reutilizables (app/piezas.py) ─────────────

@herramienta(description="Busca piezas reutilizables (selecciones guardadas: una ventana con marco, una torre, una escalera con baranda…): las tuyas y "
                      "las publicadas. texto busca en nombre, categoría y etiquetas; de: 'todas'|'mias'|'publicadas'. Úsala antes de construir "
                      "algo que se repite: insertar una pieza es más rápido y queda enlazado a la original.", annotations=LEER)
async def buscar_piezas(texto: str = "", categoria: str = "", de: Literal["todas", "mias", "publicadas"] = "todas", limite: int = 30) -> dict:
    u = await _usuario()
    lista = await _llamar(PZ.lista, u, texto, categoria, de, limite)
    for x in lista:
        x.pop("miniatura", None)
    return {"piezas": lista, "uso": "insertar_pieza(proyecto, pieza, x, z, giro). Las piezas de origen 'modelo' van en un asset (creador) o como modelo desde el editor."}


@herramienta(description="Inserta una pieza (de buscar_piezas) en el mapa del proyecto: crea sus objetos con el origen (centro de su base) en x, z; "
                      "y opcional (sin ella, sobre el terreno); giro en grados. Los objetos quedan enlazados a la pieza (se actualizan desde el editor).", annotations=CREAR)
async def insertar_pieza(proyecto: str, pieza: str, x: float, z: float, y: float | None = None, giro: float = 0) -> dict:
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(PZ.insertar_en_mapa, u, pid, p["mapa_inicial"], pieza, x, z, y, giro)
    return dict(r, revision=await _revision(pid, p, r["ids"]))


@herramienta(description="Guarda como pieza reutilizable los objetos del mapa con esos ids (de listar_objetos o de lo que acabas de crear): nombre, "
                      "categoria (ventanas, puertas, escaleras, torres, muros, techos, muebles, decoracion, iluminacion, vegetacion, estructuras, "
                      "exteriores o general) y etiquetas. Queda privada; publicarla lo hace la persona desde el panel.", annotations=CREAR)
async def guardar_pieza(proyecto: str, ids: list[str], nombre: str, categoria: str = "general", etiquetas: list[str] | None = None, descripcion: str = "") -> dict:
    u, pid, p, rol = await _proy(proyecto)
    r = await _llamar(PZ.guardar_desde_mapa, u, pid, ids, nombre, categoria, etiquetas, descripcion)
    r.pop("contenido", None)
    r.pop("miniatura", None)
    return r


NO_PUBLICAR = "Nada se publica desde el asistente: queda guardado y privado. Para compartirlo, la persona usa Publicar en «Mis assets» (ve antes cómo lo verán los demás)."

@herramienta(description="Busca en la biblioteca: tipo 'assets' o 'mapas' (plantillas para crear proyectos). En assets, biblioteca '' = tu catálogo "
                      "(base + lo tuyo + lo que añadiste), 'comunidad' = lo publicado por otras personas con cuenta, 'base' = los del sistema.", annotations=LEER)
async def buscar_biblioteca(tipo: Literal["assets", "mapas"] = "assets", texto: str = "", categoria: str = "", solo_mios: bool = False, limite: int = 30,
                            biblioteca: Literal["", "base", "comunidad", "mio"] = "") -> dict:
    u = await _usuario()
    if tipo == "mapas":
        from .rutas import plantillas as PL
        ws = [plataforma._sin_tilde(w) for w in texto.split()]
        lista = [p for p in await PL.lista(u) if all(w in plataforma._sin_tilde(p.get("nombre", "") + " " + p.get("descripcion", "")) for w in ws)]
        return {"mapas": [{"id": p["id"], "nombre": p["nombre"], "descripcion": p.get("descripcion"), "origen": p.get("origen"), "mia": p.get("mia", False),
                           "usos": p.get("usos")} for p in lista][:limite], "uso": "crear_proyecto(nombre, plantilla=<id>)"}
    assets = await BIB.buscar(u, texto, categoria, solo_mios, limite, biblioteca)
    for a in assets:
        a.pop("mini", None)
        a["url"] = base_enlaces() + a["url"]
    return {"assets": assets, "uso": "anadir_asset_a_proyecto(asset, proyecto) y luego colocar_objetos con tipo 'modelo:<id>'"}


@herramienta(description="Sube un modelo .glb a tu biblioteca (privado). Pasa url (descarga pública https) o glb_base64.", annotations=CREAR)
async def subir_asset(nombre: str, url: str | None = None, glb_base64: str | None = None, descripcion: str = "", categoria: str = "general",
                      etiquetas: list[str] | None = None, publicar: bool = False) -> dict:
    import base64
    u = await _usuario()
    if publicar:
        raise ToolError(NO_PUBLICAR)
    if glb_base64:
        try:
            bruto = base64.b64decode(glb_base64)
        except ValueError:
            raise ToolError("glb_base64 no es base64 válido.")
    elif url:
        if not url.startswith("https://"):
            raise ToolError("La url tiene que ser https.")
        import urllib.request
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "MapCreator"}), timeout=30) as r:
                bruto = r.read(BIB.MAX_GLB + 1)
        except Exception as e:
            raise ToolError("No se pudo descargar: %s" % e)
    else:
        raise ToolError("Pasa url o glb_base64.")
    a = await _llamar(BIB.crear, u, bruto, nombre, descripcion, categoria, etiquetas, "privada")
    return _sin_internos(dict(a, url=base_enlaces() + a["url"], mini=None))


@herramienta(description="Crea un modelo 3D (asset) con piezas y lo guarda, privado, en tu catálogo (listo para usar en los mapas). Propón la ficha: "
                      "categoria, subcategoria, uso (puerta, ventana, baranda, mueble, decoracion, iluminacion, vegetacion, vehiculo, estructura…), "
                      "apoyo (suelo, pared, techo, mesa, agua), estilo y materiales; la persona la corrige después. " + INSTRUCCIONES_MODELO, annotations=CREAR)
async def crear_modelo(nombre: str, piezas: list[dict[str, Any]], descripcion: str = "", categoria: str = "general",
                       etiquetas: list[str] | None = None, publicar: bool = False, proyecto: str | None = None,
                       estilo: Literal["realista", "caricatura"] = "realista", detalle: Literal["basico", "medio", "alto"] = "medio",
                       subcategoria: str = "", uso: str = "", apoyo: Literal["", "suelo", "pared", "techo", "mesa", "agua"] = "",
                       estilo_ficha: str = "", materiales: list[str] | None = None) -> dict:
    u = await _usuario()
    if publicar:
        raise ToolError(NO_PUBLICAR)
    ficha = {"subcategoria": subcategoria, "uso": uso, "apoyo": apoyo, "estilo": estilo_ficha, "materiales": materiales}
    r = await _llamar(BIB.crear_modelo, u, nombre, piezas, descripcion, categoria, etiquetas, "privada", proyecto, estilo, detalle, ficha, "guardado", "asistente")
    a = r["asset"]
    out = {"asset": {"id": a["id"], "nombre": a["nombre"], "visibilidad": a["visibilidad"], "tamano_m": a.get("tamano_m"), "url": base_enlaces() + a["url"],
                     **_enlaces_asset(a["id"]),
                     "ficha": {k: a.get(k) for k in ("categoria", "subcategoria", "uso", "apoyo", "estilo", "materiales")}},
           "resumen": r["resumen"]}
    if r.get("proyecto"):
        out["tipo_para_colocar"] = r["proyecto"]["tipo_para_colocar"]
    return out


def _enlaces_asset(aid: str) -> dict:
    """Para la persona: verlo en Mis assets (marcado) y abrirlo en el creador; nunca la Biblioteca."""
    return {"ver": "%s/app#assets?a=%s" % (base_enlaces(), aid),
            "editar": "%s/creador?id=%s&volver=%%2Fapp%%23assets%%3Fa%%3D%s" % (base_enlaces(), aid, aid)}


@herramienta(description="Lee las piezas de un modelo tuyo hecho con piezas (crear_modelo o el creador), para cambiarlo con cambiar_modelo. "
                      "Búscalo antes con buscar_biblioteca(solo_mios=true).", annotations=LEER)
async def leer_modelo(asset: str) -> dict:
    u = await _usuario()
    m = await _llamar(BIB.piezas_de, asset, u)
    h = await _llamar(BIB.historial_trabajo, asset, u) if m.get("mio") else []
    return {"id": m["id"], "nombre": m["nombre"], "mio": m["mio"], "version": h[0]["version"] if h else None, "piezas": m["piezas"]}


@herramienta(description="Cambia un modelo tuyo que ya existe («mejora el Mustang», «ponle ruedas más grandes»): guarda las piezas nuevas como una "
                      "VERSIÓN NUEVA del mismo asset (con historial, se puede volver atrás) y los mapas que ya lo usan conservan su copia. Usa esto, "
                      "no crear_modelo, cuando el pedido es sobre algo que ya existe; crea uno nuevo solo si la persona lo pide. Pasa TODAS las "
                      "piezas (las que no cambian también: lee las de ahora con leer_modelo) y una nota corta de qué cambió. " + INSTRUCCIONES_MODELO,
          annotations=CAMBIAR)
async def cambiar_modelo(asset: str, piezas: list[dict[str, Any]], nota: str, nombre: str | None = None, proyecto: str | None = None) -> dict:
    u = await _usuario()
    r = await _llamar(BIB.actualizar_modelo, asset, u, piezas, nombre, None, None, proyecto, "asistente", nota)
    a = r["asset"]
    out = {"asset": {"id": a["id"], "nombre": a["nombre"], "tamano_m": a.get("tamano_m"), "version": r["version"], **_enlaces_asset(a["id"])},
           "resumen": r["resumen"]}
    if r.get("proyecto"):
        out["tipo_para_colocar"] = r["proyecto"]["tipo_para_colocar"]
    return out


@herramienta(description="Historial de versiones de un modelo tuyo (cada guardado del creador o del asistente), del más nuevo al más viejo.", annotations=LEER)
async def historial_modelo(asset: str) -> dict:
    u = await _usuario()
    h = await _llamar(BIB.historial_trabajo, asset, u)
    return {"versiones": [{k: v[k] for k in ("version", "nombre", "origen", "nota", "piezas", "creado", "actual")} for v in h]}


@herramienta(description="Deja un modelo tuyo como estaba en una versión de su historial. No borra nada: queda como una versión nueva.", annotations=CAMBIAR)
async def volver_a_version(asset: str, version: int) -> dict:
    u = await _usuario()
    r = await _llamar(BIB.volver_a, asset, version, u, "asistente")
    return {"asset": {"id": r["asset"]["id"], "nombre": r["asset"]["nombre"], "version": r["version"], **_enlaces_asset(r["asset"]["id"])}}


@herramienta(description="Añade un asset de la biblioteca a un proyecto. Devuelve el tipo 'modelo:<id>' para colocarlo con colocar_objetos.", annotations=CREAR)
async def anadir_asset_a_proyecto(asset: str, proyecto: str) -> dict:
    u = await _usuario()
    return await _llamar(BIB.a_proyecto, asset, proyecto, u)


@herramienta(description="Cambia la ficha de un asset tuyo (nombre, descripción, categoría, subcategoría, uso, apoyo, estilo, materiales, etiquetas) o lo "
                      "despublica (publicar=false). Publicar no se puede desde aquí.", annotations=CAMBIAR)
async def editar_asset(asset: str, publicar: bool | None = None, nombre: str | None = None, descripcion: str | None = None,
                       categoria: str | None = None, etiquetas: list[str] | None = None, subcategoria: str | None = None, uso: str | None = None,
                       apoyo: str | None = None, estilo: str | None = None, materiales: list[str] | None = None) -> dict:
    u = await _usuario()
    if publicar:
        raise ToolError(NO_PUBLICAR)
    cambios = {"nombre": nombre, "descripcion": descripcion, "categoria": categoria, "etiquetas": etiquetas, "subcategoria": subcategoria, "uso": uso,
               "apoyo": apoyo, "estilo": estilo, "materiales": materiales, "visibilidad": None if publicar is None else "privada"}
    a = await _llamar(BIB.cambiar, asset, u, cambios)
    return _sin_internos(dict(a, url=base_enlaces() + a["url"], mini=None))


@herramienta(description="Publica en la biblioteca un modelo importado en un proyecto (su id de modelos_importados en ver_proyecto, sin 'modelo:').", annotations=CREAR)
async def publicar_asset_de_proyecto(proyecto: str, asset: str, nombre: str | None = None, descripcion: str = "", categoria: str = "general", publicar: bool = False) -> dict:
    u = await _usuario()
    if publicar:
        raise ToolError(NO_PUBLICAR)
    a = await _llamar(BIB.desde_proyecto, proyecto, asset.removeprefix("modelo:"), u, "privada", nombre, descripcion, categoria)
    return _sin_internos(dict(a, url=base_enlaces() + a["url"], mini=None))


@herramienta(description="Guarda el mapa de un proyecto como plantilla privada en tu biblioteca de mapas (Lo mío). Publicarla para las personas con "
                      "cuenta lo hace la persona con el botón Publicar; desde aquí solo se acepta visibilidad 'privada'.", annotations=CREAR)
async def publicar_mapa(proyecto: str, nombre: str, descripcion: str = "", visibilidad: Literal["publica", "privada"] = "privada") -> dict:
    from .rutas import plantillas as PL
    if visibilidad == "publica":
        raise ToolError("Nada se publica desde el asistente. Guárdalo como plantilla privada (visibilidad='privada') y la persona usa Publicar en la biblioteca de mapas.")
    u, pid, p, rol = await _proy(proyecto, escritura=True)
    r = await _llamar(PL.publicar, str(pid), PL.Publicar(nombre=nombre, descripcion=descripcion, visibilidad=visibilidad), u)
    return {"id": r.get("id"), "nombre": nombre, "objetos": r.get("n_documentos"), "visibilidad": visibilidad,
            "uso": "crear_proyecto(nombre, plantilla=<id>)"}


# ───────────── personajes (sección «personajes»: ver para leer, editar para crear y cambiar; publicar nunca desde aquí) ─────────────

def _tabla_personaje() -> str:
    t = PJ.TABLA
    num = "; ".join("%s.%s %g–%g (%g)" % (g, f[0], f[1], f[2], f[3]) for g in ("cuerpo", "cara") for f in t[g])
    ropa = ", ".join("%s (%s)" % (r[0], r[1]) for r in t["ropa"])
    return ("Parámetros (todos opcionales; lo que falta va por defecto): %s. colores: piel, ojos, pelo, barba (#rrggbb). pelo: %s. barba: %s. "
            "ropa: lista de {pieza, color, color2?}, una por zona: %s. animacion: %s."
            % (num, ", ".join(t["pelo"]), ", ".join(t["barba"]), ropa, ", ".join(t["animaciones"])))


INSTRUCCIONES_PERSONAJE = ("Un personaje es un humano realista hecho con parámetros (no se dibuja pieza a pieza): cuerpo y cara (0–1 salvo altura en metros "
                           "y edad en años), colores, pelo, barba, ropa y accesorios. Trae esqueleto humanoide (nombres del Humanoid de Unity) y las "
                           "animaciones quieto, caminar, correr, sentarse y saludar; se exporta a GLB, FBX y .unitypackage desde la página Personajes. "
                           "Nunca copies la cara de una persona real a partir de una foto: describe rasgos generales. " + _tabla_personaje())


async def _usuario_personajes(minimo: str) -> dict:
    """El usuario con su rol y sus permisos por sección (las reglas de /api/personajes no se aplican al MCP: se miran aquí)."""
    u = await _usuario()
    async with db.pool.acquire() as con:
        f = await con.fetchrow("SELECT rol, permisos FROM usuarios WHERE id = $1", u["id"])
    u2 = dict(u, rol=f["rol"] if f else "editor", permisos=f["permisos"] if f else {})
    try:
        PJ.exigir(u2, minimo)
    except HTTPException as e:
        raise ToolError(_msg(e))
    return u2


def _enlaces_personaje(pid: str) -> dict:
    return {"ver": "%s/app#personajes?p=%s" % (base_enlaces(), pid), "editar": "%s/personajes?id=%s" % (base_enlaces(), pid)}


def _personaje_corto(d: dict) -> dict:
    return {"id": d["id"], "nombre": d["nombre"], "resumen": d.get("resumen"), "mio": d.get("mio"), "biblioteca": d.get("biblioteca"),
            "publicado": d.get("publicado"), "modelo_armado": d.get("con_glb"), **_enlaces_personaje(d["id"])}


@herramienta(description="Crea un personaje (persona realista con esqueleto y animaciones) y lo guarda, privado, en tus Personajes. " + INSTRUCCIONES_PERSONAJE
                      + " Su modelo 3D se arma al abrirlo en la página Personajes (enlace «editar»); después se puede llevar a un mapa.", annotations=CREAR)
async def crear_personaje(nombre: str, parametros: dict[str, Any], descripcion: str = "", publicar: bool = False) -> dict:
    u = await _usuario_personajes("editar")
    if publicar:
        raise ToolError("Nada se publica desde el asistente: el personaje queda guardado y privado. Para compartirlo, la persona usa Publicar en Personajes.")
    d = await _llamar(PJ.crear, u, nombre, parametros, descripcion, None, None, "asistente")
    return {"personaje": _personaje_corto(d), "parametros": d["parametros"]}


@herramienta(description="Busca personajes: los tuyos y los de la base (biblioteca=''), solo los tuyos ('mio'), los de la base ('base') o los publicados "
                      "por otras personas ('comunidad').", annotations=LEER)
async def buscar_personajes(texto: str = "", biblioteca: Literal["", "mio", "base", "comunidad"] = "") -> dict:
    u = await _usuario_personajes("ver")
    lista = await _llamar(PJ.listar, u, biblioteca, texto, 50)
    return {"personajes": [_personaje_corto(d) for d in lista]}


@herramienta(description="Lee los parámetros de un personaje (para cambiarlo con cambiar_personaje o usarlo de base).", annotations=LEER)
async def leer_personaje(personaje: str) -> dict:
    u = await _usuario_personajes("ver")
    d = await _llamar(PJ.obtener, personaje, u)
    h = await _llamar(PJ.historial, personaje, u) if d.get("mio") else []
    return {"personaje": _personaje_corto(d), "parametros": d["parametros"], "version": h[0]["version"] if h else None}


@herramienta(description="Cambia un personaje tuyo que ya existe («ponle barba», «que lleve casco y chaleco»): guarda los parámetros nuevos como una versión "
                      "nueva del mismo personaje (con historial, se puede volver atrás). Pasa TODOS los parámetros (lee los de ahora con leer_personaje) y "
                      "una nota corta de qué cambió. Para uno de la base o de otra persona, créalo con crear_personaje partiendo de sus parámetros. "
                      + INSTRUCCIONES_PERSONAJE, annotations=CAMBIAR)
async def cambiar_personaje(personaje: str, parametros: dict[str, Any], nota: str, nombre: str | None = None) -> dict:
    u = await _usuario_personajes("editar")
    d = await _llamar(PJ.cambiar, personaje, u, parametros, nombre, None, None, None, "asistente", nota)
    return {"personaje": _personaje_corto(d), "parametros": d["parametros"], "version": d.get("version_historial")}


@herramienta(description="Historial de un personaje tuyo (cada guardado), del más nuevo al más viejo.", annotations=LEER)
async def historial_personaje(personaje: str) -> dict:
    u = await _usuario_personajes("ver")
    return {"versiones": [{k: v for k, v in h.items() if k != "mini"} for h in await _llamar(PJ.historial, personaje, u)]}


@herramienta(description="Deja un personaje tuyo como estaba en una versión de su historial (queda como una versión nueva; no borra nada).", annotations=CAMBIAR)
async def volver_personaje(personaje: str, version: int) -> dict:
    u = await _usuario_personajes("editar")
    d = await _llamar(PJ.volver_a, personaje, version, u)
    return {"personaje": _personaje_corto(d), "parametros": d["parametros"]}


@herramienta(description="Lleva un personaje a un mapa (con su esqueleto y animaciones). Devuelve el tipo 'modelo:<id>' para colocarlo con colocar_objetos. "
                      "Hace falta que su modelo esté armado (se arma al abrirlo en Personajes).", annotations=CREAR)
async def personaje_a_proyecto(personaje: str, proyecto: str) -> dict:
    u = await _usuario_personajes("ver")
    return await _llamar(PJ.a_proyecto, personaje, proyecto, u)


# ───────────── juegos (un juego agrupa mapas como niveles en orden, con recursos y personajes; app/juegos.py) ─────────────

async def _usuario_permisos():
    """El usuario con su rol y permisos por sección (el chat del panel llama a las herramientas sin pasar por el middleware)."""
    u = await _usuario()
    async with db.pool.acquire() as con:
        return await con.fetchrow("SELECT * FROM usuarios WHERE id = $1", u["id"])


async def _juego(con, juego: str, proyecto: str, u, escribir: bool = False):
    from . import juegos as J
    if not juego and proyecto:
        pid = parsear_uuid(proyecto)
        juego = str(await con.fetchval("SELECT x.carpeta_id FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.usuario_id = $2 "
                                       "WHERE x.proyecto_id = $1 AND x.juego", pid, u["id"]) or "") if pid else ""
        if not juego:
            raise ToolError("Ese proyecto no es un nivel de ningún juego tuyo.")
    return await J.cargar(con, juego, u, escribir, True)


def _juego_para_ia(d: dict) -> dict:
    return {"id": d["id"], "titulo": d["nombre"], "subtitulo": d["subtitulo"], "descripcion": d["descripcion"], "instrucciones": d["instrucciones"],
            "niveles": [{"nivel": m["nivel"], "proyecto": m["id"], "mapa": m["mapa_inicial"], "nombre": m["nombre"], "subtitulo": m["subtitulo"],
                         "descripcion": m["descripcion"], "objetivo": m["objetivo"] or "(sin objetivo)",
                         "editor": "%s/editor/?p=%s&m=%s" % (base_enlaces(), m["id"], m["mapa_inicial"])} for m in d["mapas"]],
            "recursos": [{"asset": a["id"], "nombre": a["nombre"], "categoria": a["categoria"], "tamano_m": a["tamano_m"],
                          "uso": "colocar_objetos con tipo 'modelo:<id>' tras anadir_asset_a_proyecto"} for a in d["assets"] if not a["personaje"]],
            "personajes": [{"asset": a["id"], "nombre": a["nombre"], "tamano_m": a["tamano_m"]} for a in d["assets"] if a["personaje"]],
            "avisos": ["El nivel %d no tiene objetivo." % m["nivel"] for m in d["mapas"] if not m["objetivo"]]}


@herramienta(description="Tus juegos. Sin argumentos, la lista (id, título, cuántos niveles). Con juego (id) o proyecto (un nivel), el detalle: "
                      "título, subtítulo, de qué trata, reglas, niveles en orden con su objetivo, recursos (assets) y personajes. Úsalo para "
                      "mantener la coherencia y reutilizar lo del juego antes de crear algo nuevo.", annotations=LEER)
async def ver_juego(juego: str = "", proyecto: str = "") -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        if not juego and not proyecto:
            return {"juegos": [{"id": c["id"], "titulo": c["nombre"], "subtitulo": c["subtitulo"], "niveles": c["n_mapas"], "recursos": c["n_assets"]}
                               for c in await J.lista(u, solo_juegos=True)]}
        async with db.pool.acquire() as con:
            return _juego_para_ia(await J.detalle(con, await _juego(con, juego, proyecto, u), u))
    except HTTPException as e:
        raise ToolError(_msg(e))


@herramienta(description="Crea un juego que agrupa mapas como niveles en orden. proyectos: ids de tus mapas, en el orden de los niveles (cada mapa "
                      "está en un solo juego). Se puede dar título, subtítulo, descripción (de qué trata) e instrucciones (reglas, estilo, escala).",
          annotations=CREAR)
async def crear_juego(titulo: str, subtitulo: str = "", descripcion: str = "", instrucciones: str = "", proyectos: list[str] | None = None) -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        d = await J.crear(u, {"nombre": titulo, "subtitulo": subtitulo, "descripcion": descripcion, "instrucciones": instrucciones,
                              "mapas": proyectos or []}, es_juego=True)
    except HTTPException as e:
        raise ToolError(_msg(e))
    return dict(_juego_para_ia(d), panel="%s/app#juegos?id=%s" % (base_enlaces(), d["id"]))


@herramienta(description="Cambia un juego: título, subtítulo, descripción, instrucciones; añade niveles (anadir_niveles: ids de tus mapas, van al final), "
                      "los reordena (orden: ids de proyecto en el orden nuevo) o cambia los textos de cada nivel (niveles: [{proyecto, nombre?, "
                      "subtitulo?, descripcion?, objetivo?}]). No borra mapas ni publica nada.", annotations=CAMBIAR)
async def cambiar_juego(juego: str, titulo: str | None = None, subtitulo: str | None = None, descripcion: str | None = None,
                        instrucciones: str | None = None, anadir_niveles: list[str] | None = None, orden: list[str] | None = None,
                        niveles: list[dict[str, Any]] | None = None) -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        async with db.pool.acquire() as con, con.transaction():
            f = await _juego(con, juego, "", u, True)
            await J.cambiar(con, f, u, {"nombre": titulo, "subtitulo": subtitulo, "descripcion": descripcion, "instrucciones": instrucciones})
            for pid in anadir_niveles or []:
                await J.anadir_mapa(con, await J.cargar(con, f["id"], u, True), pid, u)
            if orden:
                await J.ordenar(con, f, orden)
            for n in niveles or []:
                if not isinstance(n, dict) or not n.get("proyecto"):
                    raise ToolError("Cada nivel necesita su «proyecto».")
                await J.cambiar_mapa(con, f, str(n["proyecto"]), {k: n.get(k) for k in J.TEXTOS_NIVEL})
            return _juego_para_ia(await J.detalle(con, await J.cargar(con, f["id"], u), u))
    except HTTPException as e:
        raise ToolError(_msg(e))


@herramienta(description="Añade assets (ids de la biblioteca: tuyos o publicados) a los recursos de un juego, p. ej. un modelo que acabas de crear "
                      "para un nivel. Los personajes son assets de categoría «personaje».", annotations=CREAR)
async def anadir_al_juego(juego: str, assets: list[str]) -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        async with db.pool.acquire() as con, con.transaction():
            f = await _juego(con, juego, "", u, True)
            for aid in assets[:50]:
                await J.anadir_asset(con, await J.cargar(con, f["id"], u, True), aid, u, por="ia")
            return _juego_para_ia(await J.detalle(con, await J.cargar(con, f["id"], u), u))
    except HTTPException as e:
        raise ToolError(_msg(e))


app = mcp.streamable_http_app(streamable_http_path="/", stateless_http=True, json_response=True,
                              transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))
