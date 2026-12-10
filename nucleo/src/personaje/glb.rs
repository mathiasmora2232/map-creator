//! Escribe el personaje como GLB 2.0: un nodo raíz, el esqueleto (un nodo por hueso, rotación nula en reposo), una malla con piel
//! por parte (colores por vértice, JOINTS_0/WEIGHTS_0) y las animaciones (rotaciones de los huesos y posición de Hips).

use super::animacion::Clip;
use super::cuerpo::{Esqueleto, HUESOS};
use super::ropa::Mat;
use super::{Modelo, Parte};
use crate::json;
use std::fmt::Write;

struct Buf {
    datos: Vec<u8>,
    vistas: String,
    accesos: String,
    nv: usize,
    na: usize,
}

const F32: u32 = 5126;
const U8: u32 = 5121;
const U16: u32 = 5123;
const U32: u32 = 5125;

/// Pesos a u8 normalizado que suman exactamente 255 (la diferencia del redondeo va al mayor).
fn pesos_u8(w: [f32; 4]) -> [u8; 4] {
    let t: f32 = w.iter().map(|x| x.max(0.0)).sum();
    if t <= 0.0 {
        return [255, 0, 0, 0];
    }
    let mut q = w.map(|x| (x.max(0.0) / t * 255.0).round() as i32);
    let suma: i32 = q.iter().sum();
    let mut mayor = 0;
    for k in 1..4 {
        if q[k] > q[mayor] {
            mayor = k;
        }
    }
    q[mayor] += 255 - suma;
    q.map(|x| x.clamp(0, 255) as u8)
}

impl Buf {
    fn vista(&mut self, bytes: &[u8], destino: Option<u32>) -> usize {
        while !self.datos.len().is_multiple_of(4) {
            self.datos.push(0);
        }
        if self.nv > 0 {
            self.vistas.push(',');
        }
        let _ = write!(
            self.vistas,
            "{{\"buffer\":0,\"byteOffset\":{},\"byteLength\":{}",
            self.datos.len(),
            bytes.len()
        );
        if let Some(t) = destino {
            let _ = write!(self.vistas, ",\"target\":{t}");
        }
        self.vistas.push('}');
        self.datos.extend_from_slice(bytes);
        self.nv += 1;
        self.nv - 1
    }
    #[allow(clippy::too_many_arguments)]
    fn acceso(
        &mut self,
        vista: usize,
        tipo_c: u32,
        cuenta: usize,
        tipo: &str,
        minmax: Option<(&[f64], &[f64])>,
        normalizado: bool,
    ) -> usize {
        if self.na > 0 {
            self.accesos.push(',');
        }
        let _ = write!(self.accesos, "{{\"bufferView\":{vista},\"componentType\":{tipo_c},\"count\":{cuenta},\"type\":\"{tipo}\"");
        if normalizado {
            self.accesos.push_str(",\"normalized\":true");
        }
        if let Some((mn, mx)) = minmax {
            for (k, v) in [("min", mn), ("max", mx)] {
                let _ = write!(self.accesos, ",\"{k}\":[");
                for (i, x) in v.iter().enumerate() {
                    if i > 0 {
                        self.accesos.push(',');
                    }
                    json::num(&mut self.accesos, *x);
                }
                self.accesos.push(']');
            }
        }
        self.accesos.push('}');
        self.na += 1;
        self.na - 1
    }
    fn f32s(
        &mut self,
        v: &[f32],
        destino: Option<u32>,
        tipo: &str,
        comps: usize,
        minmax: bool,
    ) -> usize {
        let mut b = Vec::with_capacity(v.len() * 4);
        for x in v {
            b.extend_from_slice(&x.to_le_bytes());
        }
        let vista = self.vista(&b, destino);
        let mm = if minmax {
            let mut mn = vec![f64::MAX; comps];
            let mut mx = vec![f64::MIN; comps];
            for c in v.chunks(comps) {
                for i in 0..comps {
                    mn[i] = mn[i].min(c[i] as f64);
                    mx[i] = mx[i].max(c[i] as f64);
                }
            }
            Some((mn, mx))
        } else {
            None
        };
        self.acceso(
            vista,
            F32,
            v.len() / comps,
            tipo,
            mm.as_ref().map(|(a, b)| (a.as_slice(), b.as_slice())),
            false,
        )
    }
}

fn plano3(v: &[[f64; 3]]) -> Vec<f32> {
    v.iter().flat_map(|p| p.iter().map(|x| *x as f32)).collect()
}

/// Una primitiva: una parte (malla, color, piel) con su material y, si la hay, su UV (origen arriba a la izquierda).
pub struct PrimGlb<'a> {
    pub parte: &'a Parte,
    pub uv: Option<&'a [[f32; 2]]>,
    pub material: usize,
}

/// Una malla con piel: un nodo hijo de la raíz con varias primitivas (en FBX y Unity, una malla con submallas).
pub struct MallaGlb<'a> {
    pub nombre: String,
    pub prims: Vec<PrimGlb<'a>>,
}

pub struct MaterialGlb {
    pub nombre: String,
    pub mat: Mat,
    /// usa la textura del GLB (color horneado)
    pub textura: bool,
}

/// GLB del modelo. `nombre`: el del nodo raíz. Una malla por parte, cada una con su material.
pub fn escribir(m: &Modelo, nombre: &str) -> Vec<u8> {
    let mallas: Vec<MallaGlb> = m
        .partes
        .iter()
        .enumerate()
        .map(|(i, pt)| MallaGlb {
            nombre: pt.nombre.clone(),
            prims: vec![PrimGlb {
                parte: pt,
                uv: None,
                material: i,
            }],
        })
        .collect();
    let materiales: Vec<MaterialGlb> = m
        .partes
        .iter()
        .map(|pt| MaterialGlb {
            nombre: pt.nombre.clone(),
            mat: pt.mat,
            textura: false,
        })
        .collect();
    escribir_con(
        &m.esq,
        &m.clips,
        &mallas,
        &materiales,
        None,
        nombre,
        "{\"oo_personaje\":1}",
    )
}

/// GLB general: esqueleto, mallas (con piel), materiales, una imagen opcional (`(nombre, png)`) y animaciones.
/// `extras`: el JSON de `extras` del nodo raíz.
pub fn escribir_con(
    e: &Esqueleto,
    clips_: &[Clip],
    lista: &[MallaGlb],
    mats: &[MaterialGlb],
    imagen: Option<(&str, &[u8])>,
    nombre: &str,
    extras: &str,
) -> Vec<u8> {
    let mut b = Buf {
        datos: Vec::new(),
        vistas: String::new(),
        accesos: String::new(),
        nv: 0,
        na: 0,
    };
    let nh = HUESOS.len();
    // nodos: 0 raíz, 1..=nh huesos, luego un nodo por malla
    let mut nodos = String::new();
    nodos.push_str("{\"name\":");
    json::texto(
        &mut nodos,
        if nombre.is_empty() {
            "Personaje"
        } else {
            nombre
        },
    );
    nodos.push_str(",\"children\":[1");
    for i in 0..lista.len() {
        let _ = write!(nodos, ",{}", nh + 1 + i);
    }
    let _ = write!(nodos, "],\"extras\":{extras}}}");
    for (i, (n, padre)) in HUESOS.iter().enumerate() {
        let t = match padre {
            Some(p) => super::sdf::sub(e.pos[i], e.pos[*p]),
            None => e.pos[i],
        };
        nodos.push_str(",{\"name\":");
        json::texto(&mut nodos, n);
        nodos.push_str(",\"translation\":[");
        for (k, x) in t.iter().enumerate() {
            if k > 0 {
                nodos.push(',');
            }
            json::num(&mut nodos, (*x as f32) as f64);
        }
        nodos.push(']');
        let hijos: Vec<usize> = HUESOS
            .iter()
            .enumerate()
            .filter(|(_, (_, p))| *p == Some(i))
            .map(|(j, _)| j + 1)
            .collect();
        if !hijos.is_empty() {
            nodos.push_str(",\"children\":[");
            for (k, h) in hijos.iter().enumerate() {
                if k > 0 {
                    nodos.push(',');
                }
                let _ = write!(nodos, "{h}");
            }
            nodos.push(']');
        }
        nodos.push('}');
    }
    // piel: matrices inversas del enlace = trasladar −posición del hueso
    let mut ibm: Vec<f32> = Vec::with_capacity(nh * 16);
    for p in &e.pos {
        let mut mtx = [0f32; 16];
        mtx[0] = 1.0;
        mtx[5] = 1.0;
        mtx[10] = 1.0;
        mtx[15] = 1.0;
        mtx[12] = -p[0] as f32;
        mtx[13] = -p[1] as f32;
        mtx[14] = -p[2] as f32;
        ibm.extend_from_slice(&mtx);
    }
    let a_ibm = b.f32s(&ibm, None, "MAT4", 16, false);

    let mut mallas = String::new();
    for (i, ml) in lista.iter().enumerate() {
        let mut prims = String::new();
        for (k, pr) in ml.prims.iter().enumerate() {
            let pt = pr.parte;
            let pos = b.f32s(&plano3(&pt.malla.pos), Some(34962), "VEC3", 3, true);
            let nor = b.f32s(&plano3(&pt.malla.nor), Some(34962), "VEC3", 3, false);
            // colores en u16 normalizado (VEC4: glTF pide elementos alineados a 4 bytes) y pesos en u8 normalizado: un 30 % menos por vértice
            let mut cb: Vec<u8> = Vec::with_capacity(pt.color.len() * 8);
            for c in &pt.color {
                for x in [c[0], c[1], c[2], 1.0] {
                    cb.extend_from_slice(
                        &((x.clamp(0.0, 1.0) * 65535.0).round() as u16).to_le_bytes(),
                    );
                }
            }
            let vc = b.vista(&cb, Some(34962));
            let col = b.acceso(vc, U16, pt.color.len(), "VEC4", None, true);
            let jb: Vec<u8> = pt.huesos.iter().flat_map(|h| h.iter().copied()).collect();
            let vj = b.vista(&jb, Some(34962));
            let jo = b.acceso(vj, U8, pt.huesos.len(), "VEC4", None, false);
            let wb: Vec<u8> = pt.pesos.iter().flat_map(|w| pesos_u8(*w)).collect();
            let vw = b.vista(&wb, Some(34962));
            let we = b.acceso(vw, U8, pt.pesos.len(), "VEC4", None, true);
            let mut ib = Vec::with_capacity(pt.malla.tri.len() * 12);
            for t in &pt.malla.tri {
                for x in t {
                    ib.extend_from_slice(&x.to_le_bytes());
                }
            }
            let vi = b.vista(&ib, Some(34963));
            let ind = b.acceso(vi, U32, pt.malla.tri.len() * 3, "SCALAR", None, false);
            let uv = pr.uv.map(|uv| {
                let v: Vec<f32> = uv.iter().flat_map(|c| [c[0], c[1]]).collect();
                b.f32s(&v, Some(34962), "VEC2", 2, false)
            });
            if k > 0 {
                prims.push(',');
            }
            let _ = write!(
                prims,
                "{{\"attributes\":{{\"POSITION\":{pos},\"NORMAL\":{nor},\"COLOR_0\":{col},\"JOINTS_0\":{jo},\"WEIGHTS_0\":{we}"
            );
            if let Some(uv) = uv {
                let _ = write!(prims, ",\"TEXCOORD_0\":{uv}");
            }
            let _ = write!(prims, "}},\"indices\":{ind},\"material\":{}}}", pr.material);
        }
        if i > 0 {
            mallas.push(',');
        }
        mallas.push_str("{\"name\":");
        json::texto(&mut mallas, &ml.nombre);
        let _ = write!(mallas, ",\"primitives\":[{prims}]}}");
        nodos.push_str(",{\"name\":");
        json::texto(&mut nodos, &ml.nombre);
        let _ = write!(nodos, ",\"mesh\":{i},\"skin\":0}}");
    }
    let mut materiales = String::new();
    for (i, mt) in mats.iter().enumerate() {
        if i > 0 {
            materiales.push(',');
        }
        materiales.push_str("{\"name\":");
        json::texto(&mut materiales, &mt.nombre);
        materiales.push_str(",\"pbrMetallicRoughness\":{\"baseColorFactor\":[1,1,1,");
        json::num(&mut materiales, mt.mat.opacidad);
        materiales.push(']');
        if mt.textura && imagen.is_some() {
            materiales.push_str(",\"baseColorTexture\":{\"index\":0}");
        }
        materiales.push_str(",\"metallicFactor\":");
        json::num(&mut materiales, mt.mat.metal);
        materiales.push_str(",\"roughnessFactor\":");
        json::num(&mut materiales, mt.mat.rugosidad);
        materiales.push('}');
        if mt.mat.opacidad < 0.999 {
            materiales.push_str(",\"alphaMode\":\"BLEND\"");
        }
        materiales.push('}');
    }
    let mut texturas = String::new();
    if let Some((nom, png)) = imagen {
        let vi = b.vista(png, None);
        texturas.push_str(",\"images\":[{\"name\":");
        json::texto(&mut texturas, nom);
        let _ = write!(
            texturas,
            ",\"mimeType\":\"image/png\",\"bufferView\":{vi}}}],\"samplers\":[{{\"magFilter\":9729,\"minFilter\":9729,\"wrapS\":33071,\"wrapT\":33071}}],\"textures\":[{{\"sampler\":0,\"source\":0}}]"
        );
    }

    // animaciones
    let mut anims = String::new();
    for (ci, clip) in clips_.iter().enumerate() {
        let n = clip.rot.len();
        let tiempos: Vec<f32> = (0..n)
            .map(|k| (clip.duracion * k as f64 / (n - 1).max(1) as f64) as f32)
            .collect();
        let a_t = b.f32s(&tiempos, None, "SCALAR", 1, true);
        let mut muestras = String::new();
        let mut canales = String::new();
        let mut ns = 0;
        let canal = |muestras: &mut String,
                     canales: &mut String,
                     salida: usize,
                     nodo: usize,
                     ruta: &str,
                     ns: &mut usize| {
            if *ns > 0 {
                muestras.push(',');
                canales.push(',');
            }
            let _ = write!(
                muestras,
                "{{\"input\":{a_t},\"output\":{salida},\"interpolation\":\"LINEAR\"}}"
            );
            let _ = write!(
                canales,
                "{{\"sampler\":{},\"target\":{{\"node\":{nodo},\"path\":\"{ruta}\"}}}}",
                *ns
            );
            *ns += 1;
        };
        for h in 0..nh {
            let quieto = clip.rot.iter().all(|f| (f[h][3] - 1.0).abs() < 1e-7);
            if quieto {
                continue;
            }
            let v: Vec<f32> = clip
                .rot
                .iter()
                .flat_map(|f| f[h].iter().map(|x| *x as f32))
                .collect();
            let a = b.f32s(&v, None, "VEC4", 4, false);
            canal(&mut muestras, &mut canales, a, h + 1, "rotation", &mut ns);
        }
        let v = plano3(&clip.hips);
        let a = b.f32s(&v, None, "VEC3", 3, false);
        canal(&mut muestras, &mut canales, a, 1, "translation", &mut ns);
        if ci > 0 {
            anims.push(',');
        }
        anims.push_str("{\"name\":");
        json::texto(&mut anims, clip.nombre);
        let _ = write!(
            anims,
            ",\"samplers\":[{muestras}],\"channels\":[{canales}]}}"
        );
    }

    let mut juntas = String::new();
    for i in 0..nh {
        if i > 0 {
            juntas.push(',');
        }
        let _ = write!(juntas, "{}", i + 1);
    }
    while !b.datos.len().is_multiple_of(4) {
        b.datos.push(0);
    }
    let mut j = String::new();
    let _ = write!(
        j,
        "{{\"asset\":{{\"version\":\"2.0\",\"generator\":\"Map Creator · personajes\"}},\"scene\":0,\"scenes\":[{{\"nodes\":[0]}}],\
         \"nodes\":[{nodos}],\"meshes\":[{mallas}],\"materials\":[{materiales}]{texturas},\
         \"skins\":[{{\"name\":\"Esqueleto\",\"joints\":[{juntas}],\"skeleton\":1,\"inverseBindMatrices\":{a_ibm}}}],\
         \"animations\":[{anims}],\"accessors\":[{}],\"bufferViews\":[{}],\"buffers\":[{{\"byteLength\":{}}}]}}",
        b.accesos,
        b.vistas,
        b.datos.len()
    );
    let _ = U8;
    let mut jb = j.into_bytes();
    while !jb.len().is_multiple_of(4) {
        jb.push(b' ');
    }
    let total = 12 + 8 + jb.len() + 8 + b.datos.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(jb.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&jb);
    out.extend_from_slice(&(b.datos.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(&b.datos);
    out
}

#[cfg(test)]
mod pruebas {
    use super::super::{armar, parametros::Personaje};

    #[test]
    fn glb_valido_que_lee_el_lector() {
        let p = Personaje::desde_json(br#"{"ropa":[{"pieza":"camiseta"},{"pieza":"pantalon"}]}"#)
            .unwrap_or(Personaje::defecto());
        let g = super::escribir(&armar(&p, 0.016), "Prueba");
        assert_eq!(&g[0..4], b"glTF");
        let e = crate::gltf::leer(&g);
        assert!(e.is_ok(), "{:?}", e.err());
        if let Ok(e) = e {
            assert!(e.nodos.iter().any(|n| n.nombre == "LeftUpperArm"));
            assert!(e.mallas.iter().any(|m| m.nombre == "camiseta"));
            assert_eq!(e.pieles.len(), 1);
            assert_eq!(e.pieles[0].juntas.len(), super::HUESOS.len());
            assert_eq!(e.animaciones.len(), 9);
            assert!(e
                .mallas
                .iter()
                .all(|m| m.prims.iter().all(|p| p.pesos.len() == p.pos.len())));
        }
        // FBX: huesos, piel con clusters, pose de enlace y las 5 animaciones
        let fbx = crate::convertir(crate::Formato::Fbx, &g, "Prueba", false);
        assert!(fbx.is_ok());
        let Ok(fbx) = fbx else { return };
        let (_, raiz) = crate::fbx::leer(&fbx).unwrap_or_default();
        let obj = raiz.iter().find(|n| n.nombre == "Objects");
        assert!(obj.is_some());
        let Some(obj) = obj else { return };
        let tipo = |n: &crate::fbx::Nodo| match n.props.get(2) {
            Some(crate::fbx::Prop::S(t)) => t.clone(),
            _ => String::new(),
        };
        let cuenta = |nombre: &str, t: &str| {
            obj.hijos
                .iter()
                .filter(|n| n.nombre == nombre && tipo(n) == t)
                .count()
        };
        assert_eq!(cuenta("Model", "LimbNode"), super::HUESOS.len());
        assert!(cuenta("Deformer", "Skin") >= 3);
        assert!(cuenta("Deformer", "Cluster") > 54);
        assert_eq!(cuenta("Pose", "BindPose"), 1);
        assert_eq!(
            obj.hijos
                .iter()
                .filter(|n| n.nombre == "AnimationStack")
                .count(),
            9
        );
        // .unitypackage: el FBX va como humanoide con sus animaciones
        let up =
            crate::convertir(crate::Formato::UnityPackage, &g, "Prueba", false).unwrap_or_default();
        let tar = crate::unitypackage::gunzip(&up)
            .and_then(|t| crate::unitypackage::leer_tar(&t))
            .unwrap_or_default();
        let meta = tar.iter().find(|(n, d)| {
            n.ends_with("asset.meta") && String::from_utf8_lossy(d).contains("ModelImporter")
        });
        assert!(meta.is_some_and(|(_, d)| {
            let t = String::from_utf8_lossy(d);
            t.contains("animationType: 3") && t.contains("importAnimation: 1")
        }));
    }
}
