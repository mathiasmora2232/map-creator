//! Rutas que ya sabe contestar Rust. Cada una tiene que dar lo mismo que su versión en Python (lo vigila el modo sombra).

use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use sqlx::PgPool;

/// Rutas que existen en Rust (clave «MÉTODO /ruta»).
pub const RUTAS: &[&str] = &["GET /api/salud"];

/// Lo que ve una ruta de la petición.
pub struct Peticion {
    pub metodo: Method,
    pub ruta: String,
    pub consulta: Option<String>,
    pub cabeceras: HeaderMap,
}

/// Lo compartido entre peticiones.
#[derive(Clone, Default)]
pub struct Estado {
    pub base: Option<PgPool>,
}

pub fn existe(clave: &str) -> bool {
    RUTAS.contains(&clave)
}

/// Contesta la ruta si existe en Rust.
pub async fn contestar(clave: &str, _p: &Peticion, e: &Estado) -> Option<Response> {
    match clave {
        "GET /api/salud" => Some(salud(e).await),
        _ => None,
    }
}

fn error(estado: StatusCode, texto: &str, codigo: &str) -> Response {
    (estado, Json(json!({"error": texto, "code": codigo}))).into_response()
}

/// Igual que `salud` en api/app/main.py: comprueba la base con `SELECT 1`.
async fn salud(e: &Estado) -> Response {
    let Some(base) = &e.base else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Sin base de datos.",
            "unavailable",
        );
    };
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(base)
        .await
    {
        Ok(_) => Json(json!({"ok": true})).into_response(),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            "La base de datos no responde.",
            "unavailable",
        ),
    }
}
