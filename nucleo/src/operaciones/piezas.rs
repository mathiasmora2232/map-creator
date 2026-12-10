//! Copias enlazadas de una pieza (antes en editor/src/construccion/piezas.ts y api/app/piezas.py, ahora solo aquí): colocar los objetos de
//! una pieza en un sitio, la firma que detecta los cambios locales de una copia (no cambia al mover o girar la copia entera), el origen
//! actual de una copia y el contenido de la pieza a partir de una copia («Aplicar al original»).
//!
//! Cada objeto de una copia lleva `props.pieza = {id, v, ins, o: [x, y, z, giro], f?: firma, rf?: [x, y, z, giro] del primero}`.

use super::geo::girar2;
use super::valor::{a_texto, de_nums, js_round, n, num, poner, quitar, r3, texto, txt};
use crate::json::Valor;

const NO_FIRMA: &[&str] = &[
    "x",
    "y",
    "z",
    "giroY",
    "x1",
    "z1",
    "x2",
    "z2",
    "puntos_mundo",
    "area",
];

/// Un objeto del mapa (o de una pieza).
#[derive(Debug, Clone, PartialEq)]
pub struct Obj {
    pub id: String,
    pub tipo: String,
    pub datos: Valor,
    pub props: Valor,
}

/// Cambia, en cualquier parte de `v`, los textos que son ids viejos por los nuevos.
pub fn cambiar_ids(v: &Valor, ids: &[(String, String)]) -> Valor {
    match v {
        Valor::Texto(t) => ids
            .iter()
            .find(|(a, _)| a == t)
            .map_or_else(|| v.clone(), |(_, b)| Valor::Texto(b.clone())),
        Valor::Lista(l) => Valor::Lista(l.iter().map(|x| cambiar_ids(x, ids)).collect()),
        Valor::Objeto(l) => Valor::Objeto(
            l.iter()
                .map(|(k, x)| (k.clone(), cambiar_ids(x, ids)))
                .collect(),
        ),
        _ => v.clone(),
    }
}

fn ang(a: f64) -> f64 {
    r3((a + 540.0) % 360.0 - 180.0)
}

/// Objetos de la pieza colocados en `en` = [x, y, z, giro]. Ids: `base + "p" + j`; la copia se llama `ins`.
pub fn colocar(
    pieza_id: &str,
    version: f64,
    objetos: &[Obj],
    en: [f64; 4],
    base: &str,
    ins: &str,
) -> Vec<Obj> {
    let [x, y, z, g] = en;
    let ids: Vec<(String, String)> = objetos
        .iter()
        .enumerate()
        .filter(|(_, o)| !o.id.is_empty())
        .map(|(j, o)| (o.id.clone(), format!("{}p{}", base, j)))
        .collect();
    let nuevos: Vec<&String> = ids.iter().map(|(_, b)| b).collect();
    objetos
        .iter()
        .enumerate()
        .map(|(j, o)| {
            let mut d = cambiar_ids(&o.datos, &ids);
            if let Some(m) = d.de("muro").texto() {
                if !nuevos.iter().any(|b| b.as_str() == m) {
                    quitar(&mut d, "muro");
                }
            }
            let [px, pz] = girar2(n(&d, "x", 0.0), n(&d, "z", 0.0), g);
            let dy = n(&d, "y", 0.0);
            let dg = n(&d, "giroY", 0.0);
            poner(&mut d, "x", num(r3(x + px)));
            poner(&mut d, "z", num(r3(z + pz)));
            poner(&mut d, "y", num(r3(y + dy)));
            poner(&mut d, "giroY", num(r3((dg + g + 540.0) % 360.0 - 180.0)));
            for k in ["x1", "z1", "x2", "z2", "puntos_mundo"] {
                quitar(&mut d, k);
            }
            let mut props = if matches!(o.props, Valor::Objeto(_)) {
                o.props.clone()
            } else {
                Valor::Objeto(Vec::new())
            };
            let mut enlace = Valor::Objeto(Vec::new());
            poner(&mut enlace, "id", txt(pieza_id));
            poner(&mut enlace, "v", num(version));
            poner(&mut enlace, "ins", txt(ins));
            poner(&mut enlace, "o", de_nums(&[r3(x), r3(y), r3(z), r3(g)]));
            // de qué objeto de la pieza sale: al actualizar la copia, cada uno conserva su id (`rehacer_copia`)
            if !o.id.is_empty() {
                poner(&mut enlace, "po", txt(&o.id));
            }
            poner(&mut props, "pieza", enlace);
            let id = ids
                .iter()
                .find(|(a, _)| *a == o.id)
                .map_or_else(|| format!("{}p{}", base, j), |(_, b)| b.clone());
            Obj {
                id,
                tipo: o.tipo.clone(),
                datos: d,
                props,
            }
        })
        .collect()
}

fn ordenados(objs: &[Obj]) -> Vec<&Obj> {
    let mut l: Vec<&Obj> = objs.iter().collect();
    // localeCompare de ids ascii (n-…, letras, números y guiones): el orden de los códigos sirve igual
    l.sort_by(|a, b| a.id.cmp(&b.id));
    l
}

/// `red` del editor: números a 2 decimales y claves ordenadas.
fn red(v: &Valor) -> Valor {
    match v {
        Valor::Num(x) => num(js_round(x * 100.0) / 100.0),
        Valor::Lista(l) => Valor::Lista(l.iter().map(red).collect()),
        Valor::Objeto(l) => {
            let mut c: Vec<(String, Valor)> = l.iter().map(|(k, x)| (k.clone(), red(x))).collect();
            c.sort_by(|a, b| utf16_cmp(&a.0, &b.0));
            Valor::Objeto(c)
        }
        _ => v.clone(),
    }
}

// `Array.prototype.sort` de JavaScript compara textos por unidades UTF-16
fn utf16_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// Firma de la forma de una copia: posiciones y giros relativos al primer objeto (por id), ids internos por su orden, números a 2
/// decimales. La misma copia movida o girada entera da la misma firma.
pub fn firma(objs: &[Obj]) -> String {
    let l = ordenados(objs);
    let Some(primero) = l.first() else {
        return String::new();
    };
    let ids: Vec<(String, String)> = l
        .iter()
        .enumerate()
        .map(|(j, o)| (o.id.clone(), format!("#{}", j)))
        .collect();
    let refd = &primero.datos;
    let g0 = n(refd, "giroY", 0.0);
    let filas: Vec<Valor> = l
        .iter()
        .map(|o| {
            let d = &o.datos;
            let [dx, dz] = girar2(
                n(d, "x", 0.0) - n(refd, "x", 0.0),
                n(d, "z", 0.0) - n(refd, "z", 0.0),
                -g0,
            );
            let resto = match d {
                Valor::Objeto(c) => Valor::Objeto(
                    c.iter()
                        .filter(|(k, _)| !NO_FIRMA.contains(&k.as_str()))
                        .cloned()
                        .collect(),
                ),
                _ => Valor::Objeto(Vec::new()),
            };
            let giro = ((n(d, "giroY", 0.0) - g0) % 360.0 + 540.0) % 360.0 - 180.0;
            Valor::Lista(vec![
                Valor::Texto(o.tipo.clone()),
                red(&num(dx)),
                red(&num(dz)),
                red(&num(n(d, "y", 0.0) - n(refd, "y", 0.0))),
                red(&num(giro)),
                red(&cambiar_ids(&resto, &ids)),
            ])
        })
        .collect();
    let t = a_texto(&Valor::Lista(filas));
    let mut h: u32 = 5381;
    for u in t.encode_utf16() {
        h = h.wrapping_mul(33) ^ u as u32;
    }
    format!("{}.{}", base36(h), l.len())
}

fn base36(mut x: u32) -> String {
    if x == 0 {
        return "0".to_string();
    }
    let mut s = Vec::new();
    while x > 0 {
        let d = (x % 36) as u8;
        s.push(if d < 10 { b'0' + d } else { b'a' + d - 10 });
        x /= 36;
    }
    s.reverse();
    String::from_utf8(s).unwrap_or_default()
}

/// x, y, z y giro del primer objeto de la copia (el de la firma).
pub fn ref_de(objs: &[Obj]) -> [f64; 4] {
    match ordenados(objs).first() {
        Some(o) => {
            let d = &o.datos;
            [
                r3(n(d, "x", 0.0)),
                r3(n(d, "y", 0.0)),
                r3(n(d, "z", 0.0)),
                r3(n(d, "giroY", 0.0)),
            ]
        }
        None => [0.0; 4],
    }
}

pub fn enlace(o: &Obj) -> &Valor {
    o.props.de("pieza")
}

fn nums4(v: &Valor) -> Option<[f64; 4]> {
    let l = v.lista();
    if l.len() < 3 {
        return None;
    }
    Some([
        l[0].num().unwrap_or(0.0),
        l[1].num().unwrap_or(0.0),
        l[2].num().unwrap_or(0.0),
        l.get(3).and_then(|x| x.num()).unwrap_or(0.0),
    ])
}

/// Dónde está ahora el origen de la copia (si se movió o giró entera después de sellarla).
pub fn origen_actual(objs: &[Obj]) -> [f64; 4] {
    let Some(o0) = objs.first() else {
        return [0.0; 4];
    };
    let e = enlace(o0);
    let o = nums4(e.de("o")).unwrap_or([
        n(&o0.datos, "x", 0.0),
        n(&o0.datos, "y", 0.0),
        n(&o0.datos, "z", 0.0),
        0.0,
    ]);
    let Some(rf) = nums4(e.de("rf")) else {
        return o;
    };
    let ahora = ref_de(objs);
    let dg = ahora[3] - rf[3];
    let [rx, rz] = girar2(o[0] - rf[0], o[2] - rf[2], dg);
    [
        r3(ahora[0] + rx),
        r3(o[1] + ahora[1] - rf[1]),
        r3(ahora[2] + rz),
        r3(((o[3] + dg) % 360.0 + 540.0) % 360.0 - 180.0),
    ]
}

/// ¿La copia cambió desde que salió de la pieza? (sin firma guardada cuenta como sin cambios)
pub fn con_cambios(objs: &[Obj]) -> bool {
    match objs.first().and_then(|o| enlace(o).de("f").texto()) {
        // el servidor (limpiar_datos) y el editor añaden «origen: base» al guardar, a veces después de sellar: con o sin él es la misma
        // copia (si no, toda copia hecha por el MCP parecía cambiada y «actualizar_copias» la saltaba)
        Some(f) if !f.is_empty() => firma(objs) != f && firma(&sin_origen_base(objs)) != f,
        _ => false,
    }
}

fn sin_origen_base(objs: &[Obj]) -> Vec<Obj> {
    objs.iter()
        .map(|o| {
            let mut x = o.clone();
            if x.datos.de("origen").texto() == Some("base") {
                quitar(&mut x.datos, "origen");
            }
            x
        })
        .collect()
}

/// Sella la copia: firma y referencia de ahora en el enlace de cada objeto. Devuelve los objetos que cambian.
pub fn sellar(objs: &[Obj]) -> Vec<Obj> {
    if objs.is_empty() {
        return Vec::new();
    }
    let f = firma(objs);
    let rf = ref_de(objs);
    let rfv = de_nums(&rf);
    objs.iter()
        .filter(|o| {
            enlace(o).de("f").texto() != Some(f.as_str())
                || a_texto(enlace(o).de("rf")) != a_texto(&rfv)
        })
        .map(|o| {
            let mut x = (*o).clone();
            let mut e = enlace(o).clone();
            poner(&mut e, "f", txt(&f));
            poner(&mut e, "rf", rfv.clone());
            poner(&mut x.props, "pieza", e);
            x
        })
        .collect()
}

/// Quita el enlace (la copia deja de serlo).
pub fn desvincular(objs: &[Obj]) -> Vec<Obj> {
    objs.iter()
        .map(|o| {
            let mut x = o.clone();
            quitar(&mut x.props, "pieza");
            x
        })
        .collect()
}

/// Contenido de la pieza a partir de una copia («Aplicar al original»): objetos relativos a su origen, ids «o0», «o1»…
pub fn contenido_de_copia(objs: &[Obj]) -> (Vec<Obj>, [f64; 4]) {
    let o = origen_actual(objs);
    let ids: Vec<(String, String)> = objs
        .iter()
        .enumerate()
        .map(|(j, x)| (x.id.clone(), format!("o{}", j)))
        .collect();
    let out = objs
        .iter()
        .enumerate()
        .map(|(j, x)| {
            let mut d = cambiar_ids(&x.datos, &ids);
            let [lx, lz] = girar2(n(&d, "x", 0.0) - o[0], n(&d, "z", 0.0) - o[2], -o[3]);
            let dy = n(&d, "y", 0.0);
            let dg = n(&d, "giroY", 0.0);
            poner(&mut d, "x", num(r3(lx)));
            poner(&mut d, "z", num(r3(lz)));
            poner(&mut d, "y", num(r3(dy - o[1])));
            poner(&mut d, "giroY", num(ang(dg - o[3])));
            for k in ["x1", "z1", "x2", "z2", "puntos_mundo"] {
                quitar(&mut d, k);
            }
            let props = match &x.props {
                Valor::Objeto(c) => Valor::Objeto(
                    c.iter()
                        .filter(|(k, _)| k != "pieza" && k != "ia")
                        .cloned()
                        .collect(),
                ),
                _ => Valor::Objeto(Vec::new()),
            };
            Obj {
                id: format!("o{}", j),
                tipo: x.tipo.clone(),
                datos: d,
                props,
            }
        })
        .collect();
    (out, o)
}

/// Id de la copia de un objeto («ins» de su enlace), si lo es.
pub fn ins_de(o: &Obj) -> Option<String> {
    let t = texto(enlace(o), "ins");
    (!t.is_empty()).then_some(t)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::json::leer;

    fn obj(id: &str, tipo: &str, datos: &str) -> Obj {
        Obj {
            id: id.into(),
            tipo: tipo.into(),
            datos: leer(datos.as_bytes()).unwrap(),
            props: Valor::Objeto(Vec::new()),
        }
    }

    fn pieza() -> Vec<Obj> {
        vec![
            obj(
                "a",
                "muro",
                r#"{"x":0,"y":0,"z":0,"sx":4,"sy":2.6,"sz":0.15,"giroY":0}"#,
            ),
            obj(
                "b",
                "puerta",
                r#"{"x":0.5,"y":0,"z":0,"sx":0.9,"sy":2.1,"sz":0.15,"muro":"a"}"#,
            ),
        ]
    }

    #[test]
    fn colocar_mueve_gira_y_enlaza() {
        let c = colocar("pz1", 3.0, &pieza(), [10.0, 0.0, 5.0, 90.0], "n-m-x", "i1");
        assert_eq!(c[0].id, "n-m-xp0");
        assert_eq!(texto(&c[1].datos, "muro"), "n-m-xp0");
        assert_eq!(n(&c[1].datos, "x", 0.0), 10.0);
        assert_eq!(n(&c[1].datos, "z", 0.0), 4.5);
        assert_eq!(n(&c[0].datos, "giroY", 0.0), 90.0);
        assert_eq!(texto(enlace(&c[0]), "ins"), "i1");
        assert_eq!(a_texto(enlace(&c[0]).de("o")), "[10,0,5,90]");
    }

    #[test]
    fn la_firma_no_cambia_al_mover_la_copia_entera_y_si_al_cambiarla() {
        let a = colocar("pz1", 1.0, &pieza(), [0.0, 0.0, 0.0, 0.0], "n-1", "i1");
        let b = colocar("pz1", 1.0, &pieza(), [30.0, 1.0, -7.0, 45.0], "n-2", "i2");
        assert_eq!(firma(&a), firma(&b));
        let mut c = a.clone();
        poner(&mut c[1].datos, "sx", num(1.2));
        assert_ne!(firma(&a), firma(&c));
        let sel = sellar(&a);
        assert_eq!(sel.len(), 2);
        assert!(!con_cambios(&sel));
        let mut cambiada = sel.clone();
        poner(&mut cambiada[1].datos, "sx", num(1.2));
        assert!(con_cambios(&cambiada));
    }

    #[test]
    fn firma_igual_que_el_editor() {
        // calculada con la versión en TypeScript de editor/src/construccion/piezas.ts (commit ca9480d) para estos dos objetos
        let a = colocar("pz1", 1.0, &pieza(), [0.0, 0.0, 0.0, 0.0], "n-1", "i1");
        assert_eq!(firma(&a), super::super::paridad::FIRMA_PIEZA_EJEMPLO);
    }

    #[test]
    fn firma_igual_que_el_editor_con_textos_y_poligonos() {
        let p = vec![
            obj(
                "x9",
                "objeto:silla",
                r##"{"x":-1.234,"y":0.5,"z":2.005,"sx":0.5,"sy":0.9,"sz":0.5,"giroY":-35,"color":"#aa00ff","nombre":"Señal ñ \"uno\"","material":"madera"}"##,
            ),
            obj(
                "x1",
                "habitacion",
                r#"{"x":1,"y":0,"z":1,"puntos":[[-1.115,-1],[1,-1],[1,1.005],[-1,1]],"suelo":true,"area":4}"#,
            ),
            obj(
                "x2",
                "proc:mesa",
                r#"{"x":0,"y":0,"z":-2,"sx":1.2,"sy":0.75,"sz":0.8,"giroY":179.5,"soporte":{"tipo":"suelo","id":"x1"}}"#,
            ),
        ];
        let c = colocar("pz2", 4.0, &p, [12.5, 0.3, -4.25, 33.0], "n-q", "i7");
        assert_eq!(firma(&c), super::super::paridad::FIRMA_PIEZA_EJEMPLO2);
    }

    #[test]
    fn origen_y_contenido_de_una_copia_movida() {
        let a = sellar(&colocar(
            "pz1",
            1.0,
            &pieza(),
            [10.0, 0.0, 5.0, 0.0],
            "n-1",
            "i1",
        ));
        let movida: Vec<Obj> = a
            .iter()
            .map(|o| {
                let mut x = o.clone();
                let v = n(&x.datos, "x", 0.0) + 3.0;
                poner(&mut x.datos, "x", num(v));
                x
            })
            .collect();
        assert_eq!(origen_actual(&movida), [13.0, 0.0, 5.0, 0.0]);
        let (cont, o) = contenido_de_copia(&movida);
        assert_eq!(o, [13.0, 0.0, 5.0, 0.0]);
        assert_eq!(n(&cont[1].datos, "x", 0.0), 0.5);
        assert_eq!(texto(&cont[1].datos, "muro"), "o0");
        assert!(desvincular(&movida).iter().all(|o| enlace(o).es_nulo()));
    }
}
