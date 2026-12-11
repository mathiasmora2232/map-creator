# Servidor MCP de Map Creator

Map Creator tiene un servidor [MCP](https://modelcontextprotocol.io) en `https://<servidor>/mcp` (HTTP «streamable», sin estado). Con él,
Claude Code, Claude Desktop, Cursor o cualquier cliente MCP manejan la plataforma: crear y editar mapas, colocar objetos, pedir terreno,
guardar versiones, exportar e importar proyectos y usar la biblioteca. Cada herramienta tiene los mismos permisos que tu cuenta en la web.

## Conectar

### claude.ai (conector con OAuth)

El botón **Conectar con Claude** de Cuenta → Conexiones abre claude.ai con el conector ya rellenado
(`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Map%20Creator&connectorUrl=<url>`). A mano:
**Ajustes → Conectores → Añadir conector personalizado**, con la dirección `https://map-creator.stellarcodestudio.com/mcp`.
claude.ai abre Map Creator, entras con tu cuenta (el registro sigue cerrado: solo cuentas que ya existen) y aceptas la pantalla de permiso,
que dice qué podrá hacer la app con tus permisos de ahora. No hace falta token. En **Cuenta → Conexiones** ves las apps conectadas
(cuándo se usaron) y las quitas al momento.

- Un solo permiso (`mapas`): el conector puede lo mismo que tú según el panel de administración **en cada momento**. Si un administrador te
  quita «Mapas: editar», deja de poder editar sin tocar nada más; una cuenta suspendida corta todo.
- Cómo está hecho (`api/app/oauth.py`, migración 022): OAuth 2.1 con descubrimiento (`/.well-known/oauth-protected-resource[/mcp]` y
  `/.well-known/oauth-authorization-server`), registro dinámico (vueltas https o loopback, límite por IP), PKCE S256 obligatorio,
  `resource` atado a este MCP, código de 10 minutos de un solo uso (reusarlo revoca lo que salió de él), acceso de 1 h y refresco de 60
  días que rota (reusar uno ya cambiado revoca la conexión), revocar (RFC 7009). De los tokens solo se guarda el sha256. Los tokens de
  OAuth (`mco_…`) solo valen en `/mcp`, no en la API REST.
- **Necesita `OO_URL_PUBLICA`** en el servidor (las direcciones del descubrimiento salen de ahí, nunca de la cabecera Host). Sin ella,
  OAuth queda apagado y siguen los tokens personales.
- Lo que hace el conector queda en el registro de actividad con el nombre de la app (`oauth_conectar`, `oauth_revocar` y las escrituras).
- Prueba: `api/pruebas/prueba_oauth.py` (flujo completo, sin red externa; ver su cabecera).

### Con token (Claude Code, Claude Desktop, Cursor…)

1. En el panel: **Cuenta → Conexiones (MCP) → Crear token**. Copia el token (`mc_…`): solo se ve una vez.
2. Según el cliente:

**Claude Code**

```bash
claude mcp add --transport http map-creator https://map-creator.stellarcodestudio.com/mcp \
  --header "Authorization: Bearer mc_…"
```

**Claude Desktop, Cursor, Windsurf…** (los que solo hablan stdio, con el puente `mcp-remote`):

```json
{ "mcpServers": { "map-creator": { "command": "npx",
  "args": ["-y", "mcp-remote", "https://map-creator.stellarcodestudio.com/mcp", "--header", "Authorization: Bearer mc_…"] } } }
```

Los tokens se revocan en la misma pestaña y dejan de funcionar al momento. El mismo token sirve para la API REST
(`Authorization: Bearer mc_…`), pero no para crear más tokens.

### Otros clientes: ChatGPT, Codex y Gemini

Mismo servidor y misma dirección; los tres hablan MCP por HTTP «streamable». Comprobado con la documentación de cada uno el 2026-12-10;
la prueba `api/pruebas/prueba_mcp_clientes.py` simula el flujo de cada uno (sin red externa).

| Cliente | Cómo entra | Vuelta de OAuth | Notas |
|---|---|---|---|
| ChatGPT (web) | OAuth (registro dinámico, PKCE S256, `resource`, refresco) | `https://chatgpt.com/connector_platform_oauth_redirect` (la fija, porque anunciamos `iss`) | Business, Enterprise y Edu. No acepta token Bearer. Registra un cliente por conexión desde IPs de OpenAI. Pide confirmar lo que no es `readOnlyHint`. |
| Codex (CLI y extensión) | OAuth con `codex mcp login`, o token con `bearer_token_env_var` | `http://127.0.0.1:<puerto>/callback` | `~/.codex/config.toml`, lo comparten CLI y extensión. |
| Gemini CLI | OAuth con `/mcp auth`, o token en `headers` | `http://localhost:<puerto>/oauth/callback` (puerto nuevo en cada entrada) | `httpUrl` (no `url`, que es SSE). Comprueba `iss`. Oculta las variables con TOKEN en el nombre: el token va escrito. Pasa las imágenes al modelo. |
| Gemini (web) | OAuth (registro dinámico) | la suya (https) | Settings → Connected Apps → Custom apps. Solo cuentas personales en EE. UU., en inglés. |

```bash
# ChatGPT: chatgpt.com/plugins → + → Add custom MCP server → la dirección, autenticación OAuth
# Codex
codex mcp add map-creator --url https://map-creator.stellarcodestudio.com/mcp
codex mcp login map-creator
# Gemini CLI
gemini mcp add --transport http map-creator https://map-creator.stellarcodestudio.com/mcp   # y dentro: /mcp auth map-creator
```

```toml
# Codex con token (~/.codex/config.toml)
[mcp_servers.map-creator]
url = "https://map-creator.stellarcodestudio.com/mcp"
bearer_token_env_var = "MAP_CREATOR_TOKEN"
```

```json
{ "mcpServers": { "map-creator": { "httpUrl": "https://map-creator.stellarcodestudio.com/mcp",
  "headers": { "Authorization": "Bearer mc_…" } } } }
```

Lo que se ajustó para ellos (`oauth.py`, `mcp_servidor.py`):
- Se anuncia `authorization_response_iss_parameter_supported` (la vuelta ya llevaba `iss`).
- Las vueltas a la propia máquina valen con cualquier puerto (RFC 8252), no así las https.
- `resource` es opcional (RFC 8707): Codex puede no mandarlo.
- `offline_access` se acepta y se ignora: el refresco se da siempre.
- Las vueltas a chatgpt.com, claude.ai y Google tienen su propio cupo de registros por IP (500/h), aparte del de las demás (20/h).
- Los esquemas de las herramientas salen sin `anyOf` con `null` (`esquema_compatible`): un opcional `X | None` se publica como `X` fuera de
  `required`. Pydantic sigue validando y aceptando `null`.

No existe enlace para precargar el conector en ChatGPT, Codex ni Gemini: por eso el panel copia la dirección o el comando.

### MCP de administración

Para administrar el sitio desde un agente hay un MCP aparte en `/mcp/admin`, con tokens de desarrollo (Administración → Tokens de
desarrollo) u OAuth con una cuenta admin. Ver [`docs/mcp/ADMIN.md`](mcp/ADMIN.md).

## Herramientas

Catálogo aprobado en `docs/mcp/catalogo.md`; **cada herramienta con un ejemplo en [docs/mcp/herramientas.md](mcp/herramientas.md)** (lo
genera `api/pruebas/gen_herramientas_md.py`, que además prueba los ejemplos). El mapa se pasa siempre como `mapa` (su id); `submapa` elige un mapa interno (casi
nunca hace falta). Las escrituras de objetos van por el motor de operaciones en Rust: todo o nada, quedan como un lote del historial
(`ver_historial`, `deshacer`), lo borrado va a la papelera (`restaurar_papelera`), `dry_run=true` dice qué cambiaría sin tocar nada y
`si_version` ({id: v}, la `v` de `listar_objetos`/`ver_objeto`) no pisa cambios de otra persona.

- **`dry_run` en todas las que escriben.** Las que tocan objetos del mapa (también `colocar_asset`, `construir`, `crear_objeto`, grupos y
  capas) se ejecutan sin escribir: lo que escribirían lo junta `operaciones.contexto` y responden `cambiaria` (crea, cambia, borra, ids).
  Las que escriben fuera de los objetos (mapas, assets, personajes, juegos, versiones) no se llaman: comprueban permisos y acceso, y lo dicen.
- **Un lote por llamada.** Todo lo que escribe una llamada en un mapa, por el motor o por `plataforma.escribir`, va al mismo lote del
  historial (con su «antes»): `lote` en la respuesta, `deshacer(lote)` o Historial del editor lo vuelve atrás entero.
- **Validadores** (`datos_seguros` en `plataforma.py` y `op_editar` del motor): en `datos` no van la posición ni el giro (`x`, `y`, `z`,
  `giroY`…: tienen sus parámetros con la regla del terreno), los números son finitos y siguen siendo números, `puntos` es una lista de al
  menos 3 `[x, z]`, y la capa bloqueada no se toca.

| Grupo | Herramientas |
|---|---|
| Cuenta | `quien_soy` (con el nivel en cada sección) |
| Mapas | `listar_mapas` (texto, compartidos, juego, papelera; paginado), `crear_mapa` (en blanco con relieve o desde plantilla), `ver_mapa` (capas, grupos, límites, terreno, juego; `detalle=completo`), `editar_mapa` (nombre, descripción, tamaño del suelo), `duplicar_mapa`, `borrar_mapa`, `restaurar_papelera` (mapas, objetos por id o lote, assets), `listar_plantillas`, `guardar_plantilla` (privada) |
| Leer objetos | `buscar_catalogo`, `listar_objetos` (tipo, capa, grupo, pieza, zona; paginado), `ver_objeto` (datos, huella, vértices en el mundo, enlace a pieza y cambios locales), `renderizar_mapa` (PNG en planta) |
| Escribir objetos | `colocar_asset` (catálogo, modelo de la biblioteca o pieza enlazada), `crear_objeto` (suelo, techo o plataforma por puntos o forma: rectángulo, N lados, estrella, triángulo, redondeada; pared por extremos), `construir` (paredes, pisos, techos, escaleras, puertas, ventanas, trampillas, balcones), `editar_objetos` (absoluto o «+n», tamaño por lado con ancla, giro con pivote, capa, material), `editar_vertices`, `alinear_objetos`, `duplicar_objetos`, `borrar_objetos`, `agrupar`, `desagrupar`, `crear_capa`, `editar_capa`, `borrar_capa`, `generar_terreno` |
| Motor | `listar_operaciones`, `aplicar_operaciones` (lista atómica de operaciones del registro), `deshacer` |
| Medidas | `medir_objetos`, `medir_distancias`, `altura_terreno`, `buscar_espacio_libre`, `revisar_mapa` (por defecto solo informa; `dry_run=false` apoya lo del asistente), `analizar_mapa` |
| Versiones | `guardar_version`, `ver_historial` (lotes y versiones del mapa, o historial de un asset), `restaurar_version` (mapa o asset) |
| Assets y piezas | `listar_assets` (modelos y piezas; paginado), `ver_asset`, `renderizar_asset` (PNG), `crear_asset` (con piezas o un GLB por URL/base64), `crear_asset_desde_seleccion` (objetos → pieza, o modelo importado → asset), `editar_asset` (ficha, piezas como versión nueva, objetos de una pieza y `actualizar_copias`), `aplicar_override_a_prefab`, `revertir_instancia`, `desvincular_instancia`. Ninguna publica |
| Utilizables y efectos | `crear_efectos` (estela, luz, foco, área, partículas, decal, niebla y postprocesado, sueltos o pegados a un objeto con `en_objeto`), `marcar_utilizable` (arma, vehículo, herramienta, llave, consumible o recogible, o prop). `ver_objeto` da el utilizable resuelto y los efectos; `crear_asset`/`editar_asset` aceptan `utilizable` y `listar_assets` filtra con `uso` (utilizables, props o una clase). Diseño: `docs/DISENO_UTILIZABLES_EFECTOS.md` |
| Personajes | `crear_personaje`, `leer_personaje`, `cambiar_personaje` (versión nueva, con historial), `buscar_personajes`, `historial_personaje`, `volver_personaje`, `personaje_a_proyecto(personaje, mapa)` (pide el modelo armado). Solo parámetros; nunca publican. Permisos de la sección «personajes» |
| Intercambio | `exportar_mapa` (JSON «map-creator-proyecto»; si es grande, URL de descarga), `importar_mapa` |
| Juegos | `ver_juego` (lista o detalle: niveles en orden con su objetivo, recursos y personajes), `crear_juego` (agrupa mapas como niveles), `editar_juego` (textos, añadir y reordenar niveles, textos de cada nivel, `anadir_recursos`). Ninguna publica |

Los nombres viejos (`crear_proyecto`, `colocar_objetos`, `crear_modelo`…) se quitaron sin alias; los chats del editor y del creador
tienen su propio juego de herramientas y conservan los suyos.

Coordenadas en metros: X hacia el este, Z hacia el sur, Y es la altura; giro en grados alrededor de Y.

### Revisor automático

`api/app/espacio.py` mide y revisa sin llamar a Claude, así que no cuesta nada:

- `colocar_asset`, `crear_objeto`, `construir`, `editar_objetos`, `duplicar_objetos` y `alinear_objetos` devuelven `revision`: lo que flota o está hundido, lo que se mete
  en otra cosa (con un sitio libre propuesto), lo que está fuera del mapa y los tamaños irreales.
- Cuando el asistente termina un encargo, se revisa lo que creó. Se arregla solo lo seguro: apoyar lo que debe estar apoyado, en 3 vueltas
  como máximo. El resto se avisa. En el panel lo aplica el servidor; en el editor, el navegador (se deshace con Ctrl+Z).
- Nunca mueve lo que no creó el asistente (`props.ia`), ni lo que va en alto: pájaros, lámparas, techos, puentes, lo anclado o lo marcado
  `en_alto` (`props.libre`). En mapas con piezas base que solo ve el editor, avisa pero no mueve.
- Lo que dijo queda en `asistente_sesiones.revisiones`; los mensajes guardados no cambian.

### Proponer mejoras

«Mejora este mapa» (o «¿qué le falta?») no cambia nada al azar: el asistente revisa (`analizar_mapa` + `revisar_mapa`, o `ver_asset` /
`ver_modelo` si es un asset) y llama a `proponer_mejoras` con una lista priorizada (realismo, detalles, colocación, iluminación,
jugabilidad, rendimiento). Esa herramienta no la ejecuta nadie: el encargo termina y el chat la pinta como tarjeta (`sitio/src/mejoras.ts`;
el editor la recibe empaquetada en `editor/js/lib/mejoras.js`) con casillas, «Ver» (resalta los ids o la zona en el editor; en el creador
selecciona las piezas) y «Aplicar elegidas». La elección se manda como `eleccion: {elegidas: [índices]}` y el servidor (`texto_eleccion` en
`encargos.py`) la pone como resultado de `proponer_mejoras`: Claude aplica solo eso. Deshacer: en el editor, por paso o por encargo; en el
panel se guarda antes la versión «Antes de las mejoras» (si la propuesta trae `proyecto`); en los assets, su historial.

Al terminar un pedido que cambió algo, cierra con `proponer_mejoras` tipo «siguientes» (2 o 3 ideas como botones; pulsar una la envía).
Va sola y al final; si viene con otras herramientas, el servidor devuelve un error para que las pida aparte. Pruebas:
`api/pruebas/prueba_mejoras.py` y `node editor/pruebas/prueba_mejoras.mjs <url>` (con capturas).

### Modelos: formas, detalle y realismo

- Formas: caja, cilindro, cono, esfera, cúpula, prisma, **torno** (perfil girado), **extrusion** (contorno), **tubo** (curva) y **loft**
  (secciones). Con bisel, irregular, `repetir`, `espejo` y `material`. La guía completa está en `INSTRUCCIONES_MODELO` (`mcp_servidor.py`).
- Las mallas están dos veces, en `api/app/mallas.py` y `sitio/src/creador/mallas.ts`. `prueba_mallas.py` comprueba que son iguales.
- `detalle`: básico (hasta 6 000 triángulos), medio (25 000) o alto (70 000). Si se pasa, baja primero el detalle de las piezas pequeñas.
- `estilo="realista"` (normal en la IA): bordes suaves, colores menos chillones y acabados creíbles. `"caricatura"` lo deja tal cual. Lo que
  diseña una persona a mano en el creador no se toca.

![Antes y después: Mustang, banco, árbol y farola](img/antes_despues.jpg)

Se generan con `python api/pruebas/muestras_modelos.py`. «Antes» imita cómo los hacía el asistente; no son los modelos guardados de nadie.

### Lo que hace el editor del navegador

El terreno procedural y las exportaciones 3D (GLB, Unity, Godot) los calcula el motor del editor (three.js y Rust/WebAssembly):

- `generar_terreno` deja la petición en `terreno/gen-<mapa>`. Se genera en cuanto alguien con permiso de edición abre el mapa, o al momento si ya está abierto (antes guarda una versión automática).
- Los objetos que crea o cambia el MCP aparecen al momento en un editor abierto en ese proyecto.
- Para un GLB o un .zip de Unity, abre el enlace `editor` que devuelven las herramientas y usa **Exportar**.

## Revisar, ordenar y deformar

- `revisar_mapa` no cuenta como choque que un muro entre en una torre o en otro muro (ni torretas sobre campanarios), da cada par una
  vez y calla los avisos marcados con `marcar_intencional` (se guarda en `props.revision_ok`; `desmarcar=true` los devuelve).
- `analizar_mapa` cuenta todos los objetos (los mismos que `ver_mapa`) y por su tipo: un modelo es puerta, ventana, luz o vegetación por
  el `uso` de su ficha, no por su nombre. La zona que analiza es lo construido más el suelo base. `ver_mapa.limites_objetos` sale de los
  bordes; `modelos_unicos` y `copias_de_modelos` separan los dos números.
- `ordenar_mapa` reparte en capas (Murallas, Interiores, Decoración, Luces, Terreno) y agrupa torres, edificios y tramos de muralla.
  `construir` y `colocar_asset` lo hacen solos con lo que crean.
- `editar_vertices` en cualquier objeto que no sea suelo, techo o plataforma es «deformar caja»: mueve una de sus 8 esquinas
  (`ver_objeto.esquinas_mundo`), también en altura; `recto` lo deshace; `restar` abre huecos en suelos, techos y muros.
- En `aplicar_operaciones`, `"ids": "$N"` usa los ids que devolvió la operación N (p. ej. `seleccionar`) y `"$"` los de la anterior.
- En el editor: «Deformar caja» con Tab (en muros, con el botón del inspector), arrastrando las 8 esquinas (Mayús: en altura). El chat del
  editor pone capas por tipo y agrupa lo que construye, como `construir` del MCP.
- Errores y respuestas: «Operación N de M» solo en los lotes de `aplicar_operaciones`; `deshacer` con `dry_run` dice si se puede y qué
  choca; `renderizar_mapa` no dibuja las capas ocultas (`capas_ocultas=true` sí); `ver_historial(asset=<pieza>)` da su versión y copias.

## Asistente del panel

El panel tiene un chat (**Asistente IA**, `#asistente`) que usa estas mismas herramientas (menos `exportar_mapa`, `importar_mapa`
y las que devuelven imagen: `renderizar_mapa`, `renderizar_asset`) con la sesión del usuario: `POST /api/asistente` (en `api/app/rutas/asistente.py`) hace una vuelta (Claude + herramientas
ejecutadas en el servidor) y el navegador repite mientras haga falta. Las conversaciones se guardan en la base (`docs/ARQUITECTURA.md`). Los enlaces
son rutas relativas en el chat; en el MCP salen de `OO_URL_PUBLICA` o, si falta, del dominio de la petición. Necesita `CLAUDE_API`/`ANTHROPIC_API_KEY`, como el asistente del editor,
que también tiene `crear_modelo` (por `POST /api/biblioteca/modelos`).

## Creador de assets

`/creador` (panel → **Crear assets**, Biblioteca → **Crear asset**, editor → Importados → **Crear objeto nuevo**) es un editor sencillo de
modelos con las mismas piezas que `crear_asset`: plantillas para empezar, formas con un clic, flechas para mover/girar/escalar, colores y
acabados (mate, satinado, brillante, metal, vidrio, luz), deshacer, borrador automático por cuenta y una barra de IA que crea o cambia el
modelo con palabras. Código en `sitio/src/creador/` (three.js empaquetado con esbuild); las formas de `formas.ts` son las de `api/app/modelos.py`.

- Las piezas se guardan con el asset (columna `biblioteca_assets.piezas`, ya apoyadas en el suelo y centradas como el GLB): los modelos hechos
  con piezas se pueden volver a abrir (`/creador?id=<asset>`; los de otros, como copia). Un `.glb` subido no (409).
- `GET /api/biblioteca/assets/{id}/piezas`, `PUT /api/biblioteca/modelos/{id}` (solo el autor; vuelve a generar GLB y miniatura; los proyectos
  que ya lo tenían guardan su copia) y `POST /api/biblioteca/modelos/glb` (descargar sin guardar).
- IA: `POST /api/asistente/piezas` `{pedido, piezas?, nombre?, seleccion?}` → `{piezas, nombre, mensaje}`. Una llamada a Claude con la
  herramienta `definir_modelo` (si las piezas no valen, se le devuelve el error una vez). Responde con espacios cada 10 s mientras espera
  (Cloudflare corta a los 100 s sin datos): los errores a mitad llegan como `{error, status}` con HTTP 200.

## Biblioteca

- **Mapas**: las plantillas (del sistema y las publicadas). `guardar_plantilla` guarda un mapa como plantilla privada (publicarla es cosa de la persona); `crear_mapa(plantilla=<id>)` crea uno desde ella.
- **Assets**: modelos GLB, siempre privados al crearlos (`crear_asset`, `crear_personaje` y `guardar_plantilla` nunca publican). **Nada publica solo**: la persona publica en la web (Mis assets o el creador → Publicar, `POST /api/biblioteca/assets/{id}/publicar`) o se lo pide a la IA, que usa `publicar_assets` (abajo). `colocar_asset(asset=<id>)` lo copia al mapa la primera vez (catálogo del editor → Importados → Biblioteca) y lo coloca.
- **Publicar** = compartir dentro del sitio: lo ven solo las personas con cuenta (todas las rutas de la biblioteca, miniaturas y archivos piden sesión; `/robots.txt` y `X-Robots-Tag` cierran el paso a los buscadores). Vale para assets y mapas.
- **Publicar desde el MCP** (`publicar_assets`, encargo en `docs/mcp/ENCARGO_PUBLICAR.md`, lógica en `api/app/publicar.py`):
  - Modelos, piezas y personajes **propios** (aunque seas admin), con el nivel «publicar» de su sección y el **permiso «Publicar» del token**:
    `tokens_api.publicar` y `oauth_conexiones.publicar` (migración 026), apagado por defecto; la persona lo enciende en Cuenta → Conexiones
    («Puede publicar», `PATCH /api/cuenta/tokens/{id}` o `/api/cuenta/conexiones/{id}`). El MCP lo lee en cada llamada (claim `publicar`
    del `AccessToken`). Sin él: error que dice cuál falta y dónde se activa. El chat del panel no publica. Despublicar y `dry_run` no lo piden.
  - Antes de publicar: nombre, descripción, categoría (no «general»), subcategoría (modelos) y ≥ 2 etiquetas (personajes: nombre y
    descripción); miniatura (si falta, se dibuja con el render de `renderizar_asset`; un .glb subido sin miniatura se rechaza); revisión
    del modelo (`modelos.revisar` sin arreglar: nada pendiente) y tope de triángulos; un personaje, su modelo armado. Lo que falla no se publica y dice por qué.
  - Respuesta por id: `publicado`, `actualizado`, `ya_publicado`, `despublicado`, `ya_privado` o `rechazado` (`motivos`); con `dry_run`,
    `se_publicaria`, `se_actualizaria` o `se_despublicaria`.
  - Ya publicado con cambios sin publicar (modelos y personajes; se compara el archivo con el de la versión pública): `actualizar_publica`
    true publica la versión nueva, false deja la anterior; sin él, aviso que pregunta. Las piezas no tienen versión fija: cambiar una publicada avisa.
  - Historial: `asset_publicaciones` (web y MCP: acción, versión, usuario, vía, fecha), en `ver_asset`, `ver_historial(asset)` e
    `historial_personaje`; la auditoría apunta `asset_publicar`… con `via: mcp`. `listar_assets` y `ver_asset` dan `publicacion` y `publicado_en`.
  - `editar_asset(publicar=true|false)` usa la misma lógica, después de los demás cambios (completa la ficha y publica en una llamada).
  - Prueba: `api/pruebas/prueba_mcp_publicar.py` (y el permiso OAuth en `prueba_oauth.py`, el interruptor en `sitio/pruebas/prueba_conexiones_nav.mjs`).
- **Versiones fijas**: publicar guarda una copia (`asset_versiones`). Quien añade un asset de otro a su catálogo (`catalogo_usuario`) se queda con esa versión y ve «hay versión nueva»; nunca cambia sola. Despublicar o borrar no rompe nada: los mapas guardan su copia.
- **Bibliotecas**: assets y mapas, cada una con Base (lo del sistema), Comunidad (lo publicado por otros) y Lo mío. `listar_assets(de=…)`; `GET /api/biblioteca/assets?biblioteca=base|comunidad|mio` y `GET /api/biblioteca/mapas/{base|comunidad|mio}`.
- **Ficha**: categoría, subcategoría, uso (puerta, ventana, baranda, mueble…), apoyo (suelo, pared, techo, mesa, agua), estilo, materiales, licencia y versión. El servidor propone la ficha sin IA (`POST /api/biblioteca/ficha-propuesta`, por palabras y materiales) y la persona la corrige. Los assets con uso puerta o ventana salen en Construir → Mis assets y se ponen en una pared como las de siempre.
- **Estados**: borrador, guardado, archivado y papelera (borrar manda a la papelera; de ahí se borra del todo si nadie lo tiene en su catálogo). Duplicar respeta la licencia y deja crédito al autor. Reportes y retirada por un administrador.
- **Assets del sistema**: cada `.glb` de `api/biblioteca/` (o `OO_DIR_BIBLIOTECA`) se publica al arrancar. Para hacer crecer la biblioteca, añade modelos ahí (con un `.json` opcional de metadatos, ver `api/biblioteca/LEEME.md`) y reinicia.

## Texturas

Una pieza puede llevar `textura: {id, escala, giro, mover, tinte, brillo}`; en una caja, `caras: {arriba|abajo|frente|atras|izquierda|derecha: textura}` cambia solo esas caras.

- **Base** (`api/texturas/`): 14 texturas hechas con el mismo código que los materiales del editor (`texturas_proc.ts`), así que no dependen de licencias de terceros: madera clara y oscura, parqué, ladrillo, piedra, mármol, hormigón, pared blanca, cerámica, baldosa, acero galvanizado, metal oxidado, tela y cuero. Cada una trae color y relieve (512 px), y sus ids son los mismos que los de las paredes y suelos del editor. Se dibujaron en el navegador con `OOTexturas.lienzos` a 512 px; para añadir una, se hace igual y se apunta en `texturas.json`.
- **Propias**: `POST /api/biblioteca/texturas` (cuerpo = la imagen). Se mira el contenido real (JPG, PNG o WebP; no el nombre), máximo 8 MB y entre 32 y 6000 px de lado. Se reduce a 1024 px, se recomprime a JPEG sin metadatos (ni GPS ni cámara) y se le calcula el relieve. Son privadas (tabla `texturas`) hasta que se publica un asset que las usa; publicadas no se borran. Hay un tope de 60 por persona y 8 por modelo.
- **Coordenadas**: se proyectan solas desde el eje al que mira cada cara, en metros (`uv_textura` en `mallas.py` y su gemela `uvTextura` en `mallas.ts`; `prueba_mallas.py` comprueba que coinciden). El `.glb` lleva las imágenes dentro.
- **Imágenes**: `GET /api/biblioteca/texturas` y `/api/biblioteca/texturas/{id}/{color|normal}.jpg`, con sesión.

## Implementación

- `api/app/mcp_servidor.py`: el servidor (`mcp` 2.3, `MCPServer`), montado en `/mcp` dentro de FastAPI; el verificador de tokens usa `tokens_api`.
- `api/app/plataforma.py`: las operaciones sobre los datos (mismo formato de documentos que el editor; cada escritura sube la versión de la colección para que un editor abierto la vea).
- `api/app/rutas/biblioteca.py`, `tokens.py`, `intercambio.py`: biblioteca, tokens y exportar/importar por REST.
- `api/migraciones/007_mcp_biblioteca.sql`: tablas `tokens_api` y `biblioteca_assets`.
- El catálogo lo extrae `scripts/catalogo.mjs` en el build (`editor/js/catalogo_items.json`).
- `api/app/vista_planta.py`: la imagen en planta de `renderizar_mapa` (Pillow, sin navegador).
- Pruebas: `api/pruebas/prueba_mcp.py` (con el cliente MCP oficial; ver su cabecera), `prueba_operaciones.py` (motor, historial y las
  herramientas que escriben con él) y `prueba_mcp_permisos.py`.
