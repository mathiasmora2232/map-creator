//! Reducir triángulos (para juegos): colapso de aristas con error cuadrático (Garland y Heckbert).
//!
//! - Cada vértice acumula los planos de sus triángulos (por área); colapsar una arista cuesta la distancia al cuadrado a esos planos
//!   desde el punto elegido (uno de los dos extremos o el medio).
//! - Los bordes abiertos (donde se cortó una prenda) llevan planos perpendiculares con mucho peso: no se encogen.
//! - Un cambio fuerte de color entre los dos extremos encarece el colapso (iris, pupila, bandas): los dibujos no se borran.
//! - No se colapsa si algún triángulo se daría la vuelta o si la malla dejaría de ser una superficie (condición de enlace).
//!
//! Color, huesos y pesos del punto que queda: los del extremo elegido, o la media en el medio. Las normales se recalculan al final.

use super::sdf::{add, cross, dot, len, mul, norm, sub, V3};
use super::Parte;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};

type Q = [f64; 10];

fn q_plano(n: V3, d: f64, w: f64) -> Q {
    let [a, b, c] = n;
    [
        w * a * a,
        w * a * b,
        w * a * c,
        w * a * d,
        w * b * b,
        w * b * c,
        w * b * d,
        w * c * c,
        w * c * d,
        w * d * d,
    ]
}

fn q_sumar(a: &mut Q, b: &Q) {
    for i in 0..10 {
        a[i] += b[i];
    }
}

fn q_error(q: &Q, v: V3) -> f64 {
    let [x, y, z] = v;
    q[0] * x * x
        + 2.0 * q[1] * x * y
        + 2.0 * q[2] * x * z
        + 2.0 * q[3] * x
        + q[4] * y * y
        + 2.0 * q[5] * y * z
        + 2.0 * q[6] * y
        + q[7] * z * z
        + 2.0 * q[8] * z
        + q[9]
}

#[derive(PartialEq)]
struct Cand {
    coste: f64,
    a: u32,
    b: u32,
    va: u32,
    vb: u32,
    /// 0: queda en a, 1: queda en b, 2: en el medio
    donde: u8,
}
impl Eq for Cand {}
impl Ord for Cand {
    fn cmp(&self, o: &Self) -> Ordering {
        o.coste.total_cmp(&self.coste) // montículo de mínimos
    }
}
impl PartialOrd for Cand {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

fn mezclar_pesos(h1: [u8; 4], w1: [f32; 4], h2: [u8; 4], w2: [f32; 4]) -> ([u8; 4], [f32; 4]) {
    let mut acum: Vec<(u8, f32)> = Vec::with_capacity(8);
    for (h, w) in h1.iter().zip(w1).chain(h2.iter().zip(w2)) {
        if w <= 0.0 {
            continue;
        }
        match acum.iter_mut().find(|(x, _)| x == h) {
            Some(e) => e.1 += w * 0.5,
            None => acum.push((*h, w * 0.5)),
        }
    }
    acum.sort_by(|a, b| b.1.total_cmp(&a.1));
    acum.truncate(4);
    let total: f32 = acum.iter().map(|x| x.1).sum();
    let mut h = [0u8; 4];
    let mut w = [0f32; 4];
    if total <= 0.0 {
        w[0] = 1.0;
        h[0] = h1[0];
        return (h, w);
    }
    for (i, (b, p)) in acum.iter().enumerate() {
        h[i] = *b;
        w[i] = p / total;
    }
    (h, w)
}

/// La parte con unos `objetivo` triángulos como mucho (si se puede sin romperla). Si ya tiene menos, la devuelve igual.
pub fn decimar(pt: &Parte, objetivo: usize) -> Parte {
    let n = pt.malla.pos.len();
    let mut tri: Vec<[u32; 3]> = pt.malla.tri.clone();
    if tri.len() <= objetivo || n < 4 {
        return copia(pt);
    }
    let mut pos = pt.malla.pos.clone();
    let mut color = pt.color.clone();
    let mut huesos = pt.huesos.clone();
    let mut pesos = pt.pesos.clone();
    let mut q = vec![[0f64; 10]; n];
    let mut caras: Vec<Vec<u32>> = vec![Vec::new(); n];
    let mut viva = vec![true; tri.len()];
    // escala para el coste del color: el tamaño típico de una arista
    let mut largo = 0.0;
    for (f, t) in tri.iter().enumerate() {
        let (a, b, c) = (pos[t[0] as usize], pos[t[1] as usize], pos[t[2] as usize]);
        let nrm = cross(sub(b, a), sub(c, a));
        let area2 = len(nrm);
        largo += len(sub(b, a));
        if area2 > 1e-18 {
            let nn = mul(nrm, 1.0 / area2);
            let k = q_plano(nn, -dot(nn, a), area2 * 0.5);
            for &v in t {
                q_sumar(&mut q[v as usize], &k);
            }
        }
        for &v in t {
            caras[v as usize].push(f as u32);
        }
    }
    largo /= tri.len().max(1) as f64;
    // bordes abiertos: aristas con una sola cara
    let mut aristas: HashMap<(u32, u32), (u32, u32)> = HashMap::with_capacity(tri.len() * 2);
    for (f, t) in tri.iter().enumerate() {
        for k in 0..3 {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            let e = aristas.entry((a.min(b), a.max(b))).or_insert((0, f as u32));
            e.0 += 1;
        }
    }
    for (&(a, b), &(cuenta, f)) in &aristas {
        if cuenta != 1 {
            continue;
        }
        let t = tri[f as usize];
        let fn_ = norm(cross(
            sub(pos[t[1] as usize], pos[t[0] as usize]),
            sub(pos[t[2] as usize], pos[t[0] as usize]),
        ));
        let dir = sub(pos[b as usize], pos[a as usize]);
        let l = len(dir);
        if l < 1e-12 {
            continue;
        }
        let nb = norm(cross(dir, fn_));
        let k = q_plano(nb, -dot(nb, pos[a as usize]), 1000.0 * l * l);
        q_sumar(&mut q[a as usize], &k);
        q_sumar(&mut q[b as usize], &k);
    }
    let mut version = vec![0u32; n];
    let mut vivo_v = vec![true; n];
    let peso_color = 40.0;
    let calcular = |a: u32, b: u32, pos: &[V3], q: &[Q], color: &[[f32; 3]]| -> (f64, u8) {
        let mut qq = q[a as usize];
        q_sumar(&mut qq, &q[b as usize]);
        let (pa, pb) = (pos[a as usize], pos[b as usize]);
        let medio = mul(add(pa, pb), 0.5);
        let mut mejor = (q_error(&qq, pa), 0u8);
        for (c, d) in [(q_error(&qq, pb), 1u8), (q_error(&qq, medio), 2u8)] {
            if c < mejor.0 {
                mejor = (c, d);
            }
        }
        let (ca, cb) = (color[a as usize], color[b as usize]);
        let dc = (ca[0] - cb[0]).powi(2) + (ca[1] - cb[1]).powi(2) + (ca[2] - cb[2]).powi(2);
        let l2 = dot(sub(pa, pb), sub(pa, pb)).max(largo * largo * 0.25);
        (
            mejor.0.max(0.0) + peso_color * dc as f64 * l2 * l2 / (largo * largo).max(1e-12),
            mejor.1,
        )
    };
    let mut monton = BinaryHeap::with_capacity(aristas.len());
    for &(a, b) in aristas.keys() {
        let (c, d) = calcular(a, b, &pos, &q, &color);
        monton.push(Cand {
            coste: c,
            a,
            b,
            va: 0,
            vb: 0,
            donde: d,
        });
    }
    let mut quedan = tri.len();
    let mut vecinos_a: Vec<u32> = Vec::new();
    let mut vecinos_b: Vec<u32> = Vec::new();
    while quedan > objetivo {
        let Some(c) = monton.pop() else { break };
        let (a, b) = (c.a as usize, c.b as usize);
        if !vivo_v[a] || !vivo_v[b] || version[a] != c.va || version[b] != c.vb {
            continue;
        }
        let nueva = match c.donde {
            0 => pos[a],
            1 => pos[b],
            _ => mul(add(pos[a], pos[b]), 0.5),
        };
        // condición de enlace: los vecinos comunes son solo los de las caras de la arista
        vecinos_a.clear();
        vecinos_b.clear();
        let mut compartidas = 0;
        for &f in &caras[a] {
            if !viva[f as usize] {
                continue;
            }
            let t = tri[f as usize];
            if t.contains(&(b as u32)) {
                compartidas += 1;
            }
            vecinos_a.extend(t.iter().copied().filter(|&v| v as usize != a));
        }
        if compartidas == 0 {
            continue;
        }
        for &f in &caras[b] {
            if viva[f as usize] {
                vecinos_b.extend(tri[f as usize].iter().copied().filter(|&v| v as usize != b));
            }
        }
        vecinos_a.sort_unstable();
        vecinos_a.dedup();
        vecinos_b.sort_unstable();
        vecinos_b.dedup();
        let comunes = vecinos_a
            .iter()
            .filter(|v| vecinos_b.binary_search(v).is_ok() && **v as usize != b)
            .count();
        if comunes != compartidas {
            continue;
        }
        // ningún triángulo se da la vuelta ni queda aplastado
        let mut vale = true;
        for &v in &[a, b] {
            for &f in &caras[v] {
                if !viva[f as usize] {
                    continue;
                }
                let t = tri[f as usize];
                if t.contains(&(a as u32)) && t.contains(&(b as u32)) {
                    continue;
                }
                let p: Vec<V3> = t
                    .iter()
                    .map(|&i| {
                        if i as usize == v {
                            nueva
                        } else {
                            pos[i as usize]
                        }
                    })
                    .collect();
                let viejo = cross(
                    sub(pos[t[1] as usize], pos[t[0] as usize]),
                    sub(pos[t[2] as usize], pos[t[0] as usize]),
                );
                let nuevo = cross(sub(p[1], p[0]), sub(p[2], p[0]));
                let (lv, ln) = (len(viejo), len(nuevo));
                if ln < 1e-14 || dot(viejo, nuevo) < 0.2 * lv * ln {
                    vale = false;
                    break;
                }
            }
            if !vale {
                break;
            }
        }
        if !vale {
            continue;
        }
        // colapsar b en a
        match c.donde {
            1 => {
                color[a] = color[b];
                huesos[a] = huesos[b];
                pesos[a] = pesos[b];
            }
            2 => {
                let (ca, cb) = (color[a], color[b]);
                color[a] = [
                    (ca[0] + cb[0]) * 0.5,
                    (ca[1] + cb[1]) * 0.5,
                    (ca[2] + cb[2]) * 0.5,
                ];
                let (h, w) = mezclar_pesos(huesos[a], pesos[a], huesos[b], pesos[b]);
                huesos[a] = h;
                pesos[a] = w;
            }
            _ => {}
        }
        pos[a] = nueva;
        let qb = q[b];
        q_sumar(&mut q[a], &qb);
        vivo_v[b] = false;
        let de_b = std::mem::take(&mut caras[b]);
        for f in de_b {
            if !viva[f as usize] {
                continue;
            }
            let t = &mut tri[f as usize];
            if t.contains(&(a as u32)) {
                viva[f as usize] = false;
                quedan -= 1;
            } else {
                for i in t.iter_mut() {
                    if *i as usize == b {
                        *i = a as u32;
                    }
                }
                caras[a].push(f);
            }
        }
        caras[a].retain(|&f| viva[f as usize]);
        version[a] += 1;
        // aristas nuevas de a
        vecinos_a.clear();
        for &f in &caras[a] {
            vecinos_a.extend(tri[f as usize].iter().copied().filter(|&v| v as usize != a));
        }
        vecinos_a.sort_unstable();
        vecinos_a.dedup();
        for &v in &vecinos_a {
            let (cc, d) = calcular(a as u32, v, &pos, &q, &color);
            monton.push(Cand {
                coste: cc,
                a: a as u32,
                b: v,
                va: version[a],
                vb: version[v as usize],
                donde: d,
            });
        }
    }
    // compactar y normales nuevas (por área)
    let mut nuevo = vec![u32::MAX; n];
    let mut out = Parte {
        nombre: pt.nombre.clone(),
        malla: Default::default(),
        color: Vec::new(),
        huesos: Vec::new(),
        pesos: Vec::new(),
        mat: pt.mat,
    };
    for (f, t) in tri.iter().enumerate() {
        if !viva[f] {
            continue;
        }
        let mut nt = [0u32; 3];
        for (k, &v) in t.iter().enumerate() {
            let v = v as usize;
            if nuevo[v] == u32::MAX {
                nuevo[v] = out.malla.pos.len() as u32;
                out.malla.pos.push(pos[v]);
                out.color.push(color[v]);
                out.huesos.push(huesos[v]);
                out.pesos.push(pesos[v]);
            }
            nt[k] = nuevo[v];
        }
        out.malla.tri.push(nt);
    }
    out.malla.nor = normales(&out.malla.pos, &out.malla.tri, &pt.malla, &nuevo);
    out
}

/// Normales por área de los triángulos; si un vértice queda sin cara, la normal que tenía.
fn normales(pos: &[V3], tri: &[[u32; 3]], vieja: &super::malla::Malla, nuevo: &[u32]) -> Vec<V3> {
    let mut nor = vec![[0.0; 3]; pos.len()];
    for t in tri {
        let n = cross(
            sub(pos[t[1] as usize], pos[t[0] as usize]),
            sub(pos[t[2] as usize], pos[t[0] as usize]),
        );
        for &v in t {
            nor[v as usize] = add(nor[v as usize], n);
        }
    }
    let mut antes = vec![[0.0, 1.0, 0.0]; pos.len()];
    for (i, &j) in nuevo.iter().enumerate() {
        if j != u32::MAX {
            if let Some(n) = vieja.nor.get(i) {
                antes[j as usize] = *n;
            }
        }
    }
    nor.iter()
        .zip(antes)
        .map(|(n, a)| if len(*n) > 1e-18 { norm(*n) } else { a })
        .collect()
}

pub fn copia(pt: &Parte) -> Parte {
    Parte {
        nombre: pt.nombre.clone(),
        malla: pt.malla.clone(),
        color: pt.color.clone(),
        huesos: pt.huesos.clone(),
        pesos: pt.pesos.clone(),
        mat: pt.mat,
    }
}

/// Reparte `total` triángulos entre las partes según lo que tiene cada una (las chicas, como los ojos, se quedan como están).
pub fn reducir(partes: &[Parte], total: usize) -> Vec<Parte> {
    let tiene: usize = partes.iter().map(|p| p.malla.tri.len()).sum();
    if tiene <= total {
        return partes.iter().map(copia).collect();
    }
    let chicas: usize = partes
        .iter()
        .filter(|p| p.malla.tri.len() <= 600)
        .map(|p| p.malla.tri.len())
        .sum();
    let grandes = tiene - chicas;
    let libre = total.saturating_sub(chicas).max(total / 4);
    partes
        .iter()
        .map(|p| {
            let t = p.malla.tri.len();
            if t <= 600 {
                copia(p)
            } else {
                decimar(
                    p,
                    ((t as f64 * libre as f64 / grandes as f64).round() as usize).max(120),
                )
            }
        })
        .collect()
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::personaje::{armar, parametros::Personaje};

    fn caja(m: &crate::personaje::malla::Malla) -> (V3, V3) {
        let mut mn = [f64::MAX; 3];
        let mut mx = [f64::MIN; 3];
        for p in &m.pos {
            for i in 0..3 {
                mn[i] = mn[i].min(p[i]);
                mx[i] = mx[i].max(p[i]);
            }
        }
        (mn, mx)
    }

    #[test]
    fn reduce_sin_cambiar_la_forma() {
        let p = Personaje::desde_json(br#"{"barba":"larga","ropa":[{"pieza":"abrigo"},{"pieza":"botas"},{"pieza":"sombrero"}]}"#)
            .unwrap_or(Personaje::defecto());
        let m = armar(&p, 0.012);
        let antes: usize = m.triangulos();
        let r = reducir(&m.partes, antes / 4);
        let despues: usize = r.iter().map(|x| x.malla.tri.len()).sum();
        assert!(despues <= antes / 4 + 1300, "{antes} → {despues}");
        assert!(despues > antes / 8, "demasiado: {antes} → {despues}");
        for (a, b) in m.partes.iter().zip(&r) {
            let ((mn0, mx0), (mn1, mx1)) = (caja(&a.malla), caja(&b.malla));
            for i in 0..3 {
                assert!(
                    (mn0[i] - mn1[i]).abs() < 0.02 && (mx0[i] - mx1[i]).abs() < 0.02,
                    "{} se deformó",
                    a.nombre
                );
            }
            assert_eq!(b.malla.pos.len(), b.color.len());
            assert_eq!(b.malla.pos.len(), b.pesos.len());
            assert_eq!(b.malla.pos.len(), b.malla.nor.len());
            for w in &b.pesos {
                assert!((w.iter().sum::<f32>() - 1.0).abs() < 1e-3);
            }
            assert!(b
                .malla
                .tri
                .iter()
                .all(|t| t[0] != t[1] && t[1] != t[2] && t[0] != t[2]));
        }
        // la suela sigue en el suelo
        let suelo = r
            .iter()
            .flat_map(|p| p.malla.pos.iter().map(|q| q[1]))
            .fold(f64::MAX, f64::min);
        assert!(suelo.abs() < 0.01, "suelo en {suelo}");
    }
}
