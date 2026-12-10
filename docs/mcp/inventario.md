# Inventario para el MCP completo (Fase 0, 2026-12-09)

Hecho sobre `main` en `7b9a0d5`, leyendo el código. Cada referencia apunta al archivo y la línea.
Aquí va solo lo que hay hoy. La propuesta está en `catalogo.md`.

## 1. Cómo se guarda un mapa

En el código, un «mapa» del panel es un **proyecto**. Todo lo del editor se guarda como JSONB en una sola tabla, al estilo Firestore
(`api/migraciones/001_esquema.sql`).

| Tabla | Qué guarda | Notas |
|---|---|---|
| `proyectos` | id, nombre, descripción, dueño, plantilla, `mapa_inicial`, `archivado` | `archivado` hace de papelera (restaurar con `POST …/restaurar`). Un proyecto puede tener varios mapas (`u-…`), pero el MCP solo trabaja con `mapa_inicial`. |
| `miembros` | proyecto, usuario, rol (dueno, editor, lector), favorito, expira | |
| `documentos` | `(proyecto, coleccion, doc_id) → datos jsonb`, actualizado, actualizado_por | Guarda todas las colecciones de abajo. |
| `colecciones` | `(proyecto, coleccion) → version` | Sube con cada escritura. Solo se usa como ETag en las lecturas: **ninguna escritura la comprueba**. |
| `archivos` | ficha de cada archivo (fotos, GLB) | El contenido está en disco (`OO_DIR_ARCHIVOS`). |

**Colecciones de un mapa:**

| Colección | Contenido | Quién la escribe |
|---|---|---|
| `cambios` | Los objetos, como eventos: `{esquema:2, mapa, accion, ref, id_objeto, tipo, capa, datos, antes, props, texto, fotos, creado, actualizado, autor}` | Editor y servidor |
| `mapas` | `{nombre, ancho, largo, terreno, generar?}` | Al crear el proyecto |
| `terreno` | `hm-<mapa>`: alturas en int16 base64, con paso, nx, nz y agua. `gen-<mapa>`: una petición pendiente | El heightmap lo calcula el motor (Rust/WASM) en el navegador |
| `capas` | `{nombre, color, visible, bloqueada, orden}` | Solo el editor (el servidor siempre escribe `capa: "General"`) |
| `grupos` | `{mapa, nombre, miembros:[claves p…/n…], capa, pieza?}` | Solo el editor |
| `componentes` | prefabs locales del mapa | Solo el editor |
| `assets` | modelos importados al proyecto (`modelo:<id>`) | Editor y servidor |
| `versiones` | instantánea de `cambios` más algunas colecciones | Editor y servidor (`guardar_version`) |
| `zonas`, `guias`, `calcos`, `etiquetas`, `reglas`, `materiales` | Herramientas del editor | Solo el editor |

**Valores de `accion` en `cambios`** (`editor/src/nucleo/editor.ts:680-741`):
- `agregar`: un objeto nuevo.
- `modificar`, `borrar` y `propiedades`: cambios sobre una pieza del mapa base (`ref` = `p<índice>`).
- `nota`.

El editor vuelve a aplicar todos los eventos en orden (`recompute`). El servidor solo entiende `agregar` (`_es_objeto`, `plataforma.py:158`).

**Ids** (`nuevo_id`, `plataforma.py:48` = `editor.ts:865`):
- Objeto: `n-<mapa>-<base36 ms><5 al azar>`.
- Dentro del editor la clave es `"n"+id`. Algunas funciones del servidor aceptan ese prefijo y otras no.

**Campos de `datos`:**
- Comunes: `x, y, z, giroY, incX, incZ, sx, sy, sz, material, color, origen`.
- Apoyo y plantas: `soporte {tipo, id, rel}`, `nivel`, `edificio`.
- Muros: los extremos `x1, z1, x2, z2` se derivan.
- Pisos y techos: `puntos` locales (el editor también deriva `puntos_mundo`).
- Puertas y ventanas: `muro` (id de la pared).
- Enlace con una pieza: `props.pieza = {id, v, ins, o}`.

**Assets, piezas, juegos:**
- **Assets:**
  - `biblioteca_assets`: ficha, `piezas` jsonb (modelo paramétrico), `estado` (borrador, guardado, archivado o papelera), `version` publicada.
  - `asset_versiones`: versiones fijas que se publican.
  - `asset_historial`: historial de trabajo, con vuelta atrás.
  - `catalogo_usuario`: la versión de cada asset que tiene cada persona.
- **Piezas:**
  - `piezas` (018): `contenido {objetos, partes}`, `version` y `publicada`.
  - **No hay tabla de instancias:** el enlace está en `props.pieza` de cada objeto.
  - **No hay historial del contenido:** al subir `version`, el contenido anterior se pierde.
- **Juegos:** `carpetas`, `carpeta_mapas`, `carpeta_assets` y `carpeta_adjuntos`.

**Papelera y vuelta atrás:**
- Proyectos, assets y carpetas tienen papelera, cada uno a su manera.
- **Los objetos del mapa y las piezas se borran de verdad.**
- No hay deshacer en el servidor: la única red son las versiones, que son una instantánea en un solo documento. En mapas grandes pueden pasar de `MAX_DOC_MB`.
- `COLS_VERSION` no incluye `capas`, `materiales`, `componentes` ni `assets`.

## 2. Acciones del editor

Abreviaturas:
- **D:** entra en Deshacer.
- **V:** qué valida.
- **E:** `editor/src/nucleo/editor.ts`.

| Acción | Dónde | D | V | ¿Hay versión en el servidor? |
|---|---|---|---|---|
| Crear pared (dibujando o tecleando la medida) | `terminarPared` E:1460, `aplicarMedidaTecleada` E:1451 | sí | capa bloqueada | `crear_paredes` (`plataforma.paredes`) |
| Detectar habitaciones al cerrar paredes | `detectarHabitaciones` E:1544 | sí | — | **no** (el servidor solo avisa de recintos) |
| Habitación rectangular o polígono | E:1561 / E:1569 | sí | — | `construir.pisos` |
| Hueco, puerta o ventana sobre la cara | `colocarHueco` E:1575 | sí | dentro del muro | `construir` (`datos_puerta`, `datos_ventana`) |
| Techo, cubierta con forma | E:1596, `techos.ts:225/252` | sí | — | `construir.techos` |
| Escalera nueva v2 | `escalera_nueva.ts:198/203`, `escalera_plan.ts` | sí | el solucionador nunca deja una escalera imposible | `datos_escalera` (gemela `escalera_plan.py`) |
| Balcón, terraza, pasarela | `balcones.ts:221/241` | sí | se estira hasta paredes y pisos | `datos_balcon` (**recortada**, sin el estirado) |
| Plataforma (fundación) y plantas | `fundaciones`, `niveles.ts:106-155` | sí | — | **no** |
| Colocar del catálogo | `iniciarColocar`… E:1678-1705 | sí | el choque solo avisa | `colocar_objetos` |
| Mover, girar, escalar (gizmo) | E:1053-1098 | sí | — | `editar_objetos` |
| Escalar por lado (ancla el lado contrario) | `anclarEscala` E:1067 | sí | solo con las asas del gizmo | **no** |
| Inspector: campos, escalar, girar | `cambiarCampoSel` E:2330, `escalarSel` E:2495 (desde el centro), `girarSelY` E:2504 | sí | — | `editar_objetos` (valores absolutos) |
| Mover, girar, alinear, distribuir, matriz, reflejar, repetir | `transformar.ts` (`OOTransformar`) | sí, un paso | — | solo `alinear_objetos` (otra implementación, en `espacio.alinear`) |
| Imán: rejilla, extremos, ejes | `inferir` E:1392, `iman.ts` | — | — | no hace falta |
| Duplicar, copiar, pegar | E:1741-1757 | sí | pierde `d.muro` y no reasigna `soporte` | `duplicar_proyecto` (el proyecto entero, no los objetos) |
| Borrar | `borrarSel` E:2312 (pide confirmar) | sí | rellena el vano (`OOHuecos.alBorrar`) | `borrar_objetos` (no borra las puertas del muro) |
| Revertir una pieza del mapa base | `revertir` E:2694 | sí | vuelve al original, no al estado anterior | no |
| Vértices de suelos, techos y plataformas poligonales | `geometria.ts:34-37` (mover, insertar, quitar, aPoligono) | sí | mínimo 3 puntos | **no** |
| Extremos de paredes, dividir, unir, partir | `paredes.ts:46-152` | sí | — | `unir_extremos` al crearlas |
| Agrupar, desagrupar | E:1716-1728, `jerarquia_pro.ts:61-63` | **no** | — | **no** |
| Capas: crear, mover a capa | `guardarCapa` E:1714 (**sin D**), `moverACapa` E:1715 (D) | parcial | capa bloqueada | **no** |
| Materiales | `pintar` E:1611, `materiales_pro.ts:205/212` | sí | — | por `editar_objetos.datos` |
| Propiedades | `guardarProps` E:2472 | sí | — | `editar_objetos` |
| Insertar pieza, guardar selección como pieza | `piezas.ts:150/103` | objetos sí; **el grupo no** | `objetos_para` | `insertar_pieza`, `guardar_pieza` |
| Actualizar copias de una pieza | `piezas.ts:180` | sí | **borra y recrea todas las copias: los cambios locales se pierden** | no |
| Desvincular copia | `piezas.ts:222` | sí | — | no |
| Prefabs locales (`componentes`) | `prefabs.ts:110` | los objetos sí; el prefab no | — | no |
| Terreno (pincel, procedural) | `terreno.ts`, `motor/src/procedural.rs` | pila propia de 15 | — | solo `generar_terreno` (deja una petición) |
| Versiones | `productividad.ts:98-115` | restaurar sí | — | `guardar_version`, `restaurar_version` |

### Deshacer en el editor

- Guarda diferencias por documento: cada paso es `[{id, antes, despues}]`, con etiqueta (E:722-831). Tope de 500.
- La pila está **en memoria, por pestaña**, y se pierde al recargar.
- Lo que escribe el servidor (MCP o plataforma) llega por un sondeo cada 2 s **sin entrada de deshacer**: Ctrl+Z no lo deshace.
- Un Ctrl+Z local escribe su «antes» sin comprobar conflictos.
- El asistente del editor sí tiene un deshacer seguro (`asistente_vivo.ts`): revierte un documento solo si sigue igual a su «después». Pero solo cubre lo que hizo esa pestaña.

## 3. Registro de operaciones de modelado, por categoría

| Categoría | En el editor | En el servidor (MCP) |
|---|---|---|
| Crear | paredes, pisos, techos, escaleras, puertas, ventanas, trampillas, balcones, plataformas, plantas, catálogo, modelos, piezas | paredes, `construir` (todo menos plataformas y plantas), colocar, insertar pieza |
| Transformar | mover, girar, escalar (uniforme, por eje, por lado), alinear, distribuir, matriz, reflejar, repetir en camino | editar (absoluto), alinear |
| Geometría | vértices (mover, insertar, quitar, a polígono), extruir, dividir, cortar; paredes por extremos | — |
| Organizar | grupos, capas, plantas, anclajes (`propagar`) | — |
| Reutilizar | piezas (insertar, actualizar, desvincular), prefabs locales, duplicar | piezas (buscar, insertar, guardar) |
| Apariencia | materiales, colores, texturas | por `datos` |
| Terreno | pincel, procedural, agua | pedir procedural |
| Medir y revisar | validación, revisor de obra (Rust) | medir, distancias, alturas, espacio libre, revisar, analizar |
| Historial | deshacer local, versiones | versiones |
| Exportar y ver | GLB, Godot, Unity, FBX, OBJ, minimapa, miniaturas | exportar JSON del proyecto; la miniatura de un modelo con piezas (`modelos.imagen`) |

## 4. Problemas encontrados

**Permisos y registro:**
1. `_usuario()` del MCP (`mcp_servidor.py:139`) no carga `rol` ni `permisos`. Por eso **los permisos por sección no se aplican dentro de las herramientas** de mapas y assets: alguien con «Mapas: ver» puede editar por el MCP.
   - Solo piezas y juegos vuelven a cargar los permisos.
   - El chat del panel llama a las herramientas sin pasar por el middleware.
2. **Lo que hace el MCP no queda en el registro de actividad:** `EVENTOS` va por ruta REST y todo el MCP es `POST /mcp/`.

**Concurrencia:**

3. No hay control: el servidor lee, calcula y escribe sin precondición. El editor escribe el documento entero, así que gana la última escritura.

**Historial:**

4. Lo que hace el MCP no tiene deshacer, ni desde el MCP ni desde la interfaz.
5. Borrar objetos es definitivo.
6. Los grupos, capas, prefabs y materiales propios no entran en Deshacer del editor.

**Lógica duplicada entre Python y TS** (gemelas a mano):
- `limpiar_datos`: la de Python no deriva `puntos_mundo`.
- `datos_balcon`: recortada.
- `unir_extremos`, `datos_puerta`, `datos_ventana` y `lado_exterior`.
- La altura al colocar, `objetos_para` y `escalera_plan`.
- Además hay dos implementaciones de alinear y tres revisores (`espacio.py`, `validacion.ts` y `revisor.rs`).

**Lógica que solo vive en el navegador:**

7. Escalar por lado, vértices, grupos, capas, plantas, detección de habitaciones, propagar anclajes, abrir huecos y toda la geometría. El render, el minimapa y las exportaciones 3D también: el servidor no puede renderizar un mapa.

**Formas sin vértices explícitos:**

8. Muros (centro, largo y giro), aberturas (posición más muro) y rectángulos (`fundacion` rect, `calle`, `trampilla`).
9. Las paramétricas (escaleras v2, techos con `forma`, balcones, `proc:`, `kit:`), las horneadas (`copia`, `modelo`) y los muros curvos.
10. Las piezas del mapa base se nombran por índice, lo que es frágil si el mapa se regenera.

**Huecos de validación:**

11. `/api/db/*` acepta cualquier JSON en cualquier colección.
12. `plataforma.editar` aplica `datos` después de ajustar la altura: una `y` dentro de `datos` entierra el objeto.
13. `colocar` mezcla `datos` sin comprobar las claves.
14. Nadie comprueba en el servidor si la capa está bloqueada.

**Errores en el editor:**

15. Duplicar pierde la pared de puertas y ventanas.
16. `revertir` vuelve al original y no al estado anterior.
17. `window.OOPiezas` se define dos veces (`prefabs_proc.ts:513` y `piezas.ts:333`).

**Piezas:**

18. Actualizar las copias pisa los cambios locales.
19. No se guarda de qué versión sale cada copia con su contenido, así que no se puede detectar un cambio local.

**Otros:**

20. El MCP solo ve `mapa_inicial`.
21. Lee toda la colección `cambios` en cada llamada.

## 5. Coordinación con el agente de construcción (rama `edicion`)

Su `docs/AUDITORIA_EDICION.md` (sin commit todavía) arregla en el editor:
- la caja de escalado con ancla y `+20`;
- la edición de puntos con formas paramétricas (N lados, estrella, esquinas redondeadas);
- deshacer para los grupos (`A.guardarColPaso`);
- entrar a un grupo;
- marcar las copias de pieza con cambios locales: revertir, aplicar al original, desvincular;
- el material en lote.

**Cálculos que el MCP también necesita:**
- escalar con ancla;
- insertar un punto en una arista;
- crear polígonos paramétricos;
- detectar una copia con cambios locales.

Ver la propuesta para no duplicarlos en `catalogo.md` → «Capa compartida».
