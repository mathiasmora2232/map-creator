use std::sync::Arc;

use servidor::app::{enrutador, App, Cuentas};
use servidor::config::Config;
use servidor::proxy;
use servidor::rutas::Estado;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    if let Err(e) = arrancar().await {
        tracing::error!("{e}");
        std::process::exit(1);
    }
}

async fn arrancar() -> Result<(), String> {
    let cfg = Config::desde_entorno()?;
    let base = match &cfg.base {
        // la conexión se abre al primer uso: si la base tarda en arrancar, la puerta de entrada ya reenvía a Python
        Some(url) => Some(
            sqlx::postgres::PgPoolOptions::new()
                .max_connections(5)
                .acquire_timeout(std::time::Duration::from_secs(5))
                .connect_lazy(url)
                .map_err(|e| format!("DATABASE_URL no vale: {e}"))?,
        ),
        None => None,
    };
    let cliente = proxy::cliente().map_err(|e| format!("No se pudo crear el cliente HTTP: {e}"))?;
    let puerto = cfg.puerto;
    tracing::info!(python = %cfg.python, rutas_rust = ?cfg.rutas_rust, sombra = ?cfg.sombra, "puerta de entrada en el puerto {puerto}");
    let app = Arc::new(App {
        cfg,
        cliente,
        estado: Estado { base },
        cuentas: Cuentas::default(),
    });
    let oreja = tokio::net::TcpListener::bind(("0.0.0.0", puerto))
        .await
        .map_err(|e| format!("No se pudo abrir el puerto {puerto}: {e}"))?;
    axum::serve(oreja, enrutador(app))
        .with_graceful_shutdown(apagado())
        .await
        .map_err(|e| format!("El servidor se paró: {e}"))
}

/// Espera Ctrl+C o SIGTERM (lo que manda Docker al parar el contenedor).
async fn apagado() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
    tracing::info!("apagando");
}
