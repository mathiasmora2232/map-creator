//! Exportar un personaje: `.unitypackage` (FBX + textura + `personaje.json` + importador), FBX o GLB, desde sus parámetros.
//!
//! Paquete (`Assets/MapCreator/Personajes/<Nombre>/`):
//! - `<Nombre>.fbx`: una malla con submallas por LOD, piel, esqueleto humanoide y 9 animaciones. Su `.meta` ya pide Humanoid
//!   (`animationType: 3`, `avatarSetup: 1`); el importador lo asegura y marca el bucle de cada animación.
//! - `Texturas/<Nombre>_color.png`: el color horneado (sin mipmaps: cada par de triángulos tiene su trocito).
//! - `personaje.json`: datos de juego, materiales, animaciones (con `bucle`) y el mapa de animaciones.
//! - `Assets/MapCreator/Editor/MapCreatorPersonajes_v1.cs`: importador **versionado** (ruta y clase con `_v1`/`V1`; solo procesa
//!   manifiestos con `"importador": 1`). Una versión nueva va en otro archivo y conviven: un paquete viejo nunca pisa uno nuevo.
//!   No lleva el importador de mapas (`MapCreatorImportador.cs`), así que tampoco lo pisa.
//! - `Assets/MapCreator/MapCreatorPersonaje.cs`: el componente con los datos de juego (solo se le añaden campos).

use super::juego::{self, DatosJuego, ModeloJuego, Opciones};
use super::parametros::Personaje;
use crate::json::{self, Valor};
use crate::unitypackage::{guid, gzip, tar};
use crate::{fbx, gltf};

pub const IMPORTADOR_PERSONAJES: &str = include_str!("../unity/MapCreatorPersonajes_v1.cs");
pub const COMPONENTE_PERSONAJE: &str = include_str!("../unity/MapCreatorPersonaje.cs");
pub const RUTA_IMPORTADOR: &str = "Assets/MapCreator/Editor/MapCreatorPersonajes_v1.cs";
pub const RUTA_COMPONENTE: &str = "Assets/MapCreator/MapCreatorPersonaje.cs";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Formato {
    Glb,
    Fbx,
    UnityPackage,
}

fn meta(guid: &str, cuerpo: &str) -> String {
    format!("fileFormatVersion: 2\nguid: {guid}\n{cuerpo}  userData: \n  assetBundleName: \n  assetBundleVariant: \n")
}

/// FBX de un personaje: Humanoid con el avatar creado desde el modelo y sus animaciones.
fn meta_fbx_personaje(guid: &str) -> String {
    meta(
        guid,
        "ModelImporter:\n  serializedVersion: 22200\n  externalObjects: {}\n  materials:\n    materialImportMode: 1\n    materialName: 0\n    materialSearch: 1\n    materialLocation: 1\n  animations:\n    legacyGenerateAnimations: 4\n    bakeSimulation: 0\n    resampleCurves: 1\n    optimizeGameObjects: 0\n    animationCompression: 1\n    animationWrapMode: 0\n  meshes:\n    globalScale: 1\n    addColliders: 0\n    useFileUnits: 1\n    useFileScale: 1\n    preserveHierarchy: 0\n    importCameras: 0\n    importLights: 0\n    importBlendShapes: 0\n    swapUVChannels: 0\n    generateSecondaryUV: 0\n  tangentSpace:\n    normalSmoothAngle: 60\n    normalImportMode: 0\n    tangentImportMode: 3\n  importAnimation: 1\n  humanDescription:\n    serializedVersion: 3\n    upperArmTwist: 0.5\n    lowerArmTwist: 0.5\n    upperLegTwist: 0.5\n    lowerLegTwist: 0.5\n    armStretch: 0.05\n    legStretch: 0.05\n    feetSpacing: 0\n    hasTranslationDoF: 0\n  lastHumanDescriptionAvatarSource: {instanceID: 0}\n  animationType: 3\n  avatarSetup: 1\n  humanoidOversampling: 1\n",
    )
}

fn meta_textura_atlas(guid: &str) -> String {
    meta(
        guid,
        "TextureImporter:\n  serializedVersion: 11\n  mipmaps:\n    sRGBTexture: 1\n    enableMipMap: 0\n  textureType: 0\n  textureShape: 1\n  alphaUsage: 0\n  alphaIsTransparency: 0\n  wrapU: 1\n  wrapV: 1\n  filterMode: 1\n  maxTextureSize: 2048\n  textureCompression: 0\n",
    )
}

fn meta_script(guid: &str) -> String {
    meta(guid, "MonoImporter:\n  externalObjects: {}\n  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n")
}

fn meta_texto(guid: &str) -> String {
    meta(guid, "TextScriptImporter:\n  externalObjects: {}\n")
}

fn meta_carpeta(guid: &str) -> String {
    meta(
        guid,
        "folderAsset: yes\nDefaultImporter:\n  externalObjects: {}\n",
    )
}

/// Todo lo que hace falta para exportar: el modelo para juegos y sus datos.
pub struct Exportacion {
    pub nombre: String,
    pub modelo: ModeloJuego,
    pub datos: Option<DatosJuego>,
}

pub fn preparar(parametros: &Valor, nombre: &str, o: &Opciones) -> Exportacion {
    let p = Personaje::desde_valor(parametros);
    Exportacion {
        nombre: gltf::limpio(nombre, "Personaje"),
        modelo: juego::modelo(&p, o),
        datos: juego::datos_juego(parametros),
    }
}

/// Assets del paquete: (ruta, contenido, meta), en orden: carpetas, scripts, textura, manifiesto, FBX.
pub fn assets(x: &Exportacion) -> Vec<(String, Vec<u8>, String)> {
    let n = &x.nombre;
    let carpeta = format!("Assets/MapCreator/Personajes/{n}");
    let ruta_fbx = format!("{carpeta}/{n}.fbx");
    let glb = juego::glb(&x.modelo, n);
    let escena = gltf::leer(&glb).unwrap_or_default();
    let archivo_tex = escena
        .imagenes
        .first()
        .map(|i| i.archivo.clone())
        .unwrap_or_else(|| format!("{n}_color.png"));
    let ruta_tex = format!("{carpeta}/Texturas/{archivo_tex}");
    let mut out: Vec<(String, Vec<u8>, String)> = Vec::new();
    for c in [
        "Assets/MapCreator".to_string(),
        "Assets/MapCreator/Editor".to_string(),
        "Assets/MapCreator/Personajes".to_string(),
        carpeta.clone(),
        format!("{carpeta}/Texturas"),
    ] {
        let g = guid(&c);
        out.push((c, Vec::new(), meta_carpeta(&g)));
    }
    for (r, t) in [
        (RUTA_IMPORTADOR, IMPORTADOR_PERSONAJES),
        (RUTA_COMPONENTE, COMPONENTE_PERSONAJE),
    ] {
        out.push((r.into(), t.as_bytes().to_vec(), meta_script(&guid(r))));
    }
    out.push((
        ruta_tex.clone(),
        x.modelo.atlas.png.clone(),
        meta_textura_atlas(&guid(&ruta_tex)),
    ));
    let r = format!("{carpeta}/personaje.json");
    let man = juego::manifiesto(
        &x.modelo,
        x.datos.as_ref(),
        n,
        &carpeta,
        &ruta_fbx,
        &ruta_tex,
    );
    out.push((r.clone(), man.into_bytes(), meta_texto(&guid(&r))));
    let datos_fbx = fbx::escribir(
        &escena,
        &fbx::Opciones {
            texturas: fbx::Texturas::Referenciadas("Texturas/"),
            creador: "Map Creator · personajes".into(),
        },
    );
    let g = guid(&ruta_fbx);
    out.push((ruta_fbx, datos_fbx, meta_fbx_personaje(&g)));
    out
}

/// El archivo pedido.
pub fn exportar(x: &Exportacion, f: Formato) -> Vec<u8> {
    match f {
        Formato::Glb => juego::glb(&x.modelo, &x.nombre),
        Formato::Fbx => {
            let e = gltf::leer(&juego::glb(&x.modelo, &x.nombre)).unwrap_or_default();
            fbx::escribir(
                &e,
                &fbx::Opciones {
                    texturas: fbx::Texturas::Incrustadas,
                    creador: "Map Creator · personajes".into(),
                },
            )
        }
        Formato::UnityPackage => {
            let mut entradas: Vec<(String, Vec<u8>)> = Vec::new();
            for (ruta, datos, meta) in assets(x) {
                let g = guid(&ruta);
                if !meta.contains("folderAsset: yes") {
                    entradas.push((format!("{g}/asset"), datos));
                }
                entradas.push((format!("{g}/asset.meta"), meta.into_bytes()));
                entradas.push((format!("{g}/pathname"), ruta.into_bytes()));
            }
            gzip(&tar(&entradas))
        }
    }
}

/// Parámetros (JSON) → archivo. Solo falla si el JSON no se puede leer.
pub fn desde_json(
    parametros: &[u8],
    nombre: &str,
    f: Formato,
    o: &Opciones,
) -> Result<Vec<u8>, json::ErrorJson> {
    let v = json::leer(parametros)?;
    Ok(exportar(&preparar(&v, nombre, o), f))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::unitypackage::{gunzip, leer_tar};

    #[test]
    fn paquete_del_mago() {
        let j = br##"{"cuerpo":{"altura_m":1.82,"edad":0.95},"pelo":"largo","barba":"larga",
            "ropa":[{"pieza":"abrigo"},{"pieza":"botas"},{"pieza":"sombrero"}],"juego":{"rol":"enemigo","clase":"Hechicero","vida":150}}"##;
        let o = Opciones {
            triangulos: 15_000,
            lods: true,
        };
        let up = desde_json(j, "Mago anciano", Formato::UnityPackage, &o).unwrap_or_default();
        let tar = gunzip(&up).and_then(|t| leer_tar(&t)).unwrap_or_default();
        let ruta = |r: &str| {
            tar.iter()
                .find(|(n, d)| n.ends_with("/pathname") && d.as_slice() == r.as_bytes())
                .map(|(n, _)| n.trim_end_matches("pathname").to_string())
        };
        let leer = |r: &str, que: &str| {
            ruta(r)
                .and_then(|g| {
                    tar.iter()
                        .find(|(n, _)| *n == format!("{g}{que}"))
                        .map(|(_, d)| d.clone())
                })
                .unwrap_or_default()
        };
        let c = "Assets/MapCreator/Personajes/Mago_anciano";
        // el FBX como Humanoid
        let meta = String::from_utf8_lossy(&leer(&format!("{c}/Mago_anciano.fbx"), "asset.meta"))
            .to_string();
        assert!(
            meta.contains("animationType: 3")
                && meta.contains("avatarSetup: 1")
                && meta.contains("importAnimation: 1"),
            "{meta}"
        );
        // importador versionado, componente y nada del importador de mapas
        assert!(ruta(RUTA_IMPORTADOR).is_some() && ruta(RUTA_COMPONENTE).is_some());
        assert!(ruta("Assets/MapCreator/Editor/MapCreatorImportador.cs").is_none());
        let cs = String::from_utf8_lossy(&leer(RUTA_IMPORTADOR, "asset")).to_string();
        assert!(
            cs.contains("class MapCreatorPersonajesV1") && cs.contains("const int VERSION = 1")
        );
        // manifiesto con bucles y mapa de animaciones; la textura existe
        let man = leer(&format!("{c}/personaje.json"), "asset");
        let m = json::leer(&man).unwrap_or(Valor::Nulo);
        assert_eq!(m.de("importador").num(), Some(1.0));
        let tex = m.de("textura").texto().unwrap_or("").to_string();
        assert!(
            tex.ends_with(".png") && !leer(&tex, "asset").is_empty(),
            "{tex}"
        );
        assert_eq!(m.de("mallas").lista().len(), 3);
        assert!(m
            .de("mapa_animaciones")
            .lista()
            .iter()
            .any(|a| a.de("accion").texto() == Some("morir")));
        // el FBX se lee: 3 mallas (LOD), cada una con sus submallas y la textura por nombre
        let f = leer(&format!("{c}/Mago_anciano.fbx"), "asset");
        let (_, raiz) = crate::fbx::leer(&f).unwrap_or_default();
        let obj = raiz.iter().find(|n| n.nombre == "Objects");
        let geos = obj.map_or(0, |o| {
            o.hijos.iter().filter(|n| n.nombre == "Geometry").count()
        });
        assert_eq!(geos, 3);
        // GLB y FBX sueltos también salen
        assert!(desde_json(j, "Mago", Formato::Fbx, &o)
            .is_ok_and(|b| b.starts_with(b"Kaydara FBX Binary")));
        assert!(desde_json(
            j,
            "Mago",
            Formato::Glb,
            &Opciones {
                triangulos: 0,
                lods: false
            }
        )
        .is_ok_and(|b| b.starts_with(b"glTF")));
    }
}
