//! Ayudas sobre `json::Valor` para las operaciones: leer números con valor por defecto, poner y quitar campos, escribir JSON
//! (compacto, como `JSON.stringify`) y redondear como el editor (`r3`, `Math.round`).

use crate::json::Valor;

/// `Math.round` de JavaScript: la mitad sube (hacia +∞), también en los negativos (−0,5 → −0).
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// `r3` del editor: tres decimales.
pub fn r3(x: f64) -> f64 {
    let r = js_round(x * 1000.0) / 1000.0;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

/// Ángulo en (−180, 180] con tres decimales (`normAng` del editor).
pub fn norm_ang(a: f64) -> f64 {
    r3(((a + 180.0) % 360.0 + 360.0) % 360.0 - 180.0)
}

/// Número de un campo, o `def` si falta o no es un número (`+d.x || 0` del editor: 0 y NaN también dan `def`).
pub fn n(v: &Valor, clave: &str, def: f64) -> f64 {
    match v.de(clave) {
        Valor::Num(x) if x.is_finite() && *x != 0.0 => *x,
        Valor::Texto(t) => t
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|x| x.is_finite() && *x != 0.0)
            .unwrap_or(def),
        Valor::Bool(true) => 1.0,
        _ => def,
    }
}

/// Número que puede valer 0 (o `None` si falta).
pub fn num_o(v: &Valor, clave: &str) -> Option<f64> {
    match v.de(clave) {
        Valor::Num(x) if x.is_finite() => Some(*x),
        Valor::Texto(t) => t.trim().parse::<f64>().ok().filter(|x| x.is_finite()),
        _ => None,
    }
}

pub fn texto(v: &Valor, clave: &str) -> String {
    v.de(clave).texto().unwrap_or("").to_string()
}

pub fn obj() -> Valor {
    Valor::Objeto(Vec::new())
}

pub fn num(x: f64) -> Valor {
    Valor::Num(if x == 0.0 { 0.0 } else { x })
}

pub fn txt(s: &str) -> Valor {
    Valor::Texto(s.to_string())
}

/// Pone `clave` en un objeto (si no es un objeto, lo convierte en uno). Mantiene el orden de las claves que ya estaban.
pub fn poner(v: &mut Valor, clave: &str, x: Valor) {
    if !matches!(v, Valor::Objeto(_)) {
        *v = obj();
    }
    if let Valor::Objeto(l) = v {
        if let Some(par) = l.iter_mut().find(|(k, _)| k == clave) {
            par.1 = x;
        } else {
            l.push((clave.to_string(), x));
        }
    }
}

pub fn quitar(v: &mut Valor, clave: &str) {
    if let Valor::Objeto(l) = v {
        l.retain(|(k, _)| k != clave);
    }
}

pub fn tiene(v: &Valor, clave: &str) -> bool {
    matches!(v, Valor::Objeto(l) if l.iter().any(|(k, _)| k == clave))
}

/// Cambia el campo `clave` (lo crea como objeto vacío si falta o si `v` no es un objeto) con `f`.
pub fn en_campo(v: &mut Valor, clave: &str, f: impl FnOnce(&mut Valor)) {
    if !matches!(v, Valor::Objeto(_)) {
        *v = obj();
    }
    if let Valor::Objeto(l) = v {
        let i = match l.iter().position(|(k, _)| k == clave) {
            Some(i) => i,
            None => {
                l.push((clave.to_string(), obj()));
                l.len() - 1
            }
        };
        f(&mut l[i].1);
    }
}

pub fn lista_num(v: &Valor) -> Option<Vec<f64>> {
    let l = v.lista();
    if l.is_empty() && !matches!(v, Valor::Lista(_)) {
        return None;
    }
    l.iter()
        .map(|x| x.num().filter(|n| n.is_finite()))
        .collect()
}

pub fn de_nums(v: &[f64]) -> Valor {
    Valor::Lista(v.iter().map(|x| num(*x)).collect())
}

/// Puntos [[x, z], …] (acepta también {x, z}).
pub fn puntos(v: &Valor) -> Option<Vec<[f64; 2]>> {
    let l = v.lista();
    if l.is_empty() {
        return None;
    }
    let mut out = Vec::with_capacity(l.len());
    for p in l {
        let (x, z) = match p {
            Valor::Lista(_) => (p.en(0).num(), p.en(1).num()),
            Valor::Objeto(_) => (p.de("x").num(), p.de("z").num()),
            _ => (None, None),
        };
        out.push([x.unwrap_or(0.0), z.unwrap_or(0.0)]);
    }
    Some(out)
}

pub fn de_puntos(p: &[[f64; 2]]) -> Valor {
    Valor::Lista(
        p.iter()
            .map(|q| Valor::Lista(vec![num(q[0]), num(q[1])]))
            .collect(),
    )
}

/// Número como lo escribe `JSON.stringify` (−0 pasa a 0; sin NaN ni infinitos: `null`).
pub fn escribir_num(out: &mut String, x: f64) {
    if !x.is_finite() {
        out.push_str("null");
        return;
    }
    let x = if x == 0.0 { 0.0 } else { x };
    let a = x.abs();
    if a != 0.0 && !(1e-6..1e21).contains(&a) {
        // JavaScript usa exponente por debajo de 1e-6 y desde 1e21: 1e-7, 1.5e+21
        let s = format!("{:e}", x);
        let (m, e) = s.split_once('e').unwrap_or((&s, "0"));
        let e: i32 = e.parse().unwrap_or(0);
        out.push_str(m);
        out.push('e');
        if e >= 0 {
            out.push('+');
        }
        out.push_str(&e.to_string());
        return;
    }
    out.push_str(&format!("{}", x));
}

/// Texto como `JSON.stringify` (escapa comillas, barra, \b \f \n \r \t y el resto de controles como \u00xx).
pub fn escribir_texto(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// JSON compacto, igual que `JSON.stringify(v)` (las claves en su orden).
pub fn escribir(out: &mut String, v: &Valor) {
    match v {
        Valor::Nulo => out.push_str("null"),
        Valor::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Valor::Num(x) => escribir_num(out, *x),
        Valor::Texto(t) => escribir_texto(out, t),
        Valor::Lista(l) => {
            out.push('[');
            for (i, x) in l.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                escribir(out, x);
            }
            out.push(']');
        }
        Valor::Objeto(l) => {
            out.push('{');
            for (i, (k, x)) in l.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                escribir_texto(out, k);
                out.push(':');
                escribir(out, x);
            }
            out.push('}');
        }
    }
}

pub fn a_texto(v: &Valor) -> String {
    let mut s = String::new();
    escribir(&mut s, v);
    s
}

/// Valor absoluto o relativo: un número es el valor nuevo; un texto «+20» o «-3,5» se suma al actual.
pub fn valor_rel(v: &Valor, actual: f64) -> Result<f64, String> {
    match v {
        Valor::Num(x) if x.is_finite() => Ok(*x),
        Valor::Texto(t) => {
            let t = t.trim().replace(',', ".");
            let rel = t.starts_with('+') || t.starts_with('-');
            let x: f64 = t
                .parse()
                .map_err(|_| format!("«{}» no es un número (usa 3.5 o «+20»)", t))?;
            if !x.is_finite() {
                return Err(format!("«{}» no es un número finito", t));
            }
            Ok(if rel { actual + x } else { x })
        }
        _ => Err("se esperaba un número o un texto como «+20»".to_string()),
    }
}

/// ¿Es relativo («+20», «-3»)?
pub fn es_rel(v: &Valor) -> bool {
    matches!(v, Valor::Texto(t) if t.trim().starts_with('+') || t.trim().starts_with('-'))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::json::leer;

    #[test]
    fn redondea_como_javascript() {
        assert_eq!(js_round(-0.5), 0.0);
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(r3(1.23456), 1.235);
        assert_eq!(r3(-0.0001), 0.0);
        assert_eq!(norm_ang(190.0), -170.0);
        assert_eq!(norm_ang(-180.0), -180.0);
    }

    #[test]
    fn escribe_como_json_stringify() {
        let v =
            leer(br#"{"a":[1,2.5,-0.0,1e-7,0.000001],"b":"x\"\u0001","c":null,"d":true}"#).unwrap();
        assert_eq!(
            a_texto(&v),
            r#"{"a":[1,2.5,0,1e-7,0.000001],"b":"x\"\u0001","c":null,"d":true}"#
        );
        let mut s = String::new();
        escribir_num(&mut s, 1.5e21);
        assert_eq!(s, "1.5e+21");
    }

    #[test]
    fn valores_relativos() {
        assert_eq!(valor_rel(&txt("+20"), 5.0), Ok(25.0));
        assert_eq!(valor_rel(&txt("-2,5"), 5.0), Ok(2.5));
        assert_eq!(valor_rel(&num(7.0), 5.0), Ok(7.0));
        assert!(valor_rel(&txt("veinte"), 5.0).is_err());
        assert!(es_rel(&txt(" +1")) && !es_rel(&txt("1")));
    }

    #[test]
    fn pone_y_quita_campos() {
        let mut v = obj();
        poner(&mut v, "x", num(1.0));
        poner(&mut v, "y", num(2.0));
        poner(&mut v, "x", num(3.0));
        assert_eq!(a_texto(&v), r#"{"x":3,"y":2}"#);
        quitar(&mut v, "x");
        assert_eq!(a_texto(&v), r#"{"y":2}"#);
        en_campo(&mut v, "p", |p| poner(p, "q", num(1.0)));
        assert_eq!(a_texto(&v), r#"{"y":2,"p":{"q":1}}"#);
        assert_eq!(n(&v, "y", 9.0), 2.0);
        assert_eq!(n(&v, "z", 9.0), 9.0);
    }
}
