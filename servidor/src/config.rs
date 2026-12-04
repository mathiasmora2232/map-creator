//! Configuración desde variables de entorno.

/// Lo que necesita la puerta de entrada para arrancar.
#[derive(Clone, Debug)]
pub struct Config {
    /// Puerto donde escucha (OO_PUERTO, por defecto 8080).
    pub puerto: u16,
    /// Dirección del servidor Python (OO_PYTHON_URL, por defecto http://127.0.0.1:8000).
    pub python: String,
    /// Rutas que contesta Rust, como «GET /api/salud», separadas por comas (OO_RUTAS_RUST).
    pub rutas_rust: Vec<String>,
    /// Rutas GET en modo sombra: se comparan pero contesta Python (OO_SOMBRA).
    pub sombra: Vec<String>,
    /// Base de datos (DATABASE_URL). Sin ella, las rutas que la usan contestan 503.
    pub base: Option<String>,
    /// Bytes como mucho que se guardan de una respuesta para compararla (OO_SOMBRA_MAX, por defecto 1 MB).
    pub max_sombra: usize,
}

fn lista(texto: &str) -> Vec<String> {
    texto
        .split(',')
        .map(|x| x.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|x| !x.is_empty())
        .collect()
}

impl Config {
    /// Lee la configuración del entorno. Devuelve un error claro si algún valor no vale.
    pub fn desde_entorno() -> Result<Config, String> {
        let var = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
        let puerto = match var("OO_PUERTO") {
            Some(p) => p
                .trim()
                .parse::<u16>()
                .map_err(|_| format!("OO_PUERTO no es un puerto: «{p}»"))?,
            None => 8080,
        };
        let max_sombra = match var("OO_SOMBRA_MAX") {
            Some(m) => m
                .trim()
                .parse::<usize>()
                .map_err(|_| format!("OO_SOMBRA_MAX no es un número: «{m}»"))?,
            None => 1024 * 1024,
        };
        let python = var("OO_PYTHON_URL").unwrap_or_else(|| "http://127.0.0.1:8000".into());
        if !python.starts_with("http://") && !python.starts_with("https://") {
            return Err(format!(
                "OO_PYTHON_URL tiene que empezar por http:// o https:// («{python}»)"
            ));
        }
        Ok(Config {
            puerto,
            python: python.trim_end_matches('/').to_string(),
            rutas_rust: lista(&var("OO_RUTAS_RUST").unwrap_or_default()),
            sombra: lista(&var("OO_SOMBRA").unwrap_or_default()),
            base: var("DATABASE_URL"),
            max_sombra,
        })
    }
}

#[cfg(test)]
mod pruebas {
    use super::lista;

    #[test]
    fn lista_limpia_espacios_y_vacios() {
        assert_eq!(
            lista(" GET  /api/salud , ,POST /x"),
            vec!["GET /api/salud", "POST /x"]
        );
        assert!(lista("").is_empty());
    }
}
