# Piezas reutilizables y modelado en el creador

Diseño corto (tanda `piezas`). Se programa sin esperar aprobación; lo que cambie después se apunta aquí.

## Qué es una pieza

Una selección guardada para usarla otra vez: una ventana con su marco, una torre, una escalera con su baranda, un banco hecho en el
creador. Es **de la cuenta** (no de un mapa, como los «componentes» del editor) y se puede insertar en cualquier mapa o asset.

- Tabla `piezas` (migración 018): `id`, `dueno`, `nombre`, `categoria`, `etiquetas`, `descripcion`, `origen` (`mapa` | `modelo`),
  `contenido` (jsonb), `tamano` [x, y, z] m, `miniatura` (PNG pequeño, data URL), `version` (sube con cada cambio del contenido),
  `publicada`, fechas.
- `contenido.objetos`: objetos del editor tal cual (`{tipo, datos, props}`), con las posiciones relativas al **origen de la pieza**
  (centro de la base de la selección, giro 0). Así una pared conserva su puerta, una escalera v2 sus barandas, etc.
- `contenido.partes`: piezas del creador (`Pieza[]`, mismas formas que `mallas.ts`/`mallas.py`), relativas al mismo origen.
  - Pieza guardada desde el **creador**: solo `partes`.
  - Pieza guardada desde el **editor**: `objetos` y, además, `partes` aproximadas (cajas y cilindros tal como se dibujan, las formas por su
    caja) para poder meterla en un asset.
- Insertar:
  - en un **mapa**: con `objetos`, se crean esos objetos; una pieza que solo tiene `partes` entra como un modelo GLB
    (`/api/piezas/{id}/glb`, que hace `modelos.py` con las mismas formas, como un asset);
  - en un **asset** (creador): se añaden sus `partes`.

## Copias enlazadas

Cada objeto insertado lleva `props.pieza = {id, v, ins, o}`:
- `ins`: el id de esa inserción (agrupa los objetos de una copia);
- `o`: `[x, y, z, giro]`, el origen y el giro de la copia;
- `v`: la versión de la pieza que se insertó.

En el creador, cada parte insertada lleva `pieza = {id, v, ins, o}`.

- **Guardar cambios en la pieza**: con una copia seleccionada (editor o creador), el contenido de esa copia pasa a ser la pieza
  (versión + 1). Solo el dueño. Así se edita la original.
- **Actualizar copias**: al abrir un mapa o asset con copias de una versión vieja, sale un aviso. Actualizar (todas o solo la
  seleccionada) borra los objetos de la copia y pone los de la versión nueva, con su mismo origen y giro, en un solo paso de deshacer.
  Lo que se cambió a mano en esa copia se pierde, y el aviso lo dice.
- **Desenlazar**: quita `props.pieza` y la copia queda como objetos normales.

## Sección y permisos

Sección nueva **«Piezas»** en `permisos.py`, con niveles ninguno, ver, editar y publicar. El lector tiene «ver».
- `GET /api/piezas*` pide ver.
- Crear, cambiar y borrar piden editar.
- `publicar` pide publicar: la pieza queda visible para todas las cuentas que tienen la sección. Igual que los assets, nada se publica
  solo; la IA, solo con `publicar_assets` y el permiso «Publicar» del token (docs/MCP.md).
- Insertar en un mapa pide además «Mapas: editar» (lo pide la escritura del mapa, como siempre).

Panel → «Piezas»: cuadrícula con miniaturas, búsqueda (nombre, categoría y etiquetas), filtro por categoría, Mías o Publicadas,
renombrar, cambiar la categoría, borrar, publicar o retirar, y «Copiar a mis piezas».

## Editor de mapas

- Selección → «Guardar como pieza» (menú contextual, barra de selección y Mayús+P, configurable; antes Ctrl+Shift+P, que en Firefox abre una ventana privada): nombre, categoría, etiquetas y miniatura
  (foto de la selección con el mismo renderer, fondo transparente).
- Catálogo → pestaña «Piezas»: miniaturas, búsqueda y categorías. Con clic se coloca como cualquier objeto (sigue al ratón y gira
  con R).
- Inspector de una copia: «Guardar cambios en la pieza», «Actualizar esta copia», «Desenlazar».

## Creador de assets

- «Guardar selección como pieza» y panel «Piezas» para insertar.
- **Modelado tipo Blender** sobre una forma nueva, `malla` (`vertices` en el cubo unidad y `poligonos` como listas de índices; `espejo`
  en x, y o z). Va en las dos gemelas (`mallas.ts` y `mallas.py`) y en el esquema de `crear_modelo`.
  - «Convertir a malla» desde cualquier forma (la caja da quads exactos).
  - Modo edición (Tab): vértices, aristas o caras.
  - **Extruir** (E) una distancia exacta.
  - **Biselar** (Ctrl+B) las aristas elegidas, con ancho exacto.
  - **Corte en bucle** (Ctrl+R) en la posición exacta (0–1) a lo largo del anillo de quads.
  - **Mover** lo elegido con valores exactos en metros.
  - **Unir** piezas (Ctrl+J) y **separar** (P) por partes sueltas o por la selección.
  - **Espejo**: modificador por eje (se dibuja reflejado y la costura queda soldada) y «Aplicar espejo».
  - Cada operación pide su número en un campo (m o 0–1) y muestra las medidas de la selección.
- Las operaciones son funciones puras en `sitio/src/creador/modelado.ts`, con pruebas en node (`node sitio/pruebas/prueba_modelado.mjs`).

## Asistente

- Editor y creador (las ejecuta la pestaña): `buscar_piezas`, `insertar_pieza` y `guardar_pieza`.
- Panel y MCP: `buscar_piezas`, `insertar_pieza` (en un mapa, con sus objetos) y `guardar_pieza` (desde ids de objetos de un mapa,
  con una miniatura SVG cenital). Las tres viven en `plataforma.py` y se prueban en `prueba_mcp.py`.
- El prompt pide buscar primero una pieza cuando se piden cosas repetidas (ventanas iguales, torres, farolas) y guardar como pieza lo
  que se va a repetir.
