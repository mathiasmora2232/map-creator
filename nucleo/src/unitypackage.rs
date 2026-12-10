//! `.unitypackage`: lo que Unity importa con doble clic (Assets → Import Package).
//!
//! Es un tar.gz con una carpeta por asset, nombrada con su GUID: `asset` (el archivo), `asset.meta` (el GUID y cómo importarlo) y
//! `pathname` (dónde va dentro de `Assets/`). Los GUID salen de la ruta, así que exportar el mismo mapa otra vez actualiza los mismos
//! assets en vez de duplicarlos. Lleva:
//! - `Assets/MapCreator/<Mapa>/<Mapa>.fbx` (texturas por nombre, no incrustadas) y `Texturas/` con las imágenes;
//! - `mapcreator.json`: materiales (color sRGB, metal, suavidad, texturas), objetos (ruta en el FBX y sus datos del editor) y opciones;
//! - `Assets/MapCreator/Editor/MapCreatorImportador.cs`: al importar crea los materiales con el shader del pipeline del proyecto
//!   (Built-in, URP o HDRP), un prefab del mapa y uno por objeto, y la escena;
//! - `Assets/MapCreator/MapCreatorDatos.cs`: el componente con los datos del editor de cada objeto.

use crate::fbx;
use crate::gltf::{self, Alfa, Escena};
use crate::json;
use crate::mat;

const IMPORTADOR: &str = include_str!("unity/MapCreatorImportador.cs");
const DATOS: &str = include_str!("unity/MapCreatorDatos.cs");
/// Más prefabs de objetos que esto se vuelven lentos de importar: el resto queda solo en el prefab del mapa.
pub const MAX_PREFABS: usize = 500;
/// Objetos con sus datos en el manifiesto (cada uno lleva su MapCreatorDatos en el prefab del mapa).
pub const MAX_OBJETOS: usize = 50_000;

/// ¿Lleva prefab propio? Los objetos con datos del editor de verdad (comportamientos, propiedades: claves que no son `oo_*`), los
/// «Objetos nuevos» y los objetos del primer nivel. Los muros y piezas de una plantilla (solo `oo_obj`/`oo_refs`) quedan en el prefab
/// del mapa: un parqueadero tiene miles.
pub fn con_prefab(e: &Escena, i: usize) -> bool {
    let nd = &e.nodos[i];
    if let Ok(json::Valor::Objeto(campos)) = json::leer(nd.extras.as_bytes()) {
        if campos.iter().any(|(k, _)| !k.starts_with("oo_")) {
            return true;
        }
    }
    let mut p = nd.padre;
    let mut nivel = 0;
    while let Some(k) = p {
        let n = e.nodos[k].nombre.to_lowercase().replace(' ', "_");
        if n.starts_with("objetos_nuevos") {
            return true;
        }
        p = e.nodos[k].padre;
        nivel += 1;
    }
    nivel <= 1
}

#[derive(Debug, Clone)]
pub struct Opciones {
    /// Nombre del mapa (carpeta, FBX, prefab y escena).
    pub nombre: String,
    /// Añadir MeshCollider a cada malla del prefab del mapa.
    pub colisiones: bool,
}

/// GUID estable (32 cifras hexadecimales) a partir de un texto: dos FNV-1a de 64 bits con semillas distintas.
pub fn guid(texto: &str) -> String {
    let fnv = |semilla: u64| {
        let mut h = semilla;
        for b in "map-creator:".bytes().chain(texto.bytes()) {
            h ^= b as u64;
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
        // mezcla final para que rutas parecidas no den GUID parecidos
        h ^= h >> 33;
        h = h.wrapping_mul(0xff51_afd7_ed55_8ccd);
        h ^= h >> 33;
        h
    };
    format!(
        "{:016x}{:016x}",
        fnv(0xcbf2_9ce4_8422_2325),
        fnv(0x84222325_cbf29ce4)
    )
}

// ───────────── tar y gzip ─────────────

fn octal(campo: &mut [u8], v: u64) {
    let s = format!("{:0w$o}", v, w = campo.len() - 1);
    let b = s.as_bytes();
    let n = b.len().min(campo.len() - 1);
    campo[..n].copy_from_slice(&b[b.len() - n..]);
    campo[campo.len() - 1] = 0;
}

/// Tar (ustar) con estos archivos. Fecha 0: el mismo contenido da el mismo tar.
pub fn tar(archivos: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    for (nombre, datos) in archivos {
        let mut h = [0u8; 512];
        let n = nombre.as_bytes();
        let n = &n[..n.len().min(100)];
        h[..n.len()].copy_from_slice(n);
        octal(&mut h[100..108], 0o644);
        octal(&mut h[108..116], 0);
        octal(&mut h[116..124], 0);
        octal(&mut h[124..136], datos.len() as u64);
        octal(&mut h[136..148], 0);
        h[148..156].copy_from_slice(b"        ");
        h[156] = b'0';
        h[257..263].copy_from_slice(b"ustar\0");
        h[263..265].copy_from_slice(b"00");
        let suma: u32 = h.iter().map(|&b| b as u32).sum();
        let s = format!("{suma:06o}\0 ");
        h[148..156].copy_from_slice(s.as_bytes());
        out.extend_from_slice(&h);
        out.extend_from_slice(datos);
        out.extend(core::iter::repeat_n(0u8, (512 - datos.len() % 512) % 512));
    }
    out.extend_from_slice(&[0u8; 1024]);
    out
}

/// Gzip (DEFLATE propio, ver `deflate.rs`).
pub fn gzip(datos: &[u8]) -> Vec<u8> {
    let mut out = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff];
    out.extend_from_slice(&crate::deflate::comprimir(datos));
    out.extend_from_slice(&crate::crc32(datos).to_le_bytes());
    out.extend_from_slice(&(datos.len() as u32).to_le_bytes());
    out
}

/// Lee un gzip (sin campos opcionales, como el de `gzip`) y comprueba el CRC.
pub fn gunzip(b: &[u8]) -> Option<Vec<u8>> {
    if b.get(..4)? != [0x1f, 0x8b, 8, 0] || b.len() < 18 {
        return None;
    }
    let out = crate::deflate::descomprimir(&b[10..b.len() - 8])?;
    let c = &b[b.len() - 8..b.len() - 4];
    (u32::from_le_bytes([c[0], c[1], c[2], c[3]]) == crate::crc32(&out)).then_some(out)
}

/// Lee un tar (para las pruebas).
pub fn leer_tar(b: &[u8]) -> Option<Vec<(String, Vec<u8>)>> {
    let mut out = Vec::new();
    let mut p = 0;
    while p + 512 <= b.len() {
        let h = &b[p..p + 512];
        if h.iter().all(|&x| x == 0) {
            break;
        }
        let nombre =
            String::from_utf8(h[..100].iter().take_while(|&&x| x != 0).copied().collect()).ok()?;
        let tam = u64::from_str_radix(
            core::str::from_utf8(&h[124..135])
                .ok()?
                .trim_matches(|c: char| c == '\0' || c == ' '),
            8,
        )
        .ok()? as usize;
        let suma: u32 = h
            .iter()
            .enumerate()
            .map(|(i, &x)| {
                if (148..156).contains(&i) {
                    32
                } else {
                    x as u32
                }
            })
            .sum();
        let guardada = u32::from_str_radix(core::str::from_utf8(&h[148..154]).ok()?, 8).ok()?;
        if suma != guardada {
            return None;
        }
        out.push((nombre, b.get(p + 512..p + 512 + tam)?.to_vec()));
        p += 512 + tam.div_ceil(512) * 512;
    }
    Some(out)
}

// ───────────── metas ─────────────

fn meta(guid: &str, cuerpo: &str) -> String {
    format!("fileFormatVersion: 2\nguid: {guid}\n{cuerpo}  userData: \n  assetBundleName: \n  assetBundleVariant: \n")
}

/// `humanoide`: el FBX trae piel y animaciones (un personaje): Unity lo importa como Humanoid (el avatar se crea solo, los huesos
/// tienen los nombres que reconoce) y con sus animaciones como clips.
fn meta_fbx(guid: &str, humanoide: bool) -> String {
    let (anim, tipo, avatar) = if humanoide { (1, 3, 1) } else { (0, 0, 0) };
    meta(
        guid,
        &format!("ModelImporter:\n  serializedVersion: 19301\n  externalObjects: {{}}\n  materials:\n    materialImportMode: 1\n    materialName: 0\n    materialSearch: 1\n    materialLocation: 1\n  animations:\n    importAnimation: {anim}\n  meshes:\n    globalScale: 1\n    addColliders: 0\n    useFileUnits: 1\n    useFileScale: 1\n    preserveHierarchy: 1\n    importCameras: 0\n    importLights: 0\n    swapUVChannels: 0\n    generateSecondaryUV: 0\n  tangentSpace:\n    normalSmoothAngle: 60\n    normalImportMode: 0\n    tangentImportMode: 3\n  importAnimation: {anim}\n  animationType: {tipo}\n  avatarSetup: {avatar}\n"),
    )
}

fn meta_textura(guid: &str, normal: bool) -> String {
    meta(
        guid,
        &format!(
            "TextureImporter:\n  serializedVersion: 11\n  mipmaps:\n    sRGBTexture: {}\n    enableMipMap: 1\n  textureType: {}\n  textureShape: 1\n  alphaUsage: 1\n  alphaIsTransparency: 0\n  wrapU: 0\n  wrapV: 0\n  maxTextureSize: 2048\n",
            u8::from(!normal),
            if normal { 1 } else { 0 }
        ),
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

// ───────────── objetos y manifiesto ─────────────

/// Los nodos que son «un objeto» del mapa (lo que lleva prefab propio): los que traen datos del editor, los grupos de piezas y las
/// piezas sueltas del primer nivel. No se baja dentro de un objeto. La raíz única del mapa nunca es un objeto.
pub fn objetos(e: &Escena) -> Vec<usize> {
    let n = e.nodos.len();
    let mut hijos: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut raices = Vec::new();
    for (i, nd) in e.nodos.iter().enumerate() {
        match nd.padre {
            Some(p) if p < n => hijos[p].push(i),
            _ => raices.push(i),
        }
    }
    let envoltorio = raices.len() == 1 && !hijos[raices[0]].is_empty();
    let mut out = Vec::new();
    let mut pila: Vec<usize> = raices.iter().rev().copied().collect();
    while let Some(i) = pila.pop() {
        let nd = &e.nodos[i];
        let raiz = envoltorio && nd.padre.is_none();
        let datos = !nd.extras.is_empty() && !raiz;
        let grupo_de_piezas = !hijos[i].is_empty()
            && hijos[i]
                .iter()
                .all(|&h| hijos[h].is_empty() && e.nodos[h].malla.is_some());
        // una pieza suelta solo es objeto en el primer nivel (si no, una sección de 3000 piezas daría 3000 prefabs)
        let arriba = nd
            .padre
            .is_none_or(|p| envoltorio && e.nodos[p].padre.is_none());
        let pieza = hijos[i].is_empty() && nd.malla.is_some() && arriba;
        if !raiz && (datos || grupo_de_piezas || pieza) {
            out.push(i);
        } else {
            pila.extend(hijos[i].iter().rev());
        }
    }
    out
}

fn ruta(e: &Escena, mut i: usize) -> String {
    let mut partes = vec![e.nodos[i].nombre.clone()];
    while let Some(p) = e.nodos[i].padre {
        partes.push(e.nodos[p].nombre.clone());
        i = p;
    }
    partes.reverse();
    partes.join("/")
}

fn lista_num(out: &mut String, v: &[f64]) {
    out.push('[');
    for (i, x) in v.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        json::num(out, (x * 10000.0).round() / 10000.0);
    }
    out.push(']');
}

fn manifiesto(e: &Escena, o: &Opciones, carpeta: &str, fbx: &str, objs: &[usize]) -> String {
    let tex = |i: Option<usize>| {
        i.and_then(|i| e.imagenes.get(i))
            .map(|im| format!("{carpeta}/Texturas/{}", im.archivo))
            .unwrap_or_default()
    };
    let mut s = String::from("{\"version\":1,\"nombre\":");
    json::texto(&mut s, &o.nombre);
    s.push_str(",\"carpeta\":");
    json::texto(&mut s, carpeta);
    s.push_str(",\"fbx\":");
    json::texto(&mut s, fbx);
    s.push_str(if o.colisiones {
        ",\"colisiones\":true"
    } else {
        ",\"colisiones\":false"
    });
    s.push_str(",\"normales\":[");
    let normales: Vec<String> = (0..e.imagenes.len())
        .filter(|&i| e.es_normal(i))
        .map(|i| tex(Some(i)))
        .collect();
    for (k, t) in normales.iter().enumerate() {
        if k > 0 {
            s.push(',');
        }
        json::texto(&mut s, t);
    }
    s.push_str("],\"materiales\":[");
    for (k, m) in e.materiales.iter().enumerate() {
        if k > 0 {
            s.push(',');
        }
        s.push_str("{\"nombre\":");
        json::texto(&mut s, &m.nombre);
        s.push_str(",\"color\":");
        lista_num(
            &mut s,
            &[
                mat::a_srgb(m.color[0]),
                mat::a_srgb(m.color[1]),
                mat::a_srgb(m.color[2]),
                m.color[3],
            ],
        );
        s.push_str(",\"metal\":");
        json::num(&mut s, m.metal);
        s.push_str(",\"suavidad\":");
        json::num(&mut s, 1.0 - m.rugosidad);
        s.push_str(",\"emision\":");
        lista_num(
            &mut s,
            &[
                mat::a_srgb(m.emision[0]),
                mat::a_srgb(m.emision[1]),
                mat::a_srgb(m.emision[2]),
            ],
        );
        s.push_str(",\"textura\":");
        json::texto(&mut s, &tex(m.textura));
        s.push_str(",\"normal\":");
        json::texto(&mut s, &tex(m.normal));
        s.push_str(if m.alfa == Alfa::Mezcla {
            ",\"transparente\":true"
        } else {
            ",\"transparente\":false"
        });
        s.push_str(if m.alfa == Alfa::Recorte {
            ",\"recorte\":true}"
        } else {
            ",\"recorte\":false}"
        });
    }
    s.push_str("],\"objetos\":[");
    let mut prefabs = 0;
    for (k, &i) in objs.iter().take(MAX_OBJETOS).enumerate() {
        if k > 0 {
            s.push(',');
        }
        s.push_str("{\"ruta\":");
        json::texto(&mut s, &ruta(e, i));
        s.push_str(",\"nombre\":");
        json::texto(&mut s, &e.nodos[i].nombre);
        s.push_str(",\"datos\":");
        json::texto(&mut s, &e.nodos[i].extras);
        let prefab = prefabs < MAX_PREFABS && con_prefab(e, i);
        prefabs += usize::from(prefab);
        s.push_str(if prefab {
            ",\"prefab\":true}"
        } else {
            ",\"prefab\":false}"
        });
    }
    s.push_str("]}\n");
    s
}

/// Todos los assets del paquete: (ruta en el proyecto, contenido, meta). En orden: carpetas, scripts, texturas, manifiesto y FBX.
pub fn assets(e: &Escena, o: &Opciones) -> Vec<(String, Vec<u8>, String)> {
    let nombre = gltf::limpio(&o.nombre, "Mapa");
    let o = Opciones {
        nombre: nombre.clone(),
        ..o.clone()
    };
    let carpeta = format!("Assets/MapCreator/{nombre}");
    let ruta_fbx = format!("{carpeta}/{nombre}.fbx");
    let objs = objetos(e);
    let mut out: Vec<(String, Vec<u8>, String)> = Vec::new();
    for c in [
        "Assets/MapCreator".to_string(),
        "Assets/MapCreator/Editor".to_string(),
        carpeta.clone(),
        format!("{carpeta}/Texturas"),
    ] {
        if c.ends_with("/Texturas") && e.imagenes.is_empty() {
            continue;
        }
        let g = guid(&c);
        out.push((c, Vec::new(), meta_carpeta(&g)));
    }
    for (r, t) in [
        (
            "Assets/MapCreator/Editor/MapCreatorImportador.cs",
            IMPORTADOR,
        ),
        ("Assets/MapCreator/MapCreatorDatos.cs", DATOS),
    ] {
        out.push((r.into(), t.as_bytes().to_vec(), meta_script(&guid(r))));
    }
    for (i, im) in e.imagenes.iter().enumerate() {
        let r = format!("{carpeta}/Texturas/{}", im.archivo);
        let g = guid(&r);
        out.push((r, im.datos.clone(), meta_textura(&g, e.es_normal(i))));
    }
    let r = format!("{carpeta}/mapcreator.json");
    let g = guid(&r);
    out.push((
        r,
        manifiesto(e, &o, &carpeta, &ruta_fbx, &objs).into_bytes(),
        meta_texto(&g),
    ));
    let datos_fbx = fbx::escribir(
        e,
        &fbx::Opciones {
            texturas: fbx::Texturas::Referenciadas("Texturas/"),
            creador: "Map Creator".into(),
        },
    );
    let g = guid(&ruta_fbx);
    out.push((ruta_fbx, datos_fbx, meta_fbx(&g, !e.pieles.is_empty())));
    out
}

/// El `.unitypackage` (tar.gz).
pub fn escribir(e: &Escena, o: &Opciones) -> Vec<u8> {
    let mut entradas: Vec<(String, Vec<u8>)> = Vec::new();
    for (ruta, datos, meta) in assets(e, o) {
        let g = guid(&ruta);
        let carpeta = meta.contains("folderAsset: yes");
        if !carpeta {
            entradas.push((format!("{g}/asset"), datos));
        }
        entradas.push((format!("{g}/asset.meta"), meta.into_bytes()));
        entradas.push((format!("{g}/pathname"), ruta.into_bytes()));
    }
    gzip(&tar(&entradas))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn guid_estable_y_distinto() {
        let a = guid("Assets/MapCreator/Casa/Casa.fbx");
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(a, guid("Assets/MapCreator/Casa/Casa.fbx"));
        assert_ne!(a, guid("Assets/MapCreator/Casa/Casb.fbx"));
    }

    #[test]
    fn gzip_y_tar_ida_y_vuelta() {
        let grande: Vec<u8> = (0..200_000u32).map(|i| (i * 7 % 251) as u8).collect();
        assert_eq!(gunzip(&gzip(&grande)).unwrap(), grande);
        assert!(gzip(&grande).len() < grande.len() / 3);
        assert_eq!(gunzip(&gzip(&[])).unwrap(), Vec::<u8>::new());
        let a = vec![
            ("x/asset".to_string(), b"hola".to_vec()),
            ("x/pathname".to_string(), vec![1; 513]),
        ];
        assert_eq!(leer_tar(&tar(&a)).unwrap(), a);
    }

    #[test]
    fn paquete_del_mueble() {
        let e = gltf::leer(&gltf::pruebas::mueble()).unwrap();
        let o = Opciones {
            nombre: "Mueble rojo".into(),
            colisiones: true,
        };
        let b = escribir(&e, &o);
        assert_eq!(b, escribir(&e, &o), "el mismo mapa da el mismo paquete");
        let t = leer_tar(&gunzip(&b).unwrap()).unwrap();
        let rutas: Vec<String> = t
            .iter()
            .filter(|(n, _)| n.ends_with("/pathname"))
            .map(|(_, d)| String::from_utf8(d.clone()).unwrap())
            .collect();
        assert!(rutas.contains(&"Assets/MapCreator/Mueble_rojo/Mueble_rojo.fbx".to_string()));
        assert!(rutas.contains(&"Assets/MapCreator/Editor/MapCreatorImportador.cs".to_string()));
        assert!(rutas
            .iter()
            .any(|r| r.starts_with("Assets/MapCreator/Mueble_rojo/Texturas/")));
        // cada carpeta GUID tiene meta y pathname, y el GUID del meta es el de la carpeta
        for (n, d) in t.iter().filter(|(n, _)| n.ends_with("/asset.meta")) {
            let g = n.split('/').next().unwrap();
            assert!(String::from_utf8(d.clone())
                .unwrap()
                .contains(&format!("guid: {g}\n")));
        }
        // el FBX del paquete se vuelve a leer y referencia las texturas
        let fbx_b = &t
            .iter()
            .find(|(n, d)| n.ends_with("/asset") && d.starts_with(b"Kaydara"))
            .unwrap()
            .1;
        assert!(fbx::leer(fbx_b).is_ok());
        // el manifiesto es JSON válido con los tres materiales y el objeto
        let m = &t
            .iter()
            .find(|(n, d)| n.ends_with("/asset") && d.starts_with(b"{\"version\""))
            .unwrap()
            .1;
        let j = json::leer(m).unwrap();
        assert_eq!(j.de("materiales").lista().len(), 3);
        assert_eq!(j.de("objetos").lista().len(), 1);
        assert_eq!(j.de("objetos").en(0).de("prefab"), &json::Valor::Bool(true));
        assert_eq!(j.de("normales").lista().len(), 1);
        assert!(j
            .de("materiales")
            .en(0)
            .de("textura")
            .texto()
            .unwrap()
            .ends_with(".jpg"));
    }

    #[test]
    fn objetos_de_un_mapa() {
        let nodo = |nombre: &str, padre: Option<usize>, malla: bool, extras: &str| gltf::Nodo {
            nombre: nombre.into(),
            padre,
            local: mat::IDENTIDAD,
            malla: malla.then_some(0),
            extras: extras.into(),
            piel: None,
        };
        let mut e = Escena::default();
        e.mallas.push(gltf::Malla::default());
        e.nodos = vec![
            nodo("Mapa", None, false, "{\"oo_mapa\":\"x\"}"), // 0 raíz
            nodo("Seccion", Some(0), false, ""),              // 1
            nodo("Mesa", Some(1), false, ""),                 // 2 grupo de piezas
            nodo("pata", Some(2), true, ""),                  // 3
            nodo("tabla", Some(2), true, ""),                 // 4
            nodo("Suelta", Some(1), true, ""), // 5 pieza suelta dentro de una sección: no
            nodo("Puerta", Some(0), false, "{\"comportamientos\":[]}"), // 6 con datos
            nodo("hoja", Some(6), false, ""),  // 7
            nodo("pomo", Some(7), true, ""),   // 8
        ];
        assert_eq!(objetos(&e), vec![2, 6]);
        e.nodos.push(nodo("Farola", Some(0), true, "")); // 9 pieza suelta en el primer nivel: sí
        assert_eq!(objetos(&e), vec![2, 6, 9]);
        // prefab: la puerta (comportamientos) y la farola (primer nivel); la mesa de la plantilla, no
        e.nodos[2].extras = "{\"oo_obj\":true,\"oo_refs\":[1,2]}".into();
        assert!(!con_prefab(&e, 2) && con_prefab(&e, 6) && con_prefab(&e, 9));
        e.nodos[1].nombre = "Objetos nuevos".into();
        assert!(con_prefab(&e, 2), "lo que cuelga de «Objetos nuevos» sí");
        e.nodos[1].nombre = "Seccion".into();
        assert_eq!(ruta(&e, 3), "Mapa/Seccion/Mesa/pata");
    }
}
