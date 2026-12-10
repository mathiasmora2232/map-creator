//! La puerta de entrada: decide quién contesta cada petición.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use axum::extract::DefaultBodyLimit;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::json;

use crate::comparar::{comparar, Lado};
use crate::config::Config;
use crate::proxy::{self, Reenvio};
use crate::rutas::{self, Estado, Peticion};

/// Cuántas diferencias recientes se guardan para verlas en /_rust/salud.
const ULTIMAS: usize = 20;

/// Cuentas del modo sombra.
#[derive(Default)]
pub struct Cuentas {
    pub comparadas: AtomicU64,
    pub diferentes: AtomicU64,
    pub ultimas: Mutex<Vec<String>>,
}

/// Todo lo que comparten las peticiones.
pub struct App {
    pub cfg: Config,
    pub cliente: reqwest::Client,
    pub estado: Estado,
    pub cuentas: Cuentas,
}

/// Arma el enrutador. `/_rust/salud` y `/interno/operaciones…` son de Rust; lo demás pasa por `entrada`.
pub fn enrutador(app: Arc<App>) -> Router {
    Router::new()
        .route("/_rust/salud", get(salud_rust))
        .route("/interno/operaciones", get(crate::interno::registro))
        .route(
            "/interno/operaciones/aplicar",
            post(crate::interno::aplicar).layer(DefaultBodyLimit::max(crate::interno::MAX_CUERPO)),
        )
        .route(
            "/interno/operaciones/calcular",
            post(crate::interno::calcular).layer(DefaultBodyLimit::max(crate::interno::MAX_CUERPO)),
        )
        .fallback(entrada)
        .with_state(app)
}

/// Estado de la puerta de entrada. Desde fuera (detrás de Cloudflare) solo dice que está viva.
async fn salud_rust(State(app): State<Arc<App>>, cab: HeaderMap) -> Response {
    if cab.contains_key("cf-connecting-ip") {
        return Json(json!({"ok": true})).into_response();
    }
    let ultimas = app
        .cuentas
        .ultimas
        .lock()
        .map(|u| u.clone())
        .unwrap_or_default();
    Json(json!({
        "ok": true,
        "version": env!("CARGO_PKG_VERSION"),
        "rutas_rust": app.cfg.rutas_rust,
        "sombra": app.cfg.sombra,
        "comparadas": app.cuentas.comparadas.load(Ordering::Relaxed),
        "diferentes": app.cuentas.diferentes.load(Ordering::Relaxed),
        "ultimas_diferencias": ultimas,
    }))
    .into_response()
}

fn caido() -> Response {
    (StatusCode::BAD_GATEWAY, Json(json!({"error": "El servidor no responde. Prueba en un momento.", "code": "unavailable"})))
        .into_response()
}

async fn entrada(State(app): State<Arc<App>>, req: Request) -> Response {
    let (partes, cuerpo) = req.into_parts();
    let clave = format!("{} {}", partes.method, partes.uri.path());
    let pet = Peticion {
        metodo: partes.method.clone(),
        ruta: partes.uri.path().to_string(),
        consulta: partes.uri.query().map(str::to_string),
        cabeceras: partes.headers.clone(),
    };

    // 1. Ruta ya pasada a Rust y encendida: contesta Rust.
    if app.cfg.rutas_rust.contains(&clave) {
        if let Some(r) = rutas::contestar(&clave, &pet, &app.estado).await {
            return r;
        }
    }

    // 2. Lo demás va a Python. En modo sombra se guarda su respuesta para compararla.
    let sombra = partes.method == axum::http::Method::GET
        && app.cfg.sombra.contains(&clave)
        && rutas::existe(&clave);
    match proxy::reenviar(
        &app.cliente,
        &app.cfg.python,
        &partes,
        cuerpo,
        sombra,
        app.cfg.max_sombra,
    )
    .await
    {
        Ok(Reenvio::Directa(r)) => r,
        Ok(Reenvio::Copiada {
            estado,
            cabeceras,
            cuerpo,
        }) => {
            let (app2, cuerpo2) = (app.clone(), cuerpo.clone());
            let tipo = cabeceras
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            tokio::spawn(async move {
                sombrear(app2, clave, pet, estado.as_u16(), tipo, cuerpo2).await
            });
            proxy::desde_copia(estado, cabeceras, cuerpo)
        }
        Err(e) => {
            tracing::warn!(error = %e, ruta = %partes.uri.path(), "Python no responde");
            caido()
        }
    }
}

/// Contesta en Rust la misma petición y la compara con lo que dijo Python. Nunca cambia lo que recibe la persona.
async fn sombrear(
    app: Arc<App>,
    clave: String,
    pet: Peticion,
    estado: u16,
    tipo: String,
    cuerpo: bytes::Bytes,
) {
    let Some(r) = rutas::contestar(&clave, &pet, &app.estado).await else {
        return;
    };
    let estado_rust = r.status().as_u16();
    let tipo_rust = r
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let cuerpo_rust = match axum::body::to_bytes(r.into_body(), app.cfg.max_sombra).await {
        Ok(b) => b,
        Err(_) => return,
    };
    let dif = comparar(
        &Lado {
            estado,
            tipo: &tipo,
            cuerpo: &cuerpo,
        },
        &Lado {
            estado: estado_rust,
            tipo: &tipo_rust,
            cuerpo: &cuerpo_rust,
        },
    );
    app.cuentas.comparadas.fetch_add(1, Ordering::Relaxed);
    if dif.is_empty() {
        return;
    }
    app.cuentas.diferentes.fetch_add(1, Ordering::Relaxed);
    tracing::warn!(ruta = %clave, diferencias = ?dif, "modo sombra: Rust no da lo mismo que Python");
    if let Ok(mut u) = app.cuentas.ultimas.lock() {
        u.push(format!("{clave}: {}", dif.join("; ")));
        let sobran = u.len().saturating_sub(ULTIMAS);
        u.drain(..sobran);
    }
}
