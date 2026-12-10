//! Registro de las operaciones del motor: nombre, familia, descripción y esquema JSON de sus parámetros (sin «op», que es el nombre).
//! El MCP arma con esto `listar_operaciones` y valida `aplicar_operaciones`; una operación nueva va aquí y en `ejecutar` (mod.rs).

/// (nombre, familia, descripción, esquema JSON de los parámetros)
pub const REGISTRO: &[(&str, &str, &str, &str)] = &[
    (
        "mover",
        "transformar",
        "Mueve objetos. x, y, z: valor nuevo en metros (número) o relativo («+20», «-1.5»); dx, dy, dz: desplazamiento en metros.",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"},"description":"ids de los objetos"},"x":{"type":["number","string"],"description":"m o «+n»"},"y":{"type":["number","string"]},"z":{"type":["number","string"]},"dx":{"type":"number","description":"m"},"dy":{"type":"number"},"dz":{"type":"number"}},"required":["ids"]}"#,
    ),
    (
        "girar",
        "transformar",
        "Gira objetos en planta grados (positivo = antihorario visto desde arriba) alrededor del centro de la selección (pivote «centro»), de cada uno («propio») o de un punto [x, z].",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}},"grados":{"type":"number","description":"grados"},"pivote":{"description":"«centro» (por defecto), «propio» o [x, z] en m","oneOf":[{"type":"string","enum":["centro","propio"]},{"type":"array","items":{"type":"number"},"minItems":2,"maxItems":2}]}},"required":["ids","grados"]}"#,
    ),
    (
        "escalar",
        "transformar",
        "Escala la selección por un lado: deja el eje (x ancho, y alto, z fondo) en valor metros o súmale «+20», con el lado ancla quieto (min = izquierda/abajo/atrás, centro, max = derecha/arriba/delante). Un objeto usa sus propios ejes; varios, los del mapa. Los suelos, techos y plataformas escalan sus puntos. Alternativa: factores [fx, fy, fz] con ancla [ax, ay, az] entre -1 y 1.",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}},"eje":{"type":"string","enum":["x","y","z"]},"valor":{"type":["number","string"],"description":"medida total en m, o «+20» / «-3» para sumar"},"ancla":{"description":"lado que queda quieto: min, centro o max (por defecto min); con factores, [ax, ay, az]","oneOf":[{"type":"string","enum":["min","centro","max"]},{"type":"array","items":{"type":"number"},"minItems":3,"maxItems":3}]},"factores":{"type":"array","items":{"type":"number","exclusiveMinimum":0},"minItems":3,"maxItems":3}},"required":["ids"]}"#,
    ),
    (
        "editar",
        "propiedades",
        "Cambia datos (número, «+n» relativo, texto, o null para quitar), props, nombre o capa de objetos. No cambia el enlace a una pieza (props.pieza).",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}},"datos":{"type":"object","description":"campos de datos: sx, sy, sz (m), color (#rrggbb), material…"},"props":{"type":"object"},"nombre":{"type":"string"},"capa":{"type":"string","description":"id o nombre de la capa"}},"required":["ids"]}"#,
    ),
    (
        "mover_vertice",
        "vertices",
        "Mueve un punto de un suelo, techo plano o plataforma. indice desde 0; x, z en metros del mapa (número o «+n»), o dx, dz. Una plataforma rectangular pasa sola a polígono.",
        r#"{"type":"object","properties":{"id":{"type":"string"},"indice":{"type":"integer","minimum":0},"x":{"type":["number","string"]},"z":{"type":["number","string"]},"dx":{"type":"number"},"dz":{"type":"number"}},"required":["id","indice"]}"#,
    ),
    (
        "insertar_vertice",
        "vertices",
        "Añade un punto en la arista «arista» (del punto arista al siguiente): a la fracción t (0-1, por defecto 0.5) o en x, z (m). Devuelve el índice del punto nuevo.",
        r#"{"type":"object","properties":{"id":{"type":"string"},"arista":{"type":"integer","minimum":0},"t":{"type":"number","minimum":0,"maximum":1},"x":{"type":"number"},"z":{"type":"number"}},"required":["id","arista"]}"#,
    ),
    (
        "quitar_vertice",
        "vertices",
        "Quita un punto (la forma necesita al menos 3).",
        r#"{"type":"object","properties":{"id":{"type":"string"},"indice":{"type":"integer","minimum":0}},"required":["id","indice"]}"#,
    ),
    (
        "forma",
        "vertices",
        "Cambia la forma de un suelo, techo plano o plataforma por una paramétrica del mismo tamaño y centro: rectangulo (ancho, fondo en m), poligono (lados 3-64), estrella (puntas 3-32, interno % del radio), triangulo, redondear (radio en m, segmentos 2-12).",
        r#"{"type":"object","properties":{"id":{"type":"string"},"forma":{"type":"string","enum":["rectangulo","poligono","estrella","triangulo","redondear"]},"ancho":{"type":"number"},"fondo":{"type":"number"},"lados":{"type":"integer"},"puntas":{"type":"integer"},"interno":{"type":"number"},"radio":{"type":"number"},"segmentos":{"type":"integer"}},"required":["id","forma"]}"#,
    ),
    (
        "a_poligono",
        "vertices",
        "Convierte una plataforma rectangular en polígono (mismo sitio y medidas) para editar sus puntos.",
        r#"{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}"#,
    ),
    (
        "duplicar",
        "organizar",
        "Duplica objetos desplazados dx, dz metros (por defecto 2, 0) tantas copias como diga copias (1-50). Las puertas siguen en su pared; una copia de pieza pasa a ser otra copia.",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}},"dx":{"type":"number"},"dz":{"type":"number"},"copias":{"type":"integer","minimum":1,"maximum":50}},"required":["ids"]}"#,
    ),
    (
        "borrar",
        "organizar",
        "Borra objetos; las puertas, ventanas y huecos de una pared borrada se van con ella y salen de sus grupos.",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}}},"required":["ids"]}"#,
    ),
    (
        "agrupar",
        "organizar",
        "Agrupa objetos (al menos 2) para moverlos juntos. Devuelve el id del grupo.",
        r#"{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"}},"nombre":{"type":"string"}},"required":["ids"]}"#,
    ),
    (
        "desagrupar",
        "organizar",
        "Deshace un grupo (los objetos se quedan).",
        r#"{"type":"object","properties":{"grupo":{"type":"string"}},"required":["grupo"]}"#,
    ),
    (
        "crear_capa",
        "capas",
        "Crea una capa (nombre, color #rrggbb, visible, bloqueada, orden). Devuelve su id.",
        r#"{"type":"object","properties":{"nombre":{"type":"string","maxLength":60},"color":{"type":"string","pattern":"^#[0-9a-fA-F]{6}$"},"visible":{"type":"boolean"},"bloqueada":{"type":"boolean"},"orden":{"type":"number"}},"required":["nombre"]}"#,
    ),
    (
        "editar_capa",
        "capas",
        "Cambia una capa (id o nombre): nombre, color, visible, bloqueada, orden.",
        r#"{"type":"object","properties":{"capa":{"type":"string"},"nombre":{"type":"string","maxLength":60},"color":{"type":"string","pattern":"^#[0-9a-fA-F]{6}$"},"visible":{"type":"boolean"},"bloqueada":{"type":"boolean"},"orden":{"type":"number"}},"required":["capa"]}"#,
    ),
    (
        "borrar_capa",
        "capas",
        "Borra una capa; sus objetos pasan a destino (otra capa, por defecto «General»).",
        r#"{"type":"object","properties":{"capa":{"type":"string"},"destino":{"type":"string"}},"required":["capa"]}"#,
    ),
    (
        "insertar_pieza",
        "piezas",
        "Pone una copia enlazada de una pieza en x, z (m), y opcional, giro en grados. Devuelve la copia (ins) y los ids.",
        r#"{"type":"object","properties":{"pieza":{"type":"string"},"x":{"type":"number"},"z":{"type":"number"},"y":{"type":"number"},"giro":{"type":"number"},"capa":{"type":"string"}},"required":["pieza","x","z"]}"#,
    ),
    (
        "actualizar_copias",
        "piezas",
        "Pone la versión de ahora de la pieza en sus copias viejas del mapa, en su sitio. Las copias con cambios locales no se tocan (salen en saltadas) salvo con forzar. ins: solo esa copia.",
        r#"{"type":"object","properties":{"pieza":{"type":"string"},"forzar":{"type":"boolean"},"ins":{"type":"string"}},"required":["pieza"]}"#,
    ),
    (
        "revertir_copia",
        "piezas",
        "Deja una copia (ins, o el id de uno de sus objetos) igual que su pieza: se pierden sus cambios locales.",
        r#"{"type":"object","properties":{"ins":{"type":"string"},"id":{"type":"string"}}}"#,
    ),
    (
        "desvincular_copia",
        "piezas",
        "Quita el enlace de una copia con su pieza: sigue agrupada, pero ya no se actualiza.",
        r#"{"type":"object","properties":{"ins":{"type":"string"},"id":{"type":"string"}}}"#,
    ),
    (
        "aplicar_copia",
        "piezas",
        "Lleva una copia (con sus cambios locales) a la pieza original como versión nueva (solo si la pieza es tuya). Las demás copias podrán actualizarse.",
        r#"{"type":"object","properties":{"ins":{"type":"string"},"id":{"type":"string"}}}"#,
    ),
];

/// El registro en JSON: `[{nombre, familia, descripcion, esquema}]`.
pub fn registro_json() -> String {
    let mut s = String::from("[");
    for (i, (n, f, d, e)) in REGISTRO.iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str("{\"nombre\":");
        super::valor::escribir_texto(&mut s, n);
        s.push_str(",\"familia\":");
        super::valor::escribir_texto(&mut s, f);
        s.push_str(",\"descripcion\":");
        super::valor::escribir_texto(&mut s, d);
        s.push_str(",\"esquema\":");
        s.push_str(e);
        s.push('}');
    }
    s.push(']');
    s
}
