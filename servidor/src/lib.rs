//! Puerta de entrada en Rust de Map Creator (fase 0 de docs/PLAN_RUST.md).
//!
//! Se pone delante del servidor Python. Cada petición:
//! - si su ruta ya está pasada a Rust y encendida (`OO_RUTAS_RUST`), la contesta Rust;
//! - si no, la reenvía a Python tal cual (cuerpo en streaming, cookies, redirecciones sin seguir);
//! - si además está en modo sombra (`OO_SOMBRA`, solo GET), Rust la contesta aparte, compara su respuesta con la de Python
//!   y apunta las diferencias, pero la persona recibe siempre la de Python.

pub mod app;
pub mod comparar;
pub mod config;
pub mod proxy;
pub mod rutas;
