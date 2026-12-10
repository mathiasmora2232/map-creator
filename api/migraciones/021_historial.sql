-- Historial de lo que cambia el servidor en un mapa (MCP, asistente) y papelera de objetos (docs/mcp/catalogo.md → «Seguridad»).
-- Cada llamada que escribe es un lote; sus cambios guardan el documento antes y después. Deshacer un lote solo vale si cada
-- documento sigue igual que su «después» (si alguien lo tocó luego, se avisa en vez de pisarlo).
CREATE TABLE historial_lotes (
    id           bigserial PRIMARY KEY,
    proyecto_id  uuid NOT NULL REFERENCES proyectos (id) ON DELETE CASCADE,
    mapa         text NOT NULL DEFAULT '',
    usuario_id   uuid REFERENCES usuarios (id) ON DELETE SET NULL,
    via          text NOT NULL DEFAULT 'mcp' CHECK (via IN ('mcp', 'asistente', 'editor', 'api')),
    herramienta  text NOT NULL DEFAULT '',
    resumen      text NOT NULL DEFAULT '' CHECK (length(resumen) <= 300),
    cambios      integer NOT NULL DEFAULT 0,
    creado       timestamptz NOT NULL DEFAULT now(),
    deshecho     timestamptz,
    deshecho_por uuid REFERENCES usuarios (id) ON DELETE SET NULL
);
CREATE INDEX historial_lotes_proyecto ON historial_lotes (proyecto_id, mapa, id DESC);

CREATE TABLE historial_cambios (
    lote_id    bigint NOT NULL REFERENCES historial_lotes (id) ON DELETE CASCADE,
    orden      integer NOT NULL,
    coleccion  text NOT NULL,
    doc_id     text NOT NULL,
    antes      jsonb,
    despues    jsonb,
    PRIMARY KEY (lote_id, orden)
);

-- Objetos borrados por el servidor: se pueden restaurar (si su id sigue libre). Se vacía sola a los 30 días.
CREATE TABLE papelera_objetos (
    id           bigserial PRIMARY KEY,
    proyecto_id  uuid NOT NULL REFERENCES proyectos (id) ON DELETE CASCADE,
    mapa         text NOT NULL DEFAULT '',
    doc_id       text NOT NULL,
    datos        jsonb NOT NULL,
    lote_id      bigint REFERENCES historial_lotes (id) ON DELETE SET NULL,
    usuario_id   uuid REFERENCES usuarios (id) ON DELETE SET NULL,
    borrado      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX papelera_objetos_proyecto ON papelera_objetos (proyecto_id, mapa, borrado DESC);
