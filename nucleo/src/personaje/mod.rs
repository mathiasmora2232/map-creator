//! Personajes: de los parámetros (JSON pequeño) a un GLB con malla, piel (skin), esqueleto humanoide y 5 animaciones.
//!
//! - [`parametros`]: tabla de rangos (`parametros.json`, la misma del servidor y de la página) y lectura del JSON.
//! - [`cuerpo`]: esqueleto con nombres del Humanoid de Unity y cuerpo hecho de formas implícitas.
//! - [`ropa`]: ropa que sigue la talla del cuerpo, pelo, barba y accesorios.
//! - [`malla`]: de las formas a triángulos (surface nets).
//! - [`animacion`]: quieto, caminar, correr, sentarse y saludar.
//! - [`glb`]: el archivo GLB 2.0.
//!
//! Sin datos de terceros: todo sale de código propio (no hace falta comprobar licencias de mallas ni animaciones).

pub mod animacion;
pub mod cuerpo;
pub mod decimar;
pub mod glb;
pub mod juego;
pub mod malla;
pub mod parametros;
pub mod ropa;
pub mod sdf;
pub mod unity;

use cuerpo::{Cuerpo, Esqueleto, OJO};
use malla::Malla;
use parametros::Personaje;
use ropa::{Mat, Pesos};
use sdf::{add, dot, mul, V3};

/// Una malla del personaje con su color por vértice (lineal), sus pesos y su material.
pub struct Parte {
    pub nombre: String,
    pub malla: Malla,
    pub color: Vec<[f32; 3]>,
    pub huesos: Vec<[u8; 4]>,
    pub pesos: Vec<[f32; 4]>,
    pub mat: Mat,
}

pub struct Modelo {
    pub esq: Esqueleto,
    pub partes: Vec<Parte>,
    pub clips: Vec<animacion::Clip>,
}

impl Modelo {
    pub fn triangulos(&self) -> usize {
        self.partes.iter().map(|p| p.malla.tri.len()).sum()
    }
}

fn lineal(c: [f64; 3]) -> [f32; 3] {
    let f = |x: f64| {
        let x = x.clamp(0.0, 1.0);
        (if x <= 0.04045 {
            x / 12.92
        } else {
            ((x + 0.055) / 1.055).powf(2.4)
        }) as f32
    };
    [f(c[0]), f(c[1]), f(c[2])]
}

/// Lado de un hueso (0 izquierda, 1 derecha) o `None` si va en el centro.
fn lado_de(h: usize) -> Option<usize> {
    match h {
        8..=26 | 46..=49 => Some(0),
        27..=45 | 50..=53 => Some(1),
        _ => None,
    }
}

/// Pesos de la piel de un punto: los huesos de las formas más cercanas, con caída suave (hasta 4).
pub fn pesos_cuerpo(c: &Cuerpo, q: V3) -> ([u8; 4], [f32; 4]) {
    let mut por_hueso = [f64::INFINITY; 64];
    let u = c.esq.altura;
    for pr in c.forma.prims.iter().filter(|p| !p.resta) {
        if pr.cota(q) > 0.08 * u {
            continue;
        }
        // una pierna o un brazo no arrastra lo del otro lado (ni la entrepierna)
        if let Some(lado) = lado_de(pr.hueso) {
            let sx = cuerpo::signo(lado);
            let entrepierna = c.esq.pos[cuerpo::MUSLO[0]][1] - 0.02 * u;
            let minimo = if pr.hueso >= cuerpo::MUSLO[0] && q[1] > entrepierna {
                0.006 * u
            } else {
                0.0
            };
            if sx * q[0] < minimo {
                continue;
            }
        }
        let d = pr.d(q);
        if d < por_hueso[pr.hueso] {
            por_hueso[pr.hueso] = d;
        }
    }
    let dmin = por_hueso.iter().copied().fold(f64::INFINITY, f64::min);
    let sigma = 0.008 * c.esq.altura;
    let mut cand: Vec<(usize, f64)> = por_hueso
        .iter()
        .enumerate()
        .filter(|(_, d)| d.is_finite() && **d < dmin + 3.0 * sigma)
        .map(|(h, d)| (h, (-((d - dmin) / sigma).powi(2)).exp()))
        .collect();
    cand.sort_by(|a, b| b.1.total_cmp(&a.1));
    cand.truncate(4);
    let total: f64 = cand.iter().map(|c| c.1).sum();
    let mut h = [0u8; 4];
    let mut w = [0f32; 4];
    if total <= 0.0 {
        w[0] = 1.0;
        return (h, w);
    }
    for (i, (b, p)) in cand.iter().enumerate() {
        h[i] = *b as u8;
        w[i] = (*p / total) as f32;
    }
    (h, w)
}

/// Esfera UV de un ojo, con el iris y la pupila pintados hacia delante.
fn ojo(e: &Esqueleto, lado: usize, color: [f64; 3]) -> Parte {
    let c = e.pos[OJO[lado]];
    let r = e.radio_ojo;
    let (nu, nv) = (18usize, 12usize);
    let mut m = Malla::default();
    let mut col = Vec::new();
    for j in 0..=nv {
        let th = std::f64::consts::PI * j as f64 / nv as f64;
        for i in 0..nu {
            let ph = std::f64::consts::TAU * i as f64 / nu as f64;
            // el polo mira hacia delante (+Z)
            let n = [th.sin() * ph.cos(), th.sin() * ph.sin(), th.cos()];
            m.pos.push(add(c, mul(n, r)));
            m.nor.push(n);
            let k = n[2];
            col.push(lineal(if k > 0.965 {
                [0.03, 0.03, 0.03]
            } else if k > 0.84 {
                color
            } else {
                [0.93, 0.92, 0.9]
            }));
        }
    }
    for j in 0..nv {
        for i in 0..nu {
            let a = (j * nu + i) as u32;
            let b = (j * nu + (i + 1) % nu) as u32;
            let cc = a + nu as u32;
            let d = b + nu as u32;
            // en los polos la fila es un solo punto: sin triángulos degenerados
            if j > 0 {
                m.tri.push([a, cc, b]);
            }
            if j + 1 < nv {
                m.tri.push([b, cc, d]);
            }
        }
    }
    let n = m.pos.len();
    Parte {
        nombre: if lado == 0 {
            "ojo_izq".into()
        } else {
            "ojo_der".into()
        },
        malla: m,
        color: col,
        huesos: vec![[OJO[lado] as u8, 0, 0, 0]; n],
        pesos: vec![[1.0, 0.0, 0.0, 0.0]; n],
        mat: Mat {
            rugosidad: 0.15,
            metal: 0.0,
            opacidad: 1.0,
        },
    }
}

/// Una zona del cuerpo que se poligoniza con celdas más finas.
struct Zona<'a> {
    caja: (V3, V3),
    factor: f64,
    dentro: Box<dyn Fn(V3) -> bool + 'a>,
}

fn zonas_finas(c: &Cuerpo) -> Vec<Zona<'_>> {
    let e = &c.esq;
    let u = e.altura;
    let mut v = Vec::new();
    // cabeza: por encima de un corte en el cuello y cerca de su eje
    let corte = e.barbilla_y - 0.022 * u;
    let eje = e.pos[cuerpo::NECK];
    let (mut mn, mut mx) = c.cabeza.caja();
    mn[0] -= 0.03 * u;
    mx[0] += 0.03 * u;
    mn[1] = corte - 0.01 * u;
    mx[1] += 0.01 * u;
    mn[2] -= 0.01 * u;
    mx[2] += 0.01 * u;
    v.push(Zona {
        caja: (mn, mx),
        factor: 0.55,
        dentro: Box::new(move |q: V3| {
            q[1] > corte && (q[0].powi(2) + (q[2] - eje[2]).powi(2)).sqrt() < 0.1 * u
        }),
    });
    for l in 0..2 {
        let a = e.pos[cuerpo::MANO[l]];
        let d = e.dir_brazo[l];
        let (mut mn, mut mx) = ([f64::MAX; 3], [f64::MIN; 3]);
        for pr in c.forma.prims.iter().filter(|p| {
            p.hueso == cuerpo::MANO[l]
                || (cuerpo::DEDOS[l]..cuerpo::DEDOS[l] + 15).contains(&p.hueso)
        }) {
            for i in 0..3 {
                mn[i] = mn[i].min(pr.min[i]);
                mx[i] = mx[i].max(pr.max[i]);
            }
        }
        let mn = add(mn, [-0.012 * u; 3]);
        let mx = add(mx, [0.012 * u; 3]);
        v.push(Zona {
            caja: (mn, mx),
            factor: 0.45,
            dentro: Box::new(move |q: V3| {
                let r = sdf::sub(q, a);
                dot(r, d) > 0.004 * u && dot(r, r) < (0.16 * u).powi(2)
            }),
        });
    }
    v
}

/// Arma el personaje con celdas de `paso` metros (0,006 fino para el creador, 0,009 para juegos).
pub fn armar(p: &Personaje, paso: f64) -> Modelo {
    let paso = paso.clamp(0.004, 0.03);
    let c = cuerpo::armar(p);
    let e = &c.esq;
    let piezas = ropa::piezas(p, &c, paso);

    // cuerpo: la cabeza y las manos con celdas más finas (cara y dedos), el resto con `paso`
    let f = |q: V3| c.forma.d(q);
    let zonas = zonas_finas(&c);
    let (mn, mx) = c.forma.caja();
    let mut cuerpo_m = malla::poligonizar(&f, mn, mx, paso);
    cuerpo_m.quitar(|q| zonas.iter().any(|z| (z.dentro)(q)));
    for z in &zonas {
        let mut m = malla::poligonizar(&f, z.caja.0, z.caja.1, paso * z.factor);
        m.quitar(|q| !(z.dentro)(q));
        cuerpo_m.juntar(m);
    }
    // lo que tapa la ropa ajustada no se ve: fuera (menos triángulos y sin asomar al moverse)
    cuerpo_m.quitar(|q| {
        piezas
            .iter()
            .any(|pz| pz.tapa.as_ref().is_some_and(|t| t(q) < 0.0))
    });
    let mut partes = Vec::new();
    let col: Vec<[f32; 3]> = cuerpo_m
        .pos
        .iter()
        .map(|q| lineal(ropa::color_piel(p, e, *q)))
        .collect();
    let (hs, ws): (Vec<_>, Vec<_>) = cuerpo_m.pos.iter().map(|q| pesos_cuerpo(&c, *q)).unzip();
    partes.push(Parte {
        nombre: "cuerpo".into(),
        malla: cuerpo_m,
        color: col,
        huesos: hs,
        pesos: ws,
        mat: Mat {
            rugosidad: 0.55,
            metal: 0.0,
            opacidad: 1.0,
        },
    });
    for lado in 0..2 {
        let mut o = ojo(e, lado, p.ojos);
        // lo que asome por fuera de la piel (fuera de la cuenca) no se ve
        let cen = add(
            e.pos[OJO[lado]],
            [0.0, 0.0006 * e.altura, e.radio_ojo * 0.65],
        );
        let r = e.radio_ojo;
        let fuera = |q: V3| {
            let d = sdf::sub(q, cen);
            let k = (d[0] / (1.3 * r)).powi(2)
                + (d[1] / (0.84 * r)).powi(2)
                + (d[2] / (1.25 * r)).powi(2);
            k > 1.0 && c.forma.d(q) > 0.0
        };
        let quitar: Vec<bool> = o.malla.pos.iter().map(|q| fuera(*q)).collect();
        o.malla
            .tri
            .retain(|t| !t.iter().any(|&i| quitar[i as usize]));
        partes.push(o);
    }
    for (i, pz) in piezas.iter().enumerate() {
        let mut m = malla::poligonizar(&*pz.f, pz.caja.0, pz.caja.1, pz.paso);
        // lo tapado por una capa de encima
        let encima: Vec<&ropa::Pieza> = piezas
            .iter()
            .enumerate()
            .filter(|(j, o)| *j != i && o.capa > pz.capa && o.tapa.is_some())
            .map(|(_, o)| o)
            .collect();
        if !encima.is_empty() {
            m.quitar(|q| {
                encima
                    .iter()
                    .any(|o| o.tapa.as_ref().is_some_and(|t| t(q) < 0.0))
            });
        }
        if m.tri.is_empty() {
            continue;
        }
        let col: Vec<[f32; 3]> = m.pos.iter().map(|q| lineal((pz.color)(*q))).collect();
        let (hs, ws): (Vec<_>, Vec<_>) = match pz.pesos {
            Pesos::Cuerpo => m.pos.iter().map(|q| pesos_cuerpo(&c, *q)).unzip(),
            Pesos::Hueso(h) => (
                vec![[h as u8, 0, 0, 0]; m.pos.len()],
                vec![[1.0, 0.0, 0.0, 0.0]; m.pos.len()],
            ),
        };
        partes.push(Parte {
            nombre: pz.nombre.clone(),
            malla: m,
            color: col,
            huesos: hs,
            pesos: ws,
            mat: pz.mat,
        });
    }
    // pies exactamente en y = 0: lo más bajo (la suela de las botas, el pie descalzo) apoya en el suelo
    let mut esq = c.esq.clone();
    let suelo = partes
        .iter()
        .flat_map(|pt| pt.malla.pos.iter().map(|q| q[1]))
        .fold(f64::INFINITY, f64::min);
    if suelo.is_finite() && suelo.abs() > 1e-9 {
        for pt in &mut partes {
            for q in &mut pt.malla.pos {
                q[1] -= suelo;
            }
        }
        for q in esq.pos.iter_mut().chain(esq.fin.iter_mut()) {
            q[1] -= suelo;
        }
    }
    let clips = animacion::clips(&esq);
    Modelo { esq, partes, clips }
}

/// JSON del personaje → GLB (`paso` en metros; `nombre` del nodo raíz).
pub fn glb_de_json(
    json: &[u8],
    paso: f64,
    nombre: &str,
) -> Result<Vec<u8>, crate::json::ErrorJson> {
    let p = Personaje::desde_json(json)?;
    Ok(glb::escribir(&armar(&p, paso), nombre))
}

#[cfg(test)]
mod pruebas {
    use super::cuerpo::HUESOS;
    use super::*;

    #[test]
    fn arma_un_personaje_completo() {
        let mut p = Personaje::defecto();
        let j = br##"{"cuerpo":{"altura_m":1.8,"sexo":0.2},"pelo":"medio","barba":"corta",
            "ropa":[{"pieza":"camiseta","color":"#224488"},{"pieza":"vaquero"},{"pieza":"zapatillas"},{"pieza":"gorra"},{"pieza":"gafas"}]}"##;
        p = Personaje::desde_json(j).unwrap_or(p);
        let m = armar(&p, 0.012);
        let nombres: Vec<&str> = m.partes.iter().map(|x| x.nombre.as_str()).collect();
        for n in [
            "cuerpo",
            "ojo_izq",
            "camiseta",
            "vaquero",
            "zapatillas",
            "pelo",
            "barba",
            "gorra",
            "gafas",
        ] {
            assert!(nombres.contains(&n), "falta {n}: {nombres:?}");
        }
        // de pies a cabeza mide lo pedido (±4 cm: la gorra suma)
        let (mut y0, mut y1) = (f64::MAX, f64::MIN);
        for q in &m.partes[0].malla.pos {
            y0 = y0.min(q[1]);
            y1 = y1.max(q[1]);
        }
        let suelo = m
            .partes
            .iter()
            .flat_map(|p| p.malla.pos.iter().map(|q| q[1]))
            .fold(f64::MAX, f64::min);
        assert!(suelo.abs() < 1e-9, "lo más bajo en {suelo}");
        assert!(y0.abs() < 0.04, "pies en {y0}");
        assert!((y1 - 1.8).abs() < 0.05, "cabeza en {y1}");
        // pesos normalizados y huesos válidos
        for pt in &m.partes {
            assert_eq!(pt.pesos.len(), pt.malla.pos.len());
            for (h, w) in pt.huesos.iter().zip(&pt.pesos) {
                let s: f32 = w.iter().sum();
                assert!((s - 1.0).abs() < 1e-3);
                assert!(h.iter().all(|&b| (b as usize) < HUESOS.len()));
            }
        }
        assert_eq!(m.clips.len(), 9);
        assert_eq!(m.clips.iter().filter(|c| c.bucle).count(), 5);
        assert!(m.triangulos() > 5000);
    }

    #[test]
    fn la_ropa_sigue_la_talla() {
        let base = Personaje::desde_json(br#"{"ropa":[{"pieza":"camiseta"}]}"#)
            .unwrap_or(Personaje::defecto());
        let gordo =
            Personaje::desde_json(br#"{"cuerpo":{"grasa":1},"ropa":[{"pieza":"camiseta"}]}"#)
                .unwrap_or(Personaje::defecto());
        let ancho = |p: &Personaje| {
            let m = armar(p, 0.014);
            let pt = m
                .partes
                .iter()
                .find(|x| x.nombre == "camiseta")
                .map(|x| &x.malla);
            pt.map(|m| m.pos.iter().map(|q| q[2]).fold(f64::MIN, f64::max))
                .unwrap_or(0.0)
        };
        assert!(ancho(&gordo) > ancho(&base) + 0.02);
    }
}
