//! Revisor determinista de la construcción: mira las piezas de verdad (prismas verticales: una planta poligonal entre dos alturas)
//! y avisa de lo que en el juego se nota al caminar. Sin Claude y sin azar: el mismo mapa da siempre los mismos avisos.
//!
//! - [`Clase::Hueco`]: entre un piso y lo que tiene al lado (otro piso, una escalera, una pared) queda una franja abierta de 3–60 cm
//!   con caída: se puede meter el pie o caer por ahí (el caso del balcón pegado a la escalera).
//! - [`Clase::Caida`]: un borde de un piso con más de 1 m de caída y nada que lo proteja (pared, baranda u otra pieza a la altura).
//! - [`Clase::Flota`]: un objeto suelto que no apoya en nada (ni en el suelo ni en otra pieza) a más de 10 cm.
//! - [`Clase::Atraviesa`]: dos objetos que se meten uno en otro más de 5 cm (un árbol dentro de una pared, una escalera que cruza un muro).
//!
//! Los pasos bloqueados (un vano o un arco que no deja pasar) los mira el editor con la misma colisión de Caminar
//! (`editor/src/construccion/revisor_obra.ts`), porque dependen de cómo choca de verdad cada malla.
//!
//! Entrada plana (la arma el editor): por pieza `[clase, objeto, y0, y1, n, x0, z0, x1, z1, …]`; suelo opcional en rejilla.

/// Qué es cada pieza para el revisor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tipo {
    /// Objeto suelto (mueble, árbol, caja): puede flotar o atravesar.
    Solido,
    /// Pared: protege bordes; un sólido pequeño no debe atravesarla.
    Muro,
    /// Superficie que se pisa (piso, losa, balcón, fundación): se revisan sus bordes.
    Piso,
    /// Baranda o parapeto: protege bordes.
    Baranda,
    /// Escalera o rampa: se pisa y apoya, pero sus bordes los decide su propio sistema de barandas.
    Escalera,
    /// Cubierta (techo): apoya y protege, pero sus bordes no se revisan (un tejado no lleva baranda).
    Cubierta,
    /// Objeto grande (torre, edificio): como un sólido, pero puede meterse en las paredes a propósito.
    Estructura,
}

impl Tipo {
    fn de(v: f64) -> Option<Tipo> {
        Some(match v as i64 {
            0 => Tipo::Solido,
            1 => Tipo::Muro,
            2 => Tipo::Piso,
            3 => Tipo::Baranda,
            4 => Tipo::Escalera,
            6 => Tipo::Cubierta,
            7 => Tipo::Estructura,
            _ => return None,
        })
    }
}

/// Una pieza: prisma vertical (planta en el plano XZ, entre y0 e y1).
#[derive(Debug, Clone)]
pub struct Pieza {
    pub tipo: Tipo,
    pub objeto: u32,
    pub y0: f64,
    pub y1: f64,
    pub pts: Vec<[f64; 2]>,
    caja: [f64; 4],
}

impl Pieza {
    pub fn nueva(tipo: Tipo, objeto: u32, y0: f64, y1: f64, pts: Vec<[f64; 2]>) -> Pieza {
        let mut caja = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for p in &pts {
            caja[0] = caja[0].min(p[0]);
            caja[1] = caja[1].min(p[1]);
            caja[2] = caja[2].max(p[0]);
            caja[3] = caja[3].max(p[1]);
        }
        Pieza {
            tipo,
            objeto,
            y0: y0.min(y1),
            y1: y0.max(y1),
            pts,
            caja,
        }
    }
    fn contiene(&self, x: f64, z: f64) -> bool {
        x >= self.caja[0]
            && x <= self.caja[2]
            && z >= self.caja[1]
            && z <= self.caja[3]
            && dentro(x, z, &self.pts)
    }
}

/// Alturas del terreno en rejilla (fuera de ella, 0).
#[derive(Debug, Clone, Default)]
pub struct Suelo {
    pub x0: f64,
    pub z0: f64,
    pub paso: f64,
    pub nx: usize,
    pub nz: usize,
    pub h: Vec<f32>,
}

impl Suelo {
    pub fn altura(&self, x: f64, z: f64) -> f64 {
        if self.nx < 2 || self.nz < 2 || self.paso <= 0.0 || self.h.len() < self.nx * self.nz {
            return 0.0;
        }
        let fx = (x - self.x0) / self.paso;
        let fz = (z - self.z0) / self.paso;
        if fx < 0.0 || fz < 0.0 || fx > (self.nx - 1) as f64 || fz > (self.nz - 1) as f64 {
            return 0.0;
        }
        let (i, k) = (
            (fx as usize).min(self.nx - 2),
            (fz as usize).min(self.nz - 2),
        );
        let (tx, tz) = (fx - i as f64, fz - k as f64);
        let v = |a: usize, b: usize| f64::from(self.h.get(b * self.nx + a).copied().unwrap_or(0.0));
        let a = v(i, k) * (1.0 - tx) + v(i + 1, k) * tx;
        let b = v(i, k + 1) * (1.0 - tx) + v(i + 1, k + 1) * tx;
        a * (1.0 - tz) + b * tz
    }
}

/// Clase de aviso (el número va en la salida plana).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Clase {
    Hueco = 1,
    Caida = 2,
    Flota = 3,
    Atraviesa = 4,
}

/// Un aviso: objetos implicados (`b` = `u32::MAX` si no hay segundo), dónde (punto o tramo) y cuánto (m).
#[derive(Debug, Clone, PartialEq)]
pub struct Aviso {
    pub clase: Clase,
    pub a: u32,
    pub b: u32,
    pub p: [f64; 3],
    pub q: [f64; 2],
    pub valor: f64,
}

/// Lo que se puede ajustar (en metros).
#[derive(Debug, Clone, Copy)]
pub struct Reglas {
    /// Caída a partir de la que un borde necesita protección.
    pub caida: f64,
    /// Hueco máximo que se considera «deberían tocarse».
    pub hueco: f64,
    /// Altura que tiene que cubrir una protección sobre el piso.
    pub alto_proteccion: f64,
}

impl Default for Reglas {
    fn default() -> Self {
        Reglas {
            caida: 1.0,
            hueco: 0.6,
            alto_proteccion: 0.9,
        }
    }
}

/// Lee la entrada plana del editor. `None` si está mal formada.
pub fn piezas_de(v: &[f64]) -> Option<Vec<Pieza>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < v.len() {
        let cab = v.get(i..i + 5)?;
        let tipo = Tipo::de(cab[0])?;
        let n = cab[4] as usize;
        if !(3..=4096).contains(&n) || !cab.iter().all(|x| x.is_finite()) {
            return None;
        }
        let xs = v.get(i + 5..i + 5 + 2 * n)?;
        if !xs.iter().all(|x| x.is_finite()) {
            return None;
        }
        let pts = xs.chunks(2).map(|c| [c[0], c[1]]).collect();
        out.push(Pieza::nueva(tipo, cab[1] as u32, cab[2], cab[3], pts));
        i += 5 + 2 * n;
    }
    Some(out)
}

/// Avisos → salida plana: 9 f64 por aviso `[clase, a, b, x, y, z, x2, z2, valor]` (`b` = −1 si no hay).
pub fn plano(av: &[Aviso]) -> Vec<f64> {
    let mut out = Vec::with_capacity(av.len() * 9);
    for a in av {
        let b = if a.b == u32::MAX {
            -1.0
        } else {
            f64::from(a.b)
        };
        out.extend_from_slice(&[
            a.clase as i32 as f64,
            f64::from(a.a),
            b,
            a.p[0],
            a.p[1],
            a.p[2],
            a.q[0],
            a.q[1],
            a.valor,
        ]);
    }
    out
}

fn dentro(x: f64, z: f64, pts: &[[f64; 2]]) -> bool {
    let mut d = false;
    let n = pts.len();
    let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (pts[i], pts[j]);
        if (a[1] > z) != (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] {
            d = !d;
        }
        j = i;
    }
    d
}

fn area(pts: &[[f64; 2]]) -> f64 {
    let n = pts.len();
    (0..n)
        .map(|i| pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1])
        .sum::<f64>()
        / 2.0
}

fn convexo(pts: &[[f64; 2]]) -> bool {
    let n = pts.len();
    let mut signo = 0.0;
    for i in 0..n {
        let (a, b, c) = (pts[i], pts[(i + 1) % n], pts[(i + 2) % n]);
        let cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if cr.abs() < 1e-12 {
            continue;
        }
        if signo == 0.0 {
            signo = cr.signum();
        } else if cr.signum() != signo {
            return false;
        }
    }
    true
}

/// Lo que se meten dos polígonos convexos (separación mínima por SAT); ≤ 0 si no se tocan.
fn penetracion(a: &[[f64; 2]], b: &[[f64; 2]]) -> f64 {
    let mut min = f64::INFINITY;
    for pol in [a, b] {
        let n = pol.len();
        for i in 0..n {
            let (p, q) = (pol[i], pol[(i + 1) % n]);
            let (nx, nz) = (-(q[1] - p[1]), q[0] - p[0]);
            let l = (nx * nx + nz * nz).sqrt();
            if l < 1e-9 {
                continue;
            }
            let (nx, nz) = (nx / l, nz / l);
            let pr = |s: &[[f64; 2]]| {
                s.iter()
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
                        let d = v[0] * nx + v[1] * nz;
                        (lo.min(d), hi.max(d))
                    })
            };
            let ((a0, a1), (b0, b1)) = (pr(a), pr(b));
            let o = a1.min(b1) - a0.max(b0);
            if o <= 0.0 {
                return o;
            }
            min = min.min(o);
        }
    }
    min
}

/// Rejilla en planta para no comparar todo con todo.
struct Rejilla {
    celda: f64,
    mapa: std::collections::HashMap<(i64, i64), Vec<usize>>,
}

impl Rejilla {
    fn nueva(piezas: &[Pieza], celda: f64) -> Rejilla {
        let mut r = Rejilla {
            celda,
            mapa: std::collections::HashMap::new(),
        };
        for (i, p) in piezas.iter().enumerate() {
            let (a, b) = (r.ix(p.caja[0], p.caja[1]), r.ix(p.caja[2], p.caja[3]));
            if (b.0 - a.0 + 1) * (b.1 - a.1 + 1) > 40_000 {
                continue; // piezas absurdas (kilómetros): no las indexa
            }
            for x in a.0..=b.0 {
                for z in a.1..=b.1 {
                    r.mapa.entry((x, z)).or_default().push(i);
                }
            }
        }
        r
    }
    fn ix(&self, x: f64, z: f64) -> (i64, i64) {
        (
            (x / self.celda).floor() as i64,
            (z / self.celda).floor() as i64,
        )
    }
    fn en(&self, x: f64, z: f64) -> &[usize] {
        self.mapa.get(&self.ix(x, z)).map_or(&[], |v| v.as_slice())
    }
    fn cerca(&self, caja: [f64; 4], margen: f64) -> Vec<usize> {
        let (a, b) = (
            self.ix(caja[0] - margen, caja[1] - margen),
            self.ix(caja[2] + margen, caja[3] + margen),
        );
        let mut v = Vec::new();
        for x in a.0..=b.0 {
            for z in a.1..=b.1 {
                if let Some(l) = self.mapa.get(&(x, z)) {
                    v.extend_from_slice(l);
                }
            }
        }
        v.sort_unstable();
        v.dedup();
        v
    }
}

/// Revisa todo. Los avisos salen ordenados por clase y por objeto (deterministas).
pub fn revisar(piezas: &[Pieza], suelo: &Suelo, r: &Reglas) -> Vec<Aviso> {
    let rej = Rejilla::nueva(piezas, 2.0);
    let mut av = bordes(piezas, &rej, suelo, r);
    av.extend(flotan(piezas, &rej, suelo));
    av.extend(atraviesan(piezas, &rej));
    av.sort_by(|a, b| {
        (a.clase as i32, a.a, a.b)
            .cmp(&(b.clase as i32, b.a, b.b))
            .then(a.p[0].total_cmp(&b.p[0]))
            .then(a.p[2].total_cmp(&b.p[2]))
    });
    av
}

/// Bordes de los pisos: cada 25 cm, un punto 12 cm por fuera. Si nada ocupa [arriba − 35 cm, arriba + protección] y la caída pasa del
/// límite, es un borde desprotegido; si a menos de `hueco` hay algo a la misma altura (otro piso, escalera o pared), es un hueco.
fn bordes(piezas: &[Pieza], rej: &Rejilla, suelo: &Suelo, r: &Reglas) -> Vec<Aviso> {
    let mut out = Vec::new();
    for (ip, p) in piezas.iter().enumerate() {
        if p.tipo != Tipo::Piso || p.pts.len() < 3 {
            continue;
        }
        let top = p.y1;
        let sg = if area(&p.pts) >= 0.0 { 1.0 } else { -1.0 };
        let n = p.pts.len();
        let ocupado = |x: f64, z: f64| {
            rej.en(x, z).iter().any(|&j| {
                j != ip
                    && piezas[j].y1 > top - 0.35
                    && piezas[j].y0 < top + r.alto_proteccion
                    && piezas[j].contiene(x, z)
            })
        };
        let barrera = |x: f64, z: f64| {
            rej.en(x, z).iter().any(|&j| {
                let q = &piezas[j];
                // una baranda son postes y barras sueltos: basta con que alguna pieza suya esté a la altura; un muro o un objeto
                // tiene que cubrir de verdad (de menos de 30 cm a más de 60 cm sobre el piso)
                j != ip
                    && match q.tipo {
                        Tipo::Baranda => q.y1 > top + 0.05 && q.y0 < top + 1.2,
                        Tipo::Muro | Tipo::Solido | Tipo::Estructura => {
                            q.y0 < top + 0.3 && q.y1 > top + 0.6
                        }
                        _ => false,
                    }
                    && q.contiene(x, z)
            })
        };
        // lo que hay debajo de un punto: la cara de arriba más alta por debajo de top − 35 cm (o el suelo)
        let debajo = |x: f64, z: f64| {
            let mut y = suelo.altura(x, z);
            for &j in rej.en(x, z) {
                let q = &piezas[j];
                if q.y1 <= top - 0.35 && q.y1 > y && q.contiene(x, z) {
                    y = q.y1;
                }
            }
            y
        };
        // a la misma altura (para «hueco»): un piso o escalera que llega a top ± 35 cm, o una pared que sube por encima
        let algo_al_lado = |x: f64, z: f64| {
            rej.en(x, z)
                .iter()
                .find(|&&j| {
                    let q = &piezas[j];
                    j != ip
                        && q.contiene(x, z)
                        && match q.tipo {
                            Tipo::Muro | Tipo::Estructura => q.y0 < top + 0.5 && q.y1 > top + 0.5,
                            _ => (q.y1 - top).abs() <= 0.35,
                        }
                })
                .map(|&j| piezas[j].objeto)
        };
        for i in 0..n {
            let (a, b) = (p.pts[i], p.pts[(i + 1) % n]);
            let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
            let l = (dx * dx + dz * dz).sqrt();
            if l < 0.2 {
                continue;
            }
            let fuera = [dz / l * sg, -dx / l * sg];
            let k = (l / 0.25).ceil().max(1.0) as usize;
            // tramo actual de borde desprotegido o de hueco: (clase, desde, hasta, valor máx., objeto del otro lado)
            let mut tramo: Option<(Clase, f64, f64, f64, u32)> = None;
            let cerrar = |t: Option<(Clase, f64, f64, f64, u32)>, out: &mut Vec<Aviso>| {
                if let Some((c, t0, t1, v, otro)) = t {
                    if (t1 - t0) * l >= 0.24 || c == Clase::Hueco {
                        let (x0, z0) = (a[0] + dx * t0, a[1] + dz * t0);
                        let (x1, z1) = (a[0] + dx * t1, a[1] + dz * t1);
                        out.push(Aviso {
                            clase: c,
                            a: p.objeto,
                            b: otro,
                            p: [x0, top, z0],
                            q: [x1, z1],
                            valor: (v * 1000.0).round() / 1000.0,
                        });
                    }
                }
            };
            for s in 0..k {
                let t = (s as f64 + 0.5) / k as f64;
                let (ex, ez) = (a[0] + dx * t, a[1] + dz * t);
                let (px, pz) = (ex + fuera[0] * 0.12, ez + fuera[1] * 0.12);
                let mut este: Option<(Clase, f64, u32)> = None;
                // una baranda o un murete va justo por dentro del borde: también cuenta
                let protegido = [0.02, 0.05, 0.08, 0.12]
                    .iter()
                    .any(|&m| barrera(ex - fuera[0] * m, ez - fuera[1] * m));
                if !protegido && !p.contiene(px, pz) && !ocupado(px, pz) {
                    let caida = top - debajo(px, pz);
                    // ¿hay algo a la misma altura cerca? (hueco que debería cerrarse)
                    let mut hueco = None;
                    let mut d = 0.15;
                    while d <= r.hueco + 1e-9 {
                        let (qx, qz) = (ex + fuera[0] * d, ez + fuera[1] * d);
                        if let Some(otro) = algo_al_lado(qx, qz) {
                            hueco = Some((d, otro));
                            break;
                        }
                        d += 0.05;
                    }
                    if let Some((ancho, otro)) = hueco {
                        if caida > 0.3 && otro != p.objeto {
                            este = Some((Clase::Hueco, ancho, otro));
                        }
                    } else if caida > r.caida {
                        este = Some((Clase::Caida, caida, u32::MAX));
                    }
                }
                match (este, tramo) {
                    (Some((c, v, o)), Some((c0, t0, _, v0, o0))) if c == c0 && o == o0 => {
                        tramo = Some((c, t0, t + 0.5 / k as f64, v.max(v0), o))
                    }
                    (Some((c, v, o)), prev) => {
                        cerrar(prev, &mut out);
                        tramo = Some((c, t - 0.5 / k as f64, t + 0.5 / k as f64, v, o));
                    }
                    (None, prev) => {
                        cerrar(prev, &mut out);
                        tramo = None;
                    }
                }
            }
            cerrar(tramo, &mut out);
        }
    }
    // un hueco entre dos pisos sale desde los dos lados: se queda el primero de cada par
    let mut vistos = std::collections::HashSet::new();
    out.retain(|a| {
        a.clase != Clase::Hueco
            || a.b == u32::MAX
            || vistos.insert((
                a.a.min(a.b),
                a.a.max(a.b),
                ((a.p[0] + a.q[0]) / 2.0).round() as i64,
                ((a.p[2] + a.q[1]) / 2.0).round() as i64,
            ))
    });
    out
}

/// Objetos sueltos (sólidos) que no apoyan en nada.
fn flotan(piezas: &[Pieza], rej: &Rejilla, suelo: &Suelo) -> Vec<Aviso> {
    let mut objs: std::collections::BTreeMap<u32, Vec<usize>> = std::collections::BTreeMap::new();
    for (i, p) in piezas.iter().enumerate() {
        if p.tipo == Tipo::Solido {
            objs.entry(p.objeto).or_default().push(i);
        }
    }
    let mut out = Vec::new();
    for (&obj, idx) in &objs {
        let bajo = idx
            .iter()
            .map(|&i| piezas[i].y0)
            .fold(f64::INFINITY, f64::min);
        // puntos de apoyo: centro y esquinas (un poco hacia dentro) de las piezas de abajo
        let mut puntos = Vec::new();
        for &i in idx {
            let p = &piezas[i];
            if p.y0 > bajo + 0.05 {
                continue;
            }
            let n = p.pts.len() as f64;
            let c = p
                .pts
                .iter()
                .fold([0.0, 0.0], |s, v| [s[0] + v[0] / n, s[1] + v[1] / n]);
            puntos.push(c);
            for v in &p.pts {
                puntos.push([c[0] + (v[0] - c[0]) * 0.85, c[1] + (v[1] - c[1]) * 0.85]);
            }
        }
        let mut mejor = f64::NEG_INFINITY; // lo más alto que hay debajo
        let mut apoya = false;
        for c in &puntos {
            let s = suelo.altura(c[0], c[1]);
            if s >= bajo - 0.08 {
                apoya = true;
                break;
            }
            mejor = mejor.max(s);
            for &j in rej.en(c[0], c[1]) {
                let q = &piezas[j];
                if q.objeto == obj || !q.contiene(c[0], c[1]) {
                    continue;
                }
                if q.y1 >= bajo - 0.08 && q.y0 <= bajo + 0.3 {
                    apoya = true; // encima, metido un poco o colgado de algo que pasa por ahí (una pared)
                    break;
                }
                if q.y1 < bajo {
                    mejor = mejor.max(q.y1);
                }
            }
            if apoya {
                break;
            }
        }
        if !apoya && bajo - mejor > 0.1 && !puntos.is_empty() {
            let c = puntos[0];
            out.push(Aviso {
                clase: Clase::Flota,
                a: obj,
                b: u32::MAX,
                p: [c[0], bajo, c[1]],
                q: [c[0], c[1]],
                valor: ((bajo - mejor) * 1000.0).round() / 1000.0,
            });
        }
    }
    out
}

/// Objetos que se meten uno en otro más de 5 cm: sólido con sólido, sólido pequeño con pared, escalera con pared, sólido con escalera.
fn atraviesan(piezas: &[Pieza], rej: &Rejilla) -> Vec<Aviso> {
    let cuenta = |a: Tipo, b: Tipo| {
        use Tipo::*;
        matches!(
            (a, b),
            (Solido, Solido)
                | (Solido, Muro)
                | (Muro, Solido)
                | (Solido, Escalera)
                | (Escalera, Solido)
                | (Escalera, Muro)
                | (Muro, Escalera)
                | (Solido, Estructura)
                | (Estructura, Solido)
        )
    };
    let mut peor: std::collections::BTreeMap<(u32, u32), (f64, [f64; 3])> =
        std::collections::BTreeMap::new();
    for (i, p) in piezas.iter().enumerate() {
        if !matches!(p.tipo, Tipo::Solido | Tipo::Escalera) || !convexo(&p.pts) {
            continue;
        }
        for j in rej.cerca(p.caja, 0.0) {
            let q = &piezas[j];
            if q.objeto == p.objeto
                || !cuenta(p.tipo, q.tipo)
                || (q.tipo == p.tipo && j < i)
                || !convexo(&q.pts)
            {
                continue;
            }
            let dy = p.y1.min(q.y1) - p.y0.max(q.y0);
            if dy <= 0.05 {
                continue;
            }
            let pen = penetracion(&p.pts, &q.pts);
            let d = pen.min(dy);
            if d > 0.05 {
                let k = (p.objeto.min(q.objeto), p.objeto.max(q.objeto));
                let c = [
                    (p.caja[0].max(q.caja[0]) + p.caja[2].min(q.caja[2])) / 2.0,
                    (p.y0.max(q.y0) + p.y1.min(q.y1)) / 2.0,
                    (p.caja[1].max(q.caja[1]) + p.caja[3].min(q.caja[3])) / 2.0,
                ];
                let e = peor.entry(k).or_insert((0.0, c));
                if d > e.0 {
                    *e = (d, c);
                }
            }
        }
    }
    peor.into_iter()
        .map(|((a, b), (d, c))| Aviso {
            clase: Clase::Atraviesa,
            a,
            b,
            p: c,
            q: [c[0], c[2]],
            valor: (d * 1000.0).round() / 1000.0,
        })
        .collect()
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[allow(clippy::too_many_arguments)] // solo en las pruebas: una caja en una línea
    fn caja(tipo: Tipo, obj: u32, x0: f64, z0: f64, x1: f64, z1: f64, y0: f64, y1: f64) -> Pieza {
        Pieza::nueva(
            tipo,
            obj,
            y0,
            y1,
            vec![[x0, z0], [x1, z0], [x1, z1], [x0, z1]],
        )
    }
    fn clases(av: &[Aviso]) -> Vec<Clase> {
        av.iter().map(|a| a.clase).collect()
    }
    fn sin_suelo() -> Suelo {
        Suelo::default()
    }

    #[test]
    fn piso_alto_sin_baranda_avisa_y_con_paredes_no() {
        // losa de 4×4 a 3 m sobre pilares: los cuatro bordes desprotegidos
        let mut p = vec![caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0)];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(
            av.iter().filter(|a| a.clase == Clase::Caida).count(),
            4,
            "{av:?}"
        );
        assert!(av.iter().all(|a| (a.valor - 3.0).abs() < 1e-6));
        // con paredes en los cuatro lados (como una planta alta) ya no
        for (i, w) in [
            [0.0, -0.1, 4.0, 0.1],
            [3.9, 0.0, 4.1, 4.0],
            [0.0, 3.9, 4.0, 4.1],
            [-0.1, 0.0, 0.1, 4.0],
        ]
        .iter()
        .enumerate()
        {
            p.push(caja(
                Tipo::Muro,
                10 + i as u32,
                w[0],
                w[1],
                w[2],
                w[3],
                3.0,
                5.8,
            ));
        }
        assert!(revisar(&p, &sin_suelo(), &Reglas::default()).is_empty());
    }

    #[test]
    fn baranda_en_tres_lados_deja_solo_el_cuarto() {
        let mut p = vec![caja(Tipo::Piso, 1, 0.0, 0.0, 3.0, 1.2, 2.8, 3.0)];
        p.push(caja(Tipo::Muro, 2, -0.5, -0.15, 3.5, 0.0, 0.0, 6.0)); // la pared de la que sale
        p.push(caja(Tipo::Baranda, 3, 2.95, 0.0, 3.0, 1.2, 3.0, 4.0));
        p.push(caja(Tipo::Baranda, 3, 0.0, 1.15, 3.0, 1.2, 3.0, 4.0));
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(clases(&av), vec![Clase::Caida], "{av:?}");
        let a = &av[0];
        assert!(
            a.p[0].abs() < 1e-9 && a.q[0].abs() < 1e-9,
            "el lado izquierdo (x = 0): {a:?}"
        );
    }

    #[test]
    fn baranda_de_postes_y_barras_protege() {
        // losa a 3 m con baranda de tubo en los cuatro lados: postes cada 1,2 m y dos barras (ninguna pieza cubre sola la altura)
        let mut p = vec![caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0)];
        let lados: [[f64; 4]; 4] = [
            [0.0, 0.0, 4.0, 0.0],
            [4.0, 0.0, 4.0, 4.0],
            [4.0, 4.0, 0.0, 4.0],
            [0.0, 4.0, 0.0, 0.0],
        ];
        for l in lados {
            let (dx, dz) = (l[2] - l[0], l[3] - l[1]);
            // barras a 50 cm y 1 m, 6 cm por dentro del borde
            let dentro = [-dz / 4.0 * 0.06, dx / 4.0 * 0.06];
            for y in [3.5, 4.0] {
                let (x0, z0, x1, z1) = (
                    l[0].min(l[2]) + dentro[0],
                    l[1].min(l[3]) + dentro[1],
                    l[0].max(l[2]) + dentro[0],
                    l[1].max(l[3]) + dentro[1],
                );
                p.push(caja(
                    Tipo::Baranda,
                    2,
                    x0 - 0.02,
                    z0 - 0.02,
                    x1 + 0.02,
                    z1 + 0.02,
                    y - 0.02,
                    y + 0.02,
                ));
            }
            for k in 0..4 {
                let t = f64::from(k) / 3.0;
                let (x, z) = (l[0] + dx * t + dentro[0], l[1] + dz * t + dentro[1]);
                p.push(caja(
                    Tipo::Baranda,
                    2,
                    x - 0.02,
                    z - 0.02,
                    x + 0.02,
                    z + 0.02,
                    3.0,
                    4.0,
                ));
            }
        }
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert!(av.iter().all(|a| a.clase != Clase::Caida), "{av:?}");
    }

    #[test]
    fn hueco_nombra_lo_que_esta_al_lado_y_no_el_suelo() {
        // un suelo grande (pieza del mapa a cota 0) bajo todo no es «lo del otro lado»
        let p = vec![
            caja(Tipo::Piso, 9, -20.0, -20.0, 20.0, 20.0, -0.2, 0.0),
            caja(Tipo::Piso, 1, 0.0, 0.0, 6.0, 4.0, 2.8, 3.0),
            caja(Tipo::Muro, 2, 6.4, -1.0, 6.6, 5.0, 0.0, 3.9),
        ];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        let h: Vec<_> = av.iter().filter(|a| a.clase == Clase::Hueco).collect();
        assert_eq!(h.len(), 1, "{av:?}");
        assert_eq!(h[0].b, 2);
    }

    #[test]
    fn piso_bajo_no_avisa() {
        // tarima a 50 cm: no necesita baranda
        let p = vec![caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 0.3, 0.5)];
        assert!(revisar(&p, &sin_suelo(), &Reglas::default()).is_empty());
        // el terreno sube: la misma losa a 3 m sobre un terreno a 2,6 m tampoco
        let s = Suelo {
            x0: -10.0,
            z0: -10.0,
            paso: 1.0,
            nx: 30,
            nz: 30,
            h: vec![2.6; 900],
        };
        let p = vec![caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0)];
        assert!(revisar(&p, &s, &Reglas::default()).is_empty());
    }

    #[test]
    fn hueco_entre_balcon_y_escalera() {
        // el caso real: losa a 3 m y, a 40 cm, el muro de la escalera: franja abierta → «hueco», no «caída»
        let p = vec![
            caja(Tipo::Piso, 1, 0.0, 0.0, 6.0, 4.0, 2.8, 3.0),
            caja(Tipo::Muro, 2, 6.4, -1.0, 6.6, 5.0, 0.0, 3.9),
        ];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        let h: Vec<_> = av.iter().filter(|a| a.clase == Clase::Hueco).collect();
        assert_eq!(h.len(), 1, "{av:?}");
        assert_eq!((h[0].a, h[0].b), (1, 2));
        assert!(
            (h[0].valor - 0.4).abs() < 0.051,
            "ancho del hueco ≈ 40 cm: {}",
            h[0].valor
        );
        // pegado al muro: sin hueco en ese lado
        let p = vec![
            caja(Tipo::Piso, 1, 0.0, 0.0, 6.0, 4.0, 2.8, 3.0),
            caja(Tipo::Muro, 2, 6.0, -1.0, 6.2, 5.0, 0.0, 3.9),
        ];
        assert!(revisar(&p, &sin_suelo(), &Reglas::default())
            .iter()
            .all(|a| a.clase != Clase::Hueco));
    }

    #[test]
    fn hueco_entre_dos_pisos_sale_una_vez() {
        let p = vec![
            caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0),
            caja(Tipo::Piso, 2, 4.3, 0.0, 8.0, 4.0, 2.8, 3.0),
        ];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(
            av.iter().filter(|a| a.clase == Clase::Hueco).count(),
            1,
            "{av:?}"
        );
        // juntos (o solapados) no hay hueco
        let p = vec![
            caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0),
            caja(Tipo::Piso, 2, 3.95, 0.0, 8.0, 4.0, 2.8, 3.0),
        ];
        assert!(revisar(&p, &sin_suelo(), &Reglas::default())
            .iter()
            .all(|a| a.clase != Clase::Hueco));
    }

    #[test]
    fn escalera_que_llega_tapa_el_borde() {
        let p = vec![
            caja(Tipo::Piso, 1, 0.0, 0.0, 4.0, 4.0, 2.8, 3.0),
            caja(Tipo::Escalera, 2, 4.0, 1.0, 8.0, 2.0, 0.0, 3.0),
        ];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        // el borde x = 4 queda en dos tramos (antes y después de la escalera), nunca donde llega
        assert!(
            av.iter()
                .filter(|a| a.clase == Clase::Caida && (a.p[0] - 4.0).abs() < 1e-9)
                .all(|a| a.p[2].max(a.q[1]) <= 1.0 + 1e-6 || a.p[2].min(a.q[1]) >= 2.0 - 1e-6),
            "{av:?}"
        );
    }

    #[test]
    fn flota_y_apoya() {
        let p = vec![caja(Tipo::Solido, 1, 0.0, 0.0, 1.0, 1.0, 1.5, 2.5)];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(clases(&av), vec![Clase::Flota]);
        assert!((av[0].valor - 1.5).abs() < 1e-9);
        // en el suelo, encima de una mesa o metido 3 cm en el piso: bien
        assert!(revisar(
            &[caja(Tipo::Solido, 1, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0)],
            &sin_suelo(),
            &Reglas::default()
        )
        .is_empty());
        let mesa = vec![
            caja(Tipo::Solido, 1, 0.0, 0.0, 2.0, 1.0, 0.0, 0.75),
            caja(Tipo::Solido, 2, 0.5, 0.2, 0.8, 0.5, 0.75, 1.0),
        ];
        assert!(revisar(&mesa, &sin_suelo(), &Reglas::default()).is_empty());
        // una lámpara colgada de una pared (la pared pasa por su altura): bien
        let colgada = vec![
            caja(Tipo::Muro, 1, 0.0, 0.0, 4.0, 0.2, 0.0, 3.0),
            caja(Tipo::Solido, 2, 1.0, 0.1, 1.3, 0.4, 2.0, 2.3),
        ];
        assert!(revisar(&colgada, &sin_suelo(), &Reglas::default())
            .iter()
            .all(|a| a.clase != Clase::Flota));
    }

    #[test]
    fn atraviesa_y_toca() {
        // árbol (sólido) metido en una pared
        let p = vec![
            caja(Tipo::Muro, 1, 0.0, 0.0, 4.0, 0.2, 0.0, 3.0),
            caja(Tipo::Solido, 2, 1.0, -0.3, 1.6, 0.3, 0.0, 4.0),
        ];
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(clases(&av), vec![Clase::Atraviesa], "{av:?}");
        assert!((av[0].valor - 0.2).abs() < 1e-9);
        // un armario contra la pared (toca o se mete 3 cm): bien
        let p = vec![
            caja(Tipo::Muro, 1, 0.0, 0.0, 4.0, 0.2, 0.0, 3.0),
            caja(Tipo::Solido, 2, 1.0, 0.17, 2.0, 0.8, 0.0, 2.0),
        ];
        assert!(revisar(&p, &sin_suelo(), &Reglas::default()).is_empty());
        // una torre (estructura) que se mete en la muralla: a propósito
        let p = vec![
            caja(Tipo::Muro, 1, 0.0, 0.0, 10.0, 1.0, 0.0, 6.0),
            caja(Tipo::Estructura, 2, 8.0, -2.0, 12.0, 2.0, 0.0, 9.0),
        ];
        assert!(revisar(&p, &sin_suelo(), &Reglas::default()).is_empty());
        // una escalera que cruza un muro
        let p = vec![
            caja(Tipo::Muro, 1, 0.0, 0.0, 4.0, 0.2, 0.0, 3.0),
            caja(Tipo::Escalera, 2, 1.0, -2.0, 2.0, 2.0, 0.0, 2.8),
        ];
        assert_eq!(
            clases(&revisar(&p, &sin_suelo(), &Reglas::default())),
            vec![Clase::Atraviesa]
        );
    }

    #[test]
    fn entrada_plana_ida_y_vuelta() {
        let v = [
            2.0, 7.0, 2.8, 3.0, 4.0, 0.0, 0.0, 4.0, 0.0, 4.0, 4.0, 0.0, 4.0,
        ];
        let p = piezas_de(&v).unwrap_or_default();
        assert_eq!(p.len(), 1);
        assert_eq!((p[0].tipo, p[0].objeto), (Tipo::Piso, 7));
        let av = revisar(&p, &sin_suelo(), &Reglas::default());
        let f = plano(&av);
        assert_eq!(f.len(), av.len() * 9);
        assert_eq!(f[0], 2.0);
        assert_eq!(f[2], -1.0);
        // mal formada: None, sin pánico
        assert!(piezas_de(&[2.0, 7.0, 2.8]).is_none());
        assert!(piezas_de(&[9.0, 7.0, 2.8, 3.0, 3.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0]).is_none());
        assert!(piezas_de(&[2.0, 7.0, f64::NAN, 3.0, 3.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0]).is_none());
    }

    #[test]
    fn determinista_y_rapido() {
        // 4000 piezas: mismos avisos dos veces
        let mut p = Vec::new();
        for i in 0..2000u32 {
            let (x, z) = (f64::from(i % 50) * 3.0, f64::from(i / 50) * 3.0);
            p.push(caja(Tipo::Piso, i, x, z, x + 2.6, z + 2.6, 2.8, 3.0));
            p.push(caja(
                Tipo::Solido,
                10_000 + i,
                x + 0.5,
                z + 0.5,
                x + 1.0,
                z + 1.0,
                3.0,
                3.8,
            ));
        }
        let a = revisar(&p, &sin_suelo(), &Reglas::default());
        let b = revisar(&p, &sin_suelo(), &Reglas::default());
        assert_eq!(a, b);
        assert!(a.iter().all(|x| x.clase != Clase::Flota));
    }
}
