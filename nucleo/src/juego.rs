//! Datos de juego estructurados de cada objeto (informe de Unity del 2026-12-09, puntos 10 y 11).
//!
//! En los mapas hechos con la IA la lógica del juego venía solo en el nombre («E2 Caballero – patrulla – vida 250», «Capilla →
//! Mazmorra (necesita LLAVE 7)»). [`inferir`] la saca a campos, en este orden de prioridad:
//! 1. `props.juego` del objeto (lo que se puso a mano: gana siempre campo a campo);
//! 2. lo que dicen el tipo y los comportamientos del editor (puerta, zona de aparición, `datos.apertura`, `datos.auto`);
//! 3. el nombre, leído palabra a palabra (sin tildes ni mayúsculas).
//!
//! Los números que faltan son −1 y los textos vacíos, para que Unity (`JsonUtility`) los lea en campos simples.

use crate::json::{self, Valor};

#[derive(Debug, Clone, PartialEq)]
pub struct Juego {
    /// `enemigo`, `jefe`, `llave`, `puerta`, `cofre`, `inicio`, `objetivo_final`, `portal`, `aparicion_enemigos` o vacío.
    pub rol: String,
    /// Qué es dentro de su rol (`zombi`, `caballero`…).
    pub clase: String,
    /// −1 si no se sabe.
    pub vida: f64,
    /// `patrulla`, `guardia`, `persigue`, `quieto` o vacío.
    pub comportamiento: String,
    /// Número de la llave que es (rol `llave`).
    pub llave: i64,
    /// Llave que hace falta para abrir (puertas, cofres).
    pub requiere_llave: i64,
    /// Llave que lo activa o lo suelta al tomarla.
    pub activa_con_llave: i64,
    /// Puertas: `abierta`, `llave`, `tecla`, `auto` o `evento`.
    pub apertura: String,
    pub abierta: bool,
}

impl Default for Juego {
    fn default() -> Self {
        Juego {
            rol: String::new(),
            clase: String::new(),
            vida: -1.0,
            comportamiento: String::new(),
            llave: -1,
            requiere_llave: -1,
            activa_con_llave: -1,
            apertura: String::new(),
            abierta: false,
        }
    }
}

const ENEMIGOS: &[&str] = &[
    "zombi",
    "zombie",
    "esqueleto",
    "caballero",
    "hechicero",
    "brujo",
    "bruja",
    "arquero",
    "guardia",
    "orco",
    "goblin",
    "trasgo",
    "arana",
    "murcielago",
    "fantasma",
    "espectro",
    "liche",
    "lich",
    "vampiro",
    "lobo",
    "rata",
    "demonio",
    "golem",
    "necrofago",
    "soldado",
    "bandido",
    "monstruo",
    "enemigo",
    "prisionero",
    "momia",
    "gul",
];
const COMPORTAMIENTOS: &[(&str, &str)] = &[
    ("patrulla", "patrulla"),
    ("patrullando", "patrulla"),
    ("guardia", "guardia"),
    ("vigila", "guardia"),
    ("centinela", "guardia"),
    ("persigue", "persigue"),
    ("cazador", "persigue"),
    ("quieto", "quieto"),
    ("estatico", "quieto"),
    ("dormido", "quieto"),
];

/// Minúsculas, sin tildes, y palabras separadas por cualquier cosa que no sea letra o número.
pub fn palabras(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut w = String::new();
    for c in s.chars() {
        let c = match c {
            'á' | 'à' | 'ä' | 'â' | 'Á' | 'À' | 'Ä' | 'Â' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'Ó' | 'Ò' | 'Ö' | 'Ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            c => c.to_ascii_lowercase(),
        };
        if c.is_ascii_alphanumeric() {
            w.push(c);
        } else if !w.is_empty() {
            out.push(std::mem::take(&mut w));
        }
    }
    if !w.is_empty() {
        out.push(w);
    }
    out
}

fn numero(w: Option<&String>) -> Option<i64> {
    w.and_then(|s| s.parse::<i64>().ok())
}

/// Lo que dice el nombre.
fn del_nombre(nombre: &str, j: &mut Juego) {
    let w = palabras(nombre);
    let tiene = |x: &str| w.iter().any(|p| p == x);
    for (k, p) in w.iter().enumerate() {
        match p.as_str() {
            "vida" | "hp" | "salud" => {
                if let Some(n) = numero(w.get(k + 1)) {
                    j.vida = n as f64;
                }
            }
            "llave" | "llaves" => {
                let Some(n) = numero(w.get(k + 1)) else {
                    continue;
                };
                let antes = |xs: &[&str]| {
                    w[..k]
                        .iter()
                        .rev()
                        .take(3)
                        .any(|a| xs.contains(&a.as_str()))
                };
                if antes(&["tomar", "coger", "recoger", "agarrar"]) {
                    j.activa_con_llave = n;
                } else if antes(&["necesita", "requiere", "pide", "con", "abre", "cerrada"]) {
                    j.requiere_llave = n;
                } else if k == 0
                    || (k == 1 && w[0].len() <= 3 && w[0].chars().any(|c| c.is_ascii_digit()))
                {
                    j.llave = n; // «LLAVE 3», «K3 Llave 3»
                } else if j.requiere_llave < 0 && j.llave < 0 {
                    j.requiere_llave = n;
                }
            }
            _ => {}
        }
    }
    if j.comportamiento.is_empty() {
        if let Some((_, c)) = COMPORTAMIENTOS.iter().find(|(x, _)| tiene(x)) {
            j.comportamiento = (*c).to_string();
        }
    }
    if tiene("abierta") || tiene("abierto") {
        j.abierta = true;
    }
    if j.rol.is_empty() {
        let clase = ENEMIGOS.iter().find(|x| tiene(x));
        j.rol = if tiene("jefe") || tiene("boss") {
            "jefe".into()
        } else if j.llave >= 0 {
            "llave".into()
        } else if tiene("cofre") || tiene("baul") {
            "cofre".into()
        } else if tiene("corona")
            || tiene("objetivo")
            || tiene("meta")
            || (tiene("final") && !tiene("pasillo"))
        {
            "objetivo_final".into()
        } else if (tiene("portal") || tiene("salida")) && !tiene("puerta") && !nombre.contains('→')
        {
            "portal".into()
        } else if (tiene("inicio") || tiene("spawn"))
            && (tiene("jugador") || tiene("punto") || w.len() <= 3)
        {
            "inicio".into()
        } else if clase.is_some() && (j.vida >= 0.0 || !j.comportamiento.is_empty() || w.len() <= 4)
        {
            "enemigo".into()
        } else if tiene("puerta") || tiene("porton") || nombre.contains('→') {
            "puerta".into()
        } else {
            String::new()
        };
        if j.clase.is_empty() && (j.rol == "enemigo" || j.rol == "jefe") {
            if let Some(c) = clase {
                j.clase = (*c).to_string();
            }
        }
    }
    if j.apertura.is_empty() && j.rol == "puerta" {
        j.apertura = if j.abierta {
            "abierta".into()
        } else if j.requiere_llave >= 0 {
            "llave".into()
        } else if tiene("secreta")
            || tiene("secreto")
            || tiene("falsa")
            || tiene("palanca")
            || tiene("evento")
        {
            "evento".into()
        } else {
            String::new()
        };
    }
}

/// Lo que dicen el tipo del editor y sus comportamientos.
fn del_editor(ex: &Valor, j: &mut Juego) {
    let tipo = ex.de("oo_tipo").texto().unwrap_or("");
    let datos = ex.de("oo_doc").de("datos");
    if tipo.starts_with("puerta") || tipo.starts_with("trampilla") {
        j.rol = "puerta".into();
        if datos.de("apertura").num().unwrap_or(0.0) >= 45.0 {
            j.abierta = true;
        }
        if datos.de("auto").texto() == Some("si") {
            j.apertura = "auto".into();
        }
    }
    for c in ex.de("comportamientos").lista() {
        match c.de("tipo").texto() {
            Some("puerta") if j.rol.is_empty() => j.rol = "puerta".into(),
            Some("aparicion") => {
                let eq = c.de("equipo").texto().unwrap_or("todos");
                j.rol = if eq == "zombis" {
                    "aparicion_enemigos"
                } else {
                    "inicio"
                }
                .into();
            }
            _ => {}
        }
    }
}

/// `props.juego` (a mano): cada campo que traiga gana.
fn de_props(p: &Valor, j: &mut Juego) {
    let txt = |k: &str| {
        p.de(k)
            .texto()
            .map(str::to_string)
            .filter(|s| !s.is_empty())
    };
    let ent = |k: &str| p.de(k).num().map(|n| n as i64);
    if let Some(v) = txt("rol") {
        j.rol = v;
    }
    if let Some(v) = txt("clase") {
        j.clase = v;
    }
    if let Some(v) = p.de("vida").num() {
        j.vida = v;
    }
    if let Some(v) = txt("comportamiento") {
        j.comportamiento = v;
    }
    if let Some(v) = ent("llave").or(ent("id")) {
        j.llave = v;
    }
    if let Some(v) = ent("requiere_llave") {
        j.requiere_llave = v;
    }
    if let Some(v) = ent("activa_con_llave") {
        j.activa_con_llave = v;
    }
    if let Some(v) = txt("apertura") {
        j.abierta = v == "abierta";
        j.apertura = v;
    }
    if let Valor::Bool(b) = p.de("abierta") {
        j.abierta = *b;
    }
}

/// Datos de juego de un objeto a partir de su nombre visible y sus extras del GLB (JSON). `None` si no parece de juego.
pub fn inferir(nombre: &str, extras: &str) -> Option<Juego> {
    let ex = json::leer(extras.as_bytes()).unwrap_or(Valor::Nulo);
    let mut j = Juego::default();
    del_editor(&ex, &mut j);
    let n = ex
        .de("oo_nombre")
        .texto()
        .or(ex.de("nombre").texto())
        .unwrap_or(nombre);
    del_nombre(n, &mut j);
    if j.rol == "puerta" && j.apertura.is_empty() {
        j.apertura = if j.abierta { "abierta" } else { "tecla" }.into();
    }
    if j.abierta && j.rol == "puerta" {
        j.apertura = "abierta".into();
    }
    de_props(ex.de("juego"), &mut j);
    (!j.rol.is_empty()).then_some(j)
}

/// El bloque en JSON (claves en castellano y con guion bajo, como el resto del manifiesto).
pub fn a_json(j: &Juego, out: &mut String) {
    out.push_str("{\"rol\":");
    json::texto(out, &j.rol);
    out.push_str(",\"clase\":");
    json::texto(out, &j.clase);
    out.push_str(",\"vida\":");
    json::num(out, j.vida);
    out.push_str(",\"comportamiento\":");
    json::texto(out, &j.comportamiento);
    for (k, v) in [
        ("llave", j.llave),
        ("requiere_llave", j.requiere_llave),
        ("activa_con_llave", j.activa_con_llave),
    ] {
        out.push_str(",\"");
        out.push_str(k);
        out.push_str("\":");
        json::num(out, v as f64);
    }
    out.push_str(",\"apertura\":");
    json::texto(out, &j.apertura);
    out.push_str(if j.abierta {
        ",\"abierta\":true}"
    } else {
        ",\"abierta\":false}"
    });
}

/// Objetos que dan luz (braseros, antorchas…): sus materiales emisivos llevan una luz puntual en Unity.
pub fn da_luz(nombre: &str) -> bool {
    palabras(nombre).iter().any(|p| {
        [
            "brasero",
            "braseros",
            "antorcha",
            "antorchas",
            "hoguera",
            "fogata",
            "fuego",
            "vela",
            "velas",
            "farol",
            "farola",
            "lampara",
            "candelabro",
            "chimenea",
            "lumbre",
            "linterna",
            "candil",
        ]
        .contains(&p.as_str())
    })
}

/// Vegetación y adornos que no deben llevar colisión.
pub fn es_vegetacion(nombre: &str) -> bool {
    palabras(nombre).iter().any(|p| {
        [
            "arbol",
            "arboles",
            "planta",
            "plantas",
            "arbusto",
            "arbustos",
            "pasto",
            "hierba",
            "hierbas",
            "flor",
            "flores",
            "cesped",
            "helecho",
            "maleza",
            "hoja",
            "hojas",
            "vegetacion",
            "matorral",
            "seto",
            "enredadera",
            "hongo",
            "hongos",
            "junco",
        ]
        .contains(&p.as_str())
    })
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn de(nombre: &str) -> Juego {
        inferir(nombre, "").unwrap_or_default()
    }

    #[test]
    fn enemigos_del_informe() {
        let j = de("E2 Caballero – patrulla: patio O ↔ E – vida 250");
        assert_eq!(
            (
                j.rol.as_str(),
                j.clase.as_str(),
                j.vida,
                j.comportamiento.as_str()
            ),
            ("enemigo", "caballero", 250.0, "patrulla")
        );
        let j = de("R5 Prisionero zombi (celda 1, se libera al tomar LLAVE 8) – vida 120");
        assert_eq!(
            (j.rol.as_str(), j.vida, j.activa_con_llave, j.requiere_llave),
            ("enemigo", 120.0, 8, -1)
        );
        assert!(j.clase == "prisionero" || j.clase == "zombi");
        let j = de("Liche, el Rey no muerto (jefe) – vida 2000");
        assert_eq!((j.rol.as_str(), j.vida), ("jefe", 2000.0));
    }

    #[test]
    fn llaves_puertas_y_final() {
        let j = de("LLAVE 3");
        assert_eq!((j.rol.as_str(), j.llave), ("llave", 3));
        let j = de("Capilla → Mazmorra (necesita LLAVE 7)");
        assert_eq!(
            (j.rol.as_str(), j.requiere_llave, j.apertura.as_str()),
            ("puerta", 7, "llave")
        );
        let j = de("Balcón → Galería de la Capilla (abierta)");
        assert_eq!(
            (j.rol.as_str(), j.abierta, j.apertura.as_str()),
            ("puerta", true, "abierta")
        );
        let j = de("Pared falsa de la galería secreta → pasadizo");
        assert_eq!((j.rol.as_str(), j.apertura.as_str()), ("puerta", "evento"));
        assert_eq!(
            de("Corona del Rey (activa el portal de salida)").rol,
            "objetivo_final"
        );
        assert_eq!(de("Cofre del patio trasero oeste").rol, "cofre");
        assert_eq!(de("Portal de salida").rol, "portal");
    }

    #[test]
    fn lo_que_no_es_de_juego_no_inventa() {
        assert_eq!(inferir("Muro norte de la capilla", ""), None);
        assert_eq!(inferir("Mesa del Gran Salón", ""), None);
        assert_eq!(inferir("Estandarte con el escudo", ""), None);
        assert_eq!(inferir("", "{\"oo_obj\":true}"), None);
    }

    #[test]
    fn el_editor_y_props_juego_ganan() {
        // puerta del editor: el tipo dice que es puerta aunque el nombre no; datos.apertura ≥ 45 → abierta
        let ex = r#"{"oo_tipo":"puerta","oo_nombre":"Entrada","oo_doc":{"tipo":"puerta","datos":{"apertura":90}}}"#;
        let j = inferir("x", ex).unwrap_or_default();
        assert_eq!(
            (j.rol.as_str(), j.abierta, j.apertura.as_str()),
            ("puerta", true, "abierta")
        );
        let ex = r#"{"oo_tipo":"puerta","oo_doc":{"datos":{"auto":"si"}}}"#;
        assert_eq!(
            inferir("Garaje", ex).map(|j| j.apertura),
            Some("auto".to_string())
        );
        // props.juego manda campo a campo
        let ex =
            r#"{"oo_nombre":"Zombi – vida 120","juego":{"vida":300,"comportamiento":"guardia"}}"#;
        let j = inferir("x", ex).unwrap_or_default();
        assert_eq!(
            (j.rol.as_str(), j.vida, j.comportamiento.as_str()),
            ("enemigo", 300.0, "guardia")
        );
        // zona de aparición del jugador
        let ex = r#"{"comportamientos":[{"tipo":"aparicion","equipo":"todos"}]}"#;
        assert_eq!(
            inferir("Patio", ex).map(|j| j.rol),
            Some("inicio".to_string())
        );
    }

    #[test]
    fn json_para_unity() {
        let mut s = String::new();
        a_json(&de("LLAVE 3"), &mut s);
        let v = json::leer(s.as_bytes());
        assert!(v.is_ok(), "{s}");
        let v = v.unwrap_or(Valor::Nulo);
        assert_eq!(v.de("rol").texto(), Some("llave"));
        assert_eq!(v.de("llave").num(), Some(3.0));
        assert_eq!(v.de("requiere_llave").num(), Some(-1.0));
    }

    #[test]
    fn luces_y_vegetacion() {
        assert!(da_luz("Brasero del patio"));
        assert!(da_luz("Antorcha de pared"));
        assert!(!da_luz("Mesa"));
        assert!(es_vegetacion("Árbol grande"));
        assert!(!es_vegetacion("Muro"));
    }
}
