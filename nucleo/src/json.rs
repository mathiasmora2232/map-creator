//! JSON mínimo: leer (el de un glTF) y escribir textos escapados. Sin dependencias.

/// Un valor JSON. Los objetos guardan el orden de sus claves.
#[derive(Debug, Clone, PartialEq)]
pub enum Valor {
    Nulo,
    Bool(bool),
    Num(f64),
    Texto(String),
    Lista(Vec<Valor>),
    Objeto(Vec<(String, Valor)>),
}

static NULO: Valor = Valor::Nulo;

impl Valor {
    /// Campo de un objeto (o `Nulo` si no está o no es un objeto).
    pub fn de(&self, clave: &str) -> &Valor {
        match self {
            Valor::Objeto(v) => v.iter().find(|(k, _)| k == clave).map_or(&NULO, |(_, x)| x),
            _ => &NULO,
        }
    }
    /// Elemento de una lista (o `Nulo`).
    pub fn en(&self, i: usize) -> &Valor {
        match self {
            Valor::Lista(v) => v.get(i).unwrap_or(&NULO),
            _ => &NULO,
        }
    }
    pub fn lista(&self) -> &[Valor] {
        match self {
            Valor::Lista(v) => v,
            _ => &[],
        }
    }
    pub fn num(&self) -> Option<f64> {
        match self {
            Valor::Num(n) => Some(*n),
            _ => None,
        }
    }
    /// Número entero no negativo (índices del glTF).
    pub fn indice(&self) -> Option<usize> {
        self.num()
            .filter(|n| *n >= 0.0 && n.fract() == 0.0 && *n < 1e15)
            .map(|n| n as usize)
    }
    pub fn texto(&self) -> Option<&str> {
        match self {
            Valor::Texto(t) => Some(t),
            _ => None,
        }
    }
    pub fn es_nulo(&self) -> bool {
        matches!(self, Valor::Nulo)
    }
}

/// Error de lectura con la posición (en bytes) donde ocurrió.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErrorJson(pub usize);

const PROFUNDIDAD_MAX: usize = 128;

struct Lector<'a> {
    b: &'a [u8],
    p: usize,
}

impl Lector<'_> {
    fn espacios(&mut self) {
        while let Some(c) = self.b.get(self.p) {
            if matches!(c, b' ' | b'\n' | b'\r' | b'\t') {
                self.p += 1;
            } else {
                break;
            }
        }
    }
    fn mal<T>(&self) -> Result<T, ErrorJson> {
        Err(ErrorJson(self.p))
    }
    fn literal(&mut self, s: &[u8], v: Valor) -> Result<Valor, ErrorJson> {
        if self.b.get(self.p..self.p + s.len()) == Some(s) {
            self.p += s.len();
            Ok(v)
        } else {
            self.mal()
        }
    }
    fn valor(&mut self, prof: usize) -> Result<Valor, ErrorJson> {
        if prof > PROFUNDIDAD_MAX {
            return self.mal();
        }
        self.espacios();
        match self.b.get(self.p) {
            Some(b'{') => {
                self.p += 1;
                let mut v = Vec::new();
                self.espacios();
                if self.b.get(self.p) == Some(&b'}') {
                    self.p += 1;
                    return Ok(Valor::Objeto(v));
                }
                loop {
                    self.espacios();
                    let k = self.texto()?;
                    self.espacios();
                    if self.b.get(self.p) != Some(&b':') {
                        return self.mal();
                    }
                    self.p += 1;
                    let x = self.valor(prof + 1)?;
                    v.push((k, x));
                    self.espacios();
                    match self.b.get(self.p) {
                        Some(b',') => self.p += 1,
                        Some(b'}') => {
                            self.p += 1;
                            return Ok(Valor::Objeto(v));
                        }
                        _ => return self.mal(),
                    }
                }
            }
            Some(b'[') => {
                self.p += 1;
                let mut v = Vec::new();
                self.espacios();
                if self.b.get(self.p) == Some(&b']') {
                    self.p += 1;
                    return Ok(Valor::Lista(v));
                }
                loop {
                    v.push(self.valor(prof + 1)?);
                    self.espacios();
                    match self.b.get(self.p) {
                        Some(b',') => self.p += 1,
                        Some(b']') => {
                            self.p += 1;
                            return Ok(Valor::Lista(v));
                        }
                        _ => return self.mal(),
                    }
                }
            }
            Some(b'"') => Ok(Valor::Texto(self.texto()?)),
            Some(b't') => self.literal(b"true", Valor::Bool(true)),
            Some(b'f') => self.literal(b"false", Valor::Bool(false)),
            Some(b'n') => self.literal(b"null", Valor::Nulo),
            Some(c) if *c == b'-' || c.is_ascii_digit() => self.numero(),
            _ => self.mal(),
        }
    }
    fn numero(&mut self) -> Result<Valor, ErrorJson> {
        let ini = self.p;
        while let Some(c) = self.b.get(self.p) {
            if c.is_ascii_digit() || matches!(c, b'-' | b'+' | b'.' | b'e' | b'E') {
                self.p += 1;
            } else {
                break;
            }
        }
        let s = core::str::from_utf8(&self.b[ini..self.p]).map_err(|_| ErrorJson(ini))?;
        s.parse::<f64>().map(Valor::Num).map_err(|_| ErrorJson(ini))
    }
    fn hex4(&mut self) -> Result<u32, ErrorJson> {
        let s = self.b.get(self.p..self.p + 4).ok_or(ErrorJson(self.p))?;
        let t = core::str::from_utf8(s).map_err(|_| ErrorJson(self.p))?;
        let n = u32::from_str_radix(t, 16).map_err(|_| ErrorJson(self.p))?;
        self.p += 4;
        Ok(n)
    }
    fn texto(&mut self) -> Result<String, ErrorJson> {
        if self.b.get(self.p) != Some(&b'"') {
            return self.mal();
        }
        self.p += 1;
        let mut s: Vec<u8> = Vec::new();
        loop {
            let c = *self.b.get(self.p).ok_or(ErrorJson(self.p))?;
            self.p += 1;
            match c {
                b'"' => break,
                b'\\' => {
                    let e = *self.b.get(self.p).ok_or(ErrorJson(self.p))?;
                    self.p += 1;
                    match e {
                        b'"' => s.push(b'"'),
                        b'\\' => s.push(b'\\'),
                        b'/' => s.push(b'/'),
                        b'b' => s.push(8),
                        b'f' => s.push(12),
                        b'n' => s.push(b'\n'),
                        b'r' => s.push(b'\r'),
                        b't' => s.push(b'\t'),
                        b'u' => {
                            let mut n = self.hex4()?;
                            if (0xD800..0xDC00).contains(&n)
                                && self.b.get(self.p..self.p + 2) == Some(b"\\u")
                            {
                                self.p += 2;
                                let m = self.hex4()?;
                                n = 0x10000
                                    + ((n - 0xD800) << 10)
                                    + (m.wrapping_sub(0xDC00) & 0x3FF);
                            }
                            let ch = char::from_u32(n).unwrap_or('\u{FFFD}');
                            let mut buf = [0u8; 4];
                            s.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
                        }
                        _ => return self.mal(),
                    }
                }
                _ => s.push(c),
            }
        }
        String::from_utf8(s).map_err(|_| ErrorJson(self.p))
    }
}

/// Lee un documento JSON entero.
pub fn leer(b: &[u8]) -> Result<Valor, ErrorJson> {
    let mut l = Lector { b, p: 0 };
    let v = l.valor(0)?;
    l.espacios();
    if l.p != b.len() {
        return l.mal();
    }
    Ok(v)
}

/// Añade `s` a `out` como texto JSON (con comillas y escapes).
pub fn texto(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = core::fmt::Write::write_fmt(out, format_args!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Número JSON (sin NaN ni infinitos: pasan a 0).
pub fn num(out: &mut String, n: f64) {
    let n = if n.is_finite() { n } else { 0.0 };
    let _ = core::fmt::Write::write_fmt(out, format_args!("{}", n));
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn lee_objetos_listas_y_textos() {
        let v = leer(
            r#" {"a": [1, 2.5e1, -3], "b": {"c": "hóla\n"}, "d": true, "e": null} "#.as_bytes(),
        )
        .unwrap();
        assert_eq!(v.de("a").en(1).num(), Some(25.0));
        assert_eq!(v.de("b").de("c").texto(), Some("hóla\n"));
        assert_eq!(v.de("d"), &Valor::Bool(true));
        assert!(v.de("e").es_nulo() && v.de("zz").es_nulo());
        assert_eq!(v.de("a").en(0).indice(), Some(1));
        assert_eq!(v.de("a").en(2).indice(), None);
    }

    #[test]
    fn rechaza_lo_que_no_es_json() {
        assert!(leer(b"{\"a\":}").is_err());
        assert!(leer(b"[1,2").is_err());
        assert!(leer(b"{} x").is_err());
        let hondo = "[".repeat(500);
        assert!(leer(hondo.as_bytes()).is_err());
    }

    #[test]
    fn escribe_textos_escapados() {
        let mut s = String::new();
        texto(&mut s, "a\"b\\c\nd\u{1}");
        assert_eq!(s, r#""a\"b\\c\nd\u0001""#);
        assert_eq!(leer(s.as_bytes()).unwrap().texto(), Some("a\"b\\c\nd\u{1}"));
    }
}
