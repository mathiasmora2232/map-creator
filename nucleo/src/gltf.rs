//! Lector de GLB (glTF 2.0 binario): lo necesario para pasar la escena del editor a otros formatos.
//!
//! Lee la escena por defecto: nodos (nombre, padre, matriz local, malla y `extras`), mallas de triángulos (posición, normal, UV,
//! color por vértice e índices), materiales PBR (color, metal, rugosidad, emisión, transparencia, textura de color y normal) e imágenes
//! (PNG o JPEG dentro del binario). Lo que no entiende (otras primitivas, URIs externas, compresión Draco…) lo salta y lo cuenta en
//! `Escena::avisos`, nunca falla por eso.

use crate::json::{self, Valor};
use crate::mat::{self, M4};

#[derive(Debug, Clone, PartialEq)]
pub struct Nodo {
    pub nombre: String,
    pub padre: Option<usize>,
    pub local: M4,
    pub malla: Option<usize>,
    /// `extras` del nodo tal cual, en JSON (comportamientos y propiedades del editor), o vacío.
    pub extras: String,
    /// Piel (índice en `Escena::pieles`) si la malla se deforma con un esqueleto.
    pub piel: Option<usize>,
}

/// Piel de un personaje: los huesos (índices en `Escena::nodos`) y su matriz inversa del enlace.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Piel {
    pub juntas: Vec<usize>,
    pub inversas: Vec<M4>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ruta {
    Traslacion,
    Rotacion,
    Escala,
}

/// Un canal de animación: un nodo, qué cambia y sus fotogramas (`valores` de 3 o 4 en 4).
#[derive(Debug, Clone, PartialEq)]
pub struct Canal {
    pub nodo: usize,
    pub ruta: Ruta,
    pub tiempos: Vec<f32>,
    pub valores: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Animacion {
    pub nombre: String,
    pub canales: Vec<Canal>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Primitiva {
    pub pos: Vec<[f32; 3]>,
    pub nor: Vec<[f32; 3]>,
    /// UV con el origen arriba a la izquierda (glTF).
    pub uv: Vec<[f32; 2]>,
    /// Color por vértice (lineal, RGBA).
    pub col: Vec<[f32; 4]>,
    /// Triángulos (de tres en tres).
    pub ind: Vec<u32>,
    pub material: Option<usize>,
    /// Huesos (índices en `Piel::juntas`) y pesos de cada vértice, si tiene piel.
    pub juntas: Vec<[u16; 4]>,
    pub pesos: Vec<[f32; 4]>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Malla {
    pub nombre: String,
    pub prims: Vec<Primitiva>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Alfa {
    #[default]
    Opaco,
    Recorte,
    Mezcla,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Material {
    pub nombre: String,
    /// Color base lineal RGBA.
    pub color: [f64; 4],
    pub metal: f64,
    pub rugosidad: f64,
    pub emision: [f64; 3],
    /// Índice en `Escena::imagenes`.
    pub textura: Option<usize>,
    pub normal: Option<usize>,
    pub alfa: Alfa,
    pub doble_cara: bool,
}

impl Default for Material {
    fn default() -> Self {
        Material {
            nombre: "Material".into(),
            color: [1.0; 4],
            metal: 0.0,
            rugosidad: 1.0,
            emision: [0.0; 3],
            textura: None,
            normal: None,
            alfa: Alfa::Opaco,
            doble_cara: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Imagen {
    /// Nombre de archivo único y seguro, con extensión (`madera.jpg`).
    pub archivo: String,
    pub mime: String,
    pub datos: Vec<u8>,
}

/// Luz puntual, focal o direccional (`KHR_lights_punctual`) colgada de un nodo.
#[derive(Debug, Clone, PartialEq)]
pub struct Luz {
    /// Índice en `Escena::nodos`.
    pub nodo: usize,
    pub nombre: String,
    /// `point`, `spot` o `directional`.
    pub tipo: String,
    /// Color lineal RGB.
    pub color: [f64; 3],
    pub intensidad: f64,
    /// Alcance en metros (0 = sin límite).
    pub alcance: f64,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Escena {
    pub nodos: Vec<Nodo>,
    pub luces: Vec<Luz>,
    pub mallas: Vec<Malla>,
    pub materiales: Vec<Material>,
    pub imagenes: Vec<Imagen>,
    pub pieles: Vec<Piel>,
    pub animaciones: Vec<Animacion>,
    /// Lo que se saltó (para avisar).
    pub avisos: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ErrorGlb {
    /// No empieza por «glTF» o la versión no es 2.
    NoEsGlb,
    /// El archivo está cortado o mal medido.
    Cortado,
    /// El JSON no se puede leer (posición).
    Json(usize),
    /// Un índice apunta fuera (qué).
    Indice(&'static str),
    /// Demasiado grande para leerlo con seguridad.
    Enorme,
}

impl core::fmt::Display for ErrorGlb {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            ErrorGlb::NoEsGlb => write!(f, "no es un GLB (glTF 2.0 binario)"),
            ErrorGlb::Cortado => write!(f, "el GLB está cortado"),
            ErrorGlb::Json(p) => write!(f, "el JSON del GLB no se puede leer (posición {p})"),
            ErrorGlb::Indice(q) => write!(f, "el GLB tiene un índice fuera de rango ({q})"),
            ErrorGlb::Enorme => write!(f, "el GLB es demasiado grande"),
        }
    }
}

const MAX_ELEMENTOS: usize = 50_000_000;

fn u32_en(b: &[u8], p: usize) -> Result<u32, ErrorGlb> {
    let s = b.get(p..p + 4).ok_or(ErrorGlb::Cortado)?;
    Ok(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

/// Separa el GLB en su JSON y su binario.
fn trozos(b: &[u8]) -> Result<(&[u8], &[u8]), ErrorGlb> {
    if b.get(0..4) != Some(b"glTF") || u32_en(b, 4)? != 2 {
        return Err(ErrorGlb::NoEsGlb);
    }
    let total = (u32_en(b, 8)? as usize).min(b.len());
    let (mut p, mut j, mut bin): (usize, Option<&[u8]>, &[u8]) = (12, None, &[]);
    while p + 8 <= total {
        let largo = u32_en(b, p)? as usize;
        let tipo = u32_en(b, p + 4)?;
        let ini = p + 8;
        let fin = ini.checked_add(largo).ok_or(ErrorGlb::Cortado)?;
        let datos = b.get(ini..fin).ok_or(ErrorGlb::Cortado)?;
        match tipo {
            0x4E4F_534A => j = Some(datos),
            0x004E_4942 if bin.is_empty() => bin = datos,
            _ => {}
        }
        p = fin;
    }
    Ok((j.ok_or(ErrorGlb::Cortado)?, bin))
}

/// Seguro para nombres de archivo: letras, números, `_` y `-`.
pub fn limpio(s: &str, defecto: &str) -> String {
    let mut out: String = s
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' | 'Á' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'Ó' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' => 'u',
            'ñ' => 'n',
            'Ñ' => 'N',
            c if c.is_ascii_alphanumeric() || c == '-' || c == '_' => c,
            _ => '_',
        })
        .collect();
    while out.contains("__") {
        out = out.replace("__", "_");
    }
    let out = out.trim_matches('_').chars().take(60).collect::<String>();
    if out.is_empty() {
        defecto.to_string()
    } else {
        out
    }
}

struct Lector<'a> {
    j: &'a Valor,
    bin: &'a [u8],
}

impl<'a> Lector<'a> {
    /// Bytes de una bufferView (solo el buffer 0, el binario del GLB).
    fn vista(&self, i: usize) -> Result<(&'a [u8], usize), ErrorGlb> {
        let v = self.j.de("bufferViews").en(i);
        if v.es_nulo() {
            return Err(ErrorGlb::Indice("bufferView"));
        }
        if v.de("buffer").indice().unwrap_or(0) != 0 {
            return Err(ErrorGlb::Indice("buffer"));
        }
        let off = v.de("byteOffset").indice().unwrap_or(0);
        let largo = v
            .de("byteLength")
            .indice()
            .ok_or(ErrorGlb::Indice("byteLength"))?;
        let fin = off.checked_add(largo).ok_or(ErrorGlb::Cortado)?;
        let datos = self.bin.get(off..fin).ok_or(ErrorGlb::Cortado)?;
        Ok((datos, v.de("byteStride").indice().unwrap_or(0)))
    }

    /// Lee un accessor como números f64 (`n` componentes por elemento).
    fn accessor(&self, i: usize, comps_esperados: &[usize]) -> Result<(Vec<f64>, usize), ErrorGlb> {
        let a = self.j.de("accessors").en(i);
        if a.es_nulo() {
            return Err(ErrorGlb::Indice("accessor"));
        }
        let cuenta = a.de("count").indice().ok_or(ErrorGlb::Indice("count"))?;
        let comps = match a.de("type").texto() {
            Some("SCALAR") => 1,
            Some("VEC2") => 2,
            Some("VEC3") => 3,
            Some("VEC4") => 4,
            _ => return Err(ErrorGlb::Indice("type")),
        };
        if !comps_esperados.contains(&comps) {
            return Err(ErrorGlb::Indice("componentes"));
        }
        if cuenta.saturating_mul(comps) > MAX_ELEMENTOS {
            return Err(ErrorGlb::Enorme);
        }
        let tipo = a.de("componentType").indice().unwrap_or(0);
        let tam = match tipo {
            5120 | 5121 => 1,
            5122 | 5123 => 2,
            5125 | 5126 => 4,
            _ => return Err(ErrorGlb::Indice("componentType")),
        };
        let norm = a.de("normalized") == &Valor::Bool(true);
        let mut out = vec![0.0; cuenta * comps];
        let Some(vi) = a.de("bufferView").indice() else {
            return Ok((out, comps)); // sin datos: todo ceros (glTF lo permite)
        };
        let (datos, paso) = self.vista(vi)?;
        let off = a.de("byteOffset").indice().unwrap_or(0);
        let elem = tam * comps;
        let paso = if paso == 0 { elem } else { paso };
        for k in 0..cuenta {
            for c in 0..comps {
                let p = off + k * paso + c * tam;
                let s = datos.get(p..p + tam).ok_or(ErrorGlb::Cortado)?;
                let v = match tipo {
                    5126 => f32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64,
                    5125 => u32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64,
                    5123 => {
                        let x = u16::from_le_bytes([s[0], s[1]]) as f64;
                        if norm {
                            x / 65535.0
                        } else {
                            x
                        }
                    }
                    5122 => {
                        let x = i16::from_le_bytes([s[0], s[1]]) as f64;
                        if norm {
                            (x / 32767.0).max(-1.0)
                        } else {
                            x
                        }
                    }
                    5121 => {
                        let x = s[0] as f64;
                        if norm {
                            x / 255.0
                        } else {
                            x
                        }
                    }
                    _ => {
                        let x = s[0] as i8 as f64;
                        if norm {
                            (x / 127.0).max(-1.0)
                        } else {
                            x
                        }
                    }
                };
                out[k * comps + c] = v;
            }
        }
        Ok((out, comps))
    }

    /// Accessor de matrices 4×4 (MAT4, f32).
    fn accessor_mat4(&self, i: usize) -> Result<(Vec<f64>, usize), ErrorGlb> {
        let a = self.j.de("accessors").en(i);
        if a.de("type").texto() != Some("MAT4") || a.de("componentType").indice() != Some(5126) {
            return Err(ErrorGlb::Indice("inverseBindMatrices"));
        }
        let cuenta = a.de("count").indice().ok_or(ErrorGlb::Indice("count"))?;
        if cuenta.saturating_mul(16) > MAX_ELEMENTOS {
            return Err(ErrorGlb::Enorme);
        }
        let vi = a
            .de("bufferView")
            .indice()
            .ok_or(ErrorGlb::Indice("bufferView"))?;
        let (datos, _) = self.vista(vi)?;
        let off = a.de("byteOffset").indice().unwrap_or(0);
        let mut out = Vec::with_capacity(cuenta * 16);
        for k in 0..cuenta * 16 {
            let p = off + k * 4;
            let s = datos.get(p..p + 4).ok_or(ErrorGlb::Cortado)?;
            out.push(f32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64);
        }
        Ok((out, 16))
    }

    fn matriz(n: &Valor) -> M4 {
        let m = n.de("matrix").lista();
        if m.len() == 16 {
            let mut r = [0.0; 16];
            for (i, v) in m.iter().enumerate() {
                r[i] = v.num().unwrap_or(0.0);
            }
            return r;
        }
        let v3 = |k: &str, d: f64| {
            let l = n.de(k).lista();
            [0, 1, 2].map(|i| l.get(i).and_then(Valor::num).unwrap_or(d))
        };
        let r = n.de("rotation").lista();
        let q = if r.len() == 4 {
            [0, 1, 2, 3].map(|i| r[i].num().unwrap_or(0.0))
        } else {
            [0., 0., 0., 1.]
        };
        mat::trs(v3("translation", 0.0), q, v3("scale", 1.0))
    }
}

/// Escribe un valor JSON (para guardar los `extras` tal cual).
fn a_json(v: &Valor, out: &mut String) {
    match v {
        Valor::Nulo => out.push_str("null"),
        Valor::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Valor::Num(n) => json::num(out, *n),
        Valor::Texto(t) => json::texto(out, t),
        Valor::Lista(l) => {
            out.push('[');
            for (i, x) in l.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                a_json(x, out);
            }
            out.push(']');
        }
        Valor::Objeto(o) => {
            out.push('{');
            for (i, (k, x)) in o.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                json::texto(out, k);
                out.push(':');
                a_json(x, out);
            }
            out.push('}');
        }
    }
}

/// Lee un GLB.
pub fn leer(b: &[u8]) -> Result<Escena, ErrorGlb> {
    let (texto, bin) = trozos(b)?;
    let j = json::leer(texto).map_err(|e| ErrorGlb::Json(e.0))?;
    let l = Lector { j: &j, bin };
    let mut e = Escena::default();

    // imágenes (las que están en el binario); los nombres de archivo no se repiten
    let mut mapa_img: Vec<Option<usize>> = Vec::new();
    for (i, im) in j.de("images").lista().iter().enumerate() {
        let Some(vi) = im.de("bufferView").indice() else {
            e.avisos
                .push(format!("imagen {i}: está fuera del GLB y se salta"));
            mapa_img.push(None);
            continue;
        };
        let (datos, _) = l.vista(vi)?;
        let png = datos.starts_with(b"\x89PNG");
        let jpg = datos.starts_with(&[0xFF, 0xD8]);
        if !png && !jpg {
            e.avisos
                .push(format!("imagen {i}: ni PNG ni JPEG, se salta"));
            mapa_img.push(None);
            continue;
        }
        let base = limpio(im.de("name").texto().unwrap_or(""), &format!("textura_{i}"));
        let mut archivo = format!("{base}.{}", if png { "png" } else { "jpg" });
        let mut k = 2;
        while e
            .imagenes
            .iter()
            .any(|x| x.archivo.eq_ignore_ascii_case(&archivo))
        {
            archivo = format!("{base}_{k}.{}", if png { "png" } else { "jpg" });
            k += 1;
        }
        mapa_img.push(Some(e.imagenes.len()));
        e.imagenes.push(Imagen {
            archivo,
            mime: (if png { "image/png" } else { "image/jpeg" }).into(),
            datos: datos.to_vec(),
        });
    }
    let textura = |t: &Valor| -> Option<usize> {
        let src = j
            .de("textures")
            .en(t.de("index").indice()?)
            .de("source")
            .indice()?;
        mapa_img.get(src).copied().flatten()
    };
    // materiales; los nombres tampoco se repiten (FBX y Unity los usan como clave)
    for (i, m) in j.de("materials").lista().iter().enumerate() {
        let pbr = m.de("pbrMetallicRoughness");
        let c = pbr.de("baseColorFactor").lista();
        let color = if c.len() == 4 {
            [0, 1, 2, 3].map(|k| c[k].num().unwrap_or(1.0))
        } else {
            [1.0; 4]
        };
        let em = m.de("emissiveFactor").lista();
        let mut nombre = limpio(m.de("name").texto().unwrap_or(""), &format!("Material_{i}"));
        let base = nombre.clone();
        let mut k = 2;
        while e
            .materiales
            .iter()
            .any(|x| x.nombre.eq_ignore_ascii_case(&nombre))
        {
            nombre = format!("{base}_{k}");
            k += 1;
        }
        e.materiales.push(Material {
            nombre,
            color,
            metal: pbr
                .de("metallicFactor")
                .num()
                .unwrap_or(1.0)
                .clamp(0.0, 1.0),
            rugosidad: pbr
                .de("roughnessFactor")
                .num()
                .unwrap_or(1.0)
                .clamp(0.0, 1.0),
            emision: if em.len() == 3 {
                [0, 1, 2].map(|k| em[k].num().unwrap_or(0.0))
            } else {
                [0.0; 3]
            },
            textura: textura(pbr.de("baseColorTexture")),
            normal: textura(m.de("normalTexture")),
            alfa: match m.de("alphaMode").texto() {
                Some("MASK") => Alfa::Recorte,
                Some("BLEND") => Alfa::Mezcla,
                _ => Alfa::Opaco,
            },
            doble_cara: m.de("doubleSided") == &Valor::Bool(true),
        });
    }
    // mallas
    for (i, m) in j.de("meshes").lista().iter().enumerate() {
        let mut malla = Malla {
            nombre: m.de("name").texto().unwrap_or("").to_string(),
            prims: Vec::new(),
        };
        if malla.nombre.is_empty() {
            malla.nombre = format!("Malla_{i}");
        }
        for (k, p) in m.de("primitives").lista().iter().enumerate() {
            if p.de("mode").indice().unwrap_or(4) != 4 {
                e.avisos.push(format!(
                    "malla {i}, primitiva {k}: no son triángulos, se salta"
                ));
                continue;
            }
            if !p
                .de("extensions")
                .de("KHR_draco_mesh_compression")
                .es_nulo()
            {
                e.avisos.push(format!(
                    "malla {i}, primitiva {k}: comprimida con Draco, se salta"
                ));
                continue;
            }
            let at = p.de("attributes");
            let Some(ip) = at.de("POSITION").indice() else {
                continue;
            };
            let (pos, _) = l.accessor(ip, &[3])?;
            let n = pos.len() / 3;
            let mut pr = Primitiva {
                pos: pos
                    .chunks(3)
                    .map(|c| [c[0] as f32, c[1] as f32, c[2] as f32])
                    .collect(),
                material: p
                    .de("material")
                    .indice()
                    .filter(|m| *m < e.materiales.len()),
                ..Primitiva::default()
            };
            if let Some(ia) = at.de("NORMAL").indice() {
                let (v, _) = l.accessor(ia, &[3])?;
                if v.len() == n * 3 {
                    pr.nor = v
                        .chunks(3)
                        .map(|c| [c[0] as f32, c[1] as f32, c[2] as f32])
                        .collect();
                }
            }
            if let Some(ia) = at.de("TEXCOORD_0").indice() {
                let (v, _) = l.accessor(ia, &[2])?;
                if v.len() == n * 2 {
                    pr.uv = v.chunks(2).map(|c| [c[0] as f32, c[1] as f32]).collect();
                }
            }
            if let Some(ia) = at.de("COLOR_0").indice() {
                let (v, c) = l.accessor(ia, &[3, 4])?;
                // colores rotos: con alfa casi 0 en todos los vértices (el GLTFExporter de three r147 escribía los uint8 normalizados
                // como 0/1 en vez de 0/255) no son color de verdad y en Unity dejaban el modelo negro: se descartan
                let rotos = c == 4 && n > 0 && v.chunks(4).all(|x| x[3] < 0.05);
                if rotos {
                    e.avisos.push(format!(
                        "malla {i}, primitiva {k}: colores de vértice rotos (alfa ≈ 0), se descartan"
                    ));
                } else if v.len() == n * c {
                    pr.col = v
                        .chunks(c)
                        .map(|x| {
                            [
                                x[0] as f32,
                                x[1] as f32,
                                x[2] as f32,
                                if c == 4 { x[3] as f32 } else { 1.0 },
                            ]
                        })
                        .collect();
                }
            }
            if let (Some(ij), Some(iw)) = (at.de("JOINTS_0").indice(), at.de("WEIGHTS_0").indice())
            {
                let (j, _) = l.accessor(ij, &[4])?;
                let (w, _) = l.accessor(iw, &[4])?;
                if j.len() == n * 4 && w.len() == n * 4 {
                    pr.juntas = j
                        .chunks(4)
                        .map(|c| [c[0] as u16, c[1] as u16, c[2] as u16, c[3] as u16])
                        .collect();
                    pr.pesos = w
                        .chunks(4)
                        .map(|c| [c[0] as f32, c[1] as f32, c[2] as f32, c[3] as f32])
                        .collect();
                }
            }
            pr.ind = match p.de("indices").indice() {
                Some(ii) => {
                    let (v, _) = l.accessor(ii, &[1])?;
                    v.iter().map(|x| *x as u32).collect()
                }
                None => (0..n as u32).collect(),
            };
            let sobran = pr.ind.len() % 3;
            pr.ind.truncate(pr.ind.len() - sobran);
            if pr.ind.iter().any(|&x| x as usize >= n) {
                return Err(ErrorGlb::Indice("índice de vértice"));
            }
            if !pr.ind.is_empty() {
                malla.prims.push(pr);
            }
        }
        e.mallas.push(malla);
    }
    // nodos de la escena por defecto, en orden (padres antes que hijos)
    let nodos = j.de("nodes").lista();
    let escena = j.de("scenes").en(j.de("scene").indice().unwrap_or(0));
    let raices: Vec<usize> = if escena.es_nulo() {
        // sin escenas: las raíces son los nodos que no son hijos de nadie
        let hijos: Vec<usize> = nodos
            .iter()
            .flat_map(|n| n.de("children").lista().iter().filter_map(Valor::indice))
            .collect();
        (0..nodos.len()).filter(|i| !hijos.contains(i)).collect()
    } else {
        escena
            .de("nodes")
            .lista()
            .iter()
            .filter_map(Valor::indice)
            .collect()
    };
    let mut visto = vec![false; nodos.len()];
    let mut mapa: Vec<Option<usize>> = vec![None; nodos.len()];
    let mut piel_de: Vec<(usize, usize)> = Vec::new();
    let mut pila: Vec<(usize, Option<usize>)> =
        raices.into_iter().rev().map(|i| (i, None)).collect();
    while let Some((i, padre)) = pila.pop() {
        let Some(n) = nodos.get(i) else {
            return Err(ErrorGlb::Indice("nodo"));
        };
        if visto[i] {
            e.avisos
                .push(format!("nodo {i}: aparece dos veces, se salta"));
            continue;
        }
        visto[i] = true;
        if let Some(sk) = n.de("skin").indice() {
            piel_de.push((e.nodos.len(), sk));
        }
        let mut extras = String::new();
        if !n.de("extras").es_nulo() {
            a_json(n.de("extras"), &mut extras);
        }
        let yo = e.nodos.len();
        if let Some(li) = n
            .de("extensions")
            .de("KHR_lights_punctual")
            .de("light")
            .indice()
        {
            let d = j
                .de("extensions")
                .de("KHR_lights_punctual")
                .de("lights")
                .en(li);
            if !d.es_nulo() {
                let c = d.de("color").lista();
                let color = if c.len() == 3 {
                    [0, 1, 2].map(|k| c[k].num().unwrap_or(1.0))
                } else {
                    [1.0; 3]
                };
                e.luces.push(Luz {
                    nodo: yo,
                    nombre: d
                        .de("name")
                        .texto()
                        .or(n.de("name").texto())
                        .unwrap_or("Luz")
                        .to_string(),
                    tipo: d.de("type").texto().unwrap_or("point").to_string(),
                    color,
                    intensidad: d.de("intensity").num().unwrap_or(1.0),
                    alcance: d.de("range").num().unwrap_or(0.0).max(0.0),
                });
            }
        }
        e.nodos.push(Nodo {
            nombre: n
                .de("name")
                .texto()
                .map_or_else(|| format!("Nodo_{i}"), str::to_string),
            padre,
            local: Lector::matriz(n),
            malla: n.de("mesh").indice().filter(|m| *m < e.mallas.len()),
            extras,
            piel: None,
        });
        mapa[i] = Some(yo);
        for h in n
            .de("children")
            .lista()
            .iter()
            .rev()
            .filter_map(Valor::indice)
        {
            pila.push((h, Some(yo)));
        }
    }
    // pieles (solo las que usan nodos de la escena)
    let mut piel_mapa: Vec<Option<usize>> = Vec::new();
    for sk in j.de("skins").lista() {
        let juntas: Option<Vec<usize>> = sk
            .de("joints")
            .lista()
            .iter()
            .map(|x| x.indice().and_then(|i| mapa.get(i).copied().flatten()))
            .collect();
        let Some(juntas) = juntas.filter(|v| !v.is_empty()) else {
            e.avisos
                .push("piel con huesos fuera de la escena, se salta".into());
            piel_mapa.push(None);
            continue;
        };
        let mut inversas = vec![mat::IDENTIDAD; juntas.len()];
        if let Some(ia) = sk.de("inverseBindMatrices").indice() {
            let (v, _) = l.accessor_mat4(ia)?;
            for (k, m) in v.chunks(16).take(juntas.len()).enumerate() {
                let mut x = [0.0; 16];
                x.copy_from_slice(m);
                inversas[k] = x;
            }
        }
        piel_mapa.push(Some(e.pieles.len()));
        e.pieles.push(Piel { juntas, inversas });
    }
    for (nodo, sk) in piel_de {
        e.nodos[nodo].piel = piel_mapa.get(sk).copied().flatten();
    }
    // animaciones
    for (ai, an) in j.de("animations").lista().iter().enumerate() {
        let mut a = Animacion {
            nombre: an
                .de("name")
                .texto()
                .map_or_else(|| format!("Animacion_{ai}"), str::to_string),
            canales: Vec::new(),
        };
        let muestras = an.de("samplers").lista();
        for c in an.de("channels").lista() {
            let t = c.de("target");
            let Some(nodo) = t
                .de("node")
                .indice()
                .and_then(|i| mapa.get(i).copied().flatten())
            else {
                continue;
            };
            let ruta = match t.de("path").texto() {
                Some("translation") => Ruta::Traslacion,
                Some("rotation") => Ruta::Rotacion,
                Some("scale") => Ruta::Escala,
                _ => continue,
            };
            let Some(m) = c.de("sampler").indice().and_then(|i| muestras.get(i)) else {
                continue;
            };
            let (Some(ii), Some(io)) = (m.de("input").indice(), m.de("output").indice()) else {
                continue;
            };
            let (tiempos, _) = l.accessor(ii, &[1])?;
            let comps = if ruta == Ruta::Rotacion { 4 } else { 3 };
            let (valores, _) = l.accessor(io, &[comps])?;
            if valores.len() != tiempos.len() * comps {
                e.avisos.push(format!(
                    "animación {ai}: canal con fotogramas que no cuadran, se salta"
                ));
                continue;
            }
            a.canales.push(Canal {
                nodo,
                ruta,
                tiempos: tiempos.iter().map(|x| *x as f32).collect(),
                valores: valores.iter().map(|x| *x as f32).collect(),
            });
        }
        if !a.canales.is_empty() {
            e.animaciones.push(a);
        }
    }
    Ok(e)
}

impl Escena {
    /// Quita la malla de las piezas que solo son colisión (nombre acabado en «-colonly», el sufijo que usa Godot): en FBX y OBJ se
    /// verían. El nodo se queda (vacío) para no mover a sus hijos. Devuelve cuántas quitó.
    pub fn quitar_solo_colision(&mut self) -> usize {
        let mut n = 0;
        for nd in &mut self.nodos {
            if nd.malla.is_some() && nd.nombre.ends_with("-colonly") {
                nd.malla = None;
                n += 1;
            }
        }
        n
    }

    /// Matriz de mundo de cada nodo.
    pub fn mundos(&self) -> Vec<M4> {
        let mut out: Vec<M4> = Vec::with_capacity(self.nodos.len());
        for n in &self.nodos {
            let m = match n.padre.and_then(|p| out.get(p)) {
                Some(p) => mat::mul(p, &n.local),
                None => n.local,
            };
            out.push(m);
        }
        out
    }
    /// Imágenes que usa algún material como mapa normal (Unity las importa como «Normal map»).
    pub fn es_normal(&self, img: usize) -> bool {
        self.materiales.iter().any(|m| m.normal == Some(img))
            && !self.materiales.iter().any(|m| m.textura == Some(img))
    }
}

#[cfg(test)]
pub(crate) mod pruebas {
    use super::*;

    /// GLB a mano: JSON + binario.
    pub fn glb(json: &str, bin: &[u8]) -> Vec<u8> {
        let mut j = json.as_bytes().to_vec();
        while !j.len().is_multiple_of(4) {
            j.push(b' ');
        }
        let mut b = bin.to_vec();
        while !b.len().is_multiple_of(4) {
            b.push(0);
        }
        let total = 12 + 8 + j.len() + 8 + b.len();
        let mut out = b"glTF".to_vec();
        out.extend_from_slice(&2u32.to_le_bytes());
        out.extend_from_slice(&(total as u32).to_le_bytes());
        out.extend_from_slice(&(j.len() as u32).to_le_bytes());
        out.extend_from_slice(b"JSON");
        out.extend_from_slice(&j);
        out.extend_from_slice(&(b.len() as u32).to_le_bytes());
        out.extend_from_slice(b"BIN\0");
        out.extend_from_slice(&b);
        out
    }

    /// Un triángulo con colores uint8 normalizados `col` (RGBA por vértice), un nodo con luz puntual y uno «-colonly».
    pub fn triangulo_con_luz(col: u8) -> Vec<u8> {
        let mut bin = Vec::new();
        for v in [[0.0f32, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]] {
            for c in v {
                bin.extend_from_slice(&c.to_le_bytes());
            }
        }
        bin.extend_from_slice(&[col; 12]);
        for i in [0u16, 1, 2] {
            bin.extend_from_slice(&i.to_le_bytes());
        }
        let json = r#"{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],
          "nodes":[{"name":"Mapa","children":[1,2,3]},{"name":"Pieza","mesh":0},
                   {"name":"Luz_1","translation":[2,3,4],"extensions":{"KHR_lights_punctual":{"light":0}}},
                   {"name":"Rampa-colonly","mesh":0}],
          "extensions":{"KHR_lights_punctual":{"lights":[{"type":"point","color":[1,0.5,0.25],"intensity":3,"range":9}]}},
          "meshes":[{"primitives":[{"attributes":{"POSITION":0,"COLOR_0":1},"indices":2}]}],
          "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"},
                       {"bufferView":1,"componentType":5121,"normalized":true,"count":3,"type":"VEC4"},
                       {"bufferView":2,"componentType":5123,"count":3,"type":"SCALAR"}],
          "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":12},
                         {"buffer":0,"byteOffset":48,"byteLength":6}],
          "buffers":[{"byteLength":56}]}"#;
        glb(json, &bin)
    }

    #[test]
    fn luces_y_colores_rotos() {
        // colores 1/255 con alfa 1/255 (el fallo del GLTFExporter de three r147): se descartan con aviso
        let e = leer(&triangulo_con_luz(1)).unwrap_or_default();
        assert!(e.mallas[0].prims[0].col.is_empty());
        assert!(e
            .avisos
            .iter()
            .any(|a| a.contains("colores de vértice rotos")));
        assert_eq!(e.luces.len(), 1);
        let l = &e.luces[0];
        assert_eq!(
            (l.tipo.as_str(), l.intensidad, l.alcance, l.color),
            ("point", 3.0, 9.0, [1.0, 0.5, 0.25])
        );
        assert_eq!(e.nodos[l.nodo].nombre, "Luz_1");
        // colores de verdad (255): se quedan
        let e = leer(&triangulo_con_luz(255)).unwrap_or_default();
        assert_eq!(e.mallas[0].prims[0].col, vec![[1.0; 4]; 3]);
    }

    pub fn mueble() -> Vec<u8> {
        std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/pruebas/mueble.glb"))
            .unwrap_or_default()
    }

    #[test]
    fn lee_el_mueble_del_creador() {
        let e = leer(&mueble()).unwrap();
        assert_eq!(e.nodos.len(), 1);
        assert_eq!(e.mallas.len(), 1);
        assert_eq!(e.mallas[0].prims.len(), 3);
        assert_eq!(e.materiales.len(), 3);
        assert_eq!(e.imagenes.len(), 2);
        let p = &e.mallas[0].prims[0];
        assert!(!p.uv.is_empty() && !p.nor.is_empty() && !p.col.is_empty());
        assert_eq!(e.materiales[0].textura, Some(0));
        assert_eq!(e.materiales[0].normal, Some(1));
        assert!(e.es_normal(1) && !e.es_normal(0));
        assert!(e.imagenes[0].archivo.ends_with(".jpg"));
        assert!(e.avisos.is_empty(), "{:?}", e.avisos);
    }

    #[test]
    fn rechaza_lo_que_no_es_glb() {
        assert_eq!(leer(b"hola mundo que tal"), Err(ErrorGlb::NoEsGlb));
        let mut b = mueble();
        b.truncate(200);
        assert!(leer(&b).is_err());
    }

    #[test]
    fn quita_las_piezas_de_colision() {
        let mut e = leer(&mueble()).unwrap();
        assert_eq!(e.quitar_solo_colision(), 0);
        e.nodos[0].nombre = "muro-colonly".into();
        assert_eq!(e.quitar_solo_colision(), 1);
        assert_eq!(e.nodos[0].malla, None);
    }

    #[test]
    fn nombres_limpios() {
        assert_eq!(limpio("Árbol grande (2)", "x"), "arbol_grande_2");
        assert_eq!(limpio("###", "x"), "x");
    }
}
