//! Escritor de FBX binario 7.4 (el que abren Unity, Unreal, Blender y Maya).
//!
//! De una [`Escena`] (leída de un GLB) escribe:
//! - la jerarquía de nodos (`Model`, con traslación, rotación XYZ y escala locales; los que no tienen malla son `Null`);
//! - una `Geometry` por malla: vértices, polígonos (triángulos), normales y UV por esquina, color por vértice y el material de cada
//!   triángulo (varias primitivas de una malla son una sola geometría con varios materiales);
//! - materiales Phong (color difuso en sRGB, emisión, opacidad, brillo) y sus texturas (color → `DiffuseColor`, normal → `NormalMap`),
//!   con la imagen **incrustada** en el `Video` (`Content`) o solo referenciada por nombre de archivo (para el .unitypackage);
//! - unidades en metros (`UnitScaleFactor` = 100 cm), Y arriba, la misma orientación que glTF.
//!
//! Formato binario: cabecera «Kaydara FBX Binary», nodos con desplazamientos de 32 bits (7.4), propiedades tipadas
//! (`I` i32, `L` i64, `D` f64, `S` texto, `R` bytes, `d`/`i` listas sin comprimir) y el pie fijo que esperan los lectores de Autodesk.

use crate::gltf::{Alfa, Escena};
use crate::mat;

pub const VERSION: u32 = 7400;
const CABECERA: &[u8] = b"Kaydara FBX Binary  \x00\x1a\x00";
/// Los mismos que usa Blender: el lector de Autodesk comprueba que FileId y CreationTime van juntos.
const FILE_ID: [u8; 16] = [
    0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1,
];
const CREATION_TIME: &str = "1970-01-01 10:00:00:000";
const PIE_ID: [u8; 16] = [
    0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e,
];
const PIE_FIN: [u8; 16] = [
    0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b,
];
/// Registro nulo de 7.4: tres u32 y un u8 a cero.
const NULO: [u8; 13] = [0; 13];

/// Una propiedad de un nodo FBX.
#[derive(Debug, Clone, PartialEq)]
pub enum Prop {
    Bool(bool),
    I(i32),
    L(i64),
    F(f32),
    D(f64),
    S(String),
    R(Vec<u8>),
    Di(Vec<f64>),
    Ii(Vec<i32>),
    Li(Vec<i64>),
    Fi(Vec<f32>),
}

/// Un nodo FBX: nombre, propiedades e hijos.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Nodo {
    pub nombre: String,
    pub props: Vec<Prop>,
    pub hijos: Vec<Nodo>,
}

impl Nodo {
    pub fn nuevo(nombre: &str, props: Vec<Prop>) -> Nodo {
        Nodo {
            nombre: nombre.into(),
            props,
            hijos: Vec::new(),
        }
    }
    fn con(mut self, hijos: Vec<Nodo>) -> Nodo {
        self.hijos = hijos;
        self
    }
    /// Primer hijo con ese nombre.
    pub fn hijo(&self, n: &str) -> Option<&Nodo> {
        self.hijos.iter().find(|h| h.nombre == n)
    }
}

fn s(t: &str) -> Prop {
    Prop::S(t.into())
}
/// «Nombre\x00\x01Clase», como guarda FBX los nombres de objeto.
fn nombre_clase(nombre: &str, clase: &str) -> Prop {
    Prop::S(format!("{nombre}\u{0}\u{1}{clase}"))
}
fn p(nombre: &str, tipo: &str, etiqueta: &str, banderas: &str, valores: Vec<Prop>) -> Nodo {
    let mut v = vec![s(nombre), s(tipo), s(etiqueta), s(banderas)];
    v.extend(valores);
    Nodo::nuevo("P", v)
}
fn p_int(n: &str, v: i32) -> Nodo {
    p(n, "int", "Integer", "", vec![Prop::I(v)])
}
fn p_enum(n: &str, v: i32) -> Nodo {
    p(n, "enum", "", "", vec![Prop::I(v)])
}
fn p_double(n: &str, v: f64) -> Nodo {
    p(n, "double", "Number", "", vec![Prop::D(v)])
}
fn p_color(n: &str, c: [f64; 3]) -> Nodo {
    p(
        n,
        "Color",
        "",
        "A",
        vec![Prop::D(c[0]), Prop::D(c[1]), Prop::D(c[2])],
    )
}
fn p_numero(n: &str, v: f64) -> Nodo {
    p(n, "Number", "", "A", vec![Prop::D(v)])
}
fn p_vec(n: &str, v: [f64; 3]) -> Nodo {
    p(
        n,
        n,
        "",
        "A",
        vec![Prop::D(v[0]), Prop::D(v[1]), Prop::D(v[2])],
    )
}
fn props70(v: Vec<Nodo>) -> Nodo {
    Nodo::nuevo("Properties70", vec![]).con(v)
}
fn uno(n: &str, v: Prop) -> Nodo {
    Nodo::nuevo(n, vec![v])
}

// ───────────── codificación binaria ─────────────

fn prop_bytes(out: &mut Vec<u8>, pr: &Prop) {
    fn lista<T: Copy>(
        out: &mut Vec<u8>,
        tipo: u8,
        v: &[T],
        tam: usize,
        a_bytes: impl Fn(T) -> Vec<u8>,
    ) {
        let mut crudo = Vec::with_capacity(v.len() * tam);
        for x in v {
            crudo.extend_from_slice(&a_bytes(*x));
        }
        out.push(tipo);
        out.extend_from_slice(&(v.len() as u32).to_le_bytes());
        // listas grandes con zlib (como Blender y el SDK de Autodesk), si gana
        let z = if crudo.len() >= 128 {
            crate::deflate::zlib(&crudo)
        } else {
            Vec::new()
        };
        let (codif, datos) = if !z.is_empty() && z.len() < crudo.len() {
            (1u32, &z)
        } else {
            (0u32, &crudo)
        };
        out.extend_from_slice(&codif.to_le_bytes());
        out.extend_from_slice(&(datos.len() as u32).to_le_bytes());
        out.extend_from_slice(datos);
    }
    match pr {
        Prop::Bool(b) => {
            out.push(b'C');
            out.push(u8::from(*b));
        }
        Prop::I(v) => {
            out.push(b'I');
            out.extend_from_slice(&v.to_le_bytes());
        }
        Prop::L(v) => {
            out.push(b'L');
            out.extend_from_slice(&v.to_le_bytes());
        }
        Prop::F(v) => {
            out.push(b'F');
            out.extend_from_slice(&v.to_le_bytes());
        }
        Prop::D(v) => {
            out.push(b'D');
            out.extend_from_slice(&v.to_le_bytes());
        }
        Prop::S(t) => {
            out.push(b'S');
            out.extend_from_slice(&(t.len() as u32).to_le_bytes());
            out.extend_from_slice(t.as_bytes());
        }
        Prop::R(b) => {
            out.push(b'R');
            out.extend_from_slice(&(b.len() as u32).to_le_bytes());
            out.extend_from_slice(b);
        }
        Prop::Di(v) => lista(out, b'd', v, 8, |x: f64| x.to_le_bytes().to_vec()),
        Prop::Ii(v) => lista(out, b'i', v, 4, |x: i32| x.to_le_bytes().to_vec()),
        Prop::Li(v) => lista(out, b'l', v, 8, |x: i64| x.to_le_bytes().to_vec()),
        Prop::Fi(v) => lista(out, b'f', v, 4, |x: f32| x.to_le_bytes().to_vec()),
    }
}

fn nodo_bytes(out: &mut Vec<u8>, n: &Nodo) {
    let ini = out.len();
    out.extend_from_slice(&[0u8; 12]); // fin, número de propiedades, largo de las propiedades (se rellenan después)
    let nombre = n.nombre.as_bytes();
    out.push(nombre.len().min(255) as u8);
    out.extend_from_slice(&nombre[..nombre.len().min(255)]);
    let ini_props = out.len();
    for pr in &n.props {
        prop_bytes(out, pr);
    }
    let largo_props = out.len() - ini_props;
    for h in &n.hijos {
        nodo_bytes(out, h);
    }
    // registro nulo al final de los hijos (y en los nodos vacíos, como el SDK)
    if !n.hijos.is_empty() || n.props.is_empty() {
        out.extend_from_slice(&NULO);
    }
    let fin = out.len() as u32;
    out[ini..ini + 4].copy_from_slice(&fin.to_le_bytes());
    out[ini + 4..ini + 8].copy_from_slice(&(n.props.len() as u32).to_le_bytes());
    out[ini + 8..ini + 12].copy_from_slice(&(largo_props as u32).to_le_bytes());
}

/// Escribe un documento FBX binario con esos nodos de primer nivel.
pub fn codificar(raiz: &[Nodo]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 << 16);
    out.extend_from_slice(CABECERA);
    out.extend_from_slice(&VERSION.to_le_bytes());
    for n in raiz {
        nodo_bytes(&mut out, n);
    }
    out.extend_from_slice(&NULO);
    out.extend_from_slice(&PIE_ID);
    out.extend_from_slice(&[0u8; 4]);
    let relleno = match out.len() % 16 {
        0 => 16,
        r => 16 - r,
    };
    out.extend(core::iter::repeat_n(0u8, relleno));
    out.extend_from_slice(&VERSION.to_le_bytes());
    out.extend_from_slice(&[0u8; 120]);
    out.extend_from_slice(&PIE_FIN);
    out
}

// ───────────── de la escena a nodos FBX ─────────────

/// Cómo van las texturas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Texturas {
    /// Dentro del FBX (Blender, Unreal y Unity las encuentran sin más archivos).
    Incrustadas,
    /// Solo el nombre, en esta carpeta relativa (p. ej. «Texturas/»): el .unitypackage las lleva aparte.
    Referenciadas(&'static str),
}

/// Opciones del FBX.
#[derive(Debug, Clone)]
pub struct Opciones {
    pub texturas: Texturas,
    pub creador: String,
}

impl Default for Opciones {
    fn default() -> Self {
        Opciones {
            texturas: Texturas::Incrustadas,
            creador: "Map Creator".into(),
        }
    }
}

fn cabecera(creador: &str) -> Vec<Nodo> {
    let fecha = Nodo::nuevo("CreationTimeStamp", vec![]).con(vec![
        uno("Version", Prop::I(1000)),
        uno("Year", Prop::I(1970)),
        uno("Month", Prop::I(1)),
        uno("Day", Prop::I(1)),
        uno("Hour", Prop::I(10)),
        uno("Minute", Prop::I(0)),
        uno("Second", Prop::I(0)),
        uno("Millisecond", Prop::I(0)),
    ]);
    let info = Nodo::nuevo(
        "SceneInfo",
        vec![nombre_clase("GlobalInfo", "SceneInfo"), s("UserData")],
    )
    .con(vec![
        uno("Type", s("UserData")),
        uno("Version", Prop::I(100)),
        Nodo::nuevo("MetaData", vec![]).con(vec![
            uno("Version", Prop::I(100)),
            uno("Title", s("")),
            uno("Subject", s("")),
            uno("Author", s("")),
            uno("Keywords", s("")),
            uno("Revision", s("")),
            uno("Comment", s("")),
        ]),
        props70(vec![
            p("DocumentUrl", "KString", "Url", "", vec![s("mapa.fbx")]),
            p("SrcDocumentUrl", "KString", "Url", "", vec![s("mapa.fbx")]),
            p("Original", "Compound", "", "", vec![]),
            p(
                "Original|ApplicationVendor",
                "KString",
                "",
                "",
                vec![s("Map Creator")],
            ),
            p(
                "Original|ApplicationName",
                "KString",
                "",
                "",
                vec![s(creador)],
            ),
            p(
                "Original|ApplicationVersion",
                "KString",
                "",
                "",
                vec![s("1")],
            ),
        ]),
    ]);
    vec![
        Nodo::nuevo("FBXHeaderExtension", vec![]).con(vec![
            uno("FBXHeaderVersion", Prop::I(1003)),
            uno("FBXVersion", Prop::I(VERSION as i32)),
            uno("EncryptionType", Prop::I(0)),
            fecha,
            uno("Creator", s(creador)),
            info,
        ]),
        uno("FileId", Prop::R(FILE_ID.to_vec())),
        uno("CreationTime", s(CREATION_TIME)),
        uno("Creator", s(creador)),
        Nodo::nuevo("GlobalSettings", vec![]).con(vec![
            uno("Version", Prop::I(1000)),
            props70(vec![
                p_int("UpAxis", 1),
                p_int("UpAxisSign", 1),
                p_int("FrontAxis", 2),
                p_int("FrontAxisSign", 1),
                p_int("CoordAxis", 0),
                p_int("CoordAxisSign", 1),
                p_int("OriginalUpAxis", 1),
                p_int("OriginalUpAxisSign", 1),
                p_double("UnitScaleFactor", 100.0),
                p_double("OriginalUnitScaleFactor", 100.0),
                p(
                    "AmbientColor",
                    "ColorRGB",
                    "Color",
                    "",
                    vec![Prop::D(0.0), Prop::D(0.0), Prop::D(0.0)],
                ),
                p(
                    "DefaultCamera",
                    "KString",
                    "",
                    "",
                    vec![s("Producer Perspective")],
                ),
                p_enum("TimeMode", 11),
                p("TimeSpanStart", "KTime", "Time", "", vec![Prop::L(0)]),
                p(
                    "TimeSpanStop",
                    "KTime",
                    "Time",
                    "",
                    vec![Prop::L(46_186_158_000)],
                ),
                p_double("CustomFrameRate", 24.0),
            ]),
        ]),
    ]
}

struct Ids(i64);
impl Ids {
    fn nuevo(&mut self) -> i64 {
        self.0 += 1;
        self.0
    }
}

/// Geometría FBX de una malla glTF (todas sus primitivas juntas). Devuelve el nodo y la lista de materiales por ranura.
fn geometria(id: i64, nombre: &str, m: &crate::gltf::Malla) -> (Nodo, Vec<Option<usize>>) {
    let mut ranuras: Vec<Option<usize>> = Vec::new();
    for pr in &m.prims {
        if !ranuras.contains(&pr.material) {
            ranuras.push(pr.material);
        }
    }
    let (mut vert, mut poli, mut nor, mut uv, mut uv_i, mut col, mut col_i, mut mats) = (
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    );
    let hay_nor = m.prims.iter().all(|p| !p.nor.is_empty());
    let hay_uv = m.prims.iter().any(|p| !p.uv.is_empty());
    let hay_col = m.prims.iter().any(|p| !p.col.is_empty());
    let mut base = 0i32;
    for pr in &m.prims {
        let ranura = ranuras.iter().position(|r| *r == pr.material).unwrap_or(0) as i32;
        for v in &pr.pos {
            vert.extend_from_slice(&[v[0] as f64, v[1] as f64, v[2] as f64]);
        }
        let n = pr.pos.len();
        for (k, t) in pr.ind.chunks(3).enumerate() {
            let _ = k;
            for (c, &i) in t.iter().enumerate() {
                let g = base + i as i32;
                poli.push(if c == 2 { -g - 1 } else { g });
                if hay_nor {
                    let v = pr.nor.get(i as usize).copied().unwrap_or([0.0, 1.0, 0.0]);
                    nor.extend_from_slice(&[v[0] as f64, v[1] as f64, v[2] as f64]);
                }
                if hay_uv {
                    uv_i.push(if pr.uv.is_empty() { 0 } else { g });
                }
                if hay_col {
                    col_i.push(if pr.col.is_empty() { 0 } else { g });
                }
            }
            mats.push(ranura);
        }
        if hay_uv {
            for k in 0..n {
                let t = pr.uv.get(k).copied().unwrap_or([0.0, 0.0]);
                uv.extend_from_slice(&[t[0] as f64, 1.0 - t[1] as f64]); // FBX: origen abajo a la izquierda
            }
        }
        if hay_col {
            for k in 0..n {
                let c = pr.col.get(k).copied().unwrap_or([1.0; 4]);
                col.extend_from_slice(&[
                    mat::a_srgb(c[0] as f64),
                    mat::a_srgb(c[1] as f64),
                    mat::a_srgb(c[2] as f64),
                    c[3] as f64,
                ]);
            }
        }
        base += n as i32;
    }
    let mut hijos = vec![
        props70(vec![]),
        uno("GeometryVersion", Prop::I(124)),
        uno("Vertices", Prop::Di(vert)),
        uno("PolygonVertexIndex", Prop::Ii(poli)),
    ];
    let mut capa = vec![uno("Version", Prop::I(100))];
    let elemento = |tipo: &str| {
        Nodo::nuevo("LayerElement", vec![])
            .con(vec![uno("Type", s(tipo)), uno("TypedIndex", Prop::I(0))])
    };
    if hay_nor {
        hijos.push(
            Nodo::nuevo("LayerElementNormal", vec![Prop::I(0)]).con(vec![
                uno("Version", Prop::I(101)),
                uno("Name", s("")),
                uno("MappingInformationType", s("ByPolygonVertex")),
                uno("ReferenceInformationType", s("Direct")),
                uno("Normals", Prop::Di(nor)),
            ]),
        );
        capa.push(elemento("LayerElementNormal"));
    }
    if hay_col {
        hijos.push(Nodo::nuevo("LayerElementColor", vec![Prop::I(0)]).con(vec![
            uno("Version", Prop::I(101)),
            uno("Name", s("Color")),
            uno("MappingInformationType", s("ByPolygonVertex")),
            uno("ReferenceInformationType", s("IndexToDirect")),
            uno("Colors", Prop::Di(col)),
            uno("ColorIndex", Prop::Ii(col_i)),
        ]));
        capa.push(elemento("LayerElementColor"));
    }
    if hay_uv {
        hijos.push(Nodo::nuevo("LayerElementUV", vec![Prop::I(0)]).con(vec![
            uno("Version", Prop::I(101)),
            uno("Name", s("UVMap")),
            uno("MappingInformationType", s("ByPolygonVertex")),
            uno("ReferenceInformationType", s("IndexToDirect")),
            uno("UV", Prop::Di(uv)),
            uno("UVIndex", Prop::Ii(uv_i)),
        ]));
        capa.push(elemento("LayerElementUV"));
    }
    let todos_iguales = mats.iter().all(|&m| m == 0);
    hijos.push(
        Nodo::nuevo("LayerElementMaterial", vec![Prop::I(0)]).con(vec![
            uno("Version", Prop::I(101)),
            uno("Name", s("")),
            uno(
                "MappingInformationType",
                s(if todos_iguales {
                    "AllSame"
                } else {
                    "ByPolygon"
                }),
            ),
            uno("ReferenceInformationType", s("IndexToDirect")),
            uno(
                "Materials",
                Prop::Ii(if todos_iguales { vec![0] } else { mats }),
            ),
        ]),
    );
    capa.push(elemento("LayerElementMaterial"));
    hijos.push(Nodo::nuevo("Layer", vec![Prop::I(0)]).con(capa));
    (
        Nodo::nuevo(
            "Geometry",
            vec![Prop::L(id), nombre_clase(nombre, "Geometry"), s("Mesh")],
        )
        .con(hijos),
        ranuras,
    )
}

/// Pasa la escena a FBX binario.
pub fn escribir(e: &Escena, o: &Opciones) -> Vec<u8> {
    let mut ids = Ids(1_000_000);
    let mut objetos: Vec<Nodo> = Vec::new();
    let mut conex: Vec<Nodo> = Vec::new();
    let oo = |hijo: i64, padre: i64| Nodo::nuevo("C", vec![s("OO"), Prop::L(hijo), Prop::L(padre)]);
    let op = |hijo: i64, padre: i64, prop: &str| {
        Nodo::nuevo("C", vec![s("OP"), Prop::L(hijo), Prop::L(padre), s(prop)])
    };

    // vídeos y texturas: uno por imagen
    let mut tex_id: Vec<i64> = Vec::new();
    for im in &e.imagenes {
        let (vid, tid) = (ids.nuevo(), ids.nuevo());
        let nombre = im
            .archivo
            .rsplit_once('.')
            .map_or(im.archivo.as_str(), |x| x.0)
            .to_string();
        let ruta = match o.texturas {
            Texturas::Incrustadas => im.archivo.clone(),
            Texturas::Referenciadas(carpeta) => format!("{carpeta}{}", im.archivo),
        };
        let mut video = vec![
            uno("Type", s("Clip")),
            props70(vec![p("Path", "KString", "XRefUrl", "", vec![s(&ruta)])]),
            uno("UseMipMap", Prop::I(0)),
            uno("Filename", s(&ruta)),
            uno("RelativeFilename", s(&ruta)),
        ];
        if o.texturas == Texturas::Incrustadas {
            video.push(uno("Content", Prop::R(im.datos.clone())));
        }
        objetos.push(
            Nodo::nuevo(
                "Video",
                vec![Prop::L(vid), nombre_clase(&nombre, "Video"), s("Clip")],
            )
            .con(video),
        );
        objetos.push(
            Nodo::nuevo(
                "Texture",
                vec![Prop::L(tid), nombre_clase(&nombre, "Texture"), s("")],
            )
            .con(vec![
                uno("Type", s("TextureVideoClip")),
                uno("Version", Prop::I(202)),
                uno("TextureName", nombre_clase(&nombre, "Texture")),
                props70(vec![p("UseMaterial", "bool", "", "", vec![Prop::I(1)])]),
                uno("Media", nombre_clase(&nombre, "Video")),
                uno("FileName", s(&ruta)),
                uno("RelativeFilename", s(&ruta)),
                Nodo::nuevo("ModelUVTranslation", vec![Prop::D(0.0), Prop::D(0.0)]),
                Nodo::nuevo("ModelUVScaling", vec![Prop::D(1.0), Prop::D(1.0)]),
                uno("Texture_Alpha_Source", s("None")),
                Nodo::nuevo(
                    "Cropping",
                    vec![Prop::I(0), Prop::I(0), Prop::I(0), Prop::I(0)],
                ),
            ]),
        );
        conex.push(oo(vid, tid));
        tex_id.push(tid);
    }

    // materiales (y uno por defecto para lo que no tiene)
    let mut mat_id: Vec<i64> = Vec::new();
    for m in &e.materiales {
        let id = ids.nuevo();
        let c = [
            mat::a_srgb(m.color[0]),
            mat::a_srgb(m.color[1]),
            mat::a_srgb(m.color[2]),
        ];
        let em = [
            mat::a_srgb(m.emision[0]),
            mat::a_srgb(m.emision[1]),
            mat::a_srgb(m.emision[2]),
        ];
        let opacidad = if m.alfa == Alfa::Opaco {
            1.0
        } else {
            m.color[3].clamp(0.0, 1.0)
        };
        let brillo = (1.0 - m.rugosidad).powi(2) * 100.0 + 2.0;
        objetos.push(
            Nodo::nuevo(
                "Material",
                vec![Prop::L(id), nombre_clase(&m.nombre, "Material"), s("")],
            )
            .con(vec![
                uno("Version", Prop::I(102)),
                uno("ShadingModel", s("phong")),
                uno("MultiLayer", Prop::I(0)),
                props70(vec![
                    p_color("DiffuseColor", c),
                    p_numero("DiffuseFactor", 1.0),
                    p_color("EmissiveColor", em),
                    p_numero(
                        "EmissiveFactor",
                        if em.iter().any(|x| *x > 0.0) {
                            1.0
                        } else {
                            0.0
                        },
                    ),
                    p_color("AmbientColor", [0.0, 0.0, 0.0]),
                    p_color(
                        "SpecularColor",
                        [
                            0.2 + 0.6 * m.metal,
                            0.2 + 0.6 * m.metal,
                            0.2 + 0.6 * m.metal,
                        ],
                    ),
                    p_numero("SpecularFactor", 1.0 - m.rugosidad * 0.8),
                    p_numero("ShininessExponent", brillo),
                    p_numero("ReflectionFactor", m.metal),
                    p_numero("TransparencyFactor", 1.0 - opacidad),
                    p_numero("Opacity", opacidad),
                    p_color("Diffuse", c),
                    p_color("Emissive", em),
                    p_numero("Shininess", brillo),
                ]),
            ]),
        );
        if let Some(t) = m.textura.and_then(|t| tex_id.get(t)) {
            conex.push(op(*t, id, "DiffuseColor"));
        }
        if let Some(t) = m.normal.and_then(|t| tex_id.get(t)) {
            conex.push(op(*t, id, "NormalMap"));
        }
        mat_id.push(id);
    }
    let mut defecto: Option<i64> = None;

    // geometrías (una por malla usada)
    let mut geo_id: Vec<Option<(i64, Vec<Option<usize>>)>> = vec![None; e.mallas.len()];
    for n in &e.nodos {
        if let Some(mi) = n.malla {
            if geo_id[mi].is_none() && !e.mallas[mi].prims.is_empty() {
                let id = ids.nuevo();
                let (nodo, ranuras) = geometria(id, &e.mallas[mi].nombre, &e.mallas[mi]);
                objetos.push(nodo);
                geo_id[mi] = Some((id, ranuras));
            }
        }
    }

    // modelos (los huesos de una piel son LimbNode)
    let mut es_hueso = vec![false; e.nodos.len()];
    for pl in &e.pieles {
        for &j in &pl.juntas {
            if let Some(h) = es_hueso.get_mut(j) {
                *h = true;
            }
        }
    }
    let mut modelo_id: Vec<i64> = Vec::new();
    for (ni, n) in e.nodos.iter().enumerate() {
        let hueso = es_hueso[ni];
        let id = ids.nuevo();
        let (t, r, esc) = mat::descomponer(&n.local);
        let geo = n.malla.and_then(|m| geo_id.get(m).cloned().flatten());
        objetos.push(
            Nodo::nuevo(
                "Model",
                vec![
                    Prop::L(id),
                    nombre_clase(&n.nombre, "Model"),
                    s(if geo.is_some() {
                        "Mesh"
                    } else if hueso {
                        "LimbNode"
                    } else {
                        "Null"
                    }),
                ],
            )
            .con(vec![
                uno("Version", Prop::I(232)),
                props70(vec![
                    p_vec("Lcl Translation", t),
                    p_vec("Lcl Rotation", r),
                    p_vec("Lcl Scaling", esc),
                    p_int("DefaultAttributeIndex", 0),
                    p_enum("InheritType", 1),
                    p_enum("RotationOrder", 0),
                ]),
                uno("MultiLayer", Prop::I(0)),
                uno("MultiTake", Prop::I(0)),
                uno("Shading", Prop::Bool(true)),
                uno("Culling", s("CullingOff")),
            ]),
        );
        let padre = n.padre.and_then(|p| modelo_id.get(p).copied()).unwrap_or(0);
        conex.push(oo(id, padre));
        match geo {
            Some((gid, ranuras)) => {
                conex.push(oo(gid, id));
                for r in ranuras {
                    let mid = match r.and_then(|m| mat_id.get(m)) {
                        Some(m) => *m,
                        None => *defecto.get_or_insert_with(|| ids.nuevo()),
                    };
                    conex.push(oo(mid, id));
                }
            }
            None if hueso => {
                let aid = ids.nuevo();
                objetos.push(
                    Nodo::nuevo(
                        "NodeAttribute",
                        vec![
                            Prop::L(aid),
                            nombre_clase("", "NodeAttribute"),
                            s("LimbNode"),
                        ],
                    )
                    .con(vec![
                        uno("TypeFlags", s("Skeleton")),
                        props70(vec![p_double("Size", 3.0)]),
                    ]),
                );
                conex.push(oo(aid, id));
            }
            None => {
                let aid = ids.nuevo();
                objetos.push(
                    Nodo::nuevo(
                        "NodeAttribute",
                        vec![Prop::L(aid), nombre_clase("", "NodeAttribute"), s("Null")],
                    )
                    .con(vec![uno("TypeFlags", s("Null")), props70(vec![])]),
                );
                conex.push(oo(aid, id));
            }
        }
        modelo_id.push(id);
    }
    if let Some(id) = defecto {
        objetos.push(
            Nodo::nuevo(
                "Material",
                vec![
                    Prop::L(id),
                    nombre_clase("Predeterminado", "Material"),
                    s(""),
                ],
            )
            .con(vec![
                uno("Version", Prop::I(102)),
                uno("ShadingModel", s("phong")),
                uno("MultiLayer", Prop::I(0)),
                props70(vec![p_color("DiffuseColor", [0.8, 0.8, 0.8])]),
            ]),
        );
    }

    let pila = piel_y_animaciones(e, &mut ids, &geo_id, &modelo_id, &mut objetos, &mut conex);

    // definiciones: cuántos objetos hay de cada tipo
    let mut tipos: Vec<(&str, i32)> = vec![("GlobalSettings", 1)];
    for o in &objetos {
        let t = o.nombre.as_str();
        match tipos.iter_mut().find(|x| x.0 == t) {
            Some(x) => x.1 += 1,
            None => tipos.push((t, 1)),
        }
    }
    let total: i32 = tipos.iter().map(|t| t.1).sum();
    let mut defs = vec![uno("Version", Prop::I(100)), uno("Count", Prop::I(total))];
    for (t, n) in &tipos {
        defs.push(Nodo::nuevo("ObjectType", vec![s(t)]).con(vec![uno("Count", Prop::I(*n))]));
    }

    let documento = ids.nuevo();
    let mut raiz = cabecera(&o.creador);
    raiz.push(Nodo::nuevo("Documents", vec![]).con(vec![
        uno("Count", Prop::I(1)),
        Nodo::nuevo("Document", vec![Prop::L(documento), s("Scene"), s("Scene")]).con(vec![
            props70(vec![
                p("SourceObject", "object", "", "", vec![]),
                p("ActiveAnimStackName", "KString", "", "", vec![s(&pila)]),
            ]),
            uno("RootNode", Prop::L(0)),
        ]),
    ]));
    raiz.push(Nodo::nuevo("References", vec![]));
    raiz.push(Nodo::nuevo("Definitions", vec![]).con(defs));
    raiz.push(Nodo::nuevo("Objects", vec![]).con(objetos));
    raiz.push(Nodo::nuevo("Connections", vec![]).con(conex));
    raiz.push(Nodo::nuevo("Takes", vec![]).con(vec![uno("Current", s(""))]));
    codificar(&raiz)
}

/// Geometría escrita de una malla: su id y los materiales por ranura.
type Geo = Option<(i64, Vec<Option<usize>>)>;

/// Segundos → tiempo FBX.
const TICKS: f64 = 46_186_158_000.0;

fn matriz_fbx(m: &mat::M4) -> Prop {
    Prop::Di(m.to_vec())
}

/// Pieles (Skin + Cluster + BindPose) y animaciones (AnimationStack, Layer, CurveNode y Curve). Devuelve el nombre de la primera
/// animación (la activa) o vacío.
fn piel_y_animaciones(
    e: &Escena,
    ids: &mut Ids,
    geo_id: &[Geo],
    modelo_id: &[i64],
    objetos: &mut Vec<Nodo>,
    conex: &mut Vec<Nodo>,
) -> String {
    let oo = |hijo: i64, padre: i64| Nodo::nuevo("C", vec![s("OO"), Prop::L(hijo), Prop::L(padre)]);
    let mundos = e.mundos();
    let mut pose: Vec<(i64, mat::M4)> = Vec::new();
    let mut hecha = vec![false; e.mallas.len()];
    for (ni, n) in e.nodos.iter().enumerate() {
        let (Some(mi), Some(pi)) = (n.malla, n.piel) else {
            continue;
        };
        let (Some(Some((gid, _))), Some(pl)) = (geo_id.get(mi), e.pieles.get(pi)) else {
            continue;
        };
        if hecha[mi] {
            continue;
        }
        hecha[mi] = true;
        let skin = ids.nuevo();
        objetos.push(
            Nodo::nuevo(
                "Deformer",
                vec![
                    Prop::L(skin),
                    nombre_clase(&n.nombre, "Deformer"),
                    s("Skin"),
                ],
            )
            .con(vec![
                uno("Version", Prop::I(101)),
                uno("Link_DeformAcuracy", Prop::D(50.0)),
            ]),
        );
        conex.push(oo(skin, *gid));
        // vértices y pesos por hueso (los índices de vértice son los de la geometría: primitivas seguidas)
        let mut por_hueso: Vec<(Vec<i32>, Vec<f64>)> =
            vec![(Vec::new(), Vec::new()); pl.juntas.len()];
        let mut base = 0i32;
        for pr in &e.mallas[mi].prims {
            for (v, (j, w)) in pr.juntas.iter().zip(&pr.pesos).enumerate() {
                for k in 0..4 {
                    let h = j[k] as usize;
                    if w[k] > 1e-4 && h < por_hueso.len() {
                        por_hueso[h].0.push(base + v as i32);
                        por_hueso[h].1.push(w[k] as f64);
                    }
                }
            }
            base += pr.pos.len() as i32;
        }
        let malla_mundo = mundos[ni];
        pose.push((modelo_id[ni], malla_mundo));
        for (k, (idx, pesos)) in por_hueso.into_iter().enumerate() {
            let junta = pl.juntas[k];
            let enlace = mat::inversa_afin(&pl.inversas[k]);
            if !pose.iter().any(|(id, _)| *id == modelo_id[junta]) {
                pose.push((modelo_id[junta], enlace));
            }
            if idx.is_empty() {
                continue;
            }
            let cl = ids.nuevo();
            objetos.push(
                Nodo::nuevo(
                    "Deformer",
                    vec![
                        Prop::L(cl),
                        nombre_clase(&e.nodos[junta].nombre, "SubDeformer"),
                        s("Cluster"),
                    ],
                )
                .con(vec![
                    uno("Version", Prop::I(100)),
                    Nodo::nuevo("UserData", vec![s(""), s("")]),
                    uno("Indexes", Prop::Ii(idx)),
                    uno("Weights", Prop::Di(pesos)),
                    uno(
                        "Transform",
                        matriz_fbx(&mat::mul(&pl.inversas[k], &malla_mundo)),
                    ),
                    uno("TransformLink", matriz_fbx(&enlace)),
                ]),
            );
            conex.push(oo(cl, skin));
            conex.push(oo(modelo_id[junta], cl));
        }
    }
    if !pose.is_empty() {
        let id = ids.nuevo();
        let mut hijos = vec![
            uno("Type", s("BindPose")),
            uno("Version", Prop::I(100)),
            uno("NbPoseNodes", Prop::I(pose.len() as i32)),
        ];
        for (m, mt) in &pose {
            hijos.push(Nodo::nuevo("PoseNode", vec![]).con(vec![
                uno("Node", Prop::L(*m)),
                uno("Matrix", matriz_fbx(mt)),
            ]));
        }
        objetos.push(
            Nodo::nuevo(
                "Pose",
                vec![
                    Prop::L(id),
                    nombre_clase("BIND_POSES", "Pose"),
                    s("BindPose"),
                ],
            )
            .con(hijos),
        );
    }

    // animaciones
    let op = |hijo: i64, padre: i64, prop: &str| {
        Nodo::nuevo("C", vec![s("OP"), Prop::L(hijo), Prop::L(padre), s(prop)])
    };
    for an in &e.animaciones {
        let fin = an
            .canales
            .iter()
            .flat_map(|c| c.tiempos.last().copied())
            .fold(0.0f32, f32::max) as f64;
        let (pila, capa) = (ids.nuevo(), ids.nuevo());
        let tiempo = |t: f64| Prop::L((t * TICKS).round() as i64);
        objetos.push(
            Nodo::nuevo(
                "AnimationStack",
                vec![Prop::L(pila), nombre_clase(&an.nombre, "AnimStack"), s("")],
            )
            .con(vec![props70(vec![
                p("LocalStart", "KTime", "Time", "", vec![tiempo(0.0)]),
                p("LocalStop", "KTime", "Time", "", vec![tiempo(fin)]),
                p("ReferenceStart", "KTime", "Time", "", vec![tiempo(0.0)]),
                p("ReferenceStop", "KTime", "Time", "", vec![tiempo(fin)]),
            ])]),
        );
        objetos.push(
            Nodo::nuevo(
                "AnimationLayer",
                vec![Prop::L(capa), nombre_clase("BaseLayer", "AnimLayer"), s("")],
            )
            .con(vec![props70(vec![])]),
        );
        conex.push(oo(capa, pila));
        for c in &an.canales {
            let Some(&mid) = modelo_id.get(c.nodo) else {
                continue;
            };
            let n = c.tiempos.len();
            // valores por eje: traslación tal cual; rotación a Euler XYZ en grados, sin saltos de 360°
            let mut ejes = [
                Vec::with_capacity(n),
                Vec::with_capacity(n),
                Vec::with_capacity(n),
            ];
            let mut previo = [0.0f64; 3];
            for k in 0..n {
                let v: [f64; 3] = match c.ruta {
                    crate::gltf::Ruta::Rotacion => {
                        let q = [0, 1, 2, 3].map(|i| c.valores[k * 4 + i] as f64);
                        let (_, mut r, _) = mat::descomponer(&mat::trs([0.0; 3], q, [1.0; 3]));
                        if k > 0 {
                            for i in 0..3 {
                                while r[i] - previo[i] > 180.0 {
                                    r[i] -= 360.0;
                                }
                                while r[i] - previo[i] < -180.0 {
                                    r[i] += 360.0;
                                }
                            }
                        }
                        r
                    }
                    _ => [0, 1, 2].map(|i| c.valores[k * 3 + i] as f64),
                };
                previo = v;
                for i in 0..3 {
                    ejes[i].push(v[i] as f32);
                }
            }
            let (nombre, prop) = match c.ruta {
                crate::gltf::Ruta::Traslacion => ("T", "Lcl Translation"),
                crate::gltf::Ruta::Rotacion => ("R", "Lcl Rotation"),
                crate::gltf::Ruta::Escala => ("S", "Lcl Scaling"),
            };
            let cn = ids.nuevo();
            objetos.push(
                Nodo::nuevo(
                    "AnimationCurveNode",
                    vec![Prop::L(cn), nombre_clase(nombre, "AnimCurveNode"), s("")],
                )
                .con(vec![props70(
                    ["d|X", "d|Y", "d|Z"]
                        .iter()
                        .enumerate()
                        .map(|(i, k)| {
                            p(
                                k,
                                "Number",
                                "",
                                "A",
                                vec![Prop::D(ejes[i].first().copied().unwrap_or(0.0) as f64)],
                            )
                        })
                        .collect(),
                )]),
            );
            conex.push(oo(cn, capa));
            conex.push(op(cn, mid, prop));
            let tiempos: Vec<i64> = c
                .tiempos
                .iter()
                .map(|t| (*t as f64 * TICKS).round() as i64)
                .collect();
            for (i, eje) in ["d|X", "d|Y", "d|Z"].iter().enumerate() {
                let cid = ids.nuevo();
                objetos.push(
                    Nodo::nuevo(
                        "AnimationCurve",
                        vec![Prop::L(cid), nombre_clase("", "AnimCurve"), s("")],
                    )
                    .con(vec![
                        uno(
                            "Default",
                            Prop::D(ejes[i].first().copied().unwrap_or(0.0) as f64),
                        ),
                        uno("KeyVer", Prop::I(4009)),
                        uno("KeyTime", Prop::Li(tiempos.clone())),
                        uno("KeyValueFloat", Prop::Fi(ejes[i].clone())),
                        // interpolación lineal, como en el GLB
                        uno("KeyAttrFlags", Prop::Ii(vec![24836])),
                        uno(
                            "KeyAttrDataFloat",
                            Prop::Fi(vec![0.0, 0.0, 9.419_963e-30, 0.0]),
                        ),
                        uno("KeyAttrRefCount", Prop::Ii(vec![n as i32])),
                    ]),
                );
                conex.push(op(cid, cn, eje));
            }
        }
    }
    e.animaciones
        .first()
        .map(|a| a.nombre.clone())
        .unwrap_or_default()
}

// ───────────── lector (para las pruebas y para comprobar lo escrito) ─────────────

#[derive(Debug, PartialEq, Eq)]
pub struct ErrorFbx(pub &'static str, pub usize);

fn leer_prop(b: &[u8], p: &mut usize) -> Result<Prop, ErrorFbx> {
    let byte = |p: usize| b.get(p).copied().ok_or(ErrorFbx("cortado", p));
    let toma = |p: &mut usize, n: usize| -> Result<&[u8], ErrorFbx> {
        let s = b.get(*p..*p + n).ok_or(ErrorFbx("cortado", *p))?;
        *p += n;
        Ok(s)
    };
    let u32_de = |s: &[u8]| u32::from_le_bytes([s[0], s[1], s[2], s[3]]);
    let t = byte(*p)?;
    *p += 1;
    Ok(match t {
        b'C' => Prop::Bool(toma(p, 1)?[0] != 0),
        b'Y' => {
            let s = toma(p, 2)?;
            Prop::I(i16::from_le_bytes([s[0], s[1]]) as i32)
        }
        b'I' => Prop::I(u32_de(toma(p, 4)?) as i32),
        b'F' => Prop::F(f32::from_bits(u32_de(toma(p, 4)?))),
        b'L' => {
            let s = toma(p, 8)?;
            Prop::L(i64::from_le_bytes([
                s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
            ]))
        }
        b'D' => {
            let s = toma(p, 8)?;
            Prop::D(f64::from_le_bytes([
                s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
            ]))
        }
        b'S' | b'R' => {
            let n = u32_de(toma(p, 4)?) as usize;
            let s = toma(p, n)?.to_vec();
            if t == b'S' {
                Prop::S(String::from_utf8(s).map_err(|_| ErrorFbx("texto", *p))?)
            } else {
                Prop::R(s)
            }
        }
        b'd' | b'i' | b'l' | b'f' => {
            let cab = toma(p, 12)?;
            let (n, cod, largo) = (
                u32_de(&cab[0..4]) as usize,
                u32_de(&cab[4..8]),
                u32_de(&cab[8..12]) as usize,
            );
            let s = toma(p, largo)?;
            let descomp;
            let s = match cod {
                0 => s,
                1 if s.len() > 6 => {
                    descomp = crate::deflate::descomprimir(&s[2..s.len() - 4])
                        .ok_or(ErrorFbx("zlib", *p))?;
                    &descomp[..]
                }
                _ => return Err(ErrorFbx("codificación de lista", *p)),
            };
            match t {
                b'd' => Prop::Di(
                    s.as_chunks::<8>()
                        .0
                        .iter()
                        .take(n)
                        .map(|c| f64::from_le_bytes(*c))
                        .collect(),
                ),
                b'l' => Prop::Li(
                    s.as_chunks::<8>()
                        .0
                        .iter()
                        .take(n)
                        .map(|c| i64::from_le_bytes(*c))
                        .collect(),
                ),
                b'i' => Prop::Ii(
                    s.as_chunks::<4>()
                        .0
                        .iter()
                        .take(n)
                        .map(|c| i32::from_le_bytes(*c))
                        .collect(),
                ),
                _ => Prop::Fi(
                    s.as_chunks::<4>()
                        .0
                        .iter()
                        .take(n)
                        .map(|c| f32::from_le_bytes(*c))
                        .collect(),
                ),
            }
        }
        _ => return Err(ErrorFbx("tipo de propiedad", *p)),
    })
}

fn leer_nodo(b: &[u8], p: &mut usize) -> Result<Option<Nodo>, ErrorFbx> {
    let cab = b.get(*p..*p + 13).ok_or(ErrorFbx("cortado", *p))?;
    let fin = u32::from_le_bytes([cab[0], cab[1], cab[2], cab[3]]) as usize;
    let nprops = u32::from_le_bytes([cab[4], cab[5], cab[6], cab[7]]) as usize;
    let largo = u32::from_le_bytes([cab[8], cab[9], cab[10], cab[11]]) as usize;
    let nlargo = cab[12] as usize;
    if fin == 0 {
        *p += 13;
        return Ok(None);
    }
    if fin > b.len() || fin <= *p {
        return Err(ErrorFbx("fin del nodo", *p));
    }
    *p += 13;
    let nombre = String::from_utf8(
        b.get(*p..*p + nlargo)
            .ok_or(ErrorFbx("cortado", *p))?
            .to_vec(),
    )
    .map_err(|_| ErrorFbx("nombre", *p))?;
    *p += nlargo;
    let ini = *p;
    let mut props = Vec::with_capacity(nprops);
    for _ in 0..nprops {
        props.push(leer_prop(b, p)?);
    }
    if *p != ini + largo {
        return Err(ErrorFbx("largo de las propiedades", *p));
    }
    let mut hijos = Vec::new();
    while *p < fin {
        match leer_nodo(b, p)? {
            Some(h) => hijos.push(h),
            None => break,
        }
    }
    if *p != fin {
        return Err(ErrorFbx("hijos mal medidos", *p));
    }
    Ok(Some(Nodo {
        nombre,
        props,
        hijos,
    }))
}

/// Lee un FBX binario y comprueba la cabecera, los desplazamientos y el pie.
pub fn leer(b: &[u8]) -> Result<(u32, Vec<Nodo>), ErrorFbx> {
    if b.get(..CABECERA.len()) != Some(CABECERA) {
        return Err(ErrorFbx("cabecera", 0));
    }
    let v = b.get(23..27).ok_or(ErrorFbx("cortado", 23))?;
    let version = u32::from_le_bytes([v[0], v[1], v[2], v[3]]);
    let mut p = 27;
    let mut raiz = Vec::new();
    while let Some(n) = leer_nodo(b, &mut p)? {
        raiz.push(n);
    }
    if b.get(p..p + 16) != Some(&PIE_ID[..]) || !b.ends_with(&PIE_FIN) {
        return Err(ErrorFbx("pie", p));
    }
    Ok((version, raiz))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::gltf;

    fn objetos(raiz: &[Nodo]) -> &Nodo {
        raiz.iter().find(|n| n.nombre == "Objects").unwrap()
    }

    #[test]
    fn el_mueble_se_vuelve_a_leer() {
        let e = gltf::leer(&gltf::pruebas::mueble()).unwrap();
        let b = escribir(&e, &Opciones::default());
        let (version, raiz) = leer(&b).unwrap();
        assert_eq!(version, 7400);
        let obj = objetos(&raiz);
        let cuenta = |t: &str| obj.hijos.iter().filter(|n| n.nombre == t).count();
        assert_eq!(cuenta("Model"), 1);
        assert_eq!(cuenta("Geometry"), 1);
        assert_eq!(cuenta("Material"), 3);
        assert_eq!(cuenta("Texture"), 2);
        assert_eq!(cuenta("Video"), 2);
        // la geometría tiene tantos triángulos como el GLB y un material por triángulo
        let g = obj.hijos.iter().find(|n| n.nombre == "Geometry").unwrap();
        let Some(Prop::Ii(poli)) = g.hijo("PolygonVertexIndex").and_then(|n| n.props.first())
        else {
            panic!()
        };
        let tris: usize = e.mallas[0].prims.iter().map(|p| p.ind.len() / 3).sum();
        assert_eq!(poli.iter().filter(|&&i| i < 0).count(), tris);
        let lm = g.hijo("LayerElementMaterial").unwrap();
        let Some(Prop::Ii(m)) = lm.hijo("Materials").and_then(|n| n.props.first()) else {
            panic!()
        };
        assert_eq!(m.len(), tris);
        assert!(
            g.hijo("LayerElementUV").is_some()
                && g.hijo("LayerElementNormal").is_some()
                && g.hijo("LayerElementColor").is_some()
        );
        // la textura va incrustada con los mismos bytes
        let v = obj.hijos.iter().find(|n| n.nombre == "Video").unwrap();
        let Some(Prop::R(c)) = v.hijo("Content").and_then(|n| n.props.first()) else {
            panic!()
        };
        assert_eq!(c, &e.imagenes[0].datos);
        // conexiones: textura de color y normal al material, geometría y 3 materiales al modelo
        let con = raiz.iter().find(|n| n.nombre == "Connections").unwrap();
        let props: Vec<&str> = con
            .hijos
            .iter()
            .filter_map(|c| match c.props.get(3) {
                Some(Prop::S(t)) => Some(t.as_str()),
                _ => None,
            })
            .collect();
        assert!(props.contains(&"DiffuseColor") && props.contains(&"NormalMap"));
    }

    #[test]
    fn texturas_referenciadas_no_llevan_bytes() {
        let e = gltf::leer(&gltf::pruebas::mueble()).unwrap();
        let b = escribir(
            &e,
            &Opciones {
                texturas: Texturas::Referenciadas("Texturas/"),
                ..Opciones::default()
            },
        );
        let (_, raiz) = leer(&b).unwrap();
        let v = objetos(&raiz)
            .hijos
            .iter()
            .find(|n| n.nombre == "Video")
            .unwrap();
        assert!(v.hijo("Content").is_none());
        assert_eq!(
            v.hijo("RelativeFilename").and_then(|n| n.props.first()),
            Some(&Prop::S(format!("Texturas/{}", e.imagenes[0].archivo)))
        );
    }

    #[test]
    fn jerarquia_y_transformaciones() {
        let mut e = Escena::default();
        e.mallas.push(gltf::Malla {
            nombre: "Caja".into(),
            prims: vec![gltf::Primitiva {
                pos: vec![[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]],
                ind: vec![0, 1, 2],
                ..Default::default()
            }],
        });
        let padre = mat::trs([1., 2., 3.], [0., 0.383, 0., 0.924], [1., 1., 1.]);
        e.nodos.push(gltf::Nodo {
            nombre: "Grupo".into(),
            padre: None,
            local: padre,
            malla: None,
            extras: String::new(),
            piel: None,
        });
        e.nodos.push(gltf::Nodo {
            nombre: "Hijo".into(),
            padre: Some(0),
            local: mat::IDENTIDAD,
            malla: Some(0),
            extras: String::new(),
            piel: None,
        });
        let (_, raiz) = leer(&escribir(&e, &Opciones::default())).unwrap();
        let obj = objetos(&raiz);
        let modelos: Vec<&Nodo> = obj.hijos.iter().filter(|n| n.nombre == "Model").collect();
        assert_eq!(modelos.len(), 2);
        assert_eq!(modelos[0].props[2], Prop::S("Null".into()));
        assert_eq!(modelos[1].props[2], Prop::S("Mesh".into()));
        let rot = modelos[0]
            .hijo("Properties70")
            .unwrap()
            .hijos
            .iter()
            .find(|p| p.props[0] == Prop::S("Lcl Rotation".into()))
            .unwrap();
        let Prop::D(y) = rot.props[5] else { panic!() };
        assert!((y - 45.0).abs() < 0.1, "{y}");
        // el hijo cuelga del grupo, y el grupo de la raíz (0)
        let con = raiz.iter().find(|n| n.nombre == "Connections").unwrap();
        let id = |m: &Nodo| match m.props[0] {
            Prop::L(i) => i,
            _ => -1,
        };
        let par = |h: i64| {
            con.hijos
                .iter()
                .find(|c| c.props[1] == Prop::L(h))
                .map(|c| c.props[2].clone())
        };
        assert_eq!(par(id(modelos[1])), Some(Prop::L(id(modelos[0]))));
        assert_eq!(par(id(modelos[0])), Some(Prop::L(0)));
        // sin material: uno por defecto
        assert_eq!(
            obj.hijos.iter().filter(|n| n.nombre == "Material").count(),
            1
        );
    }

    #[test]
    fn pie_alineado() {
        let b = codificar(&[]);
        assert!(leer(&b).is_ok());
        assert!(b.ends_with(&PIE_FIN));
    }
}
