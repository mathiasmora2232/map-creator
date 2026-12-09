//! ZIP: cada archivo con DEFLATE si gana (el texto del OBJ) o sin comprimir (las texturas ya lo están), y lector para las pruebas.

use crate::{crc32, deflate};

/// Un ZIP con estos archivos (nombre con «/» para las carpetas, en UTF-8). Fecha fija: el mismo contenido da el mismo ZIP.
pub fn escribir(archivos: &[(String, Vec<u8>)]) -> Vec<u8> {
    let (hora, dia): (u16, u16) = (0, (2026 - 1980) << 9 | 1 << 5 | 1);
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (nombre, datos) in archivos {
        let off = out.len() as u32;
        let crc = crc32(datos);
        let n = nombre.as_bytes();
        let comprimido = if datos.len() > 64 {
            deflate::comprimir(datos)
        } else {
            Vec::new()
        };
        let (metodo, guardado): (u16, &[u8]) =
            if !comprimido.is_empty() && comprimido.len() < datos.len() {
                (8, &comprimido)
            } else {
                (0, datos)
            };
        let cab = |v: &mut Vec<u8>, central: bool| {
            v.extend_from_slice(
                &(if central { 0x0201_4b50u32 } else { 0x0403_4b50 }).to_le_bytes(),
            );
            if central {
                v.extend_from_slice(&20u16.to_le_bytes());
            }
            v.extend_from_slice(&20u16.to_le_bytes());
            v.extend_from_slice(&0x0800u16.to_le_bytes()); // nombres en UTF-8
            v.extend_from_slice(&metodo.to_le_bytes()); // 0 sin comprimir, 8 DEFLATE
            v.extend_from_slice(&hora.to_le_bytes());
            v.extend_from_slice(&dia.to_le_bytes());
            v.extend_from_slice(&crc.to_le_bytes());
            v.extend_from_slice(&(guardado.len() as u32).to_le_bytes());
            v.extend_from_slice(&(datos.len() as u32).to_le_bytes());
            v.extend_from_slice(&(n.len() as u16).to_le_bytes());
            v.extend_from_slice(&0u16.to_le_bytes());
            if central {
                v.extend_from_slice(&[0u8; 6]); // comentario, disco, atributos internos
                v.extend_from_slice(&0u32.to_le_bytes()); // atributos externos
                v.extend_from_slice(&off.to_le_bytes());
            }
            v.extend_from_slice(n);
        };
        cab(&mut out, false);
        out.extend_from_slice(guardado);
        cab(&mut central, true);
    }
    let ini = out.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&[0u8; 4]);
    out.extend_from_slice(&(archivos.len() as u16).to_le_bytes());
    out.extend_from_slice(&(archivos.len() as u16).to_le_bytes());
    out.extend_from_slice(&(central.len() as u32).to_le_bytes());
    out.extend_from_slice(&ini.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

/// Lee un ZIP (el de `escribir`: sin comprimir o DEFLATE) y comprueba los CRC.
pub fn leer(b: &[u8]) -> Option<Vec<(String, Vec<u8>)>> {
    let mut out = Vec::new();
    let mut p = 0;
    let u16_en = |p: usize| {
        b.get(p..p + 2)
            .map(|s| u16::from_le_bytes([s[0], s[1]]) as usize)
    };
    let u32_en = |p: usize| {
        b.get(p..p + 4)
            .map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
    };
    while u32_en(p)? == 0x0403_4b50 {
        let metodo = u16_en(p + 8)?;
        let crc = u32_en(p + 14)?;
        let largo = u32_en(p + 18)? as usize;
        let (nl, el) = (u16_en(p + 26)?, u16_en(p + 28)?);
        let nombre = String::from_utf8(b.get(p + 30..p + 30 + nl)?.to_vec()).ok()?;
        let ini = p + 30 + nl + el;
        let crudo = b.get(ini..ini + largo)?;
        let datos = match metodo {
            0 => crudo.to_vec(),
            8 => deflate::descomprimir(crudo)?,
            _ => return None,
        };
        if crc32(&datos) != crc {
            return None;
        }
        out.push((nombre, datos));
        p = ini + largo;
    }
    Some(out)
}

#[cfg(test)]
mod pruebas {
    #[test]
    fn ida_y_vuelta() {
        let a = vec![
            ("a.txt".to_string(), b"hola".to_vec()),
            ("carpeta/ñ.bin".to_string(), vec![0, 1, 2, 255]),
            (
                "texto.obj".to_string(),
                "v 1 2 3\n".repeat(500).into_bytes(),
            ),
        ];
        let z = super::escribir(&a);
        assert_eq!(super::leer(&z).unwrap(), a);
        assert_eq!(super::escribir(&a), z, "el mismo contenido da el mismo ZIP");
        // el directorio central (lo que leen los descompresores) apunta a cada cabecera local con el mismo nombre
        let u16_en = |p: usize| u16::from_le_bytes([z[p], z[p + 1]]) as usize;
        let u32_en = |p: usize| u32::from_le_bytes([z[p], z[p + 1], z[p + 2], z[p + 3]]) as usize;
        let fin = z.len() - 22;
        assert_eq!(u32_en(fin), 0x0605_4b50);
        let mut p = u32_en(fin + 16);
        for (nombre, _) in &a {
            assert_eq!(u32_en(p), 0x0201_4b50);
            let nl = u16_en(p + 28);
            assert_eq!(&z[p + 46..p + 46 + nl], nombre.as_bytes());
            let local = u32_en(p + 42);
            assert_eq!(u32_en(local), 0x0403_4b50);
            assert_eq!(&z[local + 30..local + 30 + nl], nombre.as_bytes());
            p += 46 + nl + u16_en(p + 30) + u16_en(p + 32);
        }
        assert_eq!(p, fin);
    }
}
