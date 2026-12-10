# Segunda auditoría del MCP (Claude vía conector, castillo y mapa de prueba), 2026-12-10

Lo que funciona bien y NO se debe romper:
- lotes atómicos
- si_version y bloqueo de capas
- escalar con ancla (también girados)
- insertar y mover vértices, con conversión rectángulo → polígono
- puertas y ventanas que siguen a su muro al girar una copia
- deshacer real, dry_run con diff y el límite de 50 copias

## Críticos (datos corruptos o resultados falsos)

1. **actualizar_copias en el mismo lote que aplicar_copia usa la pieza vieja.**
   - Caso: [aplicar_copia(A), actualizar_copias]. La pieza queda en v2 con el rojo, pero la copia B recibe el color viejo y queda marcada "v2, sin cambios locales". Después, actualizar_copias dice que no hay nada que actualizar (solo se arregla con forzar).
   - Causa: dentro del lote cada operación lee de la base y no ve lo escrito antes. El lote necesita un estado de trabajo compartido (lectura de lo propio).

2. **analizar_mapa y revisar_mapa clasifican por palabras del nombre, no por tipo.**
   - "Brasero puerta test" cuenta como puerta (con el rango de tamaño de una puerta), y "Ventana baculo" como ventana. Una puerta y una ventana reales creadas con construir no suben el conteo.
   - Esto explica los 0 de 40 ventanas y las 16 de 12 puertas del castillo.
   - Clasificar por tipo; los modelos, por la categoría o el uso de su ficha.

3. **Actualizar una copia borra y recrea sus objetos con ids nuevos.**
   - Rompe si_version, el historial de deshacer y, en el futuro, la lógica de juego.
   - Hay que actualizar en el lugar y conservar los ids.

4. **Estrella de crear_objeto con interno 0,4.**
   - Sale con radio interno de 0,15 m en vez de 1,2 m.
   - La operación forma usa 0-100 y crear_objeto 0-1. Hay que unificar la escala, y validar o aceptar las dos de forma explícita.

## Altos

5. **limites_objetos se calcula con los centros y no con los bordes.** Una plataforma de x=-25 a 5 reporta un mínimo de -15.

6. **analizar_mapa solo analiza el suelo base.** Toma 35×49 m cuando lo construido ocupa unos 106×122 m. Las zonas vacías y el área deben salir de lo construido o del terreno.

7. **modelos_importados significa cosas distintas.** En ver_mapa son los únicos (44) y en analizar_mapa todas las copias (344). Hay que renombrarlo como modelos_unicos y copias_de_modelos.

8. **ver_historial no registra los cambios del asistente ni del editor.** De 202 a 539 objetos solo aparece un lote. Guardar una versión cuenta como "1 nuevo". Todo cambio, venga del asistente, del editor o del MCP, tiene que crear un lote que se pueda deshacer.

9. **Choques con falsos positivos y huellas convexas.**
   - Falsos positivos: muro con torre, torreta sobre campanario, y pares duplicados.
   - La huella de la estrella sale como pentágono convexo. Hay que usar la forma real.

## Medios

10. Las paredes no guardan nombre, ni con crear_objeto ni con construir.
11. La ventana guarda colorMuro duplicado y queda vieja al pintar el muro. Hay que derivarlo o actualizarlo.
12. Las copias de pieza quedan desplazadas 0,25 m, el grosor del muro; giradas 90°, el desplazamiento pasa a Z. El origen de la pieza está mal calculado.
13. **Falta validación.**
    - Un ancho de -3 o un fondo de 0 pasan el dry_run como "todo bien".
    - tamano.y = -2 se convierte en 0,05 sin avisar.
14. **Parámetros que se ignoran.**
    - La ventana con modelo "clasica" se guarda con modeloVentana "".
    - La puerta con estilo "madera" sale en gris metal.
15. Al borrar un objeto de un grupo de 2, el grupo desaparece sin avisar: avisos llega vacío.

## Bajos

- ver_historial falla con piezas propias ("no existe o no es público").
- usos da 0 en una pieza que tiene 2 copias.
- **Brasero:** su descripción dice 1,6 m y mide 1,345 m. Tiene version 0 pero version_historial 1.
- deshacer con dry_run no simula, así que no muestra los conflictos.
- El render dibuja las capas ocultas.
- **Formato de salida:**
  - coordenadas sin redondear (-16.762999999999998);
  - "Operación 0" en herramientas sueltas. Hay que numerar desde 1 y solo en los lotes.

## Duda abierta

Cada mapa importa los modelos con un id propio: el báculo es 4f44e61b… en la biblioteca y as-6b830fd6ee4b en el mapa. Por eso, editar un modelo en la biblioteca no actualiza los mapas, y ver_asset no lista las copias de modelos.

Hay que confirmarlo y decidir: o los modelos importados se enlazan como las piezas (copias que se actualizan, con cambios locales), o se documenta y se ofrece "actualizar desde la biblioteca".

## Investigación de la duda abierta (sin implementar)

**Confirmado en el código.** `a_proyecto` (`api/app/rutas/biblioteca.py`) copia el GLB del asset como archivo propio del mapa y crea en la
colección `assets` del mapa un documento nuevo (`as-<12 hex>`) que solo recuerda `biblioteca: <id>`. Las copias en el mapa son objetos
`modelo:as-…` que apuntan a ese documento, no al asset. Por eso:
- editar el asset en la biblioteca (`asset_historial`, «volver») no toca el archivo del mapa;
- `ver_asset` no puede listar dónde se usa (nada lo indexa; `usos` es un contador que solo sube);
- ese documento no guarda qué versión del asset copió.

**Propuesta (de menos a más):**
1. *Ya, barato y sin riesgo:* guardar en el documento del mapa la versión copiada (`version_biblioteca` = la del `asset_historial`) y
   añadir «actualizar desde la biblioteca»: herramienta MCP `actualizar_modelo_mapa(mapa, asset?)` y botón en el editor. Reemplaza el
   archivo, `d0` y la miniatura del documento `as-…`; todas las copias del mapa cambian a la vez porque apuntan a él. `ver_asset` lista
   los mapas que lo usan (consulta por `documentos.coleccion = 'assets' AND datos->>'biblioteca' = id`, con un índice por expresión) y
   cuáles van atrasados.
2. *Después, si hace falta:* enlazar como las piezas. Cada copia lleva `props.modelo = {id, v}` y puede tener cambios locales (escala,
   material). «Actualizar copias» respeta los cambios, como `actualizar_copias`. Es más trabajo (exportar, Unity y el editor dibujan por
   documento) y solo compensa si se quieren cambios por copia.

Recomiendo la 1: resuelve los dos síntomas (editar no llega a los mapas y no se sabe dónde se usa) sin cambiar cómo se dibujan los modelos.
