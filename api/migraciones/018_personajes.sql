-- Personajes: cuerpo, cara, ropa, colores y accesorios en un JSON pequeño (`parametros`, ~2 KB; la tabla de rangos es
-- nucleo/src/personaje/parametros.json). El GLB con piel, esqueleto y animaciones lo arma el motor (Rust → WASM) en el navegador y lo
-- sube al guardar: si la IA cambia los parámetros, `archivo` queda vacío hasta que alguien lo abre (la página lo vuelve a armar).
-- Igual que los assets: privados al crearlos, publicar = compartir con quien tiene cuenta y guarda una versión fija; cada guardado
-- queda en el historial para volver atrás. Los de la base (autor_id NULL) salen de api/personajes/*.json al arrancar.

CREATE TABLE personajes (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    autor_id     uuid REFERENCES usuarios (id) ON DELETE CASCADE,
    clave        text UNIQUE,                                   -- los de la base: «base/<archivo>»
    nombre       text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
    descripcion  text NOT NULL DEFAULT '' CHECK (length(descripcion) <= 500),
    parametros   jsonb NOT NULL,
    archivo      text,                                          -- GLB (en OO_DIR_ARCHIVOS) o NULL si hay que armarlo
    mini         text,                                          -- miniatura (data URL)
    bytes        bigint NOT NULL DEFAULT 0,
    visibilidad  text NOT NULL DEFAULT 'privada' CHECK (visibilidad IN ('privada', 'publica')),
    version      integer NOT NULL DEFAULT 0,                    -- última versión publicada (0 = nunca)
    estado       text NOT NULL DEFAULT 'guardado' CHECK (estado IN ('guardado', 'papelera')),
    usos         integer NOT NULL DEFAULT 0,
    creado       timestamptz NOT NULL DEFAULT now(),
    actualizado  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX personajes_autor ON personajes (autor_id, actualizado DESC);

CREATE TABLE personaje_historial (
    personaje_id uuid NOT NULL REFERENCES personajes (id) ON DELETE CASCADE,
    n            integer NOT NULL,
    nombre       text NOT NULL,
    parametros   jsonb NOT NULL,
    mini         text,
    origen       text NOT NULL DEFAULT 'creador' CHECK (origen IN ('inicio', 'creador', 'asistente', 'volver')),
    nota         text NOT NULL DEFAULT '' CHECK (length(nota) <= 200),
    creado       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (personaje_id, n)
);

CREATE TABLE personaje_versiones (
    personaje_id uuid NOT NULL REFERENCES personajes (id) ON DELETE CASCADE,
    version      integer NOT NULL,
    nombre       text NOT NULL,
    parametros   jsonb NOT NULL,
    archivo      text NOT NULL,
    mini         text,
    bytes        bigint NOT NULL DEFAULT 0,
    creado       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (personaje_id, version)
);
