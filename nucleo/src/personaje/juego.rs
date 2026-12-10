//! Personajes para juegos (Unity, FBX y GLB): versión reducida, una malla con submallas, LODs, color horneado en una textura y
//! un manifiesto con los datos de juego y el mapa de animaciones.
//!
//! - Calidad: los triángulos del LOD0 (p. ej. 20 000); con LODs, LOD1 a la mitad y LOD2 a la cuarta parte. `0` = sin reducir.
//! - Una malla por LOD (`<Nombre>_LOD0`…, o `<Nombre>` sin LODs) con una primitiva por material: en Unity, una malla con submallas.
//!   Los ojos van juntos en la submalla «ojos» (no se animan aparte).
//! - Textura: las partes de un solo color ocupan una celda lisa del atlas (sus vértices no se duplican); las que tienen dibujo (piel,
//!   ojos, bandas) llevan un trocito de atlas por cada par de triángulos con el color de vértice interpolado. Los colores de vértice
//!   siguen en la malla (`colorDeVertices`).
//! - Pies en y = 0 (lo hace `armar`).

use super::animacion::Clip;
use super::cuerpo::Esqueleto;
use super::decimar;
use super::glb::{self, MallaGlb, MaterialGlb, PrimGlb};
use super::parametros::{Personaje, TABLA};
use super::{armar, Parte};
use crate::json::{self, Valor};
use std::fmt::Write;

/// Tamaño de celda de la rejilla del creador para juegos (antes de reducir).
pub const PASO: f64 = 0.009;

#[derive(Debug, Clone, PartialEq)]
pub struct Opciones {
    /// triángulos del LOD0; 0 = sin reducir
    pub triangulos: usize,
    pub lods: bool,
}

/// Datos de juego del personaje (bloque `juego` de sus parámetros, ya validado con la tabla).
#[derive(Debug, Clone, PartialEq)]
pub struct DatosJuego {
    pub rol: String,
    pub clase: String,
    pub vida: f64,
}

/// `juego` de los parámetros con las reglas de `parametros.json` (gemela de `limpiar` en api/app/personajes.py).
pub fn datos_juego(j: &Valor) -> Option<DatosJuego> {
    let t = json::leer(TABLA.as_bytes()).ok()?;
    let g = j.de("juego");
    if !matches!(g, Valor::Objeto(_)) {
        return None;
    }
    let roles: Vec<&str> = t
        .de("juego")
        .de("roles")
        .lista()
        .iter()
        .filter_map(|x| x.texto())
        .collect();
    let rol = g
        .de("rol")
        .texto()
        .filter(|r| roles.contains(r))
        .unwrap_or("npc")
        .to_string();
    let clase: String = g
        .de("clase")
        .texto()
        .unwrap_or("")
        .trim()
        .chars()
        .take(40)
        .collect();
    let r = t.de("juego").de("vida");
    let (a, b, d) = (
        r.en(0).num().unwrap_or(1.0),
        r.en(1).num().unwrap_or(100_000.0),
        r.en(2).num().unwrap_or(100.0),
    );
    let vida = g
        .de("vida")
        .num()
        .filter(|x| x.is_finite())
        .unwrap_or(d)
        .clamp(a, b)
        .round();
    Some(DatosJuego { rol, clase, vida })
}

/// Cada LOD: sus partes con la UV de cada vértice.
pub type LodsConUv = Vec<Vec<(Parte, Vec<[f32; 2]>)>>;

pub struct Atlas {
    pub ancho: usize,
    pub png: Vec<u8>,
}

/// El personaje listo para juegos.
pub struct ModeloJuego {
    pub esq: Esqueleto,
    pub clips: Vec<Clip>,
    /// por LOD: partes (una por material, en el mismo orden en todos los LOD) con su UV
    pub lods: LodsConUv,
    pub materiales: Vec<MaterialGlb>,
    pub atlas: Atlas,
    pub altura: f64,
}

impl ModeloJuego {
    pub fn triangulos(&self) -> Vec<usize> {
        self.lods
            .iter()
            .map(|l| l.iter().map(|(p, _)| p.malla.tri.len()).sum())
            .collect()
    }
}

/// Junta los ojos en una sola parte «ojos».
fn juntar_ojos(partes: Vec<Parte>) -> Vec<Parte> {
    let mut out: Vec<Parte> = Vec::new();
    let mut ojos: Option<Parte> = None;
    for p in partes {
        if !p.nombre.starts_with("ojo_") {
            out.push(p);
            continue;
        }
        match ojos.as_mut() {
            None => {
                let mut o = p;
                o.nombre = "ojos".into();
                ojos = Some(o);
            }
            Some(o) => {
                let base = o.malla.pos.len() as u32;
                o.malla.pos.extend(p.malla.pos);
                o.malla.nor.extend(p.malla.nor);
                o.malla.tri.extend(
                    p.malla
                        .tri
                        .iter()
                        .map(|t| [t[0] + base, t[1] + base, t[2] + base]),
                );
                o.color.extend(p.color);
                o.huesos.extend(p.huesos);
                o.pesos.extend(p.pesos);
            }
        }
    }
    if let Some(o) = ojos {
        out.insert(1.min(out.len()), o);
    }
    out
}

/// ¿La parte tiene dibujo (colores distintos) o es lisa? Devuelve el color medio si es lisa.
fn lisa(p: &Parte) -> Option<[f32; 3]> {
    if p.color.is_empty() {
        return Some([1.0; 3]);
    }
    let n = p.color.len() as f32;
    let mut m = [0f32; 3];
    for c in &p.color {
        for i in 0..3 {
            m[i] += c[i] / n;
        }
    }
    let lejos = p
        .color
        .iter()
        .map(|c| (0..3).map(|i| (c[i] - m[i]).abs()).fold(0f32, f32::max))
        .fold(0f32, f32::max);
    (lejos < 0.02).then_some(m)
}

fn srgb(x: f32) -> u8 {
    let x = x.clamp(0.0, 1.0);
    let s = if x <= 0.003_130_8 {
        x * 12.92
    } else {
        1.055 * x.powf(1.0 / 2.4) - 0.055
    };
    (s * 255.0).round().clamp(0.0, 255.0) as u8
}

/// Hornea los colores: devuelve cada parte (las de dibujo con un vértice por esquina) con su UV, y el atlas.
fn hornear(lods: Vec<Vec<Parte>>) -> (LodsConUv, Atlas) {
    let n_mat = lods.first().map_or(0, |l| l.len());
    // lisa o con dibujo: lo decide el LOD0 (todas las LOD usan las mismas celdas lisas)
    let lisas: Vec<Option<[f32; 3]>> = lods
        .first()
        .map(|l| l.iter().map(lisa).collect())
        .unwrap_or_default();
    let mut con_dibujo = 0usize;
    for l in &lods {
        for (k, p) in l.iter().enumerate() {
            if lisas.get(k).copied().flatten().is_none() {
                con_dibujo += p.malla.tri.len();
            }
        }
    }
    let celdas = n_mat + con_dibujo.div_ceil(2);
    let lado = (celdas as f64).sqrt().ceil().max(1.0) as usize;
    let ancho = [256usize, 512, 1024, 2048]
        .into_iter()
        .find(|s| s / lado >= 10)
        .unwrap_or(2048);
    let px = (ancho / lado).max(2);
    let mut img = vec![0u8; ancho * ancho * 3];
    let celda_uv = |c: usize| -> (f32, f32, f32) {
        let (cx, cy) = (c % lado, c / lado);
        (
            (cx * px) as f32 / ancho as f32,
            (cy * px) as f32 / ancho as f32,
            px as f32 / ancho as f32,
        )
    };
    // celdas lisas: una por material
    for (k, l) in lisas.iter().enumerate() {
        let c = l.unwrap_or([1.0; 3]);
        let (cx, cy) = (k % lado * px, k / lado * px);
        for y in cy..(cy + px).min(ancho) {
            for x in cx..(cx + px).min(ancho) {
                let o = (y * ancho + x) * 3;
                img[o] = srgb(c[0]);
                img[o + 1] = srgb(c[1]);
                img[o + 2] = srgb(c[2]);
            }
        }
    }
    let mut siguiente = n_mat;
    let pad = 1.5 / ancho as f32;
    let mut out = Vec::with_capacity(lods.len());
    for l in lods {
        let mut lod = Vec::with_capacity(l.len());
        for (k, p) in l.into_iter().enumerate() {
            if lisas.get(k).copied().flatten().is_some() {
                let (u, v, t) = celda_uv(k);
                let uv = vec![[u + t * 0.5, v + t * 0.5]; p.malla.pos.len()];
                lod.push((p, uv));
                continue;
            }
            // un vértice por esquina, y cada par de triángulos en una celda
            let mut q = Parte {
                nombre: p.nombre.clone(),
                malla: Default::default(),
                color: Vec::with_capacity(p.malla.tri.len() * 3),
                huesos: Vec::with_capacity(p.malla.tri.len() * 3),
                pesos: Vec::with_capacity(p.malla.tri.len() * 3),
                mat: p.mat,
            };
            let mut uv = Vec::with_capacity(p.malla.tri.len() * 3);
            for (f, t) in p.malla.tri.iter().enumerate() {
                if f % 2 == 0 && f > 0 {
                    siguiente += 1;
                }
                let (u, v, s) = celda_uv(siguiente);
                // mitad de abajo a la izquierda o de arriba a la derecha, con margen
                let esq: [[f32; 2]; 3] = if f % 2 == 0 {
                    [
                        [u + pad, v + pad],
                        [u + s - 2.0 * pad, v + pad],
                        [u + pad, v + s - 2.0 * pad],
                    ]
                } else {
                    [
                        [u + s - pad, v + s - pad],
                        [u + 2.0 * pad, v + s - pad],
                        [u + s - pad, v + 2.0 * pad],
                    ]
                };
                let base = q.malla.pos.len() as u32;
                for (k2, &i) in t.iter().enumerate() {
                    let i = i as usize;
                    q.malla.pos.push(p.malla.pos[i]);
                    q.malla.nor.push(p.malla.nor[i]);
                    q.color.push(p.color[i]);
                    q.huesos.push(p.huesos[i]);
                    q.pesos.push(p.pesos[i]);
                    uv.push(esq[k2]);
                }
                q.malla.tri.push([base, base + 1, base + 2]);
                pintar(
                    &mut img,
                    ancho,
                    (u, v, s),
                    f % 2 == 1,
                    [
                        p.color[t[0] as usize],
                        p.color[t[1] as usize],
                        p.color[t[2] as usize],
                    ],
                    &esq,
                );
            }
            siguiente += 1;
            lod.push((q, uv));
        }
        out.push(lod);
    }
    let rgba: Vec<u8> = img
        .chunks(3)
        .flat_map(|c| [c[0], c[1], c[2], 255])
        .collect();
    let png = crate::png::rgba(ancho, ancho, &rgba).unwrap_or_default();
    (out, Atlas { ancho, png })
}

/// Pinta la mitad de una celda con el color interpolado del triángulo (los píxeles del margen toman el borde más cercano).
fn pintar(
    img: &mut [u8],
    ancho: usize,
    (u, v, s): (f32, f32, f32),
    arriba: bool,
    col: [[f32; 3]; 3],
    esq: &[[f32; 2]; 3],
) {
    let w = ancho as f32;
    let (x0, y0) = ((u * w).round() as usize, (v * w).round() as usize);
    let n = (s * w).round() as usize;
    let (a, b, c) = (esq[0], esq[1], esq[2]);
    let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if det.abs() < 1e-12 {
        return;
    }
    for py in 0..n {
        for pxx in 0..n {
            // mitad: x + y < n (abajo-izquierda) o ≥ n (arriba-derecha); la diagonal la pintan las dos
            let suma = pxx + py;
            if (!arriba && suma > n) || (arriba && suma + 1 < n) {
                continue;
            }
            let (x, y) = (x0 + pxx, y0 + py);
            if x >= ancho || y >= ancho {
                continue;
            }
            let p = [(x as f32 + 0.5) / w, (y as f32 + 0.5) / w];
            let l1 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det;
            let l2 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
            let mut l = [l1.max(0.0), l2.max(0.0), (1.0 - l1 - l2).max(0.0)];
            let t = l[0] + l[1] + l[2];
            if t <= 0.0 {
                continue;
            }
            for x in &mut l {
                *x /= t;
            }
            let o = (y * ancho + x) * 3;
            for k in 0..3 {
                img[o + k] = srgb(l[0] * col[0][k] + l[1] * col[1][k] + l[2] * col[2][k]);
            }
        }
    }
}

/// Arma el personaje para juegos.
pub fn modelo(p: &Personaje, o: &Opciones) -> ModeloJuego {
    let m = armar(p, PASO);
    let altura = m
        .partes
        .iter()
        .flat_map(|pt| pt.malla.pos.iter().map(|q| q[1]))
        .fold(0.0, f64::max);
    let partes = juntar_ojos(m.partes);
    let objetivos: Vec<usize> = if o.triangulos == 0 {
        vec![0]
    } else if o.lods {
        vec![o.triangulos, o.triangulos / 2, o.triangulos / 4]
    } else {
        vec![o.triangulos]
    };
    let lods: Vec<Vec<Parte>> = objetivos
        .iter()
        .map(|&t| {
            if t == 0 {
                partes.iter().map(decimar::copia).collect()
            } else {
                decimar::reducir(&partes, t)
            }
        })
        .collect();
    let materiales = partes
        .iter()
        .map(|pt| MaterialGlb {
            nombre: pt.nombre.clone(),
            mat: pt.mat,
            textura: true,
        })
        .collect();
    let (lods, atlas) = hornear(lods);
    ModeloJuego {
        esq: m.esq,
        clips: m.clips,
        lods,
        materiales,
        atlas,
        altura,
    }
}

/// Nombre de la malla de cada LOD.
pub fn nombre_malla(nombre: &str, lod: usize, hay_lods: bool) -> String {
    if hay_lods {
        format!("{nombre}_LOD{lod}")
    } else {
        nombre.to_string()
    }
}

/// GLB del personaje para juegos (la textura va dentro).
pub fn glb(m: &ModeloJuego, nombre: &str) -> Vec<u8> {
    let hay_lods = m.lods.len() > 1;
    let mallas: Vec<MallaGlb> = m
        .lods
        .iter()
        .enumerate()
        .map(|(i, l)| MallaGlb {
            nombre: nombre_malla(nombre, i, hay_lods),
            prims: l
                .iter()
                .enumerate()
                .map(|(k, (p, uv))| PrimGlb {
                    parte: p,
                    uv: Some(uv.as_slice()),
                    material: k,
                })
                .collect(),
        })
        .collect();
    let textura = format!("{nombre}_color");
    glb::escribir_con(
        &m.esq,
        &m.clips,
        &mallas,
        &m.materiales,
        Some((&textura, &m.atlas.png)),
        nombre,
        "{\"oo_personaje\":1,\"oo_juego\":1}",
    )
}

/// Qué animación usa un juego para cada acción (la de atacar de un hechicero es lanzar el hechizo).
pub fn mapa_animaciones(d: Option<&DatosJuego>) -> Vec<(&'static str, &'static str)> {
    let magia = d.is_some_and(|d| {
        let c = d.clase.to_lowercase();
        [
            "hechicer",
            "mago",
            "maga",
            "brujo",
            "bruja",
            "liche",
            "chaman",
            "chamán",
            "sacerdot",
            "nigromante",
        ]
        .iter()
        .any(|x| c.contains(x))
    });
    vec![
        ("quieto", "quieto"),
        ("caminar", "caminar"),
        ("correr", "correr"),
        ("atacar", if magia { "lanzar_hechizo" } else { "atacar" }),
        ("lanzar_hechizo", "lanzar_hechizo"),
        ("golpeado", "golpeado"),
        ("morir", "morir"),
        ("saludar", "saludar"),
        ("sentarse", "sentarse"),
    ]
}

/// Manifiesto `personaje.json` del paquete de Unity (lo lee `MapCreatorPersonajes_v1.cs`).
pub fn manifiesto(
    m: &ModeloJuego,
    d: Option<&DatosJuego>,
    nombre: &str,
    carpeta: &str,
    fbx: &str,
    textura: &str,
) -> String {
    let mut s = String::from("{\"tipo\":\"personaje\",\"importador\":1,\"version\":1,\"nombre\":");
    json::texto(&mut s, nombre);
    s.push_str(",\"carpeta\":");
    json::texto(&mut s, carpeta);
    s.push_str(",\"fbx\":");
    json::texto(&mut s, fbx);
    s.push_str(",\"textura\":");
    json::texto(&mut s, textura);
    s.push_str(",\"altura\":");
    json::num(&mut s, (m.altura * 1000.0).round() / 1000.0);
    s.push_str(",\"triangulos\":[");
    for (i, t) in m.triangulos().iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        let _ = write!(s, "{t}");
    }
    s.push_str("],\"mallas\":[");
    let hay_lods = m.lods.len() > 1;
    for i in 0..m.lods.len() {
        if i > 0 {
            s.push(',');
        }
        json::texto(&mut s, &nombre_malla(nombre, i, hay_lods));
    }
    s.push_str("],\"materiales\":[");
    for (i, mt) in m.materiales.iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str("{\"nombre\":");
        json::texto(&mut s, &mt.nombre);
        s.push_str(",\"color\":[1,1,1,");
        json::num(&mut s, mt.mat.opacidad);
        s.push_str("],\"textura\":");
        json::texto(&mut s, textura);
        s.push_str(",\"colorDeVertices\":true,\"metal\":");
        json::num(&mut s, mt.mat.metal);
        s.push_str(",\"suavidad\":");
        json::num(&mut s, ((1.0 - mt.mat.rugosidad) * 1000.0).round() / 1000.0);
        let _ = write!(s, ",\"transparente\":{}}}", mt.mat.opacidad < 0.999);
    }
    s.push_str("],\"animaciones\":[");
    for (i, c) in m.clips.iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str("{\"nombre\":");
        json::texto(&mut s, c.nombre);
        s.push_str(",\"duracion\":");
        json::num(&mut s, c.duracion);
        let _ = write!(s, ",\"bucle\":{}}}", c.bucle);
    }
    s.push_str("],\"juego\":{");
    if let Some(d) = d {
        s.push_str("\"rol\":");
        json::texto(&mut s, &d.rol);
        s.push_str(",\"clase\":");
        json::texto(&mut s, &d.clase);
        s.push_str(",\"vida\":");
        json::num(&mut s, d.vida);
        s.push(',');
    }
    s.push_str("\"altura\":");
    json::num(&mut s, (m.altura * 1000.0).round() / 1000.0);
    s.push_str(",\"animaciones\":{");
    for (i, (k, v)) in mapa_animaciones(d).iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        json::texto(&mut s, k);
        s.push(':');
        json::texto(&mut s, v);
    }
    // lo mismo en lista, para JsonUtility de Unity (no lee objetos con claves libres)
    s.push_str("}},\"mapa_animaciones\":[");
    for (i, (k, v)) in mapa_animaciones(d).iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str("{\"accion\":");
        json::texto(&mut s, k);
        s.push_str(",\"clip\":");
        json::texto(&mut s, v);
        s.push('}');
    }
    s.push_str("],\"ejes\":\"Y arriba, 1 unidad = 1 metro, mira hacia +Z de Unity; el personaje no sale espejado (la izquierda queda a la izquierda). Pies en y = 0.\"}\n");
    s
}

#[cfg(test)]
mod pruebas {
    use super::*;

    pub fn mago() -> (Personaje, Valor) {
        let j = br##"{"cuerpo":{"altura_m":1.82,"edad":0.95},"pelo":"largo","barba":"larga","colores":{"pelo":"#d8d8d8","barba":"#d0d0d0"},
            "ropa":[{"pieza":"abrigo","color":"#5a4636"},{"pieza":"camisa"},{"pieza":"pantalon"},{"pieza":"botas"},{"pieza":"guantes"},
            {"pieza":"cinturon"},{"pieza":"sombrero","color":"#3a3550"}],
            "juego":{"rol":"enemigo","clase":"Hechicero","vida":150}}"##;
        let v = json::leer(j).unwrap_or(Valor::Nulo);
        (Personaje::desde_valor(&v), v)
    }

    #[test]
    fn mago_para_unity() {
        let (p, v) = mago();
        let m = modelo(
            &p,
            &Opciones {
                triangulos: 20_000,
                lods: true,
            },
        );
        let t = m.triangulos();
        assert_eq!(t.len(), 3);
        assert!(t[0] <= 21_500 && t[0] >= 12_000, "LOD0 con {t:?}");
        assert!(t[1] < t[0] && t[2] < t[1], "{t:?}");
        // una submalla por material, igual en todos los LOD, y los ojos juntos
        let nombres: Vec<&str> = m.materiales.iter().map(|x| x.nombre.as_str()).collect();
        assert!(
            nombres.contains(&"ojos") && !nombres.iter().any(|n| n.starts_with("ojo_")),
            "{nombres:?}"
        );
        assert!(m.lods.iter().all(|l| l.len() == nombres.len()));
        // pies en el suelo y UV dentro del atlas
        let suelo = m.lods[0]
            .iter()
            .flat_map(|(p, _)| p.malla.pos.iter().map(|q| q[1]))
            .fold(f64::MAX, f64::min);
        assert!(suelo.abs() < 0.01, "pies en {suelo}");
        for l in &m.lods {
            for (p, uv) in l {
                assert_eq!(uv.len(), p.malla.pos.len());
                assert!(uv
                    .iter()
                    .all(|c| (0.0..=1.0).contains(&c[0]) && (0.0..=1.0).contains(&c[1])));
            }
        }
        // el atlas no es blanco: tiene los colores del abrigo y de la barba
        let (w, h, px) = crate::png::leer_rgba(&m.atlas.png).unwrap_or_default();
        assert!(w == m.atlas.ancho && h == w && w >= 256);
        let blancos = px
            .chunks(4)
            .filter(|c| c[0] > 245 && c[1] > 245 && c[2] > 245)
            .count();
        assert!(blancos * 2 < px.len() / 4, "atlas casi blanco");
        // datos de juego y mapa de animaciones
        let d = datos_juego(&v);
        assert_eq!(
            d.as_ref().map(|d| (d.rol.as_str(), d.vida)),
            Some(("enemigo", 150.0))
        );
        let man = manifiesto(
            &m,
            d.as_ref(),
            "Mago",
            "Assets/MapCreator/Personajes/Mago",
            "x.fbx",
            "x.png",
        );
        let j = json::leer(man.as_bytes()).unwrap_or(Valor::Nulo);
        assert_eq!(j.de("tipo").texto(), Some("personaje"));
        assert_eq!(
            j.de("juego").de("animaciones").de("atacar").texto(),
            Some("lanzar_hechizo")
        );
        let bucles: Vec<&str> = j
            .de("animaciones")
            .lista()
            .iter()
            .filter(|a| a.de("bucle") == &Valor::Bool(true))
            .filter_map(|a| a.de("nombre").texto())
            .collect();
        for n in ["quieto", "caminar", "correr"] {
            assert!(bucles.contains(&n), "{n} sin bucle");
        }
        assert!(!bucles.contains(&"morir"));
        assert!(!man.contains("espejado en X"));
        // GLB: se vuelve a leer con la piel, la textura y las 9 animaciones
        let g = glb(&m, "Mago");
        let e = crate::gltf::leer(&g);
        assert!(e.is_ok(), "{:?}", e.err());
        if let Ok(e) = e {
            assert_eq!(e.mallas.len(), 3);
            assert!(e.mallas.iter().all(|x| x.prims.len() == nombres.len()));
            assert_eq!(e.imagenes.len(), 1);
            assert_eq!(e.animaciones.len(), 9);
            assert!(e.nodos.iter().any(|n| n.nombre == "Mago_LOD2"));
        }
    }

    #[test]
    fn datos_de_juego_validados() {
        let v = json::leer(br#"{"juego":{"rol":"dios","clase":"  Un nombre de clase muy largo que no cabe en cuarenta letras  ","vida":-5}}"#).unwrap_or(Valor::Nulo);
        let d = datos_juego(&v);
        assert!(d
            .as_ref()
            .is_some_and(|d| d.rol == "npc" && d.vida == 1.0 && d.clase.chars().count() == 40));
        assert!(datos_juego(&Valor::Nulo).is_none());
        assert_eq!(mapa_animaciones(d.as_ref())[3].1, "atacar");
    }
}
