//! `.unitypackage`: lo que Unity importa con doble clic (Assets → Import Package).
//!
//! Es un tar.gz con una carpeta por asset, nombrada con su GUID: `asset` (el archivo), `asset.meta` (el GUID y cómo importarlo) y
//! `pathname` (dónde va dentro de `Assets/`). Los GUID salen de la ruta, así que exportar el mismo mapa otra vez actualiza los mismos
//! assets en vez de duplicarlos. Lleva:
//! - `Assets/MapCreator/<Mapa>/<Mapa>.fbx` (texturas por nombre, no incrustadas) y `Texturas/` con las imágenes;
//! - `mapcreator.json` (versión 2): materiales (color sRGB, metal, suavidad, texturas), objetos (ruta en el FBX, datos del editor,
//!   posición y giro ya en ejes de Unity, datos de juego estructurados y si llevan colisión), luces, ambiente, piezas de solo colisión
//!   (rampas de las escaleras) y avisos;
//! - `Assets/MapCreator/Editor/MapCreatorImportador.cs`: al importar crea los materiales con el shader del pipeline del proyecto
//!   (Built-in, URP o HDRP), el prefab del mapa (colisión solo donde hace falta, luces, barras de vida apagadas), la escena con el
//!   ambiente y, si se pide, un prefab por objeto;
//!
//! Antes de escribir se prepara la escena ([`preparar`]): el terreno pasa sus colores de vértice a una textura ([`crate::terreno`]) y
//! las piezas «-colonly» se quedan (sin el sufijo) como colisión invisible.
//! - `Assets/MapCreator/MapCreatorDatos.cs`: el componente con los datos del editor de cada objeto.

use crate::componentes;
use crate::fbx;
use crate::gltf::{self, Alfa, Escena};
use crate::json::{self, Valor};
use crate::juego;
use crate::mat;
use crate::terreno;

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
    /// Añadir MeshCollider a las mallas del prefab del mapa que se pisan o con las que se choca (no a la vegetación ni a los adornos).
    pub colisiones: bool,
    /// Un prefab por cada objeto con datos (antes siempre; ahora se pide). Sin esto queda solo el prefab del mapa.
    pub prefabs_objetos: bool,
}

impl Opciones {
    pub fn nuevas(nombre: &str, colisiones: bool) -> Opciones {
        Opciones {
            nombre: nombre.to_string(),
            colisiones,
            prefabs_objetos: false,
        }
    }
}

/// Pendiente máxima (grados) del suelo bajo un objeto de juego para poder llegar caminando.
pub const PENDIENTE_MAX: f64 = 40.0;
/// Luces puntuales que se añaden como mucho por los objetos que dan luz (braseros, antorchas…).
pub const MAX_LUCES_FUEGO: usize = 256;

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

/// Lo que se calcula de la escena para el manifiesto.
#[derive(Debug, Clone, Default)]
pub struct Preparado {
    /// Nodos con malla que solo son colisión (rampas de escalera, colisiones de plantilla).
    pub solo_colision: Vec<usize>,
    /// Material del terreno horneado, si lo hay.
    pub terreno: Option<usize>,
    pub avisos: Vec<String>,
}

/// Prepara la escena para Unity: hornea el terreno y deja las piezas «-colonly» (sin el sufijo) como colisión invisible.
pub fn preparar(e: &mut Escena) -> Preparado {
    let mut p = Preparado {
        terreno: terreno::hornear(e),
        ..Preparado::default()
    };
    for (i, nd) in e.nodos.iter_mut().enumerate() {
        if nd.malla.is_some() && nd.nombre.ends_with("-colonly") {
            nd.nombre.truncate(nd.nombre.len() - "-colonly".len());
            p.solo_colision.push(i);
        }
    }
    p.avisos.extend(e.avisos.iter().cloned());
    let barras = crate::barra::separar(e);
    if barras > 0 {
        p.avisos.push(format!(
            "Barra de vida separada en {barras} objetos (nodo BarraVida, apagado al importar)"
        ));
    }
    p
}

/// Caja (mín, máx) de cada malla en sus coordenadas.
fn cajas_mallas(e: &Escena) -> Vec<Option<([f64; 3], [f64; 3])>> {
    e.mallas
        .iter()
        .map(|m| {
            let mut c: Option<([f64; 3], [f64; 3])> = None;
            for v in m.prims.iter().flat_map(|p| p.pos.iter()) {
                let v = [v[0] as f64, v[1] as f64, v[2] as f64];
                c = Some(match c {
                    None => (v, v),
                    Some((a, b)) => (
                        [0, 1, 2].map(|k| a[k].min(v[k])),
                        [0, 1, 2].map(|k| b[k].max(v[k])),
                    ),
                });
            }
            c
        })
        .collect()
}

fn unir(c: &mut Option<([f64; 3], [f64; 3])>, a: [f64; 3], b: [f64; 3]) {
    *c = Some(match *c {
        None => (a, b),
        Some((x, y)) => (
            [0, 1, 2].map(|k| x[k].min(a[k])),
            [0, 1, 2].map(|k| y[k].max(b[k])),
        ),
    });
}

/// Caja en el mundo de las mallas que cuelgan de un nodo (él incluido), con un filtro por nodo.
fn caja_de(
    hijos: &[Vec<usize>],
    mundos: &[mat::M4],
    cajas: &[Option<([f64; 3], [f64; 3])>],
    e: &Escena,
    raiz: usize,
    filtro: &dyn Fn(usize) -> bool,
) -> Option<([f64; 3], [f64; 3])> {
    let mut out = None;
    let mut pila = vec![raiz];
    while let Some(i) = pila.pop() {
        if let Some((a, b)) = e.nodos[i]
            .malla
            .and_then(|m| cajas.get(m).copied().flatten())
        {
            if filtro(i) {
                for k in 0..8 {
                    let q = [
                        if k & 1 == 0 { a[0] } else { b[0] },
                        if k & 2 == 0 { a[1] } else { b[1] },
                        if k & 4 == 0 { a[2] } else { b[2] },
                    ];
                    let w = mat::punto(&mundos[i], q);
                    unir(&mut out, w, w);
                }
            }
        }
        pila.extend(hijos[i].iter().copied());
    }
    out
}

/// Ejes de Unity. Unity pasa el FBX (mano derecha, Y arriba) a su mano izquierda invirtiendo X; por eso el FBX del paquete va girado
/// 180° sobre Y ([`girar_para_unity`]) y al final queda x igual que en el editor y z al revés (el norte del editor, −Z, es +Z en Unity:
/// el «adelante»). Sin espejo: un cambio de mano con una sola inversión.
pub fn a_unity(p: [f64; 3]) -> [f64; 3] {
    [p[0], p[1], -p[2] + 0.0]
}

/// Gira la escena 180° sobre Y metido en los datos (no en un nodo raíz): posiciones, giros, vértices, normales, pieles y animaciones.
/// Unity, al importar, invierte X: el resultado es [`a_unity`] y los `Transform` muestran directamente las coordenadas del editor en
/// x e y (z cambiada de signo), sin un giro de 180° en la raíz.
pub fn girar_para_unity(e: &mut Escena) {
    const S: [f64; 4] = [-1.0, 1.0, -1.0, 1.0];
    let conj = |m: &mut mat::M4| {
        for c in 0..4 {
            for f in 0..4 {
                m[c * 4 + f] *= S[f] * S[c];
            }
        }
    };
    for n in &mut e.nodos {
        conj(&mut n.local);
    }
    for p in &mut e.pieles {
        for m in &mut p.inversas {
            conj(m);
        }
    }
    for m in &mut e.mallas {
        for pr in &mut m.prims {
            for v in pr.pos.iter_mut().chain(pr.nor.iter_mut()) {
                v[0] = -v[0];
                v[2] = -v[2];
            }
        }
    }
    for a in &mut e.animaciones {
        for c in &mut a.canales {
            let paso = match c.ruta {
                gltf::Ruta::Traslacion => 3,
                gltf::Ruta::Rotacion => 4,
                gltf::Ruta::Escala => continue,
            };
            for v in c.valores.chunks_exact_mut(paso) {
                v[0] = -v[0];
                v[2] = -v[2];
            }
        }
    }
}

fn color_srgb(out: &mut String, c: [f64; 3]) {
    lista_num(
        out,
        &[mat::a_srgb(c[0]), mat::a_srgb(c[1]), mat::a_srgb(c[2])],
    );
}

fn lista_textos(out: &mut String, v: &[String]) {
    out.push('[');
    for (k, t) in v.iter().enumerate() {
        if k > 0 {
            out.push(',');
        }
        json::texto(out, t);
    }
    out.push(']');
}

/// Hex «#rrggbb» del editor → sRGB 0–1 (o blanco).
fn hex(v: &Valor) -> [f64; 3] {
    let t = v.texto().unwrap_or("").trim_start_matches('#');
    let c = |i: usize| {
        t.get(i..i + 2)
            .and_then(|x| u8::from_str_radix(x, 16).ok())
            .map_or(1.0, |b| b as f64 / 255.0)
    };
    if t.len() >= 6 {
        [c(0), c(2), c(4)]
    } else {
        [1.0; 3]
    }
}

/// Bloque `ambiente` (de `extras.oo_ambiente` de la raíz): plano, para `JsonUtility`, y con la dirección en ejes de Unity.
fn ambiente(out: &mut String, a: &Valor) {
    if a.es_nulo() {
        out.push_str("{\"hay\":false}");
        return;
    }
    let num = |v: &Valor, d: f64| v.num().unwrap_or(d);
    let d = a.de("direccion").lista();
    let dir = if d.len() == 3 {
        a_unity([num(&d[0], 0.0), num(&d[1], 1.0), num(&d[2], 0.0)])
    } else {
        [0.0, 1.0, 0.0]
    };
    out.push_str("{\"hay\":true,\"hora\":");
    json::num(out, num(a.de("hora"), 12.0));
    out.push_str(",\"clima\":");
    json::texto(out, a.de("clima").texto().unwrap_or("despejado"));
    out.push_str(",\"astro\":");
    json::texto(out, a.de("astro").texto().unwrap_or("sol"));
    out.push_str(",\"direccion\":");
    lista_num(out, &dir);
    out.push_str(",\"intensidad\":");
    json::num(out, num(a.de("intensidad"), 1.0));
    out.push_str(",\"color\":");
    lista_num(out, &hex(a.de("color")));
    out.push_str(",\"ambiente_cielo\":");
    lista_num(out, &hex(a.de("ambiente").de("cielo")));
    out.push_str(",\"ambiente_suelo\":");
    lista_num(out, &hex(a.de("ambiente").de("suelo")));
    out.push_str(",\"ambiente_intensidad\":");
    json::num(out, num(a.de("ambiente").de("intensidad"), 0.5));
    out.push_str(",\"cielo_arriba\":");
    lista_num(out, &hex(a.de("cielo").de("arriba")));
    out.push_str(",\"cielo_horizonte\":");
    lista_num(out, &hex(a.de("cielo").de("horizonte")));
    let n = a.de("niebla");
    out.push_str(if n.es_nulo() {
        ",\"niebla\":false"
    } else {
        ",\"niebla\":true"
    });
    out.push_str(",\"niebla_color\":");
    lista_num(out, &hex(n.de("color")));
    for (k, v) in [
        ("niebla_densidad", n.de("densidad")),
        ("niebla_cerca", n.de("cerca")),
        ("niebla_lejos", n.de("lejos")),
    ] {
        out.push_str(",\"");
        out.push_str(k);
        out.push_str("\":");
        json::num(out, num(v, 0.0));
    }
    out.push('}');
}

/// El utilizable para `UtilizableMC`: puntos en ejes de Unity y las listas de puntos como `[{p}]` (JsonUtility no lee listas de
/// listas).
fn utilizable_unity(out: &mut String, u: &Valor) {
    let u = componentes::utilizable_unity(u);
    let u = match u {
        Valor::Objeto(l) => Valor::Objeto(
            l.into_iter()
                .map(|(k, v)| match k.as_str() {
                    "asientos" | "entradas" => {
                        let l2 = v
                            .lista()
                            .iter()
                            .map(|p| Valor::Objeto(vec![("p".into(), p.clone())]))
                            .collect();
                        (k, Valor::Lista(l2))
                    }
                    _ => (k, v),
                })
                .collect(),
        ),
        otro => otro,
    };
    crate::operaciones::valor::escribir(out, &u);
}

/// Los efectos (objetos `efecto` y componentes de otros objetos) en ejes de Unity, cada uno con todos los campos de su clase.
fn efectos(s: &mut String, e: &Escena) {
    let mut primero = true;
    for (i, nd) in e.nodos.iter().enumerate() {
        if !nd.extras.contains("efecto") {
            continue;
        }
        let Ok(ex) = json::leer(nd.extras.as_bytes()) else {
            continue;
        };
        let nombre = ex.de("oo_nombre").texto().unwrap_or(&nd.nombre).to_string();
        for (k, ef) in componentes::efectos_de(&ex).into_iter().enumerate() {
            if !primero {
                s.push(',');
            }
            primero = false;
            s.push_str("{\"clase\":");
            json::texto(s, &ef.clase);
            s.push_str(",\"nombre\":");
            let n = if ef.componente {
                format!("{nombre} · {} {}", ef.clase, k + 1)
            } else {
                nombre.clone()
            };
            json::texto(s, &n);
            s.push_str(",\"ruta\":");
            json::texto(s, &ruta(e, i));
            s.push_str(if ef.componente {
                ",\"componente\":true"
            } else {
                ",\"componente\":false"
            });
            s.push_str(",\"posicion\":");
            lista_num(s, &a_unity(ef.pos));
            s.push_str(",\"giroY\":");
            json::num(s, if ef.giro == 0.0 { 0.0 } else { -ef.giro });
            s.push_str(",\"direccion\":");
            lista_num(s, &a_unity(componentes::direccion(ef.giro, ef.cabeceo)));
            s.push_str(",\"caja\":");
            lista_num(s, &ef.caja);
            if let Valor::Objeto(campos) = &ef.fx {
                for (k, v) in campos {
                    s.push(',');
                    json::texto(s, k);
                    s.push(':');
                    crate::operaciones::valor::escribir(s, v);
                }
            }
            s.push('}');
        }
    }
}

fn manifiesto(
    e: &Escena,
    o: &Opciones,
    carpeta: &str,
    fbx: &str,
    objs: &[usize],
    pr: &Preparado,
) -> String {
    let tex = |i: Option<usize>| {
        i.and_then(|i| e.imagenes.get(i))
            .map(|im| format!("{carpeta}/Texturas/{}", im.archivo))
            .unwrap_or_default()
    };
    let n = e.nodos.len();
    let mut hijos: Vec<Vec<usize>> = vec![Vec::new(); n];
    for (i, nd) in e.nodos.iter().enumerate() {
        if let Some(p) = nd.padre.filter(|&p| p < n) {
            hijos[p].push(i);
        }
    }
    let mundos = e.mundos();
    let cajas = cajas_mallas(e);
    let alturas = terreno::Alturas::de(e);
    let solo: Vec<bool> = (0..n).map(|i| pr.solo_colision.contains(&i)).collect();
    let mut avisos = pr.avisos.clone();
    let mut sin_colision: Vec<String> = Vec::new();
    let mut luces_fuego: Vec<String> = Vec::new();
    // materiales que usan colores de vértice (después de hornear el terreno)
    let mut con_col = vec![false; e.materiales.len()];
    for p in e.mallas.iter().flat_map(|m| m.prims.iter()) {
        if let Some(m) = p.material.filter(|&m| m < con_col.len()) {
            con_col[m] |= !p.col.is_empty();
        }
    }

    let mut s = String::from("{\"version\":2,\"nombre\":");
    json::texto(&mut s, &o.nombre);
    s.push_str(",\"carpeta\":");
    json::texto(&mut s, carpeta);
    s.push_str(",\"fbx\":");
    json::texto(&mut s, fbx);
    s.push_str(",\"ejes\":");
    json::texto(
        &mut s,
        "unity: el FBX va girado 180° para que Unity lo deje sin espejo y con x igual que en el editor (x de Unity = x del editor, \
         z de Unity = −z del editor: el norte del editor es +Z, adelante); posicion y giroY de cada objeto ya van en ejes de Unity; \
         datos.oo_doc.datos sigue en los del editor (three.js: X este, Y arriba, Z sur)",
    );
    s.push_str(if o.colisiones {
        ",\"colisiones\":true"
    } else {
        ",\"colisiones\":false"
    });
    s.push_str(if o.prefabs_objetos {
        ",\"prefabs_objetos\":true"
    } else {
        ",\"prefabs_objetos\":false"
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
        color_srgb(&mut s, m.emision);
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
            ",\"recorte\":true"
        } else {
            ",\"recorte\":false"
        });
        s.push_str(if con_col[k] {
            ",\"colorDeVertices\":true"
        } else {
            ",\"colorDeVertices\":false"
        });
        s.push_str(if pr.terreno == Some(k) {
            ",\"terreno\":true}"
        } else {
            ",\"terreno\":false}"
        });
    }
    s.push_str("],\"objetos\":[");
    let mut prefabs = 0;
    for (k, &i) in objs.iter().take(MAX_OBJETOS).enumerate() {
        if k > 0 {
            s.push(',');
        }
        let nd = &e.nodos[i];
        let ex = json::leer(nd.extras.as_bytes()).unwrap_or(Valor::Nulo);
        let nombre = ex
            .de("oo_nombre")
            .texto()
            .or(ex.de("nombre").texto())
            .unwrap_or(&nd.nombre)
            .to_string();
        let tipo = ex.de("oo_tipo").texto().unwrap_or("");
        let d = ex.de("oo_doc").de("datos");
        let caja = caja_de(&hijos, &mundos, &cajas, e, i, &|q| !solo[q]);
        // posición (pie del objeto) y giro, en ejes del editor
        let (pos, giro) = match (d.de("x").num(), d.de("z").num()) {
            (Some(x), Some(z)) => (
                [x, d.de("y").num().unwrap_or(0.0), z],
                d.de("giroY").num().unwrap_or(0.0),
            ),
            _ => match caja {
                Some((a, b)) => ([(a[0] + b[0]) / 2.0, a[1], (a[2] + b[2]) / 2.0], 0.0),
                None => ([mundos[i][12], mundos[i][13], mundos[i][14]], 0.0),
            },
        };
        let jg = juego::inferir(&nombre, &nd.extras);
        // pendiente del suelo bajo los objetos de juego que hay que alcanzar
        let mut pendiente = -1.0;
        if let (Some(a), Some(j)) = (&alturas, &jg) {
            if let Some((h, g)) = a.pendiente(pos[0], pos[2]) {
                if (pos[1] - h).abs() < 1.0 {
                    pendiente = (g * 10.0).round() / 10.0;
                    let importante = [
                        "llave",
                        "cofre",
                        "enemigo",
                        "jefe",
                        "objetivo_final",
                        "portal",
                        "inicio",
                    ]
                    .contains(&j.rol.as_str());
                    if importante && g > PENDIENTE_MAX {
                        avisos.push(format!(
                            "«{nombre}» ({}) está sobre una ladera de {:.0}° (más de {PENDIENTE_MAX:.0}°): no se podrá alcanzar caminando; llévalo a un sitio más plano",
                            j.rol, g
                        ));
                    }
                }
            }
        }
        // colisión: no en vegetación, adornos chicos ni escaleras con rampa (la rampa es la que se pisa)
        let tamano = caja.map_or(0.0, |(a, b)| {
            (b[0] - a[0]).max(b[1] - a[1]).max(b[2] - a[2])
        });
        let con_rampa = {
            let mut pila = hijos[i].clone();
            let mut si = false;
            while let Some(q) = pila.pop() {
                si |= solo[q];
                pila.extend(hijos[q].iter().copied());
            }
            si
        };
        let colision = o.colisiones
            && !juego::es_vegetacion(&nombre)
            && !juego::es_vegetacion(tipo)
            && !(tipo.starts_with("escalera") && con_rampa)
            && tamano >= 0.4;
        if !colision {
            sin_colision.push(ruta(e, i));
        }
        // luz de los objetos que dan luz (braseros, antorchas…): en el centro de sus piezas emisivas
        let tiene_luz = e.luces.iter().any(|l| {
            let mut p = Some(l.nodo);
            while let Some(q) = p {
                if q == i {
                    return true;
                }
                p = e.nodos[q].padre;
            }
            false
        });
        if !tiene_luz && luces_fuego.len() < MAX_LUCES_FUEGO && juego::da_luz(&nombre) {
            let emite = |q: usize| {
                e.nodos[q]
                    .malla
                    .and_then(|m| e.mallas.get(m))
                    .is_some_and(|m| {
                        m.prims.iter().any(|p| {
                            p.material
                                .and_then(|x| e.materiales.get(x))
                                .is_some_and(|x| x.emision.iter().any(|&c| c > 0.05))
                        })
                    })
            };
            let fuego = caja_de(&hijos, &mundos, &cajas, e, i, &emite);
            let color = (0..n)
                .find(|&q| {
                    emite(q) && {
                        let mut p = Some(q);
                        let mut dentro = false;
                        while let Some(x) = p {
                            dentro |= x == i;
                            p = e.nodos[x].padre;
                        }
                        dentro
                    }
                })
                .and_then(|q| e.nodos[q].malla)
                .and_then(|m| e.mallas[m].prims.iter().find_map(|p| p.material))
                .and_then(|x| e.materiales.get(x))
                .map_or([1.0, 0.55, 0.2], |x| x.emision);
            let centro = match (fuego, caja) {
                (Some((a, b)), _) => [
                    (a[0] + b[0]) / 2.0,
                    (a[1] + b[1]) / 2.0 + 0.15,
                    (a[2] + b[2]) / 2.0,
                ],
                (None, Some((a, b))) => [(a[0] + b[0]) / 2.0, b[1] + 0.1, (a[2] + b[2]) / 2.0],
                (None, None) => [pos[0], pos[1] + 1.0, pos[2]],
            };
            let mut l = String::from("{\"nombre\":");
            json::texto(&mut l, &format!("Luz {nombre}"));
            l.push_str(",\"tipo\":\"point\",\"posicion\":");
            lista_num(&mut l, &a_unity(centro));
            l.push_str(",\"color\":");
            color_srgb(&mut l, color);
            l.push_str(",\"intensidad\":2,\"alcance\":8,\"de\":\"fuego\",\"ruta\":");
            json::texto(&mut l, &ruta(e, i));
            l.push('}');
            luces_fuego.push(l);
        }
        s.push_str("{\"ruta\":");
        json::texto(&mut s, &ruta(e, i));
        s.push_str(",\"nombre\":");
        json::texto(&mut s, &nd.nombre);
        s.push_str(",\"nombre_completo\":");
        json::texto(&mut s, &nombre);
        s.push_str(",\"datos\":");
        json::texto(&mut s, &nd.extras);
        s.push_str(",\"posicion\":");
        lista_num(&mut s, &a_unity(pos));
        s.push_str(",\"giroY\":");
        json::num(&mut s, if giro == 0.0 { 0.0 } else { -giro });
        s.push_str(",\"pendiente\":");
        json::num(&mut s, pendiente);
        s.push_str(if colision {
            ",\"colision\":true"
        } else {
            ",\"colision\":false"
        });
        match &jg {
            Some(j) => {
                s.push_str(",\"con_juego\":true,\"juego\":");
                juego::a_json(j, &mut s);
            }
            None => s.push_str(",\"con_juego\":false"),
        }
        match componentes::utilizable_de_extras(&ex) {
            Some(u) => {
                s.push_str(",\"con_utilizable\":true,\"utilizable\":");
                utilizable_unity(&mut s, &u);
            }
            None => s.push_str(",\"con_utilizable\":false"),
        }
        let prefab = prefabs < MAX_PREFABS && con_prefab(e, i);
        prefabs += usize::from(prefab);
        s.push_str(if prefab {
            ",\"prefab\":true}"
        } else {
            ",\"prefab\":false}"
        });
    }
    // vegetación suelta fuera de los objetos (piezas de una plantilla): sin colisión
    if o.colisiones {
        for i in 0..n {
            if e.nodos[i].malla.is_some()
                && !solo[i]
                && juego::es_vegetacion(&e.nodos[i].nombre)
                && !objs.contains(&i)
            {
                sin_colision.push(ruta(e, i));
            }
        }
    }
    s.push_str("],\"solo_colision\":");
    lista_textos(
        &mut s,
        &pr.solo_colision
            .iter()
            .map(|&i| ruta(e, i))
            .collect::<Vec<_>>(),
    );
    s.push_str(",\"sin_colision\":");
    lista_textos(&mut s, &sin_colision);
    s.push_str(",\"luces\":[");
    let mut primera = true;
    for l in &e.luces {
        let Some(m) = mundos.get(l.nodo) else {
            continue;
        };
        if !primera {
            s.push(',');
        }
        primera = false;
        s.push_str("{\"nombre\":");
        json::texto(&mut s, &l.nombre);
        s.push_str(",\"tipo\":");
        json::texto(&mut s, &l.tipo);
        s.push_str(",\"posicion\":");
        lista_num(&mut s, &a_unity([m[12], m[13], m[14]]));
        s.push_str(",\"color\":");
        color_srgb(&mut s, l.color);
        s.push_str(",\"intensidad\":");
        json::num(&mut s, l.intensidad);
        s.push_str(",\"alcance\":");
        json::num(&mut s, l.alcance);
        s.push_str(",\"de\":\"mapa\",\"ruta\":");
        json::texto(&mut s, &ruta(e, l.nodo));
        s.push('}');
    }
    for l in &luces_fuego {
        if !primera {
            s.push(',');
        }
        primera = false;
        s.push_str(l);
    }
    s.push_str("],\"efectos\":[");
    efectos(&mut s, e);
    s.push_str("],\"ambiente\":");
    let raiz_extras = e
        .nodos
        .iter()
        .find(|nd| {
            nd.padre.is_none()
                && (nd.extras.contains("oo_ambiente") || nd.extras.contains("oo_avisos"))
        })
        .and_then(|nd| json::leer(nd.extras.as_bytes()).ok())
        .unwrap_or(Valor::Nulo);
    ambiente(&mut s, raiz_extras.de("oo_ambiente"));
    // los avisos que el editor saca de su revisor (pasos estrechos delante de puertas, escaleras que no llegan al piso de arriba)
    avisos.extend(
        raiz_extras
            .de("oo_avisos")
            .lista()
            .iter()
            .filter_map(|v| v.texto())
            .take(200)
            .map(String::from),
    );
    let faltan = e
        .nodos
        .iter()
        .filter(|nd| nd.nombre.starts_with("FALTA_MODELO"))
        .count();
    if faltan > 0 {
        avisos.push(format!(
            "{faltan} modelos no se cargaron al exportar y quedaron como nodos vacíos FALTA_MODELO (no como cajas): vuelve a exportar cuando se vean en el editor"
        ));
    }
    s.push_str(",\"avisos\":");
    lista_textos(&mut s, &avisos);
    s.push_str("}\n");
    s
}

/// Todos los assets del paquete: (ruta en el proyecto, contenido, meta). En orden: carpetas, scripts, texturas, manifiesto y FBX.
/// Prepara antes la escena ([`preparar`]).
pub fn assets(e: &mut Escena, o: &Opciones) -> Vec<(String, Vec<u8>, String)> {
    let pr = preparar(e);
    let mut out = paquete_sin_fbx(e, o, &pr);
    let nombre = gltf::limpio(&o.nombre, "Mapa");
    let ruta_fbx = format!("Assets/MapCreator/{nombre}/{nombre}.fbx");
    // el FBX, girado para Unity (el manifiesto ya se escribió con la escena sin girar y `a_unity`)
    girar_para_unity(e);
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

/// Carpetas, scripts, texturas y manifiesto (todo menos el FBX).
fn paquete_sin_fbx(e: &Escena, o: &Opciones, pr: &Preparado) -> Vec<(String, Vec<u8>, String)> {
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
        manifiesto(e, &o, &carpeta, &ruta_fbx, &objs, pr).into_bytes(),
        meta_texto(&g),
    ));
    out
}

/// El `.unitypackage` (tar.gz). Toma la escena porque la prepara (terreno horneado, piezas de colisión).
pub fn escribir(mut e: Escena, o: &Opciones) -> Vec<u8> {
    let mut entradas: Vec<(String, Vec<u8>)> = Vec::new();
    for (ruta, datos, meta) in assets(&mut e, o) {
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
        let o = Opciones::nuevas("Mueble rojo", true);
        let b = escribir(e.clone(), &o);
        assert_eq!(
            b,
            escribir(e.clone(), &o),
            "el mismo mapa da el mismo paquete"
        );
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

    /// Manifiesto de un mapa con terreno en ladera (45°), una llave encima, un brasero, una escalera con rampa, una luz y ambiente.
    fn manifiesto_de_prueba() -> (json::Valor, Vec<(String, Vec<u8>, String)>) {
        use crate::gltf::{Luz, Malla, Material, Nodo, Primitiva};
        let mut e = terreno::pruebas::escena_terreno(1.0);
        e.nodos[0].extras = r##"{"oo_mapa":"x","oo_ambiente":{"hora":21,"astro":"luna","direccion":[0.5,0.6,-0.2],"intensidad":0.2,"color":"#9fb4ff","ambiente":{"cielo":"#2a3553","suelo":"#2a2824","intensidad":0.3},"cielo":{"arriba":"#0a1120","horizonte":"#1a2234"},"niebla":{"color":"#202630","cerca":10,"lejos":120}},"oo_avisos":["Delante de «Puerta 7» queda un paso de 45 cm (mínimo 80): lo estrecha «Capilla – candelabro del altar». Muévelo a un lado."]}"##.into();
        // cubo pequeño de 0,5 m (8 vértices basta para la caja)
        let mut cubo = Primitiva::default();
        for k in 0..8 {
            cubo.pos.push([
                if k & 1 == 0 { -0.25 } else { 0.25 },
                if k & 2 == 0 { 0.0 } else { 0.5 },
                if k & 4 == 0 { -0.25 } else { 0.25 },
            ]);
        }
        cubo.ind = vec![0, 1, 2];
        cubo.material = Some(0);
        let mut llama = cubo.clone();
        llama.material = Some(1);
        e.mallas.push(Malla {
            nombre: "cubo".into(),
            prims: vec![cubo],
        }); // 1
        e.mallas.push(Malla {
            nombre: "llama".into(),
            prims: vec![llama],
        }); // 2
        e.materiales.push(Material {
            nombre: "fuego".into(),
            emision: [1.0, 0.4, 0.1],
            ..Material::default()
        });
        let nodo =
            |nombre: &str, padre: usize, malla: Option<usize>, extras: &str, t: [f64; 3]| Nodo {
                nombre: nombre.into(),
                padre: Some(padre),
                local: mat::trs(t, [0.0, 0.0, 0.0, 1.0], [1.0; 3]),
                malla,
                extras: extras.into(),
                piel: None,
            };
        e.nodos.push(nodo("LLAVE_3_ab12c", 0, None, r#"{"oo_obj":true,"oo_tipo":"cofre_x","oo_nombre":"LLAVE 3","oo_doc":{"datos":{"x":-1,"y":-1,"z":0,"giroY":30}}}"#, [0.0; 3])); // 2
        e.nodos
            .push(nodo("pieza", 2, Some(1), "", [-1.0, -1.0, 0.0])); // 3
        e.nodos.push(nodo(
            "Brasero_del_patio",
            0,
            None,
            r#"{"oo_obj":true,"oo_nombre":"Brasero del patio"}"#,
            [0.0; 3],
        )); // 4
        e.nodos
            .push(nodo("cuenco", 4, Some(1), "", [3.0, 0.0, 3.0])); // 5
        e.nodos
            .push(nodo("llamas", 4, Some(2), "", [3.0, 0.5, 3.0])); // 6
        e.nodos.push(nodo(
            "Escalera_x",
            0,
            None,
            r#"{"oo_obj":true,"oo_tipo":"escalera","oo_doc":{"datos":{"x":5,"y":0,"z":5}}}"#,
            [0.0; 3],
        )); // 7
        e.nodos.push(nodo("pieza", 7, Some(1), "", [5.0, 0.0, 5.0])); // 8
        e.nodos.push(nodo(
            "Escalera_Colision-colonly",
            7,
            Some(1),
            "",
            [5.0, 0.0, 5.0],
        )); // 9
        e.nodos.push(nodo("Luz_1", 0, None, "", [2.0, 3.0, 4.0])); // 10
        e.luces.push(Luz {
            nodo: 10,
            nombre: "Luz_1".into(),
            tipo: "point".into(),
            color: [1.0; 3],
            intensidad: 1.5,
            alcance: 10.0,
        });
        let a = assets(&mut e, &Opciones::nuevas("Castillo", true));
        let m = a
            .iter()
            .find(|(r, _, _)| r.ends_with("/mapcreator.json"))
            .map(|(_, d, _)| d.clone())
            .unwrap_or_default();
        (json::leer(&m).unwrap_or(json::Valor::Nulo), a)
    }

    /// Utilizables y efectos en el manifiesto: una espada del catálogo con estela, un coche con faros y una niebla suelta.
    #[test]
    fn manifiesto_con_utilizables_y_efectos() {
        use crate::gltf::Nodo;
        let mut e = terreno::pruebas::escena_terreno(1.0);
        let nodo = |nombre: &str, extras: &str| Nodo {
            nombre: nombre.into(),
            padre: Some(0),
            local: mat::trs([0.0; 3], [0.0, 0.0, 0.0, 1.0], [1.0; 3]),
            malla: None,
            extras: extras.into(),
            piel: None,
        };
        e.nodos.push(nodo("Espada_1", r##"{"oo_obj":true,"oo_tipo":"utilizable","oo_nombre":"Espada","oo_doc":{"datos":{"subtipo":"espada","x":2,"y":0,"z":1,"giroY":0}},"utilizable":{"clase":"arma","dano":40},"efectos":[{"clase":"estela","p":[0.45,0,0],"fx":{"color":"#88ccff"}}]}"##));
        e.nodos.push(nodo("Coche_1", r#"{"oo_obj":true,"oo_tipo":"utilizable","oo_nombre":"Coche","oo_doc":{"datos":{"subtipo":"coche","x":10,"y":0,"z":0,"giroY":90}},"efectos":[{"clase":"foco","p":[2.2,0.7,0.6],"fx":{"alcance":30,"inclinacion":10}}]}"#));
        e.nodos.push(nodo("Niebla_1", r#"{"oo_obj":true,"oo_tipo":"efecto","oo_nombre":"Niebla del foso","oo_doc":{"datos":{"efecto":"niebla","x":0,"y":0,"z":0,"sx":8,"sy":3,"sz":6,"fx":{"densidad":0.7}}}}"#));
        e.nodos.push(nodo("Silla_1", r#"{"oo_obj":true,"oo_tipo":"objeto:silla","oo_nombre":"Silla","oo_doc":{"datos":{"x":4,"y":0,"z":4}}}"#));
        let a = assets(&mut e, &Opciones::nuevas("Prueba", true));
        let m = a
            .iter()
            .find(|(r, _, _)| r.ends_with("/mapcreator.json"))
            .map(|(_, d, _)| d.clone())
            .unwrap_or_default();
        let j = json::leer(&m).unwrap();
        let obj = |n: &str| {
            j.de("objetos")
                .lista()
                .iter()
                .find(|o| o.de("nombre_completo").texto() == Some(n))
                .cloned()
                .unwrap_or(json::Valor::Nulo)
        };
        let esp = obj("Espada");
        assert_eq!(esp.de("con_utilizable"), &json::Valor::Bool(true));
        let u = esp.de("utilizable");
        assert_eq!(u.de("clase").texto(), Some("arma"));
        assert_eq!(u.de("dano").num(), Some(40.0)); // lo propio gana
        assert_eq!(u.de("estela"), &json::Valor::Bool(true)); // del catálogo
                                                              // agarre de la espada [-0.38, 0, 0]: en Unity x no cambia
        assert_eq!(u.de("agarre").en(0).num(), Some(-0.38));
        let coche = obj("Coche").de("utilizable").clone();
        assert_eq!(coche.de("asientos").lista().len(), 4);
        assert_eq!(coche.de("asientos").en(0).de("p").en(2).num(), Some(-0.4)); // [{p}] para JsonUtility
        assert_eq!(coche.de("ruedas").en(0).de("p").en(0).num(), Some(1.4));
        assert_eq!(obj("Silla").de("con_utilizable"), &json::Valor::Bool(false));
        // efectos: estela (componente), faro (componente) y niebla (suelta)
        let ef = j.de("efectos").lista();
        assert_eq!(ef.len(), 3, "{ef:?}");
        let de = |c: &str| {
            ef.iter()
                .find(|x| x.de("clase").texto() == Some(c))
                .cloned()
                .unwrap_or(json::Valor::Nulo)
        };
        let estela = de("estela");
        assert_eq!(estela.de("componente"), &json::Valor::Bool(true));
        assert_eq!(estela.de("color").texto(), Some("#88ccff"));
        assert!(estela
            .de("ruta")
            .texto()
            .is_some_and(|r| r.ends_with("Espada_1")));
        let pos: Vec<f64> = estela
            .de("posicion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(pos, vec![2.45, 0.0, -1.0]);
        let faro = de("foco");
        assert_eq!(faro.de("alcance").num(), Some(30.0));
        assert_eq!(faro.de("giroY").num(), Some(-90.0));
        // coche girado 90°: el faro mira al norte (−Z del editor, +Z en Unity) y un poco hacia abajo
        let d: Vec<f64> = faro
            .de("direccion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert!(d[0].abs() < 1e-9 && d[1] < -0.1 && d[2] > 0.9, "{d:?}");
        let niebla = de("niebla");
        assert_eq!(niebla.de("componente"), &json::Valor::Bool(false));
        assert_eq!(niebla.de("densidad").num(), Some(0.7));
        let caja: Vec<f64> = niebla
            .de("caja")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(caja, vec![8.0, 3.0, 6.0]);
        assert_eq!(niebla.de("posicion").en(1).num(), Some(1.5));
    }

    #[test]
    fn manifiesto_para_unity() {
        let (j, a) = manifiesto_de_prueba();
        assert_eq!(j.de("version").num(), Some(2.0));
        assert!(j
            .de("ejes")
            .texto()
            .unwrap_or("")
            .contains("z de Unity = −z"));
        // terreno horneado: material «Terreno» con su PNG en el paquete
        let t = j
            .de("materiales")
            .lista()
            .iter()
            .find(|m| m.de("terreno") == &json::Valor::Bool(true));
        assert!(t.is_some_and(|m| m.de("nombre").texto() == Some("Terreno")
            && m.de("textura")
                .texto()
                .is_some_and(|x| x.ends_with("/Texturas/Terreno.png"))
            && m.de("colorDeVertices") == &json::Valor::Bool(false)));
        assert!(a
            .iter()
            .any(|(r, d, _)| r.ends_with("/Texturas/Terreno.png") && d.starts_with(b"\x89PNG")));
        // la llave: ejes de Unity (z → −z, giro → −giro), datos de juego y aviso por la ladera de 45°
        let obj = |n: &str| {
            j.de("objetos")
                .lista()
                .iter()
                .find(|o| o.de("nombre_completo").texto() == Some(n))
                .cloned()
                .unwrap_or(json::Valor::Nulo)
        };
        let llave = obj("LLAVE 3");
        let pos: Vec<f64> = llave
            .de("posicion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(pos, vec![-1.0, -1.0, 0.0]);
        assert_eq!(llave.de("giroY").num(), Some(-30.0));
        assert_eq!(llave.de("juego").de("rol").texto(), Some("llave"));
        assert_eq!(llave.de("juego").de("llave").num(), Some(3.0));
        assert_eq!(llave.de("pendiente").num(), Some(45.0));
        let avisos: Vec<&str> = j
            .de("avisos")
            .lista()
            .iter()
            .filter_map(|v| v.texto())
            .collect();
        assert!(
            avisos
                .iter()
                .any(|x| x.contains("LLAVE 3") && x.contains("45°")),
            "{avisos:?}"
        );
        assert!(
            avisos
                .iter()
                .any(|x| x.contains("Puerta 7") && x.contains("45 cm")),
            "los avisos del revisor del editor pasan al manifiesto: {avisos:?}"
        );
        // la escalera: su rampa queda como solo colisión (sin «-colonly») y los peldaños sin colisión
        let solo: Vec<&str> = j
            .de("solo_colision")
            .lista()
            .iter()
            .filter_map(|v| v.texto())
            .collect();
        assert_eq!(solo, vec!["Mapa/Escalera_x/Escalera_Colision"]);
        let sin: Vec<&str> = j
            .de("sin_colision")
            .lista()
            .iter()
            .filter_map(|v| v.texto())
            .collect();
        assert!(sin.contains(&"Mapa/Escalera_x"), "{sin:?}");
        assert_eq!(
            obj("Brasero del patio").de("colision"),
            &json::Valor::Bool(true)
        );
        // luces: la del mapa y la del brasero (en sus llamas), en ejes de Unity
        let luces = j.de("luces").lista();
        assert_eq!(luces.len(), 2);
        let p0: Vec<f64> = luces[0]
            .de("posicion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(p0, vec![2.0, 3.0, -4.0]);
        assert_eq!(luces[1].de("de").texto(), Some("fuego"));
        let p1: Vec<f64> = luces[1]
            .de("posicion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(p1, vec![3.0, 0.9, -3.0]);
        // ambiente con la dirección en ejes de Unity
        let am = j.de("ambiente");
        assert_eq!(am.de("hay"), &json::Valor::Bool(true));
        assert_eq!(am.de("astro").texto(), Some("luna"));
        let d: Vec<f64> = am
            .de("direccion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(d, vec![0.5, 0.6, 0.2]);
        assert_eq!(am.de("niebla"), &json::Valor::Bool(true));
        assert_eq!(am.de("niebla_lejos").num(), Some(120.0));
        assert_eq!(j.de("prefabs_objetos"), &json::Valor::Bool(false));
    }

    #[test]
    fn llave_en_llano_no_avisa() {
        // el mismo mapa con el terreno plano: la llave no avisa
        let mut e = terreno::pruebas::escena_terreno(0.0);
        e.nodos.push(gltf::Nodo {
            nombre: "LLAVE_3".into(),
            padre: Some(0),
            local: mat::IDENTIDAD,
            malla: None,
            extras:
                r#"{"oo_obj":true,"oo_nombre":"LLAVE 3","oo_doc":{"datos":{"x":-1,"y":0,"z":0}}}"#
                    .into(),
            piel: None,
        });
        let a = assets(&mut e, &Opciones::nuevas("Llano", true));
        let m = a
            .iter()
            .find(|(r, _, _)| r.ends_with("/mapcreator.json"))
            .map(|(_, d, _)| d.clone())
            .unwrap_or_default();
        let j = json::leer(&m).unwrap_or(json::Valor::Nulo);
        assert!(j.de("avisos").lista().is_empty(), "{:?}", j.de("avisos"));
        assert_eq!(j.de("ambiente").de("hay"), &json::Valor::Bool(false));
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

    /// Lo que hace Unity al importar el FBX: invertir X (mano derecha → izquierda).
    fn unity_importa(v: [f64; 3]) -> [f64; 3] {
        [-v[0], v[1], v[2]]
    }

    #[test]
    fn llave_1_en_unity_queda_donde_dice_el_manifiesto_y_sin_espejo() {
        // LLAVE 1 en el editor en x = −30, z = 12, girada 30°; su malla es un triángulo «hacia la derecha» (asimétrico)
        let mut e = Escena::default();
        e.nodos.push(gltf::Nodo {
            nombre: "Mapa".into(),
            padre: None,
            local: mat::IDENTIDAD,
            malla: None,
            extras: String::new(),
            piel: None,
        });
        let q = [
            0.0,
            (15f64).to_radians().sin(),
            0.0,
            (15f64).to_radians().cos(),
        ];
        e.nodos.push(gltf::Nodo {
            nombre: "LLAVE_1".into(),
            padre: Some(0),
            local: mat::trs([-30.0, 1.0, 12.0], q, [1.0; 3]),
            malla: Some(0),
            extras: r#"{"oo_obj":true,"oo_nombre":"LLAVE 1","oo_doc":{"datos":{"x":-30,"y":1,"z":12,"giroY":30}}}"#.into(),
            piel: None,
        });
        e.mallas.push(gltf::Malla {
            nombre: "llave".into(),
            prims: vec![gltf::Primitiva {
                pos: vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, -2.0]],
                nor: vec![[0.0, 1.0, 0.0]; 3],
                ind: vec![0, 1, 2],
                ..gltf::Primitiva::default()
            }],
        });
        let a = assets(&mut e, &Opciones::nuevas("Castillo", false));
        let man = json::leer(
            &a.iter()
                .find(|(r, _, _)| r.ends_with("mapcreator.json"))
                .map(|(_, d, _)| d.clone())
                .unwrap_or_default(),
        )
        .unwrap_or(json::Valor::Nulo);
        let llave = man
            .de("objetos")
            .lista()
            .iter()
            .find(|o| o.de("nombre_completo").texto() == Some("LLAVE 1"))
            .cloned()
            .unwrap_or(json::Valor::Nulo);
        let pos: Vec<f64> = llave
            .de("posicion")
            .lista()
            .iter()
            .filter_map(|v| v.num())
            .collect();
        assert_eq!(pos, vec![-30.0, 1.0, -12.0], "x igual que en el editor");
        assert_eq!(llave.de("giroY").num(), Some(-30.0));
        // el FBX del paquete, leído como lo lee Unity
        let fbx_b = a
            .iter()
            .find(|(r, _, _)| r.ends_with(".fbx"))
            .map(|(_, d, _)| d.clone())
            .unwrap_or_default();
        let (_, raiz) = fbx::leer(&fbx_b).unwrap();
        let objs = raiz.iter().find(|n| n.nombre == "Objects").unwrap();
        let modelo = objs
            .hijos
            .iter()
            .find(|n| {
                n.nombre == "Model"
                    && n.props
                        .iter()
                        .any(|p| matches!(p, fbx::Prop::S(x) if x.starts_with("LLAVE_1")))
            })
            .unwrap();
        let p70 = modelo.hijo("Properties70").unwrap();
        let lcl = |nombre: &str| -> [f64; 3] {
            let p = p70
                .hijos
                .iter()
                .find(|p| matches!(p.props.first(), Some(fbx::Prop::S(x)) if x == nombre))
                .unwrap();
            let d: Vec<f64> = p
                .props
                .iter()
                .filter_map(|x| match x {
                    fbx::Prop::D(v) => Some(*v),
                    _ => None,
                })
                .collect();
            [d[0], d[1], d[2]]
        };
        let t = unity_importa(lcl("Lcl Translation"));
        assert!(
            (t[0] + 30.0).abs() < 1e-9 && (t[1] - 1.0).abs() < 1e-9 && (t[2] + 12.0).abs() < 1e-9,
            "{t:?}"
        );
        // giro: el FBX lleva 30° y Unity, al invertir X, lo deja en −30° (el giroY del manifiesto)
        let r = lcl("Lcl Rotation");
        assert!(
            (r[1] - 30.0).abs() < 1e-6 && r[0].abs() < 1e-6 && r[2].abs() < 1e-6,
            "{r:?}"
        );
        // la malla en Unity: el triángulo sigue «hacia la derecha» (mismo sentido de giro visto desde arriba) = sin espejo
        let geo = objs.hijos.iter().find(|n| n.nombre == "Geometry").unwrap();
        let v: Vec<f64> = match geo.hijo("Vertices").and_then(|n| n.props.first()) {
            Some(fbx::Prop::Di(v)) => v.clone(),
            otro => panic!("{otro:?}"),
        };
        let u: Vec<[f64; 3]> = v
            .chunks(3)
            .map(|c| unity_importa([c[0], c[1], c[2]]))
            .collect();
        // editor: (0,0,0) (1,0,0) (0,0,−2); en Unity tiene que ser el editor con z → −z: (0,0,0) (1,0,0) (0,0,2)
        assert_eq!(u, vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 2.0]]);
        // y la normal sigue hacia arriba
        let n: Vec<f64> = match geo
            .hijo("LayerElementNormal")
            .and_then(|l| l.hijo("Normals"))
            .and_then(|n| n.props.first())
        {
            Some(fbx::Prop::Di(v)) => v.clone(),
            otro => panic!("{otro:?}"),
        };
        assert!((n[1] - 1.0).abs() < 1e-9);
    }
}
