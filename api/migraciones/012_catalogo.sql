-- Catálogo de assets: ficha completa, estados (borrador, guardado, archivado, papelera), versiones fijas al publicar,
-- catálogo de cada persona (referencia a una versión), duplicados con crédito y reportes. Mapas: retirar por un admin.
-- Publicar = visibilidad 'publica': solo lo ven las personas con cuenta (todas las rutas piden sesión).

ALTER TABLE biblioteca_assets
    ADD COLUMN estado text NOT NULL DEFAULT 'guardado' CHECK (estado IN ('borrador', 'guardado', 'archivado', 'papelera')),
    ADD COLUMN subcategoria text NOT NULL DEFAULT '' CHECK (length(subcategoria) <= 40),
    ADD COLUMN uso text NOT NULL DEFAULT '' CHECK (length(uso) <= 30),
    ADD COLUMN apoyo text NOT NULL DEFAULT '' CHECK (apoyo IN ('', 'suelo', 'pared', 'techo', 'mesa', 'agua')),
    ADD COLUMN estilo text NOT NULL DEFAULT '' CHECK (length(estilo) <= 40),
    ADD COLUMN materiales text[] NOT NULL DEFAULT '{}',
    ADD COLUMN licencia text NOT NULL DEFAULT 'cc-by' CHECK (licencia IN ('cc-by', 'cc-by-sa', 'cc0', 'sin-copias')),
    ADD COLUMN version integer NOT NULL DEFAULT 0,          -- última versión publicada (0 = nunca)
    ADD COLUMN origen_id uuid REFERENCES biblioteca_assets (id) ON DELETE SET NULL,
    ADD COLUMN origen_autor text NOT NULL DEFAULT '',
    ADD COLUMN retirado boolean NOT NULL DEFAULT false,     -- lo retiró un administrador
    ADD COLUMN papelera_desde timestamptz;

CREATE TABLE asset_versiones (
    asset_id   uuid NOT NULL REFERENCES biblioteca_assets (id) ON DELETE CASCADE,
    version    integer NOT NULL,
    nombre     text NOT NULL,
    archivo    text NOT NULL,
    piezas     jsonb,
    mini       text,
    tamano_m   jsonb,
    bytes      bigint NOT NULL DEFAULT 0,
    creado     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (asset_id, version)
);

CREATE TABLE catalogo_usuario (
    usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    asset_id   uuid NOT NULL REFERENCES biblioteca_assets (id) ON DELETE CASCADE,
    version    integer NOT NULL,
    anadido    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, asset_id)
);

CREATE TABLE reportes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo        text NOT NULL CHECK (tipo IN ('asset', 'mapa')),
    objeto_id   uuid NOT NULL,
    usuario_id  uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    motivo      text NOT NULL CHECK (length(motivo) BETWEEN 1 AND 500),
    creado      timestamptz NOT NULL DEFAULT now(),
    resuelto    timestamptz,
    resolucion  text CHECK (resolucion IN ('retirado', 'descartado'))
);
CREATE INDEX reportes_abiertos ON reportes (creado DESC) WHERE resuelto IS NULL;

ALTER TABLE plantillas ADD COLUMN retirado boolean NOT NULL DEFAULT false;

-- Lo que ya estaba publicado pasa a tener su versión 1 (el mismo archivo).
INSERT INTO asset_versiones (asset_id, version, nombre, archivo, piezas, mini, tamano_m, bytes)
    SELECT id, 1, nombre, archivo, piezas, mini, tamano_m, bytes FROM biblioteca_assets WHERE visibilidad = 'publica' AND autor_id IS NOT NULL;
UPDATE biblioteca_assets SET version = 1 WHERE visibilidad = 'publica' AND autor_id IS NOT NULL;
