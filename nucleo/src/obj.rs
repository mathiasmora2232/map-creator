//! OBJ + MTL (Wavefront): el formato más simple, lo abre casi todo. Sin jerarquía (cada nodo con malla es un `o`), con las posiciones
//! y normales ya en el mundo, UV, un material por grupo de caras (`usemtl`) y las texturas como archivos al lado.

use core::fmt::Write as _;

use crate::gltf::{Alfa, Escena};
use crate::mat;

/// «v 1.25 0 -3.5»: números con `dec` decimales como mucho y sin ceros de más (el OBJ es texto: así pesa la mitad).
fn linea(o: &mut String, tipo: &str, v: &[f64], dec: usize) {
    o.push_str(tipo);
    for x in v {
        let t = format!("{x:.dec$}");
        let t = if t.contains('.') {
            t.trim_end_matches('0').trim_end_matches('.')
        } else {
            &t
        };
        o.push(' ');
        o.push_str(if t == "-0" { "0" } else { t });
    }
    o.push('\n');
}

/// Los archivos de la exportación: `<base>.obj`, `<base>.mtl` y `texturas/<archivo>`.
pub fn escribir(e: &Escena, base: &str) -> Vec<(String, Vec<u8>)> {
    let base = crate::gltf::limpio(base, "mapa");
    let mut o = String::with_capacity(1 << 16);
    let _ = writeln!(
        o,
        "# Map Creator: {} (metros, Y arriba)\nmtllib {base}.mtl",
        base
    );
    let mundos = e.mundos();
    let (mut nv, mut nt, mut nn) = (1usize, 1usize, 1usize);
    let mut usa_defecto = false;
    for (k, n) in e.nodos.iter().enumerate() {
        let Some(m) = n.malla.and_then(|m| e.mallas.get(m)) else {
            continue;
        };
        if m.prims.is_empty() {
            continue;
        }
        let w = &mundos[k];
        let nm = mat::normales(w);
        let _ = writeln!(o, "o {}", crate::gltf::limpio(&n.nombre, "objeto"));
        for pr in &m.prims {
            for v in &pr.pos {
                let p = mat::punto(w, [v[0] as f64, v[1] as f64, v[2] as f64]);
                linea(&mut o, "v", &p, 4);
            }
            for t in &pr.uv {
                linea(&mut o, "vt", &[t[0] as f64, 1.0 - t[1] as f64], 4);
            }
            for v in &pr.nor {
                let r = mat::normal(&nm, [v[0] as f64, v[1] as f64, v[2] as f64]);
                linea(&mut o, "vn", &r, 3);
            }
            match pr.material.and_then(|i| e.materiales.get(i)) {
                Some(mt) => {
                    let _ = writeln!(o, "usemtl {}", mt.nombre);
                }
                None => {
                    usa_defecto = true;
                    let _ = writeln!(o, "usemtl Predeterminado");
                }
            }
            let (hay_t, hay_n) = (!pr.uv.is_empty(), !pr.nor.is_empty());
            for t in pr.ind.chunks(3) {
                o.push('f');
                for &i in t {
                    let i = i as usize;
                    let _ = match (hay_t, hay_n) {
                        (true, true) => write!(o, " {}/{}/{}", nv + i, nt + i, nn + i),
                        (true, false) => write!(o, " {}/{}", nv + i, nt + i),
                        (false, true) => write!(o, " {}//{}", nv + i, nn + i),
                        (false, false) => write!(o, " {}", nv + i),
                    };
                }
                o.push('\n');
            }
            nv += pr.pos.len();
            nt += pr.uv.len();
            nn += pr.nor.len();
        }
    }
    let mut l = String::from("# Map Creator\n");
    for m in &e.materiales {
        let c = [
            mat::a_srgb(m.color[0]),
            mat::a_srgb(m.color[1]),
            mat::a_srgb(m.color[2]),
        ];
        let em = [
            mat::a_srgb(m.emision[0]),
            mat::a_srgb(m.emision[1]),
            mat::a_srgb(m.emision[2]),
        ];
        let d = if m.alfa == Alfa::Opaco {
            1.0
        } else {
            m.color[3]
        };
        let _ = writeln!(
            l,
            "\nnewmtl {}\nKa 0 0 0\nKd {:.4} {:.4} {:.4}",
            m.nombre, c[0], c[1], c[2]
        );
        let esp = 0.2 + 0.6 * m.metal;
        let _ = writeln!(
            l,
            "Ks {esp:.3} {esp:.3} {esp:.3}\nNs {:.1}\nKe {:.4} {:.4} {:.4}\nd {d:.3}\nillum 2",
            (1.0 - m.rugosidad).powi(2) * 900.0 + 10.0,
            em[0],
            em[1],
            em[2]
        );
        let _ = writeln!(l, "Pr {:.3}\nPm {:.3}", m.rugosidad, m.metal);
        if let Some(im) = m.textura.and_then(|t| e.imagenes.get(t)) {
            let _ = writeln!(l, "map_Kd texturas/{}", im.archivo);
        }
        if let Some(im) = m.normal.and_then(|t| e.imagenes.get(t)) {
            let _ = writeln!(
                l,
                "norm texturas/{}\nmap_Bump texturas/{}",
                im.archivo, im.archivo
            );
        }
    }
    if usa_defecto {
        l.push_str("\nnewmtl Predeterminado\nKd 0.8 0.8 0.8\nd 1\nillum 2\n");
    }
    let mut out = vec![
        (format!("{base}.obj"), o.into_bytes()),
        (format!("{base}.mtl"), l.into_bytes()),
    ];
    for im in &e.imagenes {
        out.push((format!("texturas/{}", im.archivo), im.datos.clone()));
    }
    out
}

#[cfg(test)]
mod pruebas {
    use crate::gltf;

    /// Lee el OBJ como lo haría un importador: cuenta vértices y caras y comprueba que los índices existen.
    #[test]
    fn el_mueble_en_obj_es_coherente() {
        let e = gltf::leer(&gltf::pruebas::mueble()).unwrap();
        let a = super::escribir(&e, "Mueble rojo");
        assert_eq!(a[0].0, "Mueble_rojo.obj");
        let obj = String::from_utf8(a[0].1.clone()).unwrap();
        let mtl = String::from_utf8(a[1].1.clone()).unwrap();
        let (mut v, mut vt, mut vn, mut f) = (0usize, 0usize, 0usize, 0usize);
        for l in obj.lines() {
            match l.split_whitespace().next() {
                Some("v") => v += 1,
                Some("vt") => vt += 1,
                Some("vn") => vn += 1,
                Some("f") => {
                    f += 1;
                    for esq in l.split_whitespace().skip(1) {
                        let idx: Vec<usize> = esq
                            .split('/')
                            .filter(|x| !x.is_empty())
                            .map(|x| x.parse().unwrap())
                            .collect();
                        assert!(idx[0] >= 1 && idx[0] <= v);
                    }
                }
                Some("usemtl") => assert!(mtl.contains(&format!("newmtl {}", l[7..].trim()))),
                _ => {}
            }
        }
        let tris: usize = e.mallas[0].prims.iter().map(|p| p.ind.len() / 3).sum();
        assert_eq!(f, tris);
        assert!(vt > 0 && vn == v);
        assert!(mtl.contains("map_Kd texturas/") && mtl.contains("norm texturas/"));
        assert_eq!(a.len(), 4, "obj, mtl y dos texturas");
    }
}
