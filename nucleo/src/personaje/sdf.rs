//! Formas implícitas (funciones de distancia con signo) del cuerpo, la ropa y los accesorios: elipsoides, conos redondeados, cajas
//! redondeadas y toros, unidos con mínimo suave. Cada forma lleva el hueso al que pertenece (para los pesos de la piel).

pub type V3 = [f64; 3];

pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn mul(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn len(a: V3) -> f64 {
    dot(a, a).sqrt()
}
pub fn norm(a: V3) -> V3 {
    let l = len(a);
    if l < 1e-12 {
        [0.0, 1.0, 0.0]
    } else {
        mul(a, 1.0 / l)
    }
}
pub fn lerp(a: V3, b: V3, t: f64) -> V3 {
    add(a, mul(sub(b, a), t))
}

/// Mínimo suave (polinómico): une dos formas con un redondeo de tamaño `k`.
pub fn smin(a: f64, b: f64, k: f64) -> f64 {
    if k <= 0.0 {
        return a.min(b);
    }
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}
pub fn smax(a: f64, b: f64, k: f64) -> f64 {
    -smin(-a, -b, k)
}

/// Base ortonormal (columnas = ejes locales x, y, z en el mundo).
#[derive(Debug, Clone, Copy)]
pub struct Base(pub [V3; 3]);

impl Base {
    pub const ID: Base = Base([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]);
    /// Base con el eje y a lo largo de `y` y el x lo más parecido a `x`.
    pub fn de(y: V3, x: V3) -> Base {
        let y = norm(y);
        let z = norm(cross(x, y));
        let x = cross(y, z);
        Base([x, y, z])
    }
    pub fn local(&self, v: V3) -> V3 {
        [dot(v, self.0[0]), dot(v, self.0[1]), dot(v, self.0[2])]
    }
}

#[derive(Debug, Clone, Copy)]
pub enum Tipo {
    /// centro, radios en la base
    Elipsoide { c: V3, r: V3, b: Base },
    /// cono redondeado entre a y b (radios ra, rb)
    Cono { a: V3, b: V3, ra: f64, rb: f64 },
    /// caja redondeada: centro, medias medidas, redondeo
    Caja { c: V3, m: V3, r: f64, b: Base },
    /// toro: centro, radio mayor, radio del tubo; plano perpendicular al eje y de la base
    Toro { c: V3, ra: f64, rb: f64, b: Base },
}

#[derive(Debug, Clone, Copy)]
pub struct Prim {
    pub t: Tipo,
    /// hueso (índice en el esqueleto)
    pub hueso: usize,
    /// redondeo de la unión con lo anterior
    pub k: f64,
    /// resta en vez de unir
    pub resta: bool,
    /// caja que la contiene (para saltarla si está lejos)
    pub min: V3,
    pub max: V3,
}

fn elipsoide(p: V3, r: V3) -> f64 {
    let k0 = len([p[0] / r[0], p[1] / r[1], p[2] / r[2]]);
    let k1 = len([
        p[0] / (r[0] * r[0]),
        p[1] / (r[1] * r[1]),
        p[2] / (r[2] * r[2]),
    ]);
    if k1 < 1e-12 {
        -r[0].min(r[1]).min(r[2])
    } else {
        k0 * (k0 - 1.0) / k1
    }
}

fn cono(p: V3, a: V3, b: V3, r1: f64, r2: f64) -> f64 {
    let ba = sub(b, a);
    let l2 = dot(ba, ba);
    if l2 < 1e-12 {
        return len(sub(p, a)) - r1.max(r2);
    }
    let rr = r1 - r2;
    let a2 = l2 - rr * rr;
    let il2 = 1.0 / l2;
    let pa = sub(p, a);
    let y = dot(pa, ba);
    let z = y - l2;
    let w = sub(mul(pa, l2), mul(ba, y));
    let x2 = dot(w, w);
    let y2 = y * y * l2;
    let z2 = z * z * l2;
    let k = rr.signum() * rr * rr * x2;
    if z.signum() * a2 * z2 > k {
        return (x2 + z2).sqrt() * il2 - r2;
    }
    if y.signum() * a2 * y2 < k {
        return (x2 + y2).sqrt() * il2 - r1;
    }
    ((x2 * a2 * il2).sqrt() + y * rr) * il2 - r1
}

fn caja(p: V3, m: V3, r: f64) -> f64 {
    let q = [
        p[0].abs() - m[0] + r,
        p[1].abs() - m[1] + r,
        p[2].abs() - m[2] + r,
    ];
    len([q[0].max(0.0), q[1].max(0.0), q[2].max(0.0)]) + q[0].max(q[1]).max(q[2]).min(0.0) - r
}

impl Prim {
    pub fn nueva(t: Tipo, hueso: usize, k: f64) -> Prim {
        let (min, max) = match t {
            Tipo::Elipsoide { c, r, .. } => {
                let m = r[0].max(r[1]).max(r[2]);
                (sub(c, [m; 3]), add(c, [m; 3]))
            }
            Tipo::Cono { a, b, ra, rb } => {
                let m = ra.max(rb);
                (
                    [a[0].min(b[0]) - m, a[1].min(b[1]) - m, a[2].min(b[2]) - m],
                    [a[0].max(b[0]) + m, a[1].max(b[1]) + m, a[2].max(b[2]) + m],
                )
            }
            Tipo::Caja { c, m, .. } => {
                let e = len(m);
                (sub(c, [e; 3]), add(c, [e; 3]))
            }
            Tipo::Toro { c, ra, rb, .. } => (sub(c, [ra + rb; 3]), add(c, [ra + rb; 3])),
        };
        Prim {
            t,
            hueso,
            k,
            resta: false,
            min,
            max,
        }
    }
    pub fn resta(mut self) -> Prim {
        self.resta = true;
        self
    }
    pub fn d(&self, p: V3) -> f64 {
        match self.t {
            Tipo::Elipsoide { c, r, b } => elipsoide(b.local(sub(p, c)), r),
            Tipo::Cono { a, b, ra, rb } => cono(p, a, b, ra, rb),
            Tipo::Caja { c, m, r, b } => caja(b.local(sub(p, c)), m, r),
            Tipo::Toro { c, ra, rb, b } => {
                let q = b.local(sub(p, c));
                let xz = (q[0] * q[0] + q[2] * q[2]).sqrt() - ra;
                (xz * xz + q[1] * q[1]).sqrt() - rb
            }
        }
    }
    /// distancia a la caja que la contiene (cota inferior de `d`)
    pub fn cota(&self, p: V3) -> f64 {
        let mut s = 0.0;
        for i in 0..3 {
            let e = (self.min[i] - p[i]).max(p[i] - self.max[i]).max(0.0);
            s += e * e;
        }
        s.sqrt()
    }
}

/// Unión suave de formas en orden (las restas quitan de lo que ya hay).
#[derive(Debug, Clone, Default)]
pub struct Forma {
    pub prims: Vec<Prim>,
}

impl Forma {
    pub fn add(&mut self, p: Prim) {
        self.prims.push(p);
    }
    pub fn d(&self, p: V3) -> f64 {
        let mut d = 1e9;
        for f in &self.prims {
            if f.resta {
                if f.cota(p) > f.k {
                    continue;
                }
                d = smax(d, -f.d(p), f.k);
            } else {
                if f.cota(p) > d + f.k {
                    continue;
                }
                d = smin(d, f.d(p), f.k);
            }
        }
        d
    }
    /// caja de todo (sin las restas)
    pub fn caja(&self) -> (V3, V3) {
        let mut mn: V3 = [1e9; 3];
        let mut mx: V3 = [-1e9; 3];
        for f in self.prims.iter().filter(|f| !f.resta) {
            for i in 0..3 {
                mn[i] = mn[i].min(f.min[i]);
                mx[i] = mx[i].max(f.max[i]);
            }
        }
        (mn, mx)
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn distancias_basicas() {
        let e = Prim::nueva(
            Tipo::Elipsoide {
                c: [0.0; 3],
                r: [1.0, 2.0, 1.0],
                b: Base::ID,
            },
            0,
            0.0,
        );
        assert!((e.d([0.0, 3.0, 0.0]) - 1.0).abs() < 0.05);
        assert!(e.d([0.0; 3]) < 0.0);
        let c = Prim::nueva(
            Tipo::Cono {
                a: [0.0; 3],
                b: [0.0, 1.0, 0.0],
                ra: 0.2,
                rb: 0.1,
            },
            0,
            0.0,
        );
        assert!((c.d([0.5, 0.0, 0.0]) - 0.3).abs() < 1e-6);
        assert!((c.d([0.0, 1.5, 0.0]) - 0.4).abs() < 1e-6);
        let mut f = Forma::default();
        f.add(e);
        f.add(Prim::nueva(
            Tipo::Caja {
                c: [3.0, 0.0, 0.0],
                m: [0.5; 3],
                r: 0.1,
                b: Base::ID,
            },
            0,
            0.1,
        ));
        assert!(
            f.d([3.0, 0.0, 0.0]) < 0.0 && f.d([0.0, 0.0, 0.0]) < 0.0 && f.d([1.8, 0.0, 0.0]) > 0.0
        );
        assert!(f.d([3.0, 0.0, 0.0]) >= f.prims[1].cota([3.0, 0.0, 0.0]) - 1.0);
    }
}
