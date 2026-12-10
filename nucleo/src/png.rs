//! PNG mínimo (RGBA de 8 bits, sin entrelazar), para las texturas que se hornean al exportar (el terreno).

use crate::crc::crc32;
use crate::deflate;

fn trozo(out: &mut Vec<u8>, tipo: &[u8; 4], datos: &[u8]) {
    out.extend_from_slice(&(datos.len() as u32).to_be_bytes());
    let ini = out.len();
    out.extend_from_slice(tipo);
    out.extend_from_slice(datos);
    let crc = crc32(&out[ini..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// `rgba`: `ancho × alto × 4` bytes, fila a fila desde arriba. Cada fila con el filtro «sub» (comprime bien los degradados).
/// Devuelve `None` si las medidas no cuadran.
pub fn rgba(ancho: usize, alto: usize, rgba: &[u8]) -> Option<Vec<u8>> {
    if ancho == 0 || alto == 0 || rgba.len() != ancho.checked_mul(alto)?.checked_mul(4)? {
        return None;
    }
    let fila = ancho * 4;
    let mut crudo = Vec::with_capacity(alto * (fila + 1));
    for y in 0..alto {
        let f = &rgba[y * fila..(y + 1) * fila];
        crudo.push(1);
        for (i, &b) in f.iter().enumerate() {
            crudo.push(if i < 4 { b } else { b.wrapping_sub(f[i - 4]) });
        }
    }
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(ancho as u32).to_be_bytes());
    ihdr.extend_from_slice(&(alto as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    trozo(&mut out, b"IHDR", &ihdr);
    trozo(&mut out, b"IDAT", &deflate::zlib(&crudo));
    trozo(&mut out, b"IEND", &[]);
    Some(out)
}

/// Lee un PNG RGBA de 8 bits hecho por [`rgba`] (filtros 0 y 1): para las pruebas.
pub fn leer_rgba(b: &[u8]) -> Option<(usize, usize, Vec<u8>)> {
    if b.get(0..8)? != b"\x89PNG\r\n\x1a\n" {
        return None;
    }
    let (mut p, mut ancho, mut alto, mut idat) = (8, 0usize, 0usize, Vec::new());
    while p + 8 <= b.len() {
        let n = u32::from_be_bytes(b.get(p..p + 4)?.try_into().ok()?) as usize;
        let tipo = b.get(p + 4..p + 8)?;
        let d = b.get(p + 8..p + 8 + n)?;
        match tipo {
            b"IHDR" => {
                ancho = u32::from_be_bytes(d.get(0..4)?.try_into().ok()?) as usize;
                alto = u32::from_be_bytes(d.get(4..8)?.try_into().ok()?) as usize;
                if d.get(8..10)? != [8, 6] {
                    return None;
                }
            }
            b"IDAT" => idat.extend_from_slice(d),
            _ => {}
        }
        p += 12 + n;
    }
    // zlib: 2 bytes de cabecera y 4 de adler al final
    let crudo = deflate::descomprimir(idat.get(2..idat.len().checked_sub(4)?)?)?;
    let fila = ancho * 4;
    let mut out = vec![0u8; ancho * alto * 4];
    for y in 0..alto {
        let f = crudo.get(y * (fila + 1)..(y + 1) * (fila + 1))?;
        for i in 0..fila {
            let izq = if i >= 4 { out[y * fila + i - 4] } else { 0 };
            out[y * fila + i] = match f[0] {
                0 => f[1 + i],
                1 => f[1 + i].wrapping_add(izq),
                _ => return None,
            };
        }
    }
    Some((ancho, alto, out))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn ida_y_vuelta() {
        let (w, h) = (5, 3);
        let px: Vec<u8> = (0..w * h * 4).map(|i| (i * 37 % 251) as u8).collect();
        let png = rgba(w, h, &px).unwrap_or_default();
        assert!(png.starts_with(b"\x89PNG"));
        assert_eq!(leer_rgba(&png), Some((w, h, px)));
    }

    #[test]
    fn medidas_que_no_cuadran() {
        assert_eq!(rgba(2, 2, &[0; 15]), None);
        assert_eq!(rgba(0, 2, &[]), None);
    }
}
