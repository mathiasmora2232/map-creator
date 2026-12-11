# Rendimiento del editor 3D

Medición y mejoras del render del editor (camino híbrido: el render sigue en three.js; lo pesado de cálculo, donde conviene, en el
motor de Rust). Prueba que lo mide: `node editor/pruebas/prueba_rendimiento.mjs <url> [carpeta] [salida.json]`.

## La escena de prueba

Parecida al castillo FPS, armada siempre igual (semilla fija) por la propia prueba en un mapa vacío:

- muralla de 120 × 100 m y 6 m de alto, 200 almenas (copias de 4 piezas) y 8 torres;
- 40 casas con interiores (unas 180 piezas cada una: paredes, vigas, mesas, estantes con objetos, barriles);
- cementerio: 50 tumbas de piezas y **100 tumbas GLB** (modelo de 4 mallas), más **60 árboles GLB** (3 mallas) y 40 árboles del catálogo;
- 25 barriles del catálogo y 30 luces (4 con sombra);
- terreno de 116 × 106 celdas con relieve fuera de la muralla y colinas suaves dentro.

En total 558 objetos y 8 879 piezas, de ellas 160 copias de modelos GLB.

Se mide en 3D (órbita alrededor del castillo), Planta (desplazamiento) y Caminar (girando en el patio):

- **cuadro aislado**: `renderer.render` + `readPixels` de 1 px (espera a la GPU), mediana de 30;
- **CPU de render**: lo que tarda `renderer.render` en la CPU (envío de draw calls), media de 60;
- **draw calls y triángulos** de un cuadro (con la pasada de sombra si toca);
- **FPS del bucle real** y **peor cuadro**, moviendo la cámara 4 s (ver la nota sobre Firefox sin ventana);
- **memoria de la GPU**: búferes (geometrías e instancias) y texturas;
- **carga**: volver a abrir el mapa hasta tener todos los objetos, y las pasadas de `renderTodo` durante la carga;
- **cálculo en CPU**: rehacer la escena entera (`renderTodo`) y cuánto pone cada tipo de objeto.

`api.perf` del editor guarda los tiempos del bucle por fase (mover, sol, render, rejilla, etiquetas, minimapa, brújula), el peor
cuadro del bucle, las pasadas de `renderTodo` y cuántas veces se redibuja la sombra.

### Nota: Firefox sin ventana

Las pruebas corren en Firefox headless (Intel HD, WebGL2, sin WebGPU). Ahí cualquier cuadro con WebGL obliga a componer la ventana
por software: aun con el mapa vacío y un lienzo de 64 px el bucle no pasa de ~24 FPS. Los FPS del bucle real y el «peor cuadro» de
esta prueba miden sobre todo eso (y la carga de la máquina, compartida con otras compilaciones); el bucle del propio editor gasta
2–3 ms por cuadro y su peor cuadro registrado no pasa de ~8 ms. Las cifras que sí comparan el editor son el cuadro aislado, la CPU
de render, draw calls, triángulos, memoria y los tiempos de cálculo. En un navegador con GPU y ventana el tope de 24 FPS no existe.

## Antes: cuellos de botella

Mediana de 3 pasadas de `main`:

| Vista | Draw calls | Triángulos | Cuadro aislado (ms) | CPU de render (ms) |
|---|---:|---:|---:|---:|
| 3D | 527 | 195 230 | 16 | 5,2 |
| Planta | 8 | 172 870 | 13 | 3,5 |
| Caminar | 470 | 191 822 | 13 | 5,7 |

Cálculo: `renderTodo` 123 ms, de ellos 108 ms en las copias de piezas (casas, almenas, tumbas).
Carga: 4,4 s hasta tener todos los objetos; 5 pasadas de `renderTodo` (≈ 880 ms, medido con `api.perf` sobre el código anterior).
Memoria de la GPU: 3,7 MB de búferes y 2,7 MB de texturas; 17 geometrías y 34 programas de shader.

1. **Modelos GLB: un clon entero por copia.** Cada copia de un modelo importado (Mis assets, biblioteca, importados) era un clon
   del modelo: 160 copias = 527 draw calls en 3D (más las de la pasada de sombra) y 5–6 ms de CPU solo en `renderer.render`. Las
   piezas de los objetos (cajas, cilindros, esferas) ya iban instanciadas (7 `InstancedMesh` para todo el mapa): ahí no había nada
   que ganar.
2. **Rehacer la escena: el desempate de caras coplanares, O(n²).** `renderTodo` tardaba ~120 ms y casi todo (≈ 108 ms) era
   `caras_coplanares.ts`, que compara cada caja de un objeto con todas las demás en cada pasada: una casa de 180 piezas son 16 000
   parejas, y había 40. Cualquier cambio en paredes, puertas o capas pasa por `renderTodo`: se notaba como un tirón al editar.
3. **Carga: cinco pasadas enteras.** Al abrir el mapa, `recompute` rehace la escena y cuatro avisos seguidos (capas, luces, nube,
   corte de planta) pedían otras cuatro pasadas completas: ~880 ms de CPU.
4. **Sombras en cada cuadro.** El mapa de sombra del sol (2048², PCF suave) se dibujaba en cada cuadro aunque solo se moviera la
   cámara: una pasada más de toda la escena por cuadro.
5. **Luces nuevas en cada cambio.** `iluminacion.ts` creaba 12 luces nuevas (y hasta 4 sombras cúbicas de 512²) en cada
   `renderTodo`; la reserva estaba declarada pero no se usaba.

Lo que **no** era cuello de botella en esta escena: la GPU (cuadro aislado 9–16 ms con ~200 000 triángulos y una luz con sombra),
la memoria (≈ 4 MB de búferes y ≈ 3 MB de texturas), la rejilla, las etiquetas y el minimapa (< 1,5 ms juntos).

## Qué se hizo

| Cambio | Dónde | Efecto |
|---|---|---|
| Copias GLB instanciadas: un `InstancedMesh` por malla del modelo para todas sus copias (sin esqueleto; los personajes siguen clonados porque cada uno se anima) | `editor/src/archivos/importar.ts` (`instanciar`) | 527 → 17 draw calls; CPU de render ÷ 7 |
| Desempate de caras con memoria: se guarda qué cajas cambian con una huella exacta de las cajas (mismo resultado, comprobado) | `editor/src/catalogo/caras_coplanares.ts` | `renderTodo` 123 → 17 ms |
| Una matriz temporal menos por pieza | `partesMundo` en `editor.ts` | menos basura en `renderTodo` |
| Carga: solo la primera pasada de `renderTodo`; las demás se juntan en una al terminar. Un render programado no se repite si ya hubo otro | `cargarMapa`, `renderTodo`, `programarRender` en `editor.ts` | 5 → 2 pasadas al cargar |
| Sombras bajo demanda: `shadowMap.autoUpdate = false`; se redibujan si cambia la escena o el encuadre de la sombra (centro anclado, tamaño, sol, resolución). Orbitar o mirar alrededor reutiliza la sombra | `actualizarSol` y `bucle` en `editor.ts` (`sucioCam`: solo cámara) | una pasada de escena menos por cuadro al orbitar |
| Luces reutilizadas (y sus sombras); se recompilan los materiales solo si cambia cuántas hay de cada tipo | `editor/src/apariencia/iluminacion.ts` | sin 12 luces y 4 sombras nuevas por edición |
| `api.perf`: tiempos por fase, peor cuadro, pasadas de `renderTodo` y de sombra | `editor.ts` | para medir |

Comprobaciones de que no se rompe nada (en la propia prueba): las 160 copias GLB salen en 7 `InstancedMesh`, una copia se elige con
el rayo (la selección usa su caja invisible, como antes), moverla mueve su instancia, y orbitar no redibuja la sombra pero un cambio
de escena sí. `node editor/pruebas/prueba_caras_memo.mjs` compara el desempate con y sin memoria (mismo resultado, ×9 más rápido).

## Antes y después

Misma escena, misma máquina, 3 pasadas alternas de cada versión (`main` y esta rama); mediana.

| Medida | Antes | Después |
|---|---:|---:|
| Carga del mapa (ms hasta tener todo) | 4 391 | 4 630 |
| Rehacer la escena entera, renderTodo (ms) | 123 | 17 |
|   de eso, partes de las copias de piezas (ms) | 108,4 | 5,6 |
| 3D: draw calls | 527 | 17 |
| 3D: triángulos por cuadro | 195 230 | 199 430 |
| 3D: cuadro aislado, CPU+GPU (ms) | 16 | 10 |
| 3D: CPU de renderer.render (ms) | 5,2 | 0,4 |
| 3D: FPS bucle real (tope headless ~24) | 19,4 | 19,5 |
| 3D: peor cuadro (ms) | 83 | 84 |
| Planta: draw calls | 8 | 15 |
| Planta: triángulos por cuadro | 172 870 | 198 470 |
| Planta: cuadro aislado, CPU+GPU (ms) | 13 | 9 |
| Planta: CPU de renderer.render (ms) | 3,5 | 0,3 |
| Planta: FPS bucle real (tope headless ~24) | 20,7 | 21,1 |
| Planta: peor cuadro (ms) | 66 | 68 |
| Caminar: draw calls | 470 | 17 |
| Caminar: triángulos por cuadro | 191 822 | 199 430 |
| Caminar: cuadro aislado, CPU+GPU (ms) | 13 | 7 |
| Caminar: CPU de renderer.render (ms) | 5,7 | 0,3 |
| Caminar: FPS bucle real (tope headless ~24) | 13 | 13,4 |
| Caminar: peor cuadro (ms) | 101 | 100 |
| 3D orbitando (solo cámara): draw calls por cuadro | 519 | 17 |
| 3D orbitando (solo cámara): triángulos por cuadro | 194 711 | 199 430 |
| Memoria GPU: búferes (MB) | 3,7 | 3,8 |
| Memoria GPU: texturas (MB) | 2,7 | 2,7 |
| Geometrías / programas de shader | 17 / 34 | 17 / 36 |

- **Redibujados de la sombra al orbitar** (solo cámara, 20 cuadros): antes 20 (uno por cuadro, `autoUpdate`), después 1. Los draw calls y
  triángulos de la tabla son los de la pasada principal: three.js no cuenta la pasada de sombra en `renderer.info`, así que ese ahorro no
  sale en esas filas.
- **Planta: más triángulos (+15 %) y 15 draw calls en vez de 8.** Los `InstancedMesh` de las copias GLB no se recortan por el encuadre
  (la esfera de la geometría no vale para las instancias), así que se dibujan todas aunque estén fuera de la vista; antes los clones de
  fuera se descartaban uno a uno. Aun así el cuadro aislado baja (13 → 9 ms).
- **Carga total:** sin cambio apreciable (≈ 4,4–4,6 s, con ruido): la domina descargar los objetos y los modelos. Lo que baja es la CPU
  de rehacer la escena durante la carga (5 → 2 pasadas, unos 880 → 60 ms).
- **FPS del bucle real y peor cuadro:** iguales, por el tope de Firefox sin ventana (ver la nota de arriba).

## Lo que se miró y no se hizo (por ahora)

- **WebGPURenderer.** El editor usa three r147 como script global (`examples/js`, que ya no existe desde la r148). WebGPURenderer pide
  r163 o más como módulos: subir three en todo el editor (cambian el color, las unidades de las luces, los controles y cargadores) y
  reescribir en TSL los shaders propios (cielo, terreno, materiales con `onBeforeCompile`, vistas de render). En Firefox de Linux no
  hay WebGPU: seguiría en WebGL. Y su ventaja principal es abaratar muchas draw calls, que ya bajaron a 17. Queda como fase aparte.
- **Texturas KTX2.** Las texturas de suelo las genera el motor en el navegador (1024 px) y hay ≈ 3 MB en la GPU: comprimirlas pediría
  un codificador en tiempo real y no compensa.
- **LOD y culling por distancia.** Con ~200 000 triángulos y 17 draw calls la GPU no es el límite. El instanciado (y el `far` de la
  cámara, «distancia de dibujado» en Ajustes) ya cubre lo necesario; un LOD por instancia exigiría trocear los `InstancedMesh` por
  zonas y tocar la selección: si un mapa real lo pide, se mide primero con esta prueba.
- **Cálculo al motor o a un Worker.** Lo pesado medido era el desempate O(n²); con memoria baja ×9 y ya no compensa moverlo.
  Personajes ya corre en un Worker con el motor.
- **Modelos del catálogo de juego**: hechos después; ver la sección siguiente.

## Modelos del catálogo de juego (`modelos_juego.ts`)

Los objetos del catálogo con modelo real (silla, monitor, barril, coches…) se visten con las mallas del juego que manda `/_modelos`. Esa
ruta solo existe en el modo local (con el repo del juego); en la nube da 404 y se ven las piezas, así que esto se nota en el modo local.

Antes, cada copia era un grupo con una malla y un material propios por pieza. Ahora cada pieza de cada modelo es un `InstancedMesh`
con todas las copias, y el color de cada una (pintura, color elegido y resaltado de la selección) va en `instanceColor` sobre un
material blanco compartido.

Prueba: `node editor/pruebas/prueba_modelos_juego.mjs <url>`. Sirve un `/_modelos` sintético (mallas OOM1 de 16 lados, interceptando
la petición en Firefox), así que vale contra cualquier servidor y contra `main`. Escena: 25 barriles, 60 sillas, 30 monitores y 20
sedanes (135 copias, 710 piezas). Mediana de 3 pasadas alternas:

| Medida | Antes | Después |
|---|---:|---:|
| Draw calls (3D) | 646 | 26 |
| CPU de `renderer.render` (ms) | 6,5 | 0,4 |
| Cuadro aislado, CPU+GPU (ms) | 13 | 5 |
| Mallas en la escena / materiales | 710 / 710 | 21 / 21 |
| Programas de shader | 24 | 20 |
| Bucle de `modelos_juego` por cuadro (ms) | 0,23 | 0,13 |
| Triángulos por cuadro | 18 072 | 20 772 |

Los triángulos suben un poco porque las instancias no se recortan por el encuadre (igual que las copias GLB). Las capturas de antes y
después son iguales (menos del 0,01 % de píxeles cambia más de un poco). Comprobado: color de cada copia, resaltado al seleccionar,
elegir con el rayo, mover y quitar todas las copias de un modelo.

## Catálogo mejorado (2026-12-10)

Misma escena de la prueba más 60 objetos del catálogo con el modelo v2 (`CATALOGO=1`), comparada con los mismos objetos dibujados como
antes (`CATALOGO=1 CATALOGO_V1=1`), dos pasadas cada una en la misma máquina (Firefox sin GPU, tope de 24 FPS):

| | antes | después |
|---|---|---|
| 3D: FPS | 19,2 / 19,4 | 19,2 / 19,0 |
| 3D: cuadro aislado | 10–12 ms | 12 ms |
| Caminar: FPS | 11,9 / 12,2 | 9,8 / 12,3 |
| Draw calls | 17 | 33 (una malla instanciada por acabado) |
| Triángulos | 211 430 | 255 150 (+21 %) |
| Memoria de texturas | 2,7 MB | 66,5 MB (texturas del motor de 1024 px, compartidas) |
| `renderTodo` al cargar | 81–86 ms | 114–117 ms |
| Texturas en segundo plano | — | 3,6–4,1 s (sin trabar la carga) |

Sin LOD: la GPU sigue sin ser el límite y los modelos v2 son cajas, cilindros y esferas instanciados. Al principio las texturas se generaban
de golpe al primer dibujo (2,3 s de `renderTodo`); ahora cada acabado usa un material liso hasta que su textura está lista
(`acabados.ts`, una por turno libre). La calidad «baja» de Ajustes apaga los acabados.
