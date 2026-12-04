-- Sesiones del asistente (conversaciones con la IA). Son privadas de cada usuario, también dentro de un proyecto compartido.
CREATE TABLE asistente_sesiones (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id    uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    origen        text NOT NULL CHECK (origen IN ('panel', 'editor')),   -- qué herramientas usa; no cambia
    titulo        text NOT NULL DEFAULT '' CHECK (length(titulo) <= 120),
    titulo_buscar text NOT NULL DEFAULT '',                              -- sin tildes y en minúsculas
    proyecto_id   uuid REFERENCES proyectos (id) ON DELETE SET NULL,     -- si se borra, la conversación queda
    mapa          text CHECK (length(mapa) <= 100),                      -- mapa dentro del proyecto
    asset_id      uuid REFERENCES biblioteca_assets (id) ON DELETE SET NULL,
    sistema       text,       -- instrucciones con las que empezó: no cambian a mitad de conversación (los bloques de razonamiento dependen de ellas)
    contexto      text NOT NULL DEFAULT '',                              -- último contexto (proyecto, mapa, asset) que se le contó a Claude
    huella        text,                                                  -- importadas del navegador: sha256 del contenido, para no repetirlas
    archivada     timestamptz,
    creado        timestamptz NOT NULL DEFAULT now(),
    actualizado   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (usuario_id, huella)
);
CREATE INDEX asistente_sesiones_usuario ON asistente_sesiones (usuario_id, actualizado DESC);
CREATE INDEX asistente_sesiones_proyecto ON asistente_sesiones (proyecto_id);
CREATE INDEX asistente_sesiones_asset ON asistente_sesiones (asset_id);

-- `json` y no `jsonb`: la API pide los bloques tal cual y jsonb cambia el orden de las claves.
CREATE TABLE asistente_mensajes (
    sesion_id  uuid NOT NULL REFERENCES asistente_sesiones (id) ON DELETE CASCADE,
    n          integer NOT NULL CHECK (n >= 0),
    rol        text NOT NULL CHECK (rol IN ('user', 'assistant')),
    contenido  json NOT NULL,
    texto      text NOT NULL DEFAULT '',                                 -- lo visible, sin tildes y en minúsculas, para buscar
    creado     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (sesion_id, n)
);
