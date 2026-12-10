# Propuesta: catálogo de herramientas, capa compartida y OAuth (Fase 0, para aprobar)

> **Estado (2026-12-09): aprobado e implementado, fases 1 a 4.** Lo que quedó de verdad está en [herramientas.md](herramientas.md) (una
> entrada y un ejemplo por herramienta) y en `docs/MCP.md`. Diferencias con esta propuesta: una tabla más, `oauth_conexiones` (la
> autorización de una app, de la que cuelgan sus tokens), y el `dry_run` de las herramientas que escriben fuera de los objetos del mapa
> solo comprueba permisos y acceso.

Parte del inventario (`inventario.md`) y del encargo (`ENCARGO.md`). El MCP se evoluciona: sigue en `/mcp`, sin estado, y el token
personal `mc_…` sigue sirviendo.

## 1. Capa compartida (Fase 1)

**Recomendación: un motor de operaciones en Rust, en `nucleo/src/operaciones/`.** Lo usarían el editor (por el motor WASM) y el MCP (por
`servidor/`, la puerta en Rust que ya está delante de Python).

- **Qué es:** una función pura, `aplicar(documentos, operaciones) -> {cambios: [{coleccion, id, antes, despues}], avisos}`, o un error
  con el índice de la operación que falló. No toca la base ni la escena: recibe los documentos del mapa y devuelve qué cambia.
- **Registro:** cada operación declara nombre, descripción, esquema JSON (escrito a mano: `nucleo` no tiene dependencias), unidades y
  handler. Se publica en `GET /interno/operaciones`.
  - El MCP arma sus herramientas y `listar_operaciones` desde ese registro: una operación nueva aparece sola.
  - El editor recibe la misma lista por el motor.
- **Operaciones de la primera tanda:**

  | Familia | Operaciones |
  |---|---|
  | transformar | mover, girar, escalar por eje o por lado (ancla izquierda, centro o derecha) |
  | valores | absolutos o relativos (`"+20"`) |
  | vértices | mover, insertar en arista, quitar, convertir un rectángulo en polígono, polígono de N lados, estrella, esquinas redondeadas |
  | organizar | agrupar, desagrupar, mover a una capa, duplicar (con nuevos ids, conserva la pared de puertas y ventanas) |
  | borrar | con sus aberturas |
  | piezas | detectar una copia con cambios locales, actualizar las copias saltando las que tienen cambios, revertir, aplicar al original, desvincular |
  | alinear y distribuir | |

- **Qué queda en Python:** la base (leer documentos, escribirlos en una transacción), los permisos, el historial, la papelera, la
  concurrencia y el registro de actividad. Python pide el cálculo a `servidor/` y guarda el resultado. Así el MCP nunca escribe sin
  pasar por el motor ni duplica lógica.
- **Ojo con `servidor/` en producción:** hoy está en el compose solo con el perfil `rust`, y no depende de `nucleo`. Para esto tiene que
  arrancar siempre. Python lo llamaría por la red interna del stack, así que el túnel puede seguir apuntando a Python. Si `servidor/` no
  responde, las operaciones del motor fallan con un error claro; las demás herramientas siguen funcionando.
- **Lo que ya existe en Python** (`construir`, `paredes`, `datos_*`, `espacio.py`) sigue igual en esta tanda. Se pasa al motor más
  adelante, por fases, como dice `PLAN_RUST.md`.
- **Por qué Rust:**
  - Es la decisión del dueño para todo cálculo nuevo de servidor.
  - Es la única forma de que el navegador y el servidor ejecuten **el mismo** código: las gemelas a mano entre Python y TS son el problema
    número uno del inventario.
- **Coordinación con `edicion`:** el agente de construcción está haciendo en TS la interfaz (caja de escalado, editar puntos, copias con
  cambios locales).
  - Propongo que sus **cálculos** (escalar con ancla, insertar punto, polígonos paramétricos, detectar cambios locales) usen el motor en
  cuanto exista, con su TS como respaldo, que es lo que pide CLAUDE.md para el motor.
  - Una prueba compararía las dos versiones, como `prueba_escaleras.mjs`.
  - Hay que hablarlo con él antes de empezar, para que no escribamos lo mismo.
- **Alternativa más barata:** todo en Python con gemelas en TS y una prueba que las compara, como hoy. No la recomiendo, porque repite el
  problema que el encargo pide quitar.

## 2. Seguridad común a todas las escrituras (Fase 3, pero se diseña desde la 1)

- **`dry_run`:** devuelve el resumen de lo que cambiaría y no guarda nada.
- **Historial en el servidor:**
  - Tablas `historial_lotes` (proyecto, mapa, autor, origen `mcp`, `asistente` o `ui`, etiqueta, creado, deshecho) e `historial_cambios`
  (lote, colección, documento, antes, después).
  - Cada llamada del MCP es **un lote**, el punto de historial «MCP».
  - `deshacer` revierte un lote documento por documento, solo si el documento sigue igual a su «después», con la misma regla que ya usa el
  asistente del editor. Lo que cambió después lo deja como está y lo cuenta.
- **Deshacer desde la interfaz:** el editor muestra los lotes del servidor en su panel Historial («Asistente MCP · mover 3 objetos») y
  los deshace con la misma ruta (escenario 5).
- **Papelera de objetos:** borrar guarda los documentos en `papelera_objetos` (lote, documentos) y no en `cambios`, así el editor no cambia.
  - `restaurar_papelera` sirve para objetos, mapas y assets.
  - Se vacía sola a los 30 días.
- **`si_version`:** cada objeto se devuelve con `v`, un hash corto de su documento. Una escritura puede mandar `si_version: {id: v}`.
  - Si el objeto cambió (por ejemplo, alguien lo arrastró en el editor), falla con un conflicto claro y no guarda nada.
  - Es por objeto, no por mapa: si fuera por mapa, cada arrastre en el editor rompería todo.
- **Mismos validadores:** los del motor y los de `plataforma.py`, con mensajes claros (`ToolError`).
  - Se arreglan además los huecos del inventario: la `y` dentro de `datos`, claves sin comprobar, capa bloqueada y valores no finitos.
- **Unidades:** metros y grados, escritas en cada esquema.
- **Respuestas compactas:** ids, recuentos y lo que cambió. El detalle se pide con `ver_*`.
- **Permisos por herramienta:** cada herramienta declara `(sección, nivel)`, por ejemplo `editar_objetos → mapas:editar` o
  `listar_assets → biblioteca:ver`.
  - Un envoltorio vuelve a cargar el rol y los permisos del usuario. Así se arregla el problema 1 del inventario, también para el chat del
  panel.
  - Cada escritura queda en el registro de actividad (`mcp_<herramienta>`, con el proyecto y el lote).
  - Caso nuevo en `prueba_admin.py`.

## 3. Catálogo de herramientas

En el MCP, «mapa» es el proyecto: el id que se pasa es el del proyecto. Un parámetro opcional `submapa` elige otro mapa del proyecto si
tiene varios (hoy solo se ve `mapa_inicial`).

**Leyenda:**
- **=** se queda igual.
- **R** se renombra.
- **+** cambia o se amplía.
- **N** es nueva.
- **→** se une a otra.

Las herramientas de escritura llevan `dry_run` y `si_version` y devuelven `lote`.

### Lectura

| Herramienta | Estado | Qué hace |
|---|---|---|
| `quien_soy` | = | cuenta y permisos efectivos por sección |
| `listar_mapas` | R `listar_proyectos` + | paginado (`limite`, `cursor`), `texto`, `papelera`, `compartidos`, `juego` |
| `ver_mapa` | R `ver_proyecto` + | `detalle: resumen\|completo`: capas, grupos, recuento por tipo, límites, terreno, juego, versión |
| `listar_objetos` | + | filtros por tipo, capa, grupo, zona (x, z, radio) y pieza; paginado |
| `ver_objeto` | N | por ids: transformación, vértices en metros del mundo (o los parámetros y la huella, si la forma es paramétrica), propiedades, `v`, enlace a pieza y si tiene cambios locales |
| `listar_assets` | R `buscar_biblioteca` + `buscar_piezas` → | `clase: modelo\|pieza\|todas`, `de: mios\|publicados\|sistema`, categoría, texto, estado; paginado por cursor, aguanta miles |
| `ver_asset` | R `leer_modelo` + | ficha, piezas (si es un modelo con piezas) u objetos (si es una pieza o prefab), versión, cuántas copias hay y en qué mapas |
| `listar_plantillas` | N (sale de `buscar_biblioteca` tipo mapas) | plantillas de mapa |
| `buscar_catalogo` | = | catálogo de objetos del editor |
| `renderizar_mapa` | N | PNG en planta cenital (huellas, alturas por color, terreno, etiquetas), con zona y escala opcionales. Más adelante, una vista isométrica |
| `renderizar_asset` | N | PNG del modelo (`modelos.imagen` para los de piezas; la miniatura guardada para los GLB subidos) |
| `listar_operaciones` | N | el registro del motor: nombre, descripción, esquema |
| `ver_historial` | N (incluye `listar_versiones` e `historial_modelo`) | lotes del mapa (quién, cuándo, qué, si se puede deshacer) y versiones guardadas; para un asset, su historial |
| `medir_objetos`, `medir_distancias`, `altura_terreno`, `buscar_espacio_libre`, `analizar_mapa` | = | |
| `revisar_mapa` | + | `aplicar` pasa a ser `dry_run` (por defecto, solo informa) |
| `exportar_mapa` | R `exportar_proyecto` | JSON del proyecto |
| `ver_juego` | = | |

### Escritura: mapas y capas

| Herramienta | Estado | Qué hace |
|---|---|---|
| `crear_mapa` | R `crear_proyecto` | igual |
| `editar_mapa` | R `renombrar_proyecto` + | nombre, descripción, tamaño del suelo |
| `duplicar_mapa` | R `duplicar_proyecto` | igual |
| `borrar_mapa` | R `mover_a_papelera` | a la papelera |
| `restaurar_papelera` | N | mapas, objetos (por lote o por id) y assets |
| `importar_mapa` | R `importar_proyecto` | igual |
| `crear_capa`, `editar_capa`, `borrar_capa` | N | nombre, color, visible, bloqueada, orden. Al borrar, los objetos pasan a otra capa (o a «General») |
| `guardar_version`, `restaurar_version` | + | `restaurar_version` sirve también para un asset (une `volver_a_version`) |
| `guardar_plantilla` | R `publicar_mapa` | privada. Publicarla sigue siendo cosa de la persona |
| `generar_terreno` | = | |

### Escritura: objetos

| Herramienta | Estado | Qué hace |
|---|---|---|
| `colocar_asset` | R `colocar_objetos` + `insertar_pieza` + `anadir_asset_a_proyecto` → | coloca objetos del catálogo, modelos de la biblioteca (los añade al proyecto si hace falta) o piezas (enlazadas). En lote |
| `crear_objeto` | N | suelo, techo, plataforma o zona como polígono (puntos en metros) o primitiva paramétrica (rectángulo, N lados, estrella, círculo, esquinas redondeadas). Una pared por extremos |
| `construir` | + (absorbe `crear_paredes`) | lo compuesto: paredes, escaleras, puertas, ventanas, trampillas, balcones, techos con forma |
| `editar_objetos` | + | en lote: valores absolutos o relativos (`"+20"`), escalar por lado con `ancla`, girar alrededor de un pivote, capa, material, nombre, datos |
| `editar_vertices` | N | mover (absoluto o relativo), insertar en una arista (índice de la arista y fracción), quitar. Un rectángulo pasa solo a polígono |
| `alinear_objetos` | = | (además, distribuir) |
| `duplicar_objetos` | N | con desplazamiento y número de copias |
| `borrar_objetos` | + | a la papelera, con las puertas y ventanas de las paredes borradas |
| `agrupar`, `desagrupar` | N | |
| `aplicar_operaciones` | N | lista de operaciones del registro, **atómica**: si falla una, no se aplica ninguna y se dice cuál falló y por qué |
| `deshacer` | N | el último lote, o uno concreto; solo lo que sigue igual |

### Escritura: assets y piezas

| Herramienta | Estado | Qué hace |
|---|---|---|
| `crear_asset` | R `crear_modelo` + `subir_asset` → | un modelo con piezas o un GLB (url o base64), siempre privado |
| `crear_asset_desde_seleccion` | R `guardar_pieza` + `publicar_asset_de_proyecto` → | objetos del mapa → pieza (prefab) enlazada, o un modelo importado del proyecto → asset |
| `editar_asset` | + (absorbe `cambiar_modelo`) | ficha, piezas o contenido. Con `actualizar_copias: true`, actualiza las copias en tus mapas saltando las que tienen cambios locales (dice cuáles) |
| `aplicar_override_a_prefab` | N | lleva los cambios locales de una copia a la pieza original (nueva versión) |
| `revertir_instancia` | N | deja una copia como la pieza |
| `desvincular_instancia` | N | quita el enlace |
| `crear_juego`, `editar_juego` | = / R `cambiar_juego` (absorbe `anadir_al_juego`) | |

Total: unas 50 herramientas, frente a las 46 de hoy: hay más funciones con menos duplicados.

**Al renombrar:** el chat del panel usa estas herramientas, así que se actualizan su prompt y las etiquetas del panel.
- Las conversaciones viejas siguen funcionando: los bloques `thinking` atados a las herramientas viejas se descartan con `drop_block`,
  que ya está puesto.
- No dejo alias de los nombres viejos: llenarían la lista del conector.

## 4. OAuth (conector en claude.ai)

El diseño es el de Saldo Vivo (`~/finances`, OAuth 2.1 con clientes públicos y PKCE), en Python, junto a las sesiones y el login, que ya
están en Python. Si fuera en Rust, `servidor/` tendría que conocer la sesión del navegador y la pantalla de permiso.

- **Recurso protegido:** `/mcp`. Sin token devuelve 401 con
  `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource/mcp", scope="mapas"`.
- **Descubrimiento:** `/.well-known/oauth-protected-resource` y `/.well-known/oauth-authorization-server`, servidos en la raíz y también
  con el sufijo de la ruta, porque cada cliente pregunta por uno.
  - Las URLs salen de `OO_URL_PUBLICA`, nunca de la cabecera Host.
- **Registro dinámico** (`POST /oauth/register`):
  - URIs de vuelta https o loopback (para Claude Code), sin fragmento.
  - Límite de registros por IP por hora.
- **Autorizar** (`/oauth/authorize`):
  - Exige PKCE S256 y `resource`, que tiene que ser este MCP.
  - Pide entrar con una cuenta que ya existe (el registro sigue cerrado en producción) y vuelve a la pantalla de permiso.
  - La pantalla dice «X quiere usar tu Map Creator» y lo que podrá hacer según tus permisos. Va en el panel, con el estilo del sitio.
  - La comprobación se repite en el servidor al aceptar, con protección CSRF (mismo origen y cookie SameSite).
- **Token** (`/oauth/token`):
  - Código de 10 minutos, de un solo uso; si se reutiliza, se revocan los tokens que salieron de él.
  - Token de acceso de 1 h y token de refresco de 60 días que rota.
  - En la base solo se guarda el SHA-256.
- **Revocar** (`/oauth/revoke`, RFC 7009). En Cuenta → Conexiones se ven las apps conectadas (cuándo se usaron por última vez) y se
  pueden quitar, junto a los tokens personales.
- **Tablas:** `oauth_clientes`, `oauth_codigos` y `oauth_tokens`, con un hash por token.
- **Permisos:** hay un solo scope, `mapas`. Lo que puede hacer cada token son **los permisos del usuario en el panel de administración en
  ese momento**: si el admin le quita «Mapas: editar», el conector deja de poder editar sin tocar el token. Una cuenta suspendida corta
  todo.
- **Registro de actividad:** conectar una app, revocarla y las escrituras del MCP (con el nombre de la app).
- **El verificador del MCP** acepta los dos tipos de token: `mc_…` (personal) y el de OAuth.
- **URL del conector:** `https://map-creator.stellarcodestudio.com/mcp`. En Cuenta → Conexiones habrá un botón que abre el diálogo de
  claude.ai ya relleno.
- **Pruebas:** el flujo completo (registro, PKCE, canje, refresco, reutilización del código, revocación, permisos de sección) en
  `prueba_oauth.py`, sin red externa.

## 5. Orden de trabajo propuesto (una rama `mcp`, un PR)

1. **Fase 1:**
   - motor de operaciones en `nucleo`, con su registro y pruebas en Rust;
   - endpoint interno en `servidor/`;
   - historial, papelera y `si_version` en Python;
   - el editor lee los lotes del servidor y puede deshacerlos.
2. **Fase 2:** las herramientas del catálogo (renombrar, unir, nuevas) y `renderizar_*`.
3. **Fase 3:**
   - permisos por herramienta y registro de actividad;
   - `dry_run` en todas;
   - OAuth y Cuenta → Conexiones.
4. **Fase 4:**
   - los 5 escenarios del encargo como pruebas de integración (`prueba_mcp_completo.py`, con el Claude falso donde haga falta), más
     una prueba en el navegador del escenario 5;
   - `docs/mcp/herramientas.md`, con un ejemplo por herramienta.

## 6. Decisiones que necesito de Mathias

1. **El motor de operaciones en Rust** (recomendado), o todo en Python con gemelas en TS. Con Rust, `servidor/` pasa a arrancar siempre en
   producción, como servicio interno.
2. **Renombrar sin alias.** Quien use el MCP con Claude Code verá los nombres nuevos.
3. **El scope único `mapas`**, con los permisos que manda el panel de administración. La alternativa son scopes por sección.
4. **`renderizar_mapa` en planta cenital por ahora.** La vista 3D de verdad necesita el motor del navegador; podría hacerse más adelante
   con el motor de Rust en el servidor.
5. **Coordinarme con el agente de construcción** para que sus cálculos de escalar, puntos y copias usen el motor.
