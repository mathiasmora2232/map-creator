//! Texturas procedurales que se repiten sin costura (ruido periódico): detalle del suelo del terreno (grano que multiplica el color de
//! cada zona + su mapa de normales), ondas del agua (mapa de normales) y materiales de suelo con color propio (tierra, pasto, roca,
//! adoquín, madera, arena, grava, nieve y losas de piedra) con su rugosidad en el alfa. RGBA de 8 bits, `tam` × `tam` píxeles.

/// Ruido de gradiente periódico: se repite cada `periodo` celdas en x y en y.
struct Periodico {
    p: [u8; 512],
}

impl Periodico {
    fn nuevo(semilla: u64) -> Periodico {
        let mut perm: [u8; 256] = core::array::from_fn(|i| i as u8);
        let mut s = semilla ^ 0x2545_F491_4F6C_DD1D;
        for i in (1..256).rev() {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            let j = (s % (i as u64 + 1)) as usize;
            perm.swap(i, j);
        }
        let mut p = [0u8; 512];
        for i in 0..512 {
            p[i] = perm[i & 255];
        }
        Periodico { p }
    }
    fn grad(h: u8, x: f64, y: f64) -> f64 {
        match h & 7 {
            0 => x + y,
            1 => -x + y,
            2 => x - y,
            3 => -x - y,
            4 => x,
            5 => -x,
            6 => y,
            _ => -y,
        }
    }
    fn en(&self, x: f64, y: f64, periodo: usize) -> f64 {
        let per = periodo.max(1) as i64;
        let (xf, yf) = (x.floor(), y.floor());
        let (x0, y0) = ((xf as i64).rem_euclid(per), (yf as i64).rem_euclid(per));
        let (x1, y1) = ((x0 + 1) % per, (y0 + 1) % per);
        let (dx, dy) = (x - xf, y - yf);
        let s = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
        let (u, v) = (s(dx), s(dy));
        let h = |a: i64, b: i64| self.p[self.p[(a & 255) as usize] as usize + (b & 255) as usize];
        let l = |a: f64, b: f64, t: f64| a + (b - a) * t;
        let a = l(
            Self::grad(h(x0, y0), dx, dy),
            Self::grad(h(x1, y0), dx - 1.0, dy),
            u,
        );
        let b = l(
            Self::grad(h(x0, y1), dx, dy - 1.0),
            Self::grad(h(x1, y1), dx - 1.0, dy - 1.0),
            u,
        );
        l(a, b, v)
    }
    /// como `en` pero con periodo distinto en x y en y (ruido estirado)
    fn en2(&self, x: f64, y: f64, px: usize, py: usize) -> f64 {
        let (px, py) = (px.max(1) as i64, py.max(1) as i64);
        let (xf, yf) = (x.floor(), y.floor());
        let (x0, y0) = ((xf as i64).rem_euclid(px), (yf as i64).rem_euclid(py));
        let (x1, y1) = ((x0 + 1) % px, (y0 + 1) % py);
        let (dx, dy) = (x - xf, y - yf);
        let s = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
        let (u, v) = (s(dx), s(dy));
        let h = |a: i64, b: i64| self.p[self.p[(a & 255) as usize] as usize + (b & 255) as usize];
        let l = |a: f64, b: f64, t: f64| a + (b - a) * t;
        let a = l(
            Self::grad(h(x0, y0), dx, dy),
            Self::grad(h(x1, y0), dx - 1.0, dy),
            u,
        );
        let b = l(
            Self::grad(h(x0, y1), dx, dy - 1.0),
            Self::grad(h(x1, y1), dx - 1.0, dy - 1.0),
            u,
        );
        l(a, b, v)
    }
    /// fBm periódico en [0, 1)²: `celdas` celdas en la primera octava, el doble en cada siguiente
    fn fbm(&self, u: f64, v: f64, celdas: usize, octavas: u32, persistencia: f64) -> f64 {
        let (mut a, mut s, mut n, mut c) = (1.0, 0.0, 0.0, celdas.max(1));
        for _ in 0..octavas {
            s += a * self.en(u * c as f64, v * c as f64, c);
            n += a;
            a *= persistencia;
            c *= 2;
        }
        s / n
    }
}

pub enum Tipo {
    /// grano del suelo: color (gris alrededor de 0,95 que multiplica la zona) y normales
    Suelo,
    /// ondas del agua: solo normales (el color es plano)
    Agua,
}

pub struct Texturas {
    pub color: Vec<u8>,
    pub normal: Vec<u8>,
}

/// `tam` se ajusta a una potencia de dos entre 16 y 2048.
pub fn generar(tam: usize, semilla: u64, tipo: Tipo) -> Texturas {
    let tam = tam.clamp(16, 2048).next_power_of_two();
    let r = Periodico::nuevo(semilla);
    let r2 = Periodico::nuevo(semilla.wrapping_add(77));
    let n = tam * tam;
    let mut h = vec![0f64; n];
    for j in 0..tam {
        for i in 0..tam {
            let (u, v) = (i as f64 / tam as f64, j as f64 / tam as f64);
            h[j * tam + i] = match tipo {
                // grano fino + manchas suaves + algún guijarro
                Tipo::Suelo => {
                    let manchas = r.fbm(u, v, 4, 3, 0.5);
                    let grano = r2.fbm(u, v, 32, 3, 0.55);
                    let piedras = (r.en(u * 24.0 + 3.0, v * 24.0 + 7.0, 24).max(0.0) * 3.0)
                        .powi(3)
                        .min(1.0);
                    0.55 * manchas + 0.35 * grano + 0.25 * piedras
                }
                // ondas largas cruzadas + rizo
                Tipo::Agua => 0.6 * r.fbm(u, v, 3, 3, 0.5) + 0.4 * r2.fbm(u, v, 12, 3, 0.5),
            };
        }
    }
    let mut color = vec![255u8; n * 4];
    let mut normal = vec![255u8; n * 4];
    let fuerza = match tipo {
        Tipo::Suelo => 7.0,
        Tipo::Agua => 4.0,
    } * tam as f64
        / 256.0;
    for j in 0..tam {
        for i in 0..tam {
            let k = j * tam + i;
            let at = |a: usize, b: usize| h[(b % tam) * tam + (a % tam)];
            let dx = (at(i + 1, j) - at(i + tam - 1, j)) * 0.5 * fuerza;
            let dy = (at(i, j + 1) - at(i, j + tam - 1)) * 0.5 * fuerza;
            let len = (dx * dx + dy * dy + 1.0).sqrt();
            let (nx, ny, nz) = (-dx / len, -dy / len, 1.0 / len);
            normal[k * 4] = ((nx * 0.5 + 0.5) * 255.0).round() as u8;
            normal[k * 4 + 1] = ((ny * 0.5 + 0.5) * 255.0).round() as u8;
            normal[k * 4 + 2] = ((nz * 0.5 + 0.5) * 255.0).round() as u8;
            if let Tipo::Suelo = tipo {
                let g = ((0.93 + 0.16 * h[k]).clamp(0.6, 1.15) / 1.15 * 255.0).round() as u8;
                color[k * 4] = g;
                color[k * 4 + 1] = g;
                color[k * 4 + 2] = g;
            }
        }
    }
    Texturas { color, normal }
}

/// Materiales de suelo (`generar_material`): color propio, normales y rugosidad.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Material {
    Tierra,
    Cesped,
    Roca,
    Adoquin,
    Madera,
    Arena,
    Grava,
    Nieve,
    Losas,
    /// paredes, cubiertas y acabados de muebles (catálogo mejorado)
    Ladrillo,
    Bloque,
    Enlucido,
    Hormigon,
    Tejas,
    Chapa,
    Metal,
    Tela,
    Veta,
}

impl Material {
    /// Número de la interfaz del editor (`motor.ts`): 2 tierra, 3 césped, 4 roca, 5 adoquín, 6 madera, 7 arena, 8 grava, 9 nieve, 10 losas,
    /// 11 ladrillo, 12 bloque, 13 enlucido, 14 hormigón, 15 tejas, 16 chapa, 17 metal cepillado, 18 tela, 19 veta de mueble.
    pub fn de(n: u32) -> Option<Material> {
        Some(match n {
            2 => Material::Tierra,
            3 => Material::Cesped,
            4 => Material::Roca,
            5 => Material::Adoquin,
            6 => Material::Madera,
            7 => Material::Arena,
            8 => Material::Grava,
            9 => Material::Nieve,
            10 => Material::Losas,
            11 => Material::Ladrillo,
            12 => Material::Bloque,
            13 => Material::Enlucido,
            14 => Material::Hormigon,
            15 => Material::Tejas,
            16 => Material::Chapa,
            17 => Material::Metal,
            18 => Material::Tela,
            19 => Material::Veta,
            _ => return None,
        })
    }
    /// Fuerza del relieve al pasar las alturas a normales
    fn relieve(self) -> f64 {
        match self {
            Material::Adoquin | Material::Losas | Material::Grava => 9.0,
            Material::Roca => 8.0,
            Material::Tierra => 6.0,
            Material::Madera => 3.0,
            Material::Cesped => 5.0,
            Material::Arena => 3.5,
            Material::Nieve => 2.5,
            Material::Ladrillo | Material::Bloque => 8.0,
            Material::Tejas => 10.0,
            Material::Chapa => 7.0,
            Material::Hormigon => 4.0,
            Material::Enlucido => 3.0,
            Material::Metal => 1.5,
            Material::Tela => 3.5,
            Material::Veta => 2.0,
        }
    }
}

/// Azar estable por celda, en [0, 1)
fn azar(x: i64, y: i64, s: u64) -> f64 {
    let mut h = (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F)
        ^ s.wrapping_mul(0x1656_67B1_9E37_79F9);
    h ^= h >> 33;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 33;
    h = h.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    h ^= h >> 33;
    (h >> 11) as f64 / (1u64 << 53) as f64
}

/// Celda de Voronoi periódica: distancia al centro más cercano y al segundo, id de la celda y vector al centro (en celdas)
struct Celda {
    d1: f64,
    d2: f64,
    id: u64,
    dx: f64,
    dy: f64,
}

fn voronoi(u: f64, v: f64, n: usize, s: u64, jit: f64) -> Celda {
    let n = n.max(1) as i64;
    let (x, y) = (u * n as f64, v * n as f64);
    let (xi, yi) = (x.floor() as i64, y.floor() as i64);
    let mut c = Celda {
        d1: 9.0,
        d2: 9.0,
        id: 0,
        dx: 0.0,
        dy: 0.0,
    };
    for oy in -1..=1 {
        for ox in -1..=1 {
            let (cx, cy) = (xi + ox, yi + oy);
            let (wx, wy) = (cx.rem_euclid(n), cy.rem_euclid(n));
            let px = cx as f64 + 0.5 + (azar(wx, wy, s) - 0.5) * jit;
            let py = cy as f64 + 0.5 + (azar(wx, wy, s + 7) - 0.5) * jit;
            let d = ((x - px).powi(2) + (y - py).powi(2)).sqrt();
            if d < c.d1 {
                c.d2 = c.d1;
                c.d1 = d;
                c.id = (wy * n + wx) as u64;
                c.dx = x - px;
                c.dy = y - py;
            } else if d < c.d2 {
                c.d2 = d;
            }
        }
    }
    c
}

fn suave(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Lo que sale de cada píxel: altura (0-1), color (lineal 0-1 aprox., se recorta) y rugosidad (0-1)
struct Px {
    h: f64,
    c: [f64; 3],
    r: f64,
}

fn mezcla(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    let t = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}
fn por(a: [f64; 3], k: f64) -> [f64; 3] {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn gris(a: [f64; 3]) -> f64 {
    a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11
}

/// Un píxel del material en (u, v) ∈ [0, 1)²; `base` es el color elegido (sRGB 0-1)
fn pixel(m: Material, u: f64, v: f64, base: [f64; 3], r: &Periodico, r2: &Periodico, s: u64) -> Px {
    let f = |c: f64| 0.5 + 0.5 * c; // ruido de gradiente (≈ −1..1) a 0..1
    match m {
        Material::Tierra => {
            let manchas = f(r.fbm(u, v, 3, 5, 0.55));
            let grano = f(r2.fbm(u, v, 64, 3, 0.5));
            let terron = f(r.fbm(u + 0.3, v + 0.7, 14, 3, 0.5));
            // guijarros pequeños y no muy claros, con luz arriba a la izquierda
            let q = voronoi(u, v, 40, s + 1, 0.9);
            let rad = 0.1 + 0.14 * azar(q.id as i64, 3, s);
            let piedra = if azar(q.id as i64, 5, s) > 0.74 && q.d1 < rad {
                (1.0 - (q.d1 / rad).powi(2)).sqrt()
            } else {
                0.0
            };
            let luz = if piedra > 0.0 {
                (-(q.dx + q.dy) / rad).clamp(-1.0, 1.0) * 0.12
            } else {
                0.0
            };
            // grietas finas y torcidas, solo en las zonas secas
            let seco = suave(0.52, 0.66, f(r2.fbm(u + 0.5, v, 3, 2, 0.5)));
            let grieta = suave(0.035, 0.0, r.fbm(u, v, 7, 3, 0.5).abs()) * seco;
            let humedo = suave(0.42, 0.25, manchas);
            let mut c = por(
                base,
                0.8 + 0.3 * manchas + 0.12 * (grano - 0.5) + 0.08 * (terron - 0.5),
            );
            c = por(c, 1.0 - 0.2 * humedo);
            let tono = 0.78 + 0.3 * azar(q.id as i64, 11, s);
            let roca = mezcla(base, [gris(base); 3], 0.55);
            c = mezcla(c, por(roca, tono + luz), piedra.min(1.0) * 0.8);
            c = por(c, 1.0 - 0.28 * grieta);
            Px {
                h: 0.3 * manchas + 0.12 * grano + 0.15 * terron + 0.45 * piedra - 0.2 * grieta,
                c,
                r: 0.97 - 0.15 * piedra - 0.1 * humedo,
            }
        }
        Material::Cesped => {
            let b1 = f(r.en2(u * 180.0, v * 44.0, 180, 44));
            let b2 = f(r2.en2(u * 260.0, v * 70.0, 260, 70));
            let b3 = f(r.en2(u * 50.0, v * 210.0, 50, 210));
            let mata = f(r2.fbm(u, v, 4, 4, 0.5));
            let seco = suave(0.6, 0.85, f(r.fbm(u + 0.37, v + 0.11, 3, 3, 0.5)));
            let hoja = (0.55 * b1 + 0.3 * b2 + 0.15 * b3).powf(1.4);
            let mut c = por(base, 0.5 + 0.75 * hoja + 0.25 * (mata - 0.5));
            c = mezcla(
                c,
                [
                    0.62 * gris(base) * 2.0,
                    0.58 * gris(base) * 2.0,
                    0.26 * gris(base) * 2.0,
                ],
                seco * 0.45,
            );
            let q = voronoi(u, v, 40, s + 3, 1.0);
            if q.d1 < 0.12 && azar(q.id as i64, 2, s) > 0.93 {
                c = mezcla(c, [0.85, 0.82, 0.55], 0.6); // florecitas y tréboles secos
            }
            Px {
                h: 0.65 * hoja + 0.35 * mata,
                c,
                r: 0.92 + 0.08 * (1.0 - hoja),
            }
        }
        Material::Roca => {
            let a = r.fbm(u, v, 3, 6, 0.55);
            let cresta = 1.0 - a.abs() * 1.6;
            let capas = f((v * 9.0 * std::f64::consts::PI * 2.0 + a * 6.0).sin() * 0.5);
            let g1 = voronoi(u, v, 4, s + 4, 1.0);
            let g2 = voronoi(u, v, 11, s + 5, 1.0);
            let grieta = suave(0.05, 0.0, g1.d2 - g1.d1) + 0.6 * suave(0.035, 0.0, g2.d2 - g2.d1);
            let liquen = suave(0.66, 0.8, f(r2.fbm(u, v, 9, 3, 0.5)));
            let mut c = por(
                base,
                0.66 + 0.4 * cresta.clamp(0.0, 1.0) + 0.12 * (capas - 0.5),
            );
            c = mezcla(c, [0.55, 0.58, 0.38], liquen * 0.5);
            c = por(c, 1.0 - 0.5 * grieta.min(1.0));
            Px {
                h: 0.6 * cresta.clamp(0.0, 1.0) + 0.2 * capas - 0.5 * grieta.min(1.0),
                c,
                r: 0.88 - 0.18 * cresta.clamp(0.0, 1.0) + 0.1 * liquen,
            }
        }
        Material::Adoquin => {
            // 5 × 10 adoquines por repetición, filas a media pieza, bordes redondeados y algo irregulares
            let (cols, filas) = (5.0, 10.0);
            let wu = u + 0.006 * r.fbm(u, v, 16, 2, 0.5);
            let wv = v + 0.006 * r.fbm(u + 0.5, v, 16, 2, 0.5);
            let fy = wv * filas;
            let fila = fy.floor();
            let fx = wu * cols
                + if (fila as i64).rem_euclid(2) == 1 {
                    0.5
                } else {
                    0.0
                };
            let col = fx.floor();
            let (px, py) = (fx - col, fy - fila);
            let borde = (px.min(1.0 - px) / filas * cols * 0.5).min(py.min(1.0 - py)) * 2.0; // ~0 en la junta, 1 en el centro
            let idp = (
                (col as i64).rem_euclid(cols as i64),
                (fila as i64).rem_euclid(filas as i64),
            );
            let tono = azar(idp.0, idp.1, s);
            let lomo = suave(0.05, 0.42, borde);
            let detalle = f(r2.fbm(u, v, 40, 3, 0.5));
            if borde < 0.06 {
                let arena = f(r.fbm(u, v, 90, 2, 0.5));
                Px {
                    h: 0.05 * arena,
                    c: por(mezcla(base, [gris(base); 3], 0.5), 0.55 + 0.12 * arena),
                    r: 1.0,
                }
            } else {
                let c = por(
                    mezcla(base, [gris(base); 3], 0.25 * azar(idp.0, idp.1, s + 3)),
                    (0.8 + 0.26 * tono) * (0.86 + 0.14 * lomo) + 0.08 * (detalle - 0.5),
                );
                Px {
                    h: 0.25 + 0.6 * lomo + 0.15 * detalle,
                    c,
                    r: 0.62 + 0.3 * (1.0 - lomo),
                }
            }
        }
        Material::Losas => {
            // losas irregulares de piedra con junta ancha de mortero
            let q = voronoi(u, v, 4, s + 6, 0.85);
            let junta = q.d2 - q.d1;
            let detalle = f(r2.fbm(u, v, 24, 4, 0.5));
            let picado = f(r.en(u * 120.0, v * 120.0, 120));
            if junta < 0.07 {
                let m = f(r.fbm(u, v, 60, 2, 0.5));
                return Px {
                    h: 0.04 * m,
                    c: por(mezcla(base, [0.62, 0.6, 0.56], 0.5), 0.62 + 0.15 * m),
                    r: 1.0,
                };
            }
            let lomo = suave(0.07, 0.2, junta);
            let tono = 0.78 + 0.34 * azar(q.id as i64, 1, s);
            let c = por(
                base,
                tono * (0.86 + 0.14 * lomo) + 0.16 * (detalle - 0.5)
                    - if picado > 0.9 { 0.12 } else { 0.0 },
            );
            Px {
                h: 0.3 + 0.5 * lomo + 0.2 * detalle - if picado > 0.9 { 0.15 } else { 0.0 },
                c,
                r: 0.7 + 0.2 * (1.0 - detalle),
            }
        }
        Material::Madera => {
            // 6 tablas a lo ancho, largo de 3 por repetición, con vetas, nudos, juntas y clavos
            let n = 6.0;
            let x = u * n;
            let col = x.floor();
            let px = x - col;
            let desf = azar(col as i64, 0, s);
            let y = v * 3.0 + desf * 3.0;
            let fila = y.floor();
            let py = y - fila;
            let tabla = azar(col as i64, (fila as i64).rem_euclid(9), s + 2);
            let dist = r.fbm(u, v * 0.25, 2, 3, 0.5);
            let veta =
                ((px * 7.0 + dist * 5.0 + tabla * 13.0 + 1.5 * r2.en2(u * 24.0, v * 3.0, 24, 3))
                    .sin()
                    * 0.5
                    + 0.5)
                    .powf(1.5);
            let fibra = f(r2.en2(u * 6.0, v * 400.0, 6, 400));
            let q = voronoi(u, v * 0.5 + 0.25, 6, s + 8, 1.0);
            let nudo = if azar(q.id as i64, 4, s) > 0.82 && q.d1 < 0.16 {
                1.0 - q.d1 / 0.16
            } else {
                0.0
            };
            let anillo = if nudo > 0.0 {
                ((q.d1 * 90.0).sin() * 0.5 + 0.5) * nudo
            } else {
                0.0
            };
            let junta = px.min(1.0 - px) < 0.018 || py.min(1.0 - py) * 3.0 / n < 0.0035;
            let clavo =
                ((px - 0.5).powi(2) * 4.0 + ((py.min(1.0 - py) - 0.04) * 25.0).powi(2)) < 0.012;
            let mut k = 0.74 + 0.16 * veta + 0.26 * (tabla - 0.5) + 0.06 * (fibra - 0.5)
                - 0.3 * anillo
                - 0.15 * nudo;
            let mut h = 0.6 + 0.1 * veta + 0.05 * fibra - 0.2 * nudo;
            let mut rg = 0.6 + 0.15 * (1.0 - veta);
            if junta {
                k *= 0.45;
                h = 0.0;
                rg = 1.0;
            } else if clavo {
                return Px {
                    h: 0.7,
                    c: [0.18, 0.17, 0.16],
                    r: 0.5,
                };
            }
            if !junta {
                h = h.max(0.05);
                rg = rg.min(0.95);
            }
            Px {
                h,
                c: por(base, k),
                r: rg,
            }
        }
        Material::Arena => {
            let n = r.fbm(u, v, 5, 3, 0.5);
            let rizo =
                ((v * 26.0 + n * 3.5 + 0.6 * r2.fbm(u, v, 3, 2, 0.5)) * std::f64::consts::PI * 2.0)
                    .sin()
                    * 0.5
                    + 0.5;
            let grano = azar((u * 1024.0) as i64, (v * 1024.0) as i64, s);
            let humedo = suave(0.4, 0.25, f(r2.fbm(u, v, 2, 3, 0.5)));
            let c = por(
                base,
                (0.9 + 0.12 * f(n) + 0.06 * rizo + 0.1 * (grano - 0.5)) * (1.0 - 0.18 * humedo),
            );
            Px {
                h: 0.45 + 0.3 * rizo + 0.08 * grano,
                c,
                r: 0.95 - 0.12 * humedo,
            }
        }
        Material::Grava => {
            let q = voronoi(u, v, 26, s + 2, 0.9);
            let rad = 0.4 + 0.08 * azar(q.id as i64, 9, s);
            if q.d1 > rad {
                return Px {
                    h: 0.0,
                    c: por(base, 0.32),
                    r: 1.0,
                };
            }
            let lomo = (1.0 - (q.d1 / rad).powi(2)).sqrt();
            let t = azar(q.id as i64, 3, s);
            let tinte = mezcla(
                base,
                if t > 0.7 {
                    [0.62, 0.55, 0.45]
                } else {
                    [gris(base); 3]
                },
                0.45,
            );
            let brillo = (q.dx * -0.5 + q.dy * -0.5).max(0.0) * 0.25; // luz de arriba a la izquierda en el lomo
            Px {
                h: lomo,
                c: por(tinte, (0.68 + 0.5 * t) * (0.72 + 0.3 * lomo) + brillo),
                r: 0.72 + 0.2 * (1.0 - lomo),
            }
        }
        Material::Ladrillo => {
            // 4 ladrillos de 24 cm a lo largo y 14 hiladas de 7 cm por metro, a media pieza, con llaga de mortero hundida
            let (cols, filas) = (4.0, 14.0);
            let fy = v * filas;
            let fila = fy.floor();
            let fx = u * cols
                + if (fila as i64).rem_euclid(2) == 1 {
                    0.5
                } else {
                    0.0
                };
            let col = fx.floor();
            let (px, py) = (fx - col, fy - fila);
            let (jx, jy) = (0.045, 0.14); // junta en fracción de pieza (≈1 cm)
            let borde = (px.min(1.0 - px) / jx).min(py.min(1.0 - py) / jy);
            let idp = (
                (col as i64).rem_euclid(cols as i64),
                (fila as i64).rem_euclid(filas as i64),
            );
            let tono = azar(idp.0, idp.1, s);
            let detalle = f(r2.fbm(u, v, 48, 3, 0.5));
            if borde < 1.0 {
                let m = f(r.fbm(u, v, 80, 2, 0.5));
                return Px {
                    h: 0.12 * m,
                    c: por(mezcla(base, [0.78, 0.76, 0.72], 0.82), 0.82 + 0.12 * m),
                    r: 1.0,
                };
            }
            let lomo = suave(1.0, 2.4, borde);
            let quemado = if azar(idp.0, idp.1, s + 5) > 0.82 {
                0.72
            } else {
                1.0
            };
            let c = por(
                mezcla(base, [gris(base); 3], 0.12 * azar(idp.0, idp.1, s + 2)),
                (0.78 + 0.3 * tono) * quemado * (0.9 + 0.1 * lomo) + 0.1 * (detalle - 0.5),
            );
            Px {
                h: 0.45 + 0.4 * lomo + 0.15 * detalle,
                c,
                r: 0.82 + 0.12 * detalle,
            }
        }
        Material::Bloque => {
            // bloque de 40 × 20 cm (3 × 6 por 1,2 m), junta fina y poros
            let (cols, filas) = (3.0, 6.0);
            let fy = v * filas;
            let fila = fy.floor();
            let fx = u * cols
                + if (fila as i64).rem_euclid(2) == 1 {
                    0.5
                } else {
                    0.0
                };
            let col = fx.floor();
            let (px, py) = (fx - col, fy - fila);
            let borde = (px.min(1.0 - px) / 0.025).min(py.min(1.0 - py) / 0.05);
            let idp = (
                (col as i64).rem_euclid(cols as i64),
                (fila as i64).rem_euclid(filas as i64),
            );
            let poro = f(r.en(u * 220.0, v * 220.0, 220));
            let grano = f(r2.fbm(u, v, 64, 3, 0.5));
            if borde < 1.0 {
                return Px {
                    h: 0.1,
                    c: por(base, 0.72 + 0.08 * grano),
                    r: 1.0,
                };
            }
            let tono = 0.9 + 0.14 * azar(idp.0, idp.1, s);
            let hueco = if poro > 0.86 { 0.25 } else { 0.0 };
            Px {
                h: 0.7 + 0.12 * grano - hueco,
                c: por(base, tono * (0.94 + 0.1 * grano) - 0.18 * hueco),
                r: 0.92,
            }
        }
        Material::Enlucido => {
            // revoque fino pintado: ondas suaves de la llana y grano
            let llana = f(r.fbm(u, v, 3, 4, 0.55));
            let grano = f(r2.fbm(u, v, 96, 2, 0.5));
            let mancha = suave(0.55, 0.85, f(r.fbm(u + 0.4, v + 0.1, 2, 3, 0.5)));
            Px {
                h: 0.5 * llana + 0.35 * grano,
                c: por(
                    base,
                    0.95 + 0.06 * llana + 0.04 * (grano - 0.5) - 0.05 * mancha,
                ),
                r: 0.86 + 0.1 * grano,
            }
        }
        Material::Hormigon => {
            // hormigón visto: placas de encofrado de 1 × 0,5 m (2 por repetición de 2 m), poros y manchas
            let (px, py) = ((u * 2.0).fract(), (v * 4.0).fract());
            let junta = px.min(1.0 - px) < 0.004 || py.min(1.0 - py) < 0.008;
            let poro = f(r.en(u * 300.0, v * 300.0, 300));
            let nube = f(r.fbm(u, v, 4, 5, 0.55));
            let grano = f(r2.fbm(u, v, 80, 2, 0.5));
            let placa = azar((u * 2.0).floor() as i64, (v * 4.0).floor() as i64, s);
            let mut c = por(
                base,
                0.86 + 0.16 * nube + 0.05 * (grano - 0.5) + 0.06 * (placa - 0.5),
            );
            let mut h = 0.55 + 0.25 * nube + 0.15 * grano;
            if poro > 0.9 {
                c = por(c, 0.7);
                h -= 0.3;
            }
            if junta {
                c = por(c, 0.85);
                h -= 0.15;
            }
            Px { h, c, r: 0.9 }
        }
        Material::Tejas => {
            // teja curva: 5 canales a lo ancho y 4 hiladas por repetición, cada hilada monta sobre la de abajo
            let (cols, filas) = (5.0, 4.0);
            let fy = v * filas;
            let fila = fy.floor();
            let fx = u * cols
                + if (fila as i64).rem_euclid(2) == 1 {
                    0.5
                } else {
                    0.0
                };
            let col = fx.floor();
            let (px, py) = (fx - col, fy - fila);
            let idp = (
                (col as i64).rem_euclid(cols as i64),
                (fila as i64).rem_euclid(filas as i64),
            );
            let curva = (px * std::f64::consts::PI).sin(); // lomo de la teja
            let solape = suave(0.0, 0.18, py); // la de arriba tapa el borde: sombra al empezar la hilada
            let tono = azar(idp.0, idp.1, s);
            let detalle = f(r2.fbm(u, v, 40, 3, 0.5));
            let musgo = suave(0.62, 0.8, f(r.fbm(u, v, 6, 3, 0.5))) * (1.0 - curva) * 0.6;
            let c = mezcla(
                por(
                    base,
                    (0.72 + 0.34 * tono) * (0.55 + 0.45 * solape) * (0.82 + 0.22 * curva)
                        + 0.08 * (detalle - 0.5),
                ),
                [0.33, 0.36, 0.22],
                musgo,
            );
            Px {
                h: (0.25 + 0.6 * curva) * (0.35 + 0.65 * solape) + 0.08 * detalle,
                c,
                r: 0.72 + 0.2 * (1.0 - curva),
            }
        }
        Material::Chapa => {
            // chapa ondulada: 12 ondas por repetición (7,6 cm), regueros de óxido y tornillos cada 4 ondas
            let onda = ((u * 12.0) * std::f64::consts::PI * 2.0).sin() * 0.5 + 0.5;
            let reguero = suave(
                0.6,
                0.95,
                f(r.fbm(u * 1.0, v, 8, 3, 0.5)) * f(r2.en2(u * 24.0, v * 2.0, 24, 2)),
            );
            let rayas = f(r2.en2(u * 64.0, v * 2.0, 64, 2));
            let (tx, ty) = ((u * 3.0).fract(), (v * 2.0).fract());
            let tornillo = (tx - 0.5).powi(2) * 9.0 + (ty - 0.08).powi(2) * 4.0 < 0.0008;
            if tornillo {
                return Px {
                    h: 1.0,
                    c: [0.55, 0.56, 0.57],
                    r: 0.4,
                };
            }
            let c = mezcla(
                por(base, 0.84 + 0.22 * onda + 0.05 * (rayas - 0.5)),
                [0.45, 0.27, 0.15],
                0.35 * reguero,
            );
            Px {
                h: onda,
                c,
                r: 0.35 + 0.25 * reguero + 0.1 * (1.0 - onda),
            }
        }
        Material::Metal => {
            // metal cepillado: rayas finas en una dirección, rayones sueltos y leve nube
            let cepillo = f(r2.en2(u * 3.0, v * 512.0, 3, 512));
            let nube = f(r.fbm(u, v, 3, 3, 0.5));
            let q = voronoi(u, v, 9, s + 4, 1.0);
            let rayon = if azar(q.id as i64, 2, s) > 0.88
                && (q.dx * 0.7 + q.dy * 0.3).abs() < 0.006
                && q.d1 < 0.3
            {
                1.0
            } else {
                0.0
            };
            Px {
                h: 0.5 + 0.2 * cepillo - 0.3 * rayon,
                c: por(base, 0.9 + 0.12 * cepillo + 0.05 * nube + 0.1 * rayon),
                r: 0.3 + 0.2 * cepillo + 0.1 * nube,
            }
        }
        Material::Veta => {
            // madera de mueble: veta continua a lo largo de v (sin juntas de tablas), anillos deformados, poros finos y algún nudo
            let dist = r.fbm(u, v * 0.3, 3, 2, 0.5);
            let anillos = ((u * 9.0 + dist * 3.5 + 0.8 * r2.en2(u * 12.0, v * 2.0, 12, 2))
                * std::f64::consts::TAU)
                .sin()
                * 0.5
                + 0.5;
            let veta = anillos.powf(2.2);
            let poro = f(r2.en2(u * 160.0, v * 12.0, 160, 12));
            let q = voronoi(u, v * 0.5, 3, s + 9, 1.0);
            let nudo = if azar(q.id as i64, 5, s) > 0.9 && q.d1 < 0.1 {
                1.0 - q.d1 / 0.1
            } else {
                0.0
            };
            Px {
                h: 0.55 + 0.12 * veta + 0.08 * (poro - 0.5) - 0.15 * nudo,
                c: por(
                    base,
                    0.86 + 0.14 * (1.0 - veta) + 0.05 * (poro - 0.5) - 0.25 * nudo,
                ),
                r: 0.55 + 0.15 * veta,
            }
        }
        Material::Tela => {
            // tejido: trama y urdimbre de 64 hilos por repetición, pelusa
            let (x, y) = (u * 64.0, v * 64.0);
            let (px, py) = (x.fract(), y.fract());
            let arriba = ((x.floor() as i64 + y.floor() as i64).rem_euclid(2)) == 0;
            let hilo = if arriba {
                (px * std::f64::consts::PI).sin()
            } else {
                (py * std::f64::consts::PI).sin()
            };
            let pelusa = f(r2.fbm(u, v, 48, 3, 0.5));
            let nube = f(r.fbm(u, v, 4, 3, 0.5));
            Px {
                h: 0.4 + 0.45 * hilo + 0.15 * pelusa,
                c: por(
                    base,
                    0.8 + 0.2 * hilo + 0.06 * (pelusa - 0.5) + 0.05 * (nube - 0.5),
                ),
                r: 0.92,
            }
        }
        Material::Nieve => {
            let ond = f(r.fbm(u, v, 3, 4, 0.5));
            let fino = f(r2.fbm(u, v, 40, 2, 0.5));
            let brillo = azar((u * 700.0) as i64, (v * 700.0) as i64, s) > 0.985;
            let c = mezcla(
                por(base, 0.94 + 0.06 * fino),
                [0.78, 0.84, 0.95],
                suave(0.45, 0.2, ond) * 0.35,
            );
            Px {
                h: 0.7 * ond + 0.3 * fino,
                c: if brillo { [1.0, 1.0, 1.0] } else { c },
                r: if brillo { 0.25 } else { 0.6 },
            }
        }
    }
}

/// Textura de un material de suelo: color (con `base` 0xRRGGBB como tono), normales y rugosidad en el alfa del color.
/// `tam` se ajusta a una potencia de dos entre 16 y 2048.
pub fn generar_material(tam: usize, semilla: u64, m: Material, base: u32) -> Texturas {
    let tam = tam.clamp(16, 2048).next_power_of_two();
    let c0 = [
        ((base >> 16) & 255) as f64 / 255.0,
        ((base >> 8) & 255) as f64 / 255.0,
        (base & 255) as f64 / 255.0,
    ];
    let r = Periodico::nuevo(semilla);
    let r2 = Periodico::nuevo(semilla.wrapping_add(77));
    let n = tam * tam;
    let mut h = vec![0f64; n];
    let mut color = vec![255u8; n * 4];
    for j in 0..tam {
        for i in 0..tam {
            let (u, v) = ((i as f64 + 0.5) / tam as f64, (j as f64 + 0.5) / tam as f64);
            let p = pixel(m, u, v, c0, &r, &r2, semilla);
            let k = j * tam + i;
            h[k] = p.h.clamp(0.0, 1.0);
            for (c, val) in p.c.iter().enumerate() {
                color[k * 4 + c] = (val.clamp(0.0, 1.0) * 255.0).round() as u8;
            }
            color[k * 4 + 3] = (p.r.clamp(0.04, 1.0) * 255.0).round() as u8;
        }
    }
    let mut normal = vec![255u8; n * 4];
    let fuerza = m.relieve() * tam as f64 / 256.0;
    for j in 0..tam {
        for i in 0..tam {
            let k = j * tam + i;
            let at = |a: usize, b: usize| h[(b % tam) * tam + (a % tam)];
            let dx = (at(i + 1, j) - at(i + tam - 1, j)) * 0.5 * fuerza;
            let dy = (at(i, j + 1) - at(i, j + tam - 1)) * 0.5 * fuerza;
            let len = (dx * dx + dy * dy + 1.0).sqrt();
            normal[k * 4] = ((-dx / len * 0.5 + 0.5) * 255.0).round() as u8;
            normal[k * 4 + 1] = ((-dy / len * 0.5 + 0.5) * 255.0).round() as u8;
            normal[k * 4 + 2] = ((1.0 / len * 0.5 + 0.5) * 255.0).round() as u8;
        }
    }
    Texturas { color, normal }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn se_repite_sin_costura_y_es_determinista() {
        let t = generar(64, 3, Tipo::Suelo);
        assert_eq!(t.color.len(), 64 * 64 * 4);
        assert_eq!(generar(64, 3, Tipo::Suelo).normal, t.normal);
        // la columna 0 y la 63 son vecinas al repetir: la diferencia tiene que ser como entre dos columnas cualesquiera
        let col = |i: usize| {
            (0..64)
                .map(|j| t.color[(j * 64 + i) * 4] as i32)
                .collect::<Vec<_>>()
        };
        let dif =
            |a: &Vec<i32>, b: &Vec<i32>| a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<i32>();
        let costura = dif(&col(63), &col(0));
        let normal = dif(&col(31), &col(32));
        assert!(
            costura < normal * 3 + 64,
            "costura {costura} frente a {normal}"
        );
        // normales válidas: z siempre hacia fuera
        assert!(t.normal.chunks(4).all(|p| p[2] >= 128));
    }

    #[test]
    fn agua_y_tamanos() {
        let a = generar(100, 1, Tipo::Agua);
        assert_eq!(a.normal.len(), 128 * 128 * 4); // se sube a potencia de dos
        assert!(a.color.iter().all(|&v| v == 255));
    }

    #[test]
    fn materiales_sin_costura_con_rugosidad_y_distintos() {
        let todos = (2..=19).filter_map(Material::de).collect::<Vec<_>>();
        assert_eq!(todos.len(), 18);
        assert!(Material::de(1).is_none() && Material::de(20).is_none());
        let mut medias = Vec::new();
        for m in todos {
            let t = generar_material(64, 5, m, 0x8a6e50);
            assert_eq!(t.color.len(), 64 * 64 * 4, "{m:?}");
            assert_eq!(
                generar_material(64, 5, m, 0x8a6e50).color,
                t.color,
                "{m:?} determinista"
            );
            // rugosidad en el alfa: nunca 0 (un suelo no es un espejo) y no toda igual
            let alfas = t.color.chunks(4).map(|p| p[3]).collect::<Vec<_>>();
            assert!(alfas.iter().all(|&a| a >= 10), "{m:?} rugosidad");
            // sin costura: el salto entre la última columna y la primera es como entre dos vecinas cualesquiera
            let col = |i: usize| {
                (0..64)
                    .map(|j| t.color[(j * 64 + i) * 4 + 1] as i32)
                    .collect::<Vec<_>>()
            };
            let dif = |a: &Vec<i32>, b: &Vec<i32>| {
                a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<i32>()
            };
            let (costura, normal) = (dif(&col(63), &col(0)), dif(&col(31), &col(32)));
            assert!(
                costura < normal * 3 + 400,
                "{m:?}: costura {costura} frente a {normal}"
            );
            assert!(t.normal.chunks(4).all(|p| p[2] >= 128), "{m:?} normales");
            medias.push(t.color.chunks(4).map(|p| p[1] as u64).sum::<u64>() / 4096);
        }
        // el color sigue al tono elegido: un césped verde tiene más verde que rojo
        let c = generar_material(64, 1, Material::Cesped, 0x5f8c3e);
        let (rr, gg) = c
            .color
            .chunks(4)
            .fold((0u64, 0u64), |(a, b), p| (a + p[0] as u64, b + p[1] as u64));
        assert!(gg > rr, "césped verde");
        // y los materiales no son la misma textura con otro nombre
        medias.sort_unstable();
        medias.dedup();
        assert!(medias.len() >= 9, "medias {medias:?}");
    }
}
