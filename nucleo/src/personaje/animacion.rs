//! Las 5 animaciones básicas, propias, hechas con fotogramas clave calculados sobre el esqueleto: quieto, caminar, correr, sentarse
//! y saludar. En reposo todos los huesos tienen rotación nula y ejes del mundo, así que un giro local se escribe con el eje en el
//! mundo de la pose de reposo; los ejes salen de la geometría (dirección del brazo, de la palma…), por eso sirven para cualquier cuerpo.
//! Se muestrean a 30 fotogramas por segundo y el último es igual al primero (bucle sin salto).

use super::cuerpo::*;
use super::sdf::{cross, norm, V3};

pub type Q = [f64; 4];

pub fn q_eje(eje: V3, grados: f64) -> Q {
    let e = norm(eje);
    let a = grados.to_radians() * 0.5;
    let s = a.sin();
    [e[0] * s, e[1] * s, e[2] * s, a.cos()]
}
/// a · b (primero b, luego a)
pub fn q_mul(a: Q, b: Q) -> Q {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}
pub const Q_ID: Q = [0.0, 0.0, 0.0, 1.0];

const X: V3 = [1.0, 0.0, 0.0];
const Y: V3 = [0.0, 1.0, 0.0];
const Z: V3 = [0.0, 0.0, 1.0];

pub struct Clip {
    pub nombre: &'static str,
    pub duracion: f64,
    /// se repite (quieto, caminar, correr, sentarse, saludar) o se hace una vez (atacar, lanzar_hechizo, golpeado, morir)
    pub bucle: bool,
    /// por fotograma: rotación local de cada hueso
    pub rot: Vec<Vec<Q>>,
    /// por fotograma: posición local de Hips
    pub hips: Vec<V3>,
}

/// Una pose: giros por hueso (se componen en orden) y desplazamiento de la cadera.
struct Pose {
    q: Vec<Q>,
    hips: V3,
}

impl Pose {
    fn nueva(e: &Esqueleto) -> Pose {
        Pose {
            q: vec![Q_ID; HUESOS.len()],
            hips: e.pos[HIPS],
        }
    }
    /// añade un giro (en el marco del padre) después de los que ya tiene
    fn gira(&mut self, h: usize, eje: V3, grados: f64) {
        if grados.abs() > 1e-6 {
            self.q[h] = q_mul(q_eje(eje, grados), self.q[h]);
        }
    }
}

/// Ejes de flexión a partir de la pose de reposo.
struct Ejes {
    /// codo: el antebrazo va hacia delante
    codo: [V3; 2],
    /// dedos: hacia la palma
    dedo: [V3; 2],
}

fn ejes(e: &Esqueleto) -> Ejes {
    let mut codo = [[0.0; 3]; 2];
    let mut dedo = [[0.0; 3]; 2];
    for l in 0..2 {
        codo[l] = cross(e.dir_brazo[l], Z);
        dedo[l] = cross(e.dir_brazo[l], e.palma[l]);
    }
    Ejes { codo, dedo }
}

/// Brazos bajados junto al cuerpo y manos relajadas (la base de todas las animaciones).
fn base(e: &Esqueleto, x: &Ejes, p: &mut Pose, bajar: f64) {
    for l in 0..2 {
        let s = signo(l);
        p.gira(BRAZO[l], Z, -s * bajar);
        p.gira(ANTEBRAZO[l], x.codo[l], 8.0);
        let d0 = DEDOS[l];
        for dedo in 1..5 {
            for k in 0..3 {
                p.gira(
                    d0 + dedo * 3 + k,
                    x.dedo[l],
                    [16.0, 22.0, 14.0][k] + dedo as f64 * 2.0,
                );
            }
        }
        p.gira(d0, x.dedo[l], 8.0);
        p.gira(d0 + 1, x.dedo[l], 10.0);
    }
    let _ = e;
}

fn muestrear(
    nombre: &'static str,
    duracion: f64,
    e: &Esqueleto,
    f: impl Fn(f64, &mut Pose),
) -> Clip {
    let n = (duracion * 30.0).round().max(2.0) as usize;
    let mut rot = Vec::with_capacity(n + 1);
    let mut hips = Vec::with_capacity(n + 1);
    for i in 0..=n {
        let t = (i % n) as f64 / n as f64; // el último = el primero
        let mut p = Pose::nueva(e);
        f(t, &mut p);
        rot.push(p.q);
        hips.push(p.hips);
    }
    Clip {
        nombre,
        duracion,
        bucle: true,
        rot,
        hips,
    }
}

/// Como [`muestrear`] pero de una vez: `t` va de 0 a 1 incluido y el último fotograma es la pose final (morir termina en el suelo).
fn una_vez(nombre: &'static str, duracion: f64, e: &Esqueleto, f: impl Fn(f64, &mut Pose)) -> Clip {
    let n = (duracion * 30.0).round().max(2.0) as usize;
    let mut rot = Vec::with_capacity(n + 1);
    let mut hips = Vec::with_capacity(n + 1);
    for i in 0..=n {
        let mut p = Pose::nueva(e);
        f(i as f64 / n as f64, &mut p);
        rot.push(p.q);
        hips.push(p.hips);
    }
    Clip {
        nombre,
        duracion,
        bucle: false,
        rot,
        hips,
    }
}

/// Curva suave de 0 a 1 entre `a` y `b` (0 antes, 1 después).
fn suave(t: f64, a: f64, b: f64) -> f64 {
    let x = ((t - a) / (b - a)).clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// Sube y baja: 0 en `a`, 1 en `pico`, 0 en `b`.
fn campana(t: f64, a: f64, pico: f64, b: f64) -> f64 {
    if t <= pico {
        suave(t, a, pico)
    } else {
        1.0 - suave(t, pico, b)
    }
}

pub fn clips(e: &Esqueleto) -> Vec<Clip> {
    let x = ejes(e);
    let u = e.altura;
    let tau = std::f64::consts::TAU;
    let mut v = Vec::new();

    v.push(muestrear("quieto", 3.0, e, |t, p| {
        let w = (t * tau).sin();
        base(e, &x, p, 32.0 + 1.5 * w);
        p.gira(CHEST, X, -1.2 * (t * tau * 2.0).sin()); // respira
        p.gira(UPPER_CHEST, X, -0.8 * (t * tau * 2.0).sin());
        p.gira(HIPS, Z, 1.2 * w);
        p.gira(SPINE, Z, -w);
        p.gira(NECK, Y, 4.0 * (t * tau + 1.0).sin());
        p.gira(HEAD, X, 1.5 * (t * tau * 2.0 + 0.5).sin());
        p.hips[0] += 0.006 * u * w;
        for l in 0..2 {
            p.gira(MUSLO[l], Z, signo(l) * (1.5 - 1.2 * w * signo(l)));
            p.gira(PIERNA[l], X, 2.0 + 2.0 * (w * signo(l)).max(0.0));
        }
    }));

    // caminar: un ciclo = dos pasos
    v.push(muestrear("caminar", 1.1, e, |t, p| {
        let fi = t * tau;
        base(e, &x, p, 34.0);
        for l in 0..2 {
            let f = fi + l as f64 * std::f64::consts::PI;
            let muslo = 24.0 * f.sin(); // + = hacia delante
            let rodilla = 6.0 + 52.0 * (f + 0.35).cos().max(0.0).powf(1.6);
            p.gira(MUSLO[l], X, -muslo);
            p.gira(PIERNA[l], X, rodilla);
            p.gira(PIE[l], X, -0.35 * rodilla + 0.25 * muslo - 4.0);
            p.gira(PUNTA[l], X, 12.0 * (f + 1.2).sin().max(0.0));
            // brazos al revés que las piernas
            let brazo = -16.0 * f.sin();
            p.gira(BRAZO[l], X, -brazo);
            p.gira(ANTEBRAZO[l], x.codo[l], 10.0 + 14.0 * brazo.max(0.0) / 16.0);
        }
        p.gira(HIPS, Y, 5.0 * fi.sin());
        p.gira(SPINE, Y, -4.0 * fi.sin());
        p.gira(UPPER_CHEST, Y, -4.0 * fi.sin());
        p.gira(HIPS, Z, 2.5 * fi.cos());
        p.gira(SPINE, X, 3.0);
        p.gira(HEAD, Y, 2.0 * fi.sin());
        p.hips[1] += 0.012 * u * (2.0 * fi).cos() - 0.01 * u;
        p.hips[0] += 0.008 * u * fi.cos();
    }));

    v.push(muestrear("correr", 0.7, e, |t, p| {
        let fi = t * tau;
        base(e, &x, p, 30.0);
        for l in 0..2 {
            let f = fi + l as f64 * std::f64::consts::PI;
            let muslo = 38.0 * f.sin() + 8.0;
            let rodilla = 20.0 + 85.0 * (f + 0.5).cos().max(0.0).powf(1.3);
            p.gira(MUSLO[l], X, -muslo);
            p.gira(PIERNA[l], X, rodilla);
            p.gira(PIE[l], X, -0.3 * rodilla + 0.3 * muslo);
            let brazo = -32.0 * f.sin();
            p.gira(BRAZO[l], X, -brazo);
            p.gira(ANTEBRAZO[l], x.codo[l], 78.0 + 10.0 * f.sin());
        }
        p.gira(SPINE, X, 9.0);
        p.gira(HIPS, Y, 7.0 * fi.sin());
        p.gira(UPPER_CHEST, Y, -9.0 * fi.sin());
        p.gira(HEAD, X, -6.0);
        p.hips[1] += 0.028 * u * (2.0 * fi).cos() - 0.03 * u;
    }));

    // sentado (en una silla de la altura de la rodilla), respirando
    let baja = e.pos[MUSLO[0]][1] - e.pos[PIERNA[0]][1] - 0.02 * u;
    v.push(muestrear("sentarse", 3.0, e, |t, p| {
        let w = (t * tau).sin();
        base(e, &x, p, 30.0);
        p.hips[1] -= baja;
        p.hips[2] -= 0.02 * u;
        p.gira(HIPS, X, -4.0);
        p.gira(SPINE, X, 2.0 - 1.0 * (t * tau * 2.0).sin());
        p.gira(CHEST, X, -(t * tau * 2.0).sin());
        p.gira(NECK, Y, 6.0 * w);
        for l in 0..2 {
            let s = signo(l);
            p.gira(MUSLO[l], X, -88.0);
            p.gira(MUSLO[l], Y, -s * 6.0);
            p.gira(PIERNA[l], X, 90.0);
            p.gira(PIE[l], X, -2.0);
            // manos sobre los muslos
            p.gira(BRAZO[l], X, -18.0);
            p.gira(ANTEBRAZO[l], x.codo[l], 22.0);
        }
    }));

    v.push(muestrear("saludar", 2.0, e, |t, p| {
        let fi = t * tau;
        base(e, &x, p, 32.0);
        let w = (t * tau).sin();
        // el brazo derecho arriba, la mano de lado a lado
        let r = 1;
        p.gira(BRAZO[r], Z, -32.0); // deshace el bajar del brazo derecho (+32)
        p.gira(BRAZO[r], Z, -108.0);
        p.gira(BRAZO[r], X, -12.0);
        p.gira(ANTEBRAZO[r], Z, -38.0 + 22.0 * (fi * 2.0).sin());
        p.gira(MANO[r], Z, 10.0 * (fi * 2.0).sin());
        p.gira(UPPER_CHEST, Z, 2.5);
        p.gira(HEAD, Z, -3.0 + 1.5 * w);
        p.gira(HEAD, Y, -5.0);
        p.gira(HIPS, Z, 1.0 * w);
        for &h in &PIERNA {
            p.gira(h, X, 2.5);
        }
    }));

    // atacar: golpe con el brazo derecho (carga atrás, golpea hacia delante y vuelve), con el torso acompañando
    v.push(una_vez("atacar", 1.0, e, |t, p| {
        base(e, &x, p, 32.0);
        let carga = campana(t, 0.0, 0.3, 0.45);
        let golpe = campana(t, 0.3, 0.48, 0.95);
        let r = 1;
        p.gira(BRAZO[r], X, 40.0 * carga - 85.0 * golpe);
        p.gira(BRAZO[r], Z, -20.0 * golpe);
        p.gira(ANTEBRAZO[r], x.codo[r], 70.0 * carga - 50.0 * golpe);
        p.gira(BRAZO[0], X, -25.0 * golpe);
        p.gira(UPPER_CHEST, Y, 18.0 * carga - 22.0 * golpe);
        p.gira(SPINE, X, 8.0 * golpe);
        p.gira(HIPS, Y, 6.0 * carga - 8.0 * golpe);
        for l in 0..2 {
            p.gira(MUSLO[l], X, -12.0 * golpe * if l == 0 { 1.0 } else { -0.3 });
            p.gira(PIERNA[l], X, 14.0 * golpe);
        }
        p.hips[1] -= 0.02 * u * golpe;
    }));

    // lanzar un hechizo: junta las manos delante, las lleva atrás y las empuja hacia delante con las palmas abiertas
    v.push(una_vez("lanzar_hechizo", 1.4, e, |t, p| {
        base(e, &x, p, 30.0);
        let junta = campana(t, 0.0, 0.35, 0.55);
        let empuja = campana(t, 0.45, 0.62, 1.0);
        for l in 0..2 {
            let s = signo(l);
            p.gira(BRAZO[l], Z, s * 30.0 * (junta + empuja)); // deshace parte del bajar
            p.gira(BRAZO[l], X, -55.0 * junta - 80.0 * empuja);
            p.gira(BRAZO[l], Y, -s * 25.0 * junta);
            p.gira(ANTEBRAZO[l], x.codo[l], 70.0 * junta - 60.0 * empuja);
            p.gira(MANO[l], x.dedo[l], -30.0 * empuja);
        }
        p.gira(SPINE, X, -6.0 * junta + 10.0 * empuja);
        p.gira(HEAD, X, -4.0 * junta + 6.0 * empuja);
        p.gira(MUSLO[0], X, -10.0 * empuja);
        p.gira(PIERNA[0], X, 12.0 * empuja);
        p.gira(PIERNA[1], X, 8.0 * empuja);
        p.hips[1] -= 0.015 * u * empuja;
        p.hips[2] += 0.02 * u * empuja;
    }));

    // golpeado: el torso y la cabeza se van atrás de golpe, los brazos se abren, y vuelve a la pose de quieto
    v.push(una_vez("golpeado", 0.6, e, |t, p| {
        base(e, &x, p, 32.0);
        let k = campana(t, 0.0, 0.18, 1.0);
        p.gira(SPINE, X, -10.0 * k);
        p.gira(CHEST, X, -8.0 * k);
        p.gira(HEAD, X, -14.0 * k);
        p.gira(HEAD, Z, 6.0 * k);
        for l in 0..2 {
            let s = signo(l);
            p.gira(BRAZO[l], Z, s * 18.0 * k);
            p.gira(ANTEBRAZO[l], x.codo[l], 25.0 * k);
            p.gira(PIERNA[l], X, 10.0 * k);
        }
        p.hips[2] -= 0.04 * u * k;
        p.hips[1] -= 0.015 * u * k;
    }));

    // morir: se le doblan las rodillas y cae de espaldas; termina tumbado boca arriba (cadera a la altura del grosor del cuerpo)
    let alto = e.pos[HIPS][1];
    let suelo = 0.11 * u;
    v.push(una_vez("morir", 1.8, e, |t, p| {
        base(e, &x, p, 30.0);
        let dobla = suave(t, 0.0, 0.35);
        let cae = suave(t, 0.25, 0.8);
        let rebote = campana(t, 0.8, 0.86, 0.95);
        p.gira(HIPS, X, -88.0 * cae);
        p.gira(SPINE, X, 10.0 * dobla * (1.0 - cae));
        p.gira(HEAD, X, -18.0 * cae + 6.0 * rebote);
        for l in 0..2 {
            let s = signo(l);
            p.gira(MUSLO[l], X, -40.0 * dobla * (1.0 - cae) - 8.0 * cae);
            p.gira(PIERNA[l], X, 70.0 * dobla * (1.0 - cae) + 6.0 * cae);
            p.gira(BRAZO[l], Z, s * (20.0 * dobla + 45.0 * cae));
            p.gira(ANTEBRAZO[l], x.codo[l], 20.0 * cae);
        }
        p.hips[1] = alto - (alto - suelo) * (0.18 * dobla * (1.0 - cae) + cae) + 0.01 * u * rebote;
        p.hips[2] -= 0.12 * u * cae;
    }));
    v
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn cuaterniones() {
        let a = q_eje(Z, 90.0);
        let b = q_mul(a, a);
        assert!((b[2] - 1.0).abs() < 1e-9 && b[3].abs() < 1e-9); // 180°
        assert!((q_mul(Q_ID, a)[2] - a[2]).abs() < 1e-12);
    }
}
