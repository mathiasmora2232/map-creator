//! Motor de operaciones del mapa (docs/mcp/catalogo.md → «Capa compartida»): una función pura que recibe los objetos, grupos y capas
//! de un mapa y una lista de operaciones, y devuelve qué documentos cambian (antes y después) o el error de la primera que falla, sin
//! aplicar nada (todo o nada). No toca la base ni la escena: lo guarda quien llama (el servidor en Python, con su historial, o el editor).
//!
//! El registro (`REGISTRO`) da nombre, descripción y esquema JSON de cada operación: el MCP arma con él sus herramientas y
//! `listar_operaciones`, y el editor lo recibe por el motor WASM. Unidades: metros y grados.
//!
//! Entrada (JSON):
//! `{"mapa", "objetos": [{id, tipo, datos, props, capa}], "grupos": [{id, …}], "capas": [{id, …}],
//!   "piezas": [{id, version, nombre, objetos: [{id, tipo, datos, props}]}], "ids": [ids nuevos de objetos], "ids_grupos": [...],
//!   "operaciones": [{"op": "mover", …}, …]}`
//! Salida: `{"ok": true, "objetos": [{id, antes, despues}], "grupos": […], "capas": […], "piezas": [{id, objetos}], "resultados": […],
//!   "avisos": […]}` o `{"ok": false, "indice", "op", "error"}`.

pub mod calc;
pub mod geo;
mod mas;
pub mod paridad;
pub mod piezas;
pub mod registro;
pub mod valor;

use crate::json::{self, Valor};
use geo::{Ent, OpForma};
use piezas::Obj;
use valor::{
    a_texto, escribir, escribir_texto, n, num, num_o, poner, quitar, r3, texto, txt, valor_rel,
};

/// Un objeto del mapa con su capa.
#[derive(Debug, Clone, PartialEq)]
struct Doc {
    o: Obj,
    capa: String,
}

#[derive(Debug, Clone)]
struct Pieza {
    id: String,
    version: f64,
    nombre: String,
    objetos: Vec<Obj>,
}

#[derive(Debug, Clone)]
struct Estado {
    mapa: String,
    objetos: Vec<Doc>,
    grupos: Vec<(String, Valor)>,
    capas: Vec<(String, Valor)>,
    piezas: Vec<Pieza>,
    ids: Vec<String>,
    ids_grupos: Vec<String>,
    /// contenido nuevo de piezas («aplicar al original»)
    piezas_nuevas: Vec<(String, Vec<Obj>)>,
    avisos: Vec<String>,
    /// nombres que el motor no ve en los datos (los modelos importados: el nombre de su asset), para `seleccionar`
    nombres: Vec<(String, String)>,
}

type R<T> = Result<T, String>;

fn obj_de(v: &Valor) -> Obj {
    Obj {
        id: texto(v, "id"),
        tipo: texto(v, "tipo"),
        datos: if matches!(v.de("datos"), Valor::Objeto(_)) {
            v.de("datos").clone()
        } else {
            valor::obj()
        },
        props: if matches!(v.de("props"), Valor::Objeto(_)) {
            v.de("props").clone()
        } else {
            valor::obj()
        },
    }
}

fn pares(v: &Valor) -> Vec<(String, Valor)> {
    v.lista()
        .iter()
        .filter_map(|g| {
            let id = texto(g, "id");
            if id.is_empty() {
                return None;
            }
            let mut d = g.clone();
            quitar(&mut d, "id");
            Some((id, d))
        })
        .collect()
}

impl Estado {
    fn de(v: &Valor) -> Estado {
        Estado {
            mapa: texto(v, "mapa"),
            objetos: v
                .de("objetos")
                .lista()
                .iter()
                .map(|x| Doc {
                    o: obj_de(x),
                    capa: {
                        let c = texto(x, "capa");
                        if c.is_empty() {
                            "General".into()
                        } else {
                            c
                        }
                    },
                })
                .filter(|d| !d.o.id.is_empty())
                .collect(),
            grupos: pares(v.de("grupos")),
            capas: pares(v.de("capas")),
            piezas: v
                .de("piezas")
                .lista()
                .iter()
                .map(|p| Pieza {
                    id: texto(p, "id"),
                    version: n(p, "version", 1.0),
                    nombre: texto(p, "nombre"),
                    objetos: p.de("objetos").lista().iter().map(obj_de).collect(),
                })
                .collect(),
            ids: v
                .de("ids")
                .lista()
                .iter()
                .filter_map(|x| x.texto().map(String::from))
                .collect(),
            ids_grupos: v
                .de("ids_grupos")
                .lista()
                .iter()
                .filter_map(|x| x.texto().map(String::from))
                .collect(),
            piezas_nuevas: Vec::new(),
            avisos: Vec::new(),
            nombres: match v.de("nombres") {
                Valor::Objeto(l) => l
                    .iter()
                    .filter_map(|(k, x)| x.texto().map(|t| (k.clone(), t.to_string())))
                    .collect(),
                _ => Vec::new(),
            },
        }
    }

    fn i(&self, id: &str) -> R<usize> {
        let pos = |k: &str| self.objetos.iter().position(|d| d.o.id == k);
        // el id tal cual o la clave del editor («n» + id)
        pos(id)
            .or_else(|| id.strip_prefix('n').and_then(pos))
            .ok_or_else(|| format!("no hay ningún objeto «{}» en el mapa", id))
    }

    fn bloqueada(&self, capa: &str) -> bool {
        self.capas.iter().any(|(id, c)| {
            (id == capa || texto(c, "nombre") == capa)
                && matches!(c.de("bloqueada"), Valor::Bool(true))
        })
    }

    /// Índices de esos ids, comprobando que existen y que su capa no está bloqueada.
    fn editables(&self, ids: &[String]) -> R<Vec<usize>> {
        if ids.is_empty() {
            return Err("falta ids (los objetos a cambiar)".into());
        }
        let mut out = Vec::new();
        for id in ids {
            let i = self.i(id)?;
            if self.bloqueada(&self.objetos[i].capa) {
                return Err(format!(
                    "«{}» está en la capa «{}», que está bloqueada",
                    self.objetos[i].o.id, self.objetos[i].capa
                ));
            }
            if !out.contains(&i) {
                out.push(i);
            }
        }
        Ok(out)
    }

    fn nuevo_id(&mut self) -> R<String> {
        if self.ids.is_empty() {
            return Err(
                "faltan ids nuevos para crear objetos (los pone quien llama en «ids»)".into(),
            );
        }
        Ok(self.ids.remove(0))
    }

    fn nuevo_grupo(&mut self) -> R<String> {
        if self.ids_grupos.is_empty() {
            return Err(
                "faltan ids nuevos de grupos (los pone quien llama en «ids_grupos»)".into(),
            );
        }
        Ok(self.ids_grupos.remove(0))
    }

    fn pieza(&self, id: &str) -> R<&Pieza> {
        self.piezas.iter().find(|p| p.id == id).ok_or_else(|| {
            format!(
                "no está la pieza «{}» (la pone quien llama en «piezas»)",
                id
            )
        })
    }

    fn copia(&self, ins: &str) -> Vec<usize> {
        (0..self.objetos.len())
            .filter(|&i| piezas::ins_de(&self.objetos[i].o).as_deref() == Some(ins))
            .collect()
    }

    fn poner_grupo(&mut self, id: &str, g: Option<Valor>) {
        self.grupos.retain(|(k, _)| k != id);
        if let Some(g) = g {
            self.grupos.push((id.to_string(), g));
        }
    }
}

/* ───────────── lectura de parámetros ───────────── */

fn ids_de(op: &Valor) -> Vec<String> {
    match op.de("ids") {
        Valor::Lista(l) => l
            .iter()
            .filter_map(|x| x.texto().map(String::from))
            .collect(),
        Valor::Texto(t) => vec![t.clone()],
        _ => match op.de("id").texto() {
            Some(t) => vec![t.to_string()],
            None => Vec::new(),
        },
    }
}

fn num_req(op: &Valor, k: &str) -> R<f64> {
    num_o(op, k).ok_or_else(|| format!("falta «{}» (un número)", k))
}

fn idx(op: &Valor, k: &str) -> R<usize> {
    let x = num_req(op, k)?;
    if x < 0.0 || x.fract() != 0.0 {
        return Err(format!("«{}» tiene que ser un entero desde 0", k));
    }
    Ok(x as usize)
}

/* ───────────── las operaciones ───────────── */

fn op_mover(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let delta = ["dx", "dy", "dz"].map(|k| num_o(op, k).unwrap_or(0.0));
    for i in is.iter().copied() {
        let d = &mut e.objetos[i].o.datos;
        for (j, k) in ["x", "y", "z"].iter().enumerate() {
            let actual = n(d, k, 0.0);
            let mut v = actual + delta[j];
            if !op.de(k).es_nulo() {
                v = valor_rel(op.de(k), actual).map_err(|m| format!("{}: {}", k, m))? + delta[j];
            }
            if (v - actual).abs() > 0.0 {
                poner(d, k, num(r3(v)));
            }
        }
    }
    Ok(num(is.len() as f64))
}

fn centro_planta(e: &Estado, is: &[usize]) -> [f64; 2] {
    let ents: Vec<Ent> = is
        .iter()
        .map(|&i| Ent::de_datos(&e.objetos[i].o.tipo, &e.objetos[i].o.datos))
        .collect();
    match geo::caja(&ents) {
        Some(c) if ents.len() > 1 => {
            let m = c.a_mundo([(c.mn[0] + c.mx[0]) / 2.0, 0.0, (c.mn[2] + c.mx[2]) / 2.0]);
            [m[0], m[2]]
        }
        _ => is.first().map_or([0.0; 2], |&i| {
            [
                n(&e.objetos[i].o.datos, "x", 0.0),
                n(&e.objetos[i].o.datos, "z", 0.0),
            ]
        }),
    }
}

fn op_girar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let g = num_req(op, "grados")?;
    let pivote = match op.de("pivote") {
        Valor::Nulo => "centro".to_string(),
        v => v.texto().unwrap_or("").to_string(),
    };
    let c = match (pivote.as_str(), op.de("pivote")) {
        (_, Valor::Lista(_)) => {
            let p = valor::lista_num(op.de("pivote"))
                .filter(|l| l.len() == 2)
                .ok_or("pivote: [x, z]")?;
            Some([p[0], p[1]])
        }
        ("propio", _) => None,
        ("centro", _) => Some(centro_planta(e, &is)),
        (o, _) => {
            return Err(format!(
                "pivote «{}» desconocido (centro, propio o [x, z])",
                o
            ))
        }
    };
    for i in is.iter().copied() {
        let d = &mut e.objetos[i].o.datos;
        if let Some([cx, cz]) = c {
            let [x, z] = geo::girar2(n(d, "x", 0.0) - cx, n(d, "z", 0.0) - cz, g);
            poner(d, "x", num(r3(cx + x)));
            poner(d, "z", num(r3(cz + z)));
        }
        let ng = valor::norm_ang(n(d, "giroY", 0.0) + g);
        poner(d, "giroY", num(ng));
    }
    Ok(num(is.len() as f64))
}

fn op_escalar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let ents: Vec<Ent> = is
        .iter()
        .map(|&i| Ent::de_datos(&e.objetos[i].o.tipo, &e.objetos[i].o.datos))
        .collect();
    let c = geo::caja(&ents).ok_or("la selección no tiene medidas")?;
    let (f, anc, medida) = if let Some(fs) = valor::lista_num(op.de("factores")) {
        if fs.len() != 3 || fs.iter().any(|x| *x <= 0.0) {
            return Err("factores: [fx, fy, fz], mayores que 0".into());
        }
        let a = match valor::lista_num(op.de("ancla")) {
            Some(a) if a.len() == 3 => [a[0], a[1], a[2]],
            None => [0.0, -1.0, 0.0],
            _ => {
                return Err(
                    "ancla con factores: [ax, ay, az] entre −1 (mínimo) y 1 (máximo)".into(),
                )
            }
        };
        ([fs[0], fs[1], fs[2]], geo::ancla_de(&c, a), Valor::Nulo)
    } else {
        let eje = geo::eje_i(&texto(op, "eje")).ok_or("eje: x (ancho), y (alto) o z (fondo)")?;
        let v = op.de("valor");
        let rel = valor::es_rel(v);
        let x = valor_rel(v, 0.0).map_err(|m| format!("valor: {}", m))?;
        let ancla = match op.de("ancla") {
            Valor::Nulo => "min".to_string(),
            a => a.texto().unwrap_or("").to_string(),
        };
        let (f, anc, l2) = geo::exacto(&c, eje, x, &ancla, rel)?;
        (f, anc, num(r3(l2)))
    };
    let r = geo::aplicar(&c, &ents, f, anc);
    for (k, &i) in is.iter().enumerate() {
        if let Some(d) = &r[k].datos {
            e.objetos[i].o.datos = d.clone();
        }
    }
    Ok(medida)
}

fn puntos_validos(v: &Valor) -> bool {
    match v {
        Valor::Lista(ps) => {
            ps.len() >= 3
                && ps.iter().all(|p| match p {
                    Valor::Lista(c) => {
                        c.len() == 2
                            && c.iter()
                                .all(|x| matches!(x, Valor::Num(n) if n.is_finite()))
                    }
                    _ => false,
                })
        }
        _ => false,
    }
}

fn op_editar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let capa = match op.de("capa").texto() {
        Some(c) => Some(nombre_capa(e, c)?),
        None => None,
    };
    if let Some(c) = &capa {
        if e.bloqueada(c) {
            return Err(format!("la capa «{}» está bloqueada", c));
        }
    }
    for i in is.iter().copied() {
        if let Valor::Objeto(cambios) = op.de("datos") {
            for (k, v) in cambios {
                if k == "id" || k.is_empty() {
                    continue;
                }
                let d = &mut e.objetos[i].o.datos;
                if num_o(d, k).is_some()
                    && matches!(v, Valor::Bool(_) | Valor::Lista(_) | Valor::Objeto(_))
                {
                    return Err(format!("datos.{}: tiene que ser un número", k));
                }
                if k == "puntos" && !v.es_nulo() && !puntos_validos(v) {
                    return Err("datos.puntos: lista de al menos 3 puntos [x, z] finitos".into());
                }
                match v {
                    Valor::Nulo => quitar(d, k),
                    Valor::Num(_) | Valor::Texto(_)
                        if num_o(d, k).is_some() || valor::es_rel(v) =>
                    {
                        let x = valor_rel(v, num_o(d, k).unwrap_or(0.0))
                            .map_err(|m| format!("datos.{}: {}", k, m))?;
                        poner(d, k, num(r3(x)));
                    }
                    Valor::Num(x) if !x.is_finite() => {
                        return Err(format!("datos.{}: no es un número finito", k))
                    }
                    otro => poner(d, k, otro.clone()),
                }
            }
        }
        if let Valor::Objeto(cambios) = op.de("props") {
            for (k, v) in cambios {
                if k == "pieza" {
                    return Err("props.pieza no se cambia a mano: usa revertir_copia, desvincular_copia o aplicar_copia".into());
                }
                let p = &mut e.objetos[i].o.props;
                if v.es_nulo() {
                    quitar(p, k);
                } else {
                    poner(p, k, v.clone());
                }
            }
        }
        if let Some(nm) = op.de("nombre").texto() {
            poner(&mut e.objetos[i].o.props, "nombre", txt(nm));
        }
        if let Some(c) = &capa {
            e.objetos[i].capa = c.clone();
        }
    }
    Ok(num(is.len() as f64))
}

fn poli_editable(e: &Estado, op: &Valor) -> R<usize> {
    let id = ids_de(op).into_iter().next().ok_or("falta id")?;
    let i = e.editables(&[id])?[0];
    let o = &e.objetos[i].o;
    if !geo::puede_puntos(&o.tipo, &o.datos) {
        return Err(format!(
            "«{}» ({}) no tiene puntos que editar: solo suelos, techos planos y plataformas",
            o.id, o.tipo
        ));
    }
    Ok(i)
}

fn op_mover_vertice(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = poli_editable(e, op)?;
    let k = idx(op, "indice")?;
    let o = &e.objetos[i].o;
    let d0 = geo::a_poligono(&o.tipo, &o.datos);
    let w = geo::pts_mundo(&d0);
    let p0 = *w
        .get(k)
        .ok_or_else(|| format!("no hay punto {} (tiene {})", k, w.len()))?;
    let mut p = p0;
    if !op.de("x").es_nulo() {
        p[0] = valor_rel(op.de("x"), p0[0]).map_err(|m| format!("x: {}", m))?;
    }
    if !op.de("z").es_nulo() {
        p[1] = valor_rel(op.de("z"), p0[1]).map_err(|m| format!("z: {}", m))?;
    }
    p[0] += num_o(op, "dx").unwrap_or(0.0);
    p[1] += num_o(op, "dz").unwrap_or(0.0);
    let nd = geo::mover_punto(&o.tipo, &d0, k, p)?;
    e.objetos[i].o.datos = nd;
    Ok(valor::de_nums(&[r3(p[0]), r3(p[1])]))
}

fn op_insertar_vertice(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = poli_editable(e, op)?;
    let lado = idx(op, "arista")?;
    let t = num_o(op, "t").unwrap_or(0.5);
    if !(0.0..=1.0).contains(&t) {
        return Err("t va de 0 (inicio de la arista) a 1 (final)".into());
    }
    let p = match (num_o(op, "x"), num_o(op, "z")) {
        (Some(x), Some(z)) => Some([x, z]),
        (None, None) => None,
        _ => return Err("x y z van juntos (o ninguno, y se usa t)".into()),
    };
    let o = &e.objetos[i].o;
    let d0 = geo::a_poligono(&o.tipo, &o.datos);
    let (nd, k) = geo::insertar_punto(&o.tipo, &d0, lado, t, p)?;
    e.objetos[i].o.datos = nd;
    Ok(num(k as f64))
}

fn op_quitar_vertice(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = poli_editable(e, op)?;
    let k = idx(op, "indice")?;
    let o = &e.objetos[i].o;
    let d0 = geo::a_poligono(&o.tipo, &o.datos);
    e.objetos[i].o.datos = geo::quitar_punto(&o.tipo, &d0, k)?;
    Ok(Valor::Nulo)
}

fn op_forma(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = poli_editable(e, op)?;
    let f = |k| num_o(op, k).unwrap_or(0.0);
    let o = OpForma {
        ancho: f("ancho"),
        fondo: f("fondo"),
        lados: f("lados"),
        puntas: f("puntas"),
        interno: f("interno"),
        radio: f("radio"),
        segmentos: f("segmentos"),
    };
    let ob = &e.objetos[i].o;
    let d0 = geo::a_poligono(&ob.tipo, &ob.datos);
    e.objetos[i].o.datos = geo::forma(&ob.tipo, &d0, &texto(op, "forma"), &o)?;
    Ok(num(geo::locales(&e.objetos[i].o.datos).len() as f64))
}

fn op_a_poligono(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = poli_editable(e, op)?;
    let o = &e.objetos[i].o;
    e.objetos[i].o.datos = geo::a_poligono(&o.tipo, &o.datos);
    Ok(num(geo::locales(&e.objetos[i].o.datos).len() as f64))
}

fn op_duplicar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let copias = num_o(op, "copias").unwrap_or(1.0);
    if !(1.0..=50.0).contains(&copias) || copias.fract() != 0.0 {
        return Err("copias: de 1 a 50".into());
    }
    let (dx, dz) = (
        num_o(op, "dx").unwrap_or(2.0),
        num_o(op, "dz").unwrap_or(0.0),
    );
    let mut creados = Vec::new();
    for c in 1..=(copias as usize) {
        let mut ids: Vec<(String, String)> = Vec::new();
        for &i in &is {
            ids.push((e.objetos[i].o.id.clone(), e.nuevo_id()?));
        }
        let nuevos: Vec<String> = ids.iter().map(|(_, b)| b.clone()).collect();
        // una copia de una copia de pieza es otra copia (otra «ins»)
        let mut ins_nuevas: Vec<(String, String)> = Vec::new();
        for (k, &i) in is.iter().enumerate() {
            let d0 = &e.objetos[i];
            let mut d = Doc {
                o: d0.o.clone(),
                capa: d0.capa.clone(),
            };
            d.o.id = nuevos[k].clone();
            d.o.datos = piezas::cambiar_ids(&d.o.datos, &ids);
            // una puerta o ventana sigue en su pared: la copia de la pared si también se copia (cambiar_ids), si no, la misma
            let x = n(&d.o.datos, "x", 0.0) + dx * c as f64;
            let z = n(&d.o.datos, "z", 0.0) + dz * c as f64;
            poner(&mut d.o.datos, "x", num(r3(x)));
            poner(&mut d.o.datos, "z", num(r3(z)));
            for k in ["x1", "z1", "x2", "z2", "puntos_mundo"] {
                quitar(&mut d.o.datos, k);
            }
            if let Some(ins) = piezas::ins_de(&d.o) {
                let nueva = match ins_nuevas.iter().find(|(a, _)| *a == ins) {
                    Some((_, b)) => b.clone(),
                    None => {
                        let b = format!("i{}", nuevos[k].rsplit('-').next().unwrap_or("x"));
                        ins_nuevas.push((ins.clone(), b.clone()));
                        b
                    }
                };
                let mut en = d.o.props.de("pieza").clone();
                poner(&mut en, "ins", txt(&nueva));
                if let Some(o) = valor::lista_num(en.de("o")).filter(|l| l.len() >= 3) {
                    let mut o2 = o.clone();
                    o2[0] = r3(o[0] + dx * c as f64);
                    o2[2] = r3(o[2] + dz * c as f64);
                    poner(&mut en, "o", valor::de_nums(&o2));
                }
                if let Some(rf) = valor::lista_num(en.de("rf")).filter(|l| l.len() >= 3) {
                    let mut r2 = rf.clone();
                    r2[0] = r3(rf[0] + dx * c as f64);
                    r2[2] = r3(rf[2] + dz * c as f64);
                    poner(&mut en, "rf", valor::de_nums(&r2));
                }
                poner(&mut d.o.props, "pieza", en);
            }
            creados.push(d.o.id.clone());
            e.objetos.push(d);
        }
    }
    Ok(Valor::Lista(creados.iter().map(|x| txt(x)).collect()))
}

fn op_borrar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    let mut fuera: Vec<String> = is.iter().map(|&i| e.objetos[i].o.id.clone()).collect();
    // las puertas, ventanas y huecos de una pared borrada se van con ella
    let muros = fuera.clone();
    for d in &e.objetos {
        if let Some(m) = d.o.datos.de("muro").texto() {
            if muros.iter().any(|x| x == m) && !fuera.contains(&d.o.id) {
                fuera.push(d.o.id.clone());
            }
        }
    }
    e.objetos.retain(|d| !fuera.contains(&d.o.id));
    let claves: Vec<String> = fuera.iter().map(|x| format!("n{}", x)).collect();
    let mut cambios = Vec::new();
    for (gid, g) in &e.grupos {
        let m: Vec<Valor> = g
            .de("miembros")
            .lista()
            .iter()
            .filter(|x| x.texto().is_some_and(|t| !claves.iter().any(|c| c == t)))
            .cloned()
            .collect();
        if m.len() != g.de("miembros").lista().len() {
            let mut g2 = g.clone();
            let queda = m.len();
            poner(&mut g2, "miembros", Valor::Lista(m));
            cambios.push((gid.clone(), if queda >= 2 { Some(g2) } else { None }));
        }
    }
    for (gid, g) in cambios {
        if g.is_none() {
            // auditoría 2 (medio 15): un grupo que se queda con uno o ningún miembro se deshace, pero avisando
            let nombre = e
                .grupos
                .iter()
                .find(|(k, _)| *k == gid)
                .and_then(|(_, g)| g.de("nombre").texto().map(str::to_string))
                .unwrap_or_else(|| gid.clone());
            e.avisos.push(format!(
                "el grupo «{}» se deshizo: le quedaba menos de 2 objetos",
                nombre
            ));
        }
        e.poner_grupo(&gid, g);
    }
    Ok(Valor::Lista(fuera.iter().map(|x| txt(x)).collect()))
}

fn op_agrupar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let is = e.editables(&ids_de(op))?;
    if is.len() < 2 {
        return Err("hacen falta al menos 2 objetos para agrupar".into());
    }
    let gid = e.nuevo_grupo()?;
    let claves: Vec<String> = is
        .iter()
        .map(|&i| format!("n{}", e.objetos[i].o.id))
        .collect();
    // un objeto está en un solo grupo: sale de los que tuviera
    let mut cambios = Vec::new();
    for (k, g) in &e.grupos {
        let m: Vec<Valor> = g
            .de("miembros")
            .lista()
            .iter()
            .filter(|x| x.texto().is_some_and(|t| !claves.iter().any(|c| c == t)))
            .cloned()
            .collect();
        if m.len() != g.de("miembros").lista().len() {
            let mut g2 = g.clone();
            let queda = m.len();
            poner(&mut g2, "miembros", Valor::Lista(m));
            cambios.push((k.clone(), if queda >= 2 { Some(g2) } else { None }));
        }
    }
    for (k, g) in cambios {
        e.poner_grupo(&k, g);
    }
    let mut g = valor::obj();
    poner(&mut g, "mapa", txt(&e.mapa));
    let nombre = texto(op, "nombre");
    poner(
        &mut g,
        "nombre",
        txt(if nombre.is_empty() { "Grupo" } else { &nombre }),
    );
    poner(
        &mut g,
        "miembros",
        Valor::Lista(claves.iter().map(|c| txt(c)).collect()),
    );
    poner(&mut g, "capa", txt(&e.objetos[is[0]].capa));
    e.poner_grupo(&gid, Some(g));
    Ok(txt(&gid))
}

fn op_desagrupar(e: &mut Estado, op: &Valor) -> R<Valor> {
    let gid = texto(op, "grupo");
    if !e.grupos.iter().any(|(k, _)| *k == gid) {
        return Err(format!("no hay ningún grupo «{}»", gid));
    }
    if e.grupos
        .iter()
        .any(|(k, g)| *k == gid && !g.de("pieza").es_nulo())
    {
        e.avisos.push(format!(
            "«{}» era el grupo de una copia de pieza: los objetos siguen enlazados a la pieza",
            gid
        ));
    }
    e.poner_grupo(&gid, None);
    Ok(Valor::Nulo)
}

/// = `idCapa` del editor: «capa-» + el nombre en minúsculas con todo lo que no es a-z0-9 cambiado por «-», hasta 40.
fn id_capa(nombre: &str) -> String {
    let mut out = String::new();
    for c in nombre.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    format!("capa-{}", out.chars().take(40).collect::<String>())
}

/// Nombre de una capa (los objetos guardan el nombre, no el id). «General» siempre existe.
fn nombre_capa(e: &Estado, c: &str) -> R<String> {
    if c == "General" || c == "general" {
        return Ok("General".into());
    }
    Ok(texto(&e.capas[capa_i(e, c)?].1, "nombre"))
}

fn capa_i(e: &Estado, c: &str) -> R<usize> {
    e.capas
        .iter()
        .position(|(id, v)| id == c || texto(v, "nombre") == c)
        .ok_or_else(|| format!("no hay ninguna capa «{}»", c))
}

fn op_crear_capa(e: &mut Estado, op: &Valor) -> R<Valor> {
    let nombre = texto(op, "nombre").trim().to_string();
    if nombre.is_empty() || nombre.chars().count() > 60 {
        return Err("nombre: de 1 a 60 letras".into());
    }
    let id = id_capa(&nombre);
    if e.capas
        .iter()
        .any(|(k, v)| *k == id || texto(v, "nombre").eq_ignore_ascii_case(&nombre))
        || nombre == "General"
    {
        return Err(format!("ya hay una capa «{}»", nombre));
    }
    let mut c = valor::obj();
    poner(&mut c, "nombre", txt(&nombre));
    poner(
        &mut c,
        "color",
        txt(&color(op)?.unwrap_or_else(|| "#7c8a99".into())),
    );
    poner(
        &mut c,
        "visible",
        Valor::Bool(!matches!(op.de("visible"), Valor::Bool(false))),
    );
    poner(
        &mut c,
        "bloqueada",
        Valor::Bool(matches!(op.de("bloqueada"), Valor::Bool(true))),
    );
    poner(
        &mut c,
        "orden",
        num(num_o(op, "orden").unwrap_or(e.capas.len() as f64 + 1.0)),
    );
    e.capas.push((id.clone(), c));
    Ok(txt(&id))
}

fn color(op: &Valor) -> R<Option<String>> {
    match op.de("color") {
        Valor::Nulo => Ok(None),
        Valor::Texto(t)
            if t.len() == 7
                && t.starts_with('#')
                && t[1..].chars().all(|c| c.is_ascii_hexdigit()) =>
        {
            Ok(Some(t.to_lowercase()))
        }
        _ => Err("color: #rrggbb".into()),
    }
}

fn op_editar_capa(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = capa_i(e, &texto(op, "capa"))?;
    let col = color(op)?;
    let viejo = texto(&e.capas[i].1, "nombre");
    if let Some(nm) = op.de("nombre").texto() {
        let nm = nm.trim().to_string();
        if nm.is_empty() || nm.chars().count() > 60 {
            return Err("nombre: de 1 a 60 letras".into());
        }
        if nm != viejo && (nm == "General" || e.capas.iter().any(|(_, v)| texto(v, "nombre") == nm))
        {
            return Err(format!("ya hay una capa «{}»", nm));
        }
        // los objetos y grupos guardan el nombre: pasan al nuevo
        for d in e.objetos.iter_mut().filter(|d| d.capa == viejo) {
            d.capa = nm.clone();
        }
        for (_, g) in e.grupos.iter_mut() {
            if texto(g, "capa") == viejo {
                poner(g, "capa", txt(&nm));
            }
        }
        poner(&mut e.capas[i].1, "nombre", txt(&nm));
    }
    let c = &mut e.capas[i].1;
    if let Some(col) = col {
        poner(c, "color", txt(&col));
    }
    for k in ["visible", "bloqueada"] {
        if let Valor::Bool(b) = op.de(k) {
            poner(c, k, Valor::Bool(*b));
        }
    }
    if let Some(o) = num_o(op, "orden") {
        poner(c, "orden", num(o));
    }
    Ok(txt(&e.capas[i].0))
}

fn op_borrar_capa(e: &mut Estado, op: &Valor) -> R<Valor> {
    let i = capa_i(e, &texto(op, "capa"))?;
    let (id, c) = e.capas[i].clone();
    let nombre = texto(&c, "nombre");
    let destino = nombre_capa(e, op.de("destino").texto().unwrap_or("General"))?;
    if destino == nombre {
        return Err("el destino no puede ser la misma capa".into());
    }
    let mut movidos = 0;
    for d in e.objetos.iter_mut() {
        if d.capa == nombre || d.capa == id {
            d.capa = destino.clone();
            movidos += 1;
        }
    }
    e.capas.remove(i);
    Ok(num(movidos as f64))
}

/* ───────────── piezas ───────────── */

fn grupo_copia(e: &Estado, nombre: &str, pieza: &str, ids: &[String], capa: &str) -> Option<Valor> {
    if ids.len() < 2 {
        return None;
    }
    let mut g = valor::obj();
    poner(&mut g, "mapa", txt(&e.mapa));
    poner(&mut g, "nombre", txt(nombre));
    poner(
        &mut g,
        "miembros",
        Valor::Lista(ids.iter().map(|x| txt(&format!("n{}", x))).collect()),
    );
    poner(&mut g, "capa", txt(capa));
    poner(&mut g, "pieza", txt(pieza));
    Some(g)
}

fn poner_copia(e: &mut Estado, objs: Vec<Obj>, capa: &str) {
    let sel = piezas::sellar(&objs);
    for mut o in objs {
        if let Some(s) = sel.iter().find(|x| x.id == o.id) {
            o = s.clone();
        }
        e.objetos.push(Doc {
            o,
            capa: capa.to_string(),
        });
    }
}

fn op_insertar_pieza(e: &mut Estado, op: &Valor) -> R<Valor> {
    let p = e.pieza(&texto(op, "pieza"))?.clone();
    if p.objetos.is_empty() {
        return Err(format!(
            "«{}» es una pieza de modelo (sin objetos): se coloca como modelo",
            p.nombre
        ));
    }
    let base = e.nuevo_id()?;
    let ins = format!("i{}", base.rsplit('-').next().unwrap_or("x"));
    let (x, z) = (num_req(op, "x")?, num_req(op, "z")?);
    let y = num_o(op, "y").unwrap_or(0.0);
    let g = num_o(op, "giro").unwrap_or(0.0);
    let capa = nombre_capa(e, op.de("capa").texto().unwrap_or("General"))?;
    if e.bloqueada(&capa) {
        return Err(format!("la capa «{}» está bloqueada", capa));
    }
    let objs = piezas::colocar(&p.id, p.version, &p.objetos, [x, y, z, g], &base, &ins);
    let ids: Vec<String> = objs.iter().map(|o| o.id.clone()).collect();
    poner_copia(e, objs, &capa);
    let gid = format!("grp-{}", ins);
    let grupo = grupo_copia(e, &p.nombre, &p.id, &ids, &capa);
    e.poner_grupo(&gid, grupo);
    let mut r = valor::obj();
    poner(&mut r, "ins", txt(&ins));
    poner(
        &mut r,
        "ids",
        Valor::Lista(ids.iter().map(|x| txt(x)).collect()),
    );
    Ok(r)
}

/// Pone la versión de ahora de la pieza en una copia, en su sitio de ahora (borra sus objetos y crea los nuevos).
fn rehacer_copia(e: &mut Estado, ins: &str, p: &Pieza) -> R<Vec<String>> {
    let is = e.copia(ins);
    let objs: Vec<Obj> = is.iter().map(|&i| e.objetos[i].o.clone()).collect();
    let capa = is
        .first()
        .map_or("General".to_string(), |&i| e.objetos[i].capa.clone());
    if e.bloqueada(&capa) {
        return Err(format!(
            "la copia {} está en la capa «{}», que está bloqueada",
            ins, capa
        ));
    }
    let o = piezas::origen_actual(&objs);
    let base = e.nuevo_id()?;
    let viejos: Vec<String> = objs.iter().map(|x| x.id.clone()).collect();
    e.objetos.retain(|d| !viejos.contains(&d.o.id));
    let mut nuevos = piezas::colocar(
        &p.id,
        p.version,
        &p.objetos,
        [o[0], o[1], o[2], o[3]],
        &base,
        ins,
    );
    // en el lugar: cada objeto nuevo toma el id del que ya había en la copia para ese mismo objeto de la pieza (por «po»; si la pieza
    // renombró sus objetos al aplicar una copia, o la copia es de antes de «po», por su posición «…p<j>» y después por tipo). Así no se rompen si_version, el historial ni lo que apunte a ese id.
    let mut usados: Vec<String> = Vec::new();
    let mut mapa: Vec<(String, String)> = Vec::new();
    for (j, nv) in nuevos.iter().enumerate() {
        let po = texto(piezas::enlace(nv), "po");
        let previo = objs
            .iter()
            .find(|v| {
                !usados.contains(&v.id) && !po.is_empty() && texto(piezas::enlace(v), "po") == po
            })
            .or_else(|| {
                objs.iter().find(|v| {
                    !usados.contains(&v.id)
                        && v.id.ends_with(&format!("p{}", j))
                        && v.tipo == nv.tipo
                })
            })
            .or_else(|| {
                objs.iter()
                    .find(|v| !usados.contains(&v.id) && v.tipo == nv.tipo)
            });
        if let Some(v) = previo {
            usados.push(v.id.clone());
            mapa.push((nv.id.clone(), v.id.clone()));
        }
    }
    for nv in nuevos.iter_mut() {
        nv.datos = piezas::cambiar_ids(&nv.datos, &mapa);
        if let Some((_, viejo)) = mapa.iter().find(|(a, _)| *a == nv.id) {
            nv.id = viejo.clone();
        }
    }
    let ids: Vec<String> = nuevos.iter().map(|x| x.id.clone()).collect();
    poner_copia(e, nuevos, &capa);
    let grupo = grupo_copia(e, &p.nombre, &p.id, &ids, &capa);
    e.poner_grupo(&format!("grp-{}", ins), grupo);
    Ok(ids)
}

fn op_actualizar_copias(e: &mut Estado, op: &Valor) -> R<Valor> {
    let p = e.pieza(&texto(op, "pieza"))?.clone();
    if p.objetos.is_empty() {
        return Err(format!(
            "«{}» es una pieza de modelo: sus copias se actualizan en el editor",
            p.nombre
        ));
    }
    let forzar = matches!(op.de("forzar"), Valor::Bool(true));
    let solo = op.de("ins").texto().map(String::from);
    let mut inss: Vec<String> = Vec::new();
    for d in &e.objetos {
        let en = piezas::enlace(&d.o);
        if texto(en, "id") == p.id && (n(en, "v", 0.0) < p.version || forzar) {
            if let Some(ins) = piezas::ins_de(&d.o) {
                if solo.as_ref().is_none_or(|s| *s == ins) && !inss.contains(&ins) {
                    inss.push(ins);
                }
            }
        }
    }
    let mut hechas = Vec::new();
    let mut saltadas = Vec::new();
    for ins in inss {
        let objs: Vec<Obj> = e
            .copia(&ins)
            .iter()
            .map(|&i| e.objetos[i].o.clone())
            .collect();
        if !forzar && piezas::con_cambios(&objs) {
            saltadas.push(ins);
            continue;
        }
        rehacer_copia(e, &ins, &p)?;
        hechas.push(ins);
    }
    let mut r = valor::obj();
    poner(
        &mut r,
        "actualizadas",
        Valor::Lista(hechas.iter().map(|x| txt(x)).collect()),
    );
    poner(
        &mut r,
        "saltadas",
        Valor::Lista(saltadas.iter().map(|x| txt(x)).collect()),
    );
    Ok(r)
}

fn ins_req(e: &Estado, op: &Valor) -> R<(String, Vec<usize>)> {
    let ins = match op.de("ins").texto() {
        Some(t) => t.to_string(),
        None => {
            // también vale el id de cualquier objeto de la copia
            let id = ids_de(op)
                .into_iter()
                .next()
                .ok_or("falta ins (la copia) o el id de uno de sus objetos")?;
            piezas::ins_de(&e.objetos[e.i(&id)?].o)
                .ok_or_else(|| format!("«{}» no es parte de una copia de pieza", id))?
        }
    };
    let is = e.copia(&ins);
    if is.is_empty() {
        return Err(format!("no hay ninguna copia «{}» en el mapa", ins));
    }
    Ok((ins, is))
}

fn op_revertir_copia(e: &mut Estado, op: &Valor) -> R<Valor> {
    let (ins, is) = ins_req(e, op)?;
    let pid = texto(piezas::enlace(&e.objetos[is[0]].o), "id");
    let p = e.pieza(&pid)?.clone();
    if p.objetos.is_empty() {
        return Err("es la copia de una pieza de modelo: se revierte en el editor".into());
    }
    let ids = rehacer_copia(e, &ins, &p)?;
    Ok(Valor::Lista(ids.iter().map(|x| txt(x)).collect()))
}

fn op_desvincular_copia(e: &mut Estado, op: &Valor) -> R<Valor> {
    let (ins, is) = ins_req(e, op)?;
    for &i in &is {
        quitar(&mut e.objetos[i].o.props, "pieza");
    }
    let gid = format!("grp-{}", ins);
    if let Some((_, g)) = e.grupos.iter().find(|(k, _)| *k == gid).cloned() {
        let mut g2 = g;
        quitar(&mut g2, "pieza");
        e.poner_grupo(&gid, Some(g2));
    }
    Ok(num(is.len() as f64))
}

fn op_aplicar_copia(e: &mut Estado, op: &Valor) -> R<Valor> {
    let (_, is) = ins_req(e, op)?;
    let objs: Vec<Obj> = is.iter().map(|&i| e.objetos[i].o.clone()).collect();
    let pid = texto(piezas::enlace(&objs[0]), "id");
    let p = e.pieza(&pid)?.clone();
    if p.objetos.is_empty() {
        return Err("es la copia de una pieza de modelo: se cambia en el creador de assets".into());
    }
    let (contenido, o) = piezas::contenido_de_copia(&objs);
    let v = p.version + 1.0;
    for &i in &is {
        let mut en = e.objetos[i].o.props.de("pieza").clone();
        poner(&mut en, "v", num(v));
        poner(&mut en, "o", valor::de_nums(&o));
        poner(&mut e.objetos[i].o.props, "pieza", en);
    }
    let ahora: Vec<Obj> = is.iter().map(|&i| e.objetos[i].o.clone()).collect();
    for s in piezas::sellar(&ahora) {
        if let Some(d) = e.objetos.iter_mut().find(|d| d.o.id == s.id) {
            d.o = s;
        }
    }
    e.piezas_nuevas.retain(|(k, _)| *k != pid);
    e.piezas_nuevas.push((pid.clone(), contenido));
    // el resto del lote trabaja ya con la pieza nueva (versión y contenido): un actualizar_copias detrás pone esto, no lo de antes
    if let Some(pz) = e.piezas.iter_mut().find(|x| x.id == pid) {
        pz.version = v;
        pz.objetos = e
            .piezas_nuevas
            .last()
            .map(|(_, c)| c.clone())
            .unwrap_or_default();
    }
    let mut r = valor::obj();
    poner(&mut r, "pieza", txt(&pid));
    poner(&mut r, "version", num(v));
    Ok(r)
}

/* ───────────── aplicar ───────────── */

fn ejecutar(e: &mut Estado, op: &Valor) -> R<Valor> {
    match texto(op, "op").as_str() {
        "mover" => op_mover(e, op),
        "girar" => op_girar(e, op),
        "escalar" => op_escalar(e, op),
        "editar" => op_editar(e, op),
        "mover_vertice" => op_mover_vertice(e, op),
        "insertar_vertice" => op_insertar_vertice(e, op),
        "quitar_vertice" => op_quitar_vertice(e, op),
        "forma" => op_forma(e, op),
        "a_poligono" => op_a_poligono(e, op),
        "duplicar" => op_duplicar(e, op),
        "borrar" => op_borrar(e, op),
        "agrupar" => op_agrupar(e, op),
        "desagrupar" => op_desagrupar(e, op),
        "crear_capa" => op_crear_capa(e, op),
        "editar_capa" => op_editar_capa(e, op),
        "borrar_capa" => op_borrar_capa(e, op),
        "insertar_pieza" => op_insertar_pieza(e, op),
        "actualizar_copias" => op_actualizar_copias(e, op),
        "revertir_copia" => op_revertir_copia(e, op),
        "desvincular_copia" => op_desvincular_copia(e, op),
        "aplicar_copia" => op_aplicar_copia(e, op),
        "espejo" => mas::op_espejo(e, op),
        "duplicar_circulo" => mas::op_duplicar_circulo(e, op),
        "restar" => mas::op_restar(e, op),
        "inclinar" => mas::op_inclinar(e, op),
        "deformar" => mas::op_deformar(e, op),
        "seleccionar" => mas::op_seleccionar(e, op),
        "alinear" => mas::op_alinear(e, op),
        "distribuir" => mas::op_distribuir(e, op),
        "" => Err("falta «op» (el nombre de la operación; ver listar_operaciones)".into()),
        otro => Err(format!(
            "operación «{}» desconocida (ver listar_operaciones)",
            otro
        )),
    }
}

fn doc_valor(d: &Doc) -> Valor {
    let mut v = valor::obj();
    poner(&mut v, "tipo", txt(&d.o.tipo));
    poner(&mut v, "datos", d.o.datos.clone());
    poner(&mut v, "props", d.o.props.clone());
    poner(&mut v, "capa", txt(&d.capa));
    v
}

fn escribir_diff(
    out: &mut String,
    clave: &str,
    antes: &[(String, Valor)],
    despues: &[(String, Valor)],
) {
    out.push(',');
    escribir_texto(out, clave);
    out.push_str(":[");
    let mut primero = true;
    let mut fila = |out: &mut String, id: &str, a: Option<&Valor>, d: Option<&Valor>| {
        if !primero {
            out.push(',');
        }
        primero = false;
        out.push_str("{\"id\":");
        escribir_texto(out, id);
        out.push_str(",\"antes\":");
        escribir(out, a.unwrap_or(&Valor::Nulo));
        out.push_str(",\"despues\":");
        escribir(out, d.unwrap_or(&Valor::Nulo));
        out.push('}');
    };
    for (id, a) in antes {
        match despues.iter().find(|(k, _)| k == id) {
            Some((_, d)) if a_texto(a) == a_texto(d) => {}
            Some((_, d)) => fila(out, id, Some(a), Some(d)),
            None => fila(out, id, Some(a), None),
        }
    }
    for (id, d) in despues {
        if !antes.iter().any(|(k, _)| k == id) {
            fila(out, id, None, Some(d));
        }
    }
    out.push(']');
}

fn error(i: usize, op: &str, m: &str) -> String {
    let mut s = String::from("{\"ok\":false,\"indice\":");
    s.push_str(&i.to_string());
    s.push_str(",\"op\":");
    escribir_texto(&mut s, op);
    s.push_str(",\"error\":");
    escribir_texto(&mut s, m);
    s.push('}');
    s
}

/// `"ids": "$N"` = los ids que devolvió la operación N de esta misma llamada (desde 0); `"$"` = la anterior. Así se encadena
/// `seleccionar` (o lo que crea un duplicado) con lo que viene después.
fn con_referencias(op: &Valor, resultados: &[Valor]) -> R<Valor> {
    let Some(t) = op.de("ids").texto().filter(|t| t.starts_with('$')) else {
        return Ok(op.clone());
    };
    let k = if t == "$" {
        resultados
            .len()
            .checked_sub(1)
            .ok_or("«$» es el resultado de la operación anterior y esta es la primera")?
    } else {
        t[1..].parse::<usize>().map_err(|_| {
            format!(
                "ids «{}»: usa «$N» (N = número de una operación anterior, desde 0) o «$»",
                t
            )
        })?
    };
    let r = resultados.get(k).ok_or_else(|| {
        format!(
            "ids «{}»: la operación {} todavía no se hizo (solo vale una anterior)",
            t, k
        )
    })?;
    let ids: Vec<Valor> = r
        .lista()
        .iter()
        .filter(|x| x.texto().is_some())
        .cloned()
        .collect();
    if ids.is_empty() {
        return Err(format!(
            "ids «{}»: la operación {} no devolvió ningún objeto",
            t, k
        ));
    }
    let mut o = op.clone();
    poner(&mut o, "ids", Valor::Lista(ids));
    Ok(o)
}

/// Máximo de operaciones por llamada.
pub const MAX_OPERACIONES: usize = 500;

/// Aplica las operaciones (todo o nada) y devuelve el JSON de salida (ver el comentario del módulo).
pub fn aplicar_json(entrada: &[u8]) -> String {
    let v = match json::leer(entrada) {
        Ok(v) => v,
        Err(json::ErrorJson(p)) => {
            return error(
                0,
                "",
                &format!("la entrada no es JSON válido (posición {})", p),
            )
        }
    };
    let ops = v.de("operaciones").lista();
    if ops.is_empty() {
        return error(0, "", "no hay operaciones");
    }
    if ops.len() > MAX_OPERACIONES {
        return error(
            0,
            "",
            &format!("como mucho {} operaciones por llamada", MAX_OPERACIONES),
        );
    }
    let antes = Estado::de(&v);
    let mut e = antes.clone();
    let mut resultados = Vec::with_capacity(ops.len());
    for (i, op) in ops.iter().enumerate() {
        let op = match con_referencias(op, &resultados) {
            Ok(o) => o,
            Err(m) => return error(i, &texto(op, "op"), &m),
        };
        let op = &op;
        match ejecutar(&mut e, op) {
            Ok(r) => resultados.push(r),
            Err(m) => return error(i, &texto(op, "op"), &m),
        }
    }
    let docs = |s: &Estado| {
        s.objetos
            .iter()
            .map(|d| (d.o.id.clone(), doc_valor(d)))
            .collect::<Vec<_>>()
    };
    let mut out = String::from("{\"ok\":true");
    escribir_diff(&mut out, "objetos", &docs(&antes), &docs(&e));
    escribir_diff(&mut out, "grupos", &antes.grupos, &e.grupos);
    escribir_diff(&mut out, "capas", &antes.capas, &e.capas);
    out.push_str(",\"piezas\":[");
    for (k, (id, objs)) in e.piezas_nuevas.iter().enumerate() {
        if k > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        escribir_texto(&mut out, id);
        out.push_str(",\"objetos\":");
        let l = Valor::Lista(
            objs.iter()
                .map(|o| {
                    let mut x = valor::obj();
                    poner(&mut x, "id", txt(&o.id));
                    poner(&mut x, "tipo", txt(&o.tipo));
                    poner(&mut x, "datos", o.datos.clone());
                    if matches!(&o.props, Valor::Objeto(c) if !c.is_empty()) {
                        poner(&mut x, "props", o.props.clone());
                    }
                    x
                })
                .collect(),
        );
        escribir(&mut out, &l);
        out.push('}');
    }
    out.push_str("],\"resultados\":");
    escribir(&mut out, &Valor::Lista(resultados));
    out.push_str(",\"avisos\":");
    escribir(
        &mut out,
        &Valor::Lista(e.avisos.iter().map(|a| txt(a)).collect()),
    );
    out.push('}');
    out
}

#[cfg(test)]
mod pruebas;
