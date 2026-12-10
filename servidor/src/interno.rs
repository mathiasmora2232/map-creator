//! Rutas internas: el motor de operaciones del mapa (`nucleo::operaciones`) para el servidor Python (el MCP y el asistente). Solo
//! desde la red interna del stack: lo que llega por Cloudflare o por otro proxy (cabeceras cf-connecting-ip o x-forwarded-for) se
//! rechaza. No guardan nada: reciben los documentos del mapa y devuelven qué cambia (lo guarda Python con su historial).

use axum::body::Bytes;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};

/// Tope del cuerpo (un mapa grande entero con sus piezas).
pub const MAX_CUERPO: usize = 64 * 1024 * 1024;

fn de_fuera(cab: &HeaderMap) -> bool {
    cab.contains_key("cf-connecting-ip") || cab.contains_key("x-forwarded-for")
}

fn json(t: String) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], t).into_response()
}

fn prohibido() -> Response {
    (
        StatusCode::FORBIDDEN,
        json(r#"{"error":"Ruta interna.","code":"permission_denied"}"#.to_string()),
    )
        .into_response()
}

/// GET /interno/operaciones: el registro (nombre, familia, descripción, esquema).
pub async fn registro(cab: HeaderMap) -> Response {
    if de_fuera(&cab) {
        return prohibido();
    }
    json(nucleo::operaciones::registro::registro_json())
}

async fn en_hilo(f: fn(&[u8]) -> String, cuerpo: Bytes) -> Response {
    match tokio::task::spawn_blocking(move || f(&cuerpo)).await {
        Ok(t) => json(t),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            json(r#"{"ok":false,"error":"el motor falló"}"#.to_string()),
        )
            .into_response(),
    }
}

/// POST /interno/operaciones/aplicar: aplica las operaciones (todo o nada) y devuelve los cambios.
pub async fn aplicar(cab: HeaderMap, cuerpo: Bytes) -> Response {
    if de_fuera(&cab) {
        return prohibido();
    }
    en_hilo(nucleo::operaciones::aplicar_json, cuerpo).await
}

/// POST /interno/operaciones/calcular: cuentas sueltas (caja, puntos, formas, firma de copias…).
pub async fn calcular(cab: HeaderMap, cuerpo: Bytes) -> Response {
    if de_fuera(&cab) {
        return prohibido();
    }
    en_hilo(nucleo::operaciones::calc::calcular_json, cuerpo).await
}
