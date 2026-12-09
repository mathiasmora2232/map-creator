//! De una forma implícita a una malla de triángulos («surface nets»): una rejilla de paso `h`, un vértice por celda que corta la
//! superficie y un cuadrado por arista cortada. Para no evaluar millones de puntos lejos de la superficie, primero se mira una
//! rejilla 4 veces más gruesa y solo se calcula de verdad cerca del borde. Normales suaves del gradiente de la forma.

use super::sdf::{add, cross, dot, norm, sub, V3};

#[derive(Debug, Clone, Default)]
pub struct Malla {
    pub pos: Vec<V3>,
    pub nor: Vec<V3>,
    pub tri: Vec<[u32; 3]>,
}

impl Malla {
    /// Quita los triángulos con algún vértice que cumpla `fuera` y los vértices que quedan sueltos.
    pub fn quitar(&mut self, fuera: impl Fn(V3) -> bool) {
        let quitar: Vec<bool> = self.pos.iter().map(|p| fuera(*p)).collect();
        self.tri.retain(|t| !t.iter().all(|&i| quitar[i as usize]));
        self.compactar();
    }
    /// Añade otra malla.
    pub fn juntar(&mut self, o: Malla) {
        let base = self.pos.len() as u32;
        self.pos.extend(o.pos);
        self.nor.extend(o.nor);
        self.tri.extend(
            o.tri
                .iter()
                .map(|t| [t[0] + base, t[1] + base, t[2] + base]),
        );
    }
    pub fn compactar(&mut self) {
        let mut nuevo = vec![u32::MAX; self.pos.len()];
        let mut pos = Vec::new();
        let mut nor = Vec::new();
        for t in &mut self.tri {
            for i in t.iter_mut() {
                let v = *i as usize;
                if nuevo[v] == u32::MAX {
                    nuevo[v] = pos.len() as u32;
                    pos.push(self.pos[v]);
                    nor.push(self.nor[v]);
                }
                *i = nuevo[v];
            }
        }
        self.pos = pos;
        self.nor = nor;
    }
}

/// Gradiente normalizado (diferencias centrales).
pub fn normal(f: &dyn Fn(V3) -> f64, p: V3, e: f64) -> V3 {
    let dx = f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]);
    let dy = f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]);
    let dz = f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e]);
    norm([dx, dy, dz])
}

/// Superficie `f = 0` dentro de la caja [mn, mx] con celdas de `h`. Como mucho ~2 millones de puntos (si no, sube `h`).
pub fn poligonizar(f: &dyn Fn(V3) -> f64, mn: V3, mx: V3, h: f64) -> Malla {
    let mut h = h.max(0.002);
    let pad = 2.0 * h;
    let mn = sub(mn, [pad; 3]);
    let mx = add(mx, [pad; 3]);
    let mut dims = [0usize; 3];
    loop {
        for i in 0..3 {
            dims[i] = (((mx[i] - mn[i]) / h).ceil() as usize + 1).max(2);
        }
        if dims[0] * dims[1] * dims[2] <= 2_200_000 {
            break;
        }
        h *= 1.15;
    }
    let [nx, ny, nz] = dims;
    let id = |i: usize, j: usize, k: usize| (k * ny + j) * nx + i;
    let punto = |i: usize, j: usize, k: usize| {
        [
            mn[0] + i as f64 * h,
            mn[1] + j as f64 * h,
            mn[2] + k as f64 * h,
        ]
    };

    // rejilla gruesa (paso 4h)
    let g = 4;
    let gd = [nx.div_ceil(g) + 1, ny.div_ceil(g) + 1, nz.div_ceil(g) + 1];
    let gid = |i: usize, j: usize, k: usize| (k * gd[1] + j) * gd[0] + i;
    let mut gruesa = vec![0f32; gd[0] * gd[1] * gd[2]];
    for k in 0..gd[2] {
        for j in 0..gd[1] {
            for i in 0..gd[0] {
                gruesa[gid(i, j, k)] = f(punto(i * g, j * g, k * g)) as f32;
            }
        }
    }
    let hg = (g as f64 * h) as f32;
    let mut val = vec![0f32; nx * ny * nz];
    for k in 0..nz {
        let (k0, tk) = (k / g, (k % g) as f32 / g as f32);
        for j in 0..ny {
            let (j0, tj) = (j / g, (j % g) as f32 / g as f32);
            for i in 0..nx {
                let (i0, ti) = (i / g, (i % g) as f32 / g as f32);
                let c = |a: usize, b: usize, d: usize| gruesa[gid(i0 + a, j0 + b, k0 + d)];
                let lx = |b: usize, d: usize| c(0, b, d) * (1.0 - ti) + c(1, b, d) * ti;
                let ly = |d: usize| lx(0, d) * (1.0 - tj) + lx(1, d) * tj;
                let v = ly(0) * (1.0 - tk) + ly(1) * tk;
                val[id(i, j, k)] = if v.abs() < hg * 1.9 {
                    f(punto(i, j, k)) as f32
                } else {
                    v
                };
            }
        }
    }

    // un vértice por celda cortada
    let mut celda = vec![u32::MAX; nx * ny * nz];
    let mut pos: Vec<V3> = Vec::new();
    const ARISTAS: [(usize, usize); 12] = [
        (0, 1),
        (2, 3),
        (4, 5),
        (6, 7),
        (0, 2),
        (1, 3),
        (4, 6),
        (5, 7),
        (0, 4),
        (1, 5),
        (2, 6),
        (3, 7),
    ];
    for k in 0..nz - 1 {
        for j in 0..ny - 1 {
            for i in 0..nx - 1 {
                let mut v = [0f32; 8];
                let mut dentro = 0;
                for (c, vc) in v.iter_mut().enumerate() {
                    *vc = val[id(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
                    if *vc < 0.0 {
                        dentro += 1;
                    }
                }
                if dentro == 0 || dentro == 8 {
                    continue;
                }
                let mut s = [0.0; 3];
                let mut n = 0.0;
                for &(a, b) in &ARISTAS {
                    if (v[a] < 0.0) == (v[b] < 0.0) {
                        continue;
                    }
                    let t = (v[a] / (v[a] - v[b])) as f64;
                    let pa = [(a & 1) as f64, ((a >> 1) & 1) as f64, ((a >> 2) & 1) as f64];
                    let pb = [(b & 1) as f64, ((b >> 1) & 1) as f64, ((b >> 2) & 1) as f64];
                    for e in 0..3 {
                        s[e] += pa[e] + (pb[e] - pa[e]) * t;
                    }
                    n += 1.0;
                }
                let q = punto(i, j, k);
                celda[id(i, j, k)] = pos.len() as u32;
                pos.push([
                    q[0] + s[0] / n * h,
                    q[1] + s[1] / n * h,
                    q[2] + s[2] / n * h,
                ]);
            }
        }
    }
    // un cuadrado por arista cortada (las 4 celdas que la rodean)
    let mut tri: Vec<[u32; 3]> = Vec::new();
    let mut cuad = |a: u32, b: u32, c: u32, d: u32, pos: &Vec<V3>| {
        if a == u32::MAX || b == u32::MAX || c == u32::MAX || d == u32::MAX {
            return;
        }
        // la diagonal más corta
        let l1 = dot(
            sub(pos[a as usize], pos[c as usize]),
            sub(pos[a as usize], pos[c as usize]),
        );
        let l2 = dot(
            sub(pos[b as usize], pos[d as usize]),
            sub(pos[b as usize], pos[d as usize]),
        );
        if l1 <= l2 {
            tri.push([a, b, c]);
            tri.push([a, c, d]);
        } else {
            tri.push([a, b, d]);
            tri.push([b, c, d]);
        }
    };
    for k in 1..nz - 1 {
        for j in 1..ny - 1 {
            for i in 1..nx - 1 {
                let v0 = val[id(i, j, k)] < 0.0;
                if i + 1 < nx && v0 != (val[id(i + 1, j, k)] < 0.0) {
                    cuad(
                        celda[id(i, j - 1, k - 1)],
                        celda[id(i, j, k - 1)],
                        celda[id(i, j, k)],
                        celda[id(i, j - 1, k)],
                        &pos,
                    );
                }
                if j + 1 < ny && v0 != (val[id(i, j + 1, k)] < 0.0) {
                    cuad(
                        celda[id(i - 1, j, k - 1)],
                        celda[id(i, j, k - 1)],
                        celda[id(i, j, k)],
                        celda[id(i - 1, j, k)],
                        &pos,
                    );
                }
                if k + 1 < nz && v0 != (val[id(i, j, k + 1)] < 0.0) {
                    cuad(
                        celda[id(i - 1, j - 1, k)],
                        celda[id(i, j - 1, k)],
                        celda[id(i, j, k)],
                        celda[id(i - 1, j, k)],
                        &pos,
                    );
                }
            }
        }
    }
    let nor: Vec<V3> = pos.iter().map(|p| normal(f, *p, h * 0.5)).collect();
    // cada triángulo mirando hacia fuera
    for t in &mut tri {
        let [a, b, c] = [t[0] as usize, t[1] as usize, t[2] as usize];
        let fnor = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a]));
        if dot(fnor, add(add(nor[a], nor[b]), nor[c])) < 0.0 {
            t.swap(1, 2);
        }
    }
    let mut m = Malla { pos, nor, tri };
    m.compactar();
    m
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn esfera_cerrada_y_hacia_fuera() {
        let f = |p: V3| dot(p, p).sqrt() - 0.5;
        let m = poligonizar(&f, [-0.5; 3], [0.5; 3], 0.02);
        assert!(m.tri.len() > 1000, "{}", m.tri.len());
        for p in &m.pos {
            assert!((dot(*p, *p).sqrt() - 0.5).abs() < 0.02);
        }
        // cerrada: cada arista la comparten dos triángulos
        let mut aristas = std::collections::HashMap::new();
        for t in &m.tri {
            for e in 0..3 {
                let (a, b) = (t[e].min(t[(e + 1) % 3]), t[e].max(t[(e + 1) % 3]));
                *aristas.entry((a, b)).or_insert(0) += 1;
            }
        }
        assert!(aristas.values().all(|&n| n == 2));
        // normales hacia fuera
        for t in &m.tri {
            let [a, b, c] = [t[0] as usize, t[1] as usize, t[2] as usize];
            let n = cross(sub(m.pos[b], m.pos[a]), sub(m.pos[c], m.pos[a]));
            assert!(dot(n, m.pos[a]) > 0.0);
        }
    }
}
