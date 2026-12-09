//! Contrato congelado (contrato/openapi.json, el que genera hoy FastAPI): toda ruta que conteste Rust tiene que existir en Python con
//! el mismo método, para que se pueda encender y apagar sin que cambie nada para el navegador.
//! Regenerar el contrato: ver servidor/README.md.

use serde_json::Value;
use servidor::rutas::RUTAS;

fn contrato() -> Result<Value, String> {
    let ruta = concat!(env!("CARGO_MANIFEST_DIR"), "/contrato/openapi.json");
    let texto =
        std::fs::read_to_string(ruta).map_err(|e| format!("no se pudo leer {ruta}: {e}"))?;
    serde_json::from_str(&texto).map_err(|e| format!("{ruta} no es JSON: {e}"))
}

#[test]
fn cada_ruta_de_rust_existe_en_el_contrato() -> Result<(), String> {
    let c = contrato()?;
    let rutas = c
        .get("paths")
        .and_then(Value::as_object)
        .ok_or("el contrato no tiene «paths»")?;
    assert!(
        rutas.len() > 50,
        "el contrato parece incompleto ({} rutas)",
        rutas.len()
    );
    for clave in RUTAS {
        let (metodo, ruta) = clave
            .split_once(' ')
            .ok_or(format!("clave sin método: {clave}"))?;
        let op = rutas.get(ruta).and_then(|r| r.get(metodo.to_lowercase()));
        assert!(
            op.is_some(),
            "«{clave}» contesta Rust pero no está en el contrato de Python"
        );
    }
    Ok(())
}
