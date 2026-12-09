# servidor (Rust)

Puerta de entrada de Map Creator, la fase 0 de [docs/PLAN_RUST.md](../docs/PLAN_RUST.md). Se pone delante del servidor Python:
contesta las rutas ya pasadas a Rust y reenvía el resto.

| Variable | Qué es |
|---|---|
| `OO_PUERTO` | puerto (por defecto 8080) |
| `OO_PYTHON_URL` | servidor Python (por defecto `http://127.0.0.1:8000`) |
| `OO_RUTAS_RUST` | rutas que contesta Rust, p. ej. `GET /api/salud` (vacío = todo a Python) |
| `OO_SOMBRA` | rutas GET en modo sombra: contesta Python y Rust se compara aparte |
| `DATABASE_URL` | la misma base que Python |

`/_rust/salud` muestra las rutas encendidas y las diferencias del modo sombra (desde Cloudflare solo dice «ok»).

## Reglas

- `cargo fmt`, `cargo clippy --all-targets -- -D warnings` y `cargo test` sin avisos (lo comprueba `.github/workflows/rust.yml`).
- Sin `unwrap()` ni `expect()` fuera de las pruebas (`[lints.clippy]` en `Cargo.toml`).
- Toda ruta de Rust tiene que estar en el contrato congelado (`contrato/openapi.json`, prueba `tests/contrato.rs`).

## Compilar y probar sin Rust instalado

```sh
podman run --rm -v $PWD/servidor:/w -v cargo-registro:/usr/local/cargo/registry -w /w docker.io/library/rust:1-alpine \
  sh -c 'apk add -q musl-dev; rustup component add clippy rustfmt; cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test'
```

Las pruebas de Python también se pasan a través de la puerta: arranca la imagen (`servidor/Dockerfile`) con
`OO_PYTHON_URL` apuntando al Python de prueba y corre `api/pruebas/*.py` contra el puerto de la puerta.

## Regenerar el contrato

Cuando cambien las rutas de Python:

```sh
docker compose exec app python -c "import json; from app.main import app; print(json.dumps(app.openapi(), ensure_ascii=False, indent=1, sort_keys=True))" > servidor/contrato/openapi.json
```

## Encenderla (no está activa todavía)

En `docker-compose.yml` está el servicio `puerta` con el perfil `rust`: no arranca si no se pide (`--profile rust`). Para que reciba el
tráfico, el túnel de Cloudflare tiene que apuntar a la puerta (puerto 8080) en vez de a la app (8000). Ese cambio es aparte y se decide
con el dueño. Volver atrás es apuntar otra vez a 8000.
