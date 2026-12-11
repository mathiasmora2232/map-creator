-- Reportes de fallos (botón «Reportar un fallo» del editor, el panel, el creador y Personajes; Administración → Fallos reportados;
-- herramientas del MCP admin con el scope «fallos»). Lógica en api/app/fallos.py.
CREATE TABLE IF NOT EXISTS fallos (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    numero        bigserial UNIQUE,                                   -- «#12» para hablar de él
    usuario_id    uuid REFERENCES usuarios (id) ON DELETE SET NULL,
    que_paso      text NOT NULL CHECK (length(que_paso) BETWEEN 3 AND 4000),
    esperaba      text NOT NULL DEFAULT '' CHECK (length(esperaba) <= 2000),
    gravedad      text NOT NULL CHECK (gravedad IN ('molesto', 'bloquea', 'datos')),
    estado        text NOT NULL DEFAULT 'nuevo'
                  CHECK (estado IN ('nuevo', 'visto', 'en_arreglo', 'arreglado', 'no_se_reproduce', 'duplicado')),
    duplicado_de  uuid REFERENCES fallos (id) ON DELETE SET NULL,
    pagina        text NOT NULL DEFAULT '',                           -- editor, panel, creador, personajes…
    version_app   text NOT NULL DEFAULT '',
    version_motor text NOT NULL DEFAULT '',
    contexto      jsonb NOT NULL DEFAULT '{}',                        -- ya limpio (fallos.limpiar_contexto)
    captura       text,                                               -- ruta relativa en OO_DIR_ARCHIVOS
    imagen        text,
    creado        timestamptz NOT NULL DEFAULT now(),
    actualizado   timestamptz NOT NULL DEFAULT now(),
    respuesta     timestamptz,                                        -- última vez que el equipo escribió o cambió el estado
    leido         timestamptz,                                        -- última vez que su autor lo abrió (para el punto de «Mis reportes»)
    CHECK (duplicado_de IS NULL OR duplicado_de <> id)
);
CREATE INDEX IF NOT EXISTS fallos_usuario ON fallos (usuario_id, creado DESC);
CREATE INDEX IF NOT EXISTS fallos_estado ON fallos (estado, creado DESC);

CREATE TABLE IF NOT EXISTS fallo_comentarios (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    fallo_id   uuid NOT NULL REFERENCES fallos (id) ON DELETE CASCADE,
    usuario_id uuid REFERENCES usuarios (id) ON DELETE SET NULL,
    equipo     boolean NOT NULL DEFAULT false,                        -- lo escribió un administrador (o el MCP admin)
    texto      text NOT NULL DEFAULT '' CHECK (length(texto) <= 2000),
    cambio     text,                                                  -- «estado: visto → arreglado» cuando el comentario va con un cambio
    creado     timestamptz NOT NULL DEFAULT now(),
    CHECK (length(texto) > 0 OR cambio IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS fallo_comentarios_fallo ON fallo_comentarios (fallo_id, creado);
