-- MCP de administración y desarrollo (/mcp/admin, docs/mcp/ADMIN.md, encargo en docs/mcp/ENCARGO_ADMIN.md).

-- Tokens de desarrollo «mcadm_…»: solo los crea un administrador desde Administración. Solo se guarda el sha256. Vencen siempre (30 días
-- como mucho), se pueden revocar y limitar por IP, y llevan scopes finos. Si su dueño deja de ser admin o se suspende, dejan de servir.
CREATE TABLE IF NOT EXISTS tokens_admin (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id  uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,     -- dueño (el admin que lo creó)
    nombre      text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 60),
    hash        bytea NOT NULL UNIQUE,
    prefijo     text NOT NULL,
    scopes      text[] NOT NULL,
    ips         text[] NOT NULL DEFAULT '{}',                                 -- IP o redes (CIDR); vacío = cualquiera
    vence       timestamptz NOT NULL,
    creado      timestamptz NOT NULL DEFAULT now(),
    ultimo_uso  timestamptz,
    ultima_ip   text,
    revocado    timestamptz,
    CHECK (vence <= creado + interval '30 days 1 minute')
);
CREATE INDEX IF NOT EXISTS tokens_admin_usuario ON tokens_admin (usuario_id);

-- OAuth con el scope «admin» (solo cuentas con rol admin)
ALTER TABLE oauth_conexiones ADD COLUMN IF NOT EXISTS admin boolean NOT NULL DEFAULT false;
ALTER TABLE oauth_codigos ADD COLUMN IF NOT EXISTS admin boolean NOT NULL DEFAULT false;

-- Ajustes que se cambian en caliente (editar_configuracion): pisan el valor del .env mientras estén aquí. Lo demás vive en el .env.
CREATE TABLE IF NOT EXISTS ajustes (
    clave       text PRIMARY KEY,
    valor       jsonb NOT NULL,
    actualizado timestamptz NOT NULL DEFAULT now(),
    por         uuid REFERENCES usuarios (id) ON DELETE SET NULL
);
