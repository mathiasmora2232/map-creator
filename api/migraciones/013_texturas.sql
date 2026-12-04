-- Texturas que sube cada persona para sus assets. Privadas hasta que publica un asset que las usa (publicada = true).
-- Las imágenes se guardan recomprimidas, sin metadatos (api/app/texturas.py).
CREATE TABLE texturas (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    autor_id     uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    nombre       text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
    archivo      text NOT NULL,          -- color (JPEG) dentro de la carpeta de archivos
    archivo_normal text,                 -- relieve (JPEG)
    ancho        integer NOT NULL,
    alto         integer NOT NULL,
    bytes        bigint NOT NULL DEFAULT 0,
    color_medio  text NOT NULL DEFAULT '#999999',
    publicada    boolean NOT NULL DEFAULT false,
    creado       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX texturas_autor ON texturas (autor_id, creado DESC);
