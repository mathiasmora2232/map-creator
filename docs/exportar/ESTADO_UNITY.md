# Estado de los problemas de la exportación a Unity

Informe original: [INFORME_UNITY_2026-12-09.md](INFORME_UNITY_2026-12-09.md) (paquete del 2026-12-09 20:37, castillo FPS nivel 3).

**Cómo se comprobó (2026-12-10, `main` en 8d6756e):**
- Se leyó el código: `editor/src/archivos/exportar.ts`, `glb_motor.ts`, `nucleo/src/{gltf,fbx,unitypackage}.rs` y `nucleo/src/unity/*.cs`.
- Se hizo una exportación real con `node editor/pruebas/prueba_exportar_unity.mjs <url>`. La escena lleva:
  - dos assets de la biblioteca hechos con piezas (un arco con textura de piedra y un «Zombi con barra de vida»);
  - terreno generado;
  - paredes con una puerta medieval y una escalera.
- Después de 2026-12-09 20:09 nadie tocó el exportador, así que en `main` pasaba lo mismo que en el paquete del informe.

En la columna «Hoy en main», «Sigue» quiere decir que el problema estaba en `main` antes de esta rama. La columna «Arreglo» dice qué cambia en la rama `exportar-unity`.

| # | Problema | Hoy en main | Por qué | Arreglo (rama `exportar-unity`) |
|---|---|---|---|---|
| 1 | No se exporta ninguna textura | **Parcial** | Las texturas de los assets hechos con piezas sí salen (la prueba sacó `piedra`). Los materiales del catálogo que el editor pone solo en la vista (`materialAuto`: piedra, madera, adoquín… en paredes, pisos y escaleras) se exportan como color liso `oo_xxxxxx`. Los materiales propios con textura sí salían. | Las paredes, pisos y piezas con material del catálogo exportan su textura y su escala UV. El manifiesto lleva `escala_uv`. |
| 2 | Modelos de la biblioteca como cajas | **Sigue** | Si el GLB del asset no terminó de cargar (estado `cargando` o `error`), `objetoNuevo` cae al caso general y pone **la caja invisible de colocación como malla maciza**, sin avisar. Con los modelos ya cargados salen bien (la prueba lo confirma). | Antes de exportar se espera a que carguen todos los assets del mapa. Los que fallan **no** salen como caja: queda un nodo vacío `<nombre>_FALTA_MODELO` y la pista avisa con la lista. |
| 3 | Materiales blancos `oo_ffffff` | **Sigue** | Era consecuencia de 2: la caja de colocación es blanca. | Se va con 2. Los modelos con textura usan además el color medio del tinte. |
| 4 | Terreno blanco (colores de vértice, material sin nombre) | **Sigue** | El material del terreno no tiene nombre (sale `Material_N`) y su color va solo en `COLOR_0`. | En Rust (`nucleo/src/terreno.rs`) los colores del terreno se hornean en una textura PNG de la grilla. El material pasa a llamarse `Terreno` y se marca `colorDeVertices` en el manifiesto. |
| 5 | Colores de vértice basura (≈0,03 y alfa 0,01) | **Sigue** | Fallo del `GLTFExporter` de three r147: escribe los colores `uint8` normalizados con 0 y 1 en vez de 0 y 255 (comprobado en el GLB de la prueba: `min` dice 0,698, pero los bytes son `1,1,1,1`). Así 1/255 llega como «negro con alfa 0». | En el editor, los colores se pasan a float antes de exportar. Rust descarta además los colores de vértice que vienen rotos (alfa casi 0 en todos), con prueba. |
| 6 | Mapa espejado en X frente al JSON | **Sigue** | El FBX es de mano derecha y Unity invierte X. El manifiesto deja `datos.x` del editor sin decir nada. | El manifiesto lleva `ejes` y, por objeto, `posicion` y `giroY` ya en ejes de Unity (x → −x, giro → −giro). |
| 7 | Barra de vida dibujada en los enemigos | **Sigue** | `modelos.py` junta las piezas por material, así que la barra queda fundida en la malla. | Las piezas que se llaman «barra de vida» (o *health bar*) van en un nodo propio `BarraVida`. El importador de Unity lo deja apagado. Los assets que ya existen hay que regenerarlos (abrir y guardar en el creador). |
| 8 | Objetos de juego en laderas imposibles | **Sigue** | Nada mira la pendiente del suelo bajo llaves, cofres o enemigos. | Al exportar se avisa de los objetos con rol de juego sobre una pendiente de más de 40°. No se mueven solos: eso es del editor y queda pedido. |
| 9 | Escaleras: huecos y sin rampa de colisión | **Parcial** | El revisor de la obra ya avisa los huecos de 3 a 60 cm entre escalera y piso (`Clase::Hueco`). No hay rampa. | Cada escalera v2 exporta `Escalera_Colision`, una rampa invisible que sigue la línea de los peldaños. El importador le pone `MeshCollider`, sin dibujarla. |
| 10 | Puerta «abierta» exportada cerrada, sin datos de apertura | **Sigue** | La hoja sale con `datos.apertura`, que vale 0 si nadie la abrió. «(abierta)» solo aparece en el nombre. | `juego.apertura` (`abierta`, `llave`, `tecla`, `auto` o `evento`) y `juego.abierta`. Si está abierta, la hoja sale abierta. |
| 11 | Lógica del juego solo en el nombre; nombres cortados | **Sigue** | `limpio()` corta el nombre del nodo a 60 caracteres. No hay campos de juego. | El nombre completo va en `oo_nombre` y el corte sube a 120. Rust (`nucleo/src/juego.rs`) saca del nombre y de los comportamientos un bloque `juego` con campos (rol, clase, vida, comportamiento, llave, requiere_llave, activa_con_llave, apertura, abierta). En Unity queda en `MapCreatorDatos` como campos. |
| 12 | Faltan luces, ambiente y portal | **Sigue** | Rust no leía `KHR_lights_punctual`, así que las luces del GLB se perdían en FBX y unitypackage. No se exportaba el ambiente. | Rust lee las luces y las pasa al manifiesto (`luces`). Los materiales emisivos de los objetos con nombre de brasero, antorcha o fuego dan además una luz puntual. Va un bloque `ambiente` (hora, sol o luna con dirección e intensidad, color ambiente, niebla y cielo). El rol `objetivo_final`/`portal` sale de los nombres («corona», «portal», «salida»). El importador crea las luces y ajusta el ambiente. |
| 13 | Importador pesado | **Sigue** | Un prefab por objeto (hasta 500), `MeshCollider` en todo, shader por defecto y escena aparte. | Prefabs por objeto opcionales (apagados por defecto). Colisión solo en suelos, muros, escaleras y objetos grandes, nunca en vegetación ni en adornos chicos. Material con colores de vértice para el terreno. La escena se crea solo si se pide. |

## Resultado en la rama `exportar-unity`

Todo lo de la columna «Arreglo» está hecho. `node editor/pruebas/prueba_exportar_unity.mjs <url>` lo comprueba en una exportación
real: 32 comprobaciones sobre el `.glb` y el `.unitypackage`, todas bien. Las pruebas de Rust (`cargo test` en `nucleo/`) cubren:
- `png`: escribir y volver a leer;
- `terreno`: horneado, material compartido y pendiente;
- `juego`: los nombres del informe, que no invente roles y la prioridad de `props.juego`;
- `gltf`: luces y colores rotos;
- `unitypackage`: el manifiesto entero con terreno en ladera, llave, brasero, escalera con rampa, luz y ambiente; además, una llave en llano no avisa;
- `lib`: el FBX quita la pieza de colisión y el paquete de Unity la deja.

Lo que queda a medias, a propósito:
- **2:** con el mapa del castillo no se pudo reproducir la causa exacta (aquí los modelos sí cargan). El arreglo cubre los dos casos posibles, modelo que tarda y modelo que falla, y nunca deja una caja. Si vuelve a pasar, la pista y el manifiesto dicen cuáles faltaron.
- **7:** solo los modelos nuevos o vueltos a guardar llevan `BarraVida` aparte. Los que ya existen tienen la barra fundida en la malla hasta que se abran y se guarden en el creador.
- **8:** solo se avisa, en la consola de Unity y en `avisos` del manifiesto; no se mueve nada. Falta en el editor: avisar al colocar y comprobar que se puede llegar desde el inicio.
- **9:** el hueco entre escalera y piso ya lo avisa el revisor de la obra. La rampa cubre las escaleras v2; las viejas (sin `v`) no la llevan.
- **12:** el portal o final sale del nombre («corona», «portal», «salida»). Para marcarlo a mano se usa `props.juego.rol`.
- **13:** el importador en C# no se pudo compilar aquí (no hay Unity). Se revisó a mano y solo usa API de Unity 2021 o más nuevo.

## Tercera exportación (informe del 2026-12-10, rama `exportar-unity-2`)

| Problema | Arreglo |
|---|---|
| La barra de vida seguía fundida en los 109 enemigos «…_con_barra_de_vida» (sin nodo `BarraVida`) | Al exportar, `nucleo/src/barra.rs` la separa aunque el modelo sea viejo: por el nombre del modelo y por la forma (placas finas en lo alto que flotan sobre todo lo demás; una cresta de casco no cuenta). Los modelos nuevos la separan aunque sus piezas no se llamen «barra» (`trozos_de_barra`). Al arrancar, el servidor arregla los GLB guardados y las copias de los proyectos (`separar_barras_guardadas`), sin tocar las versiones publicadas. |
| El FBX se importaba espejado en X | El FBX del paquete va girado 180° en Y (`girar_para_unity`: nodos, vértices, normales, pieles y animaciones). En Unity: x = x del editor, z = −z del editor, sin espejo. El manifiesto usa los mismos ejes (prueba con la LLAVE 1). **Si un script propio usaba x invertida, hay que cambiarlo.** FBX y OBJ sueltos no cambian. |
| Objetos de juego en laderas | Aviso al colocar (MCP y editor), herramienta `bajar_a_caminable` y botón «Bajar al punto caminable más cercano» en la pestaña Juego. |
| Hueco de 13 cm en la escalera de la Capilla | El solucionador (`llegada`) la recoloca hasta el borde del piso y a su nivel: al crearla en el editor, con `construir` y en `revisar_mapa` (las de la IA). El revisor de la obra la marca con «Arreglar». |
| Candelabro delante de la Puerta 7 (paso de 45 cm) | Aviso «paso estrecho» (< 80 cm) en el revisor de la obra y en `revisar_mapa`, y en `avisos` del manifiesto de Unity. |

Pendiente: los modelos reales del castillo solo están en producción; se probó con réplicas (mismo generador, piezas «fondo»/«relleno»). El importador en C# sigue sin compilarse aquí.
