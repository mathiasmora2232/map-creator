-- Carpetas y juegos (docs/DISENO_CARPETAS.md y docs/DISENO_JUEGOS.md). Un juego es una carpeta con es_juego: sus mapas son los
-- niveles en orden y sus assets los recursos. La carpeta junta también conversaciones del asistente, instrucciones y archivos.
CREATE TABLE carpetas (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id    uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    es_juego      boolean NOT NULL DEFAULT false,
    nombre        text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 120),          -- en un juego, su título
    subtitulo     text NOT NULL DEFAULT '' CHECK (length(subtitulo) <= 200),
    descripcion   text NOT NULL DEFAULT '' CHECK (length(descripcion) <= 4000),
    icono         text NOT NULL DEFAULT '' CHECK (length(icono) <= 16),
    instrucciones text NOT NULL DEFAULT '' CHECK (length(instrucciones) <= 8000),   -- lo que lee el asistente (reglas del juego)
    archivada     timestamptz,
    creado        timestamptz NOT NULL DEFAULT now(),
    actualizado   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX carpetas_usuario ON carpetas (usuario_id, actualizado DESC);

-- Mapas de una carpeta. En un juego cada uno es un nivel (orden 1, 2, 3…) y un mapa está en un solo juego (índice parcial).
CREATE TABLE carpeta_mapas (
    carpeta_id   uuid NOT NULL REFERENCES carpetas (id) ON DELETE CASCADE,
    proyecto_id  uuid NOT NULL REFERENCES proyectos (id) ON DELETE CASCADE,
    juego        boolean NOT NULL DEFAULT false,
    orden        integer NOT NULL DEFAULT 0,
    nombre       text NOT NULL DEFAULT '' CHECK (length(nombre) <= 120),
    subtitulo    text NOT NULL DEFAULT '' CHECK (length(subtitulo) <= 200),
    descripcion  text NOT NULL DEFAULT '' CHECK (length(descripcion) <= 4000),
    objetivo     text NOT NULL DEFAULT '' CHECK (length(objetivo) <= 1000),
    creado       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (carpeta_id, proyecto_id)
);
CREATE UNIQUE INDEX carpeta_mapas_un_juego ON carpeta_mapas (proyecto_id) WHERE juego;

-- Assets de una carpeta (en un juego, sus recursos; los personajes son assets de categoría «personaje»).
CREATE TABLE carpeta_assets (
    carpeta_id   uuid NOT NULL REFERENCES carpetas (id) ON DELETE CASCADE,
    asset_id     uuid NOT NULL REFERENCES biblioteca_assets (id) ON DELETE CASCADE,
    anadido_por  text NOT NULL DEFAULT 'persona' CHECK (anadido_por IN ('persona', 'ia')),
    creado       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (carpeta_id, asset_id)
);

-- Archivos de referencia para el asistente (imágenes, PDF): los mismos adjuntos del chat.
CREATE TABLE carpeta_adjuntos (
    carpeta_id   uuid NOT NULL REFERENCES carpetas (id) ON DELETE CASCADE,
    adjunto_id   uuid NOT NULL REFERENCES asistente_adjuntos (id) ON DELETE CASCADE,
    orden        integer NOT NULL DEFAULT 0,
    PRIMARY KEY (carpeta_id, adjunto_id)
);

-- Conversaciones por carpeta y qué archivos de la carpeta ya vio cada una (se mandan una sola vez).
ALTER TABLE asistente_sesiones ADD COLUMN carpeta_id uuid REFERENCES carpetas (id) ON DELETE SET NULL;
ALTER TABLE asistente_sesiones ADD COLUMN carpeta_vistos uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX asistente_sesiones_carpeta ON asistente_sesiones (carpeta_id);
