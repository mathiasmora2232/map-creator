# Diseño: escaleras, barandas y balcones desde cero

Estado (2026-12-09): **escaleras programadas** (rama `construccion`). Balcones, examinadores y Caminar van en partes siguientes del mismo PR.

Lo programado y dónde está:
- Cálculo puro: `editor/src/construccion/escalera_plan.ts` (`OOEscaleraPlan`: presets, plan de tramos y descansos, normalizar, colocar,
  pegarse a la pared y solucionador `proponer`). Gemela del servidor: `api/app/escalera_plan.py` (sin el solucionador, que necesita la escena).
- Barandas como sistema: `editor/src/construccion/barandas_sistema.ts` (`OOBarandas.ruta` y `contorno`), las usan escaleras y balcones.
- Dibujo, herramienta, asas e inspector: `editor/src/construccion/escalera_nueva.ts`. Objeto `escalera` con `v: 2`; las viejas se siguen
  dibujando igual y su inspector ofrece «Pasar a la escalera nueva» (no se convierten solas: así ningún mapa cambia sin querer).
- IA: `construir.escaleras[]` acepta `preset`, `llegada` [x, z], `forma: auto` y `baranda`; en el editor, con `llegada`, usa el solucionador.
- Pruebas: `node editor/pruebas/prueba_escaleras.mjs` (reglas, colocar, solucionador y gemela) y
  `node editor/pruebas/prueba_escaleras_nav.mjs <url>` (clics, tarjetas, hueco, asas, inspector, IA, subir y bajar caminando, capturas).
- Cambio respecto al diseño: el solucionador va en TypeScript y no en Rust. El servidor Python no puede llamar al motor y la puerta Rust
  está apagada; en el editor el motor WASM igual exigiría una copia en TypeScript de respaldo (regla de CLAUDE.md). Se pasará a `nucleo`
  cuando la puerta conteste rutas.

Lo de abajo es el diseño original.

## Qué está mal hoy

- **Cuatro herramientas que se pisan.** Están `escaleras.ts` (recta/L), `escaleras_pro.ts` (U/caracol), `escaleras_libres.ts` (tramos a mano) y `escaleras_pasos.ts` (escalón por escalón). Cada una tiene su caja, sus asas y su panel. La forma se elige antes de saber si cabe.
- **No mira alrededor.** No se pega a la pared ni al borde del piso de arriba. No sabe qué lado está abierto y qué lado está contra una pared: la baranda va «a los dos lados» o «a ninguno».
- **Puede quedar imposible.** Una recta de 2,8 m mide 4,2 m: si no cabe, atraviesa la pared igual. No hay descanso automático en los tramos largos.
- **Barandas feas.** Ver `img/escaleras/antes-*.jpg`:
  - el pasamanos se corta de golpe, sin prolongación ni remate;
  - no hay postes de arranque ni de esquina, y en las L no hay continuidad en el descanso;
  - los grosores son iguales para todo;
  - los barrotes se apoyan en la línea de narices y no en el peldaño.
- **La IA arma balcones con cajas sueltas.** No se unen a la pared ni al alero, y dejan huecos (caso del castillo, `img/escaleras/caso-castillo-hueco.png`).

## Cómo lo resuelven otros (lo que tomamos)

| Programa | Cómo funciona | Qué tomamos |
|---|---|---|
| **Los Sims** | Pones la escalera contra el borde del piso de arriba y la altura sale sola. Los descansos y la vuelta en L/U se arrastran con asas. La baranda se pone sola en los lados abiertos. | Altura automática, asas para el descanso, baranda solo donde hay caída. |
| **Revit** | Herramienta «Escalera por componente»: clic al inicio y al final de cada tramo. Calcula los peldaños con las reglas del tipo (contrahuella máx., huella mín., 2c + h). Crea solo los descansos entre tramos. Las barandas son un tipo aparte (pasamanos, balaustres, postes, prolongaciones y remates) que se aplica a cualquier borde. | Reglas de cálculo en el tipo, descansos automáticos y **baranda como sistema propio que se reutiliza** (escalera, descanso, balcón, borde de losa). |
| **SketchUp** | No trae escaleras: se usan extensiones paramétricas (largo, alto, peldaños). | Lo que no hay que hacer: sin ellas todo es a mano. Nos sirve de contraejemplo. |
| **Sweet Home 3D** | Las escaleras son muebles del catálogo, y el piso de arriba se recorta solo con la forma de la escalera. | Hueco automático (ya lo tenemos) y catálogo con miniaturas. |
| **Planner 5D** | Presets visuales con la altura ajustada al nivel. Pocas opciones: material, forma y lado. | Panel corto con presets bonitos por defecto. |

## Flujo nuevo (`img/escaleras/flujo.jpg`)

1. **Eliges el tipo con su preset.** Construir → Escalera muestra tarjetas con miniatura: Casa de madera, Moderna flotante, Industrial, Exterior de concreto, Caracol, Castillo, Oficina y Jardín/deck. La forma no se elige aquí.
2. **Clic en la salida y clic en la llegada.** La llegada puede ser otro piso, una plataforma o una altura escrita. Con eso el solucionador:
   - calcula el desnivel y los peldaños (contrahuella ≤ 18 cm, 2c + h ≈ 63 cm, huella 25–32 cm) y pone un descanso si un tramo pasa de 16 peldaños;
   - orienta la escalera de la salida a la llegada y la termina justo en el borde de la losa de arriba;
   - **se pega** a una pared paralela a menos de 30 cm (ese lado lleva pasamanos de pared, el abierto lleva la baranda del preset);
   - abre el hueco de la losa de arriba (`abrirHuecos`, ya existe).
3. **Si no cabe, propone en vez de fallar.** Si choca con paredes, se sale del piso o no llega, aparecen 2 o 3 tarjetas con vista previa: girarla, en L, en U, con descanso o caracol, cada una con sus medidas. Se elige una con un clic. **Nunca se crea una escalera imposible.** Si nada cabe, explica por qué (por ejemplo: «hace falta 1,7 × 2,1 m y hay 1,2 m»).
4. **Se edita con asas y un panel corto.**
   - Asas: salida, llegada, ancho y descanso (arrastrarlo cambia dónde gira y pasa de recta a L y de L a U).
   - Panel: preset, forma (auto/recta/L/U/caracol), ancho, baranda izquierda y derecha, pasamanos, estructura, contrahuella abierta o cerrada, y material.
   - Avanzado, plegado: huella, contrahuella máxima, descansos, ojo de la U y altura de la baranda.

Las cuatro herramientas actuales se juntan en **una sola escalera** con un plan (lista de tramos y descansos). «Libre» y «escalón por escalón» quedan como modo avanzado del mismo objeto. Los mapas viejos se convierten al abrirse (`forma`, `estilo` y `barandaLados` pasan a preset y plan) sin perder nada.

## Tipos y opciones

- **Formas:** recta (con descanso automático), en L, en U (con ojo) y de caracol. La «flotante» es una estructura, no una forma: sirve para recta, L o U.
- **Estructura:** maciza (losa dentada de concreto o rellena hasta el suelo en exteriores), zancas laterales (madera o chapa), zanca central, peldaños volados (empotrados en la pared) y metal (chapa estriada o rejilla).
- **Contrahuella:** abierta o cerrada. **Nariz:** 2–3 cm, marcada en concreto.
- **Barandas (sistema compartido):** vidrio, cables, barrotes metálicos, madera (balaustres y postes), metal (tubo con travesaños), muro bajo con remate, almenas y sin baranda.
- **Pasamanos:** a un lado, a los dos o en la pared (con soportes).
- **Medidas reales:** pasamanos a 90 cm sobre la nariz y a 100–110 cm en descansos y balcones; prolongación horizontal de 30 cm con remate curvo hacia abajo; postes de arranque, de esquina y de llegada; barrotes con hueco de 10 cm o menos, apoyados en el peldaño.

## Presets de muestra

| Captura | Preset | Qué lleva |
|---|---|---|
| `img/escaleras/preset-madera-L.jpg` | Casa de madera, en L | Zancas laterales, contrahuella cerrada blanca, balaustres, postes de arranque y de esquina, descanso con pilares. 16 × 17,5 cm, huella 28 cm (63 cm). |
| `img/escaleras/preset-flotante.jpg` | Moderna flotante, recta | Peldaños volados de 7 cm empotrados en la pared, contrahuella abierta, vidrio templado con perfil de base y pasamanos de pared con soportes. |
| `img/escaleras/preset-industrial-U.jpg` | Industrial, en U | Zancas de chapa, peldaños de chapa estriada abiertos, barrotes y pasamanos continuo con prolongaciones y remates, descanso con pilares. |
| `img/escaleras/preset-exterior-concreto.jpg` | Exterior de concreto, recta ancha | Maciza hasta el suelo con nariz marcada, muros bajos con remate y pasamanos de acero. 7 × 15 cm, huella 33 cm. |
| `img/escaleras/preset-balcon-castillo.jpg` | Balcón de castillo | Pegado al muro al nivel del piso interior, con ménsulas de piedra, almenas en los lados abiertos y la puerta de salida abierta. |

Faltan detalles que se pulen al programarlo: texturas (veta y concreto), balaustres torneados, el aspecto del vidrio y uniones con codos en el pasamanos.

## Balcón, terraza, pasarela y almena (herramienta nueva)

Comparte las barandas, los presets y la lógica de pegarse con las escaleras.

- **Colocar:** clic en una pared o en el borde de un piso. El balcón:
  - toma el **nivel del piso interior** de esa pared;
  - se une **sin huecos** a la pared (la losa entra hasta su cara) y, si hay alero o techo encima, ajusta su altura libre;
  - abre la puerta de salida (o la ventana a puerta) en el centro, o donde se hizo clic;
  - pone baranda o parapeto solo en los lados abiertos.
- **Variantes:**
  - balcón: sale de una pared;
  - terraza: sobre un techo plano o una losa;
  - pasarela: une dos pisos o muros, se pega a los dos bordes y lleva baranda a ambos lados;
  - almena: parapeto con merlones en el borde de un muro o de una torre.
- **Asas:** ancho, fondo y lado. **Presets:** castillo (piedra, ménsulas, almenas), moderno (vidrio), clásico (balaustres), industrial y madera.
- **IA:** `construir` gana `balcones` y `escaleras` con un preset. La IA ya no arma balcones con cajas: el prompt lo prohíbe, y el revisor marca las cajas que hacen de balcón.

## La IA

- Elige el preset según el estilo del mapa o del juego. Tabla: casa → madera; moderno → flotante o vidrio; fábrica o almacén → industrial; exterior o jardín → concreto o deck; castillo o medieval → piedra con muro bajo o almenas; oficina → zanca central o cables.
- Da solo salida y llegada (o «del piso A al piso B»). El mismo solucionador decide la forma y, si no cabe, la IA recibe las alternativas en vez de un error.
- **Una sola implementación:** el solucionador y la geometría van en Rust (`nucleo`): en el editor por el motor WASM y en el servidor por la puerta Rust. Así se acaban las cuentas gemelas `datos_escalera`/`escaleras.ts`. Mientras la puerta siga apagada, el servidor guarda solo los datos (preset y plan) y el editor dibuja.

## Examinadores (con caso bueno y malo cada uno)

| Examinador | Regla | Clase |
|---|---|---|
| Comodidad | 2c + h entre 60 y 66 cm; contrahuella ≤ 19 cm; huella ≥ 25 cm; ≤ 16 peldaños por tramo | error fuera de rango, dudoso en el borde |
| Altura libre | ≥ 2,0 m sobre cada nariz hasta cualquier losa, techo o viga (sale del hueco abierto) | error |
| Caída sin baranda | Borde de escalera, descanso, balcón o losa con caída > 55 cm sin baranda, muro ni pared | error (salvo que se pida sin baranda: intencional) |
| Huecos entre piezas que deberían tocarse | Balcón y pared, losa y muro, techo y muro, piso y pared, pasarela y borde: separación de 2 a 60 cm con caída debajo | error, «Ver» marca la franja |
| Escalera imposible | Atraviesa una pared, se sale del piso, o no llega a la losa de arriba (más de 5 cm) | error, con propuesta |

**Caso del castillo** (`img/escaleras/caso-castillo-hueco.png`): un piso de 120 m² con muro bajo, y al lado el muro de la escalera, con una franja abierta hacia abajo entre los dos. Se reproduce en `prueba_espacio.py` (losa y muro separados unos 40 cm, con caída debajo), y el revisor tiene que marcarlo como «hueco entre piezas». El caso bueno es la misma losa pegada al muro, sin aviso. La herramienta de pasarela/balcón tiene que cerrar ese hueco sola.

## Plan de trabajo (después del sí)

1. Modelo y solucionador en `nucleo` (Rust, con pruebas): plan, alternativas y piezas de escaleras, barandas y balcones.
2. Editor: herramienta única con tarjetas, previa, asas y panel; conversión de los mapas viejos; los 8 presets.
3. Balcón, terraza, pasarela y almena.
4. IA (`construir` con preset y alternativas) y prompt.
5. Examinadores con sus casos (incluido el castillo) y pruebas con captura en el navegador.

Todo en la rama `escaleras` y en un PR, sin publicar sin el sí.
