//! Compara la respuesta de Python con la de Rust. Da una lista corta y legible de diferencias (vacía = iguales).
//!
//! - Estado HTTP y tipo de contenido (sin el «; charset=…»).
//! - JSON: por valor, sin importar el orden de las claves; los decimales con un margen pequeño por el redondeo.
//! - Lo demás: byte a byte.

use serde_json::Value;

/// Diferencias que se apuntan como mucho por respuesta.
const MAX: usize = 20;

/// Una respuesta, para compararla.
pub struct Lado<'a> {
    pub estado: u16,
    pub tipo: &'a str,
    pub cuerpo: &'a [u8],
}

fn tipo_base(t: &str) -> String {
    t.split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

/// Compara la respuesta de Python (`a`) con la de Rust (`b`).
pub fn comparar(a: &Lado, b: &Lado) -> Vec<String> {
    let mut d = Vec::new();
    if a.estado != b.estado {
        d.push(format!("estado: Python {} · Rust {}", a.estado, b.estado));
    }
    let (ta, tb) = (tipo_base(a.tipo), tipo_base(b.tipo));
    if ta != tb {
        d.push(format!("tipo: Python «{ta}» · Rust «{tb}»"));
    }
    match (
        serde_json::from_slice::<Value>(a.cuerpo),
        serde_json::from_slice::<Value>(b.cuerpo),
    ) {
        (Ok(va), Ok(vb)) if ta.contains("json") || tb.contains("json") => {
            valores("$", &va, &vb, &mut d)
        }
        _ => {
            if a.cuerpo != b.cuerpo {
                d.push(format!(
                    "cuerpo distinto: Python {} bytes · Rust {} bytes",
                    a.cuerpo.len(),
                    b.cuerpo.len()
                ));
            }
        }
    }
    d.truncate(MAX);
    d
}

fn corto(v: &Value) -> String {
    let t = v.to_string();
    if t.chars().count() > 60 {
        format!("{}…", t.chars().take(60).collect::<String>())
    } else {
        t
    }
}

fn valores(ruta: &str, a: &Value, b: &Value, d: &mut Vec<String>) {
    if d.len() >= MAX {
        return;
    }
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for (k, va) in x {
                match y.get(k) {
                    Some(vb) => valores(&format!("{ruta}.{k}"), va, vb, d),
                    None => d.push(format!("{ruta}.{k}: falta en Rust")),
                }
            }
            for k in y.keys().filter(|k| !x.contains_key(*k)) {
                d.push(format!("{ruta}.{k}: sobra en Rust"));
            }
        }
        (Value::Array(x), Value::Array(y)) => {
            if x.len() != y.len() {
                d.push(format!(
                    "{ruta}: Python {} elementos · Rust {}",
                    x.len(),
                    y.len()
                ));
            }
            for (i, (va, vb)) in x.iter().zip(y).enumerate() {
                valores(&format!("{ruta}[{i}]"), va, vb, d);
            }
        }
        (Value::Number(x), Value::Number(y)) => {
            let iguales = match (x.as_f64(), y.as_f64()) {
                (Some(p), Some(q)) => (p - q).abs() <= 1e-9 * p.abs().max(q.abs()).max(1.0),
                _ => x == y,
            };
            if !iguales {
                d.push(format!("{ruta}: Python {x} · Rust {y}"));
            }
        }
        _ => {
            if a != b {
                d.push(format!("{ruta}: Python {} · Rust {}", corto(a), corto(b)));
            }
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn lado<'a>(estado: u16, tipo: &'a str, cuerpo: &'a str) -> Lado<'a> {
        Lado {
            estado,
            tipo,
            cuerpo: cuerpo.as_bytes(),
        }
    }

    #[test]
    fn json_igual_aunque_cambie_el_orden_y_el_redondeo() {
        let a = lado(
            200,
            "application/json",
            r#"{"a":1,"b":[0.1,{"c":"x"}],"d":0.30000000000000004}"#,
        );
        let b = lado(
            200,
            "application/json; charset=utf-8",
            r#"{"d":0.3,"b":[0.1,{"c":"x"}],"a":1.0}"#,
        );
        assert!(comparar(&a, &b).is_empty());
    }

    #[test]
    fn encuentra_cada_diferencia_con_su_ruta() {
        let a = lado(
            200,
            "application/json",
            r#"{"a":1,"b":[1,2],"c":"x","e":true}"#,
        );
        let b = lado(
            503,
            "application/json",
            r#"{"a":2,"b":[1],"c":"y","f":null}"#,
        );
        let d = comparar(&a, &b);
        assert!(
            d.iter()
                .any(|x| x.starts_with("estado: Python 200 · Rust 503")),
            "{d:?}"
        );
        assert!(d.iter().any(|x| x == "$.a: Python 1 · Rust 2"), "{d:?}");
        assert!(
            d.iter().any(|x| x == "$.b: Python 2 elementos · Rust 1"),
            "{d:?}"
        );
        assert!(d.iter().any(|x| x == "$.e: falta en Rust"), "{d:?}");
        assert!(d.iter().any(|x| x == "$.f: sobra en Rust"), "{d:?}");
    }

    #[test]
    fn texto_byte_a_byte_y_tipo() {
        assert!(comparar(
            &lado(200, "text/plain", "hola"),
            &lado(200, "text/plain; charset=utf-8", "hola")
        )
        .is_empty());
        let d = comparar(
            &lado(200, "text/plain", "hola"),
            &lado(200, "text/html", "adiós"),
        );
        assert_eq!(d.len(), 2, "{d:?}");
    }

    #[test]
    fn no_apunta_mas_de_veinte() {
        let a: Vec<i32> = (0..100).collect();
        let b: Vec<i32> = (0..100).map(|x| x + 1).collect();
        let (a, b) = (
            serde_json::to_string(&a).unwrap_or_default(),
            serde_json::to_string(&b).unwrap_or_default(),
        );
        assert_eq!(
            comparar(
                &lado(200, "application/json", &a),
                &lado(200, "application/json", &b)
            )
            .len(),
            MAX
        );
    }
}
