//! Pruebas de la puerta de entrada contra un «Python» falso: reenvío fiel, rutas de Rust y modo sombra.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get};
use axum::{Json, Router};
use serde_json::{json, Value};
use servidor::app::{enrutador, App, Cuentas};
use servidor::config::Config;
use servidor::proxy;
use servidor::rutas::Estado;

/// El «Python» falso: cuenta las peticiones y contesta según la ruta.
#[derive(Default)]
struct Falso {
    peticiones: AtomicU64,
    /// Cómo contesta /api/salud: 0 = igual que Rust sin base (503), 1 = distinto (200 {"ok": true}).
    salud: AtomicU64,
}

async fn eco(State(f): State<Arc<Falso>>, req: Request) -> Response {
    f.peticiones.fetch_add(1, Ordering::Relaxed);
    let (p, cuerpo) = req.into_parts();
    let cuerpo = axum::body::to_bytes(cuerpo, 64 * 1024 * 1024)
        .await
        .unwrap_or_default();
    let mut r = Json(json!({
        "metodo": p.method.as_str(),
        "ruta": p.uri.path(),
        "consulta": p.uri.query(),
        "bytes": cuerpo.len(),
        "prueba": p.headers.get("x-prueba").and_then(|v| v.to_str().ok()),
        "galleta": p.headers.get(header::COOKIE).and_then(|v| v.to_str().ok()),
        "conexion": p.headers.get(header::CONNECTION).is_some(),
    }))
    .into_response();
    r.headers_mut().append(
        header::SET_COOKIE,
        "a=1; Path=/"
            .parse()
            .unwrap_or(header::HeaderValue::from_static("a=1")),
    );
    r.headers_mut().append(
        header::SET_COOKIE,
        "b=2; Path=/"
            .parse()
            .unwrap_or(header::HeaderValue::from_static("b=2")),
    );
    r
}

async fn salud(State(f): State<Arc<Falso>>) -> Response {
    f.peticiones.fetch_add(1, Ordering::Relaxed);
    if f.salud.load(Ordering::Relaxed) == 0 {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"error": "Sin base de datos.", "code": "unavailable"})),
        )
            .into_response()
    } else {
        Json(json!({"ok": true})).into_response()
    }
}

async fn escuchar(r: Router) -> SocketAddr {
    let oreja = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .unwrap_or_else(|e| panic!("puerto: {e}"));
    let dir = oreja
        .local_addr()
        .unwrap_or_else(|e| panic!("dirección: {e}"));
    tokio::spawn(async move { axum::serve(oreja, r).await });
    dir
}

/// Levanta el «Python» falso y la puerta de entrada delante. Devuelve (dirección de la puerta, falso, app).
async fn montar(
    rutas_rust: &[&str],
    sombra: &[&str],
    python: Option<String>,
) -> (String, Arc<Falso>, Arc<App>) {
    let falso = Arc::new(Falso::default());
    let py = escuchar(
        Router::new()
            .route("/api/salud", get(salud))
            .route(
                "/redirige",
                get(|| async {
                    (StatusCode::FOUND, [(header::LOCATION, "/otra")]).into_response()
                }),
            )
            .fallback(any(eco))
            .with_state(falso.clone()),
    )
    .await;
    let cfg = Config {
        puerto: 0,
        python: python.unwrap_or_else(|| format!("http://{py}")),
        rutas_rust: rutas_rust.iter().map(|x| x.to_string()).collect(),
        sombra: sombra.iter().map(|x| x.to_string()).collect(),
        base: None,
        max_sombra: 1024 * 1024,
    };
    let cliente = proxy::cliente().unwrap_or_else(|e| panic!("cliente: {e}"));
    let app = Arc::new(App {
        cfg,
        cliente,
        estado: Estado { base: None },
        cuentas: Cuentas::default(),
    });
    let puerta = escuchar(enrutador(app.clone())).await;
    (format!("http://{puerta}"), falso, app)
}

fn navegador() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap_or_else(|e| panic!("cliente: {e}"))
}

#[tokio::test]
async fn reenvia_metodo_ruta_consulta_cabeceras_cuerpo_y_galletas() {
    let (puerta, falso, _) = montar(&[], &[], None).await;
    let cuerpo = Bytes::from(vec![7u8; 5 * 1024 * 1024]);
    let r = navegador()
        .put(format!("{puerta}/api/documentos/x?y=1&z=dos"))
        .header("x-prueba", "hola")
        .header(header::COOKIE, "sesion=abc")
        .body(cuerpo)
        .send()
        .await
        .unwrap_or_else(|e| panic!("petición: {e}"));
    assert_eq!(r.status(), 200);
    let galletas: Vec<_> = r
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .map(str::to_string)
        .collect();
    assert_eq!(
        galletas,
        vec!["a=1; Path=/", "b=2; Path=/"],
        "las dos galletas llegan por separado"
    );
    let j: Value = r.json().await.unwrap_or_default();
    assert_eq!(j["metodo"], "PUT");
    assert_eq!(j["ruta"], "/api/documentos/x");
    assert_eq!(j["consulta"], "y=1&z=dos");
    assert_eq!(j["bytes"], 5 * 1024 * 1024, "el cuerpo grande llega entero");
    assert_eq!(j["prueba"], "hola");
    assert_eq!(j["galleta"], "sesion=abc");
    assert_eq!(falso.peticiones.load(Ordering::Relaxed), 1);
}

#[tokio::test]
async fn no_sigue_redirecciones() {
    let (puerta, _, _) = montar(&[], &[], None).await;
    let r = navegador()
        .get(format!("{puerta}/redirige"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(r.status(), 302);
    assert_eq!(
        r.headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/otra")
    );
}

#[tokio::test]
async fn python_caido_da_502_con_error_claro() {
    let (puerta, _, _) = montar(&[], &[], Some("http://127.0.0.1:9".into())).await;
    let r = navegador()
        .get(format!("{puerta}/api/proyectos"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(r.status(), 502);
    let j: Value = r.json().await.unwrap_or_default();
    assert_eq!(j["code"], "unavailable");
}

#[tokio::test]
async fn ruta_encendida_la_contesta_rust_sin_tocar_python() {
    let (puerta, falso, _) = montar(&["GET /api/salud"], &[], None).await;
    let r = navegador()
        .get(format!("{puerta}/api/salud"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(r.status(), 503, "sin base, Rust dice que no está lista");
    assert_eq!(
        falso.peticiones.load(Ordering::Relaxed),
        0,
        "Python no se enteró"
    );
}

async fn esperar_comparadas(app: &App, n: u64) {
    for _ in 0..100 {
        if app.cuentas.comparadas.load(Ordering::Relaxed) >= n {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("el modo sombra no comparó");
}

#[tokio::test]
async fn sombra_compara_pero_contesta_python() {
    let (puerta, falso, app) = montar(&[], &["GET /api/salud"], None).await;
    // iguales: ninguna diferencia
    let r = navegador()
        .get(format!("{puerta}/api/salud"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(r.status(), 503);
    esperar_comparadas(&app, 1).await;
    assert_eq!(app.cuentas.diferentes.load(Ordering::Relaxed), 0);
    // Python contesta otra cosa: la persona recibe lo de Python y queda apuntada la diferencia
    falso.salud.store(1, Ordering::Relaxed);
    let r = navegador()
        .get(format!("{puerta}/api/salud"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(r.status(), 200);
    let j: Value = r.json().await.unwrap_or_default();
    assert_eq!(j, json!({"ok": true}), "contesta Python");
    esperar_comparadas(&app, 2).await;
    assert_eq!(app.cuentas.diferentes.load(Ordering::Relaxed), 1);
    let s: Value = navegador()
        .get(format!("{puerta}/_rust/salud"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"))
        .json()
        .await
        .unwrap_or_default();
    let ultima = s["ultimas_diferencias"][0].as_str().unwrap_or("");
    assert!(ultima.contains("estado: Python 200 · Rust 503"), "{s}");
}

#[tokio::test]
async fn salud_de_rust_desde_fuera_no_cuenta_detalles() {
    let (puerta, _, _) = montar(&[], &[], None).await;
    let mut cab = HeaderMap::new();
    cab.insert(
        "cf-connecting-ip",
        header::HeaderValue::from_static("1.2.3.4"),
    );
    let j: Value = navegador()
        .get(format!("{puerta}/_rust/salud"))
        .headers(cab)
        .send()
        .await
        .unwrap_or_else(|e| panic!("{e}"))
        .json()
        .await
        .unwrap_or_default();
    assert_eq!(j, json!({"ok": true}));
}

#[tokio::test]
async fn motor_de_operaciones_interno_y_cerrado_desde_fuera() {
    let (puerta, falso, _) = montar(&[], &[], None).await;
    let c = navegador();
    let r = c
        .get(format!("{puerta}/interno/operaciones"))
        .send()
        .await
        .unwrap_or_else(|e| panic!("petición: {e}"));
    assert_eq!(r.status(), StatusCode::OK);
    let reg: Value = r.json().await.unwrap_or_else(|e| panic!("json: {e}"));
    assert!(reg
        .as_array()
        .is_some_and(|l| l.iter().any(|o| o["nombre"] == "escalar")));
    let cuerpo = r#"{"objetos":[{"id":"a","tipo":"objeto:caja","datos":{"x":0,"sx":2,"sy":1,"sz":1}}],"operaciones":[{"op":"mover","ids":["a"],"dx":1}]}"#;
    let r: Value = c
        .post(format!("{puerta}/interno/operaciones/aplicar"))
        .body(cuerpo)
        .send()
        .await
        .unwrap_or_else(|e| panic!("petición: {e}"))
        .json()
        .await
        .unwrap_or_else(|e| panic!("json: {e}"));
    assert_eq!(r["ok"], true);
    assert_eq!(r["objetos"][0]["despues"]["datos"]["x"], 1);
    // lo que llega por Cloudflare no entra, y nada de esto pasa por Python
    let r = c
        .post(format!("{puerta}/interno/operaciones/aplicar"))
        .header("cf-connecting-ip", "1.2.3.4")
        .body(cuerpo)
        .send()
        .await
        .unwrap_or_else(|e| panic!("petición: {e}"));
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
    assert_eq!(falso.peticiones.load(Ordering::Relaxed), 0);
}
