# Auditoría de la edición en el editor de mapas (2026-12-09)

Pedido urgente de Mathias: la losa de un castillo no se puede ajustar bien (captura del dueño en `/tmp/escalado-malo.png`, la del editor de main en `/tmp/edicion-capturas/antes-escalar-losa.png`).
Probé main (`7b9a0d5`) con escenarios en el navegador (Firefox sin ventana y clics de verdad sobre el lienzo) y leyendo el código.
Resultado por escenario: **funciona**, **funciona mal** o **no existe**. Arriba van los que funcionan mal, que se arreglan primero.

## Funciona mal

| Escenario | Qué pasa hoy | Causa |
|---|---|---|
| **Elegir con un clic** una losa, plataforma o suelo con textura (hallazgo al auditar) | El clic no la coge: el rayo la atraviesa y elige el suelo de debajo o nada. Solo se podía elegir con la ventana de selección o desde la jerarquía. | Los objetos que dibuja otro módulo (`instOcultas`: material propio, texturas de suelo) dejan su matriz a cero en la malla de instancias, y `pickRayo` probaba el rayo contra esa matriz. |
| **a)** 3 objetos, alargar solo el lado derecho 20 m escribiendo el valor | Arrastrando, el gizmo solo se puede tirar del extremo de cada eje, que queda en el centro de la selección: en una losa de 20 m apenas se ve. Escribiendo (Medidas → Ancho), la selección crece **desde el centro**: el lado izquierdo también se mueve. No hay asas en las caras ni en las esquinas, ni un campo «+20». En los suelos (`habitacion`) y los techos, Escalar se cambia en silencio a Mover. | `anclarEscala` solo funciona con las asas del gizmo, y `escalarSel` escala alrededor del centro de la caja. |
| **c)** Editar la pieza y actualizar las 10 copias menos la que tiene un cambio local | «Actualizar copias» borra y vuelve a crear **todas** las copias: el cambio local se pierde sin aviso. | `OOPiezas.actualizar` no compara la copia con la versión de la que salió. |
| **e)** 15 acciones mezcladas (con grupos y vértices) y deshacerlas todas | Agrupar, desagrupar y el grupo que crea insertar o actualizar una pieza **no entran en Deshacer**: Ctrl+Z se salta esos pasos y el grupo queda (o desaparece) a medias. Los vértices no existen (ver b). | `guardarCol('grupos', …)` escribe directo, fuera de la pila de deshacer. |
| **f)** Objetos de capas distintas y cambiarles el material a la vez | Con varios elegidos solo se puede poner el mismo color a todo. El material solo se cambia en lote en las **paredes**; el resto (suelos, plataformas, techos, cajas) no. No hay un panel con valores mixtos. | `seleccion_multiple.ts` solo tiene material para `muro`. |
| **Agrupar y desagrupar** (petición 3) | Funciona con Ctrl+G y Ctrl+Mayús+G y en el menú contextual, pero no hay forma de entrar al grupo para editar una pieza sin romperlo (solo Ctrl+clic, que nadie conoce) y no se puede deshacer (ver e). | — |

## No existe

| Escenario | Hoy |
|---|---|
| **b)** Convertir un rectángulo en un polígono de 5 puntos y mover solo el punto nuevo | En las habitaciones hay asas en el centro de cada lado y en las esquinas (que mueven también las paredes), pero no se pueden **añadir ni quitar puntos**. Las plataformas rectangulares (`fundacion` con `forma: 'rect'`) no se convierten en polígono. No hay formas paramétricas (polígono de N lados, estrella, esquinas redondeadas). |
| Escalar con Alt desde el centro, Mayús proporcional y ancla izquierda, centro o derecha | Solo Ctrl desde el centro, y solo con el gizmo. |
| Entrar a un grupo con doble clic | El doble clic solo acerca la cámara. |
| Copia de pieza con cambios locales: editar solo esta, aplicar al original, revertir | Existe «Guardar cambios en la pieza» y «Desvincular», pero no se marca cuál tiene cambios locales ni se puede **revertir**. |

## Funciona

| Escenario | Notas |
|---|---|
| **d)** Desvincular una copia y modificarla sin afectar a las otras | `OOPiezas.desenlazar`: quita el enlace de esa copia; las otras siguen enlazadas (prueba `prueba_piezas_nav.mjs`). |
| Ocultar, aislar y mostrar todo | `productividad.ts`: Aislar (Mayús+I), Ocultar la selección y Mostrar todo, y en las capas Ver y Bloquear. Están bien escondidos: solo en el menú Seleccionar y en la lupa. |
| Mover y girar con 1 o N objetos | Gizmo y valores exactos (`transformar.ts`, que también alinea, distribuye y repite N veces). |
| Snap a cuadrícula, extremos y ejes al dibujar | `A.inferir` (lo reutilizan las asas nuevas). |

## Qué se hace (rama `edicion`, un PR)

1. **Clic sobre lo que dibuja otro módulo**: `pickRayo` usa la matriz guardada.
2. **Deshacer para los grupos**: `A.guardarColPaso` lleva la colección y el documento a la pila de deshacer. Agrupar, desagrupar y los grupos de las piezas pasan por ahí.
3. **Caja de escalado** (`construccion/edicion_pro.ts`, `OOEdicion`), en el modo Escalar del gizmo (K), igual con 1 o N objetos:
   - asas en las 6 caras y las 4 esquinas de arriba, en los ejes del objeto (si es uno) o del mapa (si son varios). El lado opuesto queda fijo;
   - Alt escala desde el centro, Mayús de forma proporcional y Esc cancela;
   - medida en vivo mientras se arrastra, y se puede escribir la medida exacta (`40` para el total, `+20` para sumar) y Enter;
   - panel «Escalar» con ancho, alto y fondo exactos, más ancla izquierda, centro o derecha;
   - funciona también en los suelos, los techos y las plataformas con polígono (escala sus puntos), y en las piezas del mapa original.
4. **Editar puntos** (Tab con un suelo, techo o plataforma elegido, doble clic encima o botón del inspector):
   - mover un vértice o una arista entera, doble clic en una arista para añadir un punto, Supr para quitarlo;
   - snap a la rejilla, a los vértices y a los bordes de lo demás, con medidas de los lados y ángulos en vivo;
   - X y Z exactos del punto elegido y formas paramétricas: rectángulo, polígono de N lados, estrella con radio interno y esquinas redondeadas;
   - una plataforma rectangular se convierte sola en polígono al entrar.
5. **Grupos y copias**:
   - doble clic en un grupo para entrar: se editan sus piezas sin romperlo, lo demás queda bloqueado y un aviso arriba deja salir (Esc);
   - desagrupar claro en el inspector y en el menú, que se puede deshacer;
   - las copias de pieza con cambios locales se marcan. Actualizar las salta salvo que se pida, y en la copia hay «Revertir a la pieza», «Aplicar al original» y «Desvincular».
6. **Varios a la vez**:
   - material para todo lo elegido (de cualquier tipo y capa) en el panel «Selección», con «Varios» cuando difieren;
   - botones Aislar, Ocultar y Mostrar todo a la vista.

## Resultado (después de los cambios)

Prueba: `node editor/pruebas/prueba_edicion_nav.mjs <url> [capturas]`, con los seis escenarios con ratón y teclado simulados. Hoy pasan todas las comprobaciones.

| Escenario | Ahora |
|---|---|
| a) | **Funciona.** Se tira de la cara derecha de 3 objetos y el lado izquierdo no se mueve; luego «+20» y Enter añade 20 m exactos. Alt escala desde el centro. El panel admite ancho 30 con el lado derecho fijo. Un objeto girado crece en su propio eje. |
| b) | **Funciona.** Tab convierte el rectángulo en polígono; doble clic en un lado añade el 5.º punto y se mueve solo ese. Supr lo quita. Hay estrella, rectángulo con esquinas redondeadas, polígono de N lados y mover un lado entero. En una habitación con paredes, mover la esquina estira las paredes. |
| c) | **Funciona.** Con 10 copias más la original, una con un cambio local: Actualizar pone 10 en la versión nueva y salta esa. Una copia movida entera se actualiza donde está. La copia con cambios ofrece «Revertir a la pieza». |
| d) | **Funciona.** La copia desvinculada sigue agrupada y se cambia sola: ni las otras copias ni la pieza cambian. |
| e) | **Funciona.** 15 acciones mezcladas (escalar por lado, agrupar, desagrupar, añadir, mover y quitar puntos, formas, duplicar, color) se deshacen todas: objetos y grupos quedan exactamente como estaban, y se pueden rehacer. |
| f) | **Funciona.** Tres objetos de capas distintas toman el mismo material en un paso. Aislar, Ocultar y Mostrar todo están a la vista en el panel de varios. |
| Clic | **Funciona.** Una losa con textura se elige con un clic. |

Capturas de antes y después en `/tmp/edicion-capturas/`.
