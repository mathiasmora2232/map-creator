//! Matrices 4×4 en columnas (como glTF: `m[col * 4 + fila]`) y colores.

pub type M4 = [f64; 16];

pub const IDENTIDAD: M4 = [
    1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
];

/// `a · b` (primero se aplica `b`).
pub fn mul(a: &M4, b: &M4) -> M4 {
    let mut r = [0.0; 16];
    for c in 0..4 {
        for f in 0..4 {
            r[c * 4 + f] = (0..4).map(|k| a[k * 4 + f] * b[c * 4 + k]).sum();
        }
    }
    r
}

/// Inversa de una matriz afín (rotación, escala y traslación; sin proyección). Si no tiene inversa, la identidad.
pub fn inversa_afin(m: &M4) -> M4 {
    let a = |f: usize, c: usize| m[c * 4 + f];
    let det = a(0, 0) * (a(1, 1) * a(2, 2) - a(2, 1) * a(1, 2))
        - a(0, 1) * (a(1, 0) * a(2, 2) - a(1, 2) * a(2, 0))
        + a(0, 2) * (a(1, 0) * a(2, 1) - a(1, 1) * a(2, 0));
    if det.abs() < 1e-15 {
        return IDENTIDAD;
    }
    let i = 1.0 / det;
    let mut r = [0.0; 16];
    let mut put = |f: usize, c: usize, v: f64| r[c * 4 + f] = v;
    put(0, 0, (a(1, 1) * a(2, 2) - a(2, 1) * a(1, 2)) * i);
    put(0, 1, (a(0, 2) * a(2, 1) - a(0, 1) * a(2, 2)) * i);
    put(0, 2, (a(0, 1) * a(1, 2) - a(0, 2) * a(1, 1)) * i);
    put(1, 0, (a(1, 2) * a(2, 0) - a(1, 0) * a(2, 2)) * i);
    put(1, 1, (a(0, 0) * a(2, 2) - a(0, 2) * a(2, 0)) * i);
    put(1, 2, (a(1, 0) * a(0, 2) - a(0, 0) * a(1, 2)) * i);
    put(2, 0, (a(1, 0) * a(2, 1) - a(2, 0) * a(1, 1)) * i);
    put(2, 1, (a(2, 0) * a(0, 1) - a(0, 0) * a(2, 1)) * i);
    put(2, 2, (a(0, 0) * a(1, 1) - a(1, 0) * a(0, 1)) * i);
    put(3, 3, 1.0);
    let t = [m[12], m[13], m[14]];
    for f in 0..3 {
        r[12 + f] = -(r[f] * t[0] + r[4 + f] * t[1] + r[8 + f] * t[2]);
    }
    r
}

/// Matriz de traslación · rotación (cuaternión x, y, z, w) · escala.
pub fn trs(t: [f64; 3], q: [f64; 4], s: [f64; 3]) -> M4 {
    let n = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    let [x, y, z, w] = if n > 1e-12 {
        [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
    } else {
        [0., 0., 0., 1.]
    };
    let (xx, yy, zz, xy, xz, yz, wx, wy, wz) = (
        x * x,
        y * y,
        z * z,
        x * y,
        x * z,
        y * z,
        w * x,
        w * y,
        w * z,
    );
    [
        (1. - 2. * (yy + zz)) * s[0],
        2. * (xy + wz) * s[0],
        2. * (xz - wy) * s[0],
        0.,
        2. * (xy - wz) * s[1],
        (1. - 2. * (xx + zz)) * s[1],
        2. * (yz + wx) * s[1],
        0.,
        2. * (xz + wy) * s[2],
        2. * (yz - wx) * s[2],
        (1. - 2. * (xx + yy)) * s[2],
        0.,
        t[0],
        t[1],
        t[2],
        1.,
    ]
}

/// Aplica la matriz a un punto.
pub fn punto(m: &M4, p: [f64; 3]) -> [f64; 3] {
    [
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ]
}

/// Matriz para normales (inversa traspuesta de la parte 3×3), en filas: `n' = N · n`. Si no se puede invertir, la identidad.
pub fn normales(m: &M4) -> [[f64; 3]; 3] {
    let a = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]];
    let det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
        - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
        + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
    if det.abs() < 1e-18 {
        return [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]];
    }
    // cofactores / det = (inversa)ᵀ
    let c = |i: usize, j: usize| {
        let (i1, i2) = ((i + 1) % 3, (i + 2) % 3);
        let (j1, j2) = ((j + 1) % 3, (j + 2) % 3);
        (a[i1][j1] * a[i2][j2] - a[i1][j2] * a[i2][j1]) / det
    };
    [
        [c(0, 0), c(0, 1), c(0, 2)],
        [c(1, 0), c(1, 1), c(1, 2)],
        [c(2, 0), c(2, 1), c(2, 2)],
    ]
}

/// Aplica la matriz de normales y normaliza.
pub fn normal(n: &[[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    let r = [
        n[0][0] * v[0] + n[0][1] * v[1] + n[0][2] * v[2],
        n[1][0] * v[0] + n[1][1] * v[1] + n[1][2] * v[2],
        n[2][0] * v[0] + n[2][1] * v[1] + n[2][2] * v[2],
    ];
    let l = (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]).sqrt();
    if l > 1e-12 {
        [r[0] / l, r[1] / l, r[2] / l]
    } else {
        [0., 1., 0.]
    }
}

/// Descompone en traslación, rotación (grados, orden XYZ de FBX: primero X, luego Y, luego Z) y escala.
pub fn descomponer(m: &M4) -> ([f64; 3], [f64; 3], [f64; 3]) {
    let t = [m[12], m[13], m[14]];
    let largo = |c: usize| {
        (m[c * 4] * m[c * 4] + m[c * 4 + 1] * m[c * 4 + 1] + m[c * 4 + 2] * m[c * 4 + 2]).sqrt()
    };
    let mut s = [largo(0), largo(1), largo(2)];
    let det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2])
        + m[8] * (m[1] * m[6] - m[5] * m[2]);
    if det < 0.0 {
        s[0] = -s[0];
    }
    // r[f][c] = rotación pura
    let r = |f: usize, c: usize| {
        if s[c].abs() > 1e-12 {
            m[c * 4 + f] / s[c]
        } else if f == c {
            1.0
        } else {
            0.0
        }
    };
    // R = Rz · Ry · Rx  ⇒  r20 = −sen(y)
    let sy = (-r(2, 0)).clamp(-1.0, 1.0);
    let y = sy.asin();
    let (x, z) = if sy.abs() < 0.999_999 {
        (r(2, 1).atan2(r(2, 2)), r(1, 0).atan2(r(0, 0)))
    } else {
        ((-r(1, 2)).atan2(r(1, 1)), 0.0)
    };
    (t, [x.to_degrees(), y.to_degrees(), z.to_degrees()], s)
}

/// Rotación de Euler XYZ (grados) → matriz (para las pruebas y para leer FBX).
pub fn de_euler(t: [f64; 3], e: [f64; 3], s: [f64; 3]) -> M4 {
    let (x, y, z) = (e[0].to_radians(), e[1].to_radians(), e[2].to_radians());
    let rx: M4 = [
        1.,
        0.,
        0.,
        0.,
        0.,
        x.cos(),
        x.sin(),
        0.,
        0.,
        -x.sin(),
        x.cos(),
        0.,
        0.,
        0.,
        0.,
        1.,
    ];
    let ry: M4 = [
        y.cos(),
        0.,
        -y.sin(),
        0.,
        0.,
        1.,
        0.,
        0.,
        y.sin(),
        0.,
        y.cos(),
        0.,
        0.,
        0.,
        0.,
        1.,
    ];
    let rz: M4 = [
        z.cos(),
        z.sin(),
        0.,
        0.,
        -z.sin(),
        z.cos(),
        0.,
        0.,
        0.,
        0.,
        1.,
        0.,
        0.,
        0.,
        0.,
        1.,
    ];
    let mut m = mul(&rz, &mul(&ry, &rx));
    for c in 0..3 {
        for f in 0..3 {
            m[c * 4 + f] *= s[c];
        }
    }
    m[12] = t[0];
    m[13] = t[1];
    m[14] = t[2];
    m
}

/// Color lineal (glTF) → sRGB (lo que esperan FBX, OBJ y los materiales de Unity).
pub fn a_srgb(c: f64) -> f64 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.003_130_8 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn cerca(a: &M4, b: &M4) -> bool {
        a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-9)
    }

    #[test]
    fn descomponer_y_volver_a_componer() {
        let q = [0.2, -0.4, 0.1, 0.8];
        let m = trs([1., 2., 3.], q, [2., 0.5, 1.5]);
        let (t, e, s) = descomponer(&m);
        assert!(cerca(&de_euler(t, e, s), &m), "{e:?} {s:?}");
        // espejo
        let m = trs([0., 0., 0.], [0., 0.3, 0., 0.95], [-1., 1., 1.]);
        let (t, e, s) = descomponer(&m);
        assert!(cerca(&de_euler(t, e, s), &m));
    }

    #[test]
    fn normales_con_escala_no_uniforme() {
        let m = trs([5., 0., 0.], [0., 0., 0., 1.], [2., 1., 1.]);
        let n = normal(&normales(&m), [1., 1., 0.]);
        assert!((n[0] - 0.4472).abs() < 1e-3 && (n[1] - 0.8944).abs() < 1e-3);
        assert!((punto(&m, [1., 1., 1.])[0] - 7.0).abs() < 1e-12);
    }

    #[test]
    fn srgb() {
        assert!((a_srgb(0.0)).abs() < 1e-12 && (a_srgb(1.0) - 1.0).abs() < 1e-12);
        assert!((a_srgb(0.214_041) - 0.5).abs() < 1e-3);
    }
}
