//! Valores de la versión en TypeScript que tenía el editor antes de pasar estas cuentas al motor (nucleo/pruebas/paridad_firma.mjs).
//! Si cambian, las copias de pieza ya selladas en los mapas pasarían a verse «con cambios locales»: no los toques sin migrar.

/// `firma` de la pieza de ejemplo de `piezas::pruebas` colocada en el origen.
pub const FIRMA_PIEZA_EJEMPLO: &str = "1pmbihu.2";
/// `firma` de la segunda pieza (textos con tildes y comillas, giros negativos, polígonos, ids internos) en (12.5, 0.3, −4.25), 33°.
pub const FIRMA_PIEZA_EJEMPLO2: &str = "anxgjm.3";
