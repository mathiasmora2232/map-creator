# Utilizables y efectos

Encargo del 2026-12-10, en dos partes:
1. Separar los **props** (decoración estática) de los **utilizables** (objetos con comportamiento): armas, vehículos, herramientas,
   llaves, consumibles y recogibles.
2. **Efectos** que se generan y se colocan: estelas, luces (puntual, foco y área), partículas, decals, niebla local y volúmenes de
   postprocesado.

Las dos partes se ven en el editor, las entienden el asistente y el MCP, y se exportan como datos a Unity y a Godot.

## Una sola tabla de campos

`nucleo/src/componentes.json` describe cada clase de utilizable y de efecto: sus campos, de qué tipo son, el valor por defecto, el mínimo,
el máximo y las opciones. **Su copia `api/componentes.json` tiene que ser idéntica**; `prueba_componentes.py` lo comprueba, igual que con los
parámetros de los personajes.

Tres limpiadores gemelos leen la tabla y hacen exactamente lo mismo:

| Dónde | Archivo | Para qué |
|---|---|---|
| Rust | `nucleo/src/componentes.rs` | manifiesto de Unity |
| Python | `api/app/componentes.py` | MCP y asistente del panel |
| TypeScript | `sitio/src/componentes.ts` | editor (`window.OOComponentes`, empaquetado en `editor/js/lib/componentes.js`) y creador |

Qué hace el limpiador:
- Siempre devuelve **todos** los campos de la clase. Los que faltan van con su valor por defecto, para que Unity (`JsonUtility`) los lea en
  campos simples.
- Recorta los números al rango y deja un texto de una lista solo si está en sus opciones.
- Los puntos son `[x, y, z]` en metros, entre −50 y 50, en los ejes propios del objeto: +X al frente, Y arriba.
- Quita lo que no conoce y nunca falla. Una clase desconocida da `None`.
- Los casos de paridad están en `nucleo/src/casos_componentes.json` y los pasan las tres versiones (`cargo test`, `prueba_componentes.py`,
  `node sitio/pruebas/prueba_componentes.mjs`). `--grabar` los reescribe desde Python.

Tipos de campo:

| Tipo | Valor |
|---|---|
| `num` | número |
| `entero` | número entero |
| `bool` | sí o no |
| `texto` | hasta 60 caracteres |
| `opcion` | uno de una lista |
| `color` | `#rrggbb` |
| `punto` | un punto `[x, y, z]` |
| `puntos` | hasta 16 puntos |
| `ruedas` | hasta 16 ruedas `{p, radio, motriz, gira}` |

## 1. Utilizables

Se guardan en el objeto como `props.utilizable = {clase, …campos}`, igual que `props.juego` del PR 66. Un objeto sin `utilizable` es un
**prop**.

| Clase | Campos propios |
|---|---|
| `arma` | `tipo` (cuerpo, pistola, rifle, escopeta, arco, lanzador, magia, arrojadiza), `dano`, `cadencia` (ataques por segundo), `municion` (−1 = infinita), `cargador`, `recarga` (s), `alcance` (m), `proyectil`, `agarre`, `disparo`, `estela` |
| `vehiculo` | `tipo` (coche, moto, camion, bicicleta, barco, avion, helicoptero, carreta, tanque), `velocidad` (km/h), `aceleracion` (m/s²), `asientos` (el primero es el del conductor), `entradas`, `ruedas`, `camara`, `camara_mira` |
| `herramienta` | `uso` (abrir, cortar, cavar, reparar, iluminar, pescar, escalar, construir), `durabilidad` (−1 = no se gasta), `agarre` |
| `llave` | `numero`, `abre` (texto libre: «puerta norte») |
| `consumible` | `efecto` (vida, energia, municion, velocidad, fuerza, invisibilidad, veneno), `cantidad`, `duracion` (s) |
| `recogible` | `tipo` (moneda, gema, documento, pieza, coleccionable, recurso), `valor`, `apilable`, `max_pila` |

Todas las clases llevan además `peso` (kg) y `recoger`. `recoger` vale sí por defecto, salvo en los vehículos.

### De dónde sale el utilizable de un objeto

`utilizableDe` busca en este orden (gemelas: `OOComponentes.utilizableDe` y `componentes.utilizable_de`):
1. `props.utilizable` del objeto, que gana campo a campo;
2. el `utilizable` del asset, si el objeto es una copia de un modelo;
3. el que trae el tipo del catálogo (`utilizable:<subtipo>`).

Para que un objeto vuelva a ser prop, se le pone `props.utilizable = false` (también vale `null`; el editor guarda `false` porque al guardar quita los `null`).

### Catálogo y Mis assets

- En el catálogo del editor hay una categoría nueva, **Utilizables**, con un tipo `utilizable` y su `subtipo`: espada, hacha, pistola,
  rifle, escopeta, arco, bastón mágico, martillo, pico, linterna, llave, botiquín, poción, comida, munición, moneda, gema, documento, coche,
  moto y barca.
  - El dibujo y el utilizable de cada uno están en `editor/src/juego/utilizables.ts` (`OOUtilizables`).
  - El utilizable del subtipo está escrito en la tabla (`catalogo`): el servidor lo lee de ahí.
- En los assets se añade una columna `utilizable jsonb` (migración 024).
  - Marcar un asset como utilizable lo pasa a la categoría `utilizables`, con la clase en plural como subcategoría.
  - Mis assets y la Biblioteca tienen el filtro **Utilizables** y otro **Props** (los que no son utilizables).

### En el creador de assets

En la ficha del modelo hay un bloque nuevo, **Uso en el juego**: prop o una clase de utilizable, con sus campos.
- Los puntos (agarre, disparo, asientos, entradas, ruedas, cámara) se escriben a mano o con el botón **Usar la pieza elegida**, que toma el
  centro de lo seleccionado.
- En la vista 3D salen como esferas de colores.
- Se guarda con el asset (`PATCH /api/biblioteca/assets/<id>` con `utilizable`).

### En el editor

La pestaña nueva del inspector, **Juego** (`editor/src/juego/utilizables.ts`), tiene:
- Prop o utilizable, con sus campos.
- Los puntos del objeto elegido, dibujados en la vista: verde el agarre, rojo el disparo, azul los asientos, amarillo las entradas, gris
  las ruedas y morado la cámara.
- **Efectos del objeto** (componentes, ver abajo).

## 2. Efectos

Hay dos formas de tener un efecto, y las dos se exportan igual:

- **Objeto efecto:** `tipo: "efecto"`, con `datos.efecto = clase`, `datos.fx = {campos}` y el tamaño en `sx`/`sy`/`sz`. Así la caja de
  escalado y el resto de herramientas valen para los volúmenes.
- **Componente de otro objeto:** `props.efectos = [{clase, p: [x, y, z], giro: [yaw, pitch], tam: [x, y, z], fx: {…}}]`, hasta 8. Por
  ejemplo, la estela de una espada, los faros de un coche o el humo de una chimenea, que se mueven con el objeto.

| Clase | Campos (además del tamaño) | Unity | Godot |
|---|---|---|---|
| `estela` | `color`, `color_fin`, `ancho_inicio`, `ancho_fin`, `duracion`, `brillo` | TrailRenderer | GPUParticles3D con `trail_enabled` y RibbonTrailMesh |
| `luz` | `color`, `intensidad`, `alcance`, `sombras` | Light Point | OmniLight3D |
| `foco` | `color`, `intensidad`, `alcance`, `angulo`, `inclinacion`, `sombras` | Light Spot | SpotLight3D |
| `area` | `color`, `intensidad`, `doble`. Es un panel de techo que alumbra hacia abajo: ancho × fondo = `sx` × `sz` | Light Rectangle (en URP solo se hornea; se avisa) | OmniLight3D de reserva, con `meta` del área |
| `particulas` | `preset` (fuego, humo, chispas, polvo, magia), `color`, `color_fin`, `tasa`, `vida`, `velocidad`, `tamano`, `gravedad`, `bucle` | ParticleSystem con forma de caja | GPUParticles3D + ParticleProcessMaterial |
| `decal` | `imagen` (mancha, grieta, quemadura, sangre, charco, musgo, símbolo, flecha), `color`, `opacidad` | DecalProjector de URP (por reflexión; sin URP, un Quad) | Decal |
| `niebla` | `color`, `densidad`, `suave` | LocalVolumetricFog de HDRP si existe; si no, un ParticleSystem de niebla | FogVolume + FogMaterial |
| `postpro` | `global`, `prioridad`, `suave`, `bloom`, `bloom_umbral`, `exposicion`, `contraste`, `saturacion`, `temperatura`, `tinte`, `vineta`, `enfoque`, `desenfoque`, `oclusion` | Volume de URP con BoxCollider y perfil: Bloom, ColorAdjustments, WhiteBalance, Vignette y DepthOfField. La oclusión es del renderer (SSAO) y se avisa. | Global: WorldEnvironment. Local: Area3D con `meta` (Godot no tiene volúmenes locales) |

### Vista previa en el editor

Está en `editor/src/escena/efectos.ts` (`OOEfectos`), en su propio grupo de la escena:
- **Luces:** son luces reales de three.js, como mucho 8 (las más cercanas). El área se aproxima con una luz puntual y un rectángulo que
  brilla.
- **Partículas:** se animan con `Points`, solo mientras se ven y si «Animar efectos» está activo. Se pide el dibujo con `sucioCam`, sin
  rehacer las sombras.
- **Estela:** una cinta que se desvanece detrás del emisor.
- **Decal:** un plano con una textura dibujada en canvas, pegado a la superficie.
- **Niebla:** capas translúcidas dentro de la caja.
- **Postprocesado:** la caja con el borde a trazos. Cuando la cámara está dentro, o si es global, la vista se ajusta de forma aproximada
  con filtros CSS (exposición, contraste, saturación, temperatura y tinte) y una viñeta, y sale un aviso con el nombre del volumen.

El objeto efecto se dibuja como una marca del editor (`ayuda`). No se exporta como geometría ni bloquea el paso en Caminar.

### Exportar

**Unity** (manifiesto versión 2: solo se añaden campos, así que el importador viejo sigue funcionando):
- Cada objeto lleva además `con_utilizable` y `utilizable`: `UtilizableMC`, con todos los campos y los puntos ya en ejes de Unity
  (z → −z; x igual: el FBX del paquete va girado 180° para que Unity no lo espeje).
- `efectos` es una lista de `EfectoMC`: clase, posición y giro en ejes de Unity, tamaño, `ruta` del objeto al que va pegado (vacía si es
  suelto) y todos los campos.
- Lo prepara el editor en los extras del GLB: `oo_utilizable` (ya resuelto) y `oo_efectos` (objeto efecto o componentes, con su
  posición).
- El importador (`MapCreatorImportador.cs`) crea los componentes y pone `MapCreatorUtilizable` en el objeto, con marcadores hijos
  (`Agarre`, `Disparo`, `Asiento_1`…) para engancharlos desde los scripts.
- URP y HDRP se usan por reflexión: el paquete compila sin ellos.

**Godot:** el `.tscn` añade dos nodos:
- `Utilizables`: un `Marker3D` por objeto, con `metadata/utilizable` como Dictionary y marcadores hijos en sus puntos.
- `Efectos`: los nodos nativos de la tabla.
- Va además un `mapcreator.json` con lo mismo que el manifiesto de Unity, en ejes de Godot (los del editor).

### Asistente y MCP

**MCP:**
- `crear_efectos(mapa, efectos)`: objetos efecto sueltos, o componentes con `en_objeto`.
- `marcar_utilizable(mapa, ids, utilizable | null | "prop")`: guarda solo los campos que se pasan (lo demás sigue saliendo del asset o del catálogo).
- `crear_asset` y `editar_asset` aceptan `utilizable` (`"prop"` lo quita en `editar_asset`, porque ahí `null` significa «sin cambio»).
- `listar_assets` acepta `uso = utilizables | props`.
- `ver_objeto` devuelve el utilizable resuelto.
- Todo pasa por el motor o por `plataforma.escribir`, entra en el lote y acepta `dry_run`.

**Chat del editor:** `crear_efectos` y `marcar_utilizable`, con las mismas reglas y el mismo limpiador. **Chat del creador:**
`marcar_utilizable` sobre el modelo abierto.

## Pruebas

- `cargo test`: el limpiador, sus casos y el manifiesto con un arma, un vehículo y efectos.
- `api/pruebas/prueba_componentes.py`: la tabla idéntica, los casos y el MCP (crear, componentes, marcar, assets, `dry_run`, permisos).
- `node sitio/pruebas/prueba_componentes.mjs`: los casos en TypeScript.
- `node editor/pruebas/prueba_efectos_nav.mjs <url> [carpeta]`:
  - en el navegador, coloca cada efecto y cada utilizable, con capturas;
  - comprueba la vista previa, el panel Juego, el postprocesado al entrar en el volumen y la exportación a Godot y a Unity (manifiesto).
  - al final, en el creador de assets: marca un modelo como arma (agarre en la pieza elegida), lo guarda y comprueba Mis assets (Utilizables y Props).

## Estado (2026-12-10)

Hecho todo lo de arriba. Diferencias con el plan:
- La migración es la `025_utilizables.sql` (la 024 ya la usaba `main`).
- La prueba del creador va dentro de `prueba_efectos_nav.mjs`, no en un archivo aparte.
- El importador de Unity (`MapCreatorImportador.cs`) no se pudo compilar aquí, porque no hay Unity. Usa reflexión para URP y HDRP, así que
  compila sin esos paquetes. Hay que probarlo en un proyecto de Unity antes de darlo por bueno.
- Godot: el postprocesado local sale como `Area3D` con sus datos (Godot no tiene volúmenes locales). El global sale como `WorldEnvironment`.
