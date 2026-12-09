# nucleo

Cálculo puro de Map Creator en Rust, **sin dependencias**: lo usan el motor WASM del editor (`motor/` → `editor/wasm/motor.wasm`)
y el servidor (`servidor/`). Fase 1 de `docs/PLAN_RUST.md`.

## Exportar (de un GLB del editor a otros formatos)

`nucleo::convertir(Formato, glb, nombre, colisiones)`. Antes quita las piezas que solo son colisión (`-colonly`).

| Formato | Para qué | Qué lleva |
|---|---|---|
| **.unitypackage** | Unity 2021 LTS o más nuevo: doble clic | tar.gz con GUID y `.meta` estables (salen de la ruta: exportar otra vez actualiza, no duplica): el FBX, `Texturas/`, `mapcreator.json` y dos scripts (`src/unity/`). Al importar, `MapCreatorImportador.cs` crea los materiales con el shader del pipeline (Built-in, URP o HDRP), el prefab del mapa (con MeshCollider), un prefab por objeto nuevo o con comportamientos y la escena. Los datos del editor quedan en el componente `MapCreatorDatos`. |
| **FBX** (binario 7.4) | Unreal, Blender, Maya, 3ds Max | Jerarquía (`Model` con TRS local, Euler XYZ), una `Geometry` por malla compartida (normales y UV por esquina, color por vértice, material por triángulo), materiales Phong (sRGB) y texturas incrustadas (`Video/Content`). Metros, Y arriba. Listas grandes con zlib. |
| **OBJ + MTL** (.zip) | lo más simple | Sin jerarquía: un `o` por nodo con malla, ya en el mundo; `usemtl`, `map_Kd`/`norm` a `texturas/`. |

Módulos: `gltf` (lector GLB), `fbx` (escritor y lector para las pruebas), `obj`, `zip`, `unitypackage` (tar, gzip, metas, manifiesto),
`deflate` (DEFLATE/zlib propio, con descompresor para las pruebas), `mat` (matrices y sRGB), `json`, `crc`.

## Revisor de la construcción (`revisor.rs`)

Avisos deterministas sobre prismas verticales (planta + alturas) que arma el editor (`editor/src/construccion/revisor_obra.ts`):
huecos de 3–60 cm con caída entre un piso y lo que tiene al lado, bordes con más de 1 m de caída sin pared ni baranda, objetos que
flotan y objetos que se meten uno en otro más de 5 cm. En el motor: `revisar` / `revision_ptr` / `revision_soltar` (interfaz 6).
Los pasos bloqueados los mira el editor con la colisión de Caminar. Cada regla tiene un caso malo y uno bueno en `cargo test`.

## Personajes (`personaje/`)

`personaje::glb_de_json(json, paso, nombre)`: de los parámetros (tabla en `personaje/parametros.json`, copia idéntica en
`api/personajes/`) a un GLB con piel (54 huesos, nombres del Humanoid de Unity), colores por vértice y 5 animaciones. Módulos: `sdf`
(primitivas suaves), `malla` (surface nets), `cuerpo` (esqueleto y forma), `ropa` (prendas, pelo, barba, colores de la cara),
`animacion` (fotogramas clave), `glb` (escritor con skin; pesos u8 y colores u16 normalizados). En el motor: `personaje` (interfaz 8).
El FBX y el `.unitypackage` salen de ese GLB con `convertir` (huesos, Skin/Cluster, BindPose, AnimationStack; `animationType: 3`).
Probar a mano: `cargo run --release --example personaje -- parametros.json salida.glb [paso]` (escribe también .fbx y .unitypackage).

## Pruebas

- `cargo test`: vuelve a leer cada salida (FBX nodo a nodo, ZIP por el directorio central, tar.gz, manifiesto) con `pruebas/mueble.glb`
  (un mueble del creador con texturas de color y normal).
- `cargo run --release --example exportar -- mapa.glb carpeta`: los tres archivos, para abrirlos a mano.
- Comprobado con Blender 4 (Fedora 44) y `assimp info`: abren el FBX y el OBJ del mueble (texturas de color y normal conectadas) y de
  un parqueadero entero (12 128 objetos, 1,24 M triángulos). `gzip -t`, `tar` y `unzip -t` aceptan el paquete y el ZIP.
- Navegador: `node editor/pruebas/prueba_exportar.mjs <url>` exporta desde el menú del editor.
- **Unity no está probado de verdad**: el editor de Unity en un contenedor (imagen `unityci/editor`) necesita activar una licencia con
  una cuenta de Unity, y eso es del dueño. Para probarlo: abrir un proyecto vacío de Unity 2021 LTS (o 2022/6), doble clic en el
  `.unitypackage` y mirar la consola («Map Creator: … listo»).

Reglas: `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, sin `unwrap`/`expect` fuera de las pruebas, `cargo test`.
