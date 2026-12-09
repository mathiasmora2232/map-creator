-- Piezas reutilizables (docs/DISENO_PIEZAS.md): una selección guardada para insertarla en cualquier mapa o asset.
CREATE TABLE piezas (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dueno        uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    nombre       text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
    categoria    text NOT NULL DEFAULT 'general' CHECK (length(categoria) BETWEEN 1 AND 40),
    etiquetas    text[] NOT NULL DEFAULT '{}',
    descripcion  text NOT NULL DEFAULT '' CHECK (length(descripcion) <= 500),
    origen       text NOT NULL CHECK (origen IN ('mapa', 'modelo')),
    contenido    jsonb NOT NULL,                  -- {objetos: [{tipo, datos, props}], partes: [Pieza del creador]}
    tamano       jsonb,                           -- [x, y, z] en metros
    miniatura    text,                            -- data URL (PNG o SVG), pequeña
    version      integer NOT NULL DEFAULT 1,      -- sube con cada cambio del contenido (las copias guardan la suya)
    publicada    boolean NOT NULL DEFAULT false,  -- visible para todas las cuentas con la sección «Piezas»
    usos         integer NOT NULL DEFAULT 0,
    creado       timestamptz NOT NULL DEFAULT now(),
    actualizado  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX piezas_dueno ON piezas (dueno, actualizado DESC);
CREATE INDEX piezas_publicadas ON piezas (publicada, usos DESC) WHERE publicada;
