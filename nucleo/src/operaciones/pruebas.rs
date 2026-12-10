//! Pruebas del motor de operaciones de punta a punta (JSON de entrada → JSON de salida), con los escenarios del encargo del MCP.

use super::registro::{registro_json, REGISTRO};
use super::valor::{a_texto, n, texto};
use super::*;
use crate::json::leer;

fn correr(entrada: &str) -> Valor {
    leer(aplicar_json(entrada.as_bytes()).as_bytes()).unwrap()
}

fn caja(id: &str, x: f64, z: f64) -> String {
    format!(
        r#"{{"id":"{}","tipo":"objeto:caja","datos":{{"x":{},"y":0,"z":{},"sx":2,"sy":1,"sz":1}},"props":{{}},"capa":"General"}}"#,
        id, x, z
    )
}

fn despues<'a>(r: &'a Valor, id: &str) -> &'a Valor {
    r.de("objetos")
        .lista()
        .iter()
        .find(|c| texto(c, "id") == id)
        .map_or(&Valor::Nulo, |c| c.de("despues"))
}

#[test]
fn escenario_1_mas_veinte_solo_a_la_derecha_en_tres_objetos() {
    let e = format!(
        r#"{{"mapa":"m","objetos":[{},{},{}],"operaciones":[{{"op":"escalar","ids":["a","b","c"],"eje":"x","valor":"+20","ancla":"min"}}]}}"#,
        caja("a", 0.0, 0.0),
        caja("b", 0.0, 5.0),
        caja("c", 3.0, 10.0)
    );
    let r = correr(&e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    // la caja de los tres va de x = −1 a x = 4 (5 m): pasa a 25 m con el lado izquierdo quieto
    assert_eq!(r.de("resultados").en(0).num(), Some(25.0));
    for (id, x0) in [("a", 0.0), ("b", 0.0), ("c", 3.0)] {
        let d = despues(&r, id).de("datos");
        let izq = n(d, "x", 0.0) - n(d, "sx", 0.0) / 2.0;
        let izq0 = x0 - 1.0;
        assert!(
            (izq - (-1.0 + (izq0 + 1.0) * 5.0)).abs() < 1e-3,
            "{}: {}",
            id,
            a_texto(d)
        );
        assert_eq!(n(d, "sx", 0.0), 10.0); // cada uno ×5 en x
        assert_eq!(n(d, "sz", 0.0), 1.0);
    }
}

#[test]
fn escenario_1b_un_objeto_mas_veinte_a_la_derecha() {
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"escalar","ids":["a"],"eje":"x","valor":"+20"}}]}}"#,
        caja("a", 0.0, 0.0)
    );
    let r = correr(&e);
    let d = despues(&r, "a").de("datos");
    assert_eq!(n(d, "sx", 0.0), 22.0);
    assert_eq!(n(d, "x", 0.0), 10.0);
}

#[test]
fn escenario_2_rectangulo_a_poligono_de_cinco_moviendo_el_punto_nuevo() {
    let e = r#"{"objetos":[{"id":"losa","tipo":"fundacion","datos":{"x":0,"y":0,"z":0,"sx":10,"sz":6,"forma":"rect","elevacion":0.4},"capa":"General"}],
      "operaciones":[{"op":"insertar_vertice","id":"losa","arista":1},{"op":"mover_vertice","id":"losa","indice":2,"x":"+3"}]}"#;
    let r = correr(e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    assert_eq!(r.de("resultados").en(0).num(), Some(2.0));
    let d = despues(&r, "losa").de("datos");
    assert_eq!(texto(d, "forma"), "poligono");
    let w = geo::pts_mundo(d);
    assert_eq!(w.len(), 5);
    assert_eq!(w[2], [8.0, 0.0]);
    assert_eq!(w[0], [-5.0, -3.0]);
    assert_eq!(w[1], [5.0, -3.0]);
}

fn pieza_y_copias() -> String {
    // pieza v2 (una pared con una puerta) y tres copias de la v1 selladas: la segunda tiene un cambio local
    let pieza = r#"{"id":"pz","version":2,"nombre":"Muro con puerta","objetos":[{"id":"a","tipo":"muro","datos":{"x":0,"y":0,"z":0,"sx":5,"sy":2.6,"sz":0.15}},{"id":"b","tipo":"puerta","datos":{"x":1,"y":0,"z":0,"sx":0.9,"sy":2.1,"sz":0.15,"muro":"a"}}]}"#;
    let v1: Vec<Obj> = vec![
        Obj {
            id: "a".into(),
            tipo: "muro".into(),
            datos: leer(br#"{"x":0,"y":0,"z":0,"sx":4,"sy":2.6,"sz":0.15}"#).unwrap(),
            props: valor::obj(),
        },
        Obj {
            id: "b".into(),
            tipo: "puerta".into(),
            datos: leer(br#"{"x":0.5,"y":0,"z":0,"sx":0.9,"sy":2.1,"sz":0.15,"muro":"a"}"#)
                .unwrap(),
            props: valor::obj(),
        },
    ];
    let mut objs = Vec::new();
    for (k, x) in [0.0, 10.0, 20.0].iter().enumerate() {
        let mut c = piezas::sellar(&piezas::colocar(
            "pz",
            1.0,
            &v1,
            [*x, 0.0, 0.0, 0.0],
            &format!("n-m-c{}", k),
            &format!("i{}", k),
        ));
        if k == 1 {
            valor::poner(&mut c[1].datos, "sx", num(1.4)); // cambio local
        }
        for o in c {
            objs.push(format!(
                r#"{{"id":"{}","tipo":"{}","datos":{},"props":{},"capa":"General"}}"#,
                o.id,
                o.tipo,
                a_texto(&o.datos),
                a_texto(&o.props)
            ));
        }
    }
    format!(
        r#""piezas":[{}],"objetos":[{}],"ids":["n-m-x1","n-m-x2","n-m-x3","n-m-x4"]"#,
        pieza,
        objs.join(",")
    )
}

#[test]
fn escenario_3_prefab_actualiza_las_copias_menos_la_que_tiene_cambios() {
    let e = format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"actualizar_copias","pieza":"pz"}}]}}"#,
        pieza_y_copias()
    );
    let r = correr(&e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    let res = r.de("resultados").en(0);
    assert_eq!(a_texto(res.de("actualizadas")), r#"["i0","i2"]"#);
    assert_eq!(a_texto(res.de("saltadas")), r#"["i1"]"#);
    // la copia con cambio local queda igual; las otras, con la pared de 5 m de la v2, en su sitio
    assert!(r
        .de("objetos")
        .lista()
        .iter()
        .all(|c| !texto(c, "id").starts_with("n-m-c1")));
    let nuevas: Vec<&Valor> = r
        .de("objetos")
        .lista()
        .iter()
        .filter(|c| !c.de("despues").es_nulo() && c.de("antes").es_nulo())
        .collect();
    assert_eq!(nuevas.len(), 4);
    let muro = nuevas
        .iter()
        .find(|c| {
            texto(c.de("despues"), "tipo") == "muro"
                && n(c.de("despues").de("datos"), "x", -1.0) == 20.0
        })
        .unwrap();
    assert_eq!(n(muro.de("despues").de("datos"), "sx", 0.0), 5.0);
    assert_eq!(n(muro.de("despues").de("props").de("pieza"), "v", 0.0), 2.0);
    // forzar también pisa la que tenía cambios
    let e2 = format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"actualizar_copias","pieza":"pz","forzar":true}}]}}"#,
        pieza_y_copias()
    );
    assert_eq!(
        a_texto(correr(&e2).de("resultados").en(0).de("saltadas")),
        "[]"
    );
}

#[test]
fn escenario_3b_revertir_desvincular_y_aplicar_al_original() {
    let base = pieza_y_copias();
    let r = correr(&format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"revertir_copia","ins":"i1"}}]}}"#,
        base
    ));
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    let r = correr(&format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"desvincular_copia","id":"n-m-c0p0"}}]}}"#,
        base
    ));
    assert!(despues(&r, "n-m-c0p0").de("props").de("pieza").es_nulo());
    let r = correr(&format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"aplicar_copia","ins":"i1"}}]}}"#,
        base
    ));
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    let pz = r.de("piezas").en(0);
    assert_eq!(texto(pz, "id"), "pz");
    assert_eq!(n(pz.de("objetos").en(1).de("datos"), "sx", 0.0), 1.4);
    assert_eq!(texto(pz.de("objetos").en(1).de("datos"), "muro"), "o0");
    assert_eq!(
        n(despues(&r, "n-m-c1p1").de("props").de("pieza"), "v", 0.0),
        3.0
    );
}

#[test]
fn escenario_4_quince_operaciones_que_fallan_en_la_decima_no_aplican_nada() {
    let mut ops = Vec::new();
    for k in 0..15 {
        if k == 9 {
            ops.push(r#"{"op":"mover_vertice","id":"a","indice":0,"x":1}"#.to_string());
        // una caja no tiene puntos
        } else {
            ops.push(format!(r#"{{"op":"mover","ids":["a"],"dx":{}}}"#, k));
        }
    }
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{}]}}"#,
        caja("a", 0.0, 0.0),
        ops.join(",")
    );
    let r = correr(&e);
    assert_eq!(r.de("ok"), &Valor::Bool(false));
    assert_eq!(r.de("indice").num(), Some(9.0));
    assert_eq!(texto(&r, "op"), "mover_vertice");
    assert!(
        texto(&r, "error").contains("no tiene puntos"),
        "{}",
        a_texto(&r)
    );
    assert!(r.de("objetos").es_nulo());
}

#[test]
fn agrupar_desagrupar_capas_y_borrar_con_puertas() {
    let e = r##"{"mapa":"m","objetos":[
      {"id":"w","tipo":"muro","datos":{"x":0,"z":0,"sx":4,"sy":2.6,"sz":0.15},"capa":"General"},
      {"id":"p","tipo":"puerta","datos":{"x":0.5,"z":0,"sx":0.9,"sy":2.1,"sz":0.15,"muro":"w"},"capa":"General"},
      {"id":"s","tipo":"objeto:silla","datos":{"x":3,"z":3,"sx":0.5,"sy":0.9,"sz":0.5},"capa":"General"}],
      "ids_grupos":["grp-m-1"],
      "operaciones":[{"op":"crear_capa","nombre":"Muebles","color":"#AA3300"},{"op":"editar","ids":["s"],"capa":"capa-muebles"},
        {"op":"agrupar","ids":["w","s"],"nombre":"Esquina"},{"op":"borrar","ids":["w"]}]}"##;
    let r = correr(e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    assert!(
        despues(&r, "w").es_nulo() && despues(&r, "p").es_nulo(),
        "la puerta se va con su pared"
    );
    assert_eq!(texto(despues(&r, "s"), "capa"), "Muebles");
    assert_eq!(texto(&r.de("capas").en(0).clone(), "id"), "capa-muebles");
    // el grupo se crea y, al quedar con un solo miembro, desaparece: no sale en el diff (no estaba antes)
    assert!(
        r.de("grupos").lista().is_empty(),
        "{}",
        a_texto(r.de("grupos"))
    );
    assert_eq!(texto(r.de("capas").en(0).de("despues"), "color"), "#aa3300");
    // una capa bloqueada no deja tocar sus objetos
    let e2 = r#"{"objetos":[{"id":"s","tipo":"objeto:silla","datos":{"x":3,"z":3},"capa":"X"}],
      "capas":[{"id":"capa-x","nombre":"X","bloqueada":true}],"operaciones":[{"op":"mover","ids":["s"],"dx":1}]}"#;
    let r2 = correr(e2);
    assert!(
        texto(&r2, "error").contains("bloqueada"),
        "{}",
        a_texto(&r2)
    );
}

#[test]
fn duplicar_reasigna_ids_y_mantiene_la_pared_de_la_puerta() {
    let e = r#"{"objetos":[
      {"id":"w","tipo":"muro","datos":{"x":0,"z":0,"sx":4},"capa":"General"},
      {"id":"p","tipo":"puerta","datos":{"x":0.5,"z":0,"muro":"w"},"capa":"General"}],
      "ids":["n1","n2","n3","n4"],"operaciones":[{"op":"duplicar","ids":["w","p"],"dz":5},{"op":"duplicar","ids":["p"],"dx":1}]}"#;
    let r = correr(e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    assert_eq!(texto(despues(&r, "n2").de("datos"), "muro"), "n1");
    assert_eq!(n(despues(&r, "n2").de("datos"), "z", 0.0), 5.0);
    assert_eq!(texto(despues(&r, "n3").de("datos"), "muro"), "w");
    let sin_ids = r#"{"objetos":[{"id":"w","tipo":"muro","datos":{}}],"operaciones":[{"op":"duplicar","ids":["w"]}]}"#;
    assert!(texto(&correr(sin_ids), "error").contains("ids nuevos"));
}

#[test]
fn errores_claros() {
    let r = correr(r#"{"operaciones":[{"op":"volar"}]}"#);
    assert!(texto(&r, "error").contains("desconocida"));
    let r = correr(r#"{"objetos":[],"operaciones":[{"op":"mover","ids":["x"]}]}"#);
    assert!(texto(&r, "error").contains("no hay ningún objeto"));
    let r = correr("{no es json");
    assert!(texto(&r, "error").contains("JSON"));
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"mover","ids":["a"],"x":"lejos"}}]}}"#,
        caja("a", 0.0, 0.0)
    );
    assert!(texto(&correr(&e), "error").contains("no es un número"));
    // ids como los del editor («n-mapa-…») y su clave en el editor («n» + id)
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"mover","ids":["n-m-1"],"dx":1}},{{"op":"mover","ids":["nn-m-1"],"dx":1}}]}}"#,
        caja("n-m-1", 0.0, 0.0)
    );
    assert_eq!(n(despues(&correr(&e), "n-m-1").de("datos"), "x", 0.0), 2.0);
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"mover","ids":["n-a"],"dx":1}}]}}"#,
        caja("-a", 0.0, 0.0)
    );
    assert_eq!(correr(&e).de("ok"), &Valor::Bool(true));
}

#[test]
fn el_registro_cubre_todas_las_operaciones_y_sus_esquemas_son_json() {
    let reg = leer(registro_json().as_bytes()).unwrap();
    assert_eq!(reg.lista().len(), REGISTRO.len());
    for (nombre, _, _, esquema) in REGISTRO {
        assert!(leer(esquema.as_bytes()).is_ok(), "esquema de {}", nombre);
        // cada operación del registro existe en ejecutar (con parámetros vacíos falla por ellos, no por «desconocida»)
        let r = correr(&format!(r#"{{"operaciones":[{{"op":"{}"}}]}}"#, nombre));
        assert!(
            !texto(&r, "error").contains("desconocida"),
            "{} no está en ejecutar",
            nombre
        );
    }
}

#[test]
fn capas_por_nombre_como_el_editor() {
    let e = r#"{"objetos":[{"id":"s","tipo":"objeto:silla","datos":{"x":3,"z":3},"capa":"Árboles 1"}],
      "capas":[{"id":"capa--rboles-1","nombre":"Árboles 1"}],
      "operaciones":[{"op":"crear_capa","nombre":"Ñu"},{"op":"editar_capa","capa":"capa--rboles-1","nombre":"Bosque"},{"op":"borrar_capa","capa":"Bosque","destino":"Ñu"}]}"#;
    let r = correr(e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    assert_eq!(r.de("resultados").en(0).texto(), Some("capa--u"));
    assert_eq!(texto(despues(&r, "s"), "capa"), "Ñu");
}

#[test]
fn editar_comprueba_los_tipos_de_datos() {
    let base = r#"{"objetos":[{"id":"s","tipo":"fundacion","datos":{"x":0,"z":0,"sx":4,"puntos":[[0,0],[1,0],[1,1]]}}],"operaciones":"#;
    for (ops, msg) in [
        (
            r#"[{"op":"editar","ids":["s"],"datos":{"sx":{"a":1}}}]"#,
            "número",
        ),
        (
            r#"[{"op":"editar","ids":["s"],"datos":{"sx":true}}]"#,
            "número",
        ),
        (
            r#"[{"op":"editar","ids":["s"],"datos":{"puntos":[[0,0],[1,0]]}}]"#,
            "puntos",
        ),
        (
            r#"[{"op":"editar","ids":["s"],"datos":{"puntos":[[0,0],[1,"a"],[2,2]]}}]"#,
            "puntos",
        ),
    ] {
        let r = correr(&format!("{}{}}}", base, ops));
        assert!(
            texto(&r, "error").contains(msg),
            "{} → {}",
            ops,
            a_texto(&r)
        );
    }
    let r = correr(&format!(
        "{}{}}}",
        base,
        r#"[{"op":"editar","ids":["s"],"datos":{"sx":"+1","puntos":[[0,0],[2,0],[2,2],[0,2]]}}]"#
    ));
    assert!(texto(&r, "error").is_empty(), "{}", a_texto(&r));
}
