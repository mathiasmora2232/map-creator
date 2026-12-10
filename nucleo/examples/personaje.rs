//! Arma un personaje desde su JSON y escribe el GLB (y opcionalmente FBX y .unitypackage).
//! `cargo run --release --example personaje -- personaje.json salida.glb [paso_m]`
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 3 {
        eprintln!("uso: personaje <entrada.json> <salida.glb> [paso]");
        std::process::exit(2);
    }
    let json = match std::fs::read(&a[1]) {
        Ok(j) => j,
        Err(e) => {
            eprintln!("{}: {e}", a[1]);
            std::process::exit(1);
        }
    };
    let paso: f64 = a.get(3).and_then(|s| s.parse().ok()).unwrap_or(0.006);
    let t = Instant::now();
    let p = match nucleo::personaje::parametros::Personaje::desde_json(&json) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("JSON no válido en {}", e.0);
            std::process::exit(1);
        }
    };
    let m = nucleo::personaje::armar(&p, paso);
    let glb = nucleo::personaje::glb::escribir(&m, "Personaje");
    eprintln!(
        "{} triángulos, {} KB, {:?}",
        m.triangulos(),
        glb.len() / 1024,
        t.elapsed()
    );
    for pt in &m.partes {
        eprintln!("  {}: {}", pt.nombre, pt.malla.tri.len());
    }
    if let Err(e) = std::fs::write(&a[2], &glb) {
        eprintln!("{}: {e}", a[2]);
        std::process::exit(1);
    }
    for (ext, f) in [
        ("fbx", nucleo::Formato::Fbx),
        ("unitypackage", nucleo::Formato::UnityPackage),
    ] {
        match nucleo::convertir(f, &glb, "Personaje", false) {
            Ok(b) => {
                let _ = std::fs::write(format!("{}.{ext}", a[2].trim_end_matches(".glb")), b);
            }
            Err(e) => eprintln!("{ext}: {e}"),
        }
    }
}
