//! Compresión DEFLATE (RFC 1951) sin dependencias: LZ77 con cadenas de hash y códigos de Huffman dinámicos por bloque.
//! La usan el ZIP del OBJ (texto, comprime 5–10 veces), el gzip del .unitypackage y las listas del FBX (zlib, RFC 1950).
//! Si un bloque no gana nada, va sin comprimir.

const VENTANA: usize = 32 * 1024;
const MIN: usize = 3;
const MAX: usize = 258;
const HASH: usize = 1 << 15;
/// Cuántos candidatos se prueban por posición (más = mejor y más lento).
const CADENA: usize = 48;
/// Símbolos por bloque antes de cerrar el bloque y empezar otro con sus propios códigos.
const SIMBOLOS_BLOQUE: usize = 1 << 16;

const BASE_LARGO: [u16; 29] = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
    163, 195, 227, 258,
];
const EXTRA_LARGO: [u8; 29] = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const BASE_DIST: [u16; 30] = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
    2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const EXTRA_DIST: [u8; 30] = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
];
const ORDEN_CL: [usize; 19] = [
    16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

#[derive(Clone, Copy)]
enum Sim {
    Lit(u8),
    Copia(u16, u16), // largo, distancia
}

struct Bits {
    out: Vec<u8>,
    acc: u64,
    n: u32,
}

impl Bits {
    fn poner(&mut self, v: u32, n: u32) {
        self.acc |= (v as u64) << self.n;
        self.n += n;
        while self.n >= 8 {
            self.out.push(self.acc as u8);
            self.acc >>= 8;
            self.n -= 8;
        }
    }
    /// Código de Huffman: se escribe empezando por el bit más significativo.
    fn codigo(&mut self, c: u16, largo: u8) {
        let mut r = 0u32;
        for i in 0..largo {
            r |= (((c >> i) & 1) as u32) << (largo - 1 - i);
        }
        self.poner(r, largo as u32);
    }
    fn alinear(&mut self) {
        if self.n > 0 {
            self.out.push(self.acc as u8);
            self.acc = 0;
            self.n = 0;
        }
    }
}

/// Largos de código (máximo `tope` bits) para estas frecuencias. Huffman y, si se pasa del tope, se reparte el exceso.
fn largos(frec: &[u32], tope: u8) -> Vec<u8> {
    let mut l = vec![0u8; frec.len()];
    let mut hojas: Vec<(u32, usize)> = frec
        .iter()
        .enumerate()
        .filter(|(_, &f)| f > 0)
        .map(|(i, &f)| (f, i))
        .collect();
    match hojas.len() {
        0 => return l,
        1 => {
            l[hojas[0].1] = 1;
            return l;
        }
        _ => {}
    }
    hojas.sort_unstable();
    // árbol con dos colas (hojas ordenadas y nodos internos en orden de creación)
    let n = hojas.len();
    let mut padre = vec![usize::MAX; 2 * n];
    let mut peso: Vec<u64> = hojas.iter().map(|h| h.0 as u64).collect();
    let (mut i, mut j) = (0usize, n);
    let toma = |peso: &Vec<u64>, i: &mut usize, j: &mut usize| -> usize {
        if *i < n && (*j >= peso.len() || peso[*i] <= peso[*j]) {
            *i += 1;
            *i - 1
        } else {
            *j += 1;
            *j - 1
        }
    };
    for _ in 0..n - 1 {
        let a = toma(&peso, &mut i, &mut j);
        let b = toma(&peso, &mut i, &mut j);
        let nuevo = peso.len();
        peso.push(peso[a] + peso[b]);
        padre[a] = nuevo;
        padre[b] = nuevo;
    }
    let raiz = peso.len() - 1;
    let mut prof = vec![0u32; peso.len()];
    for k in (0..raiz).rev() {
        prof[k] = prof[padre[k]] + 1;
    }
    let mut cuenta = vec![0u32; 64];
    for k in 0..n {
        cuenta[prof[k].min(63) as usize] += 1;
    }
    // limitar a `tope` bits (método de zlib: bajar hojas largas y compensar)
    let tope = tope as usize;
    let mut exceso: u32 = cuenta[tope + 1..].iter().sum();
    if exceso > 0 {
        for k in tope + 1..64 {
            cuenta[tope] += cuenta[k];
            cuenta[k] = 0;
        }
        // Kraft: mientras sobre, sube una hoja del nivel tope y parte una hoja más corta
        let kraft = |c: &Vec<u32>| -> u64 { (1..=tope).map(|b| (c[b] as u64) << (tope - b)).sum() };
        while kraft(&cuenta) > 1u64 << tope {
            let mut b = tope - 1;
            while b > 0 && cuenta[b] == 0 {
                b -= 1;
            }
            if b == 0 {
                break;
            }
            cuenta[b] -= 1;
            cuenta[b + 1] += 2;
            cuenta[tope] -= 1;
            exceso = exceso.saturating_sub(1);
        }
    }
    let _ = exceso;
    // asigna los largos: las hojas más frecuentes (al final de `hojas`) reciben los más cortos
    let mut k = n;
    for (b, &c) in cuenta.iter().enumerate().take(tope.min(63) + 1).skip(1) {
        for _ in 0..c {
            if k == 0 {
                break;
            }
            k -= 1;
            l[hojas[k].1] = b as u8;
        }
    }
    l
}

/// Códigos canónicos a partir de los largos.
fn codigos(l: &[u8]) -> Vec<u16> {
    let mut cuenta = [0u16; 16];
    for &x in l {
        cuenta[x as usize] += 1;
    }
    cuenta[0] = 0;
    let mut sig = [0u16; 16];
    let mut c = 0u16;
    for b in 1..16 {
        c = (c + cuenta[b - 1]) << 1;
        sig[b] = c;
    }
    l.iter()
        .map(|&x| {
            if x == 0 {
                0
            } else {
                let v = sig[x as usize];
                sig[x as usize] += 1;
                v
            }
        })
        .collect()
}

fn idx_largo(n: u16) -> usize {
    BASE_LARGO.iter().rposition(|&b| b <= n).unwrap_or(0)
}
fn idx_dist(d: u16) -> usize {
    BASE_DIST.iter().rposition(|&b| b <= d).unwrap_or(0)
}

/// LZ77: la entrada en literales y copias.
fn lz77(d: &[u8]) -> Vec<Sim> {
    let mut out = Vec::with_capacity(d.len() / 3);
    let mut cabeza = vec![u32::MAX; HASH];
    let mut previo = vec![u32::MAX; VENTANA];
    let h = |p: usize| -> usize {
        let v = (d[p] as u32) << 16 | (d[p + 1] as u32) << 8 | d[p + 2] as u32;
        (v.wrapping_mul(0x9E37_79B1) >> 17) as usize & (HASH - 1)
    };
    let insertar = |p: usize, cabeza: &mut Vec<u32>, previo: &mut Vec<u32>| {
        if p + MIN <= d.len() {
            let k = h(p);
            previo[p % VENTANA] = cabeza[k];
            cabeza[k] = p as u32;
        }
    };
    let mut p = 0;
    while p < d.len() {
        let mut mejor = (0usize, 0usize);
        if p + MIN <= d.len() {
            let tope = (d.len() - p).min(MAX);
            let mut c = cabeza[h(p)];
            let mut vueltas = 0;
            while c != u32::MAX && vueltas < CADENA {
                let q = c as usize;
                if p - q > VENTANA - 1 || q >= p {
                    break;
                }
                if d[q + mejor.0.min(tope - 1)] == d[p + mejor.0.min(tope - 1)] {
                    let mut n = 0;
                    while n < tope && d[q + n] == d[p + n] {
                        n += 1;
                    }
                    if n > mejor.0 {
                        mejor = (n, p - q);
                        if n == tope {
                            break;
                        }
                    }
                }
                let sig = previo[q % VENTANA];
                if sig != u32::MAX && sig as usize >= q {
                    break;
                }
                c = sig;
                vueltas += 1;
            }
        }
        if mejor.0 >= MIN {
            out.push(Sim::Copia(mejor.0 as u16, mejor.1 as u16));
            for k in p..p + mejor.0 {
                insertar(k, &mut cabeza, &mut previo);
            }
            p += mejor.0;
        } else {
            out.push(Sim::Lit(d[p]));
            insertar(p, &mut cabeza, &mut previo);
            p += 1;
        }
    }
    out
}

/// Escribe un bloque con códigos dinámicos (o sin comprimir si así ocupa menos).
fn bloque(b: &mut Bits, sims: &[Sim], crudo: &[u8], ultimo: bool) {
    let mut fl = vec![0u32; 286];
    let mut fd = vec![0u32; 30];
    for s in sims {
        match *s {
            Sim::Lit(c) => fl[c as usize] += 1,
            Sim::Copia(n, dd) => {
                fl[257 + idx_largo(n)] += 1;
                fd[idx_dist(dd)] += 1;
            }
        }
    }
    fl[256] = 1;
    if fd.iter().all(|&x| x == 0) {
        fd[0] = 1;
    }
    let ll = largos(&fl, 15);
    let ld = largos(&fd, 15);
    let hlit = (257..=286).rev().find(|&k| ll[k - 1] != 0).unwrap_or(257);
    let hdist = (1..=30).rev().find(|&k| ld[k - 1] != 0).unwrap_or(1);
    // largos seguidos, con repeticiones (16, 17, 18)
    let todos: Vec<u8> = ll[..hlit]
        .iter()
        .chain(ld[..hdist].iter())
        .copied()
        .collect();
    let mut rl: Vec<(u8, u8)> = Vec::new(); // (símbolo, extra)
    let mut i = 0;
    while i < todos.len() {
        let v = todos[i];
        let mut r = 1;
        while i + r < todos.len() && todos[i + r] == v {
            r += 1;
        }
        let mut quedan = r;
        if v == 0 {
            while quedan >= 11 {
                let k = quedan.min(138);
                rl.push((18, (k - 11) as u8));
                quedan -= k;
            }
            if quedan >= 3 {
                rl.push((17, (quedan - 3) as u8));
                quedan = 0;
            }
        } else {
            rl.push((v, 0));
            quedan -= 1;
            while quedan >= 3 {
                let k = quedan.min(6);
                rl.push((16, (k - 3) as u8));
                quedan -= k;
            }
        }
        for _ in 0..quedan {
            rl.push((v, 0));
        }
        i += r;
    }
    let mut fc = vec![0u32; 19];
    for &(s, _) in &rl {
        fc[s as usize] += 1;
    }
    let lc = largos(&fc, 7);
    let hclen = (4..=19)
        .rev()
        .find(|&k| lc[ORDEN_CL[k - 1]] != 0)
        .unwrap_or(4);
    // tamaño en bits para decidir
    let extra_bits = |s: &Sim| -> u64 {
        match *s {
            Sim::Lit(c) => ll[c as usize] as u64,
            Sim::Copia(n, dd) => {
                let (a, c) = (idx_largo(n), idx_dist(dd));
                ll[257 + a] as u64 + EXTRA_LARGO[a] as u64 + ld[c] as u64 + EXTRA_DIST[c] as u64
            }
        }
    };
    let cab: u64 = 17
        + 3 * hclen as u64
        + rl.iter()
            .map(|&(s, _)| {
                lc[s as usize] as u64 + [2, 3, 7][(s.max(16) - 16) as usize] * u64::from(s >= 16)
            })
            .sum::<u64>();
    let dinamico = cab + sims.iter().map(extra_bits).sum::<u64>() + ll[256] as u64;
    let guardado = (crudo.len() as u64 + 5 * crudo.len().div_ceil(65535).max(1) as u64) * 8 + 8;
    if guardado <= dinamico {
        let trozos: Vec<&[u8]> = if crudo.is_empty() {
            vec![&[][..]]
        } else {
            crudo.chunks(65535).collect()
        };
        let n = trozos.len();
        for (k, t) in trozos.into_iter().enumerate() {
            b.poner(u32::from(ultimo && k + 1 == n), 1);
            b.poner(0, 2);
            b.alinear();
            let len = t.len() as u16;
            b.out.extend_from_slice(&len.to_le_bytes());
            b.out.extend_from_slice(&(!len).to_le_bytes());
            b.out.extend_from_slice(t);
        }
        return;
    }
    let (cl, cd, cc) = (codigos(&ll), codigos(&ld), codigos(&lc));
    b.poner(u32::from(ultimo), 1);
    b.poner(2, 2);
    b.poner((hlit - 257) as u32, 5);
    b.poner((hdist - 1) as u32, 5);
    b.poner((hclen - 4) as u32, 4);
    for &k in &ORDEN_CL[..hclen] {
        b.poner(lc[k] as u32, 3);
    }
    for &(s, e) in &rl {
        b.codigo(cc[s as usize], lc[s as usize]);
        match s {
            16 => b.poner(e as u32, 2),
            17 => b.poner(e as u32, 3),
            18 => b.poner(e as u32, 7),
            _ => {}
        }
    }
    for s in sims {
        match *s {
            Sim::Lit(c) => b.codigo(cl[c as usize], ll[c as usize]),
            Sim::Copia(n, dd) => {
                let (a, c) = (idx_largo(n), idx_dist(dd));
                b.codigo(cl[257 + a], ll[257 + a]);
                b.poner((n - BASE_LARGO[a]) as u32, EXTRA_LARGO[a] as u32);
                b.codigo(cd[c], ld[c]);
                b.poner((dd - BASE_DIST[c]) as u32, EXTRA_DIST[c] as u32);
            }
        }
    }
    b.codigo(cl[256], ll[256]);
}

/// DEFLATE crudo.
pub fn comprimir(d: &[u8]) -> Vec<u8> {
    let sims = lz77(d);
    let mut b = Bits {
        out: Vec::with_capacity(d.len() / 3 + 64),
        acc: 0,
        n: 0,
    };
    if sims.is_empty() {
        bloque(&mut b, &[], &[], true);
    }
    let (mut ini, mut pos) = (0usize, 0usize); // índice de símbolo y de byte
    while ini < sims.len() {
        let fin = (ini + SIMBOLOS_BLOQUE).min(sims.len());
        let bytes: usize = sims[ini..fin]
            .iter()
            .map(|s| {
                if let Sim::Copia(n, _) = s {
                    *n as usize
                } else {
                    1
                }
            })
            .sum();
        bloque(
            &mut b,
            &sims[ini..fin],
            &d[pos..pos + bytes],
            fin == sims.len(),
        );
        ini = fin;
        pos += bytes;
    }
    b.alinear();
    b.out
}

/// zlib (RFC 1950): cabecera, DEFLATE y Adler-32. Es lo que usa FBX para las listas comprimidas.
pub fn zlib(d: &[u8]) -> Vec<u8> {
    let mut out = vec![0x78, 0x9c];
    out.extend_from_slice(&comprimir(d));
    let (mut a, mut b) = (1u32, 0u32);
    for c in d.chunks(5552) {
        for &x in c {
            a += x as u32;
            b += a;
        }
        a %= 65521;
        b %= 65521;
    }
    out.extend_from_slice(&((b << 16) | a).to_be_bytes());
    out
}

/// Descompresor DEFLATE (para las pruebas y para leer lo que escribimos).
pub fn descomprimir(d: &[u8]) -> Option<Vec<u8>> {
    struct L<'a> {
        d: &'a [u8],
        p: usize,
        acc: u64,
        n: u32,
    }
    impl L<'_> {
        fn bits(&mut self, k: u32) -> Option<u32> {
            while self.n < k {
                self.acc |= (*self.d.get(self.p)? as u64) << self.n;
                self.p += 1;
                self.n += 8;
            }
            let v = (self.acc & ((1u64 << k) - 1)) as u32;
            self.acc >>= k;
            self.n -= k;
            Some(v)
        }
        fn simbolo(&mut self, t: &(Vec<u16>, Vec<u16>)) -> Option<u16> {
            // t.0[largo] = cuántos códigos de ese largo; t.1 = símbolos en orden canónico
            let (mut code, mut first, mut idx) = (0i32, 0i32, 0i32);
            for len in 1..16 {
                code |= self.bits(1)? as i32;
                let c = t.0[len] as i32;
                if code - c < first {
                    return t.1.get((idx + code - first) as usize).copied();
                }
                idx += c;
                first += c;
                first <<= 1;
                code <<= 1;
            }
            None
        }
    }
    fn tabla(l: &[u8]) -> (Vec<u16>, Vec<u16>) {
        let mut c = vec![0u16; 16];
        for &x in l {
            c[x as usize] += 1;
        }
        c[0] = 0;
        let mut s: Vec<(u8, u16)> = l
            .iter()
            .enumerate()
            .filter(|(_, &x)| x > 0)
            .map(|(i, &x)| (x, i as u16))
            .collect();
        s.sort();
        (c, s.into_iter().map(|x| x.1).collect())
    }
    let mut r = L {
        d,
        p: 0,
        acc: 0,
        n: 0,
    };
    let mut out = Vec::new();
    loop {
        let fin = r.bits(1)?;
        match r.bits(2)? {
            0 => {
                r.acc = 0;
                r.n = 0;
                let len = u16::from_le_bytes([*d.get(r.p)?, *d.get(r.p + 1)?]) as usize;
                out.extend_from_slice(d.get(r.p + 4..r.p + 4 + len)?);
                r.p += 4 + len;
            }
            t @ (1 | 2) => {
                let (lit, dist) = if t == 1 {
                    let mut l = vec![8u8; 288];
                    l[144..256].fill(9);
                    l[256..280].fill(7);
                    (tabla(&l), tabla(&[5u8; 30]))
                } else {
                    let hlit = r.bits(5)? as usize + 257;
                    let hdist = r.bits(5)? as usize + 1;
                    let hclen = r.bits(4)? as usize + 4;
                    let mut lc = [0u8; 19];
                    for &k in &ORDEN_CL[..hclen] {
                        lc[k] = r.bits(3)? as u8;
                    }
                    let tc = tabla(&lc);
                    let mut ls = Vec::new();
                    while ls.len() < hlit + hdist {
                        match r.simbolo(&tc)? {
                            s @ 0..=15 => ls.push(s as u8),
                            16 => {
                                let v = *ls.last()?;
                                for _ in 0..3 + r.bits(2)? {
                                    ls.push(v);
                                }
                            }
                            17 => ls.extend(core::iter::repeat_n(0, 3 + r.bits(3)? as usize)),
                            _ => ls.extend(core::iter::repeat_n(0, 11 + r.bits(7)? as usize)),
                        }
                    }
                    (tabla(&ls[..hlit]), tabla(&ls[hlit..hlit + hdist]))
                };
                loop {
                    let s = r.simbolo(&lit)? as usize;
                    if s < 256 {
                        out.push(s as u8);
                    } else if s == 256 {
                        break;
                    } else {
                        let a = s - 257;
                        let n = *BASE_LARGO.get(a)? as usize
                            + r.bits(*EXTRA_LARGO.get(a)? as u32)? as usize;
                        let c = r.simbolo(&dist)? as usize;
                        let dd = *BASE_DIST.get(c)? as usize
                            + r.bits(*EXTRA_DIST.get(c)? as u32)? as usize;
                        if dd > out.len() {
                            return None;
                        }
                        for _ in 0..n {
                            out.push(out[out.len() - dd]);
                        }
                    }
                }
            }
            _ => return None,
        }
        if fin == 1 {
            return Some(out);
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn ida_y_vuelta(d: &[u8]) -> usize {
        let c = comprimir(d);
        assert_eq!(descomprimir(&c).as_deref(), Some(d), "tamaño {}", d.len());
        c.len()
    }

    #[test]
    fn textos_binarios_y_vacios() {
        ida_y_vuelta(b"");
        ida_y_vuelta(b"a");
        ida_y_vuelta(b"abcabcabcabcabcabcabcabc");
        let obj: String = (0..20_000)
            .map(|i| {
                format!(
                    "v {:.4} {:.4} {:.4}\n",
                    (i % 37) as f64 * 0.25,
                    i as f64 * 0.001,
                    -1.5
                )
            })
            .collect();
        let n = ida_y_vuelta(obj.as_bytes());
        assert!(
            n * 5 < obj.len(),
            "el texto de un OBJ comprime al menos 5 veces ({n} de {})",
            obj.len()
        );
        // ruido: no crece casi nada (va sin comprimir)
        let mut x = 12345u32;
        let ruido: Vec<u8> = (0..100_000)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 17;
                x ^= x << 5;
                x as u8
            })
            .collect();
        assert!(ida_y_vuelta(&ruido) < ruido.len() + 100);
        // muchos bloques y repeticiones largas
        let largo: Vec<u8> = (0..300_000u32)
            .map(|i| ((i / 7) % 13) as u8 + (i % 3) as u8)
            .collect();
        ida_y_vuelta(&largo);
        ida_y_vuelta(&vec![0u8; 200_000]);
    }

    #[test]
    fn largos_respetan_el_tope() {
        // frecuencias de Fibonacci: sin tope saldrían códigos de más de 15 bits
        let mut f = vec![1u32, 1];
        while f.len() < 30 {
            let n = f[f.len() - 1] + f[f.len() - 2];
            f.push(n);
        }
        let l = largos(&f, 15);
        assert!(l.iter().all(|&x| x <= 15 && x > 0));
        let kraft: f64 = l.iter().map(|&x| 0.5f64.powi(x as i32)).sum();
        assert!(kraft <= 1.0 + 1e-12);
        let l7 = largos(&f[..19], 7);
        assert!(l7.iter().all(|&x| x <= 7 && x > 0));
    }

    #[test]
    fn zlib_con_adler() {
        let z = zlib(b"hola hola hola");
        assert_eq!(&z[..2], &[0x78, 0x9c]);
        assert_eq!(
            descomprimir(&z[2..z.len() - 4]).as_deref(),
            Some(&b"hola hola hola"[..])
        );
        assert_eq!(&z[z.len() - 4..], &[0x26, 0xfc, 0x05, 0x2d]);
    }
}
