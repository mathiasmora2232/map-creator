//! Parámetros de un personaje (el JSON pequeño que se guarda): tabla de rangos y valores por defecto en `parametros.json`, la misma
//! que leen el servidor (copia en `api/personajes/parametros.json`) y la página del creador. Lo que falta toma el valor por defecto y
//! lo que se sale del rango se recorta: un JSON viejo o incompleto siempre arma un personaje.

use crate::json::{self, Valor};
use std::collections::BTreeMap;

/// La tabla (rangos, listas de estilos, prendas y animaciones).
pub const TABLA: &str = include_str!("parametros.json");

/// Una prenda o accesorio puesto.
#[derive(Debug, Clone, PartialEq)]
pub struct Prenda {
    pub pieza: String,
    /// color principal (sRGB 0-1)
    pub color: [f64; 3],
    /// segundo color (bandas, suela, cremallera…)
    pub color2: Option<[f64; 3]>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Personaje {
    /// cuerpo y cara: nombre → valor ya recortado a su rango
    pub v: BTreeMap<String, f64>,
    pub piel: [f64; 3],
    pub ojos: [f64; 3],
    pub pelo_color: [f64; 3],
    pub barba_color: [f64; 3],
    pub pelo: String,
    pub barba: String,
    pub ropa: Vec<Prenda>,
    pub animacion: String,
}

/// Rango de un parámetro numérico: (mínimo, máximo, por defecto).
pub fn rango(nombre: &str) -> Option<(f64, f64, f64)> {
    let t = json::leer(TABLA.as_bytes()).ok()?;
    for grupo in ["cuerpo", "cara"] {
        for f in t.de(grupo).lista() {
            if f.en(0).texto() == Some(nombre) {
                return Some((f.en(1).num()?, f.en(2).num()?, f.en(3).num()?));
            }
        }
    }
    None
}

/// `#rrggbb` → sRGB 0-1
pub fn color_hex(s: &str) -> Option<[f64; 3]> {
    let h = s.trim().trim_start_matches('#');
    if h.len() != 6 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let n = u32::from_str_radix(h, 16).ok()?;
    Some([
        ((n >> 16) & 255) as f64 / 255.0,
        ((n >> 8) & 255) as f64 / 255.0,
        (n & 255) as f64 / 255.0,
    ])
}

fn lista_textos(v: &Valor) -> Vec<String> {
    v.lista()
        .iter()
        .filter_map(|x| x.texto().map(str::to_string))
        .collect()
}

impl Personaje {
    /// Valor de un parámetro (el de por defecto si no existe).
    pub fn f(&self, nombre: &str) -> f64 {
        self.v.get(nombre).copied().unwrap_or(0.5)
    }

    pub fn tiene(&self, pieza: &str) -> bool {
        self.ropa.iter().any(|p| p.pieza == pieza)
    }

    pub fn prenda(&self, pieza: &str) -> Option<&Prenda> {
        self.ropa.iter().find(|p| p.pieza == pieza)
    }

    /// El personaje por defecto (todos los valores de la tabla).
    pub fn defecto() -> Personaje {
        Self::desde_valor(&Valor::Nulo)
    }

    /// Lee el JSON de un personaje. Solo falla si no es JSON.
    pub fn desde_json(b: &[u8]) -> Result<Personaje, json::ErrorJson> {
        Ok(Self::desde_valor(&json::leer(b)?))
    }

    pub fn desde_valor(j: &Valor) -> Personaje {
        let t = json::leer(TABLA.as_bytes()).unwrap_or(Valor::Nulo);
        let mut v = BTreeMap::new();
        for grupo in ["cuerpo", "cara"] {
            for f in t.de(grupo).lista() {
                let (Some(n), Some(a), Some(b), Some(d)) =
                    (f.en(0).texto(), f.en(1).num(), f.en(2).num(), f.en(3).num())
                else {
                    continue;
                };
                let x = j
                    .de(grupo)
                    .de(n)
                    .num()
                    .filter(|x| x.is_finite())
                    .unwrap_or(d);
                v.insert(n.to_string(), x.clamp(a, b));
            }
        }
        let mut colores = BTreeMap::new();
        for f in t.de("colores").lista() {
            if let (Some(n), Some(d)) = (f.en(0).texto(), f.en(1).texto()) {
                let c = j.de("colores").de(n).texto().and_then(color_hex);
                colores.insert(n.to_string(), c.or_else(|| color_hex(d)));
            }
        }
        let col = |n: &str, d: [f64; 3]| colores.get(n).copied().flatten().unwrap_or(d);
        let pelo_color = col("pelo", [0.23, 0.16, 0.12]);
        let estilos_pelo = lista_textos(t.de("pelo"));
        let estilos_barba = lista_textos(t.de("barba"));
        let elegir = |lista: &[String], x: Option<&str>, d: &str| {
            x.filter(|s| lista.iter().any(|e| e == s))
                .unwrap_or(d)
                .to_string()
        };
        // pieza → (zona, color por defecto); una pieza por zona (la última que llega)
        let piezas: BTreeMap<String, (String, [f64; 3])> = t
            .de("ropa")
            .lista()
            .iter()
            .filter_map(|f| {
                Some((
                    f.en(0).texto()?.to_string(),
                    (f.en(1).texto()?.to_string(), color_hex(f.en(2).texto()?)?),
                ))
            })
            .collect();
        let mut ropa: Vec<Prenda> = Vec::new();
        for p in j.de("ropa").lista().iter().take(16) {
            // {"pieza": "gorra", "color": "#…"} o solo "gorra"
            let Some(nombre) = p.de("pieza").texto().or_else(|| p.texto()) else {
                continue;
            };
            let Some((zona, defecto)) = piezas.get(nombre) else {
                continue;
            };
            ropa.retain(|x| piezas.get(&x.pieza).is_none_or(|(z, _)| z != zona));
            ropa.push(Prenda {
                pieza: nombre.to_string(),
                color: p
                    .de("color")
                    .texto()
                    .and_then(color_hex)
                    .unwrap_or(*defecto),
                color2: p.de("color2").texto().and_then(color_hex),
            });
        }
        let anims = lista_textos(t.de("animaciones"));
        Personaje {
            v,
            piel: col("piel", [0.79, 0.6, 0.47]),
            ojos: col("ojos", [0.35, 0.23, 0.13]),
            pelo_color,
            barba_color: col("barba", pelo_color),
            pelo: elegir(&estilos_pelo, j.de("pelo").texto(), "corto"),
            barba: elegir(&estilos_barba, j.de("barba").texto(), "ninguna"),
            ropa,
            animacion: elegir(&anims, j.de("animacion").texto(), "quieto"),
        }
    }
}
