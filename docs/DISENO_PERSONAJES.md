# Creador de personajes — diseño

Estado: **hecha la primera versión** (2026-12-09, rama `personajes`). Lo que sigue abajo es la propuesta original; aquí, lo que se hizo
y en qué se apartó de ella.

## Lo que está hecho

- **Página `/personajes`** (`sitio/personajes.html`, `sitio/src/personajes/`): cuerpo (13 deslizadores), cara (11), colores con paletas,
  8 peinados, 6 barbas, 24 prendas y accesorios en 11 zonas (una por zona), «Al azar», deshacer/rehacer, las 5 animaciones en el visor,
  Guardar (GLB + miniatura), Publicar, Historial con «Volver aquí», Exportar **GLB, FBX y .unitypackage** y «Usar en un mapa».
- **El motor arma el personaje** en un Worker (`trabajador.ts` carga `motor.wasm`; la página no se congela): ~3 s en WebAssembly con el
  paso fino (0,006 m, ~180 000 triángulos, ~6 MB de GLB, ~2,5 MB por la red con gzip). Mientras se arrastra un deslizador usa un paso
  grueso (0,011) y al soltar, el fino.
- **Rust** (`nucleo/src/personaje/`): el cuerpo **no es MakeHuman** sino una forma implícita (SDF) de primitivas suaves, poligonizada con
  surface nets (cabeza y manos más finas) — sin datos de terceros ni licencias que revisar. Esqueleto de 54 huesos con los nombres del
  Humanoid de Unity (pose en A, rotaciones nulas en reposo), pesos de piel por distancia (sin cruzar de lado), ropa = el cuerpo inflado y
  recortado a su zona (por eso sigue la talla sola), pelo, barba, ojos aparte y 5 animaciones propias por fotogramas clave.
  `parametros.json` es la tabla única (rangos, estilos, prendas); el servidor tiene una copia idéntica en `api/personajes/`.
- **Exportar**: el FBX lleva huesos `LimbNode`, `Skin`/`Cluster` por hueso, `BindPose` y un `AnimationStack` por animación; el `.meta`
  del `.unitypackage` pide `animationType: 3` (Humanoid). Comprobado con assimp (GLB → FBX → GLB deforma igual). **Unity y Godot no se
  han abierto de verdad** (igual que el resto de exportar).
- **Servidor**: tablas propias `personajes`, `personaje_historial` y `personaje_versiones` (migración 018) en lugar de `biblioteca_assets`:
  un personaje es parámetros + GLB, no piezas. Lógica en `api/app/personajes.py`, rutas en `api/app/rutas/personajes.py`, sección de
  permisos `personajes` (ver / editar / publicar; llevar a un mapa pide además editar el mapa). La base son 6 JSON en
  `api/personajes/base/` con su miniatura.
- **IA**: `crear_personaje`, `leer_personaje`, `cambiar_personaje` (versión nueva con historial), `buscar_personajes`,
  `historial_personaje`, `volver_personaje` y `personaje_a_proyecto` en el MCP y en el chat del panel. Nunca publica. El GLB de lo que
  crea la IA se arma la primera vez que se abre en `/personajes` (y se sube solo).
- **Mapas**: «Usar en un mapa» copia el GLB al proyecto como asset con `animaciones`; el editor clona cada copia con su propio esqueleto
  (`SkeletonUtils`) y la anima; la animación de cada copia se elige en Propiedades o con `editar_objetos(animacion=…)`.

Falta: Caminar en tercera persona con un personaje, mezclas de forma de la cara en el GLB, VRM, pelo con tarjetas transparentes y
probar la importación en Unity y Godot.

![Boceto del creador de personajes](img/personajes_boceto.png)

*El visor del boceto muestra siluetas; el real dibuja el modelo 3D realista con piel, pelo y ropa.*

## Qué es

- Una página **/personajes** aparte del creador de assets, con su propio apartado **Personajes** en el panel. Se guardan igual que Mis
  assets:
  - versiones en lugar de copias;
  - privados;
  - «publicar» solo para quien tiene cuenta;
  - bibliotecas **Base / Comunidad / Lo mío**.
- **Por dentro reutiliza el sistema de assets**: `biblioteca_assets` con la clase `personaje`, su historial (`asset_historial`), las
  versiones fijas que se publican (`asset_versiones`) y el catálogo de cada persona. No se duplica nada de lo que ya funciona.
- Un personaje se guarda como **parámetros**, en un JSON pequeño: medidas del cuerpo, cara, piel, pelo y la lista de piezas de ropa. Al
  guardar se adjunta el GLB ya armado para usarlo en los mapas y exportarlo.
- **Estilo realista**, de proporciones humanas reales, no caricaturesco. La calidad que se puede prometer es la de un videojuego actual
  de gama media, no la de una foto: el pelo va en tarjetas con transparencia, como en los juegos.

## Cuerpo paramétrico

- **Malla base humana** con mezclas de forma («targets»):
  - altura, complexión, músculo, grasa, edad, proporciones (hombros, cadera, piernas, torso);
  - cara: mandíbula, nariz, ojos, pómulos, boca y orejas.
- **Piel** con texturas por tono y por edad. Los ojos y los dientes son piezas aparte.
- **Pelo y barba** como piezas, en el mismo sistema que la ropa.

## Ropa y accesorios = Piezas

- Cada prenda es una **Pieza** reutilizable: camiseta, vaquero, chaleco reflectivo, casco, botas, gafas…
- Va «atada» al cuerpo: cada vértice de la prenda sigue a tres vértices del cuerpo más un desplazamiento. Así, si el personaje cambia de
  talla, la ropa cambia con él. Es el mismo método «proxy» que usa MakeHuman.
- Encaja con el diseño de Piezas que viene después:
  - categorías;
  - cada pieza apunta a una versión;
  - aviso «hay versión nueva», que nunca se aplica solo;
  - «Guardar como pieza».

## Rig y animaciones

- **Esqueleto humanoide estándar** de unos 50 huesos: columna, cuello, cabeza, brazos con dedos simples y piernas. Los nombres de los
  huesos tienen una tabla de equivalencias con el **Humanoid de Unity** y el **SkeletonProfileHumanoid de Godot**, para que al importar
  se reconozca solo.
- Las posiciones de los huesos salen del cuerpo: cada articulación es el centro de un grupo de vértices. Por eso un personaje alto o bajo
  tiene el esqueleto en su sitio.
- **5 animaciones básicas:** quieto, caminar, correr, sentarse y saludar. Son nuestras, hechas a mano por fotogramas clave sobre ese
  esqueleto, y así sirven para cualquier cuerpo.
- **Exportar:** GLB 2.0 con malla, piel (skin), esqueleto, las 5 animaciones y las mezclas de la cara. Unity y Godot lo importan
  directo. Más adelante se puede añadir VRM 1.0, que es un formato abierto de avatares.

## En los mapas y en Caminar

- **«Poner en el mapa»:** el personaje se coloca como un objeto más, con una animación elegida (quieto, sentado…).
- **Caminar en tercera persona:** se elige uno de tus personajes como avatar. Se mezclan las animaciones quieto, caminar y correr según la
  velocidad. Esto se une con la propuesta del modo Caminar, que viene después.

## Qué va en Rust/WASM (`motor/`)

| Parte | Dónde | Por qué |
|---|---|---|
| Aplicar las mezclas de forma (unos 15 000 vértices × hasta 60 targets) | **Rust/WASM** | Se repite en cada movimiento de un deslizador; en Rust es inmediato |
| Ajustar la ropa al cuerpo (proxy) y recalcular las posiciones de los huesos | **Rust/WASM** | Mismo motivo: va en cada cambio |
| Pesos de piel de la ropa (copiados del vértice del cuerpo más cercano) | **Rust/WASM** | Se calcula una vez por prenda, pero es pesado |
| Escribir el GLB con skin y animaciones | **Rust/WASM** | Archivo binario exacto; con pruebas en `cargo test` |
| Deformar la malla con los huesos mientras se anima (skinning) | **GPU (three.js)** | La tarjeta gráfica ya lo hace gratis; en Rust sería más lento |
| Interfaz, visor y mezcla de animaciones | TypeScript | Como el resto del editor |

- Como es una función nueva, puede existir solo en el motor. Si el motor no carga, la página avisa y no deja editar, sin romperse; así lo
  permite la regla de `motor/`. Lleva pruebas en Rust y sube `VERSION`.
- **El servidor (Python) no arma mallas**: guarda los parámetros y el GLB que manda el navegador al guardar, como ya hace el creador.

## Formatos

- **Personaje:** JSON de parámetros, de unos 2 KB, con versión del formato, más su GLB.
- **Datos de la malla base:** se descargan una vez y quedan en caché. Son las diferencias de los targets, comprimidas. Calculo unos 5–8 MB
  para unos 60 targets elegidos, no todos.
- **Piezas de ropa:** GLB más un archivo de ataduras (proxy) más su textura.
- **Exportar:** GLB 2.0 (y VRM 1.0 más adelante).

## Licencias: nada dudoso

| Base | Licencia | Uso |
|---|---|---|
| **MakeHuman: malla base, targets, esqueletos, texturas de piel, ojos, pelo y ropa del sistema** | **CC0**: dominio público desde MakeHuman 1.1 | **Sí.** Solo usamos sus datos, no su código, que es AGPL. Hay que comprobar el archivo de licencia de cada recurso que se copie y anotar el origen en `api/personajes/LICENCIAS.md` |
| Animaciones propias, hechas a mano sobre el esqueleto | Nuestras | **Sí** |
| Quaternius (personajes y animaciones) | CC0 según su web | Solo después de comprobar la licencia de cada paquete. Es opcional |
| Mixamo (Adobe) | Sus términos no dejan redistribuir las animaciones en una plataforma | **No** |
| CMU Motion Capture | Permite usarlo en productos pero no redistribuir los datos, ni siquiera convertidos | **No**: nuestros GLB exportados lo redistribuirían |
| Ready Player Me, MetaHuman, Character Creator, Daz | Licencias propietarias o que obligan a usar su motor | **No** |

## La IA crea y mejora (versiones, no copias)

- Herramientas nuevas en el MCP y el chat:
  - `crear_personaje`: parámetros más piezas;
  - `leer_personaje`;
  - `cambiar_personaje`: deja una versión en el historial, como `cambiar_modelo`.
- La IA **solo maneja parámetros**, no mallas: nombres claros con rangos, por ejemplo `altura_m 1.5–2.0` o `edad 18–90`.
- La malla la arma el navegador. Sin el creador abierto, el personaje queda guardado y su GLB se arma la próxima vez que se abra.
- Se puede adjuntar una foto de referencia; la IA la mira y elige los parámetros. Nunca se copia una cara real: no se reconstruye a una
  persona concreta a partir de una foto.

**Costo de tokens** (Opus 5.5 con los precios de `config.PRECIOS_MODELO`: 4 $ por millón de entrada, 20 $ de salida y 0,2 $ de lectura de
caché):

| Pedido | Tokens aprox. | Costo aprox. |
|---|---|---|
| Crear un personaje | ~10 000 de entrada (instrucciones y herramientas, que se guardan en caché) + ~1500 de salida, 2–3 llamadas | **0,08–0,12 $** |
| Mejorarlo («más alto, con casco») | ~1000 de salida + lecturas de caché | **0,03–0,06 $** |
| Con una foto de referencia | +~1600 de entrada | **+0,01 $** |

- Como solo son parámetros, sirve un esfuerzo bajo o medio. Al terminar el diseño de calidad se medirá; no se cambia el modelo sin el sí
  de Mathias.

## Fases propuestas (cada una con pruebas)

1. Cuerpo, cara, piel y pelo; guardar con versiones; Personajes en el panel.
2. Rig, las 5 animaciones y exportar GLB, probado al importar en Godot (la prueba se puede automatizar sin pantalla).
3. Ropa como Piezas, con proxy y pesos.
4. Ponerlos en los mapas y Caminar en tercera persona.
5. Herramientas de la IA, biblioteca Base con unos 6 personajes de ejemplo y Comunidad.
