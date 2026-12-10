# Herramientas del MCP

Lo genera `api/pruebas/gen_herramientas_md.py` a partir de las herramientas registradas (`tools/list`), así que la frase de cada una es la
misma que ve Claude. Un ejemplo por herramienta. Conceptos comunes en [docs/MCP.md](../MCP.md) y el porqué en [catalogo.md](catalogo.md).

- **mapa** = id del mapa (lo que devuelven `listar_mapas` y `crear_mapa`); **submapa** = un mapa interno, casi nunca hace falta.
- Metros y grados. X hacia el este, Z hacia el sur, Y es la altura.
- **Todas las que escriben aceptan `dry_run`**. Las de objetos del mapa devuelven `cambiaria` (cuántos se crean, cambian o borran, y los ids) sin
  guardar nada; las demás (mapas, assets, personajes, juegos, versiones) solo comprueban permisos y acceso, y lo dicen.
- Las que cambian objetos aceptan `si_version` (`{id: v}` de `listar_objetos`/`ver_objeto`): si alguien tocó el objeto, conflicto y nada cambia.
- Cada llamada que escribe en un mapa es **un lote** del historial: viene en `lote` y se deshace con `deshacer` o desde Historial del editor.
- Lo borrado va a la papelera (`restaurar_papelera`). Solo `publicar_assets` (y `editar_asset(publicar=true)`) publica, y solo con el
  permiso «Publicar» del token, que la persona activa en Cuenta → Conexiones (viene apagado). Pruébalo antes con `dry_run`.

Escritura: ✏️ · Solo lectura: 👁️

## Cuenta

### `quien_soy` 👁️

Quién eres en Map Creator: nombre, correo, si eres administrador, tu rol y tu nivel en cada sección (ninguno, ver, editar, publicar).

Parámetros: ninguno.

```json
{}
```

## Mapas

### `listar_mapas` 👁️

Tus mapas y los compartidos contigo (id, nombre, rol, mapa interno, juego, última edición), del más reciente al más viejo.

Parámetros: texto, papelera, compartidos, juego, limite, cursor.

```json
{"texto": "castillo", "limite": 20}
```

### `crear_mapa` ✏️

Crea un mapa.

Parámetros: **nombre**, plantilla, ancho, largo, terreno, relieve, rio, vegetacion, humedad, nieve, semilla, dry_run.

```json
{"nombre": "Plaza", "ancho": 80, "largo": 60, "relieve": "colinas"}
```

### `ver_mapa` 👁️

Detalle de un mapa: límites del suelo base (si es en blanco), qué hay por tipo, capas, grupos, terreno, juego, submapas, modelos importados, versiones y el enlace al editor.

Parámetros: **mapa**, submapa, detalle.

```json
{"mapa": "<id del mapa>", "detalle": "completo"}
```

### `editar_mapa` ✏️

Cambia el nombre, la descripción o el tamaño del suelo base (ancho y largo en metros, solo en mapas en blanco) de un mapa.

Parámetros: **mapa**, nombre, descripcion, ancho, largo, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "nombre": "Plaza mayor", "ancho": 120}
```

### `duplicar_mapa` ✏️

Hace una copia completa de un mapa (objetos, terreno y archivos) y devuelve la nueva.

Parámetros: **mapa**, dry_run.

```json
{"mapa": "<id del mapa>"}
```

### `borrar_mapa` ✏️

Manda un mapa tuyo a la papelera (se recupera con restaurar_papelera).

Parámetros: **mapa**, dry_run.

```json
{"mapa": "<id del mapa>"}
```

### `restaurar_papelera` ✏️

Saca cosas de la papelera.

Parámetros: mapa, objetos, lote, asset, listar, dry_run.

```json
{"mapa": "<id del mapa>", "lote": 412}
```

### `listar_plantillas` 👁️

Plantillas de mapa (las del sistema, las tuyas y las publicadas por otras personas) para crear_mapa(plantilla=<id>).

Parámetros: texto, limite, cursor.

```json
{"texto": "casa"}
```

### `guardar_plantilla` ✏️

Guarda un mapa como plantilla privada en tu biblioteca de mapas (Lo mío).

Parámetros: **mapa**, **nombre**, descripcion, dry_run.

```json
{"mapa": "<id del mapa>", "nombre": "Casa base"}
```

## Leer y medir

### `buscar_catalogo` 👁️

Busca en el catálogo de objetos (muebles, vehículos, señalización, vegetación, estructuras…).

Parámetros: texto, categoria, limite.

```json
{"texto": "banca", "limite": 5}
```

### `listar_objetos` 👁️

Lista los objetos añadidos al mapa (no las piezas del mapa base): id, tipo, nombre, posición, giro, tamaño, capa, pieza y versión v (para si_version).

Parámetros: **mapa**, tipo, capa, grupo, pieza, x, z, radio, limite, cursor, submapa.

```json
{"mapa": "<id del mapa>", "tipo": "muro", "x": 0, "z": 0, "radio": 15}
```

### `ver_objeto` 👁️

Todo de unos objetos (por id, hasta 50): tipo, nombre, capa, datos tal cual, huella en planta y alturas (y0, y1) en metros del mundo, vértices en el mundo si es un polígono (suelo, techo, plataforma), propiedades, versión v, enlace a su pieza y si esa copia tiene cambios locales.

Parámetros: **mapa**, **ids**, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-abc1"]}
```

### `medir_objetos` 👁️

Medidas exactas de objetos (por id): tamaño propio, caja que ocupan ya girados y escalados, esquinas en planta, altura del suelo debajo, en qué apoyan y a cuánto quedan de ese apoyo.

Parámetros: **mapa**, **ids**, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-abc1", "n-mapa-abc2"]}
```

### `medir_distancias` 👁️

Distancias exactas entre objetos, de centro a centro y de borde a borde (en planta y en 3D), y cuánto se meten si se tocan.

Parámetros: **mapa**, pares, cerca_de, limite, submapa.

```json
{"mapa": "<id del mapa>", "pares": [["n-mapa-abc1", "n-mapa-abc2"]]}
```

### `altura_terreno` 👁️

Altura exacta del terreno (y pendiente, y si está bajo el agua o fuera del mapa) en puntos [[x, z], …].

Parámetros: **mapa**, **puntos**, submapa.

```json
{"mapa": "<id del mapa>", "puntos": [[0, 0], [10, -5]]}
```

### `buscar_espacio_libre` 👁️

Sitios libres para un objeto de ancho × fondo (m) lo más cerca posible de (x, z): sin chocar con nada, dentro del mapa, fuera del agua y sin mucha cuesta.

Parámetros: **mapa**, **ancho**, **fondo**, x, z, radio, margen, giro, alto, cuantos, submapa.

```json
{"mapa": "<id del mapa>", "ancho": 4, "fondo": 2, "x": 0, "z": 0, "radio": 20}
```

### `analizar_mapa` 👁️

Datos para proponer mejoras de un mapa: qué hay por tipo, problemas de colocación, luces, vegetación, puertas y ventanas, zonas vacías y tamaño.

Parámetros: **mapa**, submapa.

```json
{"mapa": "<id del mapa>"}
```

### `revisar_mapa` ✏️

Revisa el mapa: objetos que flotan o están hundidos, que se meten unos en otros, fuera del mapa o con un tamaño irreal.

Parámetros: **mapa**, ids, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "dry_run": false}
```

### `marcar_intencional` ✏️

Marca avisos de revisar_mapa como intencionales (no vuelven a salir; se guarda en el objeto y se deshace con deshacer) o, con desmarcar=true, los vuelve a mostrar.

Parámetros: **mapa**, **avisos**, desmarcar, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "avisos": [{"clase": "se_meten", "id": "n-mapa-abc1", "con": "n-mapa-abc2"}]}
```

### `bajar_a_caminable` ✏️

Baja al punto caminable más cercano los objetos de juego (llaves, cofres, enemigos, jefes, objetivos, utilizables) que están en una ladera de más de 40° del terreno, donde no se llega caminando.

Parámetros: **mapa**, ids, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-llave3"], "dry_run": true}
```

### `renderizar_mapa` 👁️

Imagen PNG del mapa visto desde arriba (norte arriba, este a la derecha): terreno, suelo base, huella de cada objeto coloreada por su altura y etiquetas de lo grande.

Parámetros: **mapa**, x, z, radio, px, etiquetas, capas_ocultas, submapa.

```json
{"mapa": "<id del mapa>", "x": 0, "z": 0, "radio": 25, "px": 900}
```

## Escribir objetos

### `colocar_asset` ✏️

Coloca cosas en el mapa (hasta 500), cada una con UNO de: tipo (id de buscar_catalogo o 'modelo:<id>' de un modelo ya importado), asset (id de listar_assets clase modelo: se añade al mapa si hace falta) o pieza (id de listar_assets clase pieza: sus objetos quedan enlazados a ella).

Parámetros: **mapa**, **objetos**, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "objetos": [{"tipo": "banca", "x": 3, "z": 2, "giro": 90}, {"pieza": "<id de pieza>", "x": 10, "z": 0}]}
```

### `crear_objeto` ✏️

Crea un objeto de forma libre.

Parámetros: **mapa**, **tipo**, puntos, forma, x, z, ancho, fondo, lados, puntas, interno, radio, segmentos, y, grosor, color, material, nombre, capa, x1, z1, x2, z2, alto, tipo_pared, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "tipo": "plataforma", "forma": "estrella", "x": 0, "z": 0, "ancho": 6, "fondo": 6, "puntas": 5}
```

### `construir` ✏️

Construye lo compuesto, cada cosa editable por separado.

Parámetros: **mapa**, paredes, pisos, techos, escaleras, puertas, trampillas, balcones, ventanas, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "paredes": [{"x1": 0, "z1": 0, "x2": 6, "z2": 0}, {"x1": 6, "z1": 0, "x2": 6, "z2": 4}], "pisos": [{"x": 3, "z": 2, "ancho": 6, "fondo": 4}]}
```

### `editar_objetos` ✏️

Cambia objetos en lote, todo o nada.

Parámetros: **mapa**, **cambios**, dry_run, si_version, submapa.

```json
{"mapa": "<id del mapa>", "cambios": [{"id": "n-mapa-abc1", "tamano": {"x": "+20"}, "ancla": "min"}], "si_version": {"n-mapa-abc1": "95e1ba0b"}}
```

### `editar_vertices` ✏️

Edita los vértices de cualquier objeto, todo o nada.

Parámetros: **mapa**, **cambios**, dry_run, si_version, submapa.

```json
{"mapa": "<id del mapa>", "cambios": [{"id": "n-mapa-abc1", "accion": "insertar", "arista": 0, "t": 0.5}, {"id": "n-mapa-abc2", "accion": "deformar", "esquina": 7, "y": "+1"}]}
```

### `alinear_objetos` ✏️

Alinea objetos con precisión.

Parámetros: **mapa**, **ids**, **eje**, modo, separacion, referencia, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["a", "b", "c"], "eje": "x", "modo": "repartir", "separacion": 2}
```

### `duplicar_objetos` ✏️

Duplica objetos: copias (1–50) desplazadas dx, dz metros cada una respecto a la anterior.

Parámetros: **mapa**, **ids**, dx, dz, copias, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-abc1"], "dx": 3, "copias": 4}
```

### `borrar_objetos` ✏️

Borra objetos añadidos por id (no toca el mapa base); las puertas y ventanas de una pared borrada se van con ella.

Parámetros: **mapa**, **ids**, dry_run, si_version, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-abc1"], "dry_run": true}
```

### `agrupar` ✏️

Agrupa objetos (se mueven y seleccionan juntos en el editor).

Parámetros: **mapa**, **ids**, nombre, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "ids": ["a", "b"], "nombre": "Kiosco"}
```

### `desagrupar` ✏️

Deshace un grupo (los objetos se quedan donde están).

Parámetros: **mapa**, **grupo**, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "grupo": "grp-mapa-xyz0"}
```

### `crear_capa` ✏️

Crea una capa del mapa: nombre, color (#rrggbb), visible, bloqueada, orden.

Parámetros: **mapa**, **nombre**, color, visible, bloqueada, orden, dry_run.

```json
{"mapa": "<id del mapa>", "nombre": "Mobiliario", "color": "#aa3300"}
```

### `editar_capa` ✏️

Cambia una capa (id o nombre): nombre (los objetos la siguen), color, visible, bloqueada, orden.

Parámetros: **mapa**, **capa**, nombre, color, visible, bloqueada, orden, dry_run.

```json
{"mapa": "<id del mapa>", "capa": "Mobiliario", "bloqueada": true}
```

### `borrar_capa` ✏️

Borra una capa; sus objetos pasan a destino (otra capa) o a «General».

Parámetros: **mapa**, **capa**, destino, dry_run.

```json
{"mapa": "<id del mapa>", "capa": "Mobiliario", "destino": "General"}
```

### `ordenar_mapa` ✏️

Ordena un mapa en capas y grupos: cada objeto a la capa de su tipo (Murallas: muros, torres, suelos, techos, puertas, ventanas y escaleras; Interiores: lo que está dentro de un edificio; Decoración; Luces; Terreno: vegetación, rocas, caminos y agua; crea las que falten) y agrupa cada torre o edificio con sus piezas y lo de dentro, y cada tramo de muralla con sus puertas.

Parámetros: **mapa**, forzar, agrupar, ids, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "dry_run": true}
```

### `generar_terreno` ✏️

Pide terreno procedural alrededor del mapa: estilo 'llanura'|'colinas'|'montanas'|'valle'|'isla'|'dunas' y opcionales semilla, margen (m), altura (m), escala (m), rugosidad (0-1), erosion (0-1), nivelAgua (m, negativo), humedad (-1 a 1), nieve (m), densidad (plantas/100 m²), rio, anchoRio, transicion.

Parámetros: **mapa**, **estilo**, semilla, margen, altura, escala, rugosidad, erosion, nivelAgua, humedad, nieve, densidad, rio, anchoRio, transicion, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "estilo": "montanas", "semilla": 7}
```

## Utilizables y efectos

### `crear_efectos` ✏️

Crea efectos (hasta 100): estela (trail de armas, vehículos y proyectiles), luz (puntual), foco, area (panel de techo que alumbra hacia abajo), particulas (fx.preset: fuego, humo, chispas, polvo, magia), decal (fx.imagen: mancha, grieta, quemadura, sangre, musgo, charco, simbolo, flecha), niebla (volumen local) y postpro (volumen de postprocesado: bloom, exposicion, contraste, saturacion, temperat

Parámetros: **mapa**, **efectos**, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "efectos": [{"clase": "particulas", "x": 4, "z": 2, "fx": {"preset": "fuego"}}, {"clase": "postpro", "x": 0, "z": 0, "tamano": [12, 5, 12], "fx": {"bloom": 1, "vineta": 0.3}}, {"clase": "foco", "en_objeto": "n-mapa-coche1", "p": [2.2, 0.7, 0.6], "fx": {"alcance": 30}}]}
```

### `marcar_utilizable` ✏️

Dice si unos objetos (por id, hasta 200) son utilizables con comportamiento o props (decoración estática).

Parámetros: **mapa**, **ids**, **utilizable**, dry_run, submapa.

```json
{"mapa": "<id del mapa>", "ids": ["n-mapa-abc1"], "utilizable": {"clase": "arma", "tipo": "pistola", "dano": 30, "municion": 60, "disparo": [0.25, 0.1, 0]}}
```

## Motor e historial

### `listar_operaciones` 👁️

Las operaciones del motor de edición (para aplicar_operaciones): nombre, familia, descripción y esquema de sus parámetros.

Parámetros: familia.

```json
{"familia": "transformar"}
```

### `aplicar_operaciones` ✏️

Aplica una lista de operaciones del motor (ver listar_operaciones) a los objetos de un mapa, todo o nada: si una falla no se aplica ninguna y se dice cuál y por qué.

Parámetros: **mapa**, **operaciones**, dry_run, si_version, submapa.

```json
{"mapa": "<id del mapa>", "operaciones": [{"op": "seleccionar", "nombre": "farola"}, {"op": "duplicar_circulo", "ids": "$0", "centro": [0, 0], "copias": 5}]}
```

### `deshacer` ✏️

Deshace un cambio hecho por el MCP o el asistente: el lote indicado o, sin lote, el último que no esté deshecho.

Parámetros: **mapa**, lote, dry_run.

```json
{"mapa": "<id del mapa>", "lote": 412}
```

### `guardar_version` ✏️

Guarda una versión del mapa (objetos, terreno, grupos, zonas…) para poder volver a ella con restaurar_version.

Parámetros: **mapa**, **nombre**, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "nombre": "Antes de la plaza"}
```

### `ver_historial` 👁️

Historial.

Parámetros: mapa, asset, limite, submapa.

```json
{"mapa": "<id del mapa>", "limite": 20}
```

### `restaurar_version` ✏️

Vuelve a una versión guardada.

Parámetros: **version**, mapa, asset, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "version": "<id de versión>"}
```

## Intercambio

### `exportar_mapa` 👁️

Exporta un mapa entero (documentos y archivos) en JSON «map-creator-proyecto», para copia de seguridad o para importarlo en otro servidor.

Parámetros: **mapa**, incluir_archivos.

```json
{"mapa": "<id del mapa>"}
```

### `importar_mapa` ✏️

Crea un mapa nuevo a partir de una exportación «map-creator-proyecto» (el JSON en texto).

Parámetros: **exportacion_json**, nombre, dry_run.

```json
{"exportacion_json": "<JSON de exportar_mapa>", "nombre": "Copia importada"}
```

## Assets y piezas

### `listar_assets` 👁️

Busca assets: modelos 3D de la biblioteca y piezas reutilizables (selecciones guardadas: una ventana con marco, una torre…).

Parámetros: texto, clase, de, categoria, estado, limite, cursor, uso.

```json
{"clase": "pieza", "de": "mios"}
```

### `ver_asset` 👁️

Detalle de un asset (id de listar_assets): ficha, piezas si es un modelo hecho con piezas (para cambiarlo con editar_asset), u objetos si es una pieza reutilizable, su versión y, en una pieza, en qué mapas tuyos hay copias.

Parámetros: **asset**.

```json
{"asset": "<id>"}
```

### `renderizar_asset` 👁️

Imagen PNG de un asset: la vista del modelo (los de piezas se dibujan ahora; los GLB subidos, su miniatura) o, en una pieza reutilizable, su miniatura.

Parámetros: **asset**, px.

```json
{"asset": "<id>", "px": 512}
```

### `crear_asset` ✏️

Crea un asset, siempre privado en tu catálogo (listo para los mapas).

Parámetros: **nombre**, piezas, url, glb_base64, descripcion, categoria, etiquetas, publicar, mapa, estilo, detalle, subcategoria, uso, apoyo, estilo_ficha, materiales, utilizable, dry_run.

```json
{"nombre": "Farol", "piezas": [{"forma": "cilindro", "centro": [0, 1.5, 0], "tamano": [0.12, 3, 0.12], "color": "#333333"}, {"forma": "esfera", "centro": [0, 3.15, 0], "tamano": [0.4, 0.4, 0.4], "material": "luz"}]}
```

### `crear_asset_desde_seleccion` ✏️

Guarda como asset algo de un mapa.

Parámetros: **mapa**, **nombre**, ids, modelo, categoria, etiquetas, descripcion, dry_run.

```json
{"mapa": "<id del mapa>", "ids": ["a", "b"], "nombre": "Banca con farola"}
```

### `editar_asset` ✏️

Cambia un asset tuyo.

Parámetros: **asset**, publicar, nombre, descripcion, categoria, etiquetas, subcategoria, uso, apoyo, estilo, materiales, piezas, nota, mapa, objetos, actualizar_copias, utilizable, actualizar_publica, dry_run.

```json
{"asset": "<id de pieza>", "actualizar_copias": true}
```

### `publicar_assets` ✏️

Publica (publico=true) o despublica (false) modelos, piezas y personajes TUYOS: publicar es compartirlo con todas las personas con cuenta.

Parámetros: **ids**, publico, actualizar_publica, dry_run.

```json
{"ids": ["<id de modelo, pieza o personaje>"], "dry_run": true}
```

### `aplicar_override_a_prefab` ✏️

Lleva los cambios locales de una copia (ins o id de uno de sus objetos) a la pieza original: queda una versión nueva de la pieza (solo si es tuya).

Parámetros: **mapa**, ins, id, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "ins": "<copia>"}
```

### `revertir_instancia` ✏️

Deja una copia de una pieza (ins o id de uno de sus objetos) igual que la pieza: quita sus cambios locales.

Parámetros: **mapa**, ins, id, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "ins": "<copia>"}
```

### `desvincular_instancia` ✏️

Quita el enlace de una copia con su pieza (ins o id de uno de sus objetos): pasan a ser objetos normales.

Parámetros: **mapa**, ins, id, submapa, dry_run.

```json
{"mapa": "<id del mapa>", "id": "n-mapa-abc1"}
```

## Personajes

### `crear_personaje` ✏️

Crea un personaje (persona realista con esqueleto y animaciones) y lo guarda, privado, en tus Personajes.

Parámetros: **nombre**, **parametros**, descripcion, publicar, dry_run.

```json
{"nombre": "Guardia", "parametros": {"cuerpo": {"altura_m": 1.85, "complexion": 0.6}, "pelo": "corto", "ropa": [{"id": "chaqueta"}, {"id": "pantalon"}, {"id": "botas"}]}}
```

### `buscar_personajes` 👁️

Busca personajes: los tuyos y los de la base (biblioteca=''), solo los tuyos ('mio'), los de la base ('base') o los publicados por otras personas ('comunidad').

Parámetros: texto, biblioteca.

```json
{"texto": "guardia"}
```

### `leer_personaje` 👁️

Lee los parámetros de un personaje (para cambiarlo con cambiar_personaje o usarlo de base).

Parámetros: **personaje**.

```json
{"personaje": "<id>"}
```

### `cambiar_personaje` ✏️

Cambia un personaje tuyo que ya existe («ponle barba», «que lleve casco y chaleco»): guarda los parámetros nuevos como una versión nueva del mismo personaje (con historial, se puede volver atrás).

Parámetros: **personaje**, **parametros**, **nota**, nombre, dry_run.

```json
{"personaje": "<id>", "parametros": {"cuerpo": {"altura_m": 1.9}}, "nota": "más alto"}
```

### `historial_personaje` 👁️

Historial de un personaje tuyo (cada guardado), del más nuevo al más viejo.

Parámetros: **personaje**.

```json
{"personaje": "<id>"}
```

### `volver_personaje` ✏️

Deja un personaje tuyo como estaba en una versión de su historial (queda como una versión nueva; no borra nada).

Parámetros: **personaje**, **version**, dry_run.

```json
{"personaje": "<id>", "version": 2}
```

### `personaje_a_proyecto` ✏️

Lleva un personaje a un mapa (con su esqueleto y animaciones).

Parámetros: **personaje**, **mapa**, dry_run.

```json
{"personaje": "<id>", "mapa": "<id del mapa>"}
```

## Juegos

### `ver_juego` 👁️

Tus juegos.

Parámetros: juego, mapa.

```json
{"juego": "<id>"}
```

### `crear_juego` ✏️

Crea un juego que agrupa mapas como niveles en orden.

Parámetros: **titulo**, subtitulo, descripcion, instrucciones, mapas, dry_run.

```json
{"titulo": "La torre", "mapas": ["<mapa 1>", "<mapa 2>"]}
```

### `editar_juego` ✏️

Cambia un juego: título, subtítulo, descripción, instrucciones; añade niveles (anadir_niveles: ids de tus mapas, van al final), los reordena (orden: ids de mapa en el orden nuevo), cambia los textos de cada nivel (niveles: [{mapa, nombre?, subtitulo?, descripcion?, objetivo?}]) o añade recursos (anadir_recursos: ids de assets tuyos o publicados, p.

Parámetros: **juego**, titulo, subtitulo, descripcion, instrucciones, anadir_niveles, orden, niveles, anadir_recursos, dry_run.

```json
{"juego": "<id>", "anadir_niveles": ["<mapa 3>"], "anadir_recursos": ["<asset>"]}
```
