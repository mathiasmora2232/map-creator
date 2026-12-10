//! Terreno del editor en la exportación (informe de Unity del 2026-12-09, puntos 4 y 8).
//!
//! El editor exporta el terreno como una malla `Terreno` con su color en los colores de vértice y la grilla en `extras.oo_terreno`
//! (`x0`, `z0`, `paso`, `nx`, `nz`). Unity (URP Lit, Standard) no dibuja colores de vértice, así que:
//! - [`hornear`]: pasa esos colores a una textura PNG de `nx × nz` píxeles (un píxel por vértice de la grilla), le pone UV y deja el
//!   material `Terreno` con esa textura;
//! - [`Alturas`]: las alturas de la grilla, para saber la pendiente del suelo debajo de un objeto.

use crate::gltf::{Escena, Imagen, Material};
use crate::json::{self, Valor};
use crate::mat;
use crate::png;

/// Más píxeles que esto no se hornean (un terreno de 2048 × 2048 ya son 16 MB sin comprimir).
pub const MAX_PIXELES: usize = 2048 * 2048;

/// La grilla del terreno, de `extras.oo_terreno`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rejilla {
    pub x0: f64,
    pub z0: f64,
    pub paso: f64,
    pub nx: usize,
    pub nz: usize,
}

impl Rejilla {
    pub fn de_extras(extras: &str) -> Option<Rejilla> {
        let v = json::leer(extras.as_bytes()).ok()?;
        let t = v.de("oo_terreno");
        let nx = t.de("nx").num()?;
        let nz = t.de("nz").num()?;
        let paso = t.de("paso").num()?;
        if !(nx >= 2.0 && nz >= 2.0 && paso > 0.0) {
            return None;
        }
        Some(Rejilla {
            x0: t.de("x0").num()?,
            z0: t.de("z0").num()?,
            paso,
            nx: nx as usize,
            nz: nz as usize,
        })
    }
    /// Celda (i, j) más cercana a un punto, si cae dentro.
    fn celda(&self, x: f64, z: f64) -> Option<(usize, usize)> {
        let i = ((x - self.x0) / self.paso).round();
        let j = ((z - self.z0) / self.paso).round();
        (i >= 0.0 && j >= 0.0 && (i as usize) < self.nx && (j as usize) < self.nz)
            .then_some((i as usize, j as usize))
    }
}

/// El nodo del terreno (el que tiene `oo_terreno` y malla) y su grilla.
pub fn buscar(e: &Escena) -> Option<(usize, Rejilla)> {
    e.nodos.iter().enumerate().find_map(|(i, n)| {
        if n.malla.is_none() || !n.extras.contains("oo_terreno") {
            return None;
        }
        Rejilla::de_extras(&n.extras).map(|r| (i, r))
    })
}

/// Hornea los colores de vértice del terreno en una textura (`Terreno.png`) y deja su material con nombre `Terreno`. Los vértices que
/// no caen en la grilla (faldones) toman el color del píxel más cercano. Devuelve el índice del material, o `None` si no hay terreno
/// con colores.
pub fn hornear(e: &mut Escena) -> Option<usize> {
    let (ni, r) = buscar(e)?;
    let mi = e.nodos[ni].malla?;
    let pixeles = r.nx.checked_mul(r.nz)?;
    if pixeles > MAX_PIXELES || !e.mallas[mi].prims.iter().any(|p| !p.col.is_empty()) {
        return None;
    }
    let mundo = e.mundos()[ni];
    // color de cada píxel: el de los vértices que caen en esa celda
    let mut px = vec![0u8; pixeles * 4];
    let mut lleno = vec![false; pixeles];
    let a8 = |c: f64| (c.clamp(0.0, 1.0) * 255.0).round() as u8;
    for p in &e.mallas[mi].prims {
        for (k, v) in p.pos.iter().enumerate() {
            let Some(c) = p.col.get(k) else { continue };
            let w = mat::punto(&mundo, [v[0] as f64, v[1] as f64, v[2] as f64]);
            let Some((i, j)) = r.celda(w[0], w[2]) else {
                continue;
            };
            let q = j * r.nx + i;
            if lleno[q] {
                continue;
            }
            lleno[q] = true;
            px[q * 4] = a8(mat::a_srgb(c[0] as f64));
            px[q * 4 + 1] = a8(mat::a_srgb(c[1] as f64));
            px[q * 4 + 2] = a8(mat::a_srgb(c[2] as f64));
            px[q * 4 + 3] = a8(c[3] as f64);
        }
    }
    if !lleno.iter().any(|&x| x) {
        return None;
    }
    // huecos (celdas sin vértice): el vecino de la izquierda o de arriba ya lleno, en dos pasadas
    for _ in 0..2 {
        for q in 0..pixeles {
            if lleno[q] {
                continue;
            }
            let (i, j) = (q % r.nx, q / r.nx);
            let vecinos = [
                (i > 0).then(|| q - 1),
                (i + 1 < r.nx).then(|| q + 1),
                (j > 0).then(|| q - r.nx),
                (j + 1 < r.nz).then(|| q + r.nx),
            ];
            if let Some(o) = vecinos.into_iter().flatten().find(|&o| lleno[o]) {
                let (a, b) = (o * 4, q * 4);
                px.copy_within(a..a + 4, b);
                lleno[q] = true;
            }
        }
    }
    let datos = png::rgba(r.nx, r.nz, &px)?;
    let mut archivo = "Terreno.png".to_string();
    let mut k = 2;
    while e
        .imagenes
        .iter()
        .any(|x| x.archivo.eq_ignore_ascii_case(&archivo))
    {
        archivo = format!("Terreno_{k}.png");
        k += 1;
    }
    let img = e.imagenes.len();
    e.imagenes.push(Imagen {
        archivo,
        mime: "image/png".into(),
        datos,
    });
    // material del terreno, con la textura y en blanco para no teñirla. Si el que tenía solo lo usa el terreno se cambia ahí mismo
    // (sin dejar un material de más con el mismo nombre en el FBX); si no, una copia.
    let viejo = e.mallas[mi]
        .prims
        .iter()
        .find_map(|p| p.material)
        .filter(|&m| m < e.materiales.len());
    let solo_terreno = viejo.is_some_and(|v| {
        e.mallas
            .iter()
            .enumerate()
            .all(|(k, m)| k == mi || m.prims.iter().all(|p| p.material != Some(v)))
    });
    let base = viejo
        .and_then(|m| e.materiales.get(m).cloned())
        .unwrap_or_default();
    let mut nombre = "Terreno".to_string();
    let mut k = 2;
    while e
        .materiales
        .iter()
        .enumerate()
        .any(|(i, m)| !(solo_terreno && Some(i) == viejo) && m.nombre.eq_ignore_ascii_case(&nombre))
    {
        nombre = format!("Terreno_{k}");
        k += 1;
    }
    let mt = Material {
        nombre,
        color: [1.0, 1.0, 1.0, base.color[3]],
        textura: Some(img),
        normal: None,
        ..base
    };
    let nuevo = match viejo {
        Some(v) if solo_terreno => {
            e.materiales[v] = mt;
            v
        }
        _ => {
            e.materiales.push(mt);
            e.materiales.len() - 1
        }
    };
    // UV al centro de cada píxel; fuera los colores de vértice
    let (ancho, alto) = (r.nx as f64, r.nz as f64);
    for p in &mut e.mallas[mi].prims {
        if p.col.is_empty() {
            continue;
        }
        p.uv = p
            .pos
            .iter()
            .map(|v| {
                let w = mat::punto(&mundo, [v[0] as f64, v[1] as f64, v[2] as f64]);
                let u = ((w[0] - r.x0) / r.paso + 0.5) / ancho;
                let t = ((w[2] - r.z0) / r.paso + 0.5) / alto;
                [u as f32, t as f32]
            })
            .collect();
        p.col.clear();
        p.material = Some(nuevo);
    }
    Some(nuevo)
}

/// Alturas de la grilla del terreno (en el mundo), para medir pendientes.
#[derive(Debug, Clone)]
pub struct Alturas {
    pub r: Rejilla,
    h: Vec<Option<f64>>,
}

impl Alturas {
    pub fn de(e: &Escena) -> Option<Alturas> {
        let (ni, r) = buscar(e)?;
        let mi = e.nodos[ni].malla?;
        let mundo = e.mundos()[ni];
        let mut h = vec![None; r.nx.checked_mul(r.nz)?];
        for p in &e.mallas[mi].prims {
            for v in &p.pos {
                let w = mat::punto(&mundo, [v[0] as f64, v[1] as f64, v[2] as f64]);
                // solo los vértices que están justo en la grilla (los faldones de los bordes no)
                let (fi, fj) = ((w[0] - r.x0) / r.paso, (w[2] - r.z0) / r.paso);
                if (fi - fi.round()).abs() > 0.01 || (fj - fj.round()).abs() > 0.01 {
                    continue;
                }
                if let Some((i, j)) = r.celda(w[0], w[2]) {
                    let q = &mut h[j * r.nx + i];
                    *q = Some(q.map_or(w[1], |y: f64| y.max(w[1])));
                }
            }
        }
        Some(Alturas { r, h })
    }
    fn en(&self, i: usize, j: usize) -> Option<f64> {
        self.h.get(j * self.r.nx + i).copied().flatten()
    }
    /// Altura del terreno y pendiente en grados en (x, z), con la celda que lo contiene. `None` fuera del terreno.
    pub fn pendiente(&self, x: f64, z: f64) -> Option<(f64, f64)> {
        let (fi, fj) = ((x - self.r.x0) / self.r.paso, (z - self.r.z0) / self.r.paso);
        if fi < 0.0 || fj < 0.0 {
            return None;
        }
        let (i, j) = (
            (fi.floor() as usize).min(self.r.nx - 2),
            (fj.floor() as usize).min(self.r.nz - 2),
        );
        if fi > (self.r.nx - 1) as f64 || fj > (self.r.nz - 1) as f64 {
            return None;
        }
        let (h00, h10, h01, h11) = (
            self.en(i, j)?,
            self.en(i + 1, j)?,
            self.en(i, j + 1)?,
            self.en(i + 1, j + 1)?,
        );
        let (tx, tz) = (
            (fi - i as f64).clamp(0.0, 1.0),
            (fj - j as f64).clamp(0.0, 1.0),
        );
        let y = h00 * (1.0 - tx) * (1.0 - tz)
            + h10 * tx * (1.0 - tz)
            + h01 * (1.0 - tx) * tz
            + h11 * tx * tz;
        let gx = ((h10 - h00) * (1.0 - tz) + (h11 - h01) * tz) / self.r.paso;
        let gz = ((h01 - h00) * (1.0 - tx) + (h11 - h10) * tx) / self.r.paso;
        Some((y, gx.hypot(gz).atan().to_degrees()))
    }
}

/// `true` si el JSON de extras trae el bloque `oo_terreno` (sin leerlo entero).
pub fn es_terreno(extras: &Valor) -> bool {
    !extras.de("oo_terreno").es_nulo()
}

#[cfg(test)]
pub(crate) mod pruebas {
    use super::*;
    use crate::gltf::{Malla, Nodo, Primitiva};

    /// Terreno de prueba: grilla 4 × 3 con paso 2 desde (-4, -2); altura = `pend` · x (una ladera hacia +X); color por columna.
    pub fn escena_terreno(pend: f64) -> Escena {
        let (nx, nz, paso, x0, z0) = (4usize, 3usize, 2.0, -4.0, -2.0);
        let mut pr = Primitiva::default();
        for j in 0..nz {
            for i in 0..nx {
                let (x, z) = (x0 + i as f64 * paso, z0 + j as f64 * paso);
                pr.pos.push([x as f32, (pend * x) as f32, z as f32]);
                pr.nor.push([0.0, 1.0, 0.0]);
                pr.col
                    .push([i as f32 / 3.0, 0.5, 1.0 - i as f32 / 3.0, 1.0]);
            }
        }
        for j in 0..nz - 1 {
            for i in 0..nx - 1 {
                let q = (j * nx + i) as u32;
                pr.ind.extend_from_slice(&[
                    q,
                    q + nx as u32,
                    q + 1,
                    q + 1,
                    q + nx as u32,
                    q + nx as u32 + 1,
                ]);
            }
        }
        pr.material = Some(0);
        Escena {
            nodos: vec![
                Nodo {
                    nombre: "Mapa".into(),
                    padre: None,
                    local: mat::IDENTIDAD,
                    malla: None,
                    extras: String::new(),
                    piel: None,
                },
                Nodo {
                    nombre: "Terreno".into(),
                    padre: Some(0),
                    local: mat::IDENTIDAD,
                    malla: Some(0),
                    extras: format!(
                        "{{\"oo_terreno\":{{\"x0\":{x0},\"z0\":{z0},\"paso\":{paso},\"nx\":{nx},\"nz\":{nz}}}}}"
                    ),
                    piel: None,
                },
            ],
            mallas: vec![Malla {
                nombre: "Terreno".into(),
                prims: vec![pr],
            }],
            materiales: vec![Material {
                nombre: "Material_7".into(),
                ..Material::default()
            }],
            ..Escena::default()
        }
    }

    #[test]
    fn hornea_los_colores_en_una_textura() {
        let mut e = escena_terreno(0.0);
        let m = hornear(&mut e);
        assert_eq!(
            m,
            Some(0),
            "el material solo lo usaba el terreno: se cambia ahí mismo"
        );
        assert_eq!(e.materiales.len(), 1);
        let mt = &e.materiales[0];
        assert_eq!(mt.nombre, "Terreno");
        assert_eq!(mt.textura, Some(0));
        assert_eq!(mt.color, [1.0, 1.0, 1.0, 1.0]);
        let pr = &e.mallas[0].prims[0];
        assert!(pr.col.is_empty(), "sin colores de vértice");
        assert_eq!(pr.material, Some(0));
        assert_eq!(pr.uv.len(), pr.pos.len());
        // vértice (i=0, j=0) → centro del píxel (0, 0); (i=3, j=2) → centro del (3, 2)
        assert!((pr.uv[0][0] - 0.125).abs() < 1e-6 && (pr.uv[0][1] - 1.0 / 6.0).abs() < 1e-6);
        assert!((pr.uv[11][0] - 0.875).abs() < 1e-6 && (pr.uv[11][1] - 5.0 / 6.0).abs() < 1e-6);
        let (w, h, px) = png::leer_rgba(&e.imagenes[0].datos).unwrap_or_default();
        assert_eq!((w, h), (4, 3));
        assert_eq!(e.imagenes[0].archivo, "Terreno.png");
        // columna 0: rojo 0, azul 255 (sRGB de 1); columna 3: rojo 255, azul 0
        assert_eq!(&px[0..4], &[0, 188, 255, 255]);
        assert_eq!(&px[12..16], &[255, 188, 0, 255]);
    }

    #[test]
    fn material_compartido_se_copia() {
        // otra malla usa el mismo material, que ya se llama «Terreno»: el terreno se lleva una copia con nombre propio
        let mut e = escena_terreno(0.0);
        e.materiales[0].nombre = "Terreno".into();
        let mut otra = e.mallas[0].clone();
        otra.prims[0].col.clear();
        e.mallas.push(otra);
        assert_eq!(hornear(&mut e), Some(1));
        assert_eq!(e.materiales[0].textura, None);
        assert_eq!(e.materiales[1].nombre, "Terreno_2");
        assert_eq!(e.mallas[1].prims[0].material, Some(0));
    }

    #[test]
    fn sin_colores_no_hornea() {
        let mut e = escena_terreno(0.0);
        e.mallas[0].prims[0].col.clear();
        assert_eq!(hornear(&mut e), None);
        assert!(e.imagenes.is_empty());
    }

    #[test]
    fn pendiente_de_una_ladera() {
        // altura = x → 45°
        let a = Alturas::de(&escena_terreno(1.0));
        let (y, g) = a
            .as_ref()
            .and_then(|a| a.pendiente(-1.0, 0.0))
            .unwrap_or((f64::NAN, f64::NAN));
        assert!(
            (y + 1.0).abs() < 1e-9 && (g - 45.0).abs() < 1e-6,
            "y={y} g={g}"
        );
        let llano = Alturas::de(&escena_terreno(0.0));
        assert_eq!(
            llano.and_then(|a| a.pendiente(0.5, 0.5)).map(|x| x.1),
            Some(0.0)
        );
        // fuera del terreno
        assert_eq!(a.and_then(|a| a.pendiente(50.0, 0.0)), None);
    }
}
