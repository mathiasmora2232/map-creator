# Construcción: diseño de B, C, D y materiales

Regla general: se añaden campos, no se cambian los que existen. Un mapa viejo sin los campos nuevos se ve y se edita igual.
No hay migración de la base: los documentos se leen como están y los campos nuevos se escriben al editar.

## B. Escalera única
- **Objeto:** sigue siendo `escalera`. `forma`: recta, L, U, caracol, libre (con puntos) o peldanos (escalón por escalón).
- **Herramienta:** una sola en el menú. La forma se elige en su panel. Las dos formas a mano usan sus herramientas de siempre por dentro.
- **Estirar:** asas en el pie, en el final y en lo alto. Los escalones se calculan con el alto.
- **Barandas por lado:** `barandaLados: { izq: {estilo, color, alto}, der: {…} }`; `estilo` puede ser `ninguna`. Sin ese campo valen
  `barandas`, `estiloBaranda` y `colorBaranda` de antes. Las escaleras nuevas salen sin baranda.

## C. Paredes y huecos
- **Piezas sueltas:** el asistente ya crea cada pared, piso y techo como documento propio (`construir`). Un edificio de catálogo
  conserva `datos.kit` solo como origen. Agrupar es opcional.
- **Casas viejas del asistente hechas como un solo modelo:** botón «Separar en piezas», solo si el asset guarda sus piezas. Lo que parezca
  pared, piso o techo pasa a serlo; lo demás queda como piezas sueltas. Se puede deshacer y el asset original no se toca.
- **Hueco a la medida:** asas en los cuatro bordes de puertas, ventanas y huecos (`sx`, `sy`, `alfeizar` y posición sobre su pared).
- **Mover una pared:** asa en el centro. Vecinas, piso, techo y aberturas la siguen con `OOParedes.moverPuntos` y `anclajes`.

## Materiales (D, E, F y G): uno solo
- `material` sigue pudiendo ser el nombre de hoy. También: `{ id, escala (m), giro, mover, tinte, brillo }`.
- `caras: { frente, atras, izq, der, arriba, abajo }` cambia el material de una cara; la que no está usa `material`.
- Textura = color + relieve + rugosidad. Base procedural. Las imágenes subidas son privadas hasta publicarlas.

## Catálogo y biblioteca (D y F)
- `asset_versiones`: versiones fijas. `catalogo_usuario`: referencia a asset + versión. Duplicar crea una copia con crédito.
- `uso` del asset (puerta, ventana, baranda, mueble…) decide en qué lista del panel Construir sale.
- Despublicar quita de la biblioteca; los mapas conservan su versión. Los permisos se comprueban en el servidor.

## Etapas
1. B: barandas por lado, una herramienta y asas. 2. C: asas de huecos y paredes, separar en piezas. 3. D + materiales. 4. E, F y G.
