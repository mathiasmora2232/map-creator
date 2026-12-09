//! Esqueleto humanoide (nombres del Humanoid de Unity) y cuerpo hecho de formas, los dos sacados de los parámetros: un personaje alto o
//! bajo tiene los huesos en su sitio. Pose de reposo en «A» (brazos 50° por debajo de la horizontal), mirando hacia +Z, Y arriba, los
//! pies en y = 0 y la izquierda del personaje hacia +X.

use super::parametros::Personaje;
use super::sdf::{add, cross, len, lerp, mul, norm, sub, Base, Forma, Prim, Tipo, V3};

/// Huesos: nombre (Unity Humanoid) y padre.
pub const HUESOS: &[(&str, Option<usize>)] = &[
    ("Hips", None),            // 0
    ("Spine", Some(0)),        // 1
    ("Chest", Some(1)),        // 2
    ("UpperChest", Some(2)),   // 3
    ("Neck", Some(3)),         // 4
    ("Head", Some(4)),         // 5
    ("LeftEye", Some(5)),      // 6
    ("RightEye", Some(5)),     // 7
    ("LeftShoulder", Some(3)), // 8
    ("LeftUpperArm", Some(8)), // 9
    ("LeftLowerArm", Some(9)), // 10
    ("LeftHand", Some(10)),    // 11
    ("LeftThumbProximal", Some(11)),
    ("LeftThumbIntermediate", Some(12)),
    ("LeftThumbDistal", Some(13)),
    ("LeftIndexProximal", Some(11)),
    ("LeftIndexIntermediate", Some(15)),
    ("LeftIndexDistal", Some(16)),
    ("LeftMiddleProximal", Some(11)),
    ("LeftMiddleIntermediate", Some(18)),
    ("LeftMiddleDistal", Some(19)),
    ("LeftRingProximal", Some(11)),
    ("LeftRingIntermediate", Some(21)),
    ("LeftRingDistal", Some(22)),
    ("LeftLittleProximal", Some(11)),
    ("LeftLittleIntermediate", Some(24)),
    ("LeftLittleDistal", Some(25)), // 26
    ("RightShoulder", Some(3)),     // 27
    ("RightUpperArm", Some(27)),
    ("RightLowerArm", Some(28)),
    ("RightHand", Some(29)), // 30
    ("RightThumbProximal", Some(30)),
    ("RightThumbIntermediate", Some(31)),
    ("RightThumbDistal", Some(32)),
    ("RightIndexProximal", Some(30)),
    ("RightIndexIntermediate", Some(34)),
    ("RightIndexDistal", Some(35)),
    ("RightMiddleProximal", Some(30)),
    ("RightMiddleIntermediate", Some(37)),
    ("RightMiddleDistal", Some(38)),
    ("RightRingProximal", Some(30)),
    ("RightRingIntermediate", Some(40)),
    ("RightRingDistal", Some(41)),
    ("RightLittleProximal", Some(30)),
    ("RightLittleIntermediate", Some(43)),
    ("RightLittleDistal", Some(44)), // 45
    ("LeftUpperLeg", Some(0)),       // 46
    ("LeftLowerLeg", Some(46)),
    ("LeftFoot", Some(47)),
    ("LeftToes", Some(48)),     // 49
    ("RightUpperLeg", Some(0)), // 50
    ("RightLowerLeg", Some(50)),
    ("RightFoot", Some(51)),
    ("RightToes", Some(52)), // 53
];

pub const HIPS: usize = 0;
pub const SPINE: usize = 1;
pub const CHEST: usize = 2;
pub const UPPER_CHEST: usize = 3;
pub const NECK: usize = 4;
pub const HEAD: usize = 5;
pub const OJO: [usize; 2] = [6, 7];
/// por lado (0 = izquierda, 1 = derecha): hombro, brazo, antebrazo, mano
pub const HOMBRO: [usize; 2] = [8, 27];
pub const BRAZO: [usize; 2] = [9, 28];
pub const ANTEBRAZO: [usize; 2] = [10, 29];
pub const MANO: [usize; 2] = [11, 30];
/// primer hueso de los dedos (pulgar, índice, medio, anular, meñique; 3 cada uno)
pub const DEDOS: [usize; 2] = [12, 31];
pub const MUSLO: [usize; 2] = [46, 50];
pub const PIERNA: [usize; 2] = [47, 51];
pub const PIE: [usize; 2] = [48, 52];
pub const PUNTA: [usize; 2] = [49, 53];

/// Medidas que necesitan la ropa, el pelo y las animaciones.
#[derive(Debug, Clone)]
pub struct Esqueleto {
    /// posición de cada articulación (mundo, reposo)
    pub pos: Vec<V3>,
    /// final de los huesos hoja (punta de dedos, punta del pie, coronilla)
    pub fin: Vec<V3>,
    pub altura: f64,
    pub cintura_y: f64,
    pub cuello_y: f64,
    pub barbilla_y: f64,
    pub ojos_y: f64,
    pub boca_y: f64,
    pub cejas_y: f64,
    pub frente_z: f64,
    pub cabeza_c: V3,
    /// radios del cráneo
    pub craneo: V3,
    pub radio_ojo: f64,
    /// ancho de la cadera (media) y del pecho
    pub cadera_x: f64,
    pub pecho_x: f64,
    /// dirección del brazo en reposo, por lado
    pub dir_brazo: [V3; 2],
    /// normal de la palma (hacia el muslo y abajo), por lado
    pub palma: [V3; 2],
}

impl Esqueleto {
    /// Hijo principal (para el largo y la dirección de un hueso).
    pub fn punta(&self, i: usize) -> V3 {
        for (j, (_, p)) in HUESOS.iter().enumerate() {
            if *p == Some(i) && !matches!(j, 6 | 7 | 8 | 27 | 46 | 50) {
                if HUESOS[i].0.ends_with("Hand") {
                    // la mano apunta al dedo medio
                    return self.pos[i + 7];
                }
                return self.pos[j];
            }
        }
        self.fin[i]
    }
}

/// Lado: +1 izquierda (hacia +X), −1 derecha.
pub fn signo(lado: usize) -> f64 {
    if lado == 0 {
        1.0
    } else {
        -1.0
    }
}

pub struct Cuerpo {
    pub esq: Esqueleto,
    pub forma: Forma,
    /// solo la cabeza (sin orejas ni cuello): base del pelo, la barba y los sombreros
    pub cabeza: Forma,
}

fn el(c: V3, r: V3, hueso: usize, k: f64) -> Prim {
    Prim::nueva(Tipo::Elipsoide { c, r, b: Base::ID }, hueso, k)
}
fn elb(c: V3, r: V3, b: Base, hueso: usize, k: f64) -> Prim {
    Prim::nueva(Tipo::Elipsoide { c, r, b }, hueso, k)
}
fn co(a: V3, b: V3, ra: f64, rb: f64, hueso: usize, k: f64) -> Prim {
    Prim::nueva(Tipo::Cono { a, b, ra, rb }, hueso, k)
}

pub fn armar(p: &Personaje) -> Cuerpo {
    let h = p.f("altura_m");
    let s = p.f("sexo");
    let edad = ((p.f("edad") - 18.0) / 72.0).clamp(0.0, 1.0);
    let m = p.f("musculo") * (1.0 - 0.35 * edad);
    let g = (p.f("grasa") + 0.15 * edad).min(1.0);
    let c = p.f("complexion");
    let u = h; // unidad: la altura
    let ancho = 0.9 + 0.2 * c;
    let piernas = 1.0 + (p.f("piernas") - 0.5) * 0.1;
    let brazos = 1.0 + (p.f("brazos") - 0.5) * 0.1;
    let cab = 0.92 + 0.16 * p.f("cabeza");
    let cuello_f = 0.8 + 0.4 * p.f("cuello");

    // --- alturas de las articulaciones ---
    let tobillo_y = 0.043 * u;
    let rodilla_y = tobillo_y + 0.24 * u * piernas;
    let cadera_y = rodilla_y + 0.235 * u * piernas;
    let hips_y = cadera_y + 0.03 * u;
    let alto_cabeza = 0.13 * u * cab;
    let barbilla_y = u - alto_cabeza;
    let head_y = barbilla_y + 0.018 * u;
    let neck_y = head_y - 0.042 * u * cuello_f;
    let upper_y = neck_y - 0.065 * u;
    let chest_y = upper_y - (upper_y - hips_y) * 0.32;
    let spine_y = hips_y + (chest_y - hips_y) * 0.42;
    let encorvado = 0.012 * u * edad; // la espalda se adelanta un poco con los años

    let hombro_x =
        u * (0.108 - 0.01 * s) * (0.9 + 0.2 * p.f("hombros")) * (0.96 + 0.08 * c + 0.06 * m);
    let cadera_x = u
        * (0.05 + 0.007 * s)
        * (0.9 + 0.2 * p.f("cadera"))
        * (0.95 + 0.1 * c + (0.04 + 0.12 * s) * g);
    let hombro_y = neck_y - 0.022 * u;
    let a = 50f64.to_radians();
    let largo_brazo = 0.172 * u * brazos;
    let largo_ante = 0.148 * u * brazos;
    let palma_l = 0.058 * u;
    let palma_a = 0.048 * u * (0.95 + 0.1 * c);

    let mut pos = vec![[0.0; 3]; HUESOS.len()];
    let mut fin = vec![[0.0; 3]; HUESOS.len()];
    pos[HIPS] = [0.0, hips_y, 0.0];
    pos[SPINE] = [0.0, spine_y, 0.004 * u];
    pos[CHEST] = [0.0, chest_y, 0.0];
    pos[UPPER_CHEST] = [0.0, upper_y, -0.004 * u + encorvado * 0.5];
    pos[NECK] = [0.0, neck_y, -0.008 * u + encorvado];
    pos[HEAD] = [0.0, head_y, 0.0 + encorvado];
    fin[HEAD] = [0.0, u, encorvado];

    let cabeza_c = [0.0, barbilla_y + alto_cabeza * 0.56, 0.008 * u + encorvado];
    let craneo = mul([0.0425, 0.0545, 0.0555], u * cab);
    let ojos_y = barbilla_y + alto_cabeza * 0.5;
    let frente_z = cabeza_c[2] + craneo[2] * 0.93;
    let sep = u * 0.0185 * (0.9 + 0.2 * p.f("ojos_separacion")) * cab;
    let radio_ojo = 0.0072 * u * (0.95 + 0.1 * p.f("ojos_tamano")) * cab;
    for (lado, &o) in OJO.iter().enumerate() {
        pos[o] = [signo(lado) * sep, ojos_y, frente_z - radio_ojo * 1.75];
        fin[o] = add(pos[o], [0.0, 0.0, radio_ojo]);
    }

    let mut dir_brazo = [[0.0; 3]; 2];
    let mut palma = [[0.0; 3]; 2];
    for lado in 0..2 {
        let sx = signo(lado);
        let dir = [sx * a.cos(), -a.sin(), 0.0];
        let n = [-sx * a.sin(), -a.cos(), 0.0];
        let w = [0.0, 0.0, 1.0];
        dir_brazo[lado] = dir;
        palma[lado] = n;
        pos[HOMBRO[lado]] = [sx * 0.018 * u, hombro_y - 0.008 * u, 0.008 * u + encorvado];
        let hom = [sx * hombro_x, hombro_y, -0.004 * u + encorvado];
        pos[BRAZO[lado]] = hom;
        let codo = add(hom, mul(dir, largo_brazo));
        pos[ANTEBRAZO[lado]] = codo;
        let muneca = add(codo, mul(dir, largo_ante));
        pos[MANO[lado]] = muneca;
        // pulgar: sale de la muñeca hacia delante
        let base_p = add(
            add(muneca, mul(dir, 0.012 * u)),
            add(mul(w, 0.016 * u), mul(n, 0.006 * u)),
        );
        let dp = norm(add(add(mul(dir, 0.55), mul(w, 0.7)), mul(n, 0.25)));
        let lp = 0.05 * u;
        let d0 = DEDOS[lado];
        let mut q = base_p;
        for (k, f) in [0.42, 0.33, 0.25].iter().enumerate() {
            pos[d0 + k] = q;
            q = add(q, mul(dp, lp * f));
        }
        fin[d0 + 2] = q;
        // cuatro dedos desde el borde de la palma
        let largos = [0.92, 1.0, 0.94, 0.76];
        let off = [0.34, 0.11, -0.12, -0.33];
        for dedo in 0..4 {
            let base = add(add(muneca, mul(dir, palma_l)), mul(w, off[dedo] * palma_a));
            let ld = 0.047 * u * largos[dedo];
            let mut q = base;
            for (k, f) in [0.45, 0.3, 0.25].iter().enumerate() {
                pos[d0 + 3 + dedo * 3 + k] = q;
                q = add(q, mul(dir, ld * f));
            }
            fin[d0 + 3 + dedo * 3 + 2] = q;
        }
        // pierna
        let cad = [sx * cadera_x, cadera_y, 0.0];
        let rod = [sx * cadera_x * 1.02, rodilla_y, 0.006 * u];
        let tob = [sx * cadera_x * 1.04, tobillo_y, -0.006 * u];
        let bola = [sx * cadera_x * 1.1, 0.012 * u, 0.1 * u];
        pos[MUSLO[lado]] = cad;
        pos[PIERNA[lado]] = rod;
        pos[PIE[lado]] = tob;
        pos[PUNTA[lado]] = bola;
        fin[PUNTA[lado]] = [sx * cadera_x * 1.14, 0.01 * u, 0.142 * u];
    }

    let esq = Esqueleto {
        pos: pos.clone(),
        fin,
        altura: u,
        cintura_y: hips_y + 0.045 * u,
        cuello_y: neck_y,
        barbilla_y,
        ojos_y,
        boca_y: barbilla_y + alto_cabeza * 0.205,
        cejas_y: ojos_y + 0.0115 * u * cab,
        frente_z,
        cabeza_c,
        craneo,
        radio_ojo,
        cadera_x,
        pecho_x: hombro_x,
        dir_brazo,
        palma,
    };

    // ---------------- formas ----------------
    let mut f = Forma::default();
    let k = 0.025 * u;
    let gr = 1.0 + 0.45 * g; // grasa en el tronco
                             // pelvis y nalgas
    f.add(el(
        [0.0, hips_y - 0.012 * u, -0.004 * u],
        [cadera_x * 1.72 * gr.sqrt(), 0.062 * u, 0.058 * u * gr],
        HIPS,
        k,
    ));
    for lado in 0..2 {
        let sx = signo(lado);
        f.add(el(
            [sx * cadera_x * 0.78, cadera_y + 0.004 * u, -0.036 * u],
            [
                0.036 * u * (1.0 + 0.2 * s + 0.2 * g),
                0.05 * u,
                0.04 * u * (1.0 + 0.15 * s + 0.25 * g),
            ],
            HIPS,
            k,
        ));
    }
    // abdomen, cintura (más estrecha en mujeres) y barriga
    let cint = 1.0 - 0.13 * s * (1.0 - g);
    f.add(el(
        [0.0, spine_y, 0.006 * u],
        [
            0.078 * u * ancho * cint * gr,
            0.085 * u,
            0.056 * u * (1.0 + 0.55 * g),
        ],
        SPINE,
        k,
    ));
    if g > 0.25 {
        let b = (g - 0.25) / 0.75;
        f.add(el(
            [0.0, spine_y - 0.012 * u, 0.03 * u + 0.02 * u * b],
            mul([0.07, 0.068, 0.045 + 0.025 * b], u),
            SPINE,
            k * 1.6,
        ));
    }
    // caja torácica y hombros
    let pecho_r = [
        hombro_x * 0.86,
        0.105 * u,
        0.066 * u * (1.0 + 0.1 * m + 0.2 * g),
    ];
    f.add(el(add(pos[CHEST], [0.0, 0.03 * u, 0.0]), pecho_r, CHEST, k));
    f.add(el(
        add(pos[UPPER_CHEST], [0.0, 0.012 * u, -0.006 * u]),
        [hombro_x * 1.02, 0.04 * u, 0.056 * u],
        UPPER_CHEST,
        k,
    ));
    for lado in 0..2 {
        let sx = signo(lado);
        // trapecio: del cuello al hombro
        f.add(co(
            add(pos[NECK], [0.0, -0.004 * u, -0.006 * u]),
            add(pos[BRAZO[lado]], [-sx * 0.012 * u, 0.006 * u, -0.004 * u]),
            0.03 * u * (1.0 + 0.4 * m),
            0.026 * u,
            HOMBRO[lado],
            k,
        ));
        // pectorales
        if m > 0.15 && s < 0.9 {
            f.add(el(
                add(pos[UPPER_CHEST], [sx * 0.045 * u, -0.022 * u, 0.034 * u]),
                mul([0.048, 0.034, 0.022 + 0.012 * m], u),
                UPPER_CHEST,
                k,
            ));
        }
        // pecho femenino
        if s > 0.05 {
            let t = s * (0.45 + 0.9 * p.f("pecho")) * (1.0 + 0.3 * g);
            f.add(el(
                add(
                    pos[UPPER_CHEST],
                    [sx * 0.045 * u, -0.045 * u - 0.006 * u * t, 0.04 * u],
                ),
                mul([0.036, 0.034, 0.03], u * (0.55 + 0.45 * t)),
                UPPER_CHEST,
                k * 1.2,
            ));
        }
        // deltoides
        let hom = pos[BRAZO[lado]];
        let dir = dir_brazo[lado];
        f.add(elb(
            add(hom, mul(dir, 0.02 * u)),
            mul([0.031, 0.042, 0.031], u * (1.0 + 0.3 * m + 0.15 * g)),
            Base::de(dir, [0.0, 0.0, 1.0]),
            BRAZO[lado],
            k,
        ));
        // brazo, bíceps y tríceps
        let codo = pos[ANTEBRAZO[lado]];
        let gb = 1.0 + 0.35 * m + 0.4 * g - 0.1 * s;
        f.add(co(hom, codo, 0.028 * u * gb, 0.019 * u, BRAZO[lado], k));
        let mitad = lerp(hom, codo, 0.5);
        let delante = [0.0, 0.0, 1.0];
        f.add(elb(
            add(mitad, mul(delante, 0.012 * u)),
            mul([0.018, 0.05, 0.016 + 0.006 * m], u * gb),
            Base::de(dir, delante),
            BRAZO[lado],
            k,
        ));
        // antebrazo
        let mun = pos[MANO[lado]];
        f.add(co(
            codo,
            mun,
            0.021 * u * (1.0 + 0.2 * m + 0.2 * g),
            0.0135 * u,
            ANTEBRAZO[lado],
            k,
        ));
        f.add(elb(
            lerp(codo, mun, 0.28),
            mul([0.024, 0.045, 0.02], u * (1.0 + 0.25 * m)),
            Base::de(dir, delante),
            ANTEBRAZO[lado],
            k,
        ));
        // mano: palma y dedos
        let n = palma[lado];
        f.add(Prim::nueva(
            Tipo::Caja {
                c: add(mun, mul(dir, palma_l * 0.52)),
                m: [palma_a * 0.5, palma_l * 0.52, 0.0085 * u],
                r: 0.008 * u,
                b: Base([cross(dir, n), dir, n]),
            },
            MANO[lado],
            0.01 * u,
        ));
        f.add(elb(
            add(
                add(mun, mul(dir, palma_l * 0.32)),
                add(mul([0.0, 0.0, 1.0], palma_a * 0.3), mul(n, 0.006 * u)),
            ),
            mul([0.014, 0.022, 0.009], u),
            Base::de(dir, [0.0, 0.0, 1.0]),
            MANO[lado],
            0.01 * u,
        ));
        let d0 = DEDOS[lado];
        for dedo in 0..5 {
            let r0 = if dedo == 0 { 0.0068 } else { 0.0054 } * u;
            for kf in 0..3 {
                let i = d0 + dedo * 3 + kf;
                let b = if kf == 2 { esq.fin[i] } else { pos[i + 1] };
                let ra = r0 * (1.0 - 0.1 * kf as f64);
                f.add(co(pos[i], b, ra, ra * 0.88, i, 0.004 * u));
            }
        }
        // pierna: muslo, cuádriceps, rodilla, gemelo, tobillo y pie
        let cad = pos[MUSLO[lado]];
        let rod = pos[PIERNA[lado]];
        let tob = pos[PIE[lado]];
        let gm = 1.0 + (0.15 + 0.3 * s) * g + 0.1 * m + 0.06 * s;
        // las dos piernas no se funden entre sí: unión menos suave
        let kp = if lado == 0 { k } else { 0.008 * u };
        f.add(co(
            add(cad, [sx * 0.004 * u, 0.0, 0.0]),
            rod,
            0.047 * u * gm * ancho,
            0.034 * u,
            MUSLO[lado],
            kp,
        ));
        f.add(elb(
            add(lerp(cad, rod, 0.42), [0.0, 0.0, 0.014 * u]),
            mul([0.034, 0.09, 0.03 + 0.006 * m], u * gm),
            Base::de(sub(cad, rod), [1.0, 0.0, 0.0]),
            MUSLO[lado],
            kp,
        ));
        f.add(el(
            add(rod, [0.0, 0.0, 0.012 * u]),
            mul([0.028, 0.03, 0.024], u),
            PIERNA[lado],
            kp,
        ));
        f.add(co(
            rod,
            tob,
            0.034 * u * (1.0 + 0.2 * g),
            0.02 * u,
            PIERNA[lado],
            kp,
        ));
        f.add(el(
            add(lerp(rod, tob, 0.3), [0.0, 0.0, -0.016 * u]),
            mul(
                [0.032, 0.07, 0.03 + 0.006 * m],
                u * (1.0 + 0.25 * g + 0.15 * m),
            ),
            PIERNA[lado],
            k,
        ));
        f.add(el(tob, mul([0.02, 0.022, 0.022], u), PIE[lado], k * 0.6));
        let talon = add(tob, [0.0, -0.022 * u, -0.022 * u]);
        let bola = pos[PUNTA[lado]];
        f.add(co(
            talon,
            add(bola, [0.0, 0.004 * u, 0.0]),
            0.022 * u,
            0.02 * u,
            PIE[lado],
            k * 0.7,
        ));
        f.add(Prim::nueva(
            Tipo::Caja {
                c: lerp(talon, bola, 0.55),
                m: [0.024 * u, 0.012 * u, len(sub(bola, talon)) * 0.5],
                r: 0.011 * u,
                b: Base::de([0.0, 1.0, 0.0], [1.0, 0.0, 0.0]),
            },
            PIE[lado],
            k * 0.6,
        ));
        f.add(Prim::nueva(
            Tipo::Caja {
                c: lerp(bola, esq.fin[PUNTA[lado]], 0.4),
                m: [0.024 * u, 0.009 * u, 0.026 * u],
                r: 0.008 * u,
                b: Base::ID,
            },
            PUNTA[lado],
            k * 0.5,
        ));
    }
    // cuello
    let gc = (1.0 + 0.25 * m * (1.0 - s) + 0.3 * g) * (1.1 - 0.2 * p.f("cuello") * 0.5);
    f.add(co(
        add(pos[NECK], [0.0, -0.01 * u, 0.0]),
        add(pos[HEAD], [0.0, 0.01 * u, -0.004 * u]),
        0.034 * u * gc,
        0.03 * u * gc,
        NECK,
        k,
    ));

    // ---------------- cabeza ----------------
    let mut cb = Forma::default();
    let kc = 0.012 * u;
    cb.add(el(cabeza_c, craneo, HEAD, kc));
    let mand = 0.9 + 0.22 * p.f("mandibula") + 0.08 * (1.0 - s);
    let cara_c = [
        0.0,
        barbilla_y + alto_cabeza * 0.27,
        cabeza_c[2] + 0.018 * u,
    ];
    cb.add(el(
        cara_c,
        mul([0.03 * mand, 0.04, 0.045], u * cab),
        HEAD,
        kc * 1.6,
    ));
    // mentón
    let men = p.f("menton");
    cb.add(el(
        [
            0.0,
            barbilla_y + 0.012 * u * cab,
            frente_z - 0.008 * u + 0.006 * u * men,
        ],
        mul([0.014 + 0.004 * (1.0 - s), 0.012, 0.012], u * cab),
        HEAD,
        kc,
    ));
    // pómulos
    let pom = 0.6 + 0.8 * p.f("pomulos");
    for lado in 0..2 {
        cb.add(el(
            [
                signo(lado) * 0.028 * u * cab,
                ojos_y - 0.016 * u,
                frente_z - 0.012 * u,
            ],
            mul([0.011, 0.007, 0.008], u * cab * pom.sqrt()),
            HEAD,
            kc * 1.8,
        ));
    }
    // mejillas (rellenan bajo los pómulos)
    for lado in 0..2 {
        cb.add(el(
            [
                signo(lado) * 0.026 * u * cab,
                esq.boca_y + 0.012 * u,
                frente_z - 0.022 * u,
            ],
            mul([0.014, 0.017, 0.013], u * cab * (1.0 + 0.2 * g)),
            HEAD,
            kc * 1.5,
        ));
    }
    // arco de las cejas
    cb.add(el(
        [0.0, esq.cejas_y + 0.002 * u, frente_z - 0.004 * u],
        mul([0.034, 0.008 + 0.002 * (1.0 - s), 0.01], u * cab),
        HEAD,
        kc,
    ));
    // nariz
    let nl = 0.85 + 0.3 * p.f("nariz_largo");
    let nw = 0.85 + 0.35 * p.f("nariz_ancho");
    let puente = [0.0, ojos_y - 0.002 * u, frente_z + 0.002 * u];
    let punta = [
        0.0,
        ojos_y - 0.03 * u * nl * cab,
        frente_z + 0.014 * u * nl * cab,
    ];
    cb.add(co(
        puente,
        punta,
        0.0042 * u * nw,
        0.0065 * u * nw,
        HEAD,
        0.006 * u,
    ));
    for lado in 0..2 {
        cb.add(el(
            add(
                punta,
                [signo(lado) * 0.0075 * u * nw, -0.003 * u, -0.007 * u],
            ),
            mul([0.0055 * nw, 0.0045, 0.0055], u),
            HEAD,
            0.004 * u,
        ));
    }
    // labios y comisura
    let bw = 0.9 + 0.25 * p.f("boca_ancho");
    let lab = 0.7 + 0.6 * p.f("labios") + 0.15 * s;
    let boca_z = frente_z - 0.004 * u;
    cb.add(el(
        [0.0, esq.boca_y + 0.0035 * u, boca_z],
        mul([0.0135 * bw, 0.0034 * lab, 0.0055], u * cab),
        HEAD,
        0.004 * u,
    ));
    cb.add(el(
        [0.0, esq.boca_y - 0.004 * u, boca_z - 0.0005 * u],
        mul([0.012 * bw, 0.0042 * lab, 0.0058], u * cab),
        HEAD,
        0.004 * u,
    ));
    // cuencas de los ojos
    for &o in &OJO {
        cb.add(
            el(
                add(pos[o], [0.0, 0.0006 * u, radio_ojo * 0.65]),
                [radio_ojo * 1.3, radio_ojo * 0.84, radio_ojo * 1.25],
                HEAD,
                0.003 * u,
            )
            .resta(),
        );
    }
    // la cabeza va al cuerpo, más las orejas
    for pr in &cb.prims {
        f.add(*pr);
    }
    let or = 0.8 + 0.4 * p.f("orejas");
    for lado in 0..2 {
        let sx = signo(lado);
        f.add(elb(
            [
                sx * (craneo[0] * 0.98),
                ojos_y - 0.006 * u,
                cabeza_c[2] - 0.006 * u,
            ],
            mul([0.0045, 0.017 * or, 0.011 * or], u * cab),
            Base::de([0.0, 1.0, -0.25], [1.0, 0.0, 0.0]),
            HEAD,
            0.004 * u,
        ));
    }
    Cuerpo {
        esq,
        forma: f,
        cabeza: cb,
    }
}

/// Dirección del hueso en reposo (de su articulación a la punta).
pub fn direccion(e: &Esqueleto, i: usize) -> V3 {
    norm(sub(e.punta(i), e.pos[i]))
}
