//! Cuentas sueltas para el editor (por el motor WASM): las mismas de las operaciones, pero sobre lo que el editor tiene en memoria y
//! sin el estado del mapa (al arrastrar una asa se llaman en cada movimiento). Entrada `{"calc": …, …}`, salida `{"ok": true, …}` o
//! `{"ok": false, "error"}`.
//!
//! - caja {ents} → {caja}; escalar {ents, f, anc, caja?} → {ents}; exacto {ents, eje, valor, ancla, rel} → {ents, medida, f, anc, caja};
//!   factores {ents, f, ancla: [ax, ay, az]} → {ents, anc, caja}
//! - locales / mundo {tipo, datos} → {puntos}; poner_mundo {tipo, datos, puntos} → {datos}; a_poligono, mover_punto {i, p},
//!   insertar_punto {lado, t, p?}, quitar_punto {i}, forma {forma, …} → {datos}
//! - firma {objetos} → {firma}; con_cambios {objetos} → {si}; sellar {objetos} → {objetos}; origen {objetos} → {o};
//!   colocar {pieza: {id, version, objetos}, en, base, ins} → {objetos}; contenido {objetos} → {objetos, o}
//!
//! Un ent es `{tipo, datos?, p, q, s, esquinas?, y?: [y0, y1]}` (p, q y s como `estadoEnt` del editor).

use super::geo::{self, Caja, Ent, OpForma};
use super::piezas::{self, Obj};
use super::valor::{
    a_texto, de_nums, de_puntos, escribir_texto, lista_num, num, num_o, obj, poner, puntos, texto,
    txt,
};
use crate::json::{self, Valor};

type R<T> = Result<T, String>;

fn v3(v: &Valor, k: &str) -> R<[f64; 3]> {
    match lista_num(v.de(k)) {
        Some(l) if l.len() == 3 => Ok([l[0], l[1], l[2]]),
        _ => Err(format!("{}: [x, y, z]", k)),
    }
}

fn ent(v: &Valor) -> R<Ent> {
    let tipo = texto(v, "tipo");
    let datos = matches!(v.de("datos"), Valor::Objeto(_)).then(|| v.de("datos").clone());
    let mut e = match (&datos, v.de("p")) {
        (Some(d), Valor::Nulo) => Ent::de_datos(&tipo, d),
        _ => Ent {
            tipo: tipo.clone(),
            datos: datos.clone(),
            p: v3(v, "p")?,
            q: match lista_num(v.de("q")) {
                Some(l) if l.len() == 4 => [l[0], l[1], l[2], l[3]],
                _ => return Err("q: [x, y, z, w]".into()),
            },
            s: v3(v, "s")?,
            esquinas: Vec::new(),
            y: None,
        },
    };
    for c in v.de("esquinas").lista() {
        if let Some(l) = lista_num(c).filter(|l| l.len() == 3) {
            e.esquinas.push([l[0], l[1], l[2]]);
        }
    }
    if let Some(l) = lista_num(v.de("y")).filter(|l| l.len() == 2) {
        e.y = Some((l[0], l[1]));
    }
    Ok(e)
}

fn ents(v: &Valor) -> R<Vec<Ent>> {
    let l = v.de("ents").lista();
    if l.is_empty() {
        return Err("ents vacío".into());
    }
    l.iter().map(ent).collect()
}

fn caja_valor(c: &Caja) -> Valor {
    let mut v = obj();
    poner(&mut v, "o", de_nums(&c.o));
    poner(&mut v, "q", de_nums(&c.q));
    poner(&mut v, "mn", de_nums(&c.mn));
    poner(&mut v, "mx", de_nums(&c.mx));
    v
}

fn caja_de(v: &Valor) -> R<Option<Caja>> {
    let c = v.de("caja");
    if c.es_nulo() {
        return Ok(None);
    }
    let q = match lista_num(c.de("q")) {
        Some(l) if l.len() == 4 => [l[0], l[1], l[2], l[3]],
        _ => return Err("caja.q".into()),
    };
    Ok(Some(Caja {
        o: v3(c, "o")?,
        q,
        mn: v3(c, "mn")?,
        mx: v3(c, "mx")?,
    }))
}

fn resultado_ents(r: &[geo::Escalado]) -> Valor {
    Valor::Lista(
        r.iter()
            .map(|e| {
                let mut v = obj();
                if let Some(d) = &e.datos {
                    poner(&mut v, "datos", d.clone());
                }
                poner(&mut v, "p", de_nums(&e.p));
                poner(&mut v, "s", de_nums(&e.s));
                v
            })
            .collect(),
    )
}

fn objs(v: &Valor) -> Vec<Obj> {
    v.de("objetos")
        .lista()
        .iter()
        .map(|o| Obj {
            id: texto(o, "id"),
            tipo: texto(o, "tipo"),
            datos: o.de("datos").clone(),
            props: if matches!(o.de("props"), Valor::Objeto(_)) {
                o.de("props").clone()
            } else {
                obj()
            },
        })
        .collect()
}

fn objs_valor(l: &[Obj]) -> Valor {
    Valor::Lista(
        l.iter()
            .map(|o| {
                let mut v = obj();
                poner(&mut v, "id", txt(&o.id));
                poner(&mut v, "tipo", txt(&o.tipo));
                poner(&mut v, "datos", o.datos.clone());
                poner(&mut v, "props", o.props.clone());
                v
            })
            .collect(),
    )
}

fn p2(v: &Valor, k: &str) -> Option<[f64; 2]> {
    lista_num(v.de(k))
        .filter(|l| l.len() == 2)
        .map(|l| [l[0], l[1]])
}

fn calc(v: &Valor) -> R<Valor> {
    let mut out = obj();
    let tipo = texto(v, "tipo");
    let datos = v.de("datos");
    match texto(v, "calc").as_str() {
        "caja" => {
            let c = geo::caja(&ents(v)?).ok_or("sin medidas")?;
            poner(&mut out, "caja", caja_valor(&c));
        }
        "escalar" => {
            let e = ents(v)?;
            let c = match caja_de(v)? {
                Some(c) => c,
                None => geo::caja(&e).ok_or("sin medidas")?,
            };
            poner(
                &mut out,
                "ents",
                resultado_ents(&geo::aplicar(&c, &e, v3(v, "f")?, v3(v, "anc")?)),
            );
        }
        "exacto" => {
            let e = ents(v)?;
            let c = geo::caja(&e).ok_or("sin medidas")?;
            let eje = geo::eje_i(&texto(v, "eje")).ok_or("eje: x, y o z")?;
            let (f, anc, l2) = geo::exacto(
                &c,
                eje,
                num_o(v, "valor").ok_or("valor")?,
                &texto(v, "ancla"),
                matches!(v.de("rel"), Valor::Bool(true)),
            )?;
            poner(
                &mut out,
                "ents",
                resultado_ents(&geo::aplicar(&c, &e, f, anc)),
            );
            poner(&mut out, "medida", num(l2));
            poner(&mut out, "f", de_nums(&f));
            poner(&mut out, "anc", de_nums(&anc));
            poner(&mut out, "caja", caja_valor(&c));
        }
        "factores" => {
            let e = ents(v)?;
            let c = geo::caja(&e).ok_or("sin medidas")?;
            let anc = geo::ancla_de(&c, v3(v, "ancla")?);
            poner(
                &mut out,
                "ents",
                resultado_ents(&geo::aplicar(&c, &e, v3(v, "f")?, anc)),
            );
            poner(&mut out, "anc", de_nums(&anc));
            poner(&mut out, "caja", caja_valor(&c));
        }
        "locales" => poner(&mut out, "puntos", de_puntos(&geo::locales(datos))),
        "mundo" => poner(&mut out, "puntos", de_puntos(&geo::pts_mundo(datos))),
        "poner_mundo" => {
            let w = puntos(v.de("puntos")).ok_or("puntos")?;
            poner(&mut out, "datos", geo::poner_mundo(&tipo, datos, &w));
        }
        "a_poligono" => poner(&mut out, "datos", geo::a_poligono(&tipo, datos)),
        "mover_punto" => {
            let i = num_o(v, "i").ok_or("i")? as usize;
            poner(
                &mut out,
                "datos",
                geo::mover_punto(&tipo, datos, i, p2(v, "p").ok_or("p: [x, z]")?)?,
            );
        }
        "insertar_punto" => {
            let lado = num_o(v, "lado").ok_or("lado")? as usize;
            let (d, i) =
                geo::insertar_punto(&tipo, datos, lado, num_o(v, "t").unwrap_or(0.5), p2(v, "p"))?;
            poner(&mut out, "datos", d);
            poner(&mut out, "i", num(i as f64));
        }
        "quitar_punto" => {
            let i = num_o(v, "i").ok_or("i")? as usize;
            poner(&mut out, "datos", geo::quitar_punto(&tipo, datos, i)?);
        }
        "forma" => {
            let f = |k| num_o(v, k).unwrap_or(0.0);
            let o = OpForma {
                ancho: f("ancho"),
                fondo: f("fondo"),
                lados: f("lados"),
                puntas: f("puntas"),
                interno: f("interno"),
                radio: f("radio"),
                segmentos: f("segmentos"),
            };
            poner(
                &mut out,
                "datos",
                geo::forma(&tipo, datos, &texto(v, "forma"), &o)?,
            );
        }
        "firma" => poner(&mut out, "firma", txt(&piezas::firma(&objs(v)))),
        "con_cambios" => poner(&mut out, "si", Valor::Bool(piezas::con_cambios(&objs(v)))),
        "sellar" => poner(&mut out, "objetos", objs_valor(&piezas::sellar(&objs(v)))),
        "origen" => poner(&mut out, "o", de_nums(&piezas::origen_actual(&objs(v)))),
        "colocar" => {
            let pz = v.de("pieza");
            let en = match lista_num(v.de("en")) {
                Some(l) if l.len() == 4 => [l[0], l[1], l[2], l[3]],
                _ => return Err("en: [x, y, z, giro]".into()),
            };
            let o = piezas::colocar(
                &texto(pz, "id"),
                num_o(pz, "version").unwrap_or(1.0),
                &objs(pz),
                en,
                &texto(v, "base"),
                &texto(v, "ins"),
            );
            poner(&mut out, "objetos", objs_valor(&o));
        }
        "contenido" => {
            let (c, o) = piezas::contenido_de_copia(&objs(v));
            poner(&mut out, "objetos", objs_valor(&c));
            poner(&mut out, "o", de_nums(&o));
        }
        otro => return Err(format!("cálculo «{}» desconocido", otro)),
    }
    Ok(out)
}

/// Hace la cuenta pedida y devuelve el JSON de salida.
pub fn calcular_json(entrada: &[u8]) -> String {
    let r = json::leer(entrada)
        .map_err(|json::ErrorJson(p)| format!("la entrada no es JSON válido (posición {})", p))
        .and_then(|v| calc(&v));
    match r {
        Ok(mut v) => {
            poner(&mut v, "ok", Valor::Bool(true));
            a_texto(&v)
        }
        Err(m) => {
            let mut s = String::from("{\"ok\":false,\"error\":");
            escribir_texto(&mut s, &m);
            s.push('}');
            s
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn c(s: &str) -> Valor {
        json::leer(calcular_json(s.as_bytes()).as_bytes()).unwrap()
    }

    #[test]
    fn exacto_por_el_editor_con_esquinas_de_sus_matrices() {
        // una pieza del mapa base (sin datos) de 2 × 1 × 1 en el origen: +3 a la derecha
        let r = c(
            r#"{"calc":"exacto","ents":[{"tipo":"","p":[0,0.5,0],"q":[0,0,0,1],"s":[2,1,1],"esquinas":[[-1,0,-0.5],[1,0,-0.5],[-1,1,-0.5],[1,1,-0.5],[-1,0,0.5],[1,0,0.5],[-1,1,0.5],[1,1,0.5]]}],"eje":"x","valor":3,"ancla":"min","rel":true}"#,
        );
        assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
        assert_eq!(r.de("medida").num(), Some(5.0));
        assert_eq!(a_texto(r.de("ents").en(0).de("p")), "[1.5,0.5,0]");
        assert_eq!(a_texto(r.de("ents").en(0).de("s")), "[5,1,1]");
    }

    #[test]
    fn puntos_y_piezas_por_el_editor() {
        let r = c(
            r#"{"calc":"insertar_punto","tipo":"habitacion","datos":{"x":0,"z":0,"puntos":[[-1,-1],[1,-1],[1,1],[-1,1]]},"lado":0}"#,
        );
        assert_eq!(r.de("i").num(), Some(1.0));
        let r = c(
            r#"{"calc":"colocar","pieza":{"id":"pz","version":2,"objetos":[{"id":"a","tipo":"muro","datos":{"x":1,"z":0}}]},"en":[5,0,5,0],"base":"n-b","ins":"i9"}"#,
        );
        assert_eq!(texto(r.de("objetos").en(0), "id"), "n-bp0");
        let objs = a_texto(r.de("objetos"));
        let f = c(&format!(r#"{{"calc":"firma","objetos":{}}}"#, objs));
        assert!(texto(&f, "firma").ends_with(".1"));
        assert!(texto(&c(r#"{"calc":"volar"}"#), "error").contains("desconocido"));
    }
}
