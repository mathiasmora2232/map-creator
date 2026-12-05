-- Historial de trabajo de los assets hechos con piezas: cada vez que se guardan (en el creador, por el asistente o al volver a una
-- versión) queda una entrada con sus piezas. Así «mejora el Mustang» cambia el mismo asset y siempre se puede volver atrás.
-- No es lo mismo que asset_versiones: esas son las versiones fijas que se publican; estas son privadas de su autor.
CREATE TABLE asset_historial (
    asset_id uuid NOT NULL REFERENCES biblioteca_assets (id) ON DELETE CASCADE,
    n        integer NOT NULL,
    nombre   text NOT NULL,
    piezas   jsonb NOT NULL,
    mini     text,
    tamano_m jsonb,
    origen   text NOT NULL DEFAULT 'creador' CHECK (origen IN ('inicio', 'creador', 'asistente', 'volver')),
    nota     text NOT NULL DEFAULT '' CHECK (length(nota) <= 200),
    creado   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (asset_id, n)
);

-- Lo que ya existía empieza con una entrada: su estado de ahora.
INSERT INTO asset_historial (asset_id, n, nombre, piezas, mini, tamano_m, origen)
    SELECT id, 1, nombre, piezas, mini, tamano_m, 'inicio' FROM biblioteca_assets WHERE piezas IS NOT NULL;
