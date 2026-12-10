# Problemas de la exportación a Unity del editor de mapas (Map Creator)

Paquete revisado: `fps_nivel_3_castillo_del_rey_lic_2026-12-09_2037.unitypackage`

Contenido del paquete:
- `FPS_Nivel_3_castillo_del_Rey_Liche.fbx` (13 MB, 541 objetos, 9974 piezas)
- `mapcreator.json` (343 materiales y datos de cada objeto)
- `MapCreatorImportador.cs` y `MapCreatorDatos.cs`

En el editor web el mapa se ve bien, pero en Unity muchas cosas llegan distintas. Abajo está cada problema: qué se ve en Unity, la causa que encontré en el paquete y cómo arreglarlo en el exportador. Van ordenados de más grave a menos.

---

## 1. No se exporta ninguna textura (todo se ve liso o blanco)

**Qué se ve:** paredes, pisos, muebles y modelos tienen un solo color plano. Muchos se ven blancos.

**Causa:**
- En `mapcreator.json` los 343 materiales tienen `"textura": ""` y `"normal": ""`.
- El FBX no trae texturas incrustadas: no hay nodos `Video`/`Content` ni nombres `.png`/`.jpg` adentro.
- El paquete no incluye ningún archivo de imagen.

**Cómo arreglarlo:**
- Copiar al paquete las texturas que usa cada material (PNG o JPG) y poner su ruta en `materiales[].textura` (y `normal` si hay normal map).
- Otra opción: exportar el FBX con *embed media*.
- Comprobar que las UV del FBX correspondan a cómo se ve la textura en la web: si el editor usa repetición (tiling), exportar también la escala/offset, o hornear las UV ya escaladas.

## 2. Los modelos de la biblioteca (`modelo:as-...`) llegan como cajas

**Qué se ve:** varios modelos aparecen como un bloque macizo del tamaño del objeto, de 12 triángulos.

**Gravedad:** algunos tapan el paso.
- El **Arco de entrada al cementerio** es una pared de 8,4 × 6,9 m justo delante de donde aparece el jugador.
- Los **3 arcos del balcón del Gran Salón** son macizos.
- El **antepecho del balcón de proclamas** es una caja de 3,6 m de alto que encierra el balcón: el cofre secreto y el hechicero quedan adentro.

**Tipos que llegaron como caja** (id del asset → cuántos):

| Asset | Qué es | Cantidad |
|---|---|---|
| `as-04e38eb7cd1f` | Arcos (cementerio, establos, balcón del Gran Salón) | 5 |
| `as-7752b36c33cc` | Torres (portones, murallas, fachada, torres del trono) | 16 |
| `as-52cd63ebd059` | Almenas de la muralla | 40 |
| `as-9e612e541db4` | Tumbas | ~40 |
| `as-77ddb35c06bf` | Postes / antorchas | 10 |
| `as-0d5be64e2db7` | Armaduras decorativas | 12 |
| `as-5312f3a819fa` | Estandartes | 12 |
| `as-9d9f8a8ce125` | Mesas | 4 |
| `as-1de2579d8ef0` | Bancos | 7 |
| `as-b24387c1a2a5` | Antepecho gótico del balcón | 1 |
| `as-64f60668426d` | Cerchas del techo del Gran Salón | 4 |
| `as-19bad1da792d` | Pozos | 2 |
| `as-a80f9d4a4bb1` | Altar | 1 |
| `as-bb51986543fc`, `as-30ce84afe8b4`, `as-b9a2ff865eed`, `as-eabc57386b44`, `as-91290a89799b` | Tapices, urnas, alfombras, frente de galería | varios |

Otros modelos sí llegaron con su malla real: enemigos, cofres, braseros, llaves, torretas, corona y trono.

**Cómo arreglarlo:**
- Exportar la malla real de cada asset de la biblioteca. Si el asset está en GLB/GLTF en el editor, convertirlo e incluirlo en el FBX como los demás.
- Si un asset no se puede exportar, **avisar al exportar** (lista de assets que salieron como caja) en vez de meter una caja en silencio.
- Como mínimo, que los arcos y aberturas no se exporten como volumen macizo.

## 3. Materiales blancos (`oo_ffffff`)

**Qué se ve:** todos los modelos del punto 2 usan `oo_ffffff`, que es blanco puro. Seguramente en la web tenían textura (punto 1) y el color base blanco solo la tiñe.

**Cómo arreglarlo:** se resuelve con el punto 1. Si no hay textura, exportar como color el color promedio de la textura y no blanco.

## 4. Colores del terreno en los vértices, con un material sin color

**Qué se ve:** el terreno sale blanco.

**Causa:**
- El color del terreno (césped, tierra, roca…) va en los **colores de vértice** de la malla `Terreno` (5103 vértices con color).
- Su material, `Material_342`, **no está en el JSON** y es blanco.
- El material estándar de Unity (URP Lit) ignora los colores de vértice, y el importador incluido (`MapCreatorImportador.cs`) tampoco los usa.

**Cómo arreglarlo:** cualquiera de estas opciones.
- Hornear los colores del terreno en una textura (el terreno es una grilla regular de 68 × 75 con paso 2: una imagen chica alcanza) y exportarla como `textura` del material del terreno.
- O agregar al JSON el material del terreno con un campo como `"colorDeVertices": true`, y que el importador use un shader que los muestre.

## 5. Colores de vértice basura en los modelos

**Qué se ve:** si se usa un shader con colores de vértice, los modelos (enemigos, braseros, antorchas…) salen casi negros.

**Causa:** 2134 piezas de modelos traen colores de vértice ≈ (0,03; 0,03; 0,03) con alfa 0,01, que no corresponden a nada. Su color real está en el material, por ejemplo la llama de la antorcha `ff7a1f`.

**Cómo arreglarlo:** no exportar colores de vértice en los modelos que no los usan, o exportarlos en blanco (1, 1, 1, 1).

## 6. El mapa queda espejado en X

**Qué se ve:** lo que en el editor está al este, en Unity queda al oeste. Las coordenadas guardadas en el JSON (`oo_doc.datos.x`) no coinciden con la posición en Unity: x de Unity = −x del editor.

**Causa:** el editor web (three.js) usa coordenadas de mano derecha y Unity de mano izquierda. Al importar el FBX, Unity invierte X, pero el JSON queda con las coordenadas originales.

**Cómo arreglarlo:** exportar las coordenadas del JSON ya convertidas al sistema de Unity (x → −x, y girar los ángulos `giroY` en consecuencia). Si se prefiere no tocarlas, al menos indicar en el JSON el sistema usado, por ejemplo `"ejes": "derecha_y_arriba"`.

## 7. Los modelos de enemigos traen una barra de vida dibujada en la malla

**Qué se ve:** cada zombi, esqueleto, caballero y el jefe tiene una barra de vida modelada encima de la cabeza (`Zombi_con_barra_de_vida`, `Caballero_no_muerto_con_barra_de_vida`…). En el juego la barra es otra (de verdad, que baja), así que hay que borrar esas piezas a mano.

**Cómo arreglarlo:** exportar la barra como una pieza aparte con un nombre fijo (por ejemplo `BarraVida`), o no exportarla. Es un adorno del editor, no del juego.

## 8. Objetos importantes en laderas imposibles de subir

**Qué se ve:** cosas que no se pueden alcanzar caminando.
- **LLAVE 3** (jardín de huesos): está sobre una pendiente de unos 48°, 3,5 m por encima de cualquier lugar caminable.
- **Cofre del patio trasero oeste**: a 12 m de altura, sobre una pendiente de unos 60°.
- **Cofre del jardín de huesos** y **cofre del patio de entrenamiento**: en pendientes muy empinadas.

La LLAVE 3 es obligatoria, así que el nivel no se podía terminar.

**Cómo arreglarlo en el editor:**
- Validar al poner objetos de juego (llaves, cofres, enemigos) que el suelo tenga una pendiente caminable (≤ 40–45°) y que se pueda llegar desde el inicio.
- Al poner un objeto sobre el terreno, apoyarlo en el punto plano más cercano o avisar.

## 9. Escaleras: huecos y uniones que no encajan

- **Escalera de la Capilla (galería → altar):** entre el borde de la galería alta y el último peldaño queda un **hueco de 35–40 cm**. El jugador lo cruza, pero los enemigos y la navegación no.
- **Escalera de caracol secreta:** el final de arriba no empalma bien con la galería de los heraldos. No se pudo confirmar que el jugador salga arriba.
- **Escalera de la Armería (metálica, sin contrahuella):** los peldaños son chapas de 3 cm y el pasamanos sobresale sobre el primer peldaño. Funciona, pero es fácil engancharse.

En el editor web se camina con otra física. En Unity, cada peldaño es un escalón físico de 18 cm, y con un personaje con Rigidbody eso se traba.

**Cómo arreglarlo:**
- Que la escalera llegue exactamente al borde del piso de destino (mismo nivel, sin separación).
- Exportar por cada escalera una **rampa de colisión invisible**, una malla aparte llamada por ejemplo `Escalera_Colision`, que siga la línea de los peldaños. En Unity se usa la rampa para caminar y los peldaños solo se ven. Es lo que hacen casi todos los juegos.

## 10. Una puerta "abierta" se exporta cerrada

**Qué se ve:** "Balcón → Galería de la Capilla (abierta)" tiene la misma hoja cerrada que las puertas con llave. También tienen hoja cerrada la galería secreta y la pared falsa, sin ningún dato de cómo se abren (`"auto":"no"`).

**Cómo arreglarlo:** si la puerta está abierta, exportarla con la hoja abierta o sin hoja. Y agregar al JSON cómo se abre: `"apertura": "llave" | "tecla" | "abierta" | "evento"`.

## 11. La lógica del juego viene solo en el nombre del objeto

**Qué se ve:** vida, rol, qué llave abre qué puerta, quién guarda qué llave y cuándo se suelta un prisionero, todo está escrito en el nombre visible.

Ejemplos:
- `"E2 Caballero – patrulla: patio O ↔ E – vida 250"`
- `"Capilla → Mazmorra (necesita LLAVE 7)"`
- `"R5 Prisionero zombi (celda 1, se libera al tomar LLAVE 8) – vida 120"`

Para usarlo en Unity hay que leer el texto con patrones (`vida (\d+)`, `necesita LLAVE (\d+)`…), lo que es frágil. Además, los nombres de los nodos del FBX se cortan: `R5_Prisionero_zombi_celda_1_se_libera_al_tomar_LLAVE_8_vida__fp988` perdió la vida.

**Cómo arreglarlo:** agregar en `datos` campos estructurados. Por ejemplo:

```json
{"rol": "enemigo", "clase": "caballero", "vida": 250, "comportamiento": "patrulla", "ruta": [[-18,-49],[18,-49]]}
{"rol": "llave", "id": 7}
{"rol": "puerta", "requiere_llave": 7, "apertura": "llave"}
{"rol": "enemigo", "clase": "zombi", "vida": 120, "activa_con": {"llave": 8}}
{"rol": "jefe", "vida": 2000, "invoca": ["...ids..."]}
{"rol": "inicio"} / {"rol": "objetivo_final"}
```

Además: 147 objetos no tienen nombre legible.

## 12. Faltan datos que el juego necesita

- **Luces:** hay 31 braseros y 34 materiales emisivos, pero no se exporta ninguna luz (ni posición, ni color, ni alcance). En la web se ven iluminados; en Unity hay que inventarlas.
- **Portal de salida:** la corona dice "activa el portal de salida", pero en el mapa no hay ningún objeto portal.
- **Ambiente:** no se exportan la hora del día, la niebla, el cielo ni la luz ambiente. Con la luz por defecto, como el castillo está en un valle rodeado de colinas de 40 m, una luna baja lo deja todo en sombra.

**Cómo arreglarlo:** exportar luces (`"luces": [{tipo, pos, color, intensidad, alcance}]`), un bloque `"ambiente"` (sol o luna: dirección e intensidad; color ambiente; niebla; cielo) y marcar el objeto que es el portal o el final.

## 13. El importador incluido (`MapCreatorImportador.cs`) genera de más

Al importarlo tal cual:
- Crea **un prefab por cada objeto** (unos 500) en `Prefabs/Objetos/`.
- Agrega `MeshCollider` a **todas** las mallas, incluida la vegetación y adornos chicos.
- Usa el shader por defecto del proyecto sin soporte de colores de vértice (punto 4).
- Crea una escena aparte.

**Sugerencias:**
- Que crear prefabs por objeto sea opcional.
- Colisión solo en lo que se camina o choca (suelo, muros, escaleras), o mallas de colisión simplificadas.
- Material especial para el terreno.
- Un "modo juego" que deje los datos estructurados del punto 11 en un componente con campos, no en un JSON de texto.

---

## Lista corta para el exportador

1. [ ] Exportar texturas (y UV/tiling) de todos los materiales.
2. [ ] Exportar la malla real de los assets de la biblioteca, nunca una caja en silencio. Avisar si falla.
3. [ ] Terreno: textura horneada o material con colores de vértice.
4. [ ] No exportar colores de vértice basura en los modelos.
5. [ ] Coordenadas del JSON en el sistema de Unity (x → −x) o indicar el sistema.
6. [ ] Barra de vida de los enemigos como pieza aparte o fuera.
7. [ ] Validar que llaves, cofres y enemigos estén en suelo caminable y alcanzable.
8. [ ] Escaleras que lleguen al piso sin huecos, más una rampa de colisión por escalera.
9. [ ] Puertas: estado (abierta/cerrada) y forma de apertura en datos.
10. [ ] Datos de juego estructurados (rol, vida, llave, comportamiento, activadores), no solo en el nombre. Nombres de nodos sin cortar.
11. [ ] Exportar luces, ambiente y el objeto final o portal.
12. [ ] Importador más liviano (prefabs opcionales, colisiones selectivas).

## Cómo lo resolví en el juego mientras tanto

Lo hace `Assets/Editor/CrearNivel3.cs`:
- Materiales URP desde el JSON.
- Material de colores de vértice solo para el terreno.
- Arcos y antepecho rehechos con bloques.
- Barras dibujadas borradas.
- Llaves y cofres de las laderas bajados al punto caminable más cercano.
- Ayuda para subir escalones en el jugador.
- Luces puestas a mano en braseros y salas.
- La corona funciona como final.

Las texturas (punto 1) y los modelos-caja (punto 2) no se pueden arreglar del lado de Unity, porque la información no viene en el paquete.
