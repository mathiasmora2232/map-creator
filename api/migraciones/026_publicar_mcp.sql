-- Publicar desde el MCP (docs/mcp/ENCARGO_PUBLICAR.md): un permiso aparte en cada token personal y en cada conexión OAuth, apagado por
-- defecto; la persona lo activa en Cuenta → Conexiones. Y el historial de publicaciones de modelos, piezas y personajes (web y MCP).
ALTER TABLE tokens_api ADD COLUMN IF NOT EXISTS publicar boolean NOT NULL DEFAULT false;
ALTER TABLE oauth_conexiones ADD COLUMN IF NOT EXISTS publicar boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS asset_publicaciones (
    id          bigserial PRIMARY KEY,
    clase       text NOT NULL CHECK (clase IN ('modelo', 'pieza', 'personaje')),
    asset_id    uuid NOT NULL,                 -- biblioteca_assets, piezas o personajes según la clase
    accion      text NOT NULL CHECK (accion IN ('publicar', 'despublicar', 'actualizar')),
    version     integer,                       -- la versión pública que queda (modelos y personajes; piezas: su versión)
    usuario_id  uuid REFERENCES usuarios (id) ON DELETE SET NULL,
    via         text NOT NULL DEFAULT 'web' CHECK (via IN ('web', 'mcp')),
    creado      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asset_publicaciones_asset ON asset_publicaciones (asset_id, creado DESC);

-- fecha de la publicación vigente (la de la versión pública)
ALTER TABLE biblioteca_assets ADD COLUMN IF NOT EXISTS publicado_en timestamptz;
ALTER TABLE piezas ADD COLUMN IF NOT EXISTS publicado_en timestamptz;
ALTER TABLE personajes ADD COLUMN IF NOT EXISTS publicado_en timestamptz;
UPDATE biblioteca_assets a SET publicado_en = v.creado FROM asset_versiones v
 WHERE v.asset_id = a.id AND v.version = a.version AND a.visibilidad = 'publica' AND a.publicado_en IS NULL;
UPDATE personajes p SET publicado_en = v.creado FROM personaje_versiones v
 WHERE v.personaje_id = p.id AND v.version = p.version AND p.visibilidad = 'publica' AND p.publicado_en IS NULL;
UPDATE piezas SET publicado_en = actualizado WHERE publicada AND publicado_en IS NULL;
