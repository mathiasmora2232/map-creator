//! Reenvío de una petición al servidor Python, sin tocar el cuerpo ni las cabeceras que importan.

use axum::body::Body;
use axum::http::{request::Parts, HeaderMap, HeaderName, Response, StatusCode};
use bytes::Bytes;
use futures_util::TryStreamExt;

/// Cabeceras que solo valen para un salto de la conexión: no se reenvían.
const DE_UN_SALTO: [&str; 8] = [
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

fn de_un_salto(n: &HeaderName) -> bool {
    DE_UN_SALTO.contains(&n.as_str())
}

fn limpiar(origen: &HeaderMap) -> HeaderMap {
    let mut h = HeaderMap::with_capacity(origen.len());
    for (k, v) in origen {
        if !de_un_salto(k) {
            h.append(k.clone(), v.clone());
        }
    }
    h
}

/// Lo que contestó Python.
pub enum Reenvio {
    /// La respuesta tal cual, en streaming (lo normal).
    Directa(Response<Body>),
    /// La respuesta entera en memoria, para poder compararla en modo sombra.
    Copiada {
        estado: StatusCode,
        cabeceras: HeaderMap,
        cuerpo: Bytes,
    },
}

/// Cliente HTTP para hablar con Python: sin seguir redirecciones (las sigue el navegador) ni descomprimir nada.
pub fn cliente() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(5))
        .pool_idle_timeout(std::time::Duration::from_secs(60))
        .build()
}

/// Reenvía la petición. Con `copiar`, guarda la respuesta en memoria si cabe en `max` bytes (si no, la deja en streaming).
pub async fn reenviar(
    cliente: &reqwest::Client,
    python: &str,
    partes: &Parts,
    cuerpo: Body,
    copiar: bool,
    max: usize,
) -> Result<Reenvio, reqwest::Error> {
    let destino = partes
        .uri
        .path_and_query()
        .map(|x| x.as_str())
        .unwrap_or("/");
    let cuerpo = reqwest::Body::wrap_stream(cuerpo.into_data_stream());
    let r = cliente
        .request(partes.method.clone(), format!("{python}{destino}"))
        .headers(limpiar(&partes.headers))
        .body(cuerpo)
        .send()
        .await?;
    let estado = r.status();
    let cabeceras = limpiar(r.headers());
    let cabe = r.content_length().is_some_and(|n| n as usize <= max);
    if copiar && cabe {
        let cuerpo = r.bytes().await?;
        return Ok(Reenvio::Copiada {
            estado,
            cabeceras,
            cuerpo,
        });
    }
    let flujo = r.bytes_stream().map_err(std::io::Error::other);
    let mut resp = Response::new(Body::from_stream(flujo));
    *resp.status_mut() = estado;
    *resp.headers_mut() = cabeceras;
    Ok(Reenvio::Directa(resp))
}

/// Arma la respuesta para la persona a partir de una copia.
pub fn desde_copia(estado: StatusCode, cabeceras: HeaderMap, cuerpo: Bytes) -> Response<Body> {
    let mut resp = Response::new(Body::from(cuerpo));
    *resp.status_mut() = estado;
    *resp.headers_mut() = cabeceras;
    resp
}
