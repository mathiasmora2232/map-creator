# Map Creator — notas para agentes

## Correo (SMTP)

La app usa el SMTP compartido de la bóveda del panel. **No pidas ni pongas credenciales en el código ni en el repo.**

En producción (VPS, stack `map-creator`) el panel inyecta estas variables de entorno en el `.env` del stack al redesplegar.
Vienen del grupo `map-creator-app` de la bóveda, que las toma por referencia del grupo `comun`:

| Variable | Qué es |
|---|---|
| `SMTP_HOST` | servidor SMTP |
| `SMTP_PORT` | puerto (587 = STARTTLS) |
| `SMTP_USER` | usuario |
| `SMTP_PASS` | contraseña |
| `SMTP_FROM` | remitente («Nombre <correo@dominio>») |

- Léelas en `api/app/config.py` como las demás (`os.environ.get`).
- Si `SMTP_HOST` está vacío, el envío de correo queda **desactivado** sin romper nada (útil en desarrollo).
- Añádelas a `.env.example` **sin valores** y documéntalas en el README.
- También existen como archivo en el servidor y en la PC del dueño: `~/.config/panel-vault/map-creator-app.env`
  (permisos 600). Un despliegue que no pase por el panel (p. ej. GitHub Actions) puede usarlo con
  `env_file: /root/.config/panel-vault/map-creator-app.env` en el compose de producción.
- Para cambiar el SMTP no se toca el código: se cambia en el panel (Secretos → `comun`) y se redespliega.

## Asistente (bot con Claude)

- Variable `ANTHROPIC_API_KEY` o `CLAUDE_API` (así se llama en el grupo `comun` de la bóveda; `map-creator-app` tiene que
  referenciarla, como las SMTP) (más opcionales `OO_ASISTENTE_MODELO`, `OO_ASISTENTE_ESFUERZO`, `OO_ASISTENTE_LIMITE_HORA`). Igual que el
  SMTP: **nunca en el código ni en el repo**; en producción la inyecta el panel desde la bóveda (grupo `map-creator-app`). Sin ella el
  asistente queda desactivado y el botón no aparece.
- Servidor: `api/app/rutas/asistente.py` (prompt del sistema, herramientas, llamada a la API). Editor: `editor/src/nucleo/asistente.ts`
  (panel y ejecución de las herramientas en el mapa).
- El trabajo de cada mensaje corre en el **servidor** como un encargo (`api/app/rutas/encargos.py`, tabla `asistente_encargos`): un
  trabajador por proceso, candado que vence (si el proceso muere, otro lo retoma), eventos en vivo con reconexión
  (`/api/asistente/sesiones/<id>/vivo`), Detener y topes de pasos y gasto. Las herramientas del editor y del creador las ejecuta una sola
  pestaña (`/tomar` y `/resultados`); sin pestaña abierta, el encargo espera. El navegador no lleva el bucle: no lo vuelvas a poner ahí.
  Panel y creador usan `sitio/src/encargo.ts`; el editor tiene su copia en `asistente.ts`.
- Adjuntos del chat (imágenes, PDF, modelos): `api/app/adjuntos.py` (tipo por el contenido, nunca por la extensión; motivo claro si no
  sirve), rutas en `api/app/rutas/adjuntos.py` (tabla `asistente_adjuntos`), UI en `sitio/src/adjuntos.ts` (panel y creador; el editor la
  recibe empaquetada en `editor/js/lib/adjuntos.js`). En la conversación solo va la referencia `{"type": "adjunto", "id"}`; `para_api` la
  cambia por la imagen o el documento al llamar a Claude. Los archivos están en `OO_DIR_ARCHIVOS`: todos los procesos tienen que verla.
  Prueba: `api/pruebas/prueba_adjuntos.py`.
- Sesiones guardadas en la base: `api/app/rutas/sesiones_asistente.py`. El historial solo crece; no reescribas mensajes ya guardados.
- Cada bloque `thinking` guardado va firmado y atado a lo que había antes (prompt, herramientas y mensajes). Cambiar herramientas en un
  despliegue invalida los de conversaciones viejas: por eso `_llamar_claude` pide `block_binding.prefix_mismatch_behavior: "drop_block"`
  (cabecera `thinking-binding-controls-2026-08-01`). No lo quites; `falso_claude.py` firma igual que la API y `prueba_asistente.py` lo comprueba.
- Pruebas sin gastar: `api/pruebas/falso_claude.py` imita la API (también tarda con «lento N») y `prueba_asistente.py` y `prueba_procesos.py` la usan (`ANTHROPIC_BASE_URL=http://127.0.0.1:<puerto>`) y `ANTHROPIC_API_KEY` falsa. No
  pruebes contra la API real sin que el dueño lo pida (cuesta dinero).

## MCP y biblioteca

- Catálogo de herramientas (fase 2, `docs/mcp/catalogo.md`): el parámetro del mapa se llama `mapa` (id del proyecto) y `submapa` (mapa interno,
  opcional). Las escrituras de objetos van por el motor (`_ops` → `OPS.aplicar`: todo o nada, lote, papelera, `dry_run`, `si_version`).
  Los chats del editor y del creador tienen sus PROPIAS herramientas (`HERRAMIENTAS` en `asistente.py`): no las renombres con las del MCP.
  `renderizar_mapa` (`api/app/vista_planta.py`, Pillow) y `renderizar_asset` devuelven imagen: están fuera del chat del panel (`FUERA_DEL_PANEL`).

- Servidor MCP en `/mcp` (`api/app/mcp_servidor.py`) con tokens de acceso personales (`tokens_api`, Cuenta → Conexiones) y OAuth 2.1
  para el conector de claude.ai (`api/app/oauth.py`, migración 022, necesita `OO_URL_PUBLICA`; tokens `mco_` solo valen en `/mcp`;
  prueba `prueba_oauth.py`). Cada herramienta que escribe acepta `dry_run` (el envoltorio `herramienta` lo añade; las de `_ENSAYO_REAL`
  se ejecutan sin escribir, el resto solo comprueba) y todo lo que escribe una llamada va a un lote (`operaciones.contexto`). Escenarios
  del encargo: `prueba_mcp_completo.py`; `docs/mcp/herramientas.md` lo genera `gen_herramientas_md.py` (correrlo si cambias herramientas). Las
  operaciones sobre datos van en `api/app/plataforma.py` (mismo formato de documentos que el editor). Detalles en `docs/MCP.md`.
- Cuenta → Conexiones (`sitio/src/panel/vistas/conexiones.ts`): «Conectar con Claude» abre
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Map%20Creator&connectorUrl=<OO_URL_PUBLICA>/mcp` (el diálogo
  sale rellenado; mismo enlace que Saldo Vivo) y el comando de Claude Code va sin token (OAuth con `/mcp`); además ChatGPT, Codex y Gemini
  con su configuración exacta y botón Copiar. Prueba: `node sitio/pruebas/prueba_conexiones_nav.mjs <url>`.
- ChatGPT, Codex y Gemini CLI (docs/MCP.md → «Otros clientes»): `iss` anunciado, vueltas loopback con cualquier puerto, `resource`
  opcional, cupo de registros aparte para chatgpt.com/claude.ai/Google y esquemas sin `anyOf`/`null` (`esquema_compatible` en
  `mcp_servidor.py`: una herramienta nueva sale así sola). Prueba: `api/pruebas/prueba_mcp_clientes.py` (como `prueba_oauth.py`).
- MCP de administración en `/mcp/admin` (`api/app/mcp_admin.py`, `docs/mcp/ADMIN.md`): todas las del normal + las de administrar, con
  scopes por herramienta (`@herramienta("<scope>", escribe=…)`; las que escriben llevan `dry_run`). Entra con tokens `mcadm_` (tabla
  `tokens_admin`, migración 027; Administración → Tokens de desarrollo, `rutas/tokens_admin.py`, `admin_tokens.ts`; ≤ 30 días, IP, revocables)
  u OAuth con el scope `admin` (solo rol admin; esas conexiones no valen en `/mcp`). El dueño tiene que seguir siendo admin en cada petición.
  Registro: evento `mcp_admin` con `via: "mcp_admin"` y el nombre del token. Ajustes en caliente: `api/app/ajustes.py` (tabla `ajustes`);
  errores recientes: `api/app/errores.py`. Pruebas: `prueba_mcp_admin.py` (como `prueba_oauth.py`) y `prueba_tokens_desarrollo_nav.mjs <url>`.
- Una herramienta nueva: función en `plataforma.py` (o en la ruta que toque) + `@mcp.tool` en `mcp_servidor.py` + comprobación en
  `api/pruebas/prueba_mcp.py`. Lo que necesite el motor del navegador (terreno, exportar 3D) se deja pedido para el editor.
- Catálogo y publicar: «publicar» es compartir solo con quien tiene cuenta (assets y mapas). Nada se publica solo. La IA solo publica con
  `publicar_assets` (o `editar_asset(publicar=true)`), lo propio, si el token tiene el permiso «Publicar» (`tokens_api.publicar`,
  `oauth_conexiones.publicar`, migración 026, apagado; Cuenta → Conexiones) y si pasa las validaciones (`api/app/publicar.py`; ficha,
  miniatura, revisión, triángulos, personaje armado). El chat del panel no publica. Cada publicación va a `asset_publicaciones` (web y MCP)
  con `via`. Prueba: `prueba_mcp_publicar.py`; detalles en `docs/MCP.md`. Publicar guarda una versión fija (`asset_versiones`); el catálogo de cada persona (`catalogo_usuario`)
  apunta a una versión y nunca cambia solo. Prueba: `api/pruebas/prueba_catalogo.py` (incluye que todo pida sesión).
- Texturas de las piezas: `api/app/texturas.py` (base en `api/texturas/`, mismos ids que los materiales del editor; subidas con Pillow).
  Las coordenadas son gemelas: `uv_textura` (`mallas.py`) y `uvTextura` (`mallas.ts`). Prueba: `api/pruebas/prueba_texturas.py`.
- Panel: Mis assets (`sitio/src/panel/vistas/assets.ts`) y Biblioteca (`biblioteca.ts`). Editor: Construir → Mis assets
  (`editor/src/construccion/mis_assets.ts`); una puerta o ventana con `modelo` se dibuja con el GLB del asset dentro del hueco.
- Versiones en vez de duplicados: cada guardado de un asset con piezas (creador, asistente o «volver») queda en `asset_historial`
  (`_apuntar`, `historial_trabajo`, `volver_a` en `biblioteca.py`). El asistente cambia lo que ya existe con `ver_asset` + `editar_asset` (MCP) o
  `leer_modelo` + `cambiar_modelo` (chats del editor y del creador), nunca creando otro. No confundir con `asset_versiones`: esas son las fijas que se publican.
- Biblioteca de assets: `api/app/rutas/biblioteca.py`; los `.glb` de `api/biblioteca/` se publican al arrancar. Modelos con piezas
  (`crear_asset` del MCP, `crear_modelo` del editor): `api/app/modelos.py` (GLB y miniatura SVG sin dependencias).
- Creador de assets: página `/creador` (`sitio/src/creador/`, con `three` de npm empaquetado). Sus formas (`mallas.ts`) tienen que coincidir
  con las de `api/app/mallas.py`; si añades una forma, va en los dos sitios (y en los esquemas de `crear_asset`/`crear_modelo`). Detalles en `docs/MCP.md`.
- El chat del panel (`sitio/src/panel/vistas/asistente.ts` → `POST /api/asistente`) usa las herramientas del MCP: una herramienta nueva
  del MCP aparece sola en el chat. Lanza `ToolError` (no `ValueError`) para que el mensaje llegue al cliente.

- Piezas reutilizables (`docs/DISENO_PIEZAS.md`): tabla `piezas`, lógica en `api/app/piezas.py`, rutas `api/app/rutas/piezas.py`, sección de
  permisos «piezas». Contenido relativo a su base: `objetos` (del editor) y/o `partes` (del creador). Cada copia lleva `props.pieza = {id, v,
  ins, o: [x, y, z, giro]}` (en el creador, `pieza` en la parte); el giro se cuenta igual en `objetos_para` (Python) y `colocar`
  (`editor/src/construccion/piezas.ts`, `OOPiezas`): si cambias una, cambia la otra. Creador: `sitio/src/creador/piezas.ts`; panel:
  `sitio/src/panel/vistas/piezas.ts`. Asistente: MCP `listar_assets(clase=pieza)`/`colocar_asset(pieza)`/`crear_asset_desde_seleccion` (y
  `aplicar_override_a_prefab`, `revertir_instancia`, `desvincular_instancia`); `buscar_piezas`/`insertar_pieza`/`guardar_pieza` en los chats del editor
  (`asistente.ts`) y del creador (`chat.ts`). Pruebas: `prueba_piezas.py`, `prueba_mcp.py` y `node editor/pruebas/prueba_piezas_nav.mjs <url>`.
- Forma `malla` (vertices de −0.5 a 0.5, `poligonos`, `simetria`): gemelas `malla` en `mallas.py` y `mallas.ts`. La deja el modelado del
  creador (Tab: `sitio/src/creador/edicion.ts` la interfaz, `modelado.ts` las operaciones puras: extruir, biselar, corte en bucle, medidas,
  simetría, unir y separar). Pruebas: `prueba_mallas.py`, `node sitio/pruebas/prueba_modelado.mjs` y `prueba_creador_nav.mjs <url>`.
- Revisor de modelos (`revisar` en `api/app/modelos.py`): mira las mallas de verdad, no solo las cajas (`_revisar_mallas`): piezas
  flotando aunque estén dentro de una carrocería, hundidas en un piso, vidrios que cortan algo; arregla bajando o arrimando a lo más
  cercano. Sin numpy: si lo cambias, mide el tiempo (hoy ~0,5 s un coche de 112 piezas). Casos malos y buenos en `prueba_espacio.py`.
- Medidas y revisor del mapa: `api/app/espacio.py` (sin Claude). Mallas de piezas: `api/app/mallas.py` y su gemela
  `sitio/src/creador/mallas.ts`. Pruebas sin servidor: `prueba_espacio.py` y `prueba_mallas.py`. Cada regla nueva del revisor lleva un caso malo
  y uno bueno (que no avise de más).

## Construcción (editor)

- Clasificar objetos: `espacio.clase` (por tipo; catálogo por su categoría; modelos por el `uso` de su ficha en `biblioteca_assets`), nunca
  por las palabras del nombre (auditoría 2, `docs/mcp/AUDITORIA_2.md`). Los modelos se nombran por su asset (`Mapa.assets`). El revisor
  no avisa de uniones de muros con muros, torres o piezas de muralla (`union_valida`), da cada par una vez y calla lo marcado con
  `marcar_intencional` (`props.revision_ok`). Pruebas: `prueba_espacio.py` y `prueba_mcp_mejoras.py`.
- Capas y grupos solos: `api/app/ordenar.py` (plan sin escribir → operaciones del motor). `construir` y `colocar_asset` ordenan lo
  nuevo en el mismo lote; `ordenar_mapa` ordena un mapa entero (sin forzar, solo lo de «General» y lo que no está en un grupo).
  En el editor, el chat hace lo mismo con `OOOrdenar` (`construccion/ordenar.ts`, capas por tipo y un grupo por `construir`, en el
  mismo paso de Deshacer): si cambias las capas o los nombres de grupo, cambia las dos.
- Deformar caja: `datos.deformar` = 8 desplazamientos [dx, dy, dz] de las esquinas (índice x + 2·y + 4·z, ejes propios). Gemelas:
  `geo::deformacion` (motor), `espacio.deformacion`/`esquinas` (Python) y `OODeformar` (`construccion/deformar.ts`: solo el dibujo; mover
  una esquina es la op `deformar` del motor por WASM). Lo deformado se dibuja como malla propia (`f: 'def'`, fuera de las instancias:
  `sinInst` en `editor.ts`; también en exportar y Unity); los modelos GLB, en `importar.ts`. Editor: Tab (o el botón del inspector en
  muros, donde Tab es «Puntos de pared») → `edicion_pro.ts`. Prueba: `node editor/pruebas/prueba_deformar_nav.mjs <url>`. El motor tiene además espejo, duplicar_circulo, restar,
  inclinar, seleccionar, alinear y distribuir (`nucleo/src/operaciones/mas.rs`), y `"ids": "$N"` encadena con el resultado de otra.
- Historial: lo que guarda el editor por `/api/db` (objetos, grupos, capas) también es un lote (`OPS.apuntar_editor`, migración 023):
  se juntan las escrituras seguidas de una persona (4 s); `X-OO-Via` (asistente) y `X-OO-Paso` (nombre del paso) los pone `local.ts`.
  Al actualizar una copia de pieza se conservan los ids (`rehacer_copia`, `props.pieza.po`).
- Auditoría 2, medios y bajos (`prueba_mcp_auditoria2.py`): medidas ≤ 0 se rechazan (no se recortan), estilo de puerta y modelo de
  ventana desconocidos dan error con la lista (`_de_lista`/`COLORES_PUERTA` en `plataforma.py` y `deLista` en `asistente.ts`), la ventana
  no guarda `colorMuro` (lo toma de su pared), el origen de una pieza nueva es el centro de su caja real, `usos` de una pieza cuenta sus
  copias (`piezas.copias`, índice de la migración 024), `ver_asset` da `version_publicada` y `version_trabajo`, el render no dibuja capas
  ocultas y las respuestas del MCP salen sin ruido de coma flotante (`_limpiar_numeros`).
- Huecos de escalera: `abrirHuecos` (`escaleras.ts`) los repasa siempre que se arma el mapa, venga la pieza de donde venga. Las losas se
  recortan con `OORecorte` (`editor/lib/recorte.ts`, empaquetado con `polygon-clipping`): no metas agujeros a mano en la forma.
- Escalera nueva (`escalera` con `v: 2`, `docs/DISENO_ESCALERAS.md`): cuentas en `construccion/escalera_plan.ts` (presets, tramos ≤ 16,
  contrahuella ≤ 18 cm, solucionador que nunca deja una escalera imposible), barandas en `barandas_sistema.ts` (`OOBarandas`, también para
  balcones), dibujo/herramienta/asas en `escalera_nueva.ts`. Las viejas (sin `v`) siguen en `escaleras.ts` y módulos `escaleras_*.ts`.
  Gemela del servidor: `api/app/escalera_plan.py` (`datos_escalera` de `plataforma.py`): si cambias una, cambia la otra;
  `node editor/pruebas/prueba_escaleras.mjs` las compara. En el navegador: `node editor/pruebas/prueba_escaleras_nav.mjs <url>`.
- Balcón, terraza, pasarela y almenas (objeto `balcon`): `construccion/balcones.ts` (`OOBalcones`). Se pega a la pared, toma el nivel del
  piso interior, entra hasta el eje de la pared, se estira hasta paredes y pisos a < 60 cm (sin franjas abiertas), abre la salida (la ventana
  pasa a puerta; en muros de varias plantas, un vano) y pone baranda (`OOBarandas.contorno`) solo en los lados abiertos. El asistente usa
  `construir.balcones` (`OOBalcones.pedido`); gemela simple sin el estirado: `datos_balcon` de `plataforma.py`. Prueba:
  `node editor/pruebas/prueba_balcones_nav.mjs <url>`; MCP en `prueba_mcp.py`.
- Laderas: llaves, cofres y enemigos en más de 40° avisan al colocar (`espacio.en_ladera`, `OOLaderas` en `juego/laderas.ts`: gemelas) y se
  bajan al punto caminable más cercano (≤ 35°) con `bajar_a_caminable` (MCP) o el botón de la pestaña Juego. Prueba: `prueba_relieve.py`.
- Escaleras que no llegan al piso (hueco o desnivel en la última huella): `llegada` en `escalera_plan.ts`/`.py` (gemelas); la herramienta,
  `construir` (`_escaleras_hasta_el_piso`) y el revisor las recolocan; `revisor_obra.ts` las marca con «Arreglar».
- Paso estrecho (< 80 cm delante de una puerta por un objeto que no es arquitectura): `estrechos` en `revisor_obra.ts` y su gemela en
  planta `pasos_estrechos` (`espacio.py`); casos en `prueba_revisor_obra_nav.mjs` y `prueba_espacio.py`.
- Revisor de la construcción (Construir → «Revisar construcción», `construccion/revisor_obra.ts`, `OORevisorObra`): huecos, bordes con
  caída sin baranda, flotando y atravesado en Rust (`nucleo/src/revisor.rs` por el motor); pasos bloqueados (puertas, vanos, arcos)
  con la misma colisión de Caminar (`A.pickRayo`, `todo: true`), diciendo qué bloquea. El asistente los recibe como `obra` en
  `revisar_mapa` y al construir. Prueba: `node editor/pruebas/prueba_revisor_obra_nav.mjs <url>` (malo y bueno por regla).
- El asistente construye con la herramienta `construir` (mismos objetos que a mano).
- Cuentas sin navegador en `nucleo/menu.ts`; prueba: `node editor/pruebas/prueba_construir.mjs`.
- Puertas que se mueven (garaje enrollable/seccional/basculante, corrediza, granero, bolsillo) y trampillas: `construccion/puertas_auto.ts`.
  No giran como las normales: `catalogo.ts` dibuja cada estado con `o.aperturaViva` y se reescriben solo sus piezas (`A.animarNuevo`); el
  modo Caminar las abre al acercarse (`datos.auto`). Las trampillas abren hueco en la losa como las escaleras (`abreHueco` en `escaleras.ts`).
  La IA las pone con `construir` (`puertas`, `trampillas`; `paredes[].tipo`): `datos_puerta` de `plataforma.py` y `asistente.ts` hacen
  las mismas cuentas; si cambias una, cambia la otra.
- Paredes de la IA: los extremos que casi se tocan (< 30 cm) se juntan al crearlas, con las que ya hay y entre sí, también en T
  (`unir_extremos` en `plataforma.py` y su gemela `OOUnionParedes.unirExtremos` en `nucleo/menu.ts`: si cambias una, cambia la otra).
  Al construir paredes en el editor se detectan las habitaciones como a mano. El área de una habitación sale siempre de sus puntos
  (`areaHab` en `editor.ts`); el revisor avisa `area_cero` y `recinto_abierto` (`espacio.py`). Pruebas: `prueba_espacio.py`,
  `prueba_construir.mjs` y `node editor/pruebas/prueba_recintos.mjs <url>`.
- Caminar pisa el terreno con relieve (`terreno` en `caminar_pro.ts`, con `OOTerreno.alturaEn`): el suelo es lo más alto entre la pieza
  de abajo y el terreno si se alcanza con un paso (50 cm); una ladera más alta frena como una pared. Un escalón de 45–50 cm se sube
  (solo choca el rayo bajo y detrás hay suelo a un paso). Prueba: `node editor/pruebas/prueba_caminar_escaleras_nav.mjs <url>`.
- Caminar (primera persona): los techos se ven siempre (se quita el corte de planta y lo que oculta la barra de capas; vuelve al salir).
  «Ocultar techos» (T) es opcional y se recuerda (`cortaTechos` en `localStorage['oo-caminar']`). Prueba con captura:
  `node editor/pruebas/prueba_caminar_techos.mjs <url>`.
- Altura al colocar o mover (IA): nunca por debajo del terreno salvo `en_alto`; al mover en planta sigue igual de alto sobre el terreno.
  Mismas cuentas en `colocar` de `plataforma.py` y `_ops_de_cambio` (`editar_objetos` del MCP) y en `colocar_objetos`/`editar_objetos` de `asistente.ts`. Prueba: `api/pruebas/prueba_relieve.py`.
- Teclas configurables (`docs/PRIMERA_PERSONA.md`): `nucleo/teclas.ts` (`OOTeclas`) tiene las acciones de primera persona (teclas físicas,
  nunca Ctrl/Alt/Cmd: Ctrl+W cierra la pestaña), la ventana «Teclas y primera persona» (también los atajos del editor de `productividad.ts`,
  sin las combinaciones del navegador: `RESERVADAS`) y lo guarda en la cuenta (`preferencias.teclas_editor`) o en el navegador. Una tecla
  nueva de Caminar va en `CAMINAR` y se pregunta con `OOTeclas.accion(e)`/`pulsada(id, teclas)`, nunca por `e.code` fijo. Panel compacto
  (barra de íconos, «?» y tuerca cerrados al entrar) en `caminar_pro.ts`. Prueba: `node editor/pruebas/prueba_primera_persona_nav.mjs <url>`.
- Caminar más vivo: `escena/caminar_vivo.ts` (`OOCaminarVivo`), aparte de `caminar_pro.ts` (movimiento y choques: no lo mezcles).
  Envuelve `OOCaminar.mover` y quita el balanceo antes de los choques. Pasos sintetizados con Web Audio según el suelo, ambiente dentro
  y fuera, puertas que suenan, E enciende o apaga luces sin guardarlo (`OOLuces.alternar` y `restablecer` en `iluminacion.ts`),
  Z acerca la vista, P saca una foto, M silencia y B activa la «cámara viva». Prueba: `node editor/pruebas/prueba_caminar_vivo.mjs <url>`.
- Minimapa: foto cenital con el mismo renderer (`minimapaCenital` en `editor.ts`: ortográfica, up = -Z, norte arriba, sin espejo); si no hay
  WebGL, cajas ordenadas por altura. Caminar recorta ese fondo (`A.mmFondo`). Prueba con capturas: `node editor/pruebas/prueba_minimapa.mjs <url>`.
- Hojas y marcos de puertas (`docs/PUERTAS_MARCOS.md`): toda pieza de hoja sale de `hojaGirada` (catalogo.ts o aberturas_pro.ts), que le pone
  `gz` = [x, z, sentido] de su eje de giro (arista de la cara de fuera); lo que no lo lleva es marco y nunca se mueve. Caminar abre con
  `o.aperturaViva` y `juego_unity.ts` separa las hojas por `gz`: un estilo nuevo tiene que pasar su hoja por `hojaGirada`. Prueba:
  `node editor/pruebas/prueba_puertas_marco_nav.mjs <url>` (marco fuera del vano, hoja abierta sin cortar el marco, caminar y Unity).
- Puertas y ventanas con estilo (medieval de una o dos hojas, portón de castillo con arco, moderna; ventanas de arco, medieval y
  aspillera): `catalogo/aberturas_pro.ts` (`OOAberturasPro`), que llena el vano entero que abre `huecoDe`. La IA las pone con `construir`
  (`puertas[].hojas`, `ventanas`): las ventanas solo en muros exteriores y mirando afuera (`lado_exterior`/`datos_ventana` en
  `plataforma.py` y su gemela `ladoExterior` en `asistente.ts`: si cambias una, cambia la otra). Casos en `prueba_espacio.py`.
- Etiquetas de m²: se ocultan tras los muros (rayo con caché), no se montan entre sí y en Caminar solo sale el cuarto donde estás
  (`dibujarEtiquetas` en `editor.ts`). Texturas de suelo: el motor (`generar_material` en `motor/src/textura.rs`) hace tierra, pasto,
  roca, adoquín, madera, arena, grava, nieve y losas a 1024 px con normales y rugosidad en el alfa, en gris y teñidas por el material
  (`texturaSuelo` en `materiales_pro.ts`); los suelos con material del catálogo las usan solos (`materialAuto` en `materiales.ts`, solo
  la vista) y el terreno mezcla cuatro por zonas en su shader (`terreno.ts`). Prueba con capturas: `node editor/pruebas/prueba_visual.mjs <url>`.
- Edición directa (`docs/AUDITORIA_EDICION.md`): `construccion/edicion_pro.ts` (`OOEdicion`) tiene tres modos.
  - Caja de escalado: modo Escalar del gizmo (K), con asas en caras y esquinas; el lado opuesto queda fijo (Alt: desde el centro, Mayús:
    proporcional) y se escribe «+20» y Enter. Lleva el panel «Tamaño por lado» con ancla.
  - Editar puntos (Tab) en suelos, techos y plataformas. «Convertir en polígono» pasa una caja a plataforma con puntos.
  - Entrar a un grupo con doble clic. Esto se mete en `colocarPivote`, `clicSeleccion` y `asas.ts` (`tomaGizmo`, `grupoAbierto`, `tapaAsas`).
  - Los grupos entran en Deshacer con `A.guardarColPaso` (no uses `guardarCol('grupos', …)` directo). Las copias de pieza llevan una
    firma (`props.pieza.f`, `rf`): con cambios locales, «Actualizar copias» no las pisa; en su panel hay «Revertir» y «Aplicar al original».
  - Asas de la caja y de los puntos: capa SVG encima de la vista (`.oo-asa-escala`): tamaño fijo en pantalla, borde oscuro, resaltado,
    cursor de redimensionar y medida en vivo junto al asa. En Escalar, arrastrar el cuerpo de lo elegido escala desde el asa más cercana
    (nunca mueve: antes, fallar el asa por un píxel movía el objeto).
  - Pruebas: `node editor/pruebas/prueba_edicion_nav.mjs <url> [capturas]` y `prueba_escalar_nav.mjs <url> [capturas]` (ratón y teclado de
    verdad con `N.arrastrar`/`N.teclear` de `navegador.mjs`; cada tipo: cubo, objeto, muro, suelo, losa, plataforma, modelo, pieza, grupo,
    selección múltiple y planta).
- Puntos de pared (Tab con una pared elegida): `construccion/paredes_puntos.ts` (`OOParedesPuntos`). La pared y las unidas por los
  extremos se editan como una línea: mover puntos, doble clic parte la pared (también curva), cubo verde para curvar, Supr quita un punto.
  Las cuentas son puras en `paredes_calc.ts` (`OOParedesCalc.calcular({calc: 'pared_…'})`, mismo contrato que `nucleo/src/operaciones`,
  pensado para pasar a Rust). `anclajes.ts` pega las puertas y ventanas con `OOParedesCalc.pegar`/`reubicar` (también sobre el arco),
  y `partesCurva` abre sus vanos en las paredes curvas. Pruebas: `node editor/pruebas/prueba_paredes_calc.mjs` (casos de paridad en
  `casos_paredes_calc.json`; `--grabar` los reescribe) y `node editor/pruebas/prueba_paredes_puntos_nav.mjs <url> [capturas]`.
- Vista en vivo del asistente en el editor: `nucleo/asistente_vivo.ts` (resaltado, Seguir, pasos y deshacer por paso o por encargo).
- «Proponer mejoras»: `proponer_mejoras` (en `asistente.py`, para los tres chats) no se ejecuta: el encargo termina y la elección vuelve
  como su resultado (`texto_eleccion` en `encargos.py`). Va sola; tarjeta en `sitio/src/mejoras.ts` (editor: `editor/lib/mejoras.ts`).
  Datos: `espacio.analizar` (MCP `analizar_mapa`, op `analizar` del editor). Detalles en `docs/MCP.md`; pruebas `prueba_mejoras.py` y `.mjs`.

## Utilizables y efectos

Diseño y estado en `docs/DISENO_UTILIZABLES_EFECTOS.md`.

- **Tabla compartida.** Los campos de cada clase están en `nucleo/src/componentes.json`. Su copia `api/componentes.json` tiene que ser
  idéntica. Hay tres limpiadores gemelos: `nucleo/src/componentes.rs`, `api/app/componentes.py` y `sitio/src/componentes.ts` (en el editor,
  `window.OOComponentes` por `editor/lib/componentes.ts`). Los tres pasan `nucleo/src/casos_componentes.json`, que reescribe
  `python3 api/pruebas/prueba_componentes.py --grabar`. Si cambias uno, cambia los otros.
- **Utilizables.** Van en `props.utilizable`: arma, vehículo, herramienta, llave, consumible o recogible.
  - Se mezclan campo a campo, con este orden de prioridad: props, después el asset (columna `utilizable` de `biblioteca_assets`, migración
    025, que `a_proyecto` copia al asset del mapa) y después el catálogo (`utilizable:<sub>`).
  - `props.utilizable = false` es un prop a propósito. Es `false` y no `null` porque `guardarProps` quita los `null`.
  - En el editor: pestaña Juego del inspector, con puntos de color en la vista (`juego/utilizables.ts`, `OOUtilizables`). En el creador:
    «Uso en el juego» (`sitio/src/creador/utilizable.ts`).
- **Efectos.** Pueden ir sueltos, como objeto `efecto:<clase o preset>` con `datos.efecto`, `datos.fx` y el tamaño en `sx`/`sy`/`sz`. O
  pegados a un objeto, en `props.efectos` (como mucho 8).
  - Vista previa en `escena/efectos.ts` (`OOEfectos`): luces reales (como mucho 8), partículas animadas y postprocesado aproximado con
    filtros CSS cuando la cámara está dentro del volumen.
  - Catálogo «Utilizables» y «Efectos» en `catalogo/catalogo_juego.ts`.
- **Exportar.**
  - Unity: manifiesto v2 (`con_utilizable`, `utilizable` y `efectos`, desde `componentes.rs`), con marcadores y componentes creados por
    `MapCreatorImportador.cs` (URP y HDRP por reflexión).
  - Godot: nodos «Utilizables» y «Efectos» en el `.tscn`, más `mapcreator.json` (`nodosJuegoGodot` en `exportar.ts`).
- **IA.** MCP: `crear_efectos` y `marcar_utilizable`. Las dos están también en los chats (`asistente.py` y `asistente.ts`; en el creador,
  `marcar_utilizable`).
- **Pruebas.** `cargo test`, `api/pruebas/prueba_componentes.py` (con `puerta`), `node sitio/pruebas/prueba_componentes.mjs` y
  `node editor/pruebas/prueba_efectos_nav.mjs <url> [capturas]` (editor y creador).

## Catálogo mejorado (modelos de fábrica v2)

- Inventario y estado en `docs/CATALOGO.md`; capturas de antes y después con `node editor/pruebas/prueba_catalogo_nav.mjs <url> <carpeta> [filtro]`
  (también comprueba que la v2 cabe en la huella de la v1, Actualizar/Volver y una caja de colisión por objeto v2 en Godot).
- Versión del modelo en `datos.mv`: `catalogo/catalogo_v2.ts` pone `mv: 2` en las fichas de `OO.ITEMS` (de ahí lo toman Colocar, el asistente y
  el MCP por `catalogo_items.json`) y dibuja la v2 solo si el objeto la pide. **Nunca cambies lo ya colocado sin `mv`**: sigue en v1 hasta
  «Actualizar al modelo nuevo» (`catalogo/actualizar_modelos.ts`, inspector y «Actualizar todo el mapa»). Cada v2 pasa por `encajar` (cabe en
  la caja de la ficha). Las mallas reales del juego (`OOModelos`) mandan sobre la v2. `localStorage['oo-catalogo-v1']='1'` dibuja todo como antes.
- Acabados PBR (`apariencia/acabados.ts`, `OOAcabados`): pieza con `a: 'madera'|'metal'|…` → malla instanciada `'<base>@<a>'` con textura del
  motor de 1024 px (generada en segundo plano: material liso provisional hasta tenerla) y canto suave en el sombreado; `bv: true` = canto suave
  sin textura (`boxB`). Paredes, cubiertas y fundaciones lo toman solos de su material (`deObra`). Calidad «baja» lo apaga. Exportar no cambia:
  las piezas son las mismas con su color. Texturas nuevas del motor (`textura.rs`): ladrillo, bloque, enlucido, hormigón, tejas, chapa, metal,
  tela y veta (11–19).
- Paredes nuevas con zócalo de 10 cm (`params.pared`) y remate opcional (`datos.remate`, `revestimientos.ts`). Cubierta con forma sin color
  pedido → el de su cubierta (gemelas: `datos_losa` de `plataforma.py` y `construir` de `asistente.ts`).
- Modelos de sistema de la Biblioteca (`api/biblioteca/*.glb`): `sincronizar_sistema` guarda una versión fija (`asset_versiones`) cada vez
  que cambia el archivo; prueba `api/pruebas/prueba_sistema_versiones.py` (dentro del contenedor).

## Reportar fallos

- Botón y formulario: `sitio/src/fallos.ts` (registro de los últimos errores de consola y de red al importarlo, captura reducida, contexto
  técnico, «Qué se envía»). Panel: menú Ayuda («Reportar un fallo» y «Mis reportes», `panel/vistas/fallos.ts`, punto `#puntoFallos`);
  creador y Personajes: bicho en `.cr-acciones`; editor: `editor/lib/fallos.ts` (→ `editor/js/lib/fallos.js`, primer script de
  `index.html`) y `nucleo/fallos_editor.ts` (bicho `#bFallos` junto a Atajos, captura con `OOEditor.api.capturaVista`; si no cabe, `cabecera.ts` lo pasa al «⋯» como «Reportar un fallo»).
- Servidor: `api/app/fallos.py` (limpia otra vez el contexto, imágenes con `adjuntos.procesar_imagen`, topes por persona, avisos) y
  `rutas/fallos.py` (`/api/fallos` para cualquiera con cuenta; `/api/admin/fallos` solo admin). Tablas `fallos` y `fallo_comentarios`
  (migración 028). Administración → Fallos reportados: `panel/vistas/admin_fallos.ts`. MCP admin: scope `fallos` (`listar_fallos`,
  `ver_fallo`, `cambiar_fallo`).
- Nunca guardes en el contexto tokens, correos ni consultas de URL: `limpiar_contexto` lo filtra, pero no lo mandes desde el navegador.
- Pruebas: `api/pruebas/prueba_fallos.py <url>` (en el contenedor, con OO_ADMINS) y `node sitio/pruebas/prueba_fallos_nav.mjs <url> [capturas]`.

## Rendimiento del editor

- Medición y decisiones en `docs/RENDIMIENTO.md`; prueba `node editor/pruebas/prueba_rendimiento.mjs <url> [carpeta] [salida.json]` (escena grande
  tipo castillo: ~560 objetos, 160 copias GLB, terreno con relieve, 30 luces). `api.perf` del editor guarda los tiempos del bucle por fase.
- Las piezas de los objetos son 7 `InstancedMesh` (`M` en `editor.ts`); las copias GLB sin esqueleto, un `InstancedMesh` por malla del
  modelo (`instanciar` en `importar.ts`); los modelos reales del juego (`juego/modelos_juego.ts`), un `InstancedMesh` por pieza con el
  color de cada copia en `instanceColor` (prueba `node editor/pruebas/prueba_modelos_juego.mjs <url>`, que sirve un `/_modelos` falso).
  Un objeto que necesite geometría propia no puede ir en esas instancias: va como las `poly`.
- Sombras bajo demanda (`shadowMap.autoUpdate = false`): lo que solo mueve la cámara marca `sucioCam`; lo que cambia la escena, `sucio`
  o `A.marcar()`. Si añades un cambio de escena que solo pone `sucioCam`, la sombra queda vieja.
- `caras_coplanares.ts` memoriza el desempate (huella exacta de las cajas): prueba `node editor/pruebas/prueba_caras_memo.mjs`.

## Personajes

- Página `/personajes` (`sitio/src/personajes/`: `index.ts` visor y controles, `trabajador.ts` Worker que carga `motor.wasm`, `tabla.ts`
  nombres en pantalla) y panel `#personajes` (`sitio/src/panel/vistas/personajes.ts`). Diseño y estado: `docs/DISENO_PERSONAJES.md`.
- El modelo lo arma Rust (`nucleo/src/personaje/`, función `personaje` del motor). La tabla de parámetros es `nucleo/src/personaje/parametros.json`
  y **su copia `api/personajes/parametros.json` tiene que ser idéntica** (la valida `limpiar` en `api/app/personajes.py`, gemela de
  `Personaje::desde_valor`): si cambias una, copia la otra (`prueba_personajes.py` lo comprueba).
- Servidor: `api/app/personajes.py` (lógica, también para el MCP) y `api/app/rutas/personajes.py`; tablas de la migración 018; base en
  `api/personajes/base/*.json`. Sección de permisos `personajes`. El GLB lo sube el navegador (al guardar, o solo al abrir uno sin modelo).
- En el editor: `importar.ts` clona los assets con piel con `SkeletonUtils` y los anima (`props.animacion` de cada copia; Propiedades →
  Animación; `editar_objetos(animacion)` en `asistente.ts` y `plataforma.editar`: gemelas).
- Exportar para juegos (`nucleo/src/personaje/juego.rs` y `unity.rs`, función `personaje_exportar` del motor): reduce con
  `decimar.rs` (colapso de aristas con error cuadrático) a la calidad elegida, una malla por LOD con una submalla por material (ojos
  juntos), color horneado en una textura (UV por par de triángulos), pies en y = 0, 9 animaciones (`bucle` en el manifiesto) y datos de
  juego (`juego` de los parámetros: rol, clase, vida; gemelas `datos_juego` y `limpiar`). El paquete trae su propio importador
  **versionado** `nucleo/src/unity/MapCreatorPersonajes_v1.cs` (Humanoid, bucles, materiales, controlador y prefab) y
  `MapCreatorPersonaje.cs` (solo se le añaden campos); no lleva el importador de mapas. Un cambio incompatible va en `_v2` y
  `"importador": 2`, sin tocar el v1.
- Pruebas: `api/pruebas/prueba_personajes.py` (servidor, permisos, MCP), `node sitio/pruebas/prueba_personajes_nav.mjs <url> [carpeta]`
  (página con capturas) y `node editor/pruebas/prueba_personajes_editor.mjs <url> [carpeta]` (en un mapa); Rust con `cargo test`.

## Sesiones, permisos y administración

- Sesiones en `api/app/seguridad.py`: `sesiones` (familia) + `sesion_tokens` (solo SHA-256). Cookies `mc_acceso` (15 h) y `mc_renovar`
  (rota en cada uso; reusar una vieja pasada la gracia revoca la familia). Inactividad 2 h, o 7 días con `usuarios.mantener_sesion`.
  La rotación es transparente en `usuario_opcional`; las cookies nuevas las pone el único middleware de `main.py`.
- Todo lo de sesiones y administración queda en `auditoria` (`auditar(...)`, nunca lanza). Las acciones de la plataforma se apuntan
  solas según `permisos.EVENTOS` (+ texto en `NOMBRES_EVENTOS`).
- Permisos: `api/app/permisos.py` (rol admin/editor/lector + nivel propio por sección en `usuarios.permisos`). El middleware aplica
  `REGLAS` a toda `/api/` y `/mcp/`: **una ruta nueva que escribe o que pertenece a una sección necesita su regla** (y su caso en
  `prueba_admin.py`). En el MCP el middleware solo ve la sección «mcp»: cada herramienta se registra con `@herramienta` (no `@mcp.tool`)
  y declara sus secciones en `PERMISOS_HERRAMIENTAS` (`mcp_servidor.py`; sin entrada no arranca). Vale también para el chat del panel, que
  no pasa por el middleware, y lo que escribe queda en el registro (`mcp_herramienta`). Prueba: `prueba_mcp_permisos.py`. La IA: `comprobar_ia` y `registrar_uso` (tabla `asistente_uso`) en `rutas/asistente.py`.
- Exportar e importar se hacen en el navegador: el servidor no los puede frenar. En el editor (modo nube) el permiso lo da
  `OOPuedeExportar()` (`local.ts`, desde `/api/cuenta/yo`; vale «no» hasta saberlo) y lo preguntan todas las descargas e importaciones
  (`descargar` de `exportar.ts` y de `terreno.ts`, prefabs, cambios del juego, `archivosNivel`); el botón solo se ve con
  `html.puede-exportar`. Una descarga nueva del mapa tiene que preguntarlo también.
- Panel: `sitio/src/panel/vistas/admin.ts` (usuarios, roles, ficha), `admin_enlaces.ts` (enlaces de registro con QR) y `admin_comun.ts`
  (chips y permisos efectivos, misma cuenta que `permisos.nivel`); guía de uso en `docs/ADMIN.md`.
- Enlaces de invitación: el token va también cifrado (`api/app/cifrado.py`, AES-GCM, clave `OO_CLAVE_SERVIDOR` o
  `<OO_DIR_ARCHIVOS>/.clave_servidor`) para volver a mostrarlo; se sigue buscando por `token_hash`. Los de registro llevan `cuenta_rol` y
  `cuenta_permisos` (migración 024), que aplica `registro` en `cuenta.py`; nunca «admin». Pruebas: `prueba_enlaces_registro.py` y
  `node sitio/pruebas/prueba_admin_enlaces_nav.mjs <url> [capturas]`.
- Pruebas de sesiones y administración: `prueba_sesiones.py` (servidor con duraciones
  cortas, ver su cabecera), `prueba_admin.py` (con `OO_ADMINS=admin-prueba@prueba.test`) y `node sitio/pruebas/prueba_admin_panel.mjs <url>`.

## Portada, miniaturas y pantallas

- Portada (`sitio/index.html`, `sitio/css/landing.css` propia y ligera, `sitio/src/paginas/landing.ts` sin `comun.ts`): capturas y video
  reales en `sitio/img/landing/` (datos de prueba, nunca de usuarios). «Pedir acceso» → `POST /api/acceso` (`api/app/rutas/acceso.py`,
  tabla de la migración 020, pestaña Administración → Solicitudes). Los botones dicen siempre «Pedir acceso» (acceso por invitación), aunque el registro esté abierto.
  Prueba: `node sitio/pruebas/prueba_landing.mjs <url> [carpeta]` (escritorio, laptop 125 %, tableta y móvil, claro y oscuro) y
  `api/pruebas/prueba_acceso.py`.
- Miniaturas reales de los mapas: el editor saca una vista 3/4 (`capturaMiniatura` en `editor.ts`: sin corte de planta ni ayudas,
  encuadra lo construido sin el suelo grande ni la vegetación) y `nucleo/miniatura_mapa.ts` la sube (al abrir un mapa sin miniatura,
  cuando cambia y se queda quieto, y al salir). Servidor: `/api/proyectos/<id>/miniatura` (WebP con Pillow, migración 019). El panel
  pone el plano solo si no hay. Vistas de las plantillas del sistema: `sitio/img/plantillas/<id>.webp` (misma captura). Pruebas:
  `api/pruebas/prueba_miniaturas.py` y `node sitio/pruebas/prueba_miniaturas_nav.mjs <url>`.
- Pantallas de laptop (1366×768, 1536×864, 1920×1080 y 16", al 100 % y 125 %): `node sitio/pruebas/prueba_responsive.mjs <url> [carpeta]
  [tamaño]` recorre el panel (todas las vistas y diálogos) y el editor (barra, cada menú, Ajustes, Atajos, asistente, menú contextual)
  y avisa de textos cortados, montados o fuera de la pantalla. Las barras flotantes de la vista 3D usan container queries sobre `#vista`
  (lo que cuenta es el espacio de la vista, no la ventana). `prueba_pantallas.mjs` es la rápida del menú Exportar y la barra lateral.
- Cabecera del editor (`#barra`): la compacta `editor/src/nucleo/cabecera.ts` (`OOCabecera`). Nada se encoge salvo el nombre del mapa
  (recortado con «…», entero en el tooltip); si no cabe, aplica `PASOS` en orden: textos a íconos y después los botones menos usados al
  menú «⋯» (`#menuMas`, se mueven con sus ids). Guardado, 3D/Planta/Caminar, deshacer/rehacer y Exportar no se van nunca. Un botón nuevo
  en la barra: decide si va en `PASOS` (y su texto en `TEXTO_MENU` si es solo un ícono). El Asistente del editor es solo la burbuja
  (`#asisBurbuja`) y Ctrl+I (atajo configurable en `productividad.ts`): no vuelvas a poner un botón arriba. La barra del catálogo cambia
  las fichas de filtro por una lista con el panel estrecho (`@container catder`). Prueba: `node editor/pruebas/prueba_cabecera_nav.mjs <url> [capturas]`.

## Juegos y carpetas

- Un juego es una carpeta con `es_juego` (tabla `carpetas`): sus mapas (`carpeta_mapas`, con `juego` y un índice parcial: un mapa en un
  solo juego) son los niveles en orden, y sus assets (`carpeta_assets`) los recursos; los personajes son assets de categoría «personaje».
  Lógica en `api/app/juegos.py`; rutas `/api/juegos` y `/api/carpetas` (las dos llevan a lo mismo) en `rutas/juegos.py`; MCP:
  `ver_juego`, `crear_juego`, `editar_juego` (también añade recursos).
- Contexto para la IA: `bloque_contexto` (`<juego>` o `<carpeta>`) va dentro del `<contexto>` del mensaje del usuario en
  `encargos._crear`, para los tres chats, solo cuando cambia; los archivos de la carpeta, una vez (`asistente_sesiones.carpeta_vistos`).
  El prompt del sistema no cambia.
- Exportar el juego entero: el panel (`sitio/src/panel/vistas/juegos.ts`) abre cada nivel en el editor en un marco con
  `?exportar_juego=<formato>`; `nucleo/nube.ts` llama a `OOExportar.archivosNivel` y manda los archivos con `postMessage`; el zip se
  arma en el panel (`sitio/src/zip.ts`). Uso: `docs/JUEGOS.md`. Pruebas: `prueba_juegos.py` y `node sitio/pruebas/prueba_juegos_panel.mjs <url>`.

## Versiones y Novedades

- La versión sale de `CHANGELOG.md` (Keep a Changelog en español, secciones Agregado/Cambiado/Arreglado/Eliminado/Seguridad, textos
  para usuarios). La leen `api/app/novedades.py` (`/api/salud`, `/api/novedades`) y su gemela `leer` de `scripts/novedades.mjs`: si
  cambias una, cambia la otra (`prueba_novedades.py` las compara). Panel: `sitio/src/panel/vistas/novedades.ts` (página, aviso, punto rojo,
  versión del pie). Guía y flujo de publicación en `docs/VERSIONES.md`.
- Antes de cada PR a `production`: `npm run novedades` (borrador desde los PRs de `main` que faltan), revisarlo y quitar la marca
  «borrador». El flujo `version.yml` frena el PR si la versión no sube. El reporte a StellarCode está preparado en `deploy.yml`.

## Producción

- Stack `map-creator` en el VPS, publicado en https://map-creator.stellarcodestudio.com (Cloudflare Tunnel).
- `OO_COOKIE_SEGURA=true` y `OO_REGISTRO_ABIERTO=false`: solo entran las cuentas ya creadas.
- Recomendado en el `.env` de producción: `OO_URL_PUBLICA=https://map-creator.stellarcodestudio.com` (enlaces de los correos) y
  `OO_IP_CABECERA=cf-connecting-ip` (IP real detrás de Cloudflare, para limitar intentos de entrada por IP).
- GitHub Actions (`.github/workflows/deploy.yml`) despliega solo lo que llega a la rama **`production`**, no `main`. Antes de tocar
  la base hace un `pg_dump` en `/opt/map-creator/backups`.

## Cómo está hecho el correo

- `api/app/correo.py` (envío SMTP en un hilo, plantillas) y `api/app/codigos.py` (códigos de 6 dígitos, límite de intentos).
- Con correo activo: verificación del correo al registrarse, «¿Olvidaste tu contraseña?», dos pasos opcional, cambiar el correo,
  invitaciones por correo y avisos. Detalles en `docs/ARQUITECTURA.md` → «Correo y códigos de verificación».
- Pruebas: `api/pruebas/prueba_correo.py` contra un servidor con `OO_CORREO_ARCHIVO=<carpeta>` (escribe los correos como JSON en
  vez de enviarlos). Nunca pruebes contra el SMTP real enviando correos sin que el dueño lo pida.

## TypeScript

- El código del navegador está en `sitio/src` (estricto) y `editor/src` (permisivo). **No edites `sitio/js` ni `editor/js`**: los
  genera `npm run build` (o `npm run dev`, que vigila) y no están en git.
- Antes de dar algo por terminado: `npm run tipos` sin errores y `npm run build`. La imagen de Docker hace las dos cosas y falla si
  los tipos fallan.
- Modelos de la API en `sitio/src/tipos.ts`. Globales del editor (`window.OO*`, `THREE`) en `editor/src/globales.d.ts`: si un módulo
  nuevo publica `window.OOAlgo`, decláralo ahí.
- Probar con el contenedor montando el repo: compila primero (`npm run build`), porque el servidor sirve `editor/js` y `sitio/js`.

## Rust (motor/, nucleo/, servidor/)

- **Decisión del dueño (2026-12-09): todo lo nuevo de servidor y de cálculo pesado se hace en Rust**, y Python se va pasando por fases
  (`docs/PLAN_RUST.md`). El asistente y el MCP siguen en Python por ahora. Un PR a `main` por fase.
- `servidor/`: puerta de entrada (axum) delante de Python; detalles en `servidor/README.md`. CI: `.github/workflows/rust.yml`.
- Reglas para todo el Rust: `cargo fmt`, `clippy --all-targets -- -D warnings`, sin `unwrap`/`expect` fuera de las pruebas
  (`[lints.clippy]`), y `cargo test`.

- `nucleo/`: cálculo puro sin dependencias que comparten el motor (WASM) y el servidor. Hoy: exportar a FBX 7.4, OBJ y .unitypackage
  (`nucleo::convertir`; el script de Unity que va dentro está en `nucleo/src/unity/`). Probar a mano: `cargo run --example exportar --
  mapa.glb carpeta`. Prueba en el navegador: `node editor/pruebas/prueba_exportar.mjs <url>`. Detalles en `nucleo/README.md`.
- Motor de operaciones del mapa (`nucleo/src/operaciones/`, docs/mcp/catalogo.md): **una sola implementación** de mover, escalar con ancla,
  puntos, formas, grupos, capas y copias de piezas. Lo usan el MCP (`aplicar_operaciones`, por `servidor/` en `/interno/operaciones`
  desde `api/app/operaciones.py`, `OO_NUCLEO_URL`) y el editor por WASM (`OOMotor.calcular`/`operar` en `edicion_pro.ts` y `piezas.ts`).
  Excepción decidida por el dueño a la regla del respaldo en TypeScript: aquí no hay copia; sin motor, esas herramientas avisan.
  Una operación nueva: `ejecutar` + `registro.rs` + prueba en `nucleo/src/operaciones/pruebas.rs`. El servicio `puerta` arranca siempre.
- Historial del servidor y papelera de objetos (migración 021, `api/app/operaciones.py`, rutas `rutas/historial.py`): cada llamada que
  escribe con el motor es un lote (`historial_lotes`/`historial_cambios`); deshacer solo si nadie tocó después esos documentos. El editor
  los muestra en Historial → «Cambios del MCP y del asistente». `si_version` (versión corta por objeto) evita pisar cambios ajenos.
  Pruebas: `api/pruebas/prueba_operaciones.py` y `node editor/pruebas/prueba_historial_nav.mjs <url>` (con `puerta` al lado).
- Exportar a Unity (`.unitypackage`, `nucleo/src/unitypackage.rs`). Estado frente al informe del 2026-12-09 en `docs/exportar/ESTADO_UNITY.md`.
  - El manifiesto es la versión 2:
    - posición y giro en ejes de Unity (z → −z; el FBX del paquete se gira 180° en Y con `girar_para_unity`, así que Unity ya no lo espeja);
    - datos de juego en campos, sacados por `nucleo/src/juego.rs` del nombre, los comportamientos y `props.juego`;
    - luces del GLB y de braseros y antorchas;
    - ambiente (`extras.oo_ambiente` de la raíz);
    - `solo_colision`, `sin_colision` y `avisos`, incluidas las laderas de más de 40° bajo llaves, cofres o enemigos.
  - El terreno se hornea a PNG (`terreno.rs`, `png.rs`).
  - Las piezas «-colonly» se quedan como colisión invisible solo en Unity; en FBX y OBJ se quitan. Las escaleras v2 llevan `Escalera_Colision-colonly` (`rampaEscalera` en `exportar.ts`).
  - En el editor (`glbDe`):
    - se espera a que carguen los modelos y uno que falta queda como `FALTA_MODELO`, nunca como caja;
    - `prepararMallas` pasa los colores de vértice a float (el GLTFExporter r147 rompe los uint8) y hornea en las UV el mapeo en metros y la repetición.
  - Barra de vida: `modelos.py` la pone en un nodo `BarraVida` (por el nombre de la pieza o, si el modelo dice «barra de vida», por la forma:
    placa fina que flota encima de todo). Al exportar, `nucleo/src/barra.rs` la separa también en modelos viejos; los guardados se arreglan
    al arrancar (`separar_barras_guardadas` en `rutas/biblioteca.py`, `separar_barra_glb`). Gemelas: `barra::de_barra` y `trozos_de_barra`.
    El importador la apaga. Prueba: `api/pruebas/prueba_barra_vida.py [url]`.
  - Avisos del editor en el manifiesto: `glbDe` pone en la raíz `oo_avisos` (pasos estrechos y escaleras que no llegan, de `OORevisorObra`).
  - Pruebas: `cargo test` y `node editor/pruebas/prueba_exportar_unity.mjs <url> [carpeta]`.
- `motor/` se compila a `editor/wasm/motor.wasm` (generado, fuera de git) con `npm run build`. Sin Rust instalado en el equipo se usa
  un contenedor `rust:1-alpine` con podman; no instales rustup en la PC del dueño sin preguntar.
- Lo que el motor acelera de algo que ya existía necesita su versión en TypeScript de respaldo; una función nueva que solo existe en el
  motor (p. ej. el terreno procedural) puede no tenerla, pero tiene que avisar sin romper si el motor no carga. Siempre con pruebas en Rust (`cargo test`). Si cambias la interfaz, sube
  `VERSION` en `motor/src/lib.rs` (solo ahí: `scripts/build.mjs` la inyecta como `__VERSION_MOTOR__` en el editor y en el worker de
  Personajes; nadie fija la versión a mano). `node scripts/prueba_version_motor.mjs` lo comprueba (también en la imagen y en CI).
