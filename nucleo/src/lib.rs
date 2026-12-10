//! Núcleo de Map Creator: cálculo puro, sin dependencias, compartido por el motor WASM del editor (`motor/`) y el servidor (`servidor/`).
//!
//! Exportaciones (de un GLB, el que ya genera el editor, a otros formatos):
//! - [`fbx`]: FBX binario 7.4 (jerarquía, mallas, normales, UV, colores, materiales y texturas incrustadas).
//! - [`obj`]: OBJ + MTL + texturas, en un ZIP.
//! - [`unitypackage`]: paquete de Unity (tar.gz con GUID y .meta estables).
//!
//! Revisor determinista de la construcción ([`revisor`]): huecos, bordes con caída sin baranda, cosas flotando o atravesadas.

pub mod crc;
pub mod deflate;
pub mod fbx;
pub mod gltf;
pub mod json;
pub mod mat;
pub mod obj;
pub mod operaciones;
pub mod personaje;
pub mod revisor;
pub mod unitypackage;
pub mod zip;

pub use crc::crc32;

/// Formato de salida de [`convertir`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Formato {
    Fbx,
    /// OBJ + MTL + texturas en un ZIP.
    Obj,
    UnityPackage,
}

/// GLB del editor → FBX, OBJ (ZIP) o .unitypackage. Quita antes las piezas que solo son colisión («-colonly»). `nombre`: el del
/// mapa (archivos, carpeta y prefab); `colisiones`: MeshCollider en el prefab de Unity. Lo usan el motor WASM y el servidor.
pub fn convertir(
    formato: Formato,
    glb: &[u8],
    nombre: &str,
    colisiones: bool,
) -> Result<Vec<u8>, gltf::ErrorGlb> {
    let mut e = gltf::leer(glb)?;
    e.quitar_solo_colision();
    Ok(match formato {
        Formato::Fbx => fbx::escribir(&e, &fbx::Opciones::default()),
        Formato::Obj => zip::escribir(&obj::escribir(&e, nombre)),
        Formato::UnityPackage => unitypackage::escribir(
            &e,
            &unitypackage::Opciones {
                nombre: nombre.to_string(),
                colisiones,
            },
        ),
    })
}
