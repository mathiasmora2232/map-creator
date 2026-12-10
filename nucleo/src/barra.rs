//! Barra de vida dibujada en los enemigos (informe de Unity del 2026-12-10, punto 7).
//!
//! Los modelos hechos con piezas que se llaman «… con barra de vida» traen encima de la cabeza una barra modelada. En el juego la barra
//! es otra, así que tiene que llegar como un nodo aparte llamado `BarraVida` (el importador de Unity lo apaga). Los modelos nuevos ya la
//! traen aparte (`modelos.py`), pero los viejos la tienen fundida en la malla del cuerpo, juntada por material. [`separar`] la saca al
//! exportar, mirando la geometría: piezas planas (una placa delgada) que flotan por encima de todo lo demás del modelo.
//!
//! Solo se mira dentro de los objetos que lo piden: el nombre menciona la barra de vida, o el objeto es un enemigo o un jefe.
//! Si un objeto ya tiene un nodo `BarraVida`, no se toca.

use crate::gltf::{Escena, Malla, Nodo, Primitiva};
use crate::juego;
use crate::mat::{self, M4};
use std::collections::HashMap;

/// ¿El texto habla de una barra de vida? «Zombi_con_barra_de_vida», «barra vida», «health bar», «HP bar», «barravida».
pub fn menciona_barra(s: &str) -> bool {
    let p = juego::palabras(s);
    let tiene = |w: &str| p.iter().any(|x| x == w);
    let junto = p.concat();
    (tiene("barra") && (tiene("vida") || tiene("salud")))
        || ((tiene("health") || tiene("hp")) && tiene("bar"))
        || junto.contains("barravida")
        || junto.contains("healthbar")
}

/// Un trozo conexo de triángulos (unidos por la posición de sus vértices) en coordenadas del objeto.
struct Trozo {
    /// (nodo, primitiva, triángulo)
    tris: Vec<(usize, usize, usize)>,
    min: [f64; 3],
    max: [f64; 3],
}

fn raiz_de(p: &mut [usize], mut i: usize) -> usize {
    while p[i] != i {
        p[i] = p[p[i]];
        i = p[i];
    }
    i
}

/// Los trozos conexos de las mallas que cuelgan del objeto.
fn trozos(e: &Escena, nodos: &[(usize, M4)]) -> Vec<Trozo> {
    // un vértice global por posición soldada (1/10 mm), para que las caras de una caja con vértices propios queden juntas
    let mut id_pos: HashMap<[i64; 3], usize> = HashMap::new();
    let mut puntos: Vec<[f64; 3]> = Vec::new();
    let mut tris: Vec<((usize, usize, usize), [usize; 3])> = Vec::new();
    for &(n, ref rel) in nodos {
        let Some(m) = e.nodos[n].malla.and_then(|m| e.mallas.get(m)) else {
            continue;
        };
        for (pi, pr) in m.prims.iter().enumerate() {
            let ids: Vec<usize> = pr
                .pos
                .iter()
                .map(|v| {
                    let w = mat::punto(rel, [v[0] as f64, v[1] as f64, v[2] as f64]);
                    let k = w.map(|c| (c * 10000.0).round() as i64);
                    *id_pos.entry(k).or_insert_with(|| {
                        puntos.push(w);
                        puntos.len() - 1
                    })
                })
                .collect();
            for (t, c) in pr.ind.as_chunks::<3>().0.iter().enumerate() {
                let g = [0, 1, 2].map(|k| ids.get(c[k] as usize).copied().unwrap_or(0));
                tris.push(((n, pi, t), g));
            }
        }
    }
    let mut padre: Vec<usize> = (0..puntos.len()).collect();
    for (_, g) in &tris {
        let a = raiz_de(&mut padre, g[0]);
        for &v in &g[1..] {
            let b = raiz_de(&mut padre, v);
            if a != b {
                padre[b] = a;
            }
        }
    }
    let mut por_raiz: HashMap<usize, usize> = HashMap::new();
    let mut out: Vec<Trozo> = Vec::new();
    for (clave, g) in tris {
        let r = raiz_de(&mut padre, g[0]);
        let k = *por_raiz.entry(r).or_insert_with(|| {
            out.push(Trozo {
                tris: Vec::new(),
                min: [f64::MAX; 3],
                max: [f64::MIN; 3],
            });
            out.len() - 1
        });
        let t = &mut out[k];
        t.tris.push(clave);
        for v in g {
            let p = puntos[v];
            for c in 0..3 {
                t.min[c] = t.min[c].min(p[c]);
                t.max[c] = t.max[c].max(p[c]);
            }
        }
    }
    out
}

/// Cuáles de los trozos son la barra: el grupo de placas delgadas (finas en un eje horizontal, bajas y anchas) a la altura de la
/// más alta, en la parte de arriba del modelo y por encima de todo lo demás (una cresta de casco más abajo se queda en el cuerpo).
/// Tiene que flotar: 2 cm por encima de lo demás, o 5 cm con `flotando` (enemigos cuyo nombre no menciona la barra). Vacío si no hay o si sería todo.
/// Gemela de `trozos_de_barra` en `api/app/modelos.py`: si cambias una, cambia la otra.
fn de_barra(t: &[Trozo], flotando: bool) -> Vec<usize> {
    if t.len() < 2 {
        return Vec::new();
    }
    let bajo = t.iter().map(|x| x.min[1]).fold(f64::MAX, f64::min);
    let alto = t.iter().map(|x| x.max[1]).fold(f64::MIN, f64::max);
    let h = (alto - bajo).max(1e-6);
    let es_placa = |x: &Trozo| {
        let d = [0, 1, 2].map(|c| x.max[c] - x.min[c]);
        let fino = d[0].min(d[2]);
        let largo = d[0].max(d[2]);
        d[1] <= (0.12 * h + 0.05).min(0.35)
            && fino <= 0.2
            && largo >= 2.0 * d[1].max(0.01)
            && x.min[1] >= bajo + 0.7 * h
    };
    let cand: Vec<usize> = (0..t.len()).filter(|&i| es_placa(&t[i])).collect();
    let Some(&arriba) = cand
        .iter()
        .max_by(|&&a, &&b| t[a].max[1].total_cmp(&t[b].max[1]))
    else {
        return Vec::new();
    };
    let medio = |i: usize| (t[i].min[1] + t[i].max[1]) / 2.0;
    let margen = (t[arriba].max[1] - t[arriba].min[1]).max(0.1);
    let grupo: Vec<usize> = cand
        .into_iter()
        .filter(|&i| (medio(i) - medio(arriba)).abs() <= margen)
        .collect();
    if grupo.len() == t.len() {
        return Vec::new();
    }
    let techo = (0..t.len())
        .filter(|i| !grupo.contains(i))
        .map(|i| t[i].max[1])
        .fold(f64::MIN, f64::max);
    let piso = grupo.iter().map(|&i| t[i].min[1]).fold(f64::MAX, f64::min);
    // flota por encima de todo (una cresta apoyada en el casco no es una barra)
    let ok = piso >= techo + if flotando { 0.05 } else { 0.02 };
    if ok {
        grupo
    } else {
        Vec::new()
    }
}

fn hijos_de(e: &Escena) -> Vec<Vec<usize>> {
    let mut h = vec![Vec::new(); e.nodos.len()];
    for (i, n) in e.nodos.iter().enumerate() {
        if let Some(p) = n.padre.filter(|&p| p < e.nodos.len()) {
            h[p].push(i);
        }
    }
    h
}

/// Copia de los triángulos `tris` de una primitiva (con sus vértices renumerados).
fn sub_primitiva(p: &Primitiva, tris: &[usize]) -> Primitiva {
    let mut nueva = Primitiva {
        material: p.material,
        ..Primitiva::default()
    };
    let mut de: HashMap<u32, u32> = HashMap::new();
    for &t in tris {
        for k in 0..3 {
            let Some(&v) = p.ind.get(t * 3 + k) else {
                continue;
            };
            let j = *de.entry(v).or_insert_with(|| {
                let u = v as usize;
                if let Some(x) = p.pos.get(u) {
                    nueva.pos.push(*x);
                }
                if let Some(x) = p.nor.get(u) {
                    nueva.nor.push(*x);
                }
                if let Some(x) = p.uv.get(u) {
                    nueva.uv.push(*x);
                }
                if let Some(x) = p.col.get(u) {
                    nueva.col.push(*x);
                }
                (nueva.pos.len() - 1) as u32
            });
            nueva.ind.push(j);
        }
    }
    nueva
}

/// Saca la barra de vida de los objetos que la tienen fundida y la deja en nodos `BarraVida`. Devuelve en cuántos objetos.
pub fn separar(e: &mut Escena) -> usize {
    let objetos = crate::unitypackage::objetos(e);
    let mundos = e.mundos();
    let mut hechos = 0;
    // malla original → malla con la barra (ya partida); se reutiliza en las copias del mismo modelo
    let mut partidas: HashMap<usize, Option<usize>> = HashMap::new();
    for o in objetos {
        let hijos = hijos_de(e);
        let mut sub = Vec::new();
        let mut pila = vec![o];
        let mut nombres = String::new();
        let mut ya = false;
        while let Some(i) = pila.pop() {
            let nd = &e.nodos[i];
            ya |= nd.nombre.starts_with("BarraVida");
            nombres.push_str(&nd.nombre);
            nombres.push(' ');
            if nd.malla.is_some() && nd.piel.is_none() {
                sub.push(i);
            }
            pila.extend(hijos[i].iter().copied());
        }
        let nd = &e.nodos[o];
        let rol = juego::inferir(&nd.nombre, &nd.extras).map(|j| j.rol);
        let por_nombre = menciona_barra(&nombres) || menciona_barra(&nd.extras);
        let pide = por_nombre || matches!(rol.as_deref(), Some("enemigo") | Some("jefe"));
        if ya || !pide || sub.is_empty() {
            continue;
        }
        let inv = mat::inversa_afin(&mundos[o]);
        let rel: Vec<(usize, M4)> = sub
            .iter()
            .map(|&n| (n, mat::mul(&inv, &mundos[n])))
            .collect();
        // copias de un modelo ya partido: solo falta su nodo BarraVida
        let mut nuevo_aqui = false;
        let ya_partidas: Vec<(usize, usize)> = sub
            .iter()
            .filter_map(|&n| {
                let m = e.nodos[n].malla?;
                partidas.get(&m).copied().flatten().map(|b| (n, b))
            })
            .collect();
        if !ya_partidas.is_empty() {
            for (n, b) in ya_partidas {
                agregar_nodo(e, n, b);
            }
            hechos += 1;
            continue;
        }
        if sub
            .iter()
            .any(|&n| e.nodos[n].malla.is_some_and(|m| partidas.contains_key(&m)))
        {
            continue;
        }
        let t = trozos(e, &rel);
        let barra = de_barra(&t, !por_nombre);
        for &n in &sub {
            if let Some(m) = e.nodos[n].malla {
                partidas.entry(m).or_insert(None);
            }
        }
        if barra.is_empty() {
            continue;
        }
        // triángulos de barra por (nodo → malla, primitiva)
        let mut por_malla: HashMap<usize, HashMap<usize, Vec<usize>>> = HashMap::new();
        let mut nodo_de_malla: HashMap<usize, usize> = HashMap::new();
        for &k in &barra {
            for &(n, p, tri) in &t[k].tris {
                let Some(m) = e.nodos[n].malla else { continue };
                nodo_de_malla.entry(m).or_insert(n);
                por_malla
                    .entry(m)
                    .or_default()
                    .entry(p)
                    .or_default()
                    .push(tri);
            }
        }
        let mut claves: Vec<usize> = por_malla.keys().copied().collect();
        claves.sort_unstable();
        for m in claves {
            let Some(prims) = por_malla.get(&m) else {
                continue;
            };
            let mut barra_prims = Vec::new();
            let malla = &mut e.mallas[m];
            for (pi, pr) in malla.prims.iter_mut().enumerate() {
                let Some(ts) = prims.get(&pi) else { continue };
                barra_prims.push(sub_primitiva(pr, ts));
                let quedan: Vec<usize> =
                    (0..pr.ind.len() / 3).filter(|x| !ts.contains(x)).collect();
                *pr = sub_primitiva(pr, &quedan);
            }
            malla.prims.retain(|p| !p.ind.is_empty());
            e.mallas.push(Malla {
                nombre: "BarraVida".into(),
                prims: barra_prims,
            });
            let b = e.mallas.len() - 1;
            partidas.insert(m, Some(b));
            if let Some(&n) = nodo_de_malla.get(&m) {
                agregar_nodo(e, n, b);
                nuevo_aqui = true;
            }
            // otros nodos del mismo objeto con esa malla
            for &n in &sub {
                if e.nodos[n].malla == Some(m) && nodo_de_malla.get(&m) != Some(&n) {
                    agregar_nodo(e, n, b);
                }
            }
        }
        if nuevo_aqui {
            hechos += 1;
        }
    }
    // una malla que quedó sin triángulos deja su nodo vacío (el FBX lo escribe como Null)
    let vacias: Vec<bool> = e.mallas.iter().map(|m| m.prims.is_empty()).collect();
    for nd in &mut e.nodos {
        if nd
            .malla
            .is_some_and(|m| vacias.get(m).copied().unwrap_or(false))
        {
            nd.malla = None;
        }
    }
    hechos
}

fn agregar_nodo(e: &mut Escena, padre: usize, malla: usize) {
    e.nodos.push(Nodo {
        nombre: "BarraVida".into(),
        padre: Some(padre),
        local: mat::IDENTIDAD,
        malla: Some(malla),
        extras: String::new(),
        piel: None,
    });
}

#[cfg(test)]
mod pruebas {
    use super::*;

    /// Caja de 24 vértices (caras con vértices propios, como las del editor) centrada en c con medidas d.
    fn caja(c: [f32; 3], d: [f32; 3], material: usize) -> Primitiva {
        let mut p = Primitiva {
            material: Some(material),
            ..Primitiva::default()
        };
        for eje in 0..3 {
            for s in [-1.0f32, 1.0] {
                let (u, v) = ((eje + 1) % 3, (eje + 2) % 3);
                let base = p.pos.len() as u32;
                for (a, b) in [(-1.0f32, -1.0f32), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                    let mut q = [0.0f32; 3];
                    q[eje] = s;
                    q[u] = a;
                    q[v] = b;
                    p.pos.push([0, 1, 2].map(|k| c[k] + q[k] * d[k] / 2.0));
                    let mut n = [0.0f32; 3];
                    n[eje] = s;
                    p.nor.push(n);
                }
                p.ind
                    .extend([base, base + 1, base + 2, base, base + 2, base + 3]);
            }
        }
        p
    }

    fn unir(mut a: Primitiva, b: Primitiva) -> Primitiva {
        let base = a.pos.len() as u32;
        a.pos.extend(b.pos);
        a.nor.extend(b.nor);
        a.ind.extend(b.ind.iter().map(|i| i + base));
        a
    }

    /// Un zombi viejo: cuerpo y cabeza verdes; la barra (fondo negro y relleno rojo) fundida por material con el cuerpo: el negro
    /// también es el de las botas. Dos copias del mismo modelo.
    fn escena_zombis(nombre: &str, extras: &str) -> Escena {
        let verde = unir(
            caja([0.0, 0.8, 0.0], [0.5, 1.2, 0.3], 0),
            caja([0.0, 1.6, 0.0], [0.35, 0.35, 0.35], 0),
        );
        let negro = unir(
            caja([0.0, 0.05, 0.0], [0.5, 0.1, 0.35], 1),
            caja([0.0, 2.1, 0.0], [0.8, 0.1, 0.02], 1),
        );
        let rojo = caja([-0.05, 2.1, 0.0], [0.65, 0.06, 0.03], 2);
        let mut e = Escena::default();
        e.mallas.push(Malla {
            nombre: "zombi".into(),
            prims: vec![verde, negro, rojo],
        });
        e.nodos.push(Nodo {
            nombre: "Mapa".into(),
            padre: None,
            local: mat::IDENTIDAD,
            malla: None,
            extras: String::new(),
            piel: None,
        });
        for (k, x) in [(0, 3.0), (1, -4.0)] {
            e.nodos.push(Nodo {
                nombre: format!("{nombre}_{k}"),
                padre: Some(0),
                local: mat::trs([x, 0.0, 2.0], [0.0, 0.38268, 0.0, 0.92388], [1.0; 3]),
                malla: None,
                extras: extras.to_string(),
                piel: None,
            });
            let o = e.nodos.len() - 1;
            e.nodos.push(Nodo {
                nombre: "Malla".into(),
                padre: Some(o),
                local: mat::IDENTIDAD,
                malla: Some(0),
                extras: String::new(),
                piel: None,
            });
        }
        e
    }

    fn tris(p: &[Primitiva]) -> usize {
        p.iter().map(|x| x.ind.len() / 3).sum()
    }

    #[test]
    fn nombres_que_piden_la_barra() {
        for s in [
            "Zombi_con_barra_de_vida",
            "Caballero no muerto con barra de vida",
            "health bar",
            "HP_bar",
            "BarraVida",
            "barra-salud",
        ] {
            assert!(menciona_barra(s), "{s}");
        }
        for s in ["Barra de bar", "Barril", "Vida extra", "barandilla"] {
            assert!(!menciona_barra(s), "{s}");
        }
    }

    #[test]
    fn separa_la_barra_fundida_de_un_modelo_viejo() {
        let mut e = escena_zombis(
            "Zombi_con_barra_de_vida",
            r#"{"oo_obj":true,"oo_nombre":"Zombi con barra de vida"}"#,
        );
        let antes = tris(&e.mallas[0].prims);
        assert_eq!(separar(&mut e), 2, "las dos copias");
        let barras: Vec<&Nodo> = e.nodos.iter().filter(|n| n.nombre == "BarraVida").collect();
        assert_eq!(barras.len(), 2);
        let b = barras[0].malla.unwrap();
        assert_eq!(
            barras[1].malla,
            Some(b),
            "las copias comparten la malla de la barra"
        );
        // la barra son dos cajas (fondo y relleno): 24 triángulos; las botas negras se quedan en el cuerpo
        assert_eq!(tris(&e.mallas[b].prims), 24);
        assert_eq!(tris(&e.mallas[0].prims), antes - 24);
        let mats: Vec<Option<usize>> = e.mallas[b].prims.iter().map(|p| p.material).collect();
        assert_eq!(mats, vec![Some(1), Some(2)], "conserva sus materiales");
        assert!(e.mallas[0]
            .prims
            .iter()
            .all(|p| p.pos.iter().all(|v| v[1] < 2.0)));
        // cada barra cuelga de la malla de su copia y no se mueve
        for n in &barras {
            assert_eq!(n.local, mat::IDENTIDAD);
            assert_eq!(e.nodos[n.padre.unwrap()].nombre, "Malla");
        }
        // otra pasada no hace nada
        assert_eq!(separar(&mut e), 0);
    }

    #[test]
    fn enemigo_sin_barra_en_el_nombre_tambien() {
        let mut e = escena_zombis(
            "E2_Caballero",
            r#"{"oo_obj":true,"oo_nombre":"E2 Caballero – patrulla – vida 250"}"#,
        );
        assert_eq!(separar(&mut e), 2);
    }

    #[test]
    fn no_toca_lo_que_no_es_barra() {
        // una lámpara con un cartel plano arriba: ni nombre de barra ni enemigo
        let mut e = escena_zombis(
            "Farol_con_cartel",
            r#"{"oo_obj":true,"oo_nombre":"Farol con cartel"}"#,
        );
        let antes = e.clone();
        assert_eq!(separar(&mut e), 0);
        assert_eq!(e, antes);
        // un enemigo sin barra: cuerpo y cabeza, nada flota encima
        let mut e = escena_zombis("Zombi", r#"{"oo_obj":true,"oo_nombre":"Zombi"}"#);
        e.mallas[0].prims.truncate(1);
        let antes = e.clone();
        assert_eq!(separar(&mut e), 0);
        assert_eq!(e, antes);
        // ya separada (modelo nuevo): no se toca
        let mut e = escena_zombis("Zombi_con_barra_de_vida", r#"{"oo_obj":true}"#);
        e.nodos.push(Nodo {
            nombre: "BarraVida".into(),
            padre: Some(2),
            local: mat::IDENTIDAD,
            malla: None,
            extras: String::new(),
            piel: None,
        });
        e.nodos.push(Nodo {
            nombre: "BarraVida".into(),
            padre: Some(4),
            local: mat::IDENTIDAD,
            malla: None,
            extras: String::new(),
            piel: None,
        });
        let antes = e.clone();
        assert_eq!(separar(&mut e), 0);
        assert_eq!(e, antes);
    }

    #[test]
    fn cresta_del_casco_no_es_barra() {
        // caballero con una cresta fina sobre el casco y la barra encima: solo sale la barra
        let mut e = escena_zombis("Caballero_con_barra_de_vida", r#"{"oo_obj":true}"#);
        let cresta = caja([0.0, 1.85, 0.0], [0.04, 0.15, 0.4], 0);
        let verde = std::mem::take(&mut e.mallas[0].prims[0]);
        e.mallas[0].prims[0] = unir(verde, cresta);
        assert_eq!(separar(&mut e), 2);
        let b = e
            .nodos
            .iter()
            .find(|n| n.nombre == "BarraVida")
            .and_then(|n| n.malla)
            .unwrap();
        assert_eq!(
            tris(&e.mallas[b].prims),
            24,
            "fondo y relleno, sin la cresta"
        );
        // un enemigo sin barra con cresta (sin mención en el nombre): no se toca
        let mut e = escena_zombis(
            "E3_Caballero",
            r#"{"oo_obj":true,"oo_nombre":"E3 Caballero – vida 300"}"#,
        );
        e.mallas[0].prims.truncate(1);
        let verde = std::mem::take(&mut e.mallas[0].prims[0]);
        e.mallas[0].prims[0] = unir(verde, caja([0.0, 1.85, 0.0], [0.04, 0.15, 0.4], 0));
        let antes = e.clone();
        assert_eq!(separar(&mut e), 0);
        assert_eq!(e, antes);
    }

    #[test]
    fn barra_en_su_propia_primitiva() {
        // la barra con material propio en todo (rojo y negro solo de la barra): la primitiva entera pasa a BarraVida
        let mut e = escena_zombis("Zombi_con_barra_de_vida", r#"{"oo_obj":true}"#);
        e.mallas[0].prims[1] = caja([0.0, 2.1, 0.0], [0.8, 0.1, 0.02], 1);
        assert_eq!(separar(&mut e), 2);
        assert_eq!(
            e.mallas[0].prims.len(),
            1,
            "en el cuerpo solo queda el verde"
        );
    }
}
