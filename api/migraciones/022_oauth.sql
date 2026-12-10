-- OAuth 2.1 para el conector del MCP (claude.ai y otros clientes): registro dinámico, PKCE S256, códigos de un solo uso y tokens que
-- rotan. De cada token solo se guarda el sha256. Una «conexión» es una autorización (una app de una persona): sus tokens cuelgan de ella
-- y revocarla corta todos. Lo que puede hacer cada token son los permisos del usuario en ese momento (scope único «mapas»).
CREATE TABLE oauth_clientes (
    id            text PRIMARY KEY,
    nombre        text NOT NULL,
    uris_vuelta   text[] NOT NULL,
    secreto_hash  bytea,                       -- solo si pidió client_secret_post/basic; los públicos (none) van con PKCE
    sitio         text,
    ip            text,
    creado        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_clientes_ip ON oauth_clientes (ip, creado);

CREATE TABLE oauth_conexiones (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_id  text NOT NULL REFERENCES oauth_clientes (id) ON DELETE CASCADE,
    usuario_id  uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    creado      timestamptz NOT NULL DEFAULT now(),
    ultimo_uso  timestamptz,
    revocado    timestamptz
);
CREATE INDEX oauth_conexiones_usuario ON oauth_conexiones (usuario_id);

CREATE TABLE oauth_codigos (
    hash         bytea PRIMARY KEY,
    cliente_id   text NOT NULL REFERENCES oauth_clientes (id) ON DELETE CASCADE,
    usuario_id   uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    uri_vuelta   text NOT NULL,
    reto         text NOT NULL,                -- code_challenge (S256)
    recurso      text NOT NULL,
    vence        timestamptz NOT NULL,
    usado        timestamptz,
    conexion_id  uuid REFERENCES oauth_conexiones (id) ON DELETE SET NULL   -- la que salió de él (si se reutiliza, se revoca)
);

CREATE TABLE oauth_tokens (
    hash         bytea PRIMARY KEY,
    conexion_id  uuid NOT NULL REFERENCES oauth_conexiones (id) ON DELETE CASCADE,
    tipo         text NOT NULL CHECK (tipo IN ('acceso', 'renovar')),
    vence        timestamptz NOT NULL,
    usado        timestamptz,                  -- token de refresco ya cambiado por otro
    creado       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_tokens_conexion ON oauth_tokens (conexion_id);
