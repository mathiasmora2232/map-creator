//! Ropa, pelo, barba y accesorios. La ropa ajustada es el cuerpo «inflado» unos milímetros y recortado a su zona (torso y mangas,
//! piernas, pies, manos): si el personaje cambia de talla, la ropa cambia con él. Las faldas y abrigos añaden un cono que une las dos
//! piernas; el pelo, la barba y los sombreros salen de la forma de la cabeza; las gafas, la mochila y el resto son formas sueltas.

use super::cuerpo::{signo, Cuerpo, Esqueleto, ANTEBRAZO, BRAZO, HEAD, MANO, UPPER_CHEST};
use super::parametros::{Personaje, Prenda};
use super::sdf::{add, dot, len, lerp, mul, smax, smin, sub, Base, Forma, Prim, Tipo, V3};

/// Cómo se reparten los pesos de la piel de una pieza.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Pesos {
    /// como el cuerpo (ropa, pelo largo)
    Cuerpo,
    /// todo a un hueso (sombreros, gafas, mochila)
    Hueso(usize),
}

/// Material de una pieza.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mat {
    pub rugosidad: f64,
    pub metal: f64,
    pub opacidad: f64,
}

pub const TELA: Mat = Mat {
    rugosidad: 0.92,
    metal: 0.0,
    opacidad: 1.0,
};

type Campo<'a> = Box<dyn Fn(V3) -> f64 + 'a>;
type Pintura<'a> = Box<dyn Fn(V3) -> [f64; 3] + 'a>;

/// Una pieza por armar: su forma, dónde está, cómo se pinta y qué tapa.
pub struct Pieza<'a> {
    pub nombre: String,
    pub f: Campo<'a>,
    pub caja: (V3, V3),
    /// paso de la rejilla (las piezas finas, más fino)
    pub paso: f64,
    pub color: Pintura<'a>,
    pub pesos: Pesos,
    pub mat: Mat,
    /// zona que tapa (negativo dentro): lo de debajo que quede dentro se quita
    pub tapa: Option<Campo<'a>>,
    /// capa: lo de una capa menor que quede tapado por esta se quita
    pub capa: u8,
}

fn mezcla(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    let t = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}
fn oscuro(a: [f64; 3], k: f64) -> [f64; 3] {
    [a[0] * k, a[1] * k, a[2] * k]
}

/// Zona del tronco entre dos alturas (el escote más bajo por delante) y sin los brazos.
fn zona_tronco(e: &Esqueleto, p: V3, abajo: f64, escote: f64, sisa: f64) -> f64 {
    let u = e.altura;
    let delante = ((p[2] - e.cabeza_c[2]) / (0.05 * u)).clamp(0.0, 1.0);
    let arriba = e.cuello_y - 0.004 * u - escote * delante;
    (abajo - p[1])
        .max(p[1] - arriba)
        .max(p[0].abs() - e.pecho_x * sisa)
}

/// Zona de una manga: desde el hombro hasta `largo` (0 = hombro, 1 = muñeca).
fn zona_manga(e: &Esqueleto, p: V3, lado: usize, largo: f64) -> f64 {
    let u = e.altura;
    let a = e.pos[BRAZO[lado]];
    let fin = lerp(a, e.pos[MANO[lado]], largo);
    let d = e.dir_brazo[lado];
    let t = dot(sub(p, a), d);
    let tf = dot(sub(fin, a), d);
    let r = len(sub(sub(p, a), mul(d, t)));
    (t - tf)
        .max(r - 0.075 * u)
        .max(-t - 0.06 * u)
        .max(-signo(lado) * p[0] + e.pecho_x * 0.45)
}

/// Zona de las piernas entre la cintura y el bajo.
fn zona_piernas(e: &Esqueleto, p: V3, cintura: f64, bajo: f64) -> f64 {
    (p[1] - cintura)
        .max(bajo - p[1])
        .max(p[0].abs() - 0.16 * e.altura)
}

/// Cono de falda: de la cintura al bajo, de sección elíptica.
fn cono_falda(e: &Esqueleto, p: V3, arriba: f64, bajo: f64, vuelo: f64) -> f64 {
    let u = e.altura;
    let t = ((arriba - p[1]) / (arriba - bajo).max(0.01)).clamp(0.0, 1.0);
    let rx = e.cadera_x * (2.15 + vuelo * t);
    let rz = 0.085 * u * (1.0 + 0.6 * vuelo * t);
    let q = ((p[0] / rx).powi(2) + ((p[2] - 0.004 * u) / rz).powi(2)).sqrt();
    ((q - 1.0) * rx.min(rz)).max(p[1] - arriba).max(bajo - p[1])
}

/// Altura de la línea del pelo alrededor de la cabeza (frente, lados y nuca).
fn linea_pelo(e: &Esqueleto, p: V3, frente: f64, lados: f64, nuca: f64) -> f64 {
    let c = e.cabeza_c;
    let fi = (p[0]).atan2(p[2] - c[2]).abs() / std::f64::consts::PI; // 0 delante, 1 detrás
    if fi < 0.3 {
        // la cara queda libre: el pelo baja por los lados solo detrás de las sienes
        frente - (frente - e.ojos_y) * 0.15 * (fi / 0.3)
    } else if fi < 0.5 {
        let a = frente - (frente - e.ojos_y) * 0.15;
        a + (lados - a) * ((fi - 0.3) / 0.2)
    } else {
        lados + (nuca - lados) * ((fi - 0.5) * 2.0)
    }
}

fn caja_de(f: &Forma, extra: f64) -> (V3, V3) {
    let (a, b) = f.caja();
    (sub(a, [extra; 3]), add(b, [extra; 3]))
}

/// Superficie del cuerpo a lo largo de un rayo (para pegar hebillas, mochilas…).
fn superficie(c: &Cuerpo, desde: V3, dir: V3) -> V3 {
    let (mut a, mut b) = (0.0, 0.4);
    for _ in 0..30 {
        let m = (a + b) * 0.5;
        if c.forma.d(add(desde, mul(dir, m))) < 0.0 {
            b = m;
        } else {
            a = m;
        }
    }
    add(desde, mul(dir, (a + b) * 0.5))
}

/// Todas las piezas de ropa, pelo y accesorios del personaje.
pub fn piezas<'a>(p: &'a Personaje, c: &'a Cuerpo, paso: f64) -> Vec<Pieza<'a>> {
    let e = &c.esq;
    let u = e.altura;
    let mut v: Vec<Pieza<'a>> = Vec::new();
    let cuerpo = |q: V3| c.forma.d(q);
    let caja_cuerpo = caja_de(&c.forma, 0.06 * u);
    let sombrero = ["casco_obra", "gorra", "sombrero", "gorro"]
        .iter()
        .find(|s| p.tiene(s))
        .copied();
    let col2 = |pr: &Prenda, d: [f64; 3]| pr.color2.unwrap_or(d);

    // ---------------- tronco ----------------
    // (pieza, grosor, bajo del tronco, largo de manga, escote, sisa, capa)
    let tronco: [(&str, f64, f64, f64, f64, f64, u8); 6] = [
        ("camiseta", 0.0045, -0.03, 0.42, 0.02, 1.15, 1),
        ("camisa", 0.0055, -0.04, 1.0, 0.012, 1.15, 1),
        ("vestido", 0.0055, 0.0, 0.12, 0.03, 1.0, 1),
        ("sudadera", 0.012, -0.05, 0.98, 0.006, 1.2, 2),
        ("chaqueta", 0.017, -0.07, 0.97, 0.03, 1.2, 3),
        ("abrigo", 0.021, -0.07, 0.98, 0.034, 1.25, 4),
    ];
    for (nombre, t, bajo, manga, escote, sisa, capa) in tronco {
        let Some(pr) = p.prenda(nombre) else { continue };
        let abajo = e.cintura_y + bajo * u;
        let zona = move |q: V3| {
            zona_tronco(e, q, abajo, escote * u, sisa)
                .min(zona_manga(e, q, 0, manga))
                .min(zona_manga(e, q, 1, manga))
        };
        let largo = matches!(nombre, "vestido" | "abrigo");
        let bajo_f =
            e.pos[super::cuerpo::PIERNA[0]][1] + if nombre == "abrigo" { -0.02 } else { 0.035 } * u;
        let vuelo = if nombre == "abrigo" { 0.55 } else { 0.85 };
        let f = move |q: V3| {
            let mut d = (cuerpo(q) - t).max(zona(q));
            if largo {
                d = smin(
                    d,
                    (cono_falda(e, q, e.cintura_y + 0.02 * u, bajo_f, vuelo) - t * 0.5)
                        .max(-(q[1] - bajo_f)),
                    0.02 * u,
                );
                // lo que el cuerpo saque del cono (nalgas, muslos) también queda tapado
                d = d.min((cuerpo(q) - t).max(zona_piernas(e, q, e.cintura_y + 0.02 * u, bajo_f)));
            }
            d
        };
        let base = pr.color;
        let c2 = col2(pr, oscuro(base, 0.6));
        let es_chaqueta = matches!(nombre, "chaqueta" | "abrigo");
        let color = move |q: V3| {
            if es_chaqueta && q[0].abs() < 0.0035 * u && q[2] > 0.0 && q[1] < e.cuello_y {
                c2
            } else {
                base
            }
        };
        let ajustado = !largo;
        v.push(Pieza {
            nombre: nombre.into(),
            f: Box::new(f),
            caja: caja_cuerpo,
            paso,
            color: Box::new(color),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: if ajustado || nombre == "vestido" || nombre == "abrigo" {
                Some(Box::new(move |q: V3| zona(q) + 0.012 * u))
            } else {
                None
            },
            capa,
        });
    }
    // chaleco reflectivo (encima de todo, sin mangas, con bandas)
    if let Some(pr) = p.prenda("chaleco_reflectivo") {
        let abajo = e.cintura_y - 0.06 * u;
        let zona = move |q: V3| zona_tronco(e, q, abajo, 0.05 * u, 0.8);
        let grosor = 0.026;
        let base = pr.color;
        let banda = col2(pr, [0.78, 0.8, 0.82]);
        let y1 = e.pos[super::cuerpo::CHEST][1] - 0.005 * u;
        let y2 = e.pos[super::cuerpo::SPINE][1] - 0.01 * u;
        v.push(Pieza {
            nombre: "chaleco_reflectivo".into(),
            f: Box::new(move |q: V3| (cuerpo(q) - grosor).max(zona(q))),
            caja: caja_cuerpo,
            paso,
            color: Box::new(move |q: V3| {
                if (q[1] - y1).abs() < 0.011 * u || (q[1] - y2).abs() < 0.011 * u {
                    banda
                } else {
                    base
                }
            }),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: None,
            capa: 6,
        });
    }

    // ---------------- piernas ----------------
    let piernas: [(&str, f64, f64); 3] = [
        ("pantalon", 0.006, 0.0),
        ("vaquero", 0.0065, 0.0),
        ("pantalon_corto", 0.007, 1.0),
    ];
    for (nombre, t, corto) in piernas {
        let Some(pr) = p.prenda(nombre) else { continue };
        let cintura = e.cintura_y + 0.012 * u;
        let bajo = if corto > 0.0 {
            e.pos[super::cuerpo::PIERNA[0]][1] + 0.07 * u
        } else {
            e.pos[super::cuerpo::PIE[0]][1] + 0.022 * u
        };
        let zona = move |q: V3| zona_piernas(e, q, cintura, bajo);
        let base = pr.color;
        let costura = col2(pr, mezcla(base, [0.85, 0.6, 0.25], 0.5));
        let vaquero = nombre == "vaquero";
        let ext = e.cadera_x;
        v.push(Pieza {
            nombre: nombre.into(),
            f: Box::new(move |q: V3| (cuerpo(q) - t).max(zona(q))),
            caja: caja_cuerpo,
            paso,
            color: Box::new(move |q: V3| {
                if vaquero
                    && ((q[0].abs() - ext * 1.9).abs() < 0.003 * u
                        || (q[1] - cintura).abs() < 0.004 * u)
                {
                    costura
                } else {
                    base
                }
            }),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: Some(Box::new(move |q: V3| zona(q) + 0.012 * u)),
            capa: 1,
        });
    }
    if let Some(pr) = p.prenda("falda") {
        let arriba = e.cintura_y + 0.01 * u;
        let bajo = e.pos[super::cuerpo::PIERNA[0]][1] + 0.03 * u;
        let base = pr.color;
        v.push(Pieza {
            nombre: "falda".into(),
            f: Box::new(move |q: V3| {
                let pegada = (cuerpo(q) - 0.006).max(zona_piernas(e, q, arriba, arriba - 0.08 * u));
                smin(pegada, cono_falda(e, q, arriba, bajo, 0.8), 0.02 * u)
                    .min((cuerpo(q) - 0.006).max(zona_piernas(e, q, arriba, bajo)))
            }),
            caja: caja_cuerpo,
            paso,
            color: Box::new(move |_| base),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: None,
            capa: 2,
        });
    }

    // ---------------- pies ----------------
    let calzado: [(&str, f64, f64, [f64; 3]); 3] = [
        ("botas", 0.009, 0.16, [0.12, 0.1, 0.09]),
        ("zapatillas", 0.008, 0.055, [0.95, 0.95, 0.94]),
        ("zapatos", 0.006, 0.05, [0.1, 0.08, 0.07]),
    ];
    for (nombre, t, alto, suela_d) in calzado {
        let Some(pr) = p.prenda(nombre) else { continue };
        let tope = alto * u;
        let zona = move |q: V3| (q[1] - tope).max(q[0].abs() - 0.14 * u).max(-q[1] - 0.02);
        let base = pr.color;
        let suela = col2(pr, suela_d);
        let alto_suela = 0.012 * u;
        let pies: Vec<(V3, V3)> = (0..2)
            .map(|l| {
                (
                    add(e.pos[super::cuerpo::PIE[l]], [0.0, -0.05 * u, -0.03 * u]),
                    e.fin[super::cuerpo::PUNTA[l]],
                )
            })
            .collect();
        v.push(Pieza {
            nombre: nombre.into(),
            f: Box::new(move |q: V3| {
                let mut d = (cuerpo(q) - t).max(zona(q));
                for (a, b) in &pies {
                    let c0 = lerp(*a, *b, 0.5);
                    let largo = len(sub(*b, *a)) * 0.5 + 0.006 * u;
                    let s = Prim::nueva(
                        Tipo::Caja {
                            c: [c0[0], alto_suela * 0.5 - 0.004, c0[2]],
                            m: [0.03 * u, alto_suela * 0.5 + 0.002, largo],
                            r: 0.006 * u,
                            b: Base::ID,
                        },
                        0,
                        0.0,
                    );
                    d = smin(d, s.d(q), 0.006 * u);
                }
                d
            }),
            caja: (
                sub(caja_cuerpo.0, [0.0, 0.02, 0.0]),
                [caja_cuerpo.1[0], tope + 0.02, caja_cuerpo.1[2]],
            ),
            paso: paso * 0.8,
            color: Box::new(move |q: V3| if q[1] < alto_suela { suela } else { base }),
            pesos: Pesos::Cuerpo,
            mat: Mat {
                rugosidad: 0.7,
                ..TELA
            },
            tapa: Some(Box::new(move |q: V3| zona(q) + 0.01 * u)),
            capa: 2,
        });
    }
    // guantes
    if let Some(pr) = p.prenda("guantes") {
        let zona = move |q: V3| {
            let mut d: f64 = 1.0;
            for l in 0..2 {
                let a = e.pos[ANTEBRAZO[l]];
                let dir = e.dir_brazo[l];
                let t0 = dot(sub(e.pos[MANO[l]], a), dir) - 0.025 * u;
                let t = dot(sub(q, a), dir);
                d = d.min((t0 - t).max(len(sub(q, e.pos[MANO[l]])) - 0.16 * u));
            }
            d
        };
        let base = pr.color;
        v.push(Pieza {
            nombre: "guantes".into(),
            f: Box::new(move |q: V3| (cuerpo(q) - 0.0035).max(zona(q))),
            caja: caja_cuerpo,
            paso: paso * 0.7,
            color: Box::new(move |_| base),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: Some(Box::new(move |q: V3| zona(q) + 0.008 * u)),
            capa: 2,
        });
    }
    // cinturón con hebilla
    if let Some(pr) = p.prenda("cinturon") {
        let y = e.cintura_y - 0.008 * u;
        let frente = superficie(c, [0.0, y, 0.0], [0.0, 0.0, 1.0]);
        let hebilla = Prim::nueva(
            Tipo::Caja {
                c: add(frente, [0.0, 0.0, 0.012]),
                m: [0.02 * u, 0.012 * u, 0.004],
                r: 0.002,
                b: Base::ID,
            },
            0,
            0.0,
        );
        let base = pr.color;
        let metal = col2(pr, [0.75, 0.72, 0.62]);
        v.push(Pieza {
            nombre: "cinturon".into(),
            f: Box::new(move |q: V3| {
                let banda = (cuerpo(q) - 0.011)
                    .max((q[1] - y).abs() - 0.011 * u)
                    .max(q[0].abs() - 0.2 * u);
                banda.min(hebilla.d(q))
            }),
            caja: caja_cuerpo,
            paso: paso * 0.7,
            color: Box::new(move |q: V3| if hebilla.d(q) < 0.0015 { metal } else { base }),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: None,
            capa: 7,
        });
    }

    // ---------------- cabeza: pelo, barba, sombreros, gafas ----------------
    let cabeza = |q: V3| c.cabeza.d(q);
    let caja_cab = caja_de(&c.cabeza, 0.05 * u);
    let cc = e.cabeza_c;
    let cr = e.craneo;
    let borde_sombrero = e.cejas_y + 0.02 * u;
    let estilo = p.pelo.as_str();
    if estilo != "calvo" {
        let (grosor, largo_lados) = match estilo {
            "rapado" => (0.0028, false),
            "corto" => (0.011, false),
            "coleta" | "mono" => (0.009, false),
            "rizado" => (0.026, true),
            _ => (0.019, true),
        };
        let frente = e.cejas_y + 0.034 * u;
        let lados = if largo_lados {
            e.barbilla_y + 0.045 * u
        } else {
            e.ojos_y + 0.012 * u
        };
        let nuca = if largo_lados {
            e.cuello_y - 0.01 * u
        } else {
            e.barbilla_y + 0.012 * u
        };
        let largo = estilo == "largo";
        let coleta = estilo == "coleta";
        let mono = estilo == "mono";
        let rizado = estilo == "rizado";
        let cortina = Prim::nueva(
            Tipo::Caja {
                c: [
                    0.0,
                    (e.ojos_y + e.pos[UPPER_CHEST][1]) * 0.5,
                    cc[2] - cr[2] * 0.62,
                ],
                m: [
                    cr[0] * 1.02,
                    (e.ojos_y - e.pos[UPPER_CHEST][1]) * 0.5,
                    0.032 * u,
                ],
                r: 0.025 * u,
                b: Base::ID,
            },
            HEAD,
            0.0,
        );
        let cola = Prim::nueva(
            Tipo::Cono {
                a: [0.0, e.ojos_y + 0.01 * u, cc[2] - cr[2] * 1.02],
                b: [0.0, e.barbilla_y - 0.07 * u, cc[2] - cr[2] * 1.35],
                ra: 0.014 * u,
                rb: 0.008 * u,
            },
            HEAD,
            0.0,
        );
        let mono_p = Prim::nueva(
            Tipo::Elipsoide {
                c: [0.0, cc[1] + cr[1] * 0.55, cc[2] - cr[2] * 0.8],
                r: [0.03 * u, 0.026 * u, 0.026 * u],
                b: Base::ID,
            },
            HEAD,
            0.0,
        );
        let hay_sombrero = sombrero.is_some();
        let f = move |q: V3| {
            let linea = linea_pelo(e, q, frente, lados, nuca);
            let mut d = (cabeza(q) - grosor).max(linea - q[1]);
            if rizado {
                d += 0.004 * ((q[0] * 260.0).sin() * (q[1] * 260.0).sin() * (q[2] * 260.0).sin());
            } else if grosor > 0.004 {
                // mechones: surcos suaves hacia atrás
                let fi = q[0].atan2(q[2] - cc[2]);
                d += 0.0005 * (fi * 34.0 + q[1] * 40.0).sin();
            }
            if largo {
                d = smin(d, cortina.d(q).max(q[2] - (cc[2] - cr[2] * 0.15)), 0.02 * u);
            }
            if coleta {
                d = smin(d, cola.d(q), 0.008 * u);
            }
            if mono {
                d = smin(d, mono_p.d(q), 0.01 * u);
            }
            if hay_sombrero {
                d = d.max(q[1] - borde_sombrero - 0.004 * u);
            }
            d
        };
        let col = p.pelo_color;
        let canas = ((p.f("edad") - 45.0) / 35.0).clamp(0.0, 0.85);
        let col = mezcla(col, [0.72, 0.71, 0.69], canas);
        let mut caja = caja_cab;
        if largo || coleta {
            caja.0[1] = e.pos[UPPER_CHEST][1] - 0.06 * u;
            caja.0[2] -= 0.06 * u;
        }
        v.push(Pieza {
            nombre: "pelo".into(),
            f: Box::new(f),
            caja,
            paso: paso * 0.7,
            color: Box::new(move |q: V3| {
                oscuro(
                    col,
                    0.94 + 0.06 * ((q[0] * 90.0 + q[1] * 140.0).sin() * 0.5 + 0.5),
                )
            }),
            pesos: if largo {
                Pesos::Cuerpo
            } else {
                Pesos::Hueso(HEAD)
            },
            mat: Mat {
                rugosidad: 0.62,
                ..TELA
            },
            tapa: None,
            capa: 0,
        });
    }
    let barba = p.barba.as_str();
    if !matches!(barba, "ninguna" | "sombra") {
        let boca = e.boca_y;
        let labios = Prim::nueva(
            Tipo::Elipsoide {
                c: [0.0, boca, e.frente_z],
                r: [0.016 * u, 0.0065 * u, 0.03 * u],
                b: Base::ID,
            },
            HEAD,
            0.0,
        );
        let (grosor, zona): (f64, Box<dyn Fn(V3) -> f64>) = match barba {
            "bigote" => (
                0.0035,
                Box::new(move |q: V3| {
                    (q[1] - (boca + 0.012 * u))
                        .max(boca + 0.003 * u - q[1])
                        .max(q[0].abs() - 0.017 * u)
                }),
            ),
            "perilla" => (
                0.004,
                Box::new(move |q: V3| {
                    let bigote = (q[1] - (boca + 0.012 * u))
                        .max(boca + 0.003 * u - q[1])
                        .max(q[0].abs() - 0.017 * u);
                    let menton = (q[1] - (boca - 0.005 * u))
                        .max(q[0].abs() - 0.014 * u)
                        .max(e.barbilla_y - 0.012 * u - q[1]);
                    bigote.min(menton)
                }),
            ),
            _ => (
                if barba == "larga" { 0.007 } else { 0.0045 },
                Box::new(move |q: V3| {
                    (q[1] - (e.ojos_y - 0.026 * u))
                        .max(cc[2] - cr[2] * 0.25 - q[2])
                        .max(e.barbilla_y - 0.03 * u - q[1])
                }),
            ),
        };
        let larga = barba == "larga";
        let bajo = Prim::nueva(
            Tipo::Elipsoide {
                c: [0.0, e.barbilla_y - 0.02 * u, e.frente_z - 0.012 * u],
                r: [0.028 * u, 0.04 * u, 0.022 * u],
                b: Base::ID,
            },
            HEAD,
            0.0,
        );
        let col = mezcla(
            p.barba_color,
            [0.72, 0.71, 0.69],
            ((p.f("edad") - 40.0) / 35.0).clamp(0.0, 0.85),
        );
        v.push(Pieza {
            nombre: "barba".into(),
            f: Box::new(move |q: V3| {
                let mut d = (cabeza(q) - grosor).max(zona(q)).max(-labios.d(q));
                if larga {
                    d = smin(d, bajo.d(q).max(cc[2] - q[2]), 0.012 * u);
                }
                d + 0.0008 * ((q[0] * 400.0).sin() + (q[1] * 330.0).sin())
            }),
            caja: (sub(caja_cab.0, [0.0, 0.06 * u, 0.0]), caja_cab.1),
            paso: paso * 0.6,
            color: Box::new(move |_| col),
            pesos: Pesos::Hueso(HEAD),
            mat: Mat {
                rugosidad: 0.7,
                ..TELA
            },
            tapa: None,
            capa: 0,
        });
    }
    if let Some(nombre) = sombrero {
        let pr = p.prenda(nombre).cloned().unwrap_or(Prenda {
            pieza: nombre.into(),
            color: [0.5; 3],
            color2: None,
        });
        let base = pr.color;
        let c2 = pr.color2.unwrap_or(oscuro(base, 0.55));
        let borde = borde_sombrero;
        let top = cc[1] + cr[1];
        let (f, color, rug): (Campo<'a>, Pintura<'a>, f64) = match nombre {
            "casco_obra" => {
                let exterior = Prim::nueva(
                    Tipo::Elipsoide {
                        c: add(cc, [0.0, 0.008 * u, 0.002 * u]),
                        r: mul(cr, 1.2),
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                let ala = Prim::nueva(
                    Tipo::Elipsoide {
                        c: [cc[0], borde + 0.003 * u, cc[2] + 0.012 * u],
                        r: [cr[0] * 1.32, 0.0035 * u, cr[2] * 1.45],
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                let cresta = Prim::nueva(
                    Tipo::Caja {
                        c: [0.0, top + 0.012 * u, cc[2]],
                        m: [0.008 * u, 0.006 * u, cr[2] * 0.9],
                        r: 0.004 * u,
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                (
                    Box::new(move |q: V3| {
                        let casco = exterior.d(q).max(borde - q[1]);
                        smin(
                            smin(casco, ala.d(q), 0.006 * u),
                            cresta.d(q).max(exterior.d(q) - 0.008 * u),
                            0.004 * u,
                        )
                    }),
                    Box::new(move |_| base),
                    0.4,
                )
            }
            "gorra" => {
                let visera = Prim::nueva(
                    Tipo::Elipsoide {
                        c: [0.0, borde + 0.002 * u, e.frente_z + 0.028 * u],
                        r: [0.042 * u, 0.0028 * u, 0.044 * u],
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                let boton = Prim::nueva(
                    Tipo::Elipsoide {
                        c: [0.0, top + 0.009 * u, cc[2]],
                        r: [0.005 * u; 3],
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                let fz = e.frente_z;
                (
                    Box::new(move |q: V3| {
                        let copa = (cabeza(q) - 0.009 * u).max(borde - q[1]);
                        copa.min(visera.d(q).max(fz - 0.012 * u - q[2]))
                            .min(boton.d(q))
                    }),
                    Box::new(move |q: V3| {
                        if q[1] < borde + 0.006 * u && q[2] > fz {
                            c2
                        } else {
                            base
                        }
                    }),
                    0.85,
                )
            }
            "sombrero" => {
                let copa = Prim::nueva(
                    Tipo::Cono {
                        a: [cc[0], borde, cc[2]],
                        b: [cc[0], top + 0.03 * u, cc[2] - 0.004 * u],
                        ra: cr[0] * 1.18,
                        rb: cr[0] * 0.98,
                    },
                    HEAD,
                    0.0,
                );
                let ala = Prim::nueva(
                    Tipo::Elipsoide {
                        c: [cc[0], borde + 0.004 * u, cc[2]],
                        r: [0.105 * u, 0.0035 * u, 0.11 * u],
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                let banda_y = borde + 0.012 * u;
                (
                    Box::new(move |q: V3| smin(copa.d(q), ala.d(q), 0.008 * u)),
                    Box::new(move |q: V3| {
                        if (q[1] - banda_y).abs() < 0.007 * u && ala.d(q) > 0.002 {
                            c2
                        } else {
                            base
                        }
                    }),
                    0.9,
                )
            }
            _ => {
                let doblez = Prim::nueva(
                    Tipo::Toro {
                        c: [cc[0], borde + 0.008 * u, cc[2]],
                        ra: cr[0] * 1.08,
                        rb: 0.009 * u,
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                );
                (
                    Box::new(move |q: V3| {
                        smin(
                            (cabeza(q) - 0.012 * u).max(borde - q[1]),
                            doblez.d(q).max(cabeza(q) - 0.02 * u),
                            0.006 * u,
                        )
                    }),
                    Box::new(move |q: V3| oscuro(base, 0.92 + 0.1 * (q[1] * 600.0).sin().abs())),
                    0.95,
                )
            }
        };
        let mut caja = caja_cab;
        caja.0[1] = borde - 0.02 * u;
        caja.0[0] -= 0.07 * u;
        caja.1[0] += 0.07 * u;
        caja.0[2] -= 0.07 * u;
        caja.1[2] += 0.07 * u;
        caja.1[1] += 0.05 * u;
        v.push(Pieza {
            nombre: nombre.into(),
            f,
            caja,
            paso: paso * 0.7,
            color,
            pesos: Pesos::Hueso(HEAD),
            mat: Mat {
                rugosidad: rug,
                ..TELA
            },
            tapa: None,
            capa: 9,
        });
    }
    for nombre in ["gafas", "gafas_sol"] {
        let Some(pr) = p.prenda(nombre) else { continue };
        let ro = e.radio_ojo * 2.0;
        let z = e.frente_z + 0.012 * u;
        let ojos = [e.pos[super::cuerpo::OJO[0]], e.pos[super::cuerpo::OJO[1]]];
        let aro = |l: usize| {
            Prim::nueva(
                Tipo::Toro {
                    c: [ojos[l][0], ojos[l][1], z],
                    ra: ro,
                    rb: 0.0016 * u,
                    b: Base::de([0.0, 0.0, 1.0], [1.0, 0.0, 0.0]),
                },
                HEAD,
                0.0,
            )
        };
        let aros = [aro(0), aro(1)];
        let puente = Prim::nueva(
            Tipo::Cono {
                a: [ojos[0][0] - ro, ojos[0][1] + 0.002 * u, z],
                b: [ojos[1][0] + ro, ojos[1][1] + 0.002 * u, z],
                ra: 0.0014 * u,
                rb: 0.0014 * u,
            },
            HEAD,
            0.0,
        );
        let patillas: Vec<Prim> = (0..2)
            .map(|l| {
                let s = signo(l);
                Prim::nueva(
                    Tipo::Cono {
                        a: [ojos[l][0] + s * ro, ojos[l][1] + 0.002 * u, z],
                        b: [s * cr[0] * 1.04, ojos[l][1], cc[2] - 0.01 * u],
                        ra: 0.0013 * u,
                        rb: 0.0013 * u,
                    },
                    HEAD,
                    0.0,
                )
            })
            .collect();
        let montura = pr.color;
        v.push(Pieza {
            nombre: nombre.to_string(),
            f: Box::new(move |q: V3| {
                aros[0]
                    .d(q)
                    .min(aros[1].d(q))
                    .min(puente.d(q))
                    .min(patillas[0].d(q))
                    .min(patillas[1].d(q))
            }),
            caja: (
                [-cr[0] * 1.2, e.ojos_y - 0.03 * u, cc[2] - 0.03 * u],
                [cr[0] * 1.2, e.ojos_y + 0.03 * u, z + 0.01 * u],
            ),
            paso: 0.0012 * u,
            color: Box::new(move |_| montura),
            pesos: Pesos::Hueso(HEAD),
            mat: Mat {
                rugosidad: 0.35,
                metal: 0.3,
                opacidad: 1.0,
            },
            tapa: None,
            capa: 9,
        });
        let sol = nombre == "gafas_sol";
        let cristal = if sol {
            [0.06, 0.07, 0.08]
        } else {
            [0.75, 0.85, 0.92]
        };
        let lentes: Vec<Prim> = (0..2)
            .map(|l| {
                Prim::nueva(
                    Tipo::Elipsoide {
                        c: [ojos[l][0], ojos[l][1], z],
                        r: [ro, ro * 0.98, 0.0012 * u],
                        b: Base::ID,
                    },
                    HEAD,
                    0.0,
                )
            })
            .collect();
        v.push(Pieza {
            nombre: format!("{nombre}_cristal"),
            f: Box::new(move |q: V3| lentes[0].d(q).min(lentes[1].d(q))),
            caja: (
                [-cr[0], e.ojos_y - 0.02 * u, z - 0.006 * u],
                [cr[0], e.ojos_y + 0.02 * u, z + 0.006 * u],
            ),
            paso: 0.0012 * u,
            color: Box::new(move |_| cristal),
            pesos: Pesos::Hueso(HEAD),
            mat: Mat {
                rugosidad: 0.05,
                metal: 0.0,
                opacidad: if sol { 0.85 } else { 0.3 },
            },
            tapa: None,
            capa: 9,
        });
    }
    // bufanda
    if let Some(pr) = p.prenda("bufanda") {
        let y = e.cuello_y - 0.004 * u;
        let n = e.pos[super::cuerpo::NECK];
        let anillo = Prim::nueva(
            Tipo::Toro {
                c: [n[0], y, n[2] + 0.004 * u],
                ra: 0.045 * u,
                rb: 0.017 * u,
                b: Base::ID,
            },
            HEAD,
            0.0,
        );
        let frente = superficie(c, [0.045 * u, y - 0.05 * u, 0.0], [0.0, 0.0, 1.0]);
        let cola = Prim::nueva(
            Tipo::Caja {
                c: add(frente, [0.0, 0.0, 0.012 * u]),
                m: [0.022 * u, 0.06 * u, 0.006 * u],
                r: 0.005 * u,
                b: Base::de([0.0, 1.0, 0.15], [1.0, 0.0, 0.0]),
            },
            HEAD,
            0.0,
        );
        let base = pr.color;
        let raya = col2(pr, oscuro(base, 0.7));
        v.push(Pieza {
            nombre: "bufanda".into(),
            f: Box::new(move |q: V3| {
                smin(anillo.d(q), cola.d(q), 0.01 * u).max(-(cuerpo(q) - 0.004))
            }),
            caja: (
                [-0.12 * u, y - 0.14 * u, -0.1 * u],
                [0.12 * u, y + 0.05 * u, 0.14 * u],
            ),
            paso: paso * 0.8,
            color: Box::new(move |q: V3| {
                if ((q[1] * 90.0 / u).sin()) > 0.6 {
                    raya
                } else {
                    base
                }
            }),
            pesos: Pesos::Cuerpo,
            mat: TELA,
            tapa: None,
            capa: 8,
        });
    }
    // mochila
    if let Some(pr) = p.prenda("mochila") {
        let yc = e.pos[super::cuerpo::CHEST][1] + 0.02 * u;
        let espalda = superficie(c, [0.0, yc, 0.0], [0.0, 0.0, -1.0]);
        let alto = 0.12 * u;
        let caja_m = Prim::nueva(
            Tipo::Caja {
                c: add(espalda, [0.0, 0.0, -0.07 * u]),
                m: [0.085 * u, alto, 0.06 * u],
                r: 0.025 * u,
                b: Base::ID,
            },
            UPPER_CHEST,
            0.0,
        );
        let mut asas = Vec::new();
        for l in 0..2 {
            let s = signo(l);
            let hombro = superficie(
                c,
                [s * 0.06 * u, e.cuello_y + 0.02 * u, 0.0],
                [0.0, -1.0, 0.0],
            );
            let delante = superficie(c, [s * 0.07 * u, yc - 0.02 * u, 0.0], [0.0, 0.0, 1.0]);
            asas.push(Prim::nueva(
                Tipo::Cono {
                    a: add(espalda, [s * 0.06 * u, alto * 0.8, -0.01 * u]),
                    b: add(hombro, [0.0, 0.006 * u, 0.0]),
                    ra: 0.006 * u,
                    rb: 0.006 * u,
                },
                UPPER_CHEST,
                0.0,
            ));
            asas.push(Prim::nueva(
                Tipo::Cono {
                    a: add(hombro, [0.0, 0.006 * u, 0.0]),
                    b: add(delante, [0.0, 0.0, 0.006 * u]),
                    ra: 0.006 * u,
                    rb: 0.006 * u,
                },
                UPPER_CHEST,
                0.0,
            ));
        }
        let base = pr.color;
        let c2 = col2(pr, oscuro(base, 0.6));
        let asas_c = asas.clone();
        v.push(Pieza {
            nombre: "mochila".into(),
            f: Box::new(move |q: V3| {
                let mut d = caja_m.d(q);
                for a in &asas {
                    d = d.min(a.d(q));
                }
                d
            }),
            caja: (
                [-0.14 * u, yc - alto * 1.4, espalda[2] - 0.16 * u],
                [0.14 * u, e.cuello_y + 0.05 * u, 0.12 * u],
            ),
            paso: paso * 0.8,
            color: Box::new(move |q: V3| {
                if asas_c.iter().any(|a| a.d(q) < 0.002)
                    || (q[1] - (yc + alto * 0.35)).abs() < 0.004 * u
                {
                    c2
                } else {
                    base
                }
            }),
            pesos: Pesos::Hueso(UPPER_CHEST),
            mat: TELA,
            tapa: None,
            capa: 9,
        });
    }
    v
}

/// Color de la piel en un punto: labios, mejillas, cejas y sombra de barba.
pub fn color_piel(p: &Personaje, e: &Esqueleto, q: V3) -> [f64; 3] {
    let u = e.altura;
    let edad = ((p.f("edad") - 18.0) / 72.0).clamp(0.0, 1.0);
    let mut c = p.piel;
    let gris = (c[0] + c[1] + c[2]) / 3.0;
    c = mezcla(c, [gris; 3], 0.12 * edad);
    if q[1] > e.barbilla_y - 0.01 * u && q[2] > e.cabeza_c[2] {
        // labios
        let dl = (q[0] / (0.015 * u)).powi(2) + ((q[1] - e.boca_y) / (0.0065 * u)).powi(2);
        if dl < 1.0 && q[2] > e.frente_z - 0.012 * u {
            c = mezcla(
                c,
                [c[0] * 0.82, c[1] * 0.55, c[2] * 0.55],
                0.6 * (1.0 - dl).sqrt(),
            );
            // la línea entre los labios
            let dy = ((q[1] - e.boca_y) / (0.0014 * u)).abs();
            if dy < 1.0 {
                c = mezcla(
                    c,
                    [c[0] * 0.55, c[1] * 0.36, c[2] * 0.36],
                    (1.0 - dy) * (1.0 - dl).sqrt().min(0.6),
                );
            }
        }
        // mejillas
        for l in 0..2 {
            let dm = ((q[0] - signo(l) * 0.03 * u) / (0.018 * u)).powi(2)
                + ((q[1] - (e.ojos_y - 0.022 * u)) / (0.014 * u)).powi(2);
            if dm < 1.0 {
                c = mezcla(c, [c[0], c[1] * 0.86, c[2] * 0.84], 0.14 * (1.0 - dm));
            }
        }
        // cejas
        let grosor = 0.0024 * u * (0.6 + 0.9 * p.f("cejas"));
        for l in 0..2 {
            let x = q[0] * signo(l);
            if (0.005 * u..0.036 * u).contains(&x) {
                let arco =
                    e.cejas_y + 0.002 * u - 0.012 * u * ((x - 0.02 * u) / (0.02 * u)).powi(2) * 0.4;
                let g = grosor * (1.0 - 0.4 * ((x - 0.005 * u) / (0.031 * u)));
                let k = 1.0 - ((q[1] - arco).abs() / g).powi(2);
                if k > 0.0 && q[2] > e.frente_z - 0.016 * u {
                    c = mezcla(c, oscuro(p.pelo_color, 0.85), 0.8 * k.sqrt());
                }
            }
        }
        // sombra de barba
        if p.barba == "sombra"
            && q[1] < e.ojos_y - 0.026 * u
            && q[1] > e.barbilla_y - 0.03 * u
            && q[2] > e.cabeza_c[2] - e.craneo[2] * 0.25
        {
            let dl2 = (q[0] / (0.016 * u)).powi(2) + ((q[1] - e.boca_y) / (0.0065 * u)).powi(2);
            if dl2 > 1.0 {
                c = mezcla(c, oscuro(p.barba_color, 0.9), 0.35);
            }
        }
    }
    let _ = smax;
    c
}
