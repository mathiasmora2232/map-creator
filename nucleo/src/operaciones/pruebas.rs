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
    // auditoría 2, crítico 3: se actualizan en el lugar, con los mismos ids (nada se borra ni se crea)
    assert!(r
        .de("objetos")
        .lista()
        .iter()
        .all(|c| !c.de("antes").es_nulo() && !c.de("despues").es_nulo()));
    let muro = despues(&r, "n-m-c2p0");
    assert_eq!(texto(muro, "tipo"), "muro");
    assert_eq!(n(muro.de("datos"), "x", -1.0), 20.0);
    assert_eq!(n(muro.de("datos"), "sx", 0.0), 5.0);
    assert_eq!(n(muro.de("props").de("pieza"), "v", 0.0), 2.0);
    // la puerta sigue apuntando a su pared por el id de siempre
    assert_eq!(
        texto(despues(&r, "n-m-c2p1").de("datos"), "muro"),
        "n-m-c2p0"
    );
    assert_eq!(
        texto(despues(&r, "n-m-c2p1").de("props").de("pieza"), "po"),
        "b"
    );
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

/* ───────────── mcp-mejoras: espejo, círculo, restar, inclinar, deformar, seleccionar, alinear, distribuir ───────────── */

fn ok(r: &Valor) {
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(r));
}

fn muro(id: &str) -> String {
    format!(
        r#"{{"id":"{}","tipo":"muro","datos":{{"x":0,"y":0,"z":0,"giroY":0,"sx":6,"sy":3,"sz":0.2}},"props":{{}},"capa":"General"}}"#,
        id
    )
}

#[test]
fn espejo_refleja_posicion_y_giro_y_copia() {
    let e = format!(
        r#"{{"objetos":[{},{}],"ids":["n1"],"operaciones":[{{"op":"espejo","ids":["a"],"eje":"x","plano":10,"copiar":true}},{{"op":"espejo","ids":["b"],"eje":"z","plano":0}}]}}"#,
        caja("a", 3.0, 1.0).replace("\"y\":0", "\"y\":0,\"giroY\":30"),
        caja("b", 0.0, 4.0).replace("\"y\":0", "\"y\":0,\"giroY\":30")
    );
    let r = correr(&e);
    ok(&r);
    let c = despues(&r, "n1").de("datos");
    assert_eq!(n(c, "x", 0.0), 17.0);
    assert_eq!(n(c, "giroY", 0.0), 150.0);
    assert_eq!(
        n(despues(&r, "a").de("datos"), "x", 0.0),
        0.0,
        "el original no cambia"
    );
    let b = despues(&r, "b").de("datos");
    assert_eq!(n(b, "z", 0.0), -4.0);
    assert_eq!(n(b, "giroY", 0.0), -30.0);
}

#[test]
fn espejo_de_un_suelo_refleja_sus_puntos() {
    let e = r#"{"objetos":[{"id":"s","tipo":"habitacion","datos":{"x":0,"y":0,"z":0,"giroY":0,"puntos":[[0,0],[4,0],[0,2]]},"props":{},"capa":"General"}],
        "operaciones":[{"op":"espejo","ids":["s"],"eje":"x","plano":0}]}"#;
    let r = correr(e);
    ok(&r);
    let d = despues(&r, "s").de("datos");
    let w = geo::pts_mundo(d);
    let mut xs: Vec<i64> = w.iter().map(|p| p[0].round() as i64).collect();
    xs.sort();
    assert_eq!(xs, vec![-4, 0, 0]);
    assert!(geo::area(&w).abs() > 3.9);
}

#[test]
fn duplicar_en_circulo_reparte_y_gira() {
    let e = format!(
        r#"{{"objetos":[{}],"ids":["n1","n2","n3"],"operaciones":[{{"op":"duplicar_circulo","ids":["a"],"centro":[0,0],"copias":3}}]}}"#,
        caja("a", 5.0, 0.0)
    );
    let r = correr(&e);
    ok(&r);
    assert_eq!(r.de("resultados").en(0).lista().len(), 3);
    let d = despues(&r, "n2").de("datos"); // 180°
    assert!(
        (n(d, "x", 0.0) + 5.0).abs() < 1e-3 && n(d, "z", 0.0).abs() < 1e-3,
        "{}",
        a_texto(d)
    );
    assert_eq!(n(d, "giroY", 0.0).abs(), 180.0);
    let d1 = despues(&r, "n1").de("datos"); // 90° antihorario visto desde arriba
    assert!((n(d1, "z", 0.0) + 5.0).abs() < 1e-3, "{}", a_texto(d1));
}

#[test]
fn restar_abre_hueco_en_suelo_y_en_muro() {
    let e = format!(
        r#"{{"objetos":[{{"id":"s","tipo":"habitacion","datos":{{"x":0,"y":0,"z":0,"giroY":0,"puntos":[[-5,-5],[5,-5],[5,5],[-5,5]]}},"props":{{}},"capa":"General"}},{}],
        "ids":["n9"],"operaciones":[{{"op":"restar","id":"s","x":1,"z":1,"ancho":2,"fondo":1}},{{"op":"restar","id":"m","u":1,"ancho":1.2,"alto":2,"alfeizar":0}}]}}"#,
        muro("m")
    );
    let r = correr(&e);
    ok(&r);
    assert_eq!(despues(&r, "s").de("datos").de("agujeros").lista().len(), 1);
    let h = despues(&r, "n9");
    assert_eq!(texto(h, "tipo"), "hueco");
    let d = h.de("datos");
    assert_eq!(texto(d, "muro"), "m");
    assert_eq!(
        (n(d, "x", 0.0), n(d, "sx", 0.0), n(d, "sy", 0.0)),
        (1.0, 1.2, 2.0)
    );
    // fuera de la superficie: error y nada aplicado
    let mal = r#"{"objetos":[{"id":"s","tipo":"habitacion","datos":{"x":0,"y":0,"z":0,"puntos":[[0,0],[2,0],[2,2],[0,2]]},"props":{},"capa":"General"}],
        "operaciones":[{"op":"restar","id":"s","x":2,"z":1,"ancho":1,"fondo":1}]}"#;
    assert_eq!(correr(mal).de("ok"), &Valor::Bool(false));
}

#[test]
fn inclinar_salta_muros_con_aviso() {
    let e = format!(
        r#"{{"objetos":[{},{}],"operaciones":[{{"op":"inclinar","ids":["a","m"],"x":10,"z":"+5"}}]}}"#,
        caja("a", 0.0, 0.0),
        muro("m")
    );
    let r = correr(&e);
    ok(&r);
    let d = despues(&r, "a").de("datos");
    assert_eq!((n(d, "incX", 0.0), n(d, "incZ", 0.0)), (10.0, 5.0));
    assert!(despues(&r, "m").es_nulo());
    assert_eq!(r.de("avisos").lista().len(), 1);
}

#[test]
fn deformar_mueve_una_esquina_tambien_en_altura() {
    // muro de 6 × 3 × 0.2 con la base en y = 0: la esquina 7 (x+, y+, z+) está en (3, 3, 0.1)
    let e = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"deformar","id":"m","esquina":7,"y":4,"dx":0.5}}]}}"#,
        muro("m")
    );
    let r = correr(&e);
    ok(&r);
    let esq = r.de("resultados").en(0);
    assert_eq!(valor::lista_num(esq.en(7)), Some(vec![3.5, 4.0, 0.1]));
    assert_eq!(valor::lista_num(esq.en(0)), Some(vec![-3.0, 0.0, -0.1]));
    let d = despues(&r, "m").de("datos");
    assert_eq!(
        valor::lista_num(d.de("deformar").en(7)),
        Some(vec![0.5, 1.0, 0.0])
    );
    // la caja del objeto (escalar, revisor) ya cuenta la esquina movida
    let (_, mx) = geo::caja_mundo(&[geo::Ent::de_datos("muro", d)]).unwrap();
    assert_eq!(mx[1], 4.0);
    // volver a dejarla donde estaba quita la deformación
    let e2 = format!(
        r#"{{"objetos":[{{"id":"m","tipo":"muro","datos":{},"props":{{}}}}],"operaciones":[{{"op":"deformar","id":"m","esquina":7,"x":3,"y":3,"z":0.1}}]}}"#,
        a_texto(d)
    );
    let r2 = correr(&e2);
    ok(&r2);
    assert!(despues(&r2, "m").de("datos").de("deformar").es_nulo());
    // en un objeto girado, la esquina va en coordenadas del mundo
    let e3 = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"deformar","id":"m","esquina":1,"dx":1}}]}}"#,
        muro("m").replace("\"giroY\":0", "\"giroY\":90")
    );
    let r3 = correr(&e3);
    ok(&r3);
    let def = despues(&r3, "m").de("datos").de("deformar");
    let v = valor::lista_num(def.en(1)).unwrap();
    assert!(
        v[0].abs() < 1e-6 && (v[2] - 1.0).abs() < 1e-6,
        "{}",
        a_texto(def)
    );
}

#[test]
fn seleccionar_y_encadenar_con_dolar() {
    let e = format!(
        r##"{{"objetos":[{},{},{}],"nombres":{{"c":"Brasero de hierro"}},"operaciones":[
            {{"op":"seleccionar","tamano_min":[1.5,0,0]}},
            {{"op":"mover","ids":"$0","dy":2}},
            {{"op":"seleccionar","nombre":"brasero"}},
            {{"op":"editar","ids":"$","capa":"General","datos":{{"color":"#ff0000"}}}}]}}"##,
        caja("a", 0.0, 0.0),
        caja("b", 5.0, 0.0).replace("\"sx\":2", "\"sx\":1"),
        caja("c", 9.0, 0.0)
    );
    let r = correr(&e);
    ok(&r);
    let sel: Vec<&str> = r
        .de("resultados")
        .en(0)
        .lista()
        .iter()
        .filter_map(|x| x.texto())
        .collect();
    assert_eq!(sel, vec!["a", "c"]);
    assert_eq!(n(despues(&r, "a").de("datos"), "y", 0.0), 2.0);
    assert!(despues(&r, "b").es_nulo());
    assert_eq!(texto(despues(&r, "c").de("datos"), "color"), "#ff0000");
    let mal = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"mover","ids":"$3","dy":1}}]}}"#,
        caja("a", 0.0, 0.0)
    );
    assert_eq!(correr(&mal).de("ok"), &Valor::Bool(false));
}

#[test]
fn alinear_y_distribuir() {
    let e = format!(
        r#"{{"objetos":[{},{},{}],"operaciones":[{{"op":"alinear","ids":["a","b","c"],"eje":"z","modo":"min"}},{{"op":"distribuir","ids":["a","b","c"],"eje":"x"}}]}}"#,
        caja("a", 0.0, 0.0),
        caja("b", 3.0, 2.0),
        caja("c", 10.0, 5.0)
    );
    let r = correr(&e);
    ok(&r);
    // todas con el borde de atrás en z = −0.5
    for id in ["b", "c"] {
        assert_eq!(n(despues(&r, id).de("datos"), "z", 0.0), 0.0, "{}", id);
    }
    // a va de −1 a 1 y c de 9 a 11: 12 m de largo, 6 ocupados → huecos de 3 m: b de 4 a 6 → x = 5
    assert_eq!(r.de("resultados").en(1).num(), Some(3.0));
    assert_eq!(n(despues(&r, "b").de("datos"), "x", 0.0), 5.0);
}

#[test]
fn registro_tiene_las_operaciones_nuevas() {
    for op in [
        "espejo",
        "duplicar_circulo",
        "restar",
        "inclinar",
        "deformar",
        "seleccionar",
        "alinear",
        "distribuir",
    ] {
        assert!(REGISTRO.iter().any(|(n, ..)| *n == op), "{}", op);
    }
    assert!(leer(registro_json().as_bytes()).is_ok());
}

#[test]
fn auditoria2_critico1_actualizar_en_el_mismo_lote_que_aplicar_usa_la_pieza_nueva() {
    // [aplicar_copia(i1), actualizar_copias]: la i1 lleva la puerta de 1,4 m a la pieza (v3); las otras copias tienen que recibir eso
    let e = format!(
        r#"{{"mapa":"m",{},"operaciones":[{{"op":"aplicar_copia","ins":"i1"}},{{"op":"actualizar_copias","pieza":"pz"}}]}}"#,
        pieza_y_copias()
    );
    let r = correr(&e);
    assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
    assert_eq!(
        a_texto(r.de("resultados").en(1).de("actualizadas")),
        r#"["i0","i2"]"#
    );
    for ins in ["n-m-c0", "n-m-c2"] {
        let puerta = despues(&r, &format!("{}p1", ins));
        assert_eq!(
            n(puerta.de("datos"), "sx", 0.0),
            1.4,
            "{}: {}",
            ins,
            a_texto(puerta)
        );
        assert_eq!(n(puerta.de("props").de("pieza"), "v", 0.0), 3.0);
        // y queda sin cambios locales de verdad: otro actualizar con la misma pieza no tiene nada que hacer, sin forzar
    }
    let objs: Vec<Obj> = r
        .de("objetos")
        .lista()
        .iter()
        .filter(|c| texto(c, "id").starts_with("n-m-c0"))
        .map(|c| Obj {
            id: texto(c, "id"),
            tipo: texto(c.de("despues"), "tipo"),
            datos: c.de("despues").de("datos").clone(),
            props: c.de("despues").de("props").clone(),
        })
        .collect();
    assert!(!piezas::con_cambios(&objs));
}

#[test]
fn auditoria2_critico4_estrella_interno_en_tanto_por_uno_o_en_por_ciento() {
    // un suelo de 6 × 6 (radio 3): interno 0.4 y 40 dan el mismo radio interno, 1.2 m
    let suelo = r#"{"id":"s","tipo":"habitacion","datos":{"x":0,"y":0,"z":0,"puntos":[[-3,-3],[3,-3],[3,3],[-3,3]]},"props":{},"capa":"General"}"#;
    for interno in ["0.4", "40"] {
        let r = correr(&format!(
            r#"{{"objetos":[{}],"operaciones":[{{"op":"forma","id":"s","forma":"estrella","puntas":5,"interno":{}}}]}}"#,
            suelo, interno
        ));
        assert_eq!(r.de("ok"), &Valor::Bool(true), "{}", a_texto(&r));
        let pts = geo::locales(despues(&r, "s").de("datos"));
        let rmin = pts
            .iter()
            .map(|p| p[0].hypot(p[1]))
            .fold(f64::INFINITY, f64::min);
        assert!(
            (rmin - 1.2).abs() < 0.05,
            "interno {}: radio interno {}",
            interno,
            rmin
        );
    }
    let mal = format!(
        r#"{{"objetos":[{}],"operaciones":[{{"op":"forma","id":"s","forma":"estrella","interno":150}}]}}"#,
        suelo
    );
    assert_eq!(correr(&mal).de("ok"), &Valor::Bool(false));
}

#[test]
fn una_copia_guardada_como_la_guarda_el_servidor_no_tiene_cambios_locales() {
    // el servidor añade «origen: base» y redondea al guardar (limpiar_datos): la firma tiene que seguir cuadrando
    let v1 = vec![Obj {
        id: "a".into(),
        tipo: "objeto:caja".into(),
        datos: leer(br#"{"x":0,"y":0,"z":1,"sx":1,"sy":1,"sz":1,"giroY":0}"#).unwrap(),
        props: valor::obj(),
    }];
    let mut c = piezas::sellar(&piezas::colocar(
        "pz",
        1.0,
        &v1,
        [3.0, 0.0, 0.0, 0.0],
        "n-x",
        "i1",
    ));
    if c[0].datos.de("origen").es_nulo() {
        valor::poner(&mut c[0].datos, "origen", valor::txt("base"));
    }
    assert!(!piezas::con_cambios(&c));
}

#[test]
fn borrar_de_un_grupo_de_dos_avisa_que_se_deshace() {
    let e = format!(
        r#"{{"objetos":[{},{}],"grupos":[{{"id":"g1","nombre":"Kiosco","miembros":["na","nb"]}}],
        "operaciones":[{{"op":"borrar","ids":["a"]}}]}}"#,
        caja("a", 0.0, 0.0),
        caja("b", 3.0, 0.0)
    );
    let r = correr(&e);
    assert!(
        a_texto(r.de("avisos")).contains("Kiosco") && a_texto(r.de("grupos")).contains("g1"),
        "{}",
        a_texto(&r)
    );
}
