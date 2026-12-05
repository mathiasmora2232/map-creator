-- Adjuntos del chat del asistente (imágenes, PDF y modelos). Privados de quien los sube. El archivo está en disco (_adjuntos/);
-- en la conversación queda solo una referencia por id. Un modelo además es un asset privado (asset_id); una imagen puede ser también
-- una textura propia (textura_id).
CREATE TABLE asistente_adjuntos (
    id         uuid PRIMARY KEY,
    usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    nombre     text NOT NULL CHECK (length(nombre) <= 120),
    clase      text NOT NULL CHECK (clase IN ('imagen', 'pdf', 'modelo')),
    mime       text NOT NULL DEFAULT '',
    archivo    text,
    bytes      integer NOT NULL DEFAULT 0,
    ancho      integer,
    alto       integer,
    paginas    integer,
    mini       text,
    asset_id   uuid REFERENCES biblioteca_assets (id) ON DELETE SET NULL,
    textura_id uuid REFERENCES texturas (id) ON DELETE SET NULL,
    usado      boolean NOT NULL DEFAULT false,
    creado     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asistente_adjuntos_usuario ON asistente_adjuntos (usuario_id, creado DESC);
