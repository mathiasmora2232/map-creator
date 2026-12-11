"""Servidor MCP de Map Creator (Model Context Protocol): Claude Code, Claude Desktop, Cursor o cualquier cliente MCP manejan la plataforma
con un token de acceso personal (Cuenta → Tokens de acceso). Transporte HTTP «streamable» en /mcp, sin estado.

    claude mcp add --transport http map-creator https://<servidor>/mcp --header "Authorization: Bearer mc_…"

Las herramientas trabajan sobre los datos del servidor con los mismos permisos que la web (dueño, editor, lector). Lo que necesita el
motor 3D del navegador (calcular el terreno, exportar GLB/Unity/Godot) se deja pedido y lo hace el editor al abrir el mapa.
"""
import functools
import inspect
import json
import math
import re
from contextvars import ContextVar
from typing import Any, Literal

from fastapi import HTTPException
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.mcpserver.utilities.types import Image
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations

from . import componentes as COMP
from . import config, db, espacio, oauth, permisos, personajes as PJ, plataforma, texturas
from . import operaciones as OPS
from . import piezas as PZ
from . import ordenar as ORD
from . import publicaciones as PUBL
from . import publicar as PUB
from .rutas import biblioteca as BIB
from .seguridad import auditar, exigir_rol, parsear_uuid, usuario_de_token

INSTRUCCIONES_MODELO = """Un modelo 3D con piezas se guarda en Mis assets, siempre privado (publicar lo decide la persona: publicar_assets). Piezas en metros, con la base del modelo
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

INSTRUCCIONES = """Map Creator es un editor de mapas 3D para juegos (exporta a Unity y Godot) y planos. Cada mapa tiene un id (el que piden
las herramientas como `mapa`) y por dentro un mapa principal (`submapa`, casi nunca hace falta). Coordenadas en metros: X hacia el este, Z hacia
el sur, Y es la altura; el giro es en grados alrededor de Y.

Flujo típico: listar_mapas o crear_mapa → ver_mapa (límites, capas y qué hay) y renderizar_mapa (verlo desde arriba) → buscar_catalogo o
listar_assets → colocar_asset / construir / crear_objeto → editar_objetos → guardar_version antes de cambios grandes. Las escrituras son todo o
nada y quedan en el historial (ver_historial, deshacer); dry_run=true dice qué cambiaría sin tocar nada y si_version {id: v} evita pisar
cambios de otra persona. Lo borrado va a la papelera (restaurar_papelera). El terreno procedural (generar_terreno) y las exportaciones 3D los
calcula el editor del navegador: quedan pedidos y se hacen al abrir el mapa (enlace `editor` de ver_mapa). Publicar (compartir con quien tiene cuenta) solo con publicar_assets y solo si el token tiene el
permiso «Publicar», que la persona activa en la web (Cuenta → Conexiones); nunca por tu cuenta: pruébalo antes con dry_run=true y publica
solo lo que la persona pidió.

""" + plataforma.INSTRUCCIONES_ESPACIO + "\n\n" + INSTRUCCIONES_MODELO


# Los errores de las herramientas son ToolError: el SDK solo pasa al cliente el mensaje de ToolError (los demás salen como
# «Error executing tool …»).

class Verificador:
    """Acepta los dos tipos de token: el personal (`mc_…`, Cuenta → Conexiones) y el de OAuth (`mco_…`, conector de claude.ai)."""
    async def verify_token(self, token: str) -> AccessToken | None:
        if token.startswith("mco_"):
            f = await oauth.usuario_de_acceso(token)
            if f and f["conexion_admin"]:
                return None          # las conexiones con el scope «admin» son solo para /mcp/admin (mcp_admin.py)
            return AccessToken(token=token, client_id="oauth", scopes=[oauth.SCOPE], subject=str(f["id"]),
                               claims={"app": f["app"], "publicar": bool(f["token_publicar"])}) if f else None
        if not token.startswith("mc_"):
            return None
        u = await usuario_de_token(token)
        return AccessToken(token=token, client_id="map-creator", scopes=[oauth.SCOPE], subject=str(u["id"]),
                           claims={"publicar": bool(u["token_publicar"])}) if u else None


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
    **{h: [("mapas", _V)] for h in ("listar_mapas", "ver_mapa", "listar_plantillas", "buscar_catalogo", "listar_objetos", "ver_objeto",
                                     "medir_objetos", "medir_distancias", "altura_terreno", "buscar_espacio_libre", "analizar_mapa", "revisar_mapa",
                                     "renderizar_mapa", "listar_operaciones")},
    **{h: [("mapas", _ED)] for h in ("crear_mapa", "editar_mapa", "duplicar_mapa", "borrar_mapa", "colocar_asset", "crear_objeto", "construir",
                                      "editar_objetos", "editar_vertices", "alinear_objetos", "duplicar_objetos", "borrar_objetos", "agrupar",
                                      "desagrupar", "ordenar_mapa", "marcar_intencional", "bajar_a_caminable", "crear_efectos", "marcar_utilizable", "crear_capa", "editar_capa", "borrar_capa", "generar_terreno", "guardar_version",
                                      "aplicar_operaciones", "deshacer")},
    # de mapa o de asset: basta una sección; la herramienta mira la que toca según los argumentos
    "ver_historial": [(("mapas", "assets"), _V)],
    "restaurar_version": [(("mapas", "assets"), _ED)],
    "restaurar_papelera": [(("mapas", "assets"), _ED)],
    "exportar_mapa": [("mapas", _V), ("exportar", _ED)],
    "importar_mapa": [("mapas", _ED), ("exportar", _ED)],
    "guardar_plantilla": [("mapas", _V), ("biblioteca", "publicar")],      # como POST /api/proyectos/<id>/publicar
    # assets y piezas (la herramienta pide además la sección de la clase: biblioteca/assets o piezas)
    "listar_assets": [(("biblioteca", "assets", "piezas"), _V)],
    "ver_asset": [(("biblioteca", "assets", "piezas"), _V)],
    "renderizar_asset": [(("biblioteca", "assets", "piezas"), _V)],
    "crear_asset": [("assets", _ED)],
    "crear_asset_desde_seleccion": [(("assets", "piezas"), _ED), ("mapas", _V)],
    "editar_asset": [(("assets", "piezas"), _ED)],
    "publicar_assets": [(("assets", "piezas", "personajes"), "publicar")],   # y cada id, el nivel de su sección (publicar.py)
    "aplicar_override_a_prefab": [("piezas", _ED), ("mapas", _ED)],
    **{h: [("piezas", _V), ("mapas", _ED)] for h in ("revertir_instancia", "desvincular_instancia")},
    # personajes
    **{h: [("personajes", _V)] for h in ("buscar_personajes", "leer_personaje", "historial_personaje")},
    **{h: [("personajes", _ED)] for h in ("crear_personaje", "cambiar_personaje", "volver_personaje")},
    "personaje_a_proyecto": [("personajes", _V), ("mapas", _ED)],
    # juegos
    "ver_juego": [("juegos", _V)],
    **{h: [("juegos", _ED)] for h in ("crear_juego", "editar_juego")},
}
# Las marcadas de lectura que, con un argumento, escriben (y piden más nivel): herramienta → (argumento, valor que escribe, requisitos extra).
_ESCRIBE_SI = {"revisar_mapa": ("dry_run", False, [("mapas", _ED)])}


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
        firma = inspect.signature(f)
        # dry_run en todas las que escriben: las que no lo traen lo reciben aquí. Las de _ENSAYO_REAL se ejecutan sin escribir (lo que
        # escribirían se junta en OPS.contexto); el resto solo comprueba permisos y acceso, y lo dice.
        anade_dry = not solo_lee and "dry_run" not in firma.parameters

        @functools.wraps(f)
        async def envuelta(*a, **k):
            dry = bool(k.pop("dry_run", False)) if anade_dry else False
            u = await _usuario()
            try:
                args = firma.bind(*a, **k)
                args.apply_defaults()
                vals = dict(args.arguments)
            except TypeError:
                vals = dict(k)
            pide_mas = bool(extra and vals.get(extra[0]) == extra[1])
            ensayo = dry or vals.get("dry_run") is True
            escribe = not solo_lee and not (extra and not pide_mas) and not ensayo
            _comprobar(u, requisitos + (extra[2] if pide_mas else []))
            if dry and nombre not in _ENSAYO_REAL:
                return await _ensayo_sin_simular(nombre, vals)
            ctx = None if solo_lee else {"via": _via(), "herramienta": nombre, "ensayo": ensayo}
            tok = OPS.contexto.set(ctx)
            try:
                r = await f(*a, **k)
            finally:
                OPS.contexto.reset(tok)
            r = _limpiar_numeros(r)
            if dry:
                return {"ensayo": True, "no_se_guardo_nada": True, "cambiaria": OPS.resumen_cambios((ctx or {}).get("cambios", [])),
                        "respuesta": r}
            lotes = list(((ctx or {}).get("lotes") or {}).values())
            if escribe and isinstance(r, dict) and lotes and not r.get("lote"):
                r["lote"] = lotes[0] if len(lotes) == 1 else lotes      # para deshacer(lote) o verlo en ver_historial
            if escribe:
                detalle = {"herramienta": nombre, "via": "asistente" if usuario_sesion.get() else "mcp"}
                t = None if usuario_sesion.get() else get_access_token()
                if t is not None and t.claims and t.claims.get("app"):
                    detalle["app"] = str(t.claims["app"])[:80]      # escrituras del conector: con el nombre de la app
                if t is not None and t.claims and t.claims.get("admin"):
                    detalle["via"] = "mcp_admin"                    # vía MCP admin (mcp_admin.py), con el nombre del token
                    detalle["token"] = str(t.claims.get("token") or "")[:60]
                for clave in ("mapa", "proyecto", "asset", "pieza", "personaje", "juego"):
                    if isinstance(vals.get(clave), str) and vals[clave]:
                        detalle[clave] = vals[clave][:80]
                async with db.pool.acquire() as con:
                    await auditar(con, "plataforma", "mcp_herramienta", usuario_id=u["id"], detalle=detalle)
            return r
        if anade_dry:
            envuelta.__signature__ = firma.replace(parameters=[*firma.parameters.values(), inspect.Parameter(
                "dry_run", inspect.Parameter.KEYWORD_ONLY, default=False, annotation=bool)])
            envuelta.__annotations__ = {**f.__annotations__, "dry_run": bool}
        return mcp.tool(**opciones)(envuelta)
    return decorar


# Las que se pueden ensayar de verdad: todo lo que escriben pasa por plataforma.escribir o el motor (lo junta OPS.contexto sin escribir).
def _limpiar_numeros(v, hondo: int = 0):
    """Quita el ruido de coma flotante de las respuestas (-16.762999999999998 → -16.763; auditoría 2). 6 decimales: no cambia medidas."""
    if hondo > 40:
        return v
    if isinstance(v, float):
        return round(v, 6) if math.isfinite(v) else v
    if isinstance(v, dict):
        return {k: _limpiar_numeros(x, hondo + 1) for k, x in v.items()}
    if isinstance(v, list):
        return [_limpiar_numeros(x, hondo + 1) for x in v]
    return v


_ENSAYO_REAL = frozenset(("deshacer", "colocar_asset", "crear_objeto", "construir", "agrupar", "desagrupar", "crear_capa", "editar_capa", "borrar_capa",
                          "revertir_instancia", "desvincular_instancia", "aplicar_override_a_prefab", "generar_terreno",
                          "crear_efectos", "marcar_utilizable", "bajar_a_caminable"))


async def _ensayo_sin_simular(nombre: str, vals: dict) -> dict:
    """dry_run de una herramienta que escribe fuera de los documentos del mapa (proyectos, assets, personajes, juegos, versiones): no se
    llama; se comprueban los permisos (ya hechos) y el acceso al mapa si lo nombra."""
    if isinstance(vals.get("mapa"), str) and vals["mapa"]:
        await _mapa(vals["mapa"], vals.get("submapa") or "", escritura=nombre not in ("duplicar_mapa", "guardar_plantilla", "exportar_mapa"))
    return {"ensayo": True, "no_se_guardo_nada": True, "herramienta": nombre, "comprobado": "permisos y acceso",
            "nota": "Esta herramienta no simula el resultado (escribe fuera de los objetos del mapa). Llámala sin dry_run para hacerlo; "
                    "se vuelve atrás con ver_historial y restaurar_version, restaurar_papelera o deshacer."}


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


# ───────────── ayudas comunes de mapas ─────────────

def _via() -> str:
    return "asistente" if usuario_sesion.get() else "mcp"


async def _mapa(mapa: str, submapa: str = "", escritura: bool = False):
    """(usuario, pid, proyecto, rol, id del mapa interno). `mapa` es el id del mapa (proyecto); `submapa`, uno de sus mapas internos
    (por defecto el principal)."""
    u, pid, p, rol = await _proy(mapa, escritura=escritura)
    m = p["mapa_inicial"]
    if submapa and submapa != m:
        async with db.pool.acquire() as con:
            hay = await con.fetchval("SELECT 1 FROM documentos WHERE proyecto_id = $1 AND ((coleccion = 'mapas' AND doc_id = $2) OR "
                                     "(coleccion = 'cambios' AND datos->>'mapa' = $2)) LIMIT 1", pid, submapa)
        if not hay:
            raise ToolError("Ese submapa no existe en este mapa (ver_mapa da la lista).")
        m = submapa
    return u, pid, p, rol, m


def _enlace_editor(pid, m: str) -> str:
    return "%s/editor/?p=%s&m=%s" % (base_enlaces(), pid, m)


async def _ops(u, pid, m: str, ops: list[dict], herramienta: str, dry_run: bool = False, si_version: dict | None = None) -> dict:
    """Escribe con el motor de operaciones (todo o nada; un lote del historial que se deshace con deshacer)."""
    return await _llamar(OPS.aplicar, pid, m, ops, u, via=_via(), herramienta=herramienta, ensayo=dry_run, si_version=si_version)


async def _objetos_mapa(pid, m: str) -> dict:
    """{id del objeto: documento} de los objetos añadidos a ese mapa."""
    async with db.pool.acquire() as con:
        col = await plataforma.leer_col(con, pid, "cambios")
    return {(d.get("id_objeto") or k): d for k, d in col.items() if plataforma._es_objeto(d, m)}


async def _nombres_asset(pid) -> dict:
    """{doc del asset en el mapa: su nombre} (los objetos «modelo:<doc>» se muestran con el nombre, no con el id)."""
    async with db.pool.acquire() as con:
        col = await plataforma.leer_col(con, pid, "assets")
    return {k: str(a.get("nombre")) for k, a in col.items() if isinstance(a, dict) and a.get("nombre")}


async def _utilizables_asset(pid) -> dict:
    """{doc del asset en el mapa: su utilizable} (lo copia a_proyecto desde la biblioteca, o lo pone el editor)."""
    async with db.pool.acquire() as con:
        col = await plataforma.leer_col(con, pid, "assets")
    return {k: a["utilizable"] for k, a in col.items() if isinstance(a, dict) and isinstance(a.get("utilizable"), dict)}


def _catalogo_utilizable(d: dict) -> dict | None:
    """El utilizable de un objeto del catálogo «utilizable:<sub>»."""
    t = str(d.get("tipo") or "")
    if espacio.base_tipo(t) != "utilizable":
        return None
    return COMP.de_catalogo(t.split(":", 1)[1] if ":" in t else str((d.get("datos") or {}).get("subtipo") or ""))


async def _ordenar_nuevos(u, pid, m: str, ids: list[str], agrupar: bool) -> dict | None:
    """Al crear (construir, colocar_asset): cada objeto nuevo a la capa de su tipo y, con agrupar, lo construido en un grupo (las puertas
    y ventanas van al grupo de su pared). Entra en el mismo lote. No falla la creación si no se puede ordenar."""
    if not ids or OPS.en_ensayo():
        return None
    try:
        em = await espacio.cargar(pid, m)
        async with db.pool.acquire() as con:
            grupos = {k: g for k, g in (await plataforma.leer_col(con, pid, "grupos")).items() if isinstance(g, dict) and g.get("mapa") == m}
            capas = await plataforma.leer_col(con, pid, "capas")
        p = ORD.plan_creacion(em, ids, grupos) if agrupar else dict(ORD.plan(em, ids, agrupar=False), grupos=[])
        ops = ORD.operaciones_de(p, capas)
        if not ops:
            return None
        await _ops(u, pid, m, ops, "ordenar")
        return ORD.resumen(p)
    except (ToolError, HTTPException) as e:
        return {"no_se_pudo": _msg(e) if isinstance(e, HTTPException) else str(e)}


def _cursor(cursor: str) -> int:
    try:
        return max(0, int(cursor or 0))
    except ValueError:
        raise ToolError("cursor no válido: usa el «siguiente» que devolvió la llamada anterior.")


def _pagina(lista: list, cursor: str, limite: int, maximo: int = 500) -> tuple[list, str | None]:
    desde, n = _cursor(cursor), max(1, min(maximo, int(limite or 50)))
    trozo = lista[desde:desde + n]
    return trozo, (str(desde + n) if desde + n < len(lista) else None)


def _num_rel(v, actual) -> float | None:
    """Un valor absoluto (número) o relativo («+20», «-1.5») → número; None si no viene."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    t = str(v).strip().replace(",", ".")
    try:
        return (float(actual or 0) + float(t)) if t[:1] in "+-" else float(t)
    except ValueError:
        raise ToolError("«%s» no es un número ni un valor relativo como «+20»." % v)


async def _revision(pid, m: str, ids: list[str]) -> dict:
    """Lo que está mal en esos objetos, sin tocar nada (para corregirlo en el mismo encargo)."""
    if not ids:
        return {"todo_bien": True}
    return espacio.corto(espacio.revisar(await espacio.cargar(pid, m), ids, set()))


async def _espacio(f, *a):
    try:
        return f(*a)
    except HTTPException as e:
        raise ToolError(_msg(e))


# ───────────── cuenta y mapas ─────────────

@herramienta(description="Quién eres en Map Creator: nombre, correo, si eres administrador, tu rol y tu nivel en cada sección (ninguno, ver, "
                      "editar, publicar). Lo que no permite tu nivel, las herramientas lo niegan.", annotations=LEER)
async def quien_soy() -> dict:
    u = await _usuario()
    return {"id": str(u["id"]), "nombre": u["nombre"], "email": u["email"], "admin": u["es_admin"], "rol": permisos.rol_de(u),
            "permisos": permisos.todos(u), "servidor": base_enlaces()}


@herramienta(description="Tus mapas y los compartidos contigo (id, nombre, rol, mapa interno, juego, última edición), del más reciente al más viejo. "
                      "texto filtra por nombre; compartidos=true solo los de otras personas; juego (id o título) solo los niveles de ese juego; "
                      "papelera=true los borrados (se recuperan con restaurar_papelera). Paginado: pasa el «siguiente» como cursor.", annotations=LEER)
async def listar_mapas(texto: str = "", papelera: bool = False, compartidos: bool = False, juego: str = "", limite: int = 50, cursor: str = "") -> dict:
    from .rutas import proyectos as P
    u = await _usuario()
    lista = await P.listar(papelera=papelera, usuario=u)
    ws = plataforma._sin_tilde(texto).split()
    jj = plataforma._sin_tilde(juego)
    sel = [p for p in lista
           if all(w in plataforma._sin_tilde(p["nombre"] + " " + (p.get("descripcion") or "")) for w in ws)
           and (not compartidos or p["rol"] != "dueno")
           and (not juego or (p.get("juego") and jj in (p["juego"]["id"], plataforma._sin_tilde(p["juego"]["titulo"]))))]
    trozo, sig = _pagina(sel, cursor, limite, 200)
    return {"total": len(sel), "siguiente": sig,
            "mapas": [{"id": p["id"], "nombre": p["nombre"], "rol": p["rol"], "mapa_interno": p["mapa_inicial"], "plantilla": p["plantilla"],
                       "juego": p.get("juego"), "actualizado": p["actualizado"], "editor": _enlace_editor(p["id"], p["mapa_inicial"])} for p in trozo]}


@herramienta(description="Crea un mapa. plantilla: 'vacio' (en blanco, con ancho/largo en metros), una plantilla del sistema (complejo, "
                      "parqueadero, casa, oficina…) o el id de una plantilla de listar_plantillas. relieve (solo en blanco): "
                      "'llanura'|'colinas'|'montanas'|'valle'|'isla'|'dunas' — el centro queda plano para construir y el relieve lo rodea; "
                      "se genera al abrir el mapa.", annotations=CREAR)
async def crear_mapa(nombre: str, plantilla: str = "vacio", ancho: float = 120, largo: float = 80,
                     terreno: Literal["cesped", "tierra", "concreto", "asfalto"] = "cesped", relieve: str | None = None,
                     rio: bool = False, vegetacion: float = 3, humedad: float = 0, nieve: float = 0, semilla: int = 0) -> dict:
    from .rutas import proyectos as P
    u = await _usuario()
    gen = {"estilo": relieve, "rio": rio, "densidad": vegetacion, "humedad": humedad, "nieve": nieve, "semilla": semilla} if relieve else None
    try:
        p = await P.crear(P.NuevoProyecto(nombre=nombre, plantilla=plantilla, ancho=ancho, largo=largo, terreno=terreno, generar=gen), u)
    except HTTPException as e:
        raise ToolError(_msg(e))
    return {"id": p["id"], "nombre": p["nombre"], "mapa_interno": p["mapa_inicial"], "editor": _enlace_editor(p["id"], p["mapa_inicial"]),
            "relieve": "se generará al abrir el editor" if gen else None}


@herramienta(description="Detalle de un mapa: límites del suelo base (si es en blanco), qué hay por tipo, capas, grupos, terreno, juego, submapas, "
                      "modelos importados, versiones y el enlace al editor. detalle='completo' añade la lista de grupos y de modelos.", annotations=LEER)
async def ver_mapa(mapa: str, submapa: str = "", detalle: Literal["resumen", "completo"] = "resumen") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    async with db.pool.acquire() as con:
        mapas = await plataforma.leer_col(con, pid, "mapas")
        terr = await plataforma.leer_col(con, pid, "terreno")
        capas = await plataforma.leer_col(con, pid, "capas")
        grupos = {k: g for k, g in (await plataforma.leer_col(con, pid, "grupos")).items() if isinstance(g, dict) and g.get("mapa") == m}
        juego = await con.fetchrow("SELECT c.id, c.nombre FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.es_juego "
                                   "WHERE x.proyecto_id = $1 AND x.juego", pid)
        submapas = sorted({r["m"] for r in await con.fetch("SELECT DISTINCT datos->>'mapa' AS m FROM documentos WHERE proyecto_id = $1 "
                                                             "AND coleccion = 'cambios' AND datos->>'mapa' IS NOT NULL", pid)} | set(mapas))
    objs = await _objetos_mapa(pid, m)
    por_tipo: dict[str, int] = {}
    por_capa: dict[str, int] = {}
    for d in objs.values():
        por_tipo[d.get("tipo") or "?"] = por_tipo.get(d.get("tipo") or "?", 0) + 1
        por_capa[d.get("capa") or "General"] = por_capa.get(d.get("capa") or "General", 0) + 1
    # auditoría 2, alto 5: los límites salen de los bordes de cada objeto (su huella), no de sus centros
    lim = espacio.limites(await espacio.cargar(pid, m))
    md = mapas.get(m) or {}
    hm = terr.get("hm-" + m)
    modelos = await plataforma.tipos_validos(pid)
    out = {"id": str(pid), "nombre": p["nombre"], "descripcion": p["descripcion"], "tu_rol": rol, "mapa_interno": m, "submapas": submapas,
           "plantilla": p["plantilla"],
           "suelo_base_m": {"ancho": md.get("ancho"), "fondo": md.get("largo"), "centro": [0, 0]} if md.get("ancho") else None,
           "limites_objetos": lim,
           "relieve": md.get("generar"), "relieve_generado": bool(md.get("generado")),
           "terreno": {"x0": hm.get("x0"), "z0": hm.get("z0"), "paso_m": hm.get("paso"), "celdas": [hm.get("nx"), hm.get("nz")], "agua": hm.get("agua")} if hm else None,
           "terreno_pendiente": bool(terr.get("gen-" + m)),
           "objetos": {"total": len(objs), "por_tipo": por_tipo},
           "capas": [{"id": k, "nombre": c.get("nombre"), "color": c.get("color"), "visible": c.get("visible", True), "bloqueada": bool(c.get("bloqueada")),
                      "objetos": por_capa.get(c.get("nombre") or "", 0)} for k, c in sorted(capas.items(), key=lambda kc: kc[1].get("orden", 0) if isinstance(kc[1], dict) else 0)
                     if isinstance(c, dict)],
           "grupos": len(grupos), "modelos_unicos": len(modelos),
           "copias_de_modelos": sum(1 for d in objs.values() if str(d.get("tipo") or "").startswith("modelo:")),
           "juego": {"id": str(juego["id"]), "titulo": juego["nombre"]} if juego else None,
           "versiones": (await plataforma.versiones(pid, m))[:10 if detalle == "completo" else 3], "editor": _enlace_editor(pid, m)}
    if por_capa.get("General"):
        out["capas"].insert(0, {"id": None, "nombre": "General", "objetos": por_capa["General"]})
    if detalle == "completo":
        out["grupos"] = [{"id": k, "nombre": g.get("nombre"), "miembros": [str(x)[1:] for x in g.get("miembros") or []]} for k, g in grupos.items()]
        out["modelos"] = modelos
    return out


@herramienta(description="Cambia el nombre, la descripción o el tamaño del suelo base (ancho y largo en metros, solo en mapas en blanco) de un mapa.",
          annotations=CAMBIAR)
async def editar_mapa(mapa: str, nombre: str | None = None, descripcion: str | None = None, ancho: float | None = None, largo: float | None = None,
                      submapa: str = "") -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    out: dict[str, Any] = {"id": str(pid)}
    if nombre is not None or descripcion is not None:
        r = await _llamar(P.cambiar, str(pid), P.CambioProyecto(nombre=nombre, descripcion=descripcion), u)
        out.update(nombre=r["nombre"], descripcion=r["descripcion"])
    if ancho is not None or largo is not None:
        async with db.pool.acquire() as con:
            md = (await plataforma.leer_col(con, pid, "mapas")).get(m)
        if not md or not md.get("ancho"):
            raise ToolError("Este mapa no es en blanco: su suelo lo marca la plantilla y no tiene un tamaño que cambiar.")
        nuevo = dict(md)
        for k, v in (("ancho", ancho), ("largo", largo)):
            if v is not None:
                if not 5 <= float(v) <= 5000:
                    raise ToolError("%s: entre 5 y 5000 metros." % k)
                nuevo[k] = float(v)
        await plataforma.escribir(pid, {"mapas": [(m, nuevo)]}, u["id"])
        out["suelo_base_m"] = {"ancho": nuevo["ancho"], "fondo": nuevo["largo"]}
    return out


@herramienta(description="Hace una copia completa de un mapa (objetos, terreno y archivos) y devuelve la nueva.", annotations=CREAR)
async def duplicar_mapa(mapa: str) -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol = await _proy(mapa)
    r = await _llamar(P.duplicar, str(pid), u)
    return {"id": r["id"], "nombre": r["nombre"], "editor": _enlace_editor(r["id"], r["mapa_inicial"])}


@herramienta(description="Manda un mapa tuyo a la papelera (se recupera con restaurar_papelera).", annotations=CAMBIAR)
async def borrar_mapa(mapa: str) -> dict:
    from .rutas import proyectos as P
    u, pid, p, rol = await _proy(mapa)
    await _llamar(P.borrar, str(pid), False, u)
    return {"papelera": True, "id": str(pid)}


@herramienta(description="Saca cosas de la papelera. mapa sin más: recupera ese mapa borrado (borrar_mapa). Con mapa y objetos (ids de la papelera "
                      "o ids de objeto) o lote (un lote del historial): devuelve esos objetos borrados a su mapa. Sin argumentos de objetos, "
                      "lista la papelera de objetos del mapa. asset: recupera un asset tuyo de la papelera.", annotations=CAMBIAR)
async def restaurar_papelera(mapa: str = "", objetos: list[str] | None = None, lote: int | None = None, asset: str = "",
                             listar: bool = False) -> dict:
    u = await _usuario()
    if asset:
        _comprobar(u, [("assets", _ED)])
        a = await _llamar(BIB.cambiar, asset, u, {"estado": "guardado"})
        return {"asset": {"id": a["id"], "nombre": a["nombre"], "estado": a["estado"], **_enlaces_asset(a["id"])}}
    if not mapa:
        raise ToolError("Pasa mapa (o asset).")
    _comprobar(u, [("mapas", _ED)])
    if objetos is None and lote is None and not listar:
        from .rutas import proyectos as P
        pid = parsear_uuid(mapa)
        async with db.pool.acquire() as con:
            borrado = await con.fetchval("SELECT archivado IS NOT NULL FROM proyectos WHERE id = $1", pid) if pid else None
        if borrado:
            await _llamar(P.restaurar, mapa, u)
            return {"restaurado": mapa, "editor": "%s/editor/?p=%s" % (base_enlaces(), mapa)}
        listar = True
    u, pid, p, rol = await _proy(mapa, escritura=True)
    if listar:
        return {"papelera": await OPS.papelera(pid, None, 200),
                "uso": "restaurar_papelera(mapa, objetos=[id de la papelera u objeto]) o restaurar_papelera(mapa, lote=n)"}
    async with db.pool.acquire() as con:
        filas = await con.fetch("SELECT id, doc_id, datos->>'id_objeto' AS obj, lote_id FROM papelera_objetos WHERE proyecto_id = $1", pid)
    pedidos = {str(x) for x in objetos or []}
    ids = [f["id"] for f in filas if (lote is not None and f["lote_id"] == lote) or str(f["id"]) in pedidos or f["obj"] in pedidos or f["doc_id"] in pedidos]
    if not ids:
        raise ToolError("No hay nada así en la papelera de este mapa (restaurar_papelera(mapa, listar=true) la muestra).")
    return await _llamar(OPS.restaurar, pid, ids, u, _via(), "restaurar_papelera")


@herramienta(description="Plantillas de mapa (las del sistema, las tuyas y las publicadas por otras personas) para crear_mapa(plantilla=<id>).",
          annotations=LEER)
async def listar_plantillas(texto: str = "", limite: int = 30, cursor: str = "") -> dict:
    from .rutas import plantillas as PL
    u = await _usuario()
    ws = [plataforma._sin_tilde(w) for w in texto.split()]
    lista = [p for p in await PL.lista(u) if all(w in plataforma._sin_tilde(p.get("nombre", "") + " " + p.get("descripcion", "")) for w in ws)]
    trozo, sig = _pagina(lista, cursor, limite, 200)
    return {"total": len(lista), "siguiente": sig, "uso": "crear_mapa(nombre, plantilla=<id>)",
            "plantillas": [{"id": p["id"], "nombre": p["nombre"], "descripcion": p.get("descripcion"), "origen": p.get("origen"), "mia": p.get("mia", False),
                            "usos": p.get("usos")} for p in trozo]}


@herramienta(description="Guarda un mapa como plantilla privada en tu biblioteca de mapas (Lo mío). Publicarla lo hace la persona con el botón "
                      "Publicar.", annotations=CREAR)
async def guardar_plantilla(mapa: str, nombre: str, descripcion: str = "") -> dict:
    from .rutas import plantillas as PL
    u, pid, p, rol = await _proy(mapa, escritura=True)
    r = await _llamar(PL.publicar, str(pid), PL.Publicar(nombre=nombre, descripcion=descripcion, visibilidad="privada"), u)
    return {"id": r.get("id"), "nombre": nombre, "objetos": r.get("n_documentos"), "visibilidad": "privada", "uso": "crear_mapa(nombre, plantilla=<id>)"}


# ───────────── leer objetos ─────────────

@herramienta(description="Busca en el catálogo de objetos (muebles, vehículos, señalización, vegetación, estructuras…). Devuelve id, nombre, "
                      "categoría y tamaño en metros. Sin texto, lista por categoría.", annotations=LEER)
async def buscar_catalogo(texto: str = "", categoria: str = "", limite: int = 30) -> dict:
    await _usuario()
    cat = plataforma.catalogo()
    return {"categorias": cat.get("categorias", {}), "objetos": plataforma.buscar_catalogo(texto, categoria, limite)}


@herramienta(description="Lista los objetos añadidos al mapa (no las piezas del mapa base): id, tipo, nombre, posición, giro, tamaño, capa, pieza y "
                      "versión v (para si_version). Filtros: tipo (prefijo), capa (nombre), grupo (id), pieza (id: solo sus copias) y cercanía "
                      "(x, z, radio). Paginado: pasa el «siguiente» como cursor.", annotations=LEER)
async def listar_objetos(mapa: str, tipo: str = "", capa: str = "", grupo: str = "", pieza: str = "", x: float | None = None, z: float | None = None,
                         radio: float = 0, limite: int = 200, cursor: str = "", submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    objs = await _objetos_mapa(pid, m)
    miembros: set | None = None
    if grupo:
        async with db.pool.acquire() as con:
            g = (await plataforma.leer_col(con, pid, "grupos")).get(grupo)
        if not isinstance(g, dict) or g.get("mapa") != m:
            raise ToolError("Ese grupo no existe en este mapa (ver_mapa con detalle='completo' da la lista).")
        miembros = {str(k)[1:] for k in g.get("miembros") or []}
    lista = []
    for i, d in sorted(objs.items()):
        dd, pr = d.get("datos") or {}, d.get("props") or {}
        if tipo and not str(d.get("tipo", "")).startswith(tipo):
            continue
        if capa and (d.get("capa") or "General") != capa:
            continue
        if miembros is not None and i not in miembros:
            continue
        enlace = pr.get("pieza") if isinstance(pr.get("pieza"), dict) else None
        if pieza and (not enlace or str(enlace.get("id")) != pieza):
            continue
        if x is not None and z is not None and radio and math.hypot(_num(dd.get("x")) - x, _num(dd.get("z")) - z) > radio:
            continue
        lista.append({"id": i, "tipo": d.get("tipo"), "nombre": pr.get("nombre"), "x": dd.get("x"), "y": dd.get("y"), "z": dd.get("z"),
                      "giro": dd.get("giroY", 0), "tamano_m": [dd.get("sx"), dd.get("sy"), dd.get("sz")], "capa": d.get("capa") or "General",
                      **({"pieza": {"id": enlace.get("id"), "copia": enlace.get("ins")}} if enlace else {}), "v": OPS.version_de(d)})
    trozo, sig = _pagina(lista, cursor, limite, 2000)
    return {"total": len(lista), "siguiente": sig, "objetos": trozo}


def _num(v) -> float:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0.0


@herramienta(description="Todo de unos objetos (por id, hasta 50): tipo, nombre, capa, datos tal cual, huella en planta y alturas (y0, y1) en metros "
                      "del mundo, vértices en el mundo si es un polígono (suelo, techo, plataforma), propiedades, versión v, enlace a su pieza y si "
                      "esa copia tiene cambios locales.", annotations=LEER)
async def ver_objeto(mapa: str, ids: list[str], submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    objs = await _objetos_mapa(pid, m)
    nombres_asset = await _nombres_asset(pid)
    utiles_asset = await _utilizables_asset(pid)
    out, no = [], []
    for i in [str(x) for x in ids[:50]]:
        d = objs.get(i)
        if not d:
            no.append(i)
            continue
        dd, pr = d.get("datos") or {}, d.get("props") or {}
        o = espacio.objeto(i, d)
        f: dict[str, Any] = {"id": i, "tipo": d.get("tipo"), "nombre": pr.get("nombre"), "capa": d.get("capa") or "General", "datos": dd,
                             "props": {k: v for k, v in pr.items() if k != "pieza"}, "v": OPS.version_de(d)}
        if o:
            f["huella"] = [[round(a, 3), round(b, 3)] for a, b in (o.get("contorno") or o["huella"])]     # la forma real (una estrella), no su envolvente
            f["y0"], f["y1"] = round(o["y0"], 3), round(o["y1"], 3)
            if not isinstance(dd.get("puntos"), list):
                f["esquinas_mundo"] = [[round(c, 3) for c in e] for e in espacio.esquinas(d.get("tipo") or "", dd)]
                if espacio.deformacion(dd):
                    f["deformado"] = True
        if not f["nombre"] and str(d.get("tipo") or "").startswith("modelo:"):
            f["nombre"] = nombres_asset.get(str(d["tipo"])[7:])
        # utilizable (props > asset > catálogo), efecto suelto y efectos pegados (docs/DISENO_UTILIZABLES_EFECTOS.md)
        f["utilizable"] = COMP.utilizable_de(pr, utiles_asset.get(str(d.get("tipo") or "")[7:]) if str(d.get("tipo") or "").startswith("modelo:") else None,
                                             _catalogo_utilizable(d))
        if espacio.base_tipo(d.get("tipo")) == "efecto":
            f["efecto"] = COMP.efecto_de_doc(d)
        if pr.get("efectos"):
            f["efectos"] = COMP.componentes(pr["efectos"])
        if isinstance(dd.get("puntos"), list) or espacio.base_tipo(d.get("tipo")) in ("habitacion", "techo", "fundacion"):
            f["vertices_mundo"] = (await _llamar(OPS.calcular, {"calc": "mundo", "tipo": d.get("tipo") or "", "datos": dd})).get("puntos")
        enlace = pr.get("pieza") if isinstance(pr.get("pieza"), dict) else None
        if enlace:
            copia = [{"id": k, "tipo": x.get("tipo") or "", "datos": x.get("datos") or {}, "props": x.get("props") or {}} for k, x in objs.items()
                     if isinstance((x.get("props") or {}).get("pieza"), dict) and x["props"]["pieza"].get("ins") == enlace.get("ins")]
            r = await _llamar(OPS.calcular, {"calc": "con_cambios", "objetos": copia})
            f["pieza"] = {"id": enlace.get("id"), "version": enlace.get("v"), "copia": enlace.get("ins"), "objetos_de_la_copia": len(copia),
                          "cambios_locales": bool(r.get("si"))}
        out.append(f)
    return {"objetos": out, "no_encontrados": no}


@herramienta(description="Medidas exactas de objetos (por id): tamaño propio, caja que ocupan ya girados y escalados, esquinas en planta, altura del "
                      "suelo debajo, en qué apoyan y a cuánto quedan de ese apoyo. Úsala en vez de calcular a ojo.", annotations=LEER)
async def medir_objetos(mapa: str, ids: list[str], submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return espacio.medir(await espacio.cargar(pid, m), ids[:300])


@herramienta(description="Distancias exactas entre objetos, de centro a centro y de borde a borde (en planta y en 3D), y cuánto se meten si se tocan. "
                      "pares: [[id, id], …]. Con cerca_de=<id>, además sus vecinos más próximos.", annotations=LEER)
async def medir_distancias(mapa: str, pares: list[list[str]] | None = None, cerca_de: str | None = None, limite: int = 10, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return await _espacio(espacio.distancias, await espacio.cargar(pid, m), pares or [], cerca_de, limite)


@herramienta(description="Altura exacta del terreno (y pendiente, y si está bajo el agua o fuera del mapa) en puntos [[x, z], …].", annotations=LEER)
async def altura_terreno(mapa: str, puntos: list[list[float]], submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return await _espacio(espacio.alturas, await espacio.cargar(pid, m), puntos)


@herramienta(description="Sitios libres para un objeto de ancho × fondo (m) lo más cerca posible de (x, z): sin chocar con nada, dentro del mapa, fuera "
                      "del agua y sin mucha cuesta. margen = hueco alrededor; cuantos = cuántos sitios.", annotations=LEER)
async def buscar_espacio_libre(mapa: str, ancho: float, fondo: float, x: float = 0, z: float = 0, radio: float = 30, margen: float = 0.3,
                               giro: float = 0, alto: float = 3, cuantos: int = 3, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return await _espacio(espacio.espacio_libre, await espacio.cargar(pid, m), ancho, fondo, x, z, radio, margen, giro, cuantos, alto)


@herramienta(description="Datos para proponer mejoras de un mapa: qué hay por tipo, problemas de colocación, luces, vegetación, puertas y "
                      "ventanas, zonas vacías y tamaño. No cambia nada.", annotations=LEER)
async def analizar_mapa(mapa: str, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return espacio.analizar(await espacio.cargar(pid, m))


@herramienta(description="Revisa el mapa: objetos que flotan o están hundidos, que se meten unos en otros, fuera del mapa o con un tamaño irreal. "
                      "Las uniones de muros con muros, torres y otras piezas de la muralla no cuentan como choque, cada par sale una vez y lo "
                      "marcado con marcar_intencional se calla (intencionales = cuántos). Por defecto solo informa (dry_run=true); con "
                      "dry_run=false apoya lo que tiene que estar apoyado, pero solo si lo creó el asistente; del resto avisa. ids: solo esos "
                      "(por defecto, todo). Úsala al terminar un encargo.", annotations=CAMBIAR)
async def revisar_mapa(mapa: str, ids: list[str] | None = None, dry_run: bool = True, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    return await espacio.revisar_y_guardar(pid, m, u, ids, None, not dry_run)


@herramienta(description="Marca avisos de revisar_mapa como intencionales (no vuelven a salir; se guarda en el objeto y se deshace con "
                      "deshacer) o, con desmarcar=true, los vuelve a mostrar. avisos: [{clase, id, con?}] tal como los da revisar_mapa.",
          annotations=CAMBIAR)
async def marcar_intencional(mapa: str, avisos: list[dict[str, Any]], desmarcar: bool = False, dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    if not avisos or len(avisos) > 500:
        raise ToolError("Entre 1 y 500 avisos.")
    try:
        marcas = espacio.marcas_nuevas(await espacio.cargar(pid, m), avisos, desmarcar)
    except ValueError as e:
        raise ToolError(str(e))
    ops = [{"op": "editar", "ids": [i], "props": {"revision_ok": v or None}} for i, v in marcas.items()]
    r = await _ops(u, pid, m, ops, "marcar_intencional", dry_run)
    return dict(r, marcados=0 if desmarcar else len(avisos), desmarcados=len(avisos) if desmarcar else 0)


@herramienta(description="Baja al punto caminable más cercano los objetos de juego (llaves, cofres, enemigos, jefes, objetivos, utilizables) "
                      "que están en una ladera de más de 40° del terreno, donde no se llega caminando. Sin ids, todos los del mapa que lo "
                      "necesitan; con ids, solo esos. El punto es terreno con pendiente ≤ 35° (también a 1 m alrededor), dentro del mapa, fuera "
                      "del agua y sin otro objeto encima, lo más cerca posible. revisar_mapa los avisa con la clase «ladera». Se deshace con deshacer.",
          annotations=CAMBIAR)
async def bajar_a_caminable(mapa: str, ids: list[str] | None = None, dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    em = await espacio.cargar(pid, m)
    if not em.t:
        return {"movidos": [], "nota": "El mapa no tiene terreno con relieve: no hay laderas."}
    mirar = [str(i) for i in ids] if ids else list(em.objetos)
    no = [i for i in mirar if i not in em.objetos]
    movidos, sin_sitio, bien = [], [], []
    ops = []
    for i in mirar:
        o = em.objetos.get(i)
        if not o:
            continue
        lad = espacio.en_ladera(em, o)
        if not lad:
            if ids:
                bien.append(i)
            continue
        c = lad["caminable"]
        n = espacio.nombre(o)
        if not c:
            sin_sitio.append({"id": i, "nombre": n, "pendiente": lad["pendiente"]})
            continue
        cx, cz = espacio._centro(o)
        # se mueve el objeto entero lo que hay del centro al punto, y queda apoyado en el terreno
        ops.append({"op": "mover", "ids": [i], "x": round(o["x"] + c["x"] - cx, 4), "z": round(o["z"] + c["z"] - cz, 4), "y": c["y"]})
        movidos.append({"id": i, "nombre": n, "de_pendiente": lad["pendiente"], "a": [c["x"], c["y"], c["z"]], "pendiente": c["pendiente"],
                        "distancia_m": c["distancia"]})
    out = {"movidos": movidos, "sin_sitio": sin_sitio, "no_encontrados": no}
    if ids:
        out["ya_estaban_bien"] = bien
    if not ops:
        return dict(out, nota="Ningún objeto de juego en una ladera de más de 40°." if not sin_sitio else "No encontré un sitio caminable a menos de 40 m.")
    r = await _ops(u, pid, m, ops, "bajar_a_caminable", dry_run)
    return dict(r, **out)


_TAM_EFECTO = {"luz": [0.3, 0.3, 0.3], "foco": [0.3, 0.3, 0.3], "area": [1.2, 0.05, 0.6], "particulas": [1, 1, 1], "estela": [0.3, 0.3, 0.3],
               "decal": [1.5, 0.2, 1.5], "niebla": [8, 3, 8], "postpro": [12, 5, 12]}


@herramienta(description="Crea efectos (hasta 100): estela (trail de armas, vehículos y proyectiles), luz (puntual), foco, area (panel de techo "
                      "que alumbra hacia abajo), particulas (fx.preset: fuego, humo, chispas, polvo, magia), decal (fx.imagen: mancha, grieta, "
                      "quemadura, sangre, musgo, charco, simbolo, flecha), niebla (volumen local) y postpro (volumen de postprocesado: bloom, "
                      "exposicion, contraste, saturacion, temperatura, tinte, vineta, enfoque/desenfoque, oclusion; fx.global=true vale para "
                      "todo el mapa). Cada uno: {clase, fx (campos de la clase; lo que falte va por defecto)} y además: suelto con x, z, y "
                      "opcional (sin ella, en el terreno) , giro y tamano [ancho, alto, fondo] (niebla, postpro, decal, area); o pegado a un "
                      "objeto con en_objeto=<id> y p [x, y, z] en metros desde su base (+x al frente), giro [grados, cabeceo] y tamano: se mueve "
                      "con él (faros de un coche, estela de una espada, humo de una chimenea). Se ven en el editor y salen al exportar a Unity "
                      "(Light, TrailRenderer, ParticleSystem, DecalProjector, Volume) y a Godot. Se deshace con deshacer.", annotations=CREAR)
async def crear_efectos(mapa: str, efectos: list[dict[str, Any]], dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    if not efectos or len(efectos) > 100:
        raise ToolError("Entre 1 y 100 efectos por llamada.")
    em = await espacio.cargar(pid, m)
    objs = None
    sueltos, pegados, errores = [], {}, []
    for j, e in enumerate(efectos):
        if not isinstance(e, dict):
            raise ToolError("#%d: cada efecto es un objeto {clase, …}." % j)
        clase = str(e.get("clase") or "")
        if clase not in COMP.EFECTOS:
            raise ToolError("#%d: la clase «%s» no existe; usa una de %s." % (j, clase, ", ".join(COMP.EFECTOS)))
        if e.get("fx") is not None and not isinstance(e["fx"], dict):
            raise ToolError("#%d: fx tiene que ser un objeto con los campos del efecto." % j)
        if e.get("en_objeto"):
            objs = objs if objs is not None else await _objetos_mapa(pid, m)
            oid = str(e["en_objeto"])
            if oid not in objs:
                raise ToolError("#%d: el objeto %s no está en el mapa." % (j, oid))
            c = COMP.componente({"clase": clase, "p": e.get("p"), "giro": e.get("giro"), "tam": e.get("tamano"), "fx": e.get("fx") or {}})
            pegados.setdefault(oid, []).append(c)
            continue
        try:
            x, z = float(e["x"]), float(e["z"])
        except (KeyError, TypeError, ValueError):
            raise ToolError("#%d: un efecto suelto necesita x y z (o en_objeto para pegarlo a un objeto)." % j)
        tam = e.get("tamano") if isinstance(e.get("tamano"), list) and len(e["tamano"]) == 3 else _TAM_EFECTO[clase]
        try:
            tam = [min(500.0, max(0.02, float(t))) for t in tam]
        except (TypeError, ValueError):
            raise ToolError("#%d: tamano es [ancho, alto, fondo] en metros." % j)
        y = float(e["y"]) if isinstance(e.get("y"), (int, float)) else em.altura(x, z) + (0.0 if clase in ("niebla", "postpro", "decal", "particulas") else 1.5)
        fx = COMP.fx(clase, e.get("fx") or {})
        sub = fx.get("preset") if clase == "particulas" else clase
        datos = {"x": x, "y": y, "z": z, "giroY": float(e.get("giro") or 0) if not isinstance(e.get("giro"), list) else float(e["giro"][0]),
                 "sx": tam[0], "sy": tam[1], "sz": tam[2], "efecto": clase, "fx": fx}
        id_ = plataforma.nuevo_id(m) + "e" + str(j)
        nombre = str(e.get("nombre") or COMP.TABLA["efectos"][clase]["nombre"] + ("" if clase != "particulas" else " (" + str(sub) + ")"))[:80]
        sueltos.append((id_, plataforma.doc_nuevo(m, id_, "efecto:" + str(sub), datos, u["nombre"], {"ia": True, "nombre": nombre, "libre": True})))
    for oid, nuevos in pegados.items():
        ya = COMP.componentes(((objs or {}).get(oid, {}).get("props") or {}).get("efectos") or [])
        if len(ya) + len(nuevos) > COMP.MAX_COMPONENTES:
            raise ToolError("El objeto %s tendría más de %d efectos pegados." % (oid, COMP.MAX_COMPONENTES))
    out: dict[str, Any] = {"ids": [i for i, _ in sueltos], "componentes": sum(len(v) for v in pegados.values()), "errores": errores}
    if dry_run:
        return dict(out, ensayo=True, no_se_guardo_nada=True)
    if sueltos:
        await plataforma.escribir(pid, {"cambios": sueltos}, u["id"])
    if pegados:
        ops = [{"op": "editar", "ids": [oid], "props": {"efectos": COMP.componentes(((objs or {}).get(oid, {}).get("props") or {}).get("efectos") or []) + v}}
               for oid, v in pegados.items()]
        r = await _ops(u, pid, m, ops, "crear_efectos")
        out["lote"] = r.get("lote")
    if sueltos:
        orden = await _ordenar_nuevos(u, pid, m, out["ids"], False)
        if orden:
            out["ordenado"] = orden
    return out


@herramienta(description="Dice si unos objetos (por id, hasta 200) son utilizables con comportamiento o props (decoración estática). "
                      "utilizable: {clase, …campos} con clase arma (tipo, dano, cadencia, municion, cargador, recarga, alcance, proyectil, agarre, "
                      "disparo, estela), vehiculo (tipo, velocidad, aceleracion, asientos, entradas, ruedas [{p, radio, motriz, gira}], camara, "
                      "camara_mira), herramienta (uso, durabilidad, agarre), llave (numero, abre), consumible (efecto, cantidad, duracion) o "
                      "recogible (tipo, valor, apilable, max_pila); comunes peso y recoger. Los puntos van en metros desde la base del objeto "
                      "(+x al frente). Lo que pases gana a lo del asset o del catálogo campo a campo. utilizable=null o \"prop\" lo deja como prop. "
                      "Lo exporta el manifiesto de Unity y Godot. Se deshace con deshacer.", annotations=CAMBIAR)
async def marcar_utilizable(mapa: str, ids: list[str], utilizable: dict[str, Any] | str | None, dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    if not ids or len(ids) > 200:
        raise ToolError("Entre 1 y 200 objetos.")
    if utilizable in (None, False, "", "prop"):
        valor: Any = False
    else:
        bruto = {"clase": utilizable} if isinstance(utilizable, str) else utilizable
        limpio = COMP.utilizable(bruto)
        if limpio is None:
            raise ToolError("utilizable: la clase tiene que ser una de %s (o null para dejarlo como prop)." % ", ".join(COMP.UTILIZABLES))
        valor = {k: limpio[k] for k in bruto if k in limpio}      # solo lo que se pasó: lo demás sigue saliendo del asset o del catálogo
    objs = await _objetos_mapa(pid, m)
    faltan = [str(i) for i in ids if str(i) not in objs]
    if faltan:
        raise ToolError("No están en el mapa: %s." % ", ".join(faltan[:10]))
    ops = []
    for i in [str(x) for x in ids]:
        d = objs[i]
        # «prop»: false si el catálogo o el asset lo harían utilizable; si no, basta con quitar la marca
        v = valor if valor is not False else (False if (_catalogo_utilizable(d) or str(d.get("tipo") or "").startswith("modelo:")) else None)
        ops.append({"op": "editar", "ids": [i], "props": {"utilizable": v}})
    r = await _ops(u, pid, m, ops, "marcar_utilizable", dry_run)
    return dict(r, marcados=len(ops))


@herramienta(description="Ordena un mapa en capas y grupos: cada objeto a la capa de su tipo (Murallas: muros, torres, suelos, techos, puertas, "
                      "ventanas y escaleras; Interiores: lo que está dentro de un edificio; Decoración; Luces; Terreno: vegetación, rocas, "
                      "caminos y agua; crea las que falten) y agrupa cada torre o edificio con sus piezas y lo de dentro, y cada tramo de "
                      "muralla con sus puertas. Sin forzar solo mueve lo que está en «General» y no toca lo que ya está en un grupo. "
                      "agrupar=false solo capas. dry_run=true dice qué haría. Todo o nada; se deshace con deshacer.", annotations=CAMBIAR)
async def ordenar_mapa(mapa: str, forzar: bool = False, agrupar: bool = True, ids: list[str] | None = None, dry_run: bool = False,
                       submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    em = await espacio.cargar(pid, m)
    async with db.pool.acquire() as con:
        grupos = {k: g for k, g in (await plataforma.leer_col(con, pid, "grupos")).items() if isinstance(g, dict) and g.get("mapa") == m}
        capas = await plataforma.leer_col(con, pid, "capas")
    agrupados = {str(x)[1:] for g in grupos.values() for x in (g.get("miembros") or []) if isinstance(x, str) and x.startswith("n")}
    plan = ORD.plan(em, [str(i) for i in ids] if ids else None, agrupados, forzar, agrupar)
    ops = ORD.operaciones_de(plan, capas)
    res = ORD.resumen(plan)
    if not ops:
        return dict(res, nota="Ya estaba ordenado: nada que cambiar.")
    return dict(await _ops(u, pid, m, ops, "ordenar_mapa", dry_run), **res)


@herramienta(description="Imagen PNG del mapa visto desde arriba (norte arriba, este a la derecha): terreno, suelo base, huella de cada objeto "
                      "coloreada por su altura y etiquetas de lo grande. Con x, z y radio (m), solo esa zona. px = lado mayor de la imagen. Las capas "
                      "ocultas no salen (capas_ocultas=true las dibuja).",
          annotations=LEER)
async def renderizar_mapa(mapa: str, x: float | None = None, z: float | None = None, radio: float | None = None, px: int = 900,
                          etiquetas: bool = True, capas_ocultas: bool = False, submapa: str = "") -> list:
    import asyncio
    from . import vista_planta
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    em = await espacio.cargar(pid, m)
    # las capas ocultas no se dibujan, como en el editor (auditoría 2); con capas_ocultas=true, todo
    async with db.pool.acquire() as con:
        capas = await plataforma.leer_col(con, pid, "capas")
    ocultas = {v for k, c in capas.items() if isinstance(c, dict) and c.get("mapa") in (None, m) and c.get("visible") is False
               for v in (k, c.get("id"), c.get("nombre")) if v}
    if ocultas and not capas_ocultas:
        em.objetos = {i: o for i, o in em.objetos.items() if (em.docs.get(i, ("", {}))[1].get("capa") or "General") not in ocultas}
    zona = (float(x), float(z), max(1.0, float(radio))) if x is not None and z is not None and radio else None
    png = await asyncio.to_thread(vista_planta.planta, em, px, zona, etiquetas)
    return [Image(data=png, format="png"), json.dumps(vista_planta.leyenda(em, zona), ensure_ascii=False)]


# ───────────── escribir objetos ─────────────

async def _colocar_pieza(u, pid, m: str, o: dict, j: int, em) -> list[str]:
    _comprobar(u, [("piezas", _V)])
    try:
        x, z = float(o["x"]), float(o["z"])
    except (KeyError, TypeError, ValueError):
        raise ToolError("#%d: faltan x o z" % j)
    y = float(o["y"]) if isinstance(o.get("y"), (int, float)) else em.altura(x, z)
    r = await _llamar(PZ.insertar_en_mapa, u, pid, m, str(o["pieza"]), x, z, y, float(o.get("giro") or 0), via=_via(), herramienta="colocar_asset")
    return r["ids"]


async def _tipo_de_asset(u, pid, aid: str, hechos: dict) -> str:
    """El tipo 'modelo:<doc>' de un asset de la biblioteca en este mapa: el que ya estaba añadido o lo añade ahora."""
    if aid in hechos:
        return hechos[aid]
    _comprobar(u, [(("biblioteca", "assets"), _V)])
    async with db.pool.acquire() as con:
        docs = await plataforma.leer_col(con, pid, "assets")
    ya = next((k for k, d in docs.items() if isinstance(d, dict) and d.get("biblioteca") == aid and d.get("tipo") == "modelo"), None)
    if not ya and OPS.en_ensayo():
        return ""       # ensayo: no se copia el asset al mapa (eso escribe archivos); lo dice colocar_asset
    hechos[aid] = "modelo:" + ya if ya else (await _llamar(BIB.a_proyecto, aid, str(pid), u))["tipo_para_colocar"]
    return hechos[aid]


@herramienta(description="Coloca cosas en el mapa (hasta 500), cada una con UNO de: tipo (id de buscar_catalogo o 'modelo:<id>' de un modelo ya "
                      "importado), asset (id de listar_assets clase modelo: se añade al mapa si hace falta) o pieza (id de listar_assets clase "
                      "pieza: sus objetos quedan enlazados a ella). Además x, z, y opcional (sin ella se apoya en el terreno; nunca queda por "
                      "debajo del terreno salvo en_alto), giro (grados), escala (1 = normal), nombre, en_alto=true (va en el aire a propósito) y "
                      "datos (campos propios del tipo, p. ej. color). Devuelve los ids y revision con lo que quedó mal.", annotations=CREAR)
async def colocar_asset(mapa: str, objetos: list[dict[str, Any]], submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    if not objetos or len(objetos) > 500:
        raise ToolError("Entre 1 y 500 cosas por llamada.")
    hechos: dict[str, str] = {}
    sueltos, ids, errores = [], [], []
    em = None
    for j, o in enumerate(objetos):
        if not isinstance(o, dict):
            errores.append("#%d: tiene que ser un objeto" % j)
        elif o.get("pieza"):
            em = em or await espacio.cargar(pid, m)
            ids += await _colocar_pieza(u, pid, m, o, j, em)
        elif o.get("asset"):
            t = await _tipo_de_asset(u, pid, str(o["asset"]), hechos)
            if t:
                sueltos.append(dict(o, tipo=t))
            else:
                errores.append("#%d: (ensayo) el asset %s se añadiría al mapa y se colocaría aquí" % (j, o["asset"]))
        else:
            sueltos.append(o)
    if sueltos:
        r = await _llamar(plataforma.colocar, pid, m, sueltos, u)
        ids += r["ids"]
        errores += r["errores"]
    orden = await _ordenar_nuevos(u, pid, m, ids, False)
    return {"colocados": len(ids), "ids": ids, "errores": errores, "revision": await _revision(pid, m, ids), **({"ordenado": orden} if orden else {})}


async def _plataforma(u, pid, m: str, puntos, x: float, z: float, ancho: float, fondo: float, y, grosor, color, nombre) -> str:
    """Una plataforma (objeto `fundacion` del editor, ver construccion/fundaciones.ts): rectángulo o polígono con puntos del mundo."""
    em = await espacio.cargar(pid, m)
    d: dict[str, Any] = {"forma": "rect", "giroY": 0, "espesor": 0.2, "base": "macizo", "borde": "recto", "matSup": "concreto",
                         "colorSup": color or "#b9b4aa", "matLat": "concreto", "colorLat": "#8f8a80"}
    if puntos:
        try:
            P = [(float(a), float(b)) for a, b in puntos]
        except (TypeError, ValueError):
            raise ToolError("puntos: [[x, z], …] en metros.")
        if len(P) < 3:
            raise ToolError("Un polígono necesita al menos 3 puntos.")
        x0, x1, z0, z1 = min(a for a, _ in P), max(a for a, _ in P), min(b for _, b in P), max(b for _, b in P)
        x, z = (x0 + x1) / 2, (z0 + z1) / 2
        d.update(forma="poligono", puntos=[[round(a - x, 3), round(b - z, 3)] for a, b in P], sx=round(x1 - x0, 3), sz=round(z1 - z0, 3))
    else:
        d.update(sx=max(0.1, float(ancho)), sz=max(0.1, float(fondo)))
    elev = max(0.0, float(grosor)) if grosor is not None else 0.5
    d.update(x=x, z=z, y=float(y) if y is not None else em.altura(x, z), elevacion=elev, sy=max(0.02, elev))
    id_ = plataforma.nuevo_id(m) + "p"
    await plataforma.escribir(pid, {"cambios": [(id_, plataforma.doc_nuevo(m, id_, "fundacion", d, u["nombre"], {"ia": True, "nombre": str(nombre or "Plataforma")[:80]}))]}, u["id"])
    return id_


@herramienta(description="Crea un objeto de forma libre. suelo, techo o plataforma: con puntos [[x, z], …] (polígono en metros del mundo) o con "
                      "forma (rectangulo, poligono = N lados, estrella, triangulo, redondear = esquinas redondeadas) centrada en x, z con ancho, "
                      "fondo, lados, puntas, interno (estrella: proporción del radio, 0.05–0.95, o en % 5–95), radio y segmentos (redondear). y = altura de la base, grosor (m), color, "
                      "material, nombre, capa. pared: de (x1, z1) a (x2, z2) con alto, grosor y tipo (como en construir).", annotations=CREAR)
async def crear_objeto(mapa: str, tipo: Literal["suelo", "techo", "plataforma", "pared"], puntos: list[list[float]] | None = None,
                       forma: Literal["", "rectangulo", "poligono", "estrella", "triangulo", "redondear"] = "", x: float = 0, z: float = 0,
                       ancho: float = 4, fondo: float = 4, lados: int | None = None, puntas: int | None = None, interno: float | None = None,
                       radio: float | None = None, segmentos: int | None = None, y: float | None = None, grosor: float | None = None,
                       color: str | None = None, material: str | None = None, nombre: str | None = None, capa: str | None = None,
                       x1: float | None = None, z1: float | None = None, x2: float | None = None, z2: float | None = None,
                       alto: float | None = None, tipo_pared: str | None = None, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    ids: list[str]
    # auditoría 2, medio 13: medidas imposibles se rechazan (antes un ancho de −3 o un fondo de 0 pasaban el dry_run como «todo bien»)
    medidas = [("grosor", grosor), ("alto", alto)] + ([("ancho", ancho), ("fondo", fondo)] if tipo != "pared" and not puntos else [])
    malas = ["%s = %s" % (k, v) for k, v in medidas if v is not None and not (math.isfinite(v) and v > 0)]
    if malas:
        raise ToolError("Medidas no válidas (%s): tienen que ser mayores que 0, en metros. No se creó nada." % ", ".join(malas))
    if tipo == "pared":
        if None in (x1, z1, x2, z2):
            raise ToolError("Una pared necesita x1, z1, x2 y z2.")
        tramo = {"x1": x1, "z1": z1, "x2": x2, "z2": z2, **{k: v for k, v in (("alto", alto), ("grosor", grosor), ("y", y), ("color", color),
                                                                               ("tipo", tipo_pared), ("nombre", nombre)) if v is not None}}
        r = await _llamar(plataforma.paredes, pid, m, [tramo], u)
        ids = r["ids"]
    elif tipo == "plataforma":
        ids = [await _plataforma(u, pid, m, puntos, x, z, ancho, fondo, y, grosor, color, nombre)]
    else:
        pieza = {"x": x, "z": z, **({"puntos": puntos} if puntos else {"ancho": ancho, "fondo": fondo}),
                 **{k: v for k, v in (("y", y), ("grosor", grosor), ("color", color), ("nombre", nombre)) if v is not None}}
        r = await _llamar(plataforma.construir, pid, m, [pieza] if tipo == "suelo" else [], [pieza] if tipo == "techo" else [], [], u)
        ids = r["ids"]
    ops: list[dict] = []
    if forma and forma != "rectangulo" and tipo != "pared":
        for i in ids:
            ops.append({"op": "forma", "id": i, "forma": forma, "ancho": ancho, "fondo": fondo,
                        **{k: v for k, v in (("lados", lados), ("puntas", puntas), ("interno", interno), ("radio", radio), ("segmentos", segmentos)) if v is not None}})
    if material or capa:
        ops.append({"op": "editar", "ids": ids, **({"datos": {"material": material}} if material else {}), **({"capa": capa} if capa else {})})
    if ops and OPS.en_ensayo():
        return {"ids": ids, "despues": "se le aplicaría: " + ", ".join(o["op"] for o in ops)}
    if ops:
        try:
            await _ops(u, pid, m, ops, "crear_objeto")
        except ToolError:
            await plataforma.borrar(pid, ids, u)       # todo o nada: sin forma no se deja a medias
            raise
    return {"ids": ids, "revision": await _revision(pid, m, ids)}


@herramienta(description="Construye lo compuesto, cada cosa editable por separado. paredes: rectas de (x1, z1) a (x2, z2); opcional alto (m, 2.6), "
                      "grosor (m, 0.15), y (base), color (#rrggbb), nombre, tipo (bajo = medio muro de 1 m con albardilla, tabique, bloque, exterior, malla, "
                      "reja); encadena las esquinas para una habitación cerrada (los extremos a < 30 cm se juntan solos). Donde una escalera llega a un "
                      "piso o techo se abre solo el hueco: no lo imites con piezas. piso/techo: x, z (centro), ancho, fondo, o puntos [[x, z], …]; y "
                      "(techo: altura de los aleros), grosor, color, nombre; techo.forma: plano, una_pendiente, dos_aguas, cuatro_aguas, galpon, "
                      "industrial; inclinacion. escalera: x, z (pie), giro (grados, 0 = sube hacia +X, 90 = hacia −Z), alto (lo que sube: hasta el "
                      "piso de arriba), llegada ([x, z] del borde del piso de arriba: termina ahí y sube desde el pie hacia ella), "
                      "preset (" + ", ".join(plataforma.PRESETS_ESCALERA) + "), ancho, forma (recta, L, U, caracol), lado (izq, der: hacia dónde gira), "
                      "barandas (ninguna, izq, der, ambas), baranda (estilo: " + ", ".join(plataforma.ESTILOS_BARANDA) + "), y. Los peldaños se calculan "
                      "solos (≤ 18 cm, descanso cada 16). Un sótano: escalera con y = −profundidad y alto = profundidad, y un piso a esa y (el piso de "
                      "arriba se abre solo). puerta: pared (id de una pared, de esta misma llamada no: créala antes), u (metros desde el centro de la "
                      "pared, a lo largo), ancho, alto, estilo (" + ", ".join(plataforma.ESTILOS_PUERTA) + "; garaje: persiana = enrollable, seccional, "
                      "basculante), auto (si/no: se abre sola al acercarse en Caminar; por defecto sí en garaje y corredizas), abre_al_otro_lado, color, "
                      "hoja, nombre: la pared le abre el hueco sola. trampilla: x, z, y (la cara de arriba del piso), ancho, largo, giro, tipo "
                      "(trampilla con escalerilla, lisa, sotano = puerta de sótano de dos hojas), fondo (largo de la escalerilla): abre su hueco en el "
                      "piso. balcon (en vez de cajas): tipo (balcon: sale de una pared; terraza: baranda en los bordes de un piso; pasarela: une dos "
                      "pisos; almena: encima de un muro), pared (id), u, lado (izq = +Z de la pared, der), nivel (altura del piso del balcón; por "
                      "defecto la base de la pared), ancho, fondo, preset (" + ", ".join(plataforma.PRESETS_BALCON) + "), baranda, puerta (false = sin "
                      "salida; si no, abre puerta o vano), piso (terraza: id), desde y hasta ([x, y, z], pasarela). En el editor además se pega a las "
                      "paredes y pisos de al lado. Puertas medieval, porton_castillo (con arco de piedra) y moderna admiten hojas (1 o 2). "
                      "ventana: pared (id), u, ancho, alto, alfeizar (altura del borde de abajo), modelo ("
                      + ", ".join(m or "clasica" for m in plataforma.MODELOS_VENTANA) + "; arco = medio punto de piedra, medieval = emplomada, aspillera "
                      "= saetera de castillo), color, hoja (contraventanas): solo en muros EXTERIORES (las de un muro con techo a los dos lados se "
                      "niegan) y con la cara de fuera hacia fuera sola. Para puertas y ventanas usa esto, no modelos hechos con crear_asset.",
          annotations=CREAR)
async def construir(mapa: str, paredes: list[dict[str, Any]] | None = None, pisos: list[dict[str, Any]] | None = None,
                    techos: list[dict[str, Any]] | None = None, escaleras: list[dict[str, Any]] | None = None,
                    puertas: list[dict[str, Any]] | None = None, trampillas: list[dict[str, Any]] | None = None,
                    balcones: list[dict[str, Any]] | None = None, ventanas: list[dict[str, Any]] | None = None, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    ids: list[str] = []
    out: dict[str, Any] = {}
    if paredes:
        r = await _llamar(plataforma.paredes, pid, m, paredes, u)
        ids += r["ids"]
        out["paredes"] = r["ids"]
        out.update({k: v for k, v in r.items() if k not in ("ids",)})
    resto = [pisos, techos, escaleras, puertas, trampillas, balcones, ventanas]
    if any(resto):
        r = await _llamar(plataforma.construir, pid, m, pisos or [], techos or [], escaleras or [], u, puertas or [], trampillas or [],
                          balcones or [], ventanas or [])
        ids += r["ids"]
        out.update({k: v for k, v in r.items() if k != "ids"})
    if not ids and not paredes and not any(resto):
        raise ToolError("No pediste nada que construir.")
    orden = await _ordenar_nuevos(u, pid, m, ids, True)
    return dict(out, ids=ids, revision=await _revision(pid, m, ids), **({"ordenado": orden} if orden else {}))


def _ops_de_cambio(c: dict, i: str, d: dict, em) -> list[dict]:
    """Un cambio de editar_objetos sobre un objeto → operaciones del motor (escalar, girar, mover, editar), con la regla del terreno:
    al moverlo en planta sigue igual de alto sobre el terreno y nunca queda por debajo salvo en_alto."""
    dd, pr = d.get("datos") or {}, d.get("props") or {}
    ops: list[dict] = []
    f = c.get("escala")
    if f is not None and not (isinstance(f, (int, float)) and not isinstance(f, bool) and f > 0):
        raise ToolError("escala = %r: tiene que ser un número mayor que 0 (1 = igual)." % (f,))
    if isinstance(f, (int, float)) and not isinstance(f, bool) and f > 0 and f != 1:
        ops.append({"op": "escalar", "ids": [i], "factores": [f, f, f], "ancla": [0, -1, 0]})
    tam = c.get("tamano")
    if isinstance(tam, dict):
        for eje in ("x", "y", "z"):
            if tam.get(eje) is not None:
                ops.append({"op": "escalar", "ids": [i], "eje": eje, "valor": tam[eje],
                            "ancla": c.get("ancla") or ("min" if eje == "y" else "centro")})
    if c.get("giro") is not None:
        g = c["giro"]
        if isinstance(g, str) and g.strip()[:1] in "+-":
            delta = _num_rel(g, 0) or 0.0
        else:
            delta = (_num_rel(g, 0) or 0.0) - _num(dd.get("giroY"))
        if abs(delta) > 1e-9:
            ops.append({"op": "girar", "ids": [i], "grados": delta, "pivote": c.get("pivote") or "propio"})
    x0, y0, z0 = dd.get("x"), dd.get("y"), dd.get("z")
    nx, ny, nz = _num_rel(c.get("x"), x0), _num_rel(c.get("y"), y0), _num_rel(c.get("z"), z0)
    for k, v in (("dx", 0), ("dy", 1), ("dz", 2)):
        if isinstance(c.get(k), (int, float)) and not isinstance(c.get(k), bool):
            base = [nx if nx is not None else x0, ny if ny is not None else y0, nz if nz is not None else z0][v]
            val = _num(base) + float(c[k])
            nx, ny, nz = [val if j == v else w for j, w in enumerate((nx, ny, nz))]
    libre = c["en_alto"] if isinstance(c.get("en_alto"), bool) else bool(pr.get("libre"))
    if em is not None and not libre and all(isinstance(v, (int, float)) for v in (x0, y0, z0)):
        xf, zf = (nx if nx is not None else x0), (nz if nz is not None else z0)
        s1 = em.altura(xf, zf)
        if ny is None and (xf, zf) != (x0, z0):
            ny = y0 + s1 - em.altura(x0, z0)
        if (ny if ny is not None else y0) < s1 - 0.01:
            ny = s1
    mov = {k: round(v, 4) for k, v in (("x", nx), ("y", ny), ("z", nz)) if v is not None}
    if mov:
        ops.append({"op": "mover", "ids": [i], **mov})
    try:
        datos = plataforma.datos_seguros(c.get("datos"), dd)
    except HTTPException as e:
        raise ToolError("%s: %s" % (i, _msg(e)))
    for k in ("material", "color"):
        if c.get(k):
            datos[k] = c[k]
    props: dict[str, Any] = {}
    if isinstance(c.get("en_alto"), bool):
        props["libre"] = c["en_alto"]
    if isinstance(c.get("animacion"), str) and c["animacion"]:      # personajes: = editar_objetos(animacion) del editor
        props["animacion"] = c["animacion"][:20]
    ed = {**({"datos": datos} if datos else {}), **({"props": props} if props else {}),
          **({"nombre": str(c["nombre"])[:80]} if c.get("nombre") else {}), **({"capa": c["capa"]} if c.get("capa") else {})}
    if ed:
        ops.append({"op": "editar", "ids": [i], **ed})
    return ops


@herramienta(description="Cambia objetos en lote, todo o nada. Cada cambio: id (o ids) y lo que cambia: x, y, z (metros, o relativo «+2», «-0.5»), "
                      "dx, dy, dz (desplazamiento), giro (grados; «+90» suma) con pivote ('propio', 'centro' o [x, z]), escala (factor, 1 = igual), "
                      "tamano {x?, y?, z?} (medida final en metros o «+0.2») con ancla (min, centro, max: el lado que queda quieto), nombre, capa, "
                      "material, color, datos (campos del tipo), en_alto, animacion (personajes). Sin y, al moverlo en planta sigue igual de alto "
                      "sobre el terreno. dry_run=true dice qué cambiaría; si_version {id: v} evita pisar cambios ajenos. Devuelve el lote "
                      "(deshacer), la versión nueva de cada objeto y revision.", annotations=CAMBIAR)
async def editar_objetos(mapa: str, cambios: list[dict[str, Any]], dry_run: bool = False, si_version: dict[str, str] | None = None,
                         submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    if not cambios or len(cambios) > 500:
        raise ToolError("Entre 1 y 500 cambios por llamada.")
    objs = await _objetos_mapa(pid, m)
    em = await espacio.cargar(pid, m)
    ops, no, tocados = [], [], []
    for c in cambios:
        if not isinstance(c, dict):
            raise ToolError("Cada cambio es un objeto {id, …}.")
        for i in [str(x) for x in (c.get("ids") or [c.get("id")]) if x]:
            if i not in objs:
                no.append(i)
                continue
            ops += _ops_de_cambio(c, i, objs[i], em)
            tocados.append(i)
    if not ops:
        return {"cambios": 0, "no_encontrados": no, "nota": "Nada que cambiar."}
    r = await _ops(u, pid, m, ops, "editar_objetos", dry_run, si_version)
    return dict(r, no_encontrados=no, revision=await _revision(pid, m, tocados) if not dry_run else None)


@herramienta(description="Edita los vértices de cualquier objeto, todo o nada. Suelos, techos y plataformas (una plataforma rectangular "
                      "pasa sola a polígono): accion 'mover' (indice, x, z en metros del mundo o relativos «+1», o dx, dz), 'insertar' (arista = "
                      "índice del punto donde empieza el lado, t = fracción 0–1 a lo largo o x, z exactos) o 'quitar' (indice; quedan al menos 3). "
                      "Cualquier otro objeto (muro, torre, modelo, caja…) se edita como «deformar caja»: sus 8 esquinas, índice = x + 2·y + 4·z "
                      "(0 = izquierda, abajo, atrás; 7 = derecha, arriba, delante); 'mover' (o 'deformar') con indice o esquina y x, y, z del mundo "
                      "(o «+n») o dx, dy, dz: el objeto se deforma entero, también en altura; 'recto' quita la deformación. 'restar' abre un hueco: "
                      "en un suelo o techo (puntos [[x, z]…], o x, z con ancho y fondo o radio; vidrio=true en techo) o en un muro (u o x, z, con "
                      "ancho, alto, alfeizar). ver_objeto da los vértices (vertices_mundo) o las esquinas (esquinas_mundo).", annotations=CAMBIAR)
async def editar_vertices(mapa: str, cambios: list[dict[str, Any]], dry_run: bool = False, si_version: dict[str, str] | None = None,
                          submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    objs = await _objetos_mapa(pid, m)
    ops = []
    for c in cambios or []:
        acc = c.get("accion") if isinstance(c, dict) else None
        base = {k: v for k, v in c.items() if k != "accion"} if isinstance(c, dict) else {}
        d = objs.get(str(base.get("id") or ""))
        con_puntos = bool(d) and espacio.base_tipo(d.get("tipo")) in ("habitacion", "techo", "fundacion")
        if acc in ("deformar", "esquina") or (acc == "mover" and d is not None and not con_puntos):
            if "esquina" not in base and "indice" in base:
                base["esquina"] = base.pop("indice")
            ops.append(dict(base, op="deformar"))
        elif acc == "recto":
            ops.append({"op": "deformar", "id": base.get("id"), "quitar": True})
        elif acc == "restar":
            ops.append(dict(base, op="restar"))
        elif acc == "mover":
            ops.append(dict(base, op="mover_vertice"))
        elif acc == "insertar":
            ops.append(dict(base, op="insertar_vertice"))
        elif acc == "quitar":
            ops.append(dict(base, op="quitar_vertice"))
        else:
            raise ToolError("accion: mover, insertar, quitar, deformar, recto o restar.")
    if not ops:
        raise ToolError("Pasa al menos un cambio.")
    return await _ops(u, pid, m, ops, "editar_vertices", dry_run, si_version)


@herramienta(description="Alinea objetos con precisión. eje 'x' o 'z' = la coordenada que se iguala; modo 'centro', 'min' o 'max' (por el borde) o "
                      "'repartir' (distribuye: mismo hueco entre bordes a lo largo del eje). separacion (m) los pone en fila con ese hueco. "
                      "referencia = id que no se mueve.", annotations=CAMBIAR)
async def alinear_objetos(mapa: str, ids: list[str], eje: Literal["x", "z"], modo: Literal["centro", "min", "max", "repartir"] = "centro",
                          separacion: float | None = None, referencia: str | None = None, dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    r = await _espacio(espacio.alinear, await espacio.cargar(pid, m), ids[:300], eje, modo, separacion, referencia)
    if r["cambios"]:
        ops = [{"op": "mover", "ids": [c["id"]], **{k: c[k] for k in ("x", "y", "z") if k in c}} for c in r["cambios"]]
        r.update({k: v for k, v in (await _ops(u, pid, m, ops, "alinear_objetos", dry_run)).items() if k != "cambios"})
    return dict(r, revision=await _revision(pid, m, ids[:300]) if not dry_run else None)


@herramienta(description="Duplica objetos: copias (1–50) desplazadas dx, dz metros cada una respecto a la anterior. Las copias de una pieza siguen "
                      "enlazadas a ella. Devuelve los ids nuevos.", annotations=CREAR)
async def duplicar_objetos(mapa: str, ids: list[str], dx: float = 1, dz: float = 0, copias: int = 1, dry_run: bool = False, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    r = await _ops(u, pid, m, [{"op": "duplicar", "ids": [str(i) for i in ids], "dx": dx, "dz": dz, "copias": copias}], "duplicar_objetos", dry_run)
    return dict(r, ids=r.get("creados") or [], revision=await _revision(pid, m, r.get("creados") or []) if not dry_run else None)


@herramienta(description="Borra objetos añadidos por id (no toca el mapa base); las puertas y ventanas de una pared borrada se van con ella. Van a "
                      "la papelera del mapa (restaurar_papelera) y el lote se puede deshacer.", annotations=CAMBIAR)
async def borrar_objetos(mapa: str, ids: list[str], dry_run: bool = False, si_version: dict[str, str] | None = None, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    objs = await _objetos_mapa(pid, m)
    hay = [str(i) for i in ids if str(i) in objs]
    no = sorted({str(i) for i in ids} - set(hay))
    if not hay:
        return {"borrados": [], "no_encontrados": no}
    r = await _ops(u, pid, m, [{"op": "borrar", "ids": hay}], "borrar_objetos", dry_run, si_version)
    return dict(r, no_encontrados=no)


@herramienta(description="Agrupa objetos (se mueven y seleccionan juntos en el editor). Devuelve el id del grupo.", annotations=CREAR)
async def agrupar(mapa: str, ids: list[str], nombre: str = "", submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    r = await _ops(u, pid, m, [{"op": "agrupar", "ids": [str(i) for i in ids], **({"nombre": nombre} if nombre else {})}], "agrupar")
    return dict(r, grupo=(r.get("resultados") or [None])[0])


@herramienta(description="Deshace un grupo (los objetos se quedan donde están).", annotations=CAMBIAR)
async def desagrupar(mapa: str, grupo: str, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    return await _ops(u, pid, m, [{"op": "desagrupar", "grupo": grupo}], "desagrupar")


@herramienta(description="Crea una capa del mapa: nombre, color (#rrggbb), visible, bloqueada, orden. Los objetos se pasan a ella con "
                      "editar_objetos(capa) o al colocarlos.", annotations=CREAR)
async def crear_capa(mapa: str, nombre: str, color: str | None = None, visible: bool | None = None, bloqueada: bool | None = None,
                     orden: float | None = None) -> dict:
    u, pid, p, rol, m = await _mapa(mapa, escritura=True)
    extra = {k: v for k, v in (("color", color), ("visible", visible), ("bloqueada", bloqueada), ("orden", orden)) if v is not None}
    r = await _ops(u, pid, m, [{"op": "crear_capa", "nombre": nombre, **extra}], "crear_capa")
    return dict(r, capa=(r.get("resultados") or [None])[0])


@herramienta(description="Cambia una capa (id o nombre): nombre (los objetos la siguen), color, visible, bloqueada, orden.", annotations=CAMBIAR)
async def editar_capa(mapa: str, capa: str, nombre: str | None = None, color: str | None = None, visible: bool | None = None,
                      bloqueada: bool | None = None, orden: float | None = None) -> dict:
    u, pid, p, rol, m = await _mapa(mapa, escritura=True)
    extra = {k: v for k, v in (("nombre", nombre), ("color", color), ("visible", visible), ("bloqueada", bloqueada), ("orden", orden)) if v is not None}
    return await _ops(u, pid, m, [{"op": "editar_capa", "capa": capa, **extra}], "editar_capa")


@herramienta(description="Borra una capa; sus objetos pasan a destino (otra capa) o a «General». No borra objetos.", annotations=CAMBIAR)
async def borrar_capa(mapa: str, capa: str, destino: str | None = None) -> dict:
    u, pid, p, rol, m = await _mapa(mapa, escritura=True)
    return await _ops(u, pid, m, [{"op": "borrar_capa", "capa": capa, **({"destino": destino} if destino else {})}], "borrar_capa")


@herramienta(description="Las operaciones del motor de edición (para aplicar_operaciones): nombre, familia, descripción y esquema de sus "
                      "parámetros. Unidades: metros y grados; donde lo dice, un texto «+20» suma a lo que hay.", annotations=LEER)
async def listar_operaciones(familia: str = "") -> dict:
    reg = await _llamar(OPS.registro)
    return {"operaciones": [o for o in reg if not familia or o.get("familia") == familia]}


# piezas: qué nivel de la sección «Piezas» piden sus operaciones (además de editar el mapa)
_OPS_PIEZAS = {"insertar_pieza": _V, "actualizar_copias": _V, "revertir_copia": _V, "desvincular_copia": _V, "aplicar_copia": _ED}


@herramienta(description="Aplica una lista de operaciones del motor (ver listar_operaciones) a los objetos de un mapa, todo o nada: si una "
                      "falla no se aplica ninguna y se dice cuál y por qué. Cada objeto devuelto lleva su versión (objetos: {id: v}); "
                      "pásala en si_version para no pisar cambios de otra persona. dry_run=true dice qué cambiaría sin tocar nada. "
                      "Devuelve el lote del historial (se deshace con deshacer).", annotations=CAMBIAR)
async def aplicar_operaciones(mapa: str, operaciones: list[dict[str, Any]], dry_run: bool = False,
                              si_version: dict[str, str] | None = None, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=not dry_run)
    for o in operaciones or []:
        nivel = _OPS_PIEZAS.get(o.get("op")) if isinstance(o, dict) else None
        if nivel:
            _comprobar(u, [("piezas", nivel)])
    return await _ops(u, pid, m, operaciones, "aplicar_operaciones", dry_run, si_version)


@herramienta(description="Deshace un cambio hecho por el MCP o el asistente: el lote indicado o, sin lote, el último que no esté deshecho. Solo "
                      "si nadie tocó después esos objetos (si no, dice cuáles).", annotations=CAMBIAR)
async def deshacer(mapa: str, lote: int | None = None) -> dict:
    u, pid, p, rol = await _proy(mapa, escritura=True)
    if lote is None:
        lotes = [x for x in await OPS.historial(pid, None, 50) if not x["deshecho"]]
        if not lotes:
            raise ToolError("No hay cambios que deshacer en este mapa.")
        lote = lotes[0]["id"]
    return await _llamar(OPS.deshacer, pid, lote, u, OPS.en_ensayo())


@herramienta(description="Pide terreno procedural alrededor del mapa: estilo 'llanura'|'colinas'|'montanas'|'valle'|'isla'|'dunas' y opcionales "
                      "semilla, margen (m), altura (m), escala (m), rugosidad (0-1), erosion (0-1), nivelAgua (m, negativo), humedad (-1 a 1), "
                      "nieve (m), densidad (plantas/100 m²), rio, anchoRio, transicion. Lo calcula el editor (motor de Rust) al abrir el mapa.", annotations=CAMBIAR)
async def generar_terreno(mapa: str, estilo: str, semilla: int | None = None, margen: float | None = None, altura: float | None = None,
                          escala: float | None = None, rugosidad: float | None = None, erosion: float | None = None, nivelAgua: float | None = None,
                          humedad: float | None = None, nieve: float | None = None, densidad: float | None = None, rio: bool | None = None,
                          anchoRio: float | None = None, transicion: float | None = None, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    params = dict(estilo=estilo, semilla=semilla, margen=margen, altura=altura, escala=escala, rugosidad=rugosidad, erosion=erosion,
                  nivelAgua=nivelAgua, humedad=humedad, nieve=nieve, densidad=densidad, rio=rio, anchoRio=anchoRio, transicion=transicion)
    r = await _llamar(plataforma.pedir_terreno, pid, m, params, u)
    r["editor"] = _enlace_editor(pid, m)
    return r


# ───────────── versiones e historial ─────────────

@herramienta(description="Guarda una versión del mapa (objetos, terreno, grupos, zonas…) para poder volver a ella con restaurar_version.", annotations=CREAR)
async def guardar_version(mapa: str, nombre: str, submapa: str = "") -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    return await plataforma.guardar_version(pid, m, nombre, u)


@herramienta(description="Historial. De un mapa: los cambios del MCP y del asistente (lotes: quién, cuándo, qué, si está deshecho; se deshacen con "
                      "deshacer) y las versiones guardadas. De un asset tuyo (asset): cada guardado del creador o del asistente, del más nuevo al "
                      "más viejo.", annotations=LEER)
async def ver_historial(mapa: str = "", asset: str = "", limite: int = 30, submapa: str = "") -> dict:
    u = await _usuario()
    if asset:
        es_pieza = False
        try:
            pz = await PZ.obtener(u, asset)
            es_pieza = True
        except Exception:       # noqa: BLE001 — no es una pieza (o no la ves): se mira como asset de la biblioteca
            pz = None
        if es_pieza and pz:
            # auditoría 2: con una pieza propia decía «no existe o no es público». Las piezas no guardan versiones viejas: su versión de
            # ahora y cuántas copias tiene (actualizar_copias las pone al día)
            return {"asset": asset, "clase": "pieza", "version": pz["version"], "actualizado": pz["actualizado"], "copias": pz["copias"],
                    "publicaciones": await PUBL.de(parsear_uuid(pz["id"])) if pz.get("mia") else [],
                    "versiones": [{"version": pz["version"], "nombre": pz["nombre"], "creado": pz["actualizado"], "actual": True}],
                    "nota": "Las piezas no guardan sus versiones anteriores; cada cambio sube la versión y sus copias se ponen al día con "
                            "editar_asset(actualizar_copias=true)."}
        _comprobar(u, [("assets", _V)])
        h = await _llamar(BIB.historial_trabajo, asset, u)
        return {"asset": asset, "versiones": [{k: v[k] for k in ("version", "nombre", "origen", "nota", "piezas", "creado", "actual")} for v in h],
                "publicaciones": await PUBL.de(parsear_uuid(asset))}
    if not mapa:
        raise ToolError("Pasa mapa o asset.")
    _comprobar(u, [("mapas", _V)])
    u, pid, p, rol, m = await _mapa(mapa, submapa)
    return {"lotes": await OPS.historial(pid, m, max(1, min(200, limite))), "versiones": await plataforma.versiones(pid, m)}


@herramienta(description="Vuelve a una versión guardada. De un mapa (mapa y version = id de ver_historial): objetos y colecciones del mapa, guardando "
                      "antes una versión automática de lo actual. De un asset tuyo (asset y version = número de su historial): queda como una "
                      "versión nueva, sin borrar nada.", annotations=CAMBIAR)
async def restaurar_version(version: str, mapa: str = "", asset: str = "", submapa: str = "") -> dict:
    u = await _usuario()
    if asset:
        _comprobar(u, [("assets", _ED)])
        try:
            n = int(version)
        except ValueError:
            raise ToolError("En un asset, version es el número de su historial (ver_historial(asset=…)).")
        r = await _llamar(BIB.volver_a, asset, n, u, "asistente")
        return {"asset": {"id": r["asset"]["id"], "nombre": r["asset"]["nombre"], "version": r["version"], **_enlaces_asset(r["asset"]["id"])}}
    if not mapa:
        raise ToolError("Pasa mapa o asset.")
    _comprobar(u, [("mapas", _ED)])
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    await plataforma.guardar_version(pid, m, "Antes de restaurar (MCP)", u, auto=True)
    return await _llamar(plataforma.restaurar_version, pid, m, version, u)


# ───────────── exportar / importar ─────────────

@herramienta(description="Exporta un mapa entero (documentos y archivos) en JSON «map-creator-proyecto», para copia de seguridad o para importarlo "
                      "en otro servidor. Si pasa de ~1 MB devuelve solo el resumen y la URL de descarga (GET con el mismo token). "
                      "Las exportaciones 3D (GLB, Unity, Godot) se hacen desde el menú Exportar del editor.", annotations=LEER)
async def exportar_mapa(mapa: str, incluir_archivos: bool = False) -> dict:
    u, pid, p, rol = await _proy(mapa)
    d = await plataforma.exportar(pid, incluir_archivos)
    url = "%s/api/proyectos/%s/exportar%s" % (base_enlaces(), pid, "?archivos=1" if incluir_archivos else "")
    crudo = json.dumps(d, ensure_ascii=False)
    resumen = {"documentos": len(d["documentos"]), "archivos": len(d["archivos"]), "bytes": len(crudo), "url_descarga": url}
    return dict(resumen, exportacion=d) if len(crudo) <= 1_000_000 else resumen


@herramienta(description="Crea un mapa nuevo a partir de una exportación «map-creator-proyecto» (el JSON en texto).", annotations=CREAR)
async def importar_mapa(exportacion_json: str, nombre: str | None = None) -> dict:
    u = await _usuario()
    try:
        datos = json.loads(exportacion_json)
    except ValueError:
        raise ToolError("exportacion_json no es JSON válido.")
    r = await _llamar(plataforma.importar, datos, u, nombre)
    r["editor"] = _enlace_editor(r["proyecto"], r["mapa"])
    return r


# ───────────── assets y piezas ─────────────

NO_PUBLICAR = ("Se guarda siempre privado. Para publicarlo, llama después a publicar_assets (o editar_asset con publicar=true): necesita el "
               "permiso «Publicar» del token, que la persona activa en Cuenta → Conexiones.")
AVISO_PERMISO = ("Este token no tiene el permiso «Publicar» (viene apagado). La persona lo activa en la web: Cuenta → Conexiones, en este "
                 "token o en la app conectada. Despublicar y dry_run no lo necesitan.")
CHAT_NO_PUBLICA = "Desde el chat de la web no se publica: usa Publicar en Mis assets, Piezas o Personajes."


def _token_publica() -> bool:
    """¿La llamada puede publicar? Solo un token (personal u OAuth) con el permiso «Publicar» encendido; el chat del panel, nunca."""
    if usuario_sesion.get():
        return False
    t = get_access_token()
    return bool(t is not None and t.claims and t.claims.get("publicar"))


async def _publicar_ids(u, ids: list[str], publico: bool, actualizar_publica: bool | None, ensayo: bool) -> dict:
    if not ids:
        raise ToolError("Pasa al menos un id (de listar_assets o buscar_personajes).")
    if len(ids) > 50:
        raise ToolError("Como mucho 50 ids por llamada.")
    puede = _token_publica()
    if publico and not ensayo and not puede:
        raise ToolError(CHAT_NO_PUBLICA if usuario_sesion.get() else AVISO_PERMISO)
    res = await PUB.lote(u, ids, publico, actualizar_publica, ensayo)
    resumen: dict[str, int] = {}
    for r in res:
        resumen[r["estado"]] = resumen.get(r["estado"], 0) + 1
    out: dict[str, Any] = {"resultados": res, "resumen": resumen}
    if ensayo:
        out.update(dry_run=True, no_se_guardo_nada=True)
        if publico and not puede:
            out["permiso_publicar"] = False
            out["aviso_permiso"] = CHAT_NO_PUBLICA if usuario_sesion.get() else AVISO_PERMISO
    return out


def _enlaces_asset(aid: str) -> dict:
    """Para la persona: verlo en Mis assets (marcado) y abrirlo en el creador; nunca la Biblioteca."""
    return {"ver": "%s/app#assets?a=%s" % (base_enlaces(), aid),
            "editar": "%s/creador?id=%s&volver=%%2Fapp%%23assets%%3Fa%%3D%s" % (base_enlaces(), aid, aid)}


async def _clase(ident: str) -> str:
    """'modelo' (biblioteca), 'pieza' (piezas reutilizables) o '' si no existe."""
    i = parsear_uuid(ident)
    if not i:
        return ""
    async with db.pool.acquire() as con:
        if await con.fetchval("SELECT 1 FROM biblioteca_assets WHERE id = $1", i):
            return "modelo"
        if await con.fetchval("SELECT 1 FROM piezas WHERE id = $1", i):
            return "pieza"
    return ""


@herramienta(description="Busca assets: modelos 3D de la biblioteca y piezas reutilizables (selecciones guardadas: una ventana con marco, una "
                      "torre…). clase: modelo, pieza o todas. de: '' (tu catálogo: lo del sistema, lo tuyo y lo que añadiste), mios, publicados "
                      "(por otras personas con cuenta) o sistema. texto busca en nombre, descripción y etiquetas. Se colocan con colocar_asset "
                      "(asset=<id> o pieza=<id>). Paginado: pasa el «siguiente» como cursor.", annotations=LEER)
async def listar_assets(texto: str = "", clase: Literal["todas", "modelo", "pieza"] = "todas", de: Literal["", "mios", "publicados", "sistema"] = "",
                        categoria: str = "", estado: str = "", limite: int = 30, cursor: str = "",
                        uso: Literal["", "utilizables", "props", "arma", "vehiculo", "herramienta", "llave", "consumible", "recogible"] = "") -> dict:
    u = await _usuario()
    n = max(1, min(200, int(limite or 30)))
    try:
        cm, cp = [int(x or 0) for x in (cursor.split(",") + ["0"])[:2]] if cursor else (0, 0)
    except ValueError:
        raise ToolError("cursor no válido: usa el «siguiente» que devolvió la llamada anterior.")
    out: dict[str, Any] = {}
    sig = ["", ""]
    puede_bib = permisos.puede(u, "biblioteca", _V) or permisos.puede(u, "assets", _V)
    if clase in ("todas", "modelo") and puede_bib and cm >= 0:
        bib = {"": "", "mios": "mio", "publicados": "comunidad", "sistema": "base"}[de]
        lista = await BIB.buscar(u, texto, categoria, False, n + 1, bib, estado, uso, cm)
        out["modelos"] = [{"id": a["id"], "nombre": a["nombre"], "categoria": a["categoria"], "tamano_m": a.get("tamano_m"), "de": a["biblioteca"],
                           "con_piezas": a.get("con_piezas"), "estado": a.get("estado"), "publicado": a.get("publicado"),
                           "publicacion": "publicado" if a.get("publicado") else "privado",
                           "publicado_en": a.get("publicado_en") if a.get("publicado") else None,
                           **({"utilizable": a["utilizable"]["clase"]} if a.get("utilizable") else {})} for a in lista[:n]]
        sig[0] = str(cm + n) if len(lista) > n else ""
    if clase in ("todas", "pieza") and permisos.puede(u, "piezas", _V) and cp >= 0 and de != "sistema" and not uso:
        lista = await _llamar(PZ.lista, u, texto, categoria, {"": "todas", "mios": "mias", "publicados": "publicadas"}.get(de, "todas"), 500)
        trozo = lista[cp:cp + n]
        out["piezas"] = [{"id": x["id"], "nombre": x["nombre"], "categoria": x["categoria"], "tamano_m": x.get("tamano"), "origen": x["origen"],
                          "version": x["version"], "mia": x["mia"], "publicada": x["publicada"],
                          "publicacion": "publicado" if x["publicada"] else "privado", "publicado_en": x.get("publicado_en")} for x in trozo]
        sig[1] = str(cp + n) if cp + n < len(lista) else ""
    if not out:
        raise ToolError(_msg(permisos.denegado("piezas" if clase == "pieza" else "assets", _V)))
    hay = [s for s in sig if s]
    out["siguiente"] = ("%s,%s" % (sig[0] or "-1", sig[1] or "-1")) if hay else None
    out["uso"] = "colocar_asset(mapa, objetos=[{asset: <id>, x, z}] o [{pieza: <id>, x, z}])"
    return out


@herramienta(description="Detalle de un asset (id de listar_assets): ficha, piezas si es un modelo hecho con piezas (para cambiarlo con editar_asset), "
                      "u objetos si es una pieza reutilizable, su versión y, en una pieza, en qué mapas tuyos hay copias.", annotations=LEER)
async def ver_asset(asset: str) -> dict:
    u = await _usuario()
    clase = await _clase(asset)
    if clase == "pieza":
        _comprobar(u, [("piezas", _V)])
        x = await _llamar(PZ.obtener, u, asset)
        async with db.pool.acquire() as con:
            copias = await con.fetch("SELECT d.proyecto_id, p.nombre, count(DISTINCT d.datos->'props'->'pieza'->>'ins') AS n FROM documentos d "
                                     "JOIN miembros mi ON mi.proyecto_id = d.proyecto_id AND mi.usuario_id = $2 JOIN proyectos p ON p.id = d.proyecto_id "
                                     "WHERE d.coleccion = 'cambios' AND d.datos->'props'->'pieza'->>'id' = $1 GROUP BY d.proyecto_id, p.nombre LIMIT 50",
                                     x["id"], u["id"])
        x.pop("miniatura", None)
        x["publicacion"] = "publicado" if x["publicada"] else "privado"
        if x["mia"]:
            x["publicaciones"] = await PUBL.de(parsear_uuid(x["id"]), 10)
        return {"clase": "pieza", **x, "copias": [{"mapa": str(c["proyecto_id"]), "nombre": c["nombre"], "copias": c["n"]} for c in copias]}
    if clase != "modelo":
        raise ToolError("Ese asset no existe o no lo puedes ver.")
    _comprobar(u, [(("biblioteca", "assets"), _V)])
    a = await _llamar(BIB.obtener, asset, u)
    out = {"clase": "modelo", **{k: a.get(k) for k in ("id", "nombre", "descripcion", "categoria", "subcategoria", "uso", "apoyo", "estilo",
                                                       "materiales", "etiquetas", "tamano_m", "estado", "publicado", "biblioteca", "mio", "utilizable")}}
    # auditoría 2: «version 0» y «version_historial 1» confundían. Son dos cosas: la última publicada (fija, 0 = nunca) y la de trabajo
    out["version_publicada"] = a.get("version") or 0
    out["publicacion"] = "publicado" if a.get("publicado") else "privado"
    out["publicado_en"] = a.get("publicado_en") if a.get("publicado") else None
    if a["mio"]:
        out["publicaciones"] = await PUBL.de(parsear_uuid(a["id"]), 10)
    if a.get("con_piezas"):
        pz = await _llamar(BIB.piezas_de, asset, u)
        out["piezas"] = pz["piezas"]
        if a["mio"]:
            h = await _llamar(BIB.historial_trabajo, asset, u)
            out["version_trabajo"] = h[0]["version"] if h else None
    aviso = _aviso_descripcion(out.get("descripcion"), out.get("tamano_m"))
    if aviso:
        out["aviso"] = aviso
    if a["mio"]:
        out.update(_enlaces_asset(a["id"]))
    return out


def _aviso_descripcion(texto, tam) -> str | None:
    """La descripción dice una altura («de 1,6 m») que no cuadra con lo que mide (auditoría 2: un brasero «de 1,6 m» medía 1,345)."""
    if not texto or not isinstance(tam, list) or len(tam) < 3:
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(m|cm)\b", str(texto))
    if not m:
        return None
    dicho = float(m.group(1).replace(",", ".")) / (100 if m.group(2) == "cm" else 1)
    alto, mayor = float(tam[1] or 0), max(float(v or 0) for v in tam)
    if dicho <= 0 or any(abs(v - dicho) <= max(0.1, 0.1 * dicho) for v in (alto, mayor)):
        return None
    return "La descripción dice %s y el modelo mide %.2f m de alto (%.2f m lo más grande): corrige una de las dos con editar_asset." % (
        m.group(0), alto, mayor)


@herramienta(description="Imagen PNG de un asset: la vista del modelo (los de piezas se dibujan ahora; los GLB subidos, su miniatura) o, en una pieza "
                      "reutilizable, su miniatura.", annotations=LEER)
async def renderizar_asset(asset: str, px: int = 384) -> list:
    import asyncio
    import base64
    from . import modelos
    u = await _usuario()
    clase = await _clase(asset)
    mini = None
    if clase == "pieza":
        _comprobar(u, [("piezas", _V)])
        x = await _llamar(PZ.obtener, u, asset)
        mini = x.get("miniatura")
        if x.get("contenido", {}).get("partes"):
            try:
                png = await asyncio.to_thread(_png_piezas, modelos, x["contenido"]["partes"], px)
                return [Image(data=png, format="png"), x["nombre"]]
            except modelos.ErrorModelo:
                pass
    elif clase == "modelo":
        _comprobar(u, [(("biblioteca", "assets"), _V)])
        a = await _llamar(BIB.obtener, asset, u)
        mini = a.get("mini")
        if a.get("con_piezas"):
            pz = await _llamar(BIB.piezas_de, asset, u)
            try:
                png = await asyncio.to_thread(_png_piezas, modelos, pz["piezas"], px)
                return [Image(data=png, format="png"), a["nombre"]]
            except modelos.ErrorModelo:
                pass
    else:
        raise ToolError("Ese asset no existe o no lo puedes ver.")
    if mini and mini.startswith("data:image/png;base64,"):
        return [Image(data=base64.b64decode(mini.split(",", 1)[1]), format="png"), "miniatura guardada"]
    if mini and mini.startswith("data:image/svg"):
        return ["Solo tiene una miniatura en SVG (planta de sus objetos): %s" % mini[:20000]]
    raise ToolError("Este asset no tiene imagen: ábrelo en el editor o el creador para que se dibuje.")


def _png_piezas(modelos, piezas, px: int) -> bytes:
    rev = modelos.revisar(modelos.validar(piezas), "Modelo", False)
    ps, _tri, _bajado = modelos.aligerar(rev["piezas"])
    return modelos.imagen(modelos.construir(ps), max(128, min(1024, int(px))))


@herramienta(description="Crea un asset, siempre privado en tu catálogo (listo para los mapas). Con piezas: un modelo 3D hecho con piezas (ver abajo); "
                      "con url (descarga pública https) o glb_base64: sube un modelo .glb. Con mapa, lo añade también a ese mapa y devuelve el "
                      "tipo 'modelo:<id>' (o colócalo después con colocar_asset(asset=<id>)). Propón la ficha: categoria, subcategoria, uso "
                      "(puerta, ventana, baranda, mueble, decoracion, iluminacion, vegetacion, vehiculo, estructura…), apoyo (suelo, pared, techo, "
                      "mesa, agua), estilo y materiales; la persona la corrige después. " + INSTRUCCIONES_MODELO, annotations=CREAR)
async def crear_asset(nombre: str, piezas: list[dict[str, Any]] | None = None, url: str | None = None, glb_base64: str | None = None,
                      descripcion: str = "", categoria: str = "general", etiquetas: list[str] | None = None, publicar: bool = False,
                      mapa: str | None = None, estilo: Literal["realista", "caricatura"] = "realista",
                      detalle: Literal["basico", "medio", "alto"] = "medio", subcategoria: str = "", uso: str = "",
                      apoyo: Literal["", "suelo", "pared", "techo", "mesa", "agua"] = "", estilo_ficha: str = "",
                      materiales: list[str] | None = None, utilizable: dict[str, Any] | str | None = None) -> dict:
    import base64
    u = await _usuario()
    if publicar:
        raise ToolError(NO_PUBLICAR)
    if piezas:
        ficha = {"subcategoria": subcategoria, "uso": uso, "apoyo": apoyo, "estilo": estilo_ficha, "materiales": materiales}
        r = await _llamar(BIB.crear_modelo, u, nombre, piezas, descripcion, categoria, etiquetas, "privada", mapa, estilo, detalle, ficha, "guardado", "asistente",
                          utilizable=utilizable)
        a = r["asset"]
        out = {"asset": {"id": a["id"], "nombre": a["nombre"], "visibilidad": a["visibilidad"], "tamano_m": a.get("tamano_m"), **_enlaces_asset(a["id"]),
                         "ficha": {k: a.get(k) for k in ("categoria", "subcategoria", "uso", "apoyo", "estilo", "materiales")},
                         **({"utilizable": a["utilizable"]} if a.get("utilizable") else {})},
               "resumen": r["resumen"]}
        if r.get("proyecto"):
            out["tipo_para_colocar"] = r["proyecto"]["tipo_para_colocar"]
        return out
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
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "MapCreator"}), timeout=30) as resp:
                bruto = resp.read(BIB.MAX_GLB + 1)
        except Exception as e:
            raise ToolError("No se pudo descargar: %s" % e)
    else:
        raise ToolError("Pasa piezas (modelo con piezas) o un .glb (url o glb_base64).")
    ficha = {"subcategoria": subcategoria, "uso": uso, "apoyo": apoyo, "estilo": estilo_ficha, "materiales": materiales}
    a = await _llamar(BIB.crear, u, bruto, nombre, descripcion, categoria, etiquetas, "privada", ficha=ficha,   # la ficha también con un .glb
                      utilizable=utilizable)
    out = {"asset": {"id": a["id"], "nombre": a["nombre"], "visibilidad": a["visibilidad"], "tamano_m": a.get("tamano_m"), **_enlaces_asset(a["id"])}}
    if mapa:
        _comprobar(u, [("mapas", _ED)])
        out["tipo_para_colocar"] = (await _llamar(BIB.a_proyecto, a["id"], mapa, u))["tipo_para_colocar"]
    return out


@herramienta(description="Guarda como asset algo de un mapa. Con ids (objetos del mapa): una pieza reutilizable (prefab), y esos objetos NO quedan "
                      "enlazados (las copias nuevas sí, con colocar_asset(pieza=…)); categoria: ventanas, puertas, escaleras, torres, muros, techos, "
                      "muebles, decoracion, iluminacion, vegetacion, estructuras, exteriores o general. Con modelo (id de un modelo importado en el "
                      "mapa, de ver_mapa detalle='completo', con o sin 'modelo:'): lo pasa a tu biblioteca. Siempre privado.", annotations=CREAR)
async def crear_asset_desde_seleccion(mapa: str, nombre: str, ids: list[str] | None = None, modelo: str = "", categoria: str = "general",
                                      etiquetas: list[str] | None = None, descripcion: str = "") -> dict:
    u, pid, p, rol = await _proy(mapa)
    if ids:
        _comprobar(u, [("piezas", _ED)])
        r = await _llamar(PZ.guardar_desde_mapa, u, pid, ids, nombre, categoria, etiquetas, descripcion)
        r.pop("contenido", None)
        r.pop("miniatura", None)
        return {"clase": "pieza", **r}
    if modelo:
        _comprobar(u, [("assets", _ED)])
        a = await _llamar(BIB.desde_proyecto, str(pid), modelo.removeprefix("modelo:"), u, "privada", nombre, descripcion, categoria, etiquetas)
        return {"clase": "modelo", "asset": {"id": a["id"], "nombre": a["nombre"], "visibilidad": a["visibilidad"], **_enlaces_asset(a["id"])}}
    raise ToolError("Pasa ids (objetos del mapa) o modelo (un modelo importado en el mapa).")


async def _actualizar_copias(u, pieza: str) -> list[dict]:
    """Pone al día las copias de la pieza en los mapas donde puedes editar; salta las que tienen cambios locales (lo dice el motor)."""
    from .seguridad import ROLES_ESCRITURA
    async with db.pool.acquire() as con:
        sitios = await con.fetch("SELECT DISTINCT d.proyecto_id, d.datos->>'mapa' AS mapa FROM documentos d JOIN miembros mi ON mi.proyecto_id = d.proyecto_id "
                                 "AND mi.usuario_id = $2 AND mi.rol = ANY($3::text[]) JOIN proyectos p ON p.id = d.proyecto_id AND p.archivado IS NULL "
                                 "WHERE d.coleccion = 'cambios' AND d.datos->'props'->'pieza'->>'id' = $1 LIMIT 200",
                                 pieza, u["id"], list(ROLES_ESCRITURA))
    out = []
    for s in sitios:
        try:
            r = await _ops(u, s["proyecto_id"], s["mapa"], [{"op": "actualizar_copias", "pieza": pieza}], "editar_asset")
            out.append({"mapa": str(s["proyecto_id"]), "submapa": s["mapa"], "lote": r.get("lote"), "cambios": r.get("cambios"), "avisos": r.get("avisos")})
        except ToolError as e:
            out.append({"mapa": str(s["proyecto_id"]), "submapa": s["mapa"], "error": str(e)})
    return out


@herramienta(description="Cambia un asset tuyo. Ficha: nombre, descripción, categoría, subcategoría, uso, apoyo, estilo, materiales, etiquetas "
                      "(publicar=true lo publica como publicar_assets: mismas validaciones y el permiso «Publicar» del token; publicar=false lo "
                      "despublica; se hace después de los demás cambios, así una llamada puede completar la ficha y publicar). Modelo con piezas («mejora el Mustang», «ruedas más "
                      "grandes»): pasa TODAS las piezas (lee las de ahora con ver_asset) y una nota corta: queda como una VERSIÓN NUEVA del mismo "
                      "asset (con historial, restaurar_version vuelve atrás) y los mapas que ya lo usan conservan su copia; crea otro con crear_asset "
                      "solo si la persona lo pide. Pieza reutilizable: objetos (contenido nuevo, relativo a su base) y, con actualizar_copias=true, "
                      "pone al día sus copias en tus mapas saltando las que tienen cambios locales (dice cuáles). " + INSTRUCCIONES_MODELO,
          annotations=CAMBIAR)
async def editar_asset(asset: str, publicar: bool | None = None, nombre: str | None = None, descripcion: str | None = None,
                       categoria: str | None = None, etiquetas: list[str] | None = None, subcategoria: str | None = None, uso: str | None = None,
                       apoyo: str | None = None, estilo: str | None = None, materiales: list[str] | None = None,
                       piezas: list[dict[str, Any]] | None = None, nota: str = "", mapa: str | None = None,
                       objetos: list[dict[str, Any]] | None = None, actualizar_copias: bool = False,
                       utilizable: dict[str, Any] | str | None = None, actualizar_publica: bool | None = None) -> dict:
    u = await _usuario()
    if publicar and not _token_publica():
        raise ToolError(CHAT_NO_PUBLICA if usuario_sesion.get() else AVISO_PERMISO)
    out = await _editar_asset(u, asset, nombre, descripcion, categoria, etiquetas, subcategoria, uso, apoyo, estilo, materiales, piezas, nota,
                              mapa, objetos, actualizar_copias, utilizable, solo_publicar=publicar is not None)
    if publicar is not None:
        r = (await _publicar_ids(u, [asset], publicar, actualizar_publica, False))["resultados"][0]
        if r["estado"] == "rechazado" and not out:
            raise ToolError("No se publicó: " + "; ".join(r.get("motivos") or []))
        out["publicacion"] = r
    elif out.get("clase") == "pieza" and out.get("publicada") and out.get("version_cambio"):
        out["aviso"] = "Esta pieza está publicada: quien la usa ya ve la versión nueva (las piezas no guardan una versión pública fija)."
    out.pop("version_cambio", None)
    out.pop("publicada", None)
    return out


async def _editar_asset(u, asset, nombre, descripcion, categoria, etiquetas, subcategoria, uso, apoyo, estilo, materiales, piezas, nota, mapa,
                        objetos, actualizar_copias, utilizable=None, solo_publicar: bool = False) -> dict:
    """Los cambios de editar_asset menos publicar. Sin cambios: {} si viene publicar (solo publica), error si no."""
    clase = await _clase(asset)
    if clase == "pieza":
        _comprobar(u, [("piezas", _ED)])
        cambios = {k: v for k, v in (("nombre", nombre), ("descripcion", descripcion), ("categoria", categoria), ("etiquetas", etiquetas)) if v is not None}
        if objetos is not None:
            cambios["contenido"] = {"objetos": objetos}
        if not cambios and not actualizar_copias and solo_publicar:
            return {}
        r = await _llamar(PZ.cambiar, u, asset, cambios) if cambios else await _llamar(PZ.obtener, u, asset)
        out = {"clase": "pieza", "id": r["id"], "nombre": r["nombre"], "version": r["version"], "publicada": r.get("publicada"),
               "version_cambio": "contenido" in cambios}
        if actualizar_copias:
            _comprobar(u, [("mapas", _ED)])
            out["copias"] = await _actualizar_copias(u, r["id"])
        return out
    if clase != "modelo":
        raise ToolError("Ese asset no existe o no lo puedes ver.")
    _comprobar(u, [("assets", _ED)])
    out: dict[str, Any] = {"clase": "modelo"}
    if piezas:
        if not nota:
            raise ToolError("Con piezas nuevas, pasa una nota corta de qué cambió.")
        r = await _llamar(BIB.actualizar_modelo, asset, u, piezas, nombre, None, None, mapa, "asistente", nota)
        a = r["asset"]
        out.update(asset={"id": a["id"], "nombre": a["nombre"], "tamano_m": a.get("tamano_m"), "version": r["version"], **_enlaces_asset(a["id"])},
                   resumen=r["resumen"])
        if r.get("proyecto"):
            out["tipo_para_colocar"] = r["proyecto"]["tipo_para_colocar"]
    ficha = {"nombre": None if piezas else nombre, "descripcion": descripcion, "categoria": categoria, "etiquetas": etiquetas,
             "subcategoria": subcategoria, "uso": uso, "apoyo": apoyo, "estilo": estilo, "materiales": materiales}
    if utilizable is not None:
        ficha["utilizable"] = None if utilizable in ("prop", "", False) else utilizable
    if any(v is not None for v in ficha.values()) or "utilizable" in ficha:
        a = await _llamar(BIB.cambiar, asset, u, ficha)
        out["ficha"] = {k: a.get(k) for k in ("nombre", "descripcion", "categoria", "subcategoria", "uso", "apoyo", "estilo", "materiales", "etiquetas", "visibilidad", "utilizable")}
        out.setdefault("asset", {"id": a["id"], "nombre": a["nombre"], **_enlaces_asset(a["id"])})
    if len(out) == 1:
        if solo_publicar:
            return {}
        raise ToolError("No pediste ningún cambio.")
    if piezas and out.get("asset"):
        a = await _llamar(BIB.obtener, asset, u)
        if a.get("publicado"):
            out["aviso"] = ("Este modelo está publicado: la versión nueva queda solo en tu versión de trabajo. Para que los demás la vean, "
                            "llama a publicar_assets([id], actualizar_publica=true); si no, sigue pública la anterior.")
    return out


@herramienta(description="Publica (publico=true) o despublica (false) modelos, piezas y personajes TUYOS: publicar es compartirlo con todas las "
                      "personas con cuenta. Solo cuando la persona lo pide, y antes con dry_run=true (dice qué se publicaría y qué falla, sin "
                      "cambiar nada). Publicar necesita el permiso «Publicar» del token (la persona lo activa en Cuenta → Conexiones) y el nivel "
                      "«publicar» de la sección. Antes de publicar se comprueba: nombre, descripción, categoría, subcategoría (modelos) y al menos 2 "
                      "etiquetas (los personajes solo nombre y descripción); miniatura (si falta, se dibuja); la revisión del modelo (sin piezas "
                      "sueltas ni flotando) y el tope de triángulos; un personaje, su modelo armado. Respuesta por id: publicado, actualizado, "
                      "ya_publicado, despublicado, ya_privado o rechazado (con motivos). Si ya estaba publicado y tiene cambios sin publicar, "
                      "actualizar_publica=true publica la versión nueva y false deja la anterior; sin él, avisa y pregunta.", annotations=CAMBIAR)
async def publicar_assets(ids: list[str], publico: bool = True, actualizar_publica: bool | None = None, dry_run: bool = False) -> dict:
    u = await _usuario()
    return await _publicar_ids(u, ids, publico, actualizar_publica, dry_run)


async def _copia(mapa: str, submapa: str, ins: str | None, id: str | None, op: str, herramienta: str, nivel: str) -> dict:
    u, pid, p, rol, m = await _mapa(mapa, submapa, escritura=True)
    _comprobar(u, [("piezas", nivel)])
    if not ins and not id:
        raise ToolError("Pasa la copia (ins, de ver_objeto) o el id de uno de sus objetos.")
    return await _ops(u, pid, m, [{"op": op, **({"ins": ins} if ins else {}), **({"id": id} if id else {})}], herramienta)


@herramienta(description="Lleva los cambios locales de una copia (ins o id de uno de sus objetos) a la pieza original: queda una versión nueva de "
                      "la pieza (solo si es tuya). Las demás copias se ponen al día con editar_asset(actualizar_copias=true).", annotations=CAMBIAR)
async def aplicar_override_a_prefab(mapa: str, ins: str | None = None, id: str | None = None, submapa: str = "") -> dict:
    return await _copia(mapa, submapa, ins, id, "aplicar_copia", "aplicar_override_a_prefab", _ED)


@herramienta(description="Deja una copia de una pieza (ins o id de uno de sus objetos) igual que la pieza: quita sus cambios locales.", annotations=CAMBIAR)
async def revertir_instancia(mapa: str, ins: str | None = None, id: str | None = None, submapa: str = "") -> dict:
    return await _copia(mapa, submapa, ins, id, "revertir_copia", "revertir_instancia", _V)


@herramienta(description="Quita el enlace de una copia con su pieza (ins o id de uno de sus objetos): pasan a ser objetos normales.", annotations=CAMBIAR)
async def desvincular_instancia(mapa: str, ins: str | None = None, id: str | None = None, submapa: str = "") -> dict:
    return await _copia(mapa, submapa, ins, id, "desvincular_copia", "desvincular_instancia", _V)


# ───────────── personajes (sección «personajes»: ver para leer, editar para crear y cambiar; publicar con publicar_assets) ─────────────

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
            "publicado": d.get("publicado"), "publicacion": "publicado" if d.get("publicado") else "privado",
            "publicado_en": d.get("publicado_en") if d.get("publicado") else None, "modelo_armado": d.get("con_glb"), **_enlaces_personaje(d["id"])}


@herramienta(description="Crea un personaje (persona realista con esqueleto y animaciones) y lo guarda, privado, en tus Personajes. " + INSTRUCCIONES_PERSONAJE
                      + " Su modelo 3D se arma al abrirlo en la página Personajes (enlace «editar»); después se puede llevar a un mapa.", annotations=CREAR)
async def crear_personaje(nombre: str, parametros: dict[str, Any], descripcion: str = "", publicar: bool = False) -> dict:
    u = await _usuario_personajes("editar")
    if publicar:
        raise ToolError("Se crea siempre privado: crea el personaje sin publicar, ábrelo en Personajes para armar su modelo y luego usa "
                        "publicar_assets (con el permiso «Publicar» del token).")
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
    vs = [{k: v for k, v in h.items() if k != "mini"} for h in await _llamar(PJ.historial, personaje, u)]
    i = parsear_uuid(personaje)
    async with db.pool.acquire() as con:
        mio = bool(i) and await con.fetchval("SELECT autor_id = $2 FROM personajes WHERE id = $1", i, u["id"])
    return {"versiones": vs, "publicaciones": await PUBL.de(i) if mio else []}


@herramienta(description="Deja un personaje tuyo como estaba en una versión de su historial (queda como una versión nueva; no borra nada).", annotations=CAMBIAR)
async def volver_personaje(personaje: str, version: int) -> dict:
    u = await _usuario_personajes("editar")
    d = await _llamar(PJ.volver_a, personaje, version, u)
    return {"personaje": _personaje_corto(d), "parametros": d["parametros"]}


@herramienta(description="Lleva un personaje a un mapa (con su esqueleto y animaciones). Devuelve el tipo 'modelo:<id>' para colocarlo con colocar_asset. "
                      "Hace falta que su modelo esté armado (se arma al abrirlo en Personajes).", annotations=CREAR)
async def personaje_a_proyecto(personaje: str, mapa: str) -> dict:
    u = await _usuario_personajes("ver")
    return await _llamar(PJ.a_proyecto, personaje, mapa, u)


# ───────────── juegos (un juego agrupa mapas como niveles en orden, con recursos y personajes; app/juegos.py) ─────────────

async def _usuario_permisos():
    """El usuario con su rol y permisos por sección (el chat del panel llama a las herramientas sin pasar por el middleware)."""
    u = await _usuario()
    async with db.pool.acquire() as con:
        return await con.fetchrow("SELECT * FROM usuarios WHERE id = $1", u["id"])


async def _juego(con, juego: str, mapa: str, u, escribir: bool = False):
    from . import juegos as J
    if not juego and mapa:
        pid = parsear_uuid(mapa)
        juego = str(await con.fetchval("SELECT x.carpeta_id FROM carpeta_mapas x JOIN carpetas c ON c.id = x.carpeta_id AND c.usuario_id = $2 "
                                       "WHERE x.proyecto_id = $1 AND x.juego", pid, u["id"]) or "") if pid else ""
        if not juego:
            raise ToolError("Ese mapa no es un nivel de ningún juego tuyo.")
    return await J.cargar(con, juego, u, escribir, True)


def _juego_para_ia(d: dict) -> dict:
    return {"id": d["id"], "titulo": d["nombre"], "subtitulo": d["subtitulo"], "descripcion": d["descripcion"], "instrucciones": d["instrucciones"],
            "niveles": [{"nivel": m["nivel"], "mapa": m["id"], "mapa_interno": m["mapa_inicial"], "nombre": m["nombre"], "subtitulo": m["subtitulo"],
                         "descripcion": m["descripcion"], "objetivo": m["objetivo"] or "(sin objetivo)",
                         "editor": "%s/editor/?p=%s&m=%s" % (base_enlaces(), m["id"], m["mapa_inicial"])} for m in d["mapas"]],
            "recursos": [{"asset": a["id"], "nombre": a["nombre"], "categoria": a["categoria"], "tamano_m": a["tamano_m"],
                          "uso": "colocar_asset(mapa, objetos=[{asset: <id>, x, z}])"} for a in d["assets"] if not a["personaje"]],
            "personajes": [{"asset": a["id"], "nombre": a["nombre"], "tamano_m": a["tamano_m"]} for a in d["assets"] if a["personaje"]],
            "avisos": ["El nivel %d no tiene objetivo." % m["nivel"] for m in d["mapas"] if not m["objetivo"]]}


@herramienta(description="Tus juegos. Sin argumentos, la lista (id, título, cuántos niveles). Con juego (id) o mapa (un nivel), el detalle: "
                      "título, subtítulo, de qué trata, reglas, niveles en orden con su objetivo, recursos (assets) y personajes. Úsalo para "
                      "mantener la coherencia y reutilizar lo del juego antes de crear algo nuevo.", annotations=LEER)
async def ver_juego(juego: str = "", mapa: str = "") -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        if not juego and not mapa:
            return {"juegos": [{"id": c["id"], "titulo": c["nombre"], "subtitulo": c["subtitulo"], "niveles": c["n_mapas"], "recursos": c["n_assets"]}
                               for c in await J.lista(u, solo_juegos=True)]}
        async with db.pool.acquire() as con:
            return _juego_para_ia(await J.detalle(con, await _juego(con, juego, mapa, u), u))
    except HTTPException as e:
        raise ToolError(_msg(e))


@herramienta(description="Crea un juego que agrupa mapas como niveles en orden. mapas: ids de tus mapas, en el orden de los niveles (cada mapa "
                      "está en un solo juego). Se puede dar título, subtítulo, descripción (de qué trata) e instrucciones (reglas, estilo, escala).",
          annotations=CREAR)
async def crear_juego(titulo: str, subtitulo: str = "", descripcion: str = "", instrucciones: str = "", mapas: list[str] | None = None) -> dict:
    from . import juegos as J
    u = await _usuario_permisos()
    try:
        d = await J.crear(u, {"nombre": titulo, "subtitulo": subtitulo, "descripcion": descripcion, "instrucciones": instrucciones,
                              "mapas": mapas or []}, es_juego=True)
    except HTTPException as e:
        raise ToolError(_msg(e))
    return dict(_juego_para_ia(d), panel="%s/app#juegos?id=%s" % (base_enlaces(), d["id"]))


@herramienta(description="Cambia un juego: título, subtítulo, descripción, instrucciones; añade niveles (anadir_niveles: ids de tus mapas, van al "
                      "final), los reordena (orden: ids de mapa en el orden nuevo), cambia los textos de cada nivel (niveles: [{mapa, nombre?, "
                      "subtitulo?, descripcion?, objetivo?}]) o añade recursos (anadir_recursos: ids de assets tuyos o publicados, p. ej. un modelo "
                      "que acabas de crear para un nivel; los personajes son assets de categoría «personaje»). No borra mapas ni publica nada.",
          annotations=CAMBIAR)
async def editar_juego(juego: str, titulo: str | None = None, subtitulo: str | None = None, descripcion: str | None = None,
                       instrucciones: str | None = None, anadir_niveles: list[str] | None = None, orden: list[str] | None = None,
                       niveles: list[dict[str, Any]] | None = None, anadir_recursos: list[str] | None = None) -> dict:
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
                if not isinstance(n, dict) or not (n.get("mapa") or n.get("proyecto")):
                    raise ToolError("Cada nivel necesita su «mapa».")
                await J.cambiar_mapa(con, f, str(n.get("mapa") or n.get("proyecto")), {k: n.get(k) for k in J.TEXTOS_NIVEL})
            for aid in (anadir_recursos or [])[:50]:
                await J.anadir_asset(con, await J.cargar(con, f["id"], u, True), aid, u, por="ia")
            return _juego_para_ia(await J.detalle(con, await J.cargar(con, f["id"], u), u))
    except HTTPException as e:
        raise ToolError(_msg(e))


def esquema_compatible(s):
    """Esquema de una herramienta que pasa los validadores estrictos (ChatGPT, Gemini): un opcional `X | None` sale como X sin el
    `anyOf` con `null` ni `default: null` (sigue opcional porque no está en `required`; los argumentos los valida pydantic aparte y
    `null` se sigue aceptando). Nada más cambia."""
    if isinstance(s, list):
        return [esquema_compatible(x) for x in s]
    if not isinstance(s, dict):
        return s
    s = {k: esquema_compatible(v) for k, v in s.items()}
    variantes = s.get("anyOf")
    if isinstance(variantes, list):
        sin_null = [v for v in variantes if not (isinstance(v, dict) and v.get("type") == "null")]
        if len(sin_null) == 1 and len(sin_null) < len(variantes) and isinstance(sin_null[0], dict):
            resto = {k: v for k, v in s.items() if k != "anyOf" and not (k == "default" and v is None)}
            s = {**sin_null[0], **resto}
        elif len(sin_null) > 1:      # varios tipos (p. ej. objeto o texto): sin «type», vale cualquiera; pydantic lo valida igual
            s = {k: v for k, v in s.items() if k != "anyOf" and not (k == "default" and v is None)}
    elif "default" in s and s["default"] is None:
        del s["default"]
    return s


for _t in mcp._tool_manager.list_tools():
    _t.parameters = esquema_compatible(_t.parameters)

app = mcp.streamable_http_app(streamable_http_path="/", stateless_http=True, json_response=True,
                              transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))
