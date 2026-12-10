//! Utilizables (armas, vehículos, herramientas, llaves, consumibles, recogibles) y efectos (estelas, luces, partículas, decals, niebla y
//! postprocesado): el limpiador de la tabla `componentes.json` (docs/DISENO_UTILIZABLES_EFECTOS.md).
//!
//! Gemelos: `api/app/componentes.py` y `sitio/src/componentes.ts`. Los tres pasan `casos_componentes.json`. Devuelve siempre todos
//! los campos de la clase (los que faltan, con su valor por defecto), recorta al rango y nunca falla.

use crate::json::{self, Valor};
use crate::operaciones::valor::r3;

/// La tabla, igual que `api/componentes.json`.
pub const TABLA: &str = include_str!("componentes.json");

pub const MAX_PUNTOS: usize = 16;
pub const MAX_COMPONENTES: usize = 8;

fn tabla() -> &'static Valor {
    use std::sync::OnceLock;
    static T: OnceLock<Valor> = OnceLock::new();
    T.get_or_init(|| json::leer(TABLA.as_bytes()).unwrap_or(Valor::Nulo))
}

fn num_finito(v: &Valor) -> Option<f64> {
    v.num().filter(|x| x.is_finite())
}

fn rango(def: &Valor, x: f64) -> f64 {
    let mn = def.de("min").num().unwrap_or(f64::MIN);
    let mx = def.de("max").num().unwrap_or(f64::MAX);
    x.max(mn).min(mx)
}

fn punto(v: &Valor) -> Option<Valor> {
    let l = v.lista();
    if l.len() < 3 {
        return None;
    }
    let mut out = Vec::with_capacity(3);
    for x in &l[..3] {
        out.push(Valor::Num(r3(num_finito(x)?.clamp(-50.0, 50.0))));
    }
    Some(Valor::Lista(out))
}

fn es_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

fn rueda(v: &Valor) -> Option<Valor> {
    let p = punto(v.de("p"))?;
    let radio = num_finito(v.de("radio")).map_or(0.35, |r| r3(r.clamp(0.05, 5.0)));
    let b = |k: &str| matches!(v.de(k), Valor::Bool(true));
    Some(Valor::Objeto(vec![
        ("p".into(), p),
        ("radio".into(), Valor::Num(radio)),
        ("motriz".into(), Valor::Bool(b("motriz"))),
        ("gira".into(), Valor::Bool(b("gira"))),
    ]))
}

/// Un campo según su definición de la tabla; `def_extra` cambia el valor por defecto (presets de partículas).
fn campo(def: &Valor, v: &Valor, def_extra: Option<&Valor>) -> Valor {
    let defecto = def_extra
        .filter(|x| !x.es_nulo())
        .unwrap_or(def.de("def"))
        .clone();
    match def.de("t").texto().unwrap_or("") {
        "num" => num_finito(v).map_or(defecto, |x| Valor::Num(r3(rango(def, x)))),
        "entero" => num_finito(v).map_or(defecto, |x| Valor::Num(rango(def, (x + 0.5).floor()))),
        "bool" => match v {
            Valor::Bool(b) => Valor::Bool(*b),
            _ => defecto,
        },
        "texto" => match v.texto() {
            Some(s) => Valor::Texto(s.trim().chars().take(60).collect()),
            None => defecto,
        },
        "opcion" => match v.texto() {
            Some(s)
                if def
                    .de("opciones")
                    .lista()
                    .iter()
                    .any(|o| o.texto() == Some(s)) =>
            {
                Valor::Texto(s.into())
            }
            _ => defecto,
        },
        "color" => match v.texto() {
            Some(s) if es_color(s) => Valor::Texto(s.to_ascii_lowercase()),
            _ => defecto,
        },
        "punto" => punto(v).unwrap_or(defecto),
        "puntos" => match v {
            Valor::Lista(l) => Valor::Lista(l.iter().filter_map(punto).take(MAX_PUNTOS).collect()),
            _ => defecto,
        },
        "ruedas" => match v {
            Valor::Lista(l) => Valor::Lista(l.iter().filter_map(rueda).take(MAX_PUNTOS).collect()),
            _ => defecto,
        },
        _ => Valor::Nulo,
    }
}

fn campos(defs: &Valor, v: &Valor, extra: &Valor, out: &mut Vec<(String, Valor)>) {
    if let Valor::Objeto(l) = defs {
        for (k, d) in l {
            let e = extra.de(k);
            out.push((k.clone(), campo(d, v.de(k), Some(e))));
        }
    }
}

/// `{clase, …campos, peso, recoger}` de un utilizable, o `None` si la clase no existe.
pub fn utilizable(v: &Valor) -> Option<Valor> {
    let clase = v.de("clase").texto()?;
    let def = tabla().de("utilizables").de(clase);
    if def.es_nulo() {
        return None;
    }
    let mut out = vec![("clase".to_string(), Valor::Texto(clase.into()))];
    campos(def.de("campos"), v, &Valor::Nulo, &mut out);
    // comunes; `recoger` puede traer otro valor por defecto en la clase (vehículos: no)
    let comunes = tabla().de("comunes_utilizable");
    let recoger = match def.de("recoger") {
        Valor::Bool(b) => Valor::Objeto(vec![("recoger".into(), Valor::Bool(*b))]),
        _ => Valor::Nulo,
    };
    campos(comunes, v, &recoger, &mut out);
    Some(Valor::Objeto(out))
}

/// Los campos de un efecto (sin la clase), o `None` si la clase no existe.
pub fn fx(clase: &str, v: &Valor) -> Option<Valor> {
    let def = tabla().de("efectos").de(clase);
    if def.es_nulo() {
        return None;
    }
    let extra = if clase == "particulas" {
        let preset = v.de("preset").texto().unwrap_or("fuego");
        tabla().de("presets_particulas").de(preset).clone()
    } else {
        Valor::Nulo
    };
    let mut out = Vec::new();
    campos(def.de("campos"), v, &extra, &mut out);
    Some(Valor::Objeto(out))
}

fn lista_num(v: &Valor, n: usize, def: f64, mn: f64, mx: f64) -> Valor {
    let l = v.lista();
    Valor::Lista(
        (0..n)
            .map(|i| {
                Valor::Num(
                    l.get(i)
                        .and_then(num_finito)
                        .map_or(def, |x| r3(x.clamp(mn, mx))),
                )
            })
            .collect(),
    )
}

/// Un componente de efecto pegado a un objeto: `{clase, p, giro, tam, fx}`.
pub fn componente(v: &Valor) -> Option<Valor> {
    let clase = v.de("clase").texto()?;
    let f = fx(clase, v.de("fx"))?;
    Some(Valor::Objeto(vec![
        ("clase".into(), Valor::Texto(clase.into())),
        (
            "p".into(),
            punto(v.de("p")).unwrap_or_else(|| lista_num(&Valor::Nulo, 3, 0.0, 0.0, 0.0)),
        ),
        (
            "giro".into(),
            lista_num(v.de("giro"), 2, 0.0, -360.0, 360.0),
        ),
        ("tam".into(), lista_num(v.de("tam"), 3, 1.0, 0.01, 200.0)),
        ("fx".into(), f),
    ]))
}

/// Hasta 8 componentes válidos de una lista.
pub fn componentes(v: &Valor) -> Valor {
    Valor::Lista(
        v.lista()
            .iter()
            .filter_map(componente)
            .take(MAX_COMPONENTES)
            .collect(),
    )
}

/// El utilizable de un objeto: `props.utilizable` (gana campo a campo), si no el del asset, si no el del catálogo. Con
/// `props.utilizable = false` (o null) es un prop aunque el asset sea utilizable.
pub fn utilizable_de(props: &Valor, asset: &Valor, catalogo: &Valor) -> Option<Valor> {
    let propio = props.de("utilizable");
    let tiene_clave = matches!(props, Valor::Objeto(l) if l.iter().any(|(k, _)| k == "utilizable"));
    // prop a propósito: `false` (el editor no guarda null) o null
    if tiene_clave && (propio.es_nulo() || matches!(propio, Valor::Bool(false))) {
        return None;
    }
    let valida = |v: &Valor| {
        v.de("clase")
            .texto()
            .is_some_and(|c| !tabla().de("utilizables").de(c).es_nulo())
    };
    let fuentes = [catalogo, asset, propio];
    let top = fuentes.iter().rev().find(|v| valida(v))?;
    let clase = top.de("clase").texto()?;
    let mut junto: Vec<(String, Valor)> = Vec::new();
    for f in fuentes {
        if valida(f) && f.de("clase").texto() == Some(clase) {
            if let Valor::Objeto(l) = f {
                for (k, x) in l {
                    match junto.iter_mut().find(|(kk, _)| kk == k) {
                        Some(e) => e.1 = x.clone(),
                        None => junto.push((k.clone(), x.clone())),
                    }
                }
            }
        }
    }
    utilizable(&Valor::Objeto(junto))
}

/// El utilizable del subtipo de un objeto del catálogo (`utilizable` con `datos.subtipo`).
pub fn de_catalogo(subtipo: &str) -> Valor {
    tabla()
        .de("catalogo_utilizables")
        .de(subtipo)
        .de("u")
        .clone()
}

/// Un punto de un objeto (ejes propios del editor) en ejes de Unity (z → −z; ver `unitypackage::a_unity`).
pub fn a_unity(p: &Valor) -> Valor {
    match p {
        Valor::Lista(l) if l.len() == 3 => Valor::Lista(
            l.iter()
                .enumerate()
                .map(|(i, x)| match (i, x) {
                    (2, Valor::Num(n)) => Valor::Num(if *n == 0.0 { 0.0 } else { -n }),
                    _ => x.clone(),
                })
                .collect(),
        ),
        _ => p.clone(),
    }
}

/// El utilizable con los puntos en ejes de Unity (agarre, disparo, asientos, entradas, ruedas y cámara).
pub fn utilizable_unity(u: &Valor) -> Valor {
    match u {
        Valor::Objeto(l) => Valor::Objeto(
            l.iter()
                .map(|(k, v)| {
                    let v2 = match k.as_str() {
                        "agarre" | "disparo" | "camara" | "camara_mira" => a_unity(v),
                        "asientos" | "entradas" => {
                            Valor::Lista(v.lista().iter().map(a_unity).collect())
                        }
                        "ruedas" => Valor::Lista(
                            v.lista()
                                .iter()
                                .map(|r| match r {
                                    Valor::Objeto(rl) => Valor::Objeto(
                                        rl.iter()
                                            .map(|(rk, rv)| {
                                                (
                                                    rk.clone(),
                                                    if rk == "p" {
                                                        a_unity(rv)
                                                    } else {
                                                        rv.clone()
                                                    },
                                                )
                                            })
                                            .collect(),
                                    ),
                                    _ => r.clone(),
                                })
                                .collect(),
                        ),
                        _ => v.clone(),
                    };
                    (k.clone(), v2)
                })
                .collect(),
        ),
        _ => u.clone(),
    }
}

/// Un efecto ya colocado en el mundo (ejes del editor: X este, Y arriba, Z sur).
#[derive(Debug, Clone, PartialEq)]
pub struct EfectoMundo {
    pub clase: String,
    /// Centro del efecto.
    pub pos: [f64; 3],
    /// Giro en planta (grados, como `giroY` del editor) y cabeceo hacia abajo (grados).
    pub giro: f64,
    pub cabeceo: f64,
    /// Tamaño de la caja (volúmenes, decal, luz de área).
    pub caja: [f64; 3],
    pub fx: Valor,
    /// Pegado a un objeto (componente) o suelto (objeto `efecto`).
    pub componente: bool,
}

/// Las clases cuyo centro está a media altura de su caja (volúmenes y decal); las demás, en su punto.
pub fn es_volumen(clase: &str) -> bool {
    matches!(clase, "niebla" | "postpro" | "decal")
}

fn n(v: &Valor, d: f64) -> f64 {
    num_finito(v).unwrap_or(d)
}

/// Un punto propio de un objeto (x, y, z de su base y giro en grados) en el mundo: +X del objeto es su frente.
pub fn al_mundo(base: [f64; 3], giro: f64, p: [f64; 3]) -> [f64; 3] {
    let (s, c) = giro.to_radians().sin_cos();
    [
        base[0] + p[0] * c + p[2] * s,
        base[1] + p[1],
        base[2] - p[0] * s + p[2] * c,
    ]
}

/// Dirección del frente de un efecto (giro en planta y cabeceo hacia abajo), en ejes del editor.
pub fn direccion(giro: f64, cabeceo: f64) -> [f64; 3] {
    let (sg, cg) = giro.to_radians().sin_cos();
    let (si, ci) = cabeceo.to_radians().sin_cos();
    [cg * ci, -si, -sg * ci]
}

/// Los efectos de un nodo del GLB a partir de sus extras: el objeto `efecto` (`oo_tipo`, `oo_doc.datos`) y los componentes
/// (`efectos` de sus propiedades), ya limpios y en el mundo.
pub fn efectos_de(extras: &Valor) -> Vec<EfectoMundo> {
    let d = extras.de("oo_doc").de("datos");
    let base = [n(d.de("x"), 0.0), n(d.de("y"), 0.0), n(d.de("z"), 0.0)];
    let giro = n(d.de("giroY"), 0.0);
    let mut out = Vec::new();
    let tipo = extras.de("oo_tipo").texto().unwrap_or("");
    if tipo.split(':').next() == Some("efecto") {
        if let Some(clase) = d.de("efecto").texto() {
            if let Some(f) = fx(clase, d.de("fx")) {
                let caja = [n(d.de("sx"), 1.0), n(d.de("sy"), 1.0), n(d.de("sz"), 1.0)];
                let mut pos = base;
                if es_volumen(clase) {
                    pos[1] += caja[1] / 2.0;
                }
                let cabeceo = match clase {
                    "foco" => n(f.de("inclinacion"), 0.0),
                    "area" => 90.0, // panel de techo: alumbra hacia abajo
                    _ => 0.0,
                };
                out.push(EfectoMundo {
                    clase: clase.into(),
                    pos,
                    giro,
                    cabeceo,
                    caja,
                    fx: f,
                    componente: false,
                });
            }
        }
    }
    for c in componentes(extras.de("efectos")).lista() {
        let clase = c.de("clase").texto().unwrap_or("").to_string();
        let p = [
            n(c.de("p").en(0), 0.0),
            n(c.de("p").en(1), 0.0),
            n(c.de("p").en(2), 0.0),
        ];
        let caja = [
            n(c.de("tam").en(0), 1.0),
            n(c.de("tam").en(1), 1.0),
            n(c.de("tam").en(2), 1.0),
        ];
        let f = c.de("fx").clone();
        let cabeceo = match clase.as_str() {
            "foco" => n(c.de("giro").en(1), 0.0) + n(f.de("inclinacion"), 0.0),
            "area" => 90.0,
            _ => n(c.de("giro").en(1), 0.0),
        };
        out.push(EfectoMundo {
            pos: al_mundo(base, giro, p),
            giro: giro + n(c.de("giro").en(0), 0.0),
            cabeceo,
            caja,
            fx: f,
            componente: true,
            clase,
        });
    }
    out
}

/// El utilizable de un nodo del GLB: `oo_utilizable` (lo resuelve el editor, con el del asset) o, si no está, lo que digan sus
/// propiedades (`utilizable`) y el catálogo (`utilizable` con `datos.subtipo`).
pub fn utilizable_de_extras(extras: &Valor) -> Option<Valor> {
    match extras.de("oo_utilizable") {
        Valor::Nulo => {}
        v => return utilizable(v),
    }
    let tipo = extras.de("oo_tipo").texto().unwrap_or("");
    let cat = if tipo.split(':').next() == Some("utilizable") {
        de_catalogo(
            extras
                .de("oo_doc")
                .de("datos")
                .de("subtipo")
                .texto()
                .unwrap_or(""),
        )
    } else {
        Valor::Nulo
    };
    utilizable_de(extras, &Valor::Nulo, &cat)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::operaciones::valor::a_texto;

    fn v(s: &str) -> Valor {
        json::leer(s.as_bytes()).unwrap()
    }

    #[test]
    fn la_tabla_se_lee() {
        assert!(!tabla().es_nulo());
        assert!(!tabla().de("utilizables").de("arma").es_nulo());
        assert!(!tabla().de("efectos").de("postpro").es_nulo());
    }

    #[test]
    fn arma_completa_y_recortada() {
        let u = utilizable(&v(
            r#"{"clase":"arma","dano":-5,"tipo":"laser","agarre":[1,2,999],"raro":1}"#,
        ))
        .unwrap();
        assert_eq!(u.de("dano").num(), Some(0.0));
        assert_eq!(u.de("tipo").texto(), Some("cuerpo"));
        assert_eq!(a_texto(u.de("agarre")), "[1,2,50]");
        assert!(u.de("raro").es_nulo());
        assert_eq!(u.de("recoger"), &Valor::Bool(true));
        assert!(utilizable(&v(r#"{"clase":"nave"}"#)).is_none());
    }

    #[test]
    fn vehiculo_no_se_recoge_y_ruedas() {
        let u = utilizable(&v(
            r#"{"clase":"vehiculo","ruedas":[{"p":[1,0.3,0.8],"radio":9,"motriz":true},{"p":"x"}]}"#,
        ))
        .unwrap();
        assert_eq!(u.de("recoger"), &Valor::Bool(false));
        assert_eq!(u.de("ruedas").lista().len(), 1);
        assert_eq!(u.de("ruedas").en(0).de("radio").num(), Some(5.0));
        let unity = utilizable_unity(&u);
        assert_eq!(a_texto(unity.de("ruedas").en(0).de("p")), "[1,0.3,-0.8]");
        assert_eq!(a_texto(unity.de("camara")), "[-6,2.5,0]");
    }

    #[test]
    fn particulas_con_preset() {
        let f = fx("particulas", &v(r#"{"preset":"humo"}"#)).unwrap();
        assert_eq!(f.de("color").texto(), Some("#8a8a8a"));
        assert_eq!(f.de("vida").num(), Some(4.0));
        let f = fx("particulas", &v(r#"{"preset":"humo","vida":2}"#)).unwrap();
        assert_eq!(f.de("vida").num(), Some(2.0));
        assert!(fx("rayo", &Valor::Nulo).is_none());
    }

    #[test]
    fn componentes_hasta_ocho() {
        let uno = r#"{"clase":"luz","p":[0,1,0],"fx":{"intensidad":3}}"#;
        let lista = format!("[{}]", [uno; 12].join(","));
        let c = componentes(&v(&lista));
        assert_eq!(c.lista().len(), 8);
        assert_eq!(a_texto(c.en(0).de("tam")), "[1,1,1]");
        assert_eq!(c.en(0).de("fx").de("intensidad").num(), Some(3.0));
    }

    #[test]
    fn utilizable_de_prioridades() {
        let cat = de_catalogo("espada");
        let r = utilizable_de(
            &v(r#"{"utilizable":{"clase":"arma","dano":99}}"#),
            &Valor::Nulo,
            &cat,
        )
        .unwrap();
        assert_eq!(r.de("dano").num(), Some(99.0));
        assert_eq!(r.de("estela"), &Valor::Bool(true)); // del catálogo
        assert!(utilizable_de(&v(r#"{"utilizable":null}"#), &Valor::Nulo, &cat).is_none());
        let r = utilizable_de(
            &v("{}"),
            &v(r#"{"clase":"llave","numero":4}"#),
            &Valor::Nulo,
        )
        .unwrap();
        assert_eq!(r.de("numero").num(), Some(4.0));
        assert!(utilizable_de(&v("{}"), &Valor::Nulo, &Valor::Nulo).is_none());
    }

    #[test]
    fn efectos_en_el_mundo() {
        // niebla suelta: centro a media altura
        let e = efectos_de(&v(
            r#"{"oo_tipo":"efecto","oo_doc":{"datos":{"efecto":"niebla","x":1,"y":0,"z":2,"sx":8,"sy":3,"sz":6,"fx":{"densidad":0.7}}}}"#,
        ));
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].pos, [1.0, 1.5, 2.0]);
        assert_eq!(e[0].caja, [8.0, 3.0, 6.0]);
        assert_eq!(e[0].fx.de("densidad").num(), Some(0.7));
        // faro de un coche girado 90°: su frente (+X) mira al norte (−Z)
        let e = efectos_de(&v(
            r#"{"oo_tipo":"utilizable","oo_doc":{"datos":{"x":10,"y":0,"z":0,"giroY":90}},"efectos":[{"clase":"foco","p":[2,0.7,0.5],"fx":{"inclinacion":10}}]}"#,
        ));
        assert_eq!(e.len(), 1);
        assert!(e[0].componente);
        let p = e[0].pos;
        assert!(
            (p[0] - 10.5).abs() < 1e-9 && (p[1] - 0.7).abs() < 1e-9 && (p[2] + 2.0).abs() < 1e-9,
            "{p:?}"
        );
        assert_eq!(e[0].cabeceo, 10.0);
        let d = direccion(e[0].giro, 0.0);
        assert!(d[0].abs() < 1e-9 && (d[2] + 1.0).abs() < 1e-9, "{d:?}");
    }

    #[test]
    fn utilizable_desde_los_extras() {
        let u = utilizable_de_extras(&v(
            r#"{"oo_tipo":"utilizable","oo_doc":{"datos":{"subtipo":"pistola"}}}"#,
        ))
        .unwrap();
        assert_eq!(u.de("tipo").texto(), Some("pistola"));
        let u =
            utilizable_de_extras(&v(r#"{"oo_utilizable":{"clase":"llave","numero":7}}"#)).unwrap();
        assert_eq!(u.de("numero").num(), Some(7.0));
        assert!(utilizable_de_extras(&v(r#"{"oo_tipo":"objeto:silla"}"#)).is_none());
        assert!(utilizable_de_extras(&v(
            r#"{"oo_tipo":"utilizable","utilizable":null,"oo_doc":{"datos":{"subtipo":"espada"}}}"#
        ))
        .is_none());
    }

    /// Los casos que comparten Python y TypeScript.
    #[test]
    fn casos_de_paridad() {
        let casos = v(include_str!("casos_componentes.json"));
        let mut n = 0;
        for c in casos.de("casos").lista() {
            let entrada = c.de("entrada");
            let r = match c.de("que").texto().unwrap_or("") {
                "utilizable" => utilizable(entrada),
                "fx" => fx(c.de("clase").texto().unwrap_or(""), entrada),
                "componentes" => Some(componentes(entrada)),
                "utilizable_de" => utilizable_de(
                    entrada.de("props"),
                    entrada.de("asset"),
                    entrada.de("catalogo"),
                ),
                _ => continue,
            };
            let esperado = c.de("sale");
            let obtenido = r.unwrap_or(Valor::Nulo);
            assert_eq!(
                a_texto(&obtenido),
                a_texto(esperado),
                "caso {}",
                a_texto(c.de("nombre"))
            );
            n += 1;
        }
        assert!(n >= 10, "pocos casos: {n}");
    }
}
