//! Convierte un GLB a FBX, OBJ (zip) y .unitypackage: `cargo run --example exportar -- entrada.glb carpeta_salida`.
//! Sirve para probar los archivos con Blender, assimp o Unity.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let (Some(entrada), Some(salida)) = (args.get(1), args.get(2)) else {
        eprintln!("uso: exportar entrada.glb carpeta_salida");
        return ExitCode::FAILURE;
    };
    let glb = match std::fs::read(entrada) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("{entrada}: {e}");
            return ExitCode::FAILURE;
        }
    };
    let base = std::path::Path::new(entrada)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("mapa")
        .to_string();
    for (ext, f) in [
        ("fbx", nucleo::Formato::Fbx),
        ("obj.zip", nucleo::Formato::Obj),
        ("unitypackage", nucleo::Formato::UnityPackage),
    ] {
        let datos = match nucleo::convertir(f, &glb, &base, true) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("{entrada}: {e}");
                return ExitCode::FAILURE;
            }
        };
        let ruta = format!("{salida}/{base}.{ext}");
        if let Err(e) = std::fs::write(&ruta, &datos) {
            eprintln!("{ruta}: {e}");
            return ExitCode::FAILURE;
        }
        println!("{ruta}: {} bytes", datos.len());
    }
    ExitCode::SUCCESS
}
