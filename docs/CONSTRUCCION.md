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

## Materiales (D y G): uno solo
- Los mismos materiales con textura (`preset`: ladrillo, madera, metal, tela, piedra, vidrio, cuero…) sirven para paredes, pisos, techos
  y piezas de assets. Cada uno tiene color, relieve (normal) y rugosidad.
- En el mapa ya existen (`materiales_pro.ts`, `texturas_proc.ts`): se dibujan en el navegador y se repiten cada `escala` metros.
- **Por cara de pared:** `revA` / `revB` = `{ material, color }`; `material` puede ser un preset (`preset:ladrillo`). Una pieza puede llevar
  `mat` (clave de material) y entonces se pinta con él aunque el objeto tenga otro.
- **En los assets:** cada pieza puede tener `textura: { preset, escala (m), giro, mover: [u, v], tinte, brillo }`; en las cajas,
  `caras: { frente, atras, izq, der, arriba, abajo }` con un preset cada una. Sin `textura` la pieza queda igual que hoy.
- **Base de texturas:** las genera nuestro código (`texturas_proc.ts`), así que no dependen de licencias de otros. Se guardan como imágenes
  pequeñas en `api/texturas/` (512 px) para que el servidor las meta en el `.glb`. Coordenadas: proyección por caras (como una caja), en
  metros, para todas las formas (también torno, extrusión, tubo y loft).
- **Imagen propia:** se valida en el servidor (tipo real, peso, medidas), se recomprime sin metadatos (Pillow) y queda privada hasta publicar.
- **Topes:** 512 px por textura, 8 texturas por asset, 4 MB por asset. La misma textura se reutiliza entre piezas.

## Catálogo y biblioteca (D y F)
- `biblioteca_assets` gana: `estado` (borrador, guardado, archivado, papelera), `subcategoria`, `uso` (puerta, ventana, baranda, mueble…),
  `apoyo` (suelo, pared, techo, mesa), `estilo`, `materiales`, `licencia`, `version`, `origen_id` (copia de), `retirado` (por un admin).
  Publicado = `visibilidad = 'publica'` (como hoy).
- `asset_versiones`: copia fija de lo publicado (archivo, piezas, miniatura). `catalogo_usuario`: un asset de otro + la versión que añadí.
  Si sale otra versión se avisa; nunca cambia sola.
- `reportes_assets`: cualquiera reporta; un admin retira.
- **Mapas viejos y assets actuales:** los públicos pasan a tener su versión 1; los privados quedan como guardados. Los mapas ya tienen
  su propia copia del archivo, así que despublicar o borrar no los rompe.
- **Permisos en el servidor:** lo privado solo lo ve su autor; lo de otros solo si está publicado o en mi catálogo (y la versión que añadí).
- **Ficha propuesta:** el servidor deduce categoría, uso y apoyo del nombre y las piezas (sin IA); la IA puede mandarlos y la persona corrige.
- **Panel Construir:** muestra mis assets con `uso` puerta, ventana o baranda en su sección; al usar uno se copia al mapa.

## E. Editor de assets
- Ya se puede elegir, mover, girar, escalar, recolorear, duplicar y quitar cada pieza. Se revisa con assets de la IA y se completa lo que falte.

## Etapas
1. B: barandas por lado, una herramienta y asas. 2. C: asas de huecos y paredes, separar en piezas.
3. D: panel Construir (agua, caminos, más puertas y ventanas, material por cara). 4. F: catálogo, versiones y «Mis assets».
5. E: piezas en el editor de assets. 6. G: texturas en assets y en el `.glb`.
