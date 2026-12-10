//! Núcleo de Map Creator: cálculo puro, sin dependencias, compartido por el motor WASM del editor (`motor/`) y el servidor (`servidor/`).
//!
//! Exportaciones (de un GLB, el que ya genera el editor, a otros formatos):
//! - [`fbx`]: FBX binario 7.4 (jerarquía, mallas, normales, UV, colores, materiales y texturas incrustadas).
//! - [`obj`]: OBJ + MTL + texturas, en un ZIP.
//! - [`unitypackage`]: paquete de Unity (tar.gz con GUID y .meta estables).
//!
//! Revisor determinista de la construcción ([`revisor`]): huecos, bordes con caída sin baranda, cosas flotando o atravesadas.

pub mod barra;
pub mod componentes;
pub mod crc;
pub mod deflate;
pub mod fbx;
pub mod gltf;
pub mod json;
pub mod juego;
pub mod mat;
pub mod obj;
pub mod operaciones;
pub mod personaje;
pub mod png;
pub mod revisor;
pub mod terreno;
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

/// GLB del editor → FBX, OBJ (ZIP) o .unitypackage. En FBX y OBJ quita las piezas que solo son colisión («-colonly»); el paquete de
/// Unity las deja como colisión invisible. `nombre`: el del
/// mapa (archivos, carpeta y prefab); `colisiones`: MeshCollider en el prefab de Unity. Lo usan el motor WASM y el servidor.
pub fn convertir(
    formato: Formato,
    glb: &[u8],
    nombre: &str,
    colisiones: bool,
) -> Result<Vec<u8>, gltf::ErrorGlb> {
    let mut e = gltf::leer(glb)?;
    Ok(match formato {
        Formato::Fbx => {
            e.quitar_solo_colision();
            fbx::escribir(&e, &fbx::Opciones::default())
        }
        Formato::Obj => {
            e.quitar_solo_colision();
            zip::escribir(&obj::escribir(&e, nombre))
        }
        // Unity: las piezas de solo colisión se quedan (rampas de escalera) como colisión invisible
        Formato::UnityPackage => {
            unitypackage::escribir(e, &unitypackage::Opciones::nuevas(nombre, colisiones))
        }
    })
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn unity_deja_la_colision_y_fbx_la_quita() {
        let glb = gltf::pruebas::triangulo_con_luz(255);
        // FBX: el nodo se queda vacío (sin malla) con su nombre; en el paquete de Unity se queda con malla y sin el sufijo
        let mut e = gltf::leer(&glb).unwrap_or_default();
        assert_eq!(e.quitar_solo_colision(), 1);
        let fbx = convertir(Formato::Fbx, &glb, "x", true).unwrap_or_default();
        assert!(fbx.windows(13).any(|w| w == b"Rampa-colonly"));
        let up = convertir(Formato::UnityPackage, &glb, "x", true).unwrap_or_default();
        let t = unitypackage::leer_tar(&unitypackage::gunzip(&up).unwrap_or_default())
            .unwrap_or_default();
        let man = t
            .iter()
            .find(|(n, d)| n.ends_with("/asset") && d.starts_with(b"{\"version\""))
            .map(|(_, d)| json::leer(d).unwrap_or(json::Valor::Nulo))
            .unwrap_or(json::Valor::Nulo);
        let solo: Vec<&str> = man
            .de("solo_colision")
            .lista()
            .iter()
            .filter_map(|v| v.texto())
            .collect();
        assert_eq!(solo, vec!["Mapa/Rampa"]);
        assert_eq!(man.de("luces").lista().len(), 1);
        let fbx_u = t
            .iter()
            .find(|(n, d)| n.ends_with("/asset") && d.starts_with(b"Kaydara"))
            .map(|(_, d)| d.clone())
            .unwrap_or_default();
        assert!(
            fbx_u.windows(5).any(|w| w == b"Rampa"),
            "el FBX del paquete sí la lleva"
        );
        assert!(
            !fbx_u.windows(13).any(|w| w == b"Rampa-colonly"),
            "sin el sufijo"
        );
    }
}
