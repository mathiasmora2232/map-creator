//! Geometría de la edición directa (antes en editor/src/construccion/edicion_pro.ts, ahora solo aquí): polígonos de suelos, techos y
//! plataformas, la caja de una selección (en los ejes del objeto si es uno, del mapa si son varios), escalar con un punto fijo (ancla),
//! la medida exacta («40» o «+20») y las formas paramétricas. Lo usan el editor (motor WASM) y el servidor (MCP) con las mismas cuentas.

use super::valor::{de_puntos, n, num, poner, puntos, r3, texto};
use crate::json::Valor;

pub type V3 = [f64; 3];
/// Cuaternión [x, y, z, w], como three.js.
pub type Q = [f64; 4];

pub const DEG: f64 = std::f64::consts::PI / 180.0;
/// Medida mínima de un lado al escalar (m).
pub const MIN: f64 = 0.05;
pub const Q_ID: Q = [0.0, 0.0, 0.0, 1.0];

pub fn sumar(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn restar(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn por(a: V3, b: V3) -> V3 {
    [a[0] * b[0], a[1] * b[1], a[2] * b[2]]
}
pub fn largo(a: V3) -> f64 {
    (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt()
}
pub fn inv(q: Q) -> Q {
    [-q[0], -q[1], -q[2], q[3]]
}

/// Gira el vector `v` con el cuaternión `q` (`applyQuaternion` de three.js).
pub fn girar_v(v: V3, q: Q) -> V3 {
    let [x, y, z] = v;
    let [qx, qy, qz, qw] = q;
    let tx = 2.0 * (qy * z - qz * y);
    let ty = 2.0 * (qz * x - qx * z);
    let tz = 2.0 * (qx * y - qy * x);
    [
        x + qw * tx + qy * tz - qz * ty,
        y + qw * ty + qz * tx - qx * tz,
        z + qw * tz + qx * ty - qy * tx,
    ]
}

/// Cuaternión de un giro alrededor de Y (radianes).
pub fn q_y(g: f64) -> Q {
    [0.0, (g / 2.0).sin(), 0.0, (g / 2.0).cos()]
}

/// Cuaternión de ángulos de Euler en orden YXZ (radianes), como `setFromEuler(…, 'YXZ')` de three.js.
pub fn q_euler_yxz(x: f64, y: f64, z: f64) -> Q {
    let (c1, c2, c3) = ((x / 2.0).cos(), (y / 2.0).cos(), (z / 2.0).cos());
    let (s1, s2, s3) = ((x / 2.0).sin(), (y / 2.0).sin(), (z / 2.0).sin());
    [
        s1 * c2 * c3 + c1 * s2 * s3,
        c1 * s2 * c3 - s1 * c2 * s3,
        c1 * c2 * s3 - s1 * s2 * c3,
        c1 * c2 * c3 + s1 * s2 * s3,
    ]
}

/// Tipo base («proc:mesa» → «proc»).
pub fn tb(tipo: &str) -> &str {
    tipo.split(':').next().unwrap_or("")
}

/// Tipos que solo giran en Y (`SIN_INCL` del editor).
pub const SIN_INCL: &[&str] = &[
    "muro",
    "habitacion",
    "techo",
    "puerta",
    "trampilla",
    "ventana",
    "hueco",
    "luz",
    "nota",
    "edificio",
    "fundacion",
    "escalera",
    "rampa",
    "baranda",
];

/// Giro de un objeto según sus datos (`estadoEnt` del editor).
pub fn q_datos(tipo: &str, d: &Valor) -> Q {
    if SIN_INCL.contains(&tb(tipo)) {
        q_y(n(d, "giroY", 0.0) * DEG)
    } else {
        q_euler_yxz(
            n(d, "incX", 0.0) * DEG,
            n(d, "giroY", 0.0) * DEG,
            n(d, "incZ", 0.0) * DEG,
        )
    }
}

/// Giro en planta (como `giroY`: positivo = antihorario visto desde arriba).
pub fn girar2(x: f64, z: f64, grados: f64) -> [f64; 2] {
    let r = grados * DEG;
    let (c, s) = (r.cos(), r.sin());
    [x * c + z * s, -x * s + z * c]
}

/* ───────────── polígonos ───────────── */

const POLI: &[&str] = &["habitacion", "techo", "fundacion"];

/// ¿Tiene puntos de verdad? (suelo, techo o plataforma con polígono de 3 o más puntos)
pub fn es_poli(tipo: &str, d: &Valor) -> bool {
    let b = tb(tipo);
    POLI.contains(&b)
        && (b != "fundacion" || texto(d, "forma") == "poligono")
        && puntos(d.de("puntos")).is_some_and(|p| p.len() >= 3)
}

/// ¿Se le pueden editar los puntos? (no a un techo inclinado con forma de cubierta)
pub fn puede_puntos(tipo: &str, d: &Valor) -> bool {
    let b = tb(tipo);
    POLI.contains(&b)
        && !(b == "techo"
            && !texto(d, "forma").is_empty()
            && !["plano", "losa"].contains(&texto(d, "forma").as_str())
            && super::valor::num_o(d, "pendiente").is_some_and(|p| p != 0.0))
}

fn caja2(p: &[[f64; 2]]) -> (f64, f64, f64, f64) {
    let (mut x0, mut x1, mut z0, mut z1) = (
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    );
    for q in p {
        x0 = x0.min(q[0]);
        x1 = x1.max(q[0]);
        z0 = z0.min(q[1]);
        z1 = z1.max(q[1]);
    }
    (x0, x1, z0, z1)
}

/// Puntos locales de verdad (sin puntos: el rectángulo de sx × sz; las plataformas con polígono escalan sus puntos a su caja).
pub fn locales(d: &Valor) -> Vec<[f64; 2]> {
    let pts = puntos(d.de("puntos"))
        .filter(|p| p.len() >= 3)
        .unwrap_or_default();
    if pts.is_empty() {
        let hx = n(d, "sx", 4.0).max(0.05) / 2.0;
        let hz = n(d, "sz", 4.0).max(0.05) / 2.0;
        return vec![[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
    }
    if texto(d, "forma") == "poligono" {
        let (x0, x1, z0, z1) = caja2(&pts);
        let ax = if x1 - x0 != 0.0 { x1 - x0 } else { 1.0 };
        let az = if z1 - z0 != 0.0 { z1 - z0 } else { 1.0 };
        let kx = n(d, "sx", x1 - x0) / ax;
        let kz = n(d, "sz", z1 - z0) / az;
        return pts.iter().map(|p| [p[0] * kx, p[1] * kz]).collect();
    }
    pts
}

pub fn a_mundo(d: &Valor, pts: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let (x, z) = (n(d, "x", 0.0), n(d, "z", 0.0));
    let g = n(d, "giroY", 0.0) * DEG;
    let (c, s) = (g.cos(), g.sin());
    pts.iter()
        .map(|p| [x + p[0] * c + p[1] * s, z - p[0] * s + p[1] * c])
        .collect()
}

pub fn a_local(d: &Valor, w: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let (x, z) = (n(d, "x", 0.0), n(d, "z", 0.0));
    let g = n(d, "giroY", 0.0) * DEG;
    let (c, s) = (g.cos(), g.sin());
    w.iter()
        .map(|p| {
            let (dx, dz) = (p[0] - x, p[1] - z);
            [r3(dx * c - dz * s), r3(dx * s + dz * c)]
        })
        .collect()
}

pub fn area(p: &[[f64; 2]]) -> f64 {
    let mut a = 0.0;
    for j in 0..p.len() {
        let q = p[(j + 1) % p.len()];
        a += p[j][0] * q[1] - q[0] * p[j][1];
    }
    a / 2.0
}

/// Datos con estos puntos locales (caja, área; las plataformas pasan a `forma: 'poligono'`).
pub fn datos_con_puntos(tipo: &str, d: &Valor, pts: &[[f64; 2]]) -> Valor {
    let mut out = d.clone();
    let (x0, x1, z0, z1) = caja2(pts);
    let p3: Vec<[f64; 2]> = pts.iter().map(|p| [r3(p[0]), r3(p[1])]).collect();
    poner(&mut out, "puntos", de_puntos(&p3));
    poner(&mut out, "sx", num(r3((x1 - x0).max(0.05))));
    poner(&mut out, "sz", num(r3((z1 - z0).max(0.05))));
    poner(&mut out, "area", num(r3(area(pts).abs())));
    if tb(tipo) == "fundacion" {
        poner(&mut out, "forma", super::valor::txt("poligono"));
    }
    out
}

/// Puntos del objeto en el mundo.
pub fn pts_mundo(d: &Valor) -> Vec<[f64; 2]> {
    a_mundo(d, &locales(d))
}

/// Guarda puntos en coordenadas del mundo.
pub fn poner_mundo(tipo: &str, d: &Valor, w: &[[f64; 2]]) -> Valor {
    let pts = a_local(d, w);
    datos_con_puntos(tipo, d, &pts)
}

/// Una plataforma rectangular pasa a polígono (mismo sitio, mismas medidas). El resto, igual.
pub fn a_poligono(tipo: &str, d: &Valor) -> Valor {
    if tb(tipo) == "fundacion" && texto(d, "forma") != "poligono" {
        let mut sin = d.clone();
        poner(&mut sin, "puntos", Valor::Nulo);
        return datos_con_puntos(tipo, d, &locales(&sin));
    }
    d.clone()
}

pub fn mover_punto(tipo: &str, d: &Valor, i: usize, p: [f64; 2]) -> Result<Valor, String> {
    let mut w = pts_mundo(d);
    if i >= w.len() {
        return Err(format!("no hay punto {} (tiene {})", i, w.len()));
    }
    w[i] = p;
    Ok(poner_mundo(tipo, d, &w))
}

/// Añade un punto en el lado `lado` (del punto `lado` al siguiente), a la fracción `t` o en `p`. Devuelve los datos y su índice.
pub fn insertar_punto(
    tipo: &str,
    d: &Valor,
    lado: usize,
    t: f64,
    p: Option<[f64; 2]>,
) -> Result<(Valor, usize), String> {
    let mut w = pts_mundo(d);
    if lado >= w.len() {
        return Err(format!("no hay lado {} (tiene {})", lado, w.len()));
    }
    let a = w[lado];
    let b = w[(lado + 1) % w.len()];
    let q = p.unwrap_or([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    w.insert(lado + 1, q);
    Ok((poner_mundo(tipo, d, &w), lado + 1))
}

pub fn quitar_punto(tipo: &str, d: &Valor, i: usize) -> Result<Valor, String> {
    let mut w = pts_mundo(d);
    if w.len() <= 3 {
        return Err("una forma necesita al menos 3 puntos".to_string());
    }
    if i >= w.len() {
        return Err(format!("no hay punto {} (tiene {})", i, w.len()));
    }
    w.remove(i);
    Ok(poner_mundo(tipo, d, &w))
}

/// Opciones de las formas paramétricas.
#[derive(Debug, Clone, Default)]
pub struct OpForma {
    pub ancho: f64,
    pub fondo: f64,
    pub lados: f64,
    pub puntas: f64,
    pub interno: f64,
    pub radio: f64,
    pub segmentos: f64,
}

/// Forma paramétrica del tamaño y en el centro de la forma actual: rectangulo, poligono (N lados), estrella, triangulo, redondear.
pub fn forma(tipo: &str, d: &Valor, cual: &str, op: &OpForma) -> Result<Valor, String> {
    let pts = locales(d);
    let (x0, x1, z0, z1) = caja2(&pts);
    let (cx, cz) = ((x0 + x1) / 2.0, (z0 + z1) / 2.0);
    let rr = ((x1 - x0).max(z1 - z0) / 2.0).max(0.1);
    let o = |x: f64, def: f64| if x != 0.0 && x.is_finite() { x } else { def };
    let pi = std::f64::consts::PI;
    let mut nuevo: Vec<[f64; 2]> = Vec::new();
    match cual {
        "rectangulo" => {
            let w = o(op.ancho, x1 - x0).max(0.1) / 2.0;
            let f = o(op.fondo, z1 - z0).max(0.1) / 2.0;
            nuevo = vec![
                [cx - w, cz - f],
                [cx + w, cz - f],
                [cx + w, cz + f],
                [cx - w, cz + f],
            ];
        }
        "poligono" | "triangulo" => {
            let k = if cual == "triangulo" {
                3
            } else {
                (o(op.lados, 6.0).round() as i64).clamp(3, 64) as usize
            };
            for j in 0..k {
                let g = -pi / 2.0 + j as f64 * 2.0 * pi / k as f64;
                nuevo.push([cx + rr * g.cos(), cz + rr * g.sin()]);
            }
        }
        "estrella" => {
            let k = (o(op.puntas, 5.0).round() as i64).clamp(3, 32) as usize;
            // interno: proporción del radio exterior, en tanto por uno (0.4) o en % (40); las dos escalas valen y se dicen así
            let v = o(op.interno, 0.45);
            let ri = match v {
                v if v > 0.0 && v <= 1.0 => v,
                v if v > 1.0 && v <= 100.0 => v / 100.0,
                _ => {
                    return Err(format!(
                        "interno = {}: la proporción del radio, de 0.05 a 0.95 (o en %, de 5 a 95)",
                        v
                    ))
                }
            }
            .clamp(0.05, 0.95);
            for j in 0..2 * k {
                let g = -pi / 2.0 + j as f64 * pi / k as f64;
                let r = if j % 2 == 1 { rr * ri } else { rr };
                nuevo.push([cx + r * g.cos(), cz + r * g.sin()]);
            }
        }
        "redondear" => {
            let r = o(op.radio, 0.5).max(0.01);
            let seg = (o(op.segmentos, 4.0).round() as i64).clamp(2, 12) as usize;
            let k = pts.len();
            for j in 0..k {
                let a = pts[(j + k - 1) % k];
                let b = pts[j];
                let c = pts[(j + 1) % k];
                let la = (a[0] - b[0]).hypot(a[1] - b[1]);
                let lc = (c[0] - b[0]).hypot(c[1] - b[1]);
                if la < 1e-9 || lc < 1e-9 {
                    continue;
                }
                let rr2 = r.min(la * 0.45).min(lc * 0.45);
                let p1 = [
                    b[0] + (a[0] - b[0]) / la * rr2,
                    b[1] + (a[1] - b[1]) / la * rr2,
                ];
                let p2 = [
                    b[0] + (c[0] - b[0]) / lc * rr2,
                    b[1] + (c[1] - b[1]) / lc * rr2,
                ];
                for s in 0..=seg {
                    let t = s as f64 / seg as f64;
                    let u = 1.0 - t;
                    nuevo.push([
                        u * u * p1[0] + 2.0 * u * t * b[0] + t * t * p2[0],
                        u * u * p1[1] + 2.0 * u * t * b[1] + t * t * p2[1],
                    ]);
                }
            }
        }
        _ => {
            return Err(format!(
                "forma «{}» desconocida (rectangulo, poligono, estrella, triangulo, redondear)",
                cual
            ))
        }
    }
    if (area(&nuevo) < 0.0) != (area(&pts) < 0.0) {
        nuevo.reverse();
    }
    Ok(datos_con_puntos(tipo, d, &nuevo))
}

/* ───────────── caja de la selección y escalar con ancla ───────────── */

/// Algo que se escala: un objeto del mapa (tipo y datos) o una pieza del mapa base (p, q, s y sus esquinas).
#[derive(Debug, Clone)]
pub struct Ent {
    pub tipo: String,
    pub datos: Option<Valor>,
    pub p: V3,
    pub q: Q,
    pub s: V3,
    /// Esquinas en el mundo (las da el editor con las matrices de lo dibujado; sin ellas se sacan de los datos).
    pub esquinas: Vec<V3>,
    /// Alto abajo y arriba (polígonos; sin él se saca de los datos).
    pub y: Option<(f64, f64)>,
}

impl Ent {
    /// Objeto del mapa a partir de sus datos (como `estadoEnt` del editor).
    pub fn de_datos(tipo: &str, d: &Valor) -> Ent {
        Ent {
            tipo: tipo.to_string(),
            datos: Some(d.clone()),
            p: [n(d, "x", 0.0), n(d, "y", 0.0), n(d, "z", 0.0)],
            q: q_datos(tipo, d),
            s: [n(d, "sx", 1.0), n(d, "sy", 1.0), n(d, "sz", 1.0)],
            esquinas: Vec::new(),
            y: None,
        }
    }
    fn poli(&self) -> bool {
        self.datos.as_ref().is_some_and(|d| es_poli(&self.tipo, d))
    }
    fn y_poli(&self, d: &Valor) -> (f64, f64) {
        if let Some(y) = self.y {
            return y;
        }
        let y0 = n(d, "y", 0.0);
        let alto = match tb(&self.tipo) {
            "fundacion" => n(d, "elevacion", n(d, "sy", 0.5)),
            "habitacion" => n(d, "grosor", 0.1),
            _ => n(d, "grosor", n(d, "sy", 0.2)),
        };
        (y0, y0 + alto.max(0.01))
    }
    fn esquinas_o_datos(&self) -> Vec<V3> {
        if !self.esquinas.is_empty() {
            return self.esquinas.clone();
        }
        // caja de sus medidas: centrada en p si origen = centro; si no, p es el centro de su base
        let centro_y = match &self.datos {
            Some(d) if texto(d, "origen") == "centro" => 0.0,
            Some(_) => self.s[1] / 2.0,
            None => 0.0,
        };
        let c = sumar(self.p, girar_v([0.0, centro_y, 0.0], self.q));
        let defo = self.datos.as_ref().and_then(deformacion);
        let mut out = Vec::with_capacity(8);
        for k in 0..8 {
            let mut l = [
                if k & 1 == 1 { 0.5 } else { -0.5 } * self.s[0],
                if k & 2 == 2 { 0.5 } else { -0.5 } * self.s[1],
                if k & 4 == 4 { 0.5 } else { -0.5 } * self.s[2],
            ];
            if let Some(dd) = &defo {
                l = sumar(l, dd[k]);
            }
            out.push(sumar(c, girar_v(l, self.q)));
        }
        out
    }
}

/// Caja de una selección: origen O y giro q (los del objeto si es uno; si no, los del mapa) y sus mínimos y máximos en esos ejes.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Caja {
    pub o: V3,
    pub q: Q,
    pub mn: V3,
    pub mx: V3,
}

impl Caja {
    pub fn a_mundo(&self, l: V3) -> V3 {
        sumar(girar_v(l, self.q), self.o)
    }
    pub fn a_local(&self, w: V3) -> V3 {
        girar_v(restar(w, self.o), inv(self.q))
    }
}

/// «deformar caja»: los 8 desplazamientos [dx, dy, dz] (m, ejes propios) de las esquinas, índice = x + 2·y + 4·z (0 = lado menor).
/// Gemelas: `deformacion` de api/app/espacio.py y `OODeformar` del editor.
pub fn deformacion(d: &Valor) -> Option<[V3; 8]> {
    let l = d.de("deformar").lista();
    if l.len() != 8 {
        return None;
    }
    let mut out = [[0.0; 3]; 8];
    let mut alguno = false;
    for (k, e) in l.iter().enumerate() {
        let v = super::valor::lista_num(e).filter(|v| v.len() == 3)?;
        out[k] = [v[0], v[1], v[2]];
        alguno |= v.iter().any(|x| x.abs() > 1e-6);
    }
    alguno.then_some(out)
}

/// Esquinas de un objeto en el mundo (con su deformación), en el orden de `deformacion`.
pub fn esquinas(e: &Ent) -> Vec<V3> {
    e.esquinas_o_datos()
}

/// Caja en los ejes del mundo (mínimo y máximo) de una selección.
pub fn caja_mundo(ents: &[Ent]) -> Option<(V3, V3)> {
    caja_en(ents, Q_ID, [0.0; 3]).map(|c| (c.mn, c.mx))
}

pub fn caja(ents: &[Ent]) -> Option<Caja> {
    let primero = ents.first()?;
    let uno = ents.len() == 1;
    let (q, o) = if uno {
        (primero.q, primero.p)
    } else {
        (Q_ID, [0.0; 3])
    };
    caja_en(ents, q, o)
}

fn caja_en(ents: &[Ent], q: Q, o: V3) -> Option<Caja> {
    let mut c = Caja {
        o,
        q,
        mn: [f64::INFINITY; 3],
        mx: [f64::NEG_INFINITY; 3],
    };
    let meter = |w: V3, c: &mut Caja| {
        let l = c.a_local(w);
        for i in 0..3 {
            c.mn[i] = c.mn[i].min(l[i]);
            c.mx[i] = c.mx[i].max(l[i]);
        }
    };
    for e in ents {
        if let (true, Some(d)) = (e.poli(), &e.datos) {
            let (y0, y1) = e.y_poli(d);
            for p in pts_mundo(d) {
                meter([p[0], y0, p[1]], &mut c);
                meter([p[0], y1, p[1]], &mut c);
            }
            continue;
        }
        for w in e.esquinas_o_datos() {
            meter(w, &mut c);
        }
    }
    if !c.mn[0].is_finite() {
        return None;
    }
    Some(c)
}

/// Cómo queda un objeto escalado: datos nuevos (objetos del mapa) o posición y medidas (piezas del mapa base).
#[derive(Debug, Clone, PartialEq)]
pub struct Escalado {
    pub datos: Option<Valor>,
    pub p: V3,
    pub s: V3,
}

/// Aplica los factores F (en los ejes de la caja) con el punto fijo `anc` (en coordenadas de la caja). Igual que `aplicar` del editor.
pub fn aplicar(c: &Caja, ents: &[Ent], f: V3, anc: V3) -> Vec<Escalado> {
    let mapa = |w: V3| -> V3 {
        let l = c.a_local(w);
        c.a_mundo(sumar(por(restar(l, anc), f), anc))
    };
    let mut out = Vec::with_capacity(ents.len());
    for e in ents {
        let b = tb(&e.tipo);
        if let Some(d0) = &e.datos {
            if e.poli() || b == "habitacion" || b == "techo" {
                let p = mapa([n(d0, "x", 0.0), n(d0, "y", 0.0), n(d0, "z", 0.0)]);
                let y = n(d0, "y", 0.0);
                let w: Vec<[f64; 2]> = pts_mundo(d0)
                    .iter()
                    .map(|q| {
                        let m = mapa([q[0], y, q[1]]);
                        [m[0], m[2]]
                    })
                    .collect();
                let mut d1 = d0.clone();
                poner(&mut d1, "x", num(r3(p[0])));
                poner(&mut d1, "y", num(r3(p[1])));
                poner(&mut d1, "z", num(r3(p[2])));
                let mut pts = a_local(&d1, &w);
                if area(&pts) * area(&locales(d0)) < 0.0 {
                    pts.reverse();
                }
                let mut nd = datos_con_puntos(&e.tipo, &d1, &pts);
                let ey = largo(por(girar_v([0.0, 1.0, 0.0], inv(c.q)), f));
                if b == "fundacion" && (ey - 1.0).abs() > 1e-6 {
                    let elev0 =
                        super::valor::num_o(d0, "elevacion").unwrap_or_else(|| n(d0, "sy", 0.5));
                    let elev = r3((elev0 * ey).max(0.02));
                    poner(&mut nd, "elevacion", num(elev));
                    poner(&mut nd, "sy", num(r3((n(d0, "sy", elev) * ey).max(0.02))));
                }
                if b == "habitacion" && (ey - 1.0).abs() > 1e-6 {
                    if let Some(g) = super::valor::num_o(d0, "grosor") {
                        poner(&mut nd, "grosor", num(r3((g * ey).max(0.01))));
                    }
                }
                out.push(Escalado {
                    datos: Some(nd),
                    p,
                    s: e.s,
                });
                continue;
            }
        }
        let p = mapa(e.p);
        let mut s = e.s;
        for (i, si) in s.iter_mut().enumerate() {
            let mut eje = [0.0; 3];
            eje[i] = 1.0;
            let u = girar_v(girar_v(eje, e.q), inv(c.q));
            *si *= largo(por(u, f));
        }
        let datos = e.datos.as_ref().map(|d0| {
            // como ponerEstado del editor (el giro no cambia)
            let mut d = d0.clone();
            poner(&mut d, "x", num(r3(p[0])));
            poner(&mut d, "y", num(r3(p[1])));
            poner(&mut d, "z", num(r3(p[2])));
            if !["nota", "luz", "habitacion", "techo"].contains(&b) {
                poner(&mut d, "sx", num(r3(s[0].max(0.05))));
                poner(&mut d, "sy", num(r3(s[1].max(0.02))));
                poner(&mut d, "sz", num(r3(s[2].max(0.02))));
                if b == "edificio" {
                    poner(
                        &mut d,
                        "alto",
                        num(r3(r3(s[1].max(0.02)) / n(d0, "pisos", 1.0))),
                    );
                }
            }
            if b == "fundacion" {
                let ky = s[1] / if e.s[1] != 0.0 { e.s[1] } else { 1.0 };
                let elev0 =
                    super::valor::num_o(d0, "elevacion").unwrap_or_else(|| n(d0, "sy", 0.5));
                poner(&mut d, "elevacion", num(r3((elev0 * ky).max(0.02))));
            }
            d
        });
        out.push(Escalado { datos, p, s });
    }
    out
}

/// Eje por nombre.
pub fn eje_i(eje: &str) -> Option<usize> {
    match eje {
        "x" => Some(0),
        "y" => Some(1),
        "z" => Some(2),
        _ => None,
    }
}

/// Factores y punto fijo para dejar el eje `eje` de la caja en `valor` m (o sumarle `valor` si `rel`), con el lado `ancla` quieto
/// («min», «centro» o «max»). Devuelve (F, ancla, medida nueva).
pub fn exacto(
    c: &Caja,
    eje: usize,
    valor: f64,
    ancla: &str,
    rel: bool,
) -> Result<(V3, V3, f64), String> {
    if !valor.is_finite() {
        return Err("la medida no es un número".to_string());
    }
    let l = c.mx[eje] - c.mn[eje];
    if l < 1e-4 {
        return Err("la selección no tiene medida en ese eje".to_string());
    }
    let pedido = if rel { l + valor } else { valor };
    // auditoría 2 (medio 13): una medida negativa o cero no se recorta a 5 cm sin avisar: se rechaza
    if pedido <= 0.0 {
        return Err(format!(
            "la medida quedaría en {} m: tiene que ser mayor que 0 (mínimo {} m)",
            r3(pedido),
            MIN
        ));
    }
    let l2 = pedido.max(MIN);
    let mut f = [1.0; 3];
    f[eje] = l2 / l;
    let mut anc = [0.0; 3];
    for i in 0..3 {
        anc[i] = (c.mn[i] + c.mx[i]) / 2.0;
    }
    anc[eje] = match ancla {
        "min" => c.mn[eje],
        "max" => c.mx[eje],
        "centro" => (c.mn[eje] + c.mx[eje]) / 2.0,
        otro => return Err(format!("ancla «{}» desconocida (min, centro, max)", otro)),
    };
    Ok((f, anc, l2))
}

/// Punto fijo de `escalar`: −1 el mínimo, 0 el centro, 1 el máximo de cada eje.
pub fn ancla_de(c: &Caja, a: V3) -> V3 {
    let mut out = [0.0; 3];
    for i in 0..3 {
        out[i] = (c.mn[i] + c.mx[i]) / 2.0 + a[i] * (c.mx[i] - c.mn[i]) / 2.0;
    }
    out
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::json::leer;

    fn d(s: &str) -> Valor {
        leer(s.as_bytes()).unwrap()
    }

    #[test]
    fn rectangulo_a_poligono_de_cinco_y_mover_el_nuevo() {
        let losa = d(r#"{"x":10,"y":0,"z":5,"sx":4,"sz":2,"forma":"rect","elevacion":0.3}"#);
        let p = a_poligono("fundacion", &losa);
        assert_eq!(texto(&p, "forma"), "poligono");
        assert_eq!(
            pts_mundo(&p),
            vec![[8.0, 4.0], [12.0, 4.0], [12.0, 6.0], [8.0, 6.0]]
        );
        let (p2, i) = insertar_punto("fundacion", &p, 1, 0.5, None).unwrap();
        assert_eq!(i, 2);
        assert_eq!(pts_mundo(&p2).len(), 5);
        let p3 = mover_punto("fundacion", &p2, 2, [14.0, 5.0]).unwrap();
        let w = pts_mundo(&p3);
        assert_eq!(w[2], [14.0, 5.0]);
        assert_eq!(w[0], [8.0, 4.0]);
        assert!(quitar_punto("fundacion", &p3, 2).is_ok());
        let tri = d(r#"{"puntos":[[0,0],[1,0],[0,1]]}"#);
        assert!(quitar_punto("habitacion", &tri, 0).is_err());
    }

    #[test]
    fn caja_de_un_objeto_girado_usa_sus_ejes() {
        let e = Ent::de_datos(
            "objeto:caja",
            &d(r#"{"x":1,"y":0,"z":2,"sx":2,"sy":1,"sz":4,"giroY":90}"#),
        );
        let c = caja(&[e]).unwrap();
        assert!((c.mx[0] - c.mn[0] - 2.0).abs() < 1e-9 && (c.mx[2] - c.mn[2] - 4.0).abs() < 1e-9);
        assert!((c.mn[1]).abs() < 1e-9 && (c.mx[1] - 1.0).abs() < 1e-9);
    }

    #[test]
    fn mas_veinte_solo_a_la_derecha_en_tres_objetos() {
        let ents: Vec<Ent> = [0.0, 5.0, 10.0]
            .iter()
            .map(|z| {
                Ent::de_datos(
                    "objeto:caja",
                    &d(&format!(
                        r#"{{"x":0,"y":0,"z":{},"sx":2,"sy":1,"sz":1}}"#,
                        z
                    )),
                )
            })
            .collect();
        let c = caja(&ents).unwrap();
        let (f, anc, l2) = exacto(&c, 0, 20.0, "min", true).unwrap();
        assert!((l2 - 22.0).abs() < 1e-9);
        let r = aplicar(&c, &ents, f, anc);
        for e in &r {
            let dd = e.datos.as_ref().unwrap();
            assert_eq!(n(dd, "sx", 0.0), 22.0);
            assert_eq!(n(dd, "x", 0.0), 10.0); // el lado izquierdo (x = −1) sigue en su sitio
        }
    }

    #[test]
    fn escalar_un_suelo_mueve_sus_puntos() {
        let s = d(r#"{"x":0,"y":0,"z":0,"puntos":[[-1,-1],[1,-1],[1,1],[-1,1]]}"#);
        let e = Ent::de_datos("habitacion", &s);
        let c = caja(std::slice::from_ref(&e)).unwrap();
        let (f, anc, _) = exacto(&c, 2, 6.0, "max", false).unwrap();
        let r = aplicar(&c, &[e], f, anc);
        let dd = r[0].datos.as_ref().unwrap();
        let w = pts_mundo(dd);
        let zs: Vec<f64> = w.iter().map(|p| p[1]).collect();
        assert!((zs.iter().cloned().fold(f64::INFINITY, f64::min) + 5.0).abs() < 1e-9);
        assert!((zs.iter().cloned().fold(f64::NEG_INFINITY, f64::max) - 1.0).abs() < 1e-9);
        assert_eq!(n(dd, "sz", 0.0), 6.0);
    }

    #[test]
    fn formas_parametricas() {
        let s = d(
            r#"{"x":0,"z":0,"sx":4,"sz":4,"forma":"poligono","puntos":[[-2,-2],[2,-2],[2,2],[-2,2]]}"#,
        );
        let op = OpForma {
            lados: 6.0,
            ..Default::default()
        };
        assert_eq!(
            locales(&forma("fundacion", &s, "poligono", &op).unwrap()).len(),
            6
        );
        let op = OpForma {
            puntas: 5.0,
            interno: 40.0,
            ..Default::default()
        };
        assert_eq!(
            locales(&forma("fundacion", &s, "estrella", &op).unwrap()).len(),
            10
        );
        let op = OpForma {
            radio: 0.5,
            segmentos: 3.0,
            ..Default::default()
        };
        assert_eq!(
            locales(&forma("fundacion", &s, "redondear", &op).unwrap()).len(),
            16
        );
        assert!(forma("fundacion", &s, "corazon", &op).is_err());
    }
}
