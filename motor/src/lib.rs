//! Motor de Map Creator: lo que en el editor es cálculo puro y pesa con mapas grandes, en Rust → WebAssembly.
//!
//! Interfaz C mínima (sin wasm-bindgen): el editor (`editor/src/nucleo/motor.ts`) reserva memoria con `reservar`, copia los
//! bytes, llama a la función y libera con `liberar`. Si el .wasm no carga, el editor usa su versión en TypeScript.
//!
//! - CRC-32 para el ZIP de las exportaciones a Unity y Godot.
//! - Escritor de GLB (`glb.rs`): de un paquete con la escena ya recorrida al archivo .glb.
//! - Terreno procedural (`procedural.rs`): relieve, erosión, zonas y vegetación.
//! - Texturas que se repiten sin costura (`textura.rs`): grano y relieve del suelo, ondas del agua y materiales de suelo con color,
//!   normales y rugosidad (tierra, pasto, roca, adoquín, madera, arena, grava, nieve y losas).
//! - Exportar a FBX, OBJ y .unitypackage (`convertir`): el código está en `nucleo/`, compartido con el servidor.
//! - Revisor de la construcción (`revisar`, `nucleo::revisor`): huecos, bordes con caída sin baranda, cosas flotando o atravesadas.
//! - Personajes (`personaje`, `nucleo::personaje`): de sus parámetros (JSON) a un GLB con piel, esqueleto y animaciones.

pub mod glb;
pub mod procedural;
pub mod textura;

pub use nucleo::crc32;

/// Versión de la interfaz: el editor comprueba que coincide antes de usar el motor.
pub const VERSION: u32 = 12;

#[no_mangle]
pub extern "C" fn version() -> u32 {
    VERSION
}

/// Reserva `n` bytes en la memoria del módulo y devuelve el puntero (lo libera `liberar` con el mismo `n`).
#[no_mangle]
pub extern "C" fn reservar(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    core::mem::forget(v);
    p
}

/// Libera lo reservado con `reservar(n)`.
///
/// # Safety
/// `p` tiene que venir de `reservar(n)` con el mismo `n` y no usarse después.
#[no_mangle]
pub unsafe extern "C" fn liberar(p: *mut u8, n: usize) {
    drop(Vec::from_raw_parts(p, 0, n.max(1)));
}

/// CRC-32 (el de ZIP y PNG) de `n` bytes en `p`.
///
/// # Safety
/// `p..p+n` tiene que ser memoria válida del módulo (reservada con `reservar`).
#[no_mangle]
pub unsafe extern "C" fn crc32_bytes(p: *const u8, n: usize) -> u32 {
    if n == 0 {
        return 0;
    }
    crc32(core::slice::from_raw_parts(p, n))
}

/// Último GLB creado (lo lee el editor con `glb_ptr`/`glb_len` y lo suelta con `glb_soltar`).
static mut ULTIMO_GLB: Vec<u8> = Vec::new();

/// Crea un GLB a partir de un paquete «OOGB» (ver `glb.rs`). Devuelve 0 si fue bien o el código de `glb::Fallo`.
///
/// # Safety
/// `p..p+n` tiene que ser memoria válida del módulo (reservada con `reservar`).
#[no_mangle]
pub unsafe extern "C" fn glb_crear(p: *const u8, n: usize) -> u32 {
    let paquete = core::slice::from_raw_parts(p, n);
    match glb::crear(paquete) {
        Ok(v) => {
            *core::ptr::addr_of_mut!(ULTIMO_GLB) = v;
            0
        }
        Err(e) => e as u32,
    }
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn glb_ptr() -> *const u8 {
    (*core::ptr::addr_of!(ULTIMO_GLB)).as_ptr()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn glb_len() -> usize {
    (*core::ptr::addr_of!(ULTIMO_GLB)).len()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn glb_soltar() {
    *core::ptr::addr_of_mut!(ULTIMO_GLB) = Vec::new();
}

/// Último terreno generado (alturas, zonas y plantas); lo leen `terreno_*` y lo suelta `terreno_soltar`.
static mut ULTIMO_TERRENO: Option<procedural::Resultado> = None;

/// Genera un terreno. `params`: 18 f64 (ver `procedural::parametros_de`); `mascara`: nx·nz bytes, 1 = protegido.
/// Devuelve 0 si fue bien, 1 si los parámetros no valen, 2 si la máscara no mide nx·nz.
///
/// # Safety
/// Los punteros tienen que ser memoria válida del módulo (reservada con `reservar`).
#[no_mangle]
pub unsafe extern "C" fn terreno_generar(
    params: *const f64,
    n_params: usize,
    mascara: *const u8,
    n_mascara: usize,
) -> u32 {
    let v = core::slice::from_raw_parts(params, n_params);
    let Some(p) = procedural::parametros_de(v) else {
        return 1;
    };
    if n_mascara != p.nx * p.nz {
        return 2;
    }
    let m: Vec<bool> = core::slice::from_raw_parts(mascara, n_mascara)
        .iter()
        .map(|&b| b != 0)
        .collect();
    *core::ptr::addr_of_mut!(ULTIMO_TERRENO) = Some(procedural::generar(&p, &m));
    0
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
unsafe fn terreno() -> Option<&'static procedural::Resultado> {
    (*core::ptr::addr_of!(ULTIMO_TERRENO)).as_ref()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn terreno_alturas() -> *const f32 {
    terreno().map_or(core::ptr::null(), |t| t.alturas.as_ptr())
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn terreno_zonas() -> *const u8 {
    terreno().map_or(core::ptr::null(), |t| t.zonas.as_ptr())
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn terreno_plantas() -> *const f32 {
    terreno().map_or(core::ptr::null(), |t| t.plantas.as_ptr())
}

/// Número de plantas (cada una son 3 f32: x, z, tipo).
///
/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn terreno_n_plantas() -> usize {
    terreno().map_or(0, |t| t.plantas.len() / 3)
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn terreno_soltar() {
    *core::ptr::addr_of_mut!(ULTIMO_TERRENO) = None;
}

static mut ULTIMA_TEXTURA: Option<textura::Texturas> = None;

/// Genera una textura (tipo 0 = suelo, 1 = agua) de `tam` píxeles (potencia de dos entre 16 y 2048). Devuelve el tamaño real.
///
/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn textura_generar(tam: usize, semilla: u32, tipo: u32) -> usize {
    let t = textura::generar(
        tam,
        semilla as u64,
        if tipo == 1 {
            textura::Tipo::Agua
        } else {
            textura::Tipo::Suelo
        },
    );
    let lado = ((t.color.len() / 4) as f64).sqrt() as usize;
    *core::ptr::addr_of_mut!(ULTIMA_TEXTURA) = Some(t);
    lado
}

/// Genera la textura de un material (`tipo`: 2 tierra, 3 césped, 4 roca, 5 adoquín, 6 madera, 7 arena, 8 grava, 9 nieve,
/// 10 losas, 11 ladrillo, 12 bloque, 13 enlucido, 14 hormigón, 15 tejas, 16 chapa, 17 metal cepillado, 18 tela, 19 veta de mueble) con el tono `rgb` (0xRRGGBB): color con la rugosidad en el alfa y normales. Devuelve el tamaño real, o 0 si el tipo no existe.
///
/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn textura_material(tam: usize, semilla: u32, tipo: u32, rgb: u32) -> usize {
    let Some(m) = textura::Material::de(tipo) else {
        return 0;
    };
    let t = textura::generar_material(tam, semilla as u64, m, rgb);
    let lado = ((t.color.len() / 4) as f64).sqrt() as usize;
    *core::ptr::addr_of_mut!(ULTIMA_TEXTURA) = Some(t);
    lado
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn textura_color() -> *const u8 {
    (*core::ptr::addr_of!(ULTIMA_TEXTURA))
        .as_ref()
        .map_or(core::ptr::null(), |t| t.color.as_ptr())
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn textura_normal() -> *const u8 {
    (*core::ptr::addr_of!(ULTIMA_TEXTURA))
        .as_ref()
        .map_or(core::ptr::null(), |t| t.normal.as_ptr())
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn textura_soltar() {
    *core::ptr::addr_of_mut!(ULTIMA_TEXTURA) = None;
}

/// Último archivo convertido (lo leen `convertido_ptr`/`convertido_len` y lo suelta `convertido_soltar`).
static mut ULTIMO_CONVERTIDO: Vec<u8> = Vec::new();

/// Formatos de `convertir`.
pub const FORMATO_FBX: u32 = 1;
pub const FORMATO_OBJ: u32 = 2;
pub const FORMATO_UNITYPACKAGE: u32 = 3;

/// Convierte un GLB (`p..p+n`) a otro formato. `nombre..nombre+nn`: nombre del mapa en UTF-8 (archivos, carpeta y prefab);
/// `banderas`: bit 0 = colisiones de malla en Unity.
/// Devuelve 0 si fue bien; 1 formato desconocido; 2 no es GLB; 3 GLB cortado; 4 JSON roto; 5 índice fuera de rango; 6 demasiado grande.
fn convertir_seguro(formato: u32, glb: &[u8], nombre: &str, banderas: u32) -> Result<Vec<u8>, u32> {
    use nucleo::{gltf::ErrorGlb, Formato};
    let f = match formato {
        FORMATO_FBX => Formato::Fbx,
        FORMATO_OBJ => Formato::Obj,
        FORMATO_UNITYPACKAGE => Formato::UnityPackage,
        _ => return Err(1),
    };
    nucleo::convertir(f, glb, nombre, banderas & 1 == 1).map_err(|e| match e {
        ErrorGlb::NoEsGlb => 2,
        ErrorGlb::Cortado => 3,
        ErrorGlb::Json(_) => 4,
        ErrorGlb::Indice(_) => 5,
        ErrorGlb::Enorme => 6,
    })
}

/// # Safety
/// `p..p+n` y `nombre..nombre+nn` tienen que ser memoria válida del módulo (reservada con `reservar`).
#[no_mangle]
pub unsafe extern "C" fn convertir(
    formato: u32,
    p: *const u8,
    n: usize,
    nombre: *const u8,
    nn: usize,
    banderas: u32,
) -> u32 {
    let glb = if n == 0 {
        &[][..]
    } else {
        core::slice::from_raw_parts(p, n)
    };
    let nombre = if nn == 0 {
        ""
    } else {
        core::str::from_utf8(core::slice::from_raw_parts(nombre, nn)).unwrap_or("Mapa")
    };
    match convertir_seguro(formato, glb, nombre, banderas) {
        Ok(v) => {
            *core::ptr::addr_of_mut!(ULTIMO_CONVERTIDO) = v;
            0
        }
        Err(c) => c,
    }
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn convertido_ptr() -> *const u8 {
    (*core::ptr::addr_of!(ULTIMO_CONVERTIDO)).as_ptr()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn convertido_len() -> usize {
    (*core::ptr::addr_of!(ULTIMO_CONVERTIDO)).len()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn convertido_soltar() {
    *core::ptr::addr_of_mut!(ULTIMO_CONVERTIDO) = Vec::new();
}

/// Arma un personaje: `p..p+n` es su JSON de parámetros, `nombre..nombre+nn` el nombre del nodo raíz y `paso_um` el tamaño de la
/// celda en micras (6000 = 6 mm, fino; 10000 para juegos). El GLB queda como el último convertido (`convertido_ptr`/`convertido_len`).
/// Devuelve 0 si fue bien y 4 si el JSON no vale.
///
/// # Safety
/// Los punteros tienen que ser memoria válida del módulo (reservada con `reservar`); solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn personaje(
    p: *const u8,
    n: usize,
    nombre: *const u8,
    nn: usize,
    paso_um: u32,
) -> u32 {
    let json = if n == 0 {
        &[][..]
    } else {
        core::slice::from_raw_parts(p, n)
    };
    let nombre = if nn == 0 {
        ""
    } else {
        core::str::from_utf8(core::slice::from_raw_parts(nombre, nn)).unwrap_or("Personaje")
    };
    match nucleo::personaje::glb_de_json(json, paso_um as f64 / 1e6, nombre) {
        Ok(v) => {
            *core::ptr::addr_of_mut!(ULTIMO_CONVERTIDO) = v;
            0
        }
        Err(_) => 4,
    }
}

/// Exporta un personaje para juegos desde sus parámetros: reducido a `triangulos` (0 = sin reducir), con LODs si `banderas & 1`,
/// una malla con submallas, el color horneado en una textura, pies en y = 0, 9 animaciones y sus datos de juego. `formato`: 0 GLB,
/// 1 FBX (textura dentro), 3 .unitypackage (FBX Humanoid, textura, personaje.json e importador). El archivo queda como el último
/// convertido. Devuelve 0 si fue bien, 1 si el formato no existe y 4 si el JSON no vale.
///
/// # Safety
/// Los punteros tienen que ser memoria válida del módulo (reservada con `reservar`); solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn personaje_exportar(
    p: *const u8,
    n: usize,
    nombre: *const u8,
    nn: usize,
    formato: u32,
    triangulos: u32,
    banderas: u32,
) -> u32 {
    use nucleo::personaje::{juego::Opciones, unity};
    let json = if n == 0 {
        &[][..]
    } else {
        core::slice::from_raw_parts(p, n)
    };
    let nombre = if nn == 0 {
        ""
    } else {
        core::str::from_utf8(core::slice::from_raw_parts(nombre, nn)).unwrap_or("Personaje")
    };
    let f = match formato {
        0 => unity::Formato::Glb,
        1 => unity::Formato::Fbx,
        3 => unity::Formato::UnityPackage,
        _ => return 1,
    };
    let o = Opciones {
        triangulos: triangulos as usize,
        lods: banderas & 1 != 0,
    };
    match unity::desde_json(if json.is_empty() { b"{}" } else { json }, nombre, f, &o) {
        Ok(v) => {
            *core::ptr::addr_of_mut!(ULTIMO_CONVERTIDO) = v;
            0
        }
        Err(_) => 4,
    }
}

/// Avisos del último `revisar` (9 f64 por aviso, ver `nucleo::revisor::plano`).
static mut ULTIMA_REVISION: Vec<f64> = Vec::new();

/// Revisa la construcción. `piezas`: entrada plana de `nucleo::revisor::piezas_de`; `suelo`: `[x0, z0, paso, nx, nz, alturas…]` (o vacío).
/// Devuelve el número de avisos, o −1 si las piezas no valen y −2 si el suelo no mide nx·nz.
///
/// # Safety
/// Los punteros tienen que ser memoria válida del módulo (reservada con `reservar`); solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn revisar(
    piezas: *const f64,
    n_piezas: usize,
    suelo: *const f64,
    n_suelo: usize,
) -> i32 {
    let v = if n_piezas == 0 {
        &[][..]
    } else {
        core::slice::from_raw_parts(piezas, n_piezas)
    };
    let s = if n_suelo == 0 {
        &[][..]
    } else {
        core::slice::from_raw_parts(suelo, n_suelo)
    };
    match revisar_seguro(v, s) {
        Ok(av) => {
            let n = (av.len() / 9) as i32;
            *core::ptr::addr_of_mut!(ULTIMA_REVISION) = av;
            n
        }
        Err(e) => e,
    }
}

fn revisar_seguro(v: &[f64], s: &[f64]) -> Result<Vec<f64>, i32> {
    use nucleo::revisor;
    let piezas = revisor::piezas_de(v).ok_or(-1)?;
    let suelo = if s.len() >= 5 {
        let (nx, nz) = (s[3] as usize, s[4] as usize);
        if s.len() != 5 + nx * nz {
            return Err(-2);
        }
        revisor::Suelo {
            x0: s[0],
            z0: s[1],
            paso: s[2],
            nx,
            nz,
            h: s[5..].iter().map(|&x| x as f32).collect(),
        }
    } else {
        revisor::Suelo::default()
    };
    Ok(revisor::plano(&revisor::revisar(
        &piezas,
        &suelo,
        &revisor::Reglas::default(),
    )))
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn revision_ptr() -> *const f64 {
    (*core::ptr::addr_of!(ULTIMA_REVISION)).as_ptr()
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos): lee o cambia el último resultado guardado.
#[no_mangle]
pub unsafe extern "C" fn revision_soltar() {
    *core::ptr::addr_of_mut!(ULTIMA_REVISION) = Vec::new();
}

/// Última respuesta en texto (JSON) de `operar`, `calcular` u `operaciones_registro`: la lee el editor con `texto_ptr` y la longitud
/// que devolvió la llamada, y la suelta con `texto_soltar`.
static mut ULTIMO_TEXTO: Vec<u8> = Vec::new();

unsafe fn guardar_texto(t: String) -> usize {
    let v = t.into_bytes();
    let n = v.len();
    *core::ptr::addr_of_mut!(ULTIMO_TEXTO) = v;
    n
}

unsafe fn entrada<'a>(p: *const u8, n: usize) -> &'a [u8] {
    if n == 0 {
        &[]
    } else {
        core::slice::from_raw_parts(p, n)
    }
}

/// Motor de operaciones del mapa (`nucleo::operaciones`): `p..p+n` es el JSON de entrada. Devuelve la longitud del JSON de salida.
///
/// # Safety
/// `p..p+n` tiene que ser memoria válida del módulo (reservada con `reservar`); solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn operar(p: *const u8, n: usize) -> usize {
    guardar_texto(nucleo::operaciones::aplicar_json(entrada(p, n)))
}

/// Cuentas sueltas de la edición (`nucleo::operaciones::calc`): caja, escalar, puntos, formas, firma de copias… Igual que `operar`.
///
/// # Safety
/// Como `operar`.
#[no_mangle]
pub unsafe extern "C" fn calcular(p: *const u8, n: usize) -> usize {
    guardar_texto(nucleo::operaciones::calc::calcular_json(entrada(p, n)))
}

/// Registro de las operaciones (nombre, familia, descripción y esquema) en JSON. Devuelve su longitud.
///
/// # Safety
/// Solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn operaciones_registro() -> usize {
    guardar_texto(nucleo::operaciones::registro::registro_json())
}

/// # Safety
/// Solo desde el hilo del editor (el módulo WASM no tiene hilos).
#[no_mangle]
pub unsafe extern "C" fn texto_ptr() -> *const u8 {
    (*core::ptr::addr_of!(ULTIMO_TEXTO)).as_ptr()
}

/// # Safety
/// Solo desde el hilo del editor.
#[no_mangle]
pub unsafe extern "C" fn texto_soltar() {
    *core::ptr::addr_of_mut!(ULTIMO_TEXTO) = Vec::new();
}

#[cfg(test)]
mod pruebas_revisar {
    use super::*;

    #[test]
    fn revisa_por_la_interfaz_y_rechaza_basura() {
        let losa = [
            2.0, 1.0, 2.8, 3.0, 4.0, 0.0, 0.0, 4.0, 0.0, 4.0, 4.0, 0.0, 4.0,
        ];
        assert!(revisar_seguro(&losa, &[]).is_ok_and(|v| v.len() == 4 * 9));
        // con el terreno a 2,6 m ya no hay caída
        let mut s = vec![-10.0, -10.0, 1.0, 30.0, 30.0];
        s.extend(std::iter::repeat_n(2.6, 900));
        assert!(revisar_seguro(&losa, &s).is_ok_and(|v| v.is_empty()));
        assert_eq!(revisar_seguro(&[2.0, 1.0], &[]), Err(-1));
        assert_eq!(
            revisar_seguro(&losa, &[0.0, 0.0, 1.0, 3.0, 3.0, 1.0]),
            Err(-2)
        );
    }
}

#[cfg(test)]
mod pruebas_convertir {
    use super::*;

    #[test]
    fn convierte_un_glb_del_motor_y_rechaza_basura() {
        // un GLB hecho por el propio motor (glb.rs) se convierte a los tres formatos
        let glb = glb::pruebas::glb_de_prueba();
        assert!(convertir_seguro(FORMATO_FBX, &glb, "x", 0)
            .is_ok_and(|b| b.starts_with(b"Kaydara FBX Binary")));
        assert!(convertir_seguro(FORMATO_OBJ, &glb, "x", 0).is_ok_and(|b| b.starts_with(b"PK")));
        assert!(convertir_seguro(FORMATO_UNITYPACKAGE, &glb, "x", 1)
            .is_ok_and(|b| b.starts_with(&[0x1f, 0x8b])));
        assert_eq!(convertir_seguro(9, &glb, "x", 0), Err(1));
        assert_eq!(
            convertir_seguro(FORMATO_FBX, b"no es un glb, es texto", "x", 0),
            Err(2)
        );
    }
}

#[cfg(test)]
mod pruebas_operaciones {
    use super::*;

    #[test]
    fn operar_y_calcular_por_la_interfaz_del_modulo() {
        let e = br#"{"objetos":[{"id":"a","tipo":"objeto:caja","datos":{"x":0,"sx":2,"sy":1,"sz":1}}],"operaciones":[{"op":"mover","ids":["a"],"dx":1}]}"#;
        unsafe {
            let n = operar(e.as_ptr(), e.len());
            let t = core::str::from_utf8(core::slice::from_raw_parts(texto_ptr(), n))
                .unwrap()
                .to_string();
            assert!(t.starts_with("{\"ok\":true"), "{}", t);
            let n = calcular(b"{\"calc\":\"x\"}".as_ptr(), 12);
            assert!(n > 0);
            assert!(operaciones_registro() > 1000);
            texto_soltar();
        }
    }
}
