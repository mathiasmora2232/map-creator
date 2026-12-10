//! Operaciones de la fase «mcp-mejoras»: espejo, duplicar en círculo, restar (huecos en suelos, techos y muros), inclinar, deformar
//! caja, seleccionar por filtro, alinear y distribuir. Mismo contrato que las de `mod.rs` (todo o nada, metros y grados).

use super::geo::{self, Ent, V3};
use super::valor::{self, n, num, num_o, poner, quitar, r3, texto, txt, valor_rel};
use super::{ids_de, num_req, op_duplicar, op_girar, Estado, R};
use crate::json::Valor;

fn op_con(base: &[(&str, Valor)]) -> Valor {
    let mut v = valor::obj();
    for (k, x) in base {
        poner(&mut v, k, x.clone());
    }
    v
}

fn lista_ids(ids: &[String]) -> Valor {
    Valor::Lista(ids.iter().map(|x| txt(x)).collect())
}

fn ids_de_resultado(v: &Valor) -> Vec<String> {
    v.lista()
        .iter()
        .filter_map(|x| x.texto().map(String::from))
        .collect()
}

fn ent(e: &Estado, i: usize) -> Ent {
    Ent::de_datos(&e.objetos[i].o.tipo, &e.objetos[i].o.datos)
}

/// Lo que depende de una pared (se mueve con ella): no se refleja, inclina ni deforma por su cuenta.
const DE_PARED: &[&str] = &["puerta", "ventana", "hueco", "trampilla", "nota"];

/* ───────────── espejo ───────────── */

pub fn op_espejo(e: &mut Estado, op: &Valor) -> R<Valor> {
    let mut is = e.editables(&ids_de(op))?;
    let eje = texto(op, "eje");
    let k = match eje.as_str() {
        "x" => 0,
        "z" => 1,
        _ => {
            return Err(
                "eje: «x» (refleja de izquierda a derecha) o «z» (de delante a atrás)".into(),
            )
        }
    };
    let ents: Vec<Ent> = is.iter().map(|&i| ent(e, i)).collect();
    let plano = match num_o(op, "plano") {
        Some(p) => p,
        None => {
            let (mn, mx) = geo::caja_mundo(&ents).ok_or("la selección no tiene medidas")?;
            let a = if k == 0 { 0 } else { 2 };
            (mn[a] + mx[a]) / 2.0
        }
    };
    let mut creados = Vec::new();
    if matches!(op.de("copiar"), Valor::Bool(true)) {
        let ids: Vec<String> = is.iter().map(|&i| e.objetos[i].o.id.clone()).collect();
        let r = op_duplicar(
            e,
            &op_con(&[("ids", lista_ids(&ids)), ("dx", num(0.0)), ("dz", num(0.0))]),
        )?;
        creados = ids_de_resultado(&r);
        is = e.editables(&creados)?;
    }
    let mut modelos = 0;
    for i in is.iter().copied() {
        let tipo = e.objetos[i].o.tipo.clone();
        let d0 = e.objetos[i].o.datos.clone();
        let poli = geo::es_poli(&tipo, &d0);
        let w = if poli {
            geo::pts_mundo(&d0)
        } else {
            Vec::new()
        };
        let mut d = d0.clone();
        let (x, z, g) = (n(&d, "x", 0.0), n(&d, "z", 0.0), n(&d, "giroY", 0.0));
        // reflejar sobre el plano es girar a 180−g (eje x) o −g (eje z) e invertir el eje z propio del objeto
        if k == 0 {
            poner(&mut d, "x", num(r3(2.0 * plano - x)));
            poner(&mut d, "giroY", num(valor::norm_ang(180.0 - g)));
            if let Some(iz) = num_o(&d, "incZ") {
                poner(&mut d, "incZ", num(r3(-iz)));
            }
        } else {
            poner(&mut d, "z", num(r3(2.0 * plano - z)));
            poner(&mut d, "giroY", num(valor::norm_ang(-g)));
        }
        if let Some(ix) = num_o(&d, "incX") {
            poner(&mut d, "incX", num(r3(-ix)));
        }
        if let Some(c) = num_o(&d, "curva") {
            poner(&mut d, "curva", num(r3(-c)));
        }
        if let Some(dd) = geo::deformacion(&d) {
            // el eje z propio se invierte: la esquina z− pasa a z+ y su dz cambia de signo
            let mut nuevo = [[0.0; 3]; 8];
            for (j, q) in dd.iter().enumerate() {
                nuevo[j ^ 4] = [q[0], q[1], -q[2]];
            }
            poner(&mut d, "deformar", de_esquinas(&nuevo));
        }
        for c in ["x1", "z1", "x2", "z2", "puntos_mundo"] {
            quitar(&mut d, c);
        }
        if poli {
            let mut w2: Vec<[f64; 2]> = w
                .iter()
                .map(|p| {
                    if k == 0 {
                        [2.0 * plano - p[0], p[1]]
                    } else {
                        [p[0], 2.0 * plano - p[1]]
                    }
                })
                .collect();
            w2.reverse();
            d = geo::poner_mundo(&tipo, &d, &w2);
        }
        if geo::tb(&tipo) == "modelo" {
            modelos += 1;
        }
        e.objetos[i].o.datos = d;
    }
    if modelos > 0 {
        e.avisos.push(format!(
            "{} modelo{} se reflejaron en su sitio y su giro; su forma no se invierte (si no es simétrico, revísalo)",
            modelos,
            if modelos == 1 { "" } else { "s" }
        ));
    }
    Ok(if creados.is_empty() {
        num(is.len() as f64)
    } else {
        lista_ids(&creados)
    })
}

/* ───────────── duplicar en círculo ───────────── */

pub fn op_duplicar_circulo(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let c = valor::lista_num(op.de("centro"))
        .filter(|l| l.len() == 2)
        .ok_or("centro: [x, z] en metros (el punto alrededor del que se reparten)")?;
    let copias = num_o(op, "copias").unwrap_or(4.0);
    if !(1.0..=64.0).contains(&copias) || copias.fract() != 0.0 {
        return Err("copias: de 1 a 64 (sin contar el original)".into());
    }
    let angulo = num_o(op, "angulo").unwrap_or(360.0);
    if !(1.0..=360.0).contains(&angulo.abs()) {
        return Err("angulo: el arco total en grados, de 1 a 360".into());
    }
    let girar = !matches!(op.de("girar"), Valor::Bool(false));
    // 360: reparto entero (la última no cae sobre el original); un arco: de punta a punta
    let paso = if angulo.abs() >= 360.0 {
        angulo / (copias + 1.0)
    } else {
        angulo / copias
    };
    let ids: Vec<String> = is.iter().map(|&i| e.objetos[i].o.id.clone()).collect();
    let mut creados = Vec::new();
    for j in 1..=(copias as usize) {
        let r = op_duplicar(
            e,
            &op_con(&[("ids", lista_ids(&ids)), ("dx", num(0.0)), ("dz", num(0.0))]),
        )?;
        let nuevos = ids_de_resultado(&r);
        let giros: Vec<f64> = nuevos
            .iter()
            .map(|id| e.i(id).map(|k| n(&e.objetos[k].o.datos, "giroY", 0.0)))
            .collect::<R<_>>()?;
        op_girar(
            e,
            &op_con(&[
                ("ids", lista_ids(&nuevos)),
                ("grados", num(paso * j as f64)),
                ("pivote", valor::de_nums(&[c[0], c[1]])),
            ]),
        )?;
        if !girar {
            for (id, g) in nuevos.iter().zip(giros) {
                let k = e.i(id)?;
                poner(&mut e.objetos[k].o.datos, "giroY", num(g));
            }
        }
        creados.extend(nuevos);
    }
    Ok(lista_ids(&creados))
}

/* ───────────── restar (huecos) ───────────── */

fn contorno_hueco(op: &Valor) -> R<Vec<[f64; 2]>> {
    if let Some(p) = valor::puntos(op.de("puntos")) {
        if p.len() < 3 {
            return Err("puntos: al menos 3 [x, z]".into());
        }
        return Ok(p);
    }
    let (x, z) = (num_req(op, "x")?, num_req(op, "z")?);
    if let Some(r) = num_o(op, "radio") {
        if r <= 0.0 {
            return Err("radio: mayor que 0".into());
        }
        return Ok((0..28)
            .map(|k| {
                let t = k as f64 / 28.0 * std::f64::consts::TAU;
                [x + t.cos() * r, z + t.sin() * r]
            })
            .collect());
    }
    let (a, f) = (num_req(op, "ancho")?, num_req(op, "fondo")?);
    if a <= 0.0 || f <= 0.0 {
        return Err("ancho y fondo: mayores que 0".into());
    }
    let g = num_o(op, "giro").unwrap_or(0.0);
    Ok([
        [-a / 2.0, -f / 2.0],
        [a / 2.0, -f / 2.0],
        [a / 2.0, f / 2.0],
        [-a / 2.0, f / 2.0],
    ]
    .iter()
    .map(|p| {
        let q = geo::girar2(p[0], p[1], g);
        [x + q[0], z + q[1]]
    })
    .collect())
}

fn dentro(x: f64, z: f64, p: &[[f64; 2]]) -> bool {
    let mut c = false;
    let mut j = p.len() - 1;
    for i in 0..p.len() {
        let (a, b) = (p[i], p[j]);
        if (a[1] > z) != (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] {
            c = !c;
        }
        j = i;
    }
    c
}

pub fn op_restar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let id = ids_de(op)
        .into_iter()
        .next()
        .ok_or("falta id (el suelo, techo o muro)")?;
    let i = e.editables(&[id])?[0];
    let tipo = e.objetos[i].o.tipo.clone();
    let d = e.objetos[i].o.datos.clone();
    match geo::tb(&tipo) {
        "habitacion" | "techo" => {
            if matches!(texto(&d, "forma").as_str(), "pergola" | "toldo") {
                return Err("una pérgola o un toldo ya son abiertos".into());
            }
            let hueco = contorno_hueco(op)?;
            let borde = geo::pts_mundo(&d);
            if !hueco.iter().all(|p| dentro(p[0], p[1], &borde)) {
                return Err("el hueco tiene que quedar dentro de la superficie (para recortar el borde, mueve sus puntos)".into());
            }
            let loc = geo::a_local(&d, &hueco);
            let mut nd = d.clone();
            let mut ag: Vec<Valor> = d.de("agujeros").lista().to_vec();
            ag.push(valor::de_puntos(&loc));
            let k = ag.len() - 1;
            poner(&mut nd, "agujeros", Valor::Lista(ag));
            if matches!(op.de("vidrio"), Valor::Bool(true)) && geo::tb(&tipo) == "techo" {
                let mut cl: Vec<Valor> = d.de("claraboyas").lista().to_vec();
                cl.push(valor::de_puntos(&loc));
                poner(&mut nd, "claraboyas", Valor::Lista(cl));
            }
            e.objetos[i].o.datos = nd;
            Ok(num(k as f64))
        }
        "muro" => {
            // = datosHueco de editor/src/construccion/huecos_pared.ts: un objeto «hueco» unido a la pared
            let largo = n(&d, "sx", 1.0);
            let (base, alto_m, grosor) = (n(&d, "y", 0.0), n(&d, "sy", 2.6), n(&d, "sz", 0.15));
            let g = n(&d, "giroY", 0.0);
            let rad = g.to_radians();
            let (ux, uz) = (rad.cos(), -rad.sin());
            let (cx, cz) = (n(&d, "x", 0.0), n(&d, "z", 0.0));
            let u = match (num_o(op, "u"), num_o(op, "x"), num_o(op, "z")) {
                (Some(u), _, _) => u,
                (None, Some(x), Some(z)) => (x - cx) * ux + (z - cz) * uz,
                _ => 0.0,
            };
            let ancho = num_o(op, "ancho").unwrap_or(1.0);
            let alto = num_o(op, "alto").unwrap_or(1.2);
            let alf = num_o(op, "alfeizar").unwrap_or(0.0);
            let (lo, hi) = (-largo / 2.0 + 0.05, largo / 2.0 - 0.05);
            let (a, b) = ((u - ancho / 2.0).max(lo), (u + ancho / 2.0).min(hi));
            let (y0, y1) = (
                (base + alf).max(base),
                (base + alf + alto).min(base + alto_m),
            );
            if b - a < 0.1 || y1 - y0 < 0.1 {
                return Err(format!(
                    "el hueco queda fuera de la pared o es muy pequeño (la pared mide {} m de largo y {} m de alto; u va de {} a {})",
                    r3(largo), r3(alto_m), r3(lo), r3(hi)
                ));
            }
            let uc = (a + b) / 2.0;
            let nuevo = e.nuevo_id()?;
            let mut hd = valor::obj();
            for (k, v) in [
                ("x", cx + ux * uc),
                ("y", base),
                ("z", cz + uz * uc),
                ("giroY", g),
                ("sx", b - a),
                ("sy", y1 - y0),
                ("sz", grosor),
                ("alfeizar", y0 - base),
                ("muro_alto", alto_m),
            ] {
                poner(&mut hd, k, num(r3(v)));
            }
            poner(&mut hd, "muro", txt(&e.objetos[i].o.id));
            let mut props = valor::obj();
            poner(&mut props, "nombre", txt("Hueco"));
            let capa = e.objetos[i].capa.clone();
            e.objetos.push(super::Doc {
                o: super::piezas::Obj {
                    id: nuevo.clone(),
                    tipo: "hueco".into(),
                    datos: hd,
                    props,
                },
                capa,
            });
            Ok(txt(&nuevo))
        }
        b => Err(format!(
            "restar solo abre huecos en suelos (habitacion), techos y muros; «{}» es {}",
            e.objetos[i].o.id, b
        )),
    }
}

/* ───────────── inclinar ───────────── */

pub fn op_inclinar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    if op.de("x").es_nulo() && op.de("z").es_nulo() {
        return Err("falta x o z (grados; «+5» suma)".into());
    }
    let mut hechos = 0;
    let mut saltados = Vec::new();
    for i in is.iter().copied() {
        let tipo = e.objetos[i].o.tipo.clone();
        if geo::SIN_INCL.contains(&geo::tb(&tipo)) {
            saltados.push(e.objetos[i].o.id.clone());
            continue;
        }
        let d = &mut e.objetos[i].o.datos;
        for (k, campo) in [("x", "incX"), ("z", "incZ")] {
            if op.de(k).es_nulo() {
                continue;
            }
            let v = valor_rel(op.de(k), n(d, campo, 0.0)).map_err(|m| format!("{}: {}", k, m))?;
            if v.abs() > 89.0 {
                return Err(format!("{}: como mucho 89 grados", k));
            }
            poner(d, campo, num(r3(v)));
        }
        hechos += 1;
    }
    if hechos == 0 {
        return Err("ninguno se puede inclinar: muros, suelos, techos, puertas, ventanas, luces y escaleras solo giran en planta (prueba deformar)".into());
    }
    if !saltados.is_empty() {
        e.avisos.push(format!(
            "no se inclinan (solo giran en planta): {}",
            saltados.join(", ")
        ));
    }
    Ok(num(hechos as f64))
}

/* ───────────── deformar caja ───────────── */

fn de_esquinas(dd: &[V3; 8]) -> Valor {
    Valor::Lista(
        dd.iter()
            .map(|q| valor::de_nums(&[r3(q[0]), r3(q[1]), r3(q[2])]))
            .collect(),
    )
}

pub fn op_deformar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let id = ids_de(op).into_iter().next().ok_or("falta id")?;
    let i = e.editables(&[id])?[0];
    let tipo = e.objetos[i].o.tipo.clone();
    if DE_PARED.contains(&geo::tb(&tipo)) || geo::tb(&tipo) == "luz" {
        return Err(format!(
            "«{}» ({}) no se deforma: va unido a otro objeto o no tiene forma",
            e.objetos[i].o.id, tipo
        ));
    }
    if matches!(op.de("quitar"), Valor::Bool(true)) {
        quitar(&mut e.objetos[i].o.datos, "deformar");
        return Ok(Valor::Nulo);
    }
    let base = ent(e, i);
    let ahora = geo::esquinas(&base);
    let mut dd = geo::deformacion(&e.objetos[i].o.datos).unwrap_or([[0.0; 3]; 8]);
    let q_inv = geo::inv(base.q);
    let mover = |k: usize, destino: V3, dd: &mut [V3; 8]| {
        let delta = geo::restar(destino, ahora[k]);
        let l = geo::girar_v(delta, q_inv);
        dd[k] = geo::sumar(dd[k], l);
    };
    if let Valor::Lista(l) = op.de("esquinas") {
        if l.len() != 8 {
            return Err("esquinas: las 8 posiciones [x, y, z] en el mundo (orden: x + 2·y + 4·z, 0 = lado menor)".into());
        }
        for (k, p) in l.iter().enumerate() {
            let v = valor::lista_num(p)
                .filter(|v| v.len() == 3)
                .ok_or_else(|| format!("esquinas[{}]: [x, y, z]", k))?;
            mover(k, [v[0], v[1], v[2]], &mut dd);
        }
    } else {
        let k = num_req(op, "esquina")?;
        if !(0.0..8.0).contains(&k) || k.fract() != 0.0 {
            return Err("esquina: de 0 a 7 (x + 2·y + 4·z; 0 = izquierda, abajo, atrás)".into());
        }
        let k = k as usize;
        let mut p = ahora[k];
        for (j, c) in ["x", "y", "z"].iter().enumerate() {
            if !op.de(c).es_nulo() {
                p[j] = valor_rel(op.de(c), p[j]).map_err(|m| format!("{}: {}", c, m))?;
            }
            p[j] += num_o(op, &format!("d{}", c)).unwrap_or(0.0);
        }
        mover(k, p, &mut dd);
    }
    let d = &mut e.objetos[i].o.datos;
    if dd.iter().all(|q| q.iter().all(|x| x.abs() < 5e-4)) {
        quitar(d, "deformar");
    } else {
        poner(d, "deformar", de_esquinas(&dd));
    }
    let fin = geo::esquinas(&ent(e, i));
    Ok(Valor::Lista(
        fin.iter()
            .map(|p| valor::de_nums(&[r3(p[0]), r3(p[1]), r3(p[2])]))
            .collect(),
    ))
}

/* ───────────── seleccionar ───────────── */

fn llano(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' | 'Á' | 'À' | 'Ä' | 'Â' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'Ó' | 'Ò' | 'Ö' | 'Ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            c => c.to_ascii_lowercase(),
        })
        .collect()
}

pub fn op_seleccionar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let f_txt = |k: &str| llano(texto(op, k).trim());
    let (nombre, tipo, material, capa, color) = (
        f_txt("nombre"),
        f_txt("tipo"),
        f_txt("material"),
        texto(op, "capa"),
        f_txt("color"),
    );
    let tmin = valor::lista_num(op.de("tamano_min")).unwrap_or_default();
    let tmax = valor::lista_num(op.de("tamano_max")).unwrap_or_default();
    if (!tmin.is_empty() && tmin.len() != 3) || (!tmax.is_empty() && tmax.len() != 3) {
        return Err(
            "tamano_min y tamano_max: [x, y, z] en metros (0 = sin límite en ese eje)".into(),
        );
    }
    let cerca = valor::lista_num(op.de("cerca")).filter(|l| l.len() == 2);
    let radio = num_o(op, "radio").unwrap_or(10.0);
    let entre: Vec<String> = ids_de(op);
    let mut out = Vec::new();
    for (k, d) in e.objetos.iter().enumerate() {
        if !entre.is_empty() && !entre.contains(&d.o.id) {
            continue;
        }
        let etq = llano(&format!(
            "{} {} {}",
            texto(&d.o.props, "nombre"),
            e.nombres
                .iter()
                .find(|(i, _)| *i == d.o.id)
                .map_or("", |(_, n)| n.as_str()),
            d.o.tipo.split(':').next_back().unwrap_or("")
        ));
        if !nombre.is_empty() && !nombre.split_whitespace().all(|w| etq.contains(w)) {
            continue;
        }
        if !tipo.is_empty() && !llano(&d.o.tipo).contains(&tipo) {
            continue;
        }
        if !material.is_empty() && !llano(&texto(&d.o.datos, "material")).contains(&material) {
            continue;
        }
        if !color.is_empty() && llano(&texto(&d.o.datos, "color")) != color {
            continue;
        }
        if !capa.is_empty()
            && d.capa != capa
            && !e
                .capas
                .iter()
                .any(|(id, c)| *id == capa && texto(c, "nombre") == d.capa)
        {
            continue;
        }
        if !tmin.is_empty() || !tmax.is_empty() || cerca.is_some() {
            let Some((mn, mx)) = geo::caja_mundo(&[ent(e, k)]) else {
                continue;
            };
            let t = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
            if tmin.iter().zip(t).any(|(lo, v)| *lo > 0.0 && v < *lo)
                || tmax.iter().zip(t).any(|(hi, v)| *hi > 0.0 && v > *hi)
            {
                continue;
            }
            if let Some(c) = &cerca {
                let (x, z) = ((mn[0] + mx[0]) / 2.0, (mn[2] + mx[2]) / 2.0);
                if (x - c[0]).hypot(z - c[1]) > radio {
                    continue;
                }
            }
        }
        out.push(d.o.id.clone());
    }
    Ok(lista_ids(&out))
}

/* ───────────── alinear y distribuir ───────────── */

fn eje3(op: &Valor) -> R<usize> {
    match texto(op, "eje").as_str() {
        "x" => Ok(0),
        "y" => Ok(1),
        "z" => Ok(2),
        _ => Err("eje: x, y o z".into()),
    }
}

fn mover_eje(e: &mut Estado, i: usize, a: usize, delta: f64) {
    if delta.abs() < 1e-9 {
        return;
    }
    let k = ["x", "y", "z"][a];
    let d = &mut e.objetos[i].o.datos;
    let v = n(d, k, 0.0) + delta;
    poner(d, k, num(r3(v)));
    for c in ["x1", "z1", "x2", "z2", "puntos_mundo"] {
        quitar(d, c);
    }
}

fn cajas(e: &Estado, is: &[usize]) -> R<Vec<(V3, V3)>> {
    is.iter()
        .map(|&i| {
            geo::caja_mundo(&[ent(e, i)])
                .ok_or_else(|| format!("«{}» no tiene medidas", e.objetos[i].o.id))
        })
        .collect()
}

pub fn op_alinear(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    if is.len() < 2 && op.de("a").es_nulo() {
        return Err(
            "hacen falta al menos 2 objetos (o «a»: la coordenada a la que llevarlos)".into(),
        );
    }
    let a = eje3(op)?;
    let modo = match op.de("modo") {
        Valor::Nulo => "centro".to_string(),
        v => v.texto().unwrap_or("").to_string(),
    };
    let lado = |c: &(V3, V3)| match modo.as_str() {
        "min" => Ok(c.0[a]),
        "max" => Ok(c.1[a]),
        "centro" => Ok((c.0[a] + c.1[a]) / 2.0),
        o => Err(format!("modo «{}»: min, centro o max", o)),
    };
    let cs = cajas(e, &is)?;
    let destino = if let Some(v) = num_o(op, "a") {
        v
    } else if let Some(r) = op.de("referencia").texto() {
        let j = e.i(r)?;
        let c = geo::caja_mundo(&[ent(e, j)]).ok_or("la referencia no tiene medidas")?;
        lado(&c)?
    } else {
        let vs: Vec<f64> = cs.iter().map(&lado).collect::<R<_>>()?;
        match modo.as_str() {
            "min" => vs.iter().cloned().fold(f64::INFINITY, f64::min),
            "max" => vs.iter().cloned().fold(f64::NEG_INFINITY, f64::max),
            _ => {
                let (mn, mx) = cs
                    .iter()
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), c| {
                        (lo.min(c.0[a]), hi.max(c.1[a]))
                    });
                (mn + mx) / 2.0
            }
        }
    };
    for (k, &i) in is.iter().enumerate() {
        let d = destino - lado(&cs[k])?;
        mover_eje(e, i, a, d);
    }
    Ok(num(r3(destino)))
}

pub fn op_distribuir(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let a = eje3(op)?;
    let sep = num_o(op, "separacion");
    if is.len() < 3 && sep.is_none() {
        return Err("hacen falta al menos 3 objetos (o «separacion» con 2)".into());
    }
    let cs = cajas(e, &is)?;
    let mut orden: Vec<usize> = (0..is.len()).collect();
    orden.sort_by(|&p, &q| (cs[p].0[a] + cs[p].1[a]).total_cmp(&(cs[q].0[a] + cs[q].1[a])));
    let tam: Vec<f64> = cs.iter().map(|c| c.1[a] - c.0[a]).collect();
    let hueco = match sep {
        Some(s) => s,
        None => {
            let (p, u) = (orden[0], orden[orden.len() - 1]);
            let total = cs[u].1[a] - cs[p].0[a];
            let ocupado: f64 = tam.iter().sum();
            (total - ocupado) / (is.len() - 1) as f64
        }
    };
    let mut cursor = cs[orden[0]].1[a] + hueco;
    for &k in orden.iter().skip(1) {
        let d = cursor - cs[k].0[a];
        mover_eje(e, is[k], a, d);
        cursor += tam[k] + hueco;
    }
    Ok(num(r3(hueco)))
}
