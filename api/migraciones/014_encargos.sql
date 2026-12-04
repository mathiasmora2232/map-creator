-- Encargos del asistente: el trabajo de cada mensaje (llamar a Claude, ejecutar herramientas, volver a llamar) corre en el servidor y
-- se guarda aquí, así sigue aunque el navegador se vaya. Lo lleva un trabajador con un candado que vence: si el proceso muere, otro lo
-- retoma. Las herramientas que solo puede ejecutar el navegador (editor y creador) dejan el encargo «esperando» hasta que una pestaña
-- las toma (editor + editor_hasta) y entrega los resultados.
CREATE TABLE asistente_encargos (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sesion_id     uuid NOT NULL REFERENCES asistente_sesiones (id) ON DELETE CASCADE,
    usuario_id    uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    clave         text NOT NULL DEFAULT '',                    -- id del envío en el navegador: repetirlo no crea otro encargo
    modelo        text NOT NULL,                               -- el mismo modelo durante todo el encargo
    estado        text NOT NULL DEFAULT 'en_cola'
                  CHECK (estado IN ('en_cola', 'trabajando', 'esperando', 'terminado', 'detenido', 'error')),
    actividad     text NOT NULL DEFAULT '',                    -- qué hace ahora («pensando», nombre de la herramienta…)
    motivo        text NOT NULL DEFAULT '',                    -- por qué terminó o se detuvo (tope_pasos, tope_gasto, detenido…)
    error         text NOT NULL DEFAULT '',                    -- mensaje para la persona (nunca el texto crudo de la API)
    pasos         integer NOT NULL DEFAULT 0,                  -- llamadas a Claude hechas
    tope_pasos    integer NOT NULL,
    gasto         numeric(12, 6) NOT NULL DEFAULT 0,           -- dólares estimados con el uso que devuelve la API
    tope_gasto    numeric(12, 6) NOT NULL,
    detener       boolean NOT NULL DEFAULT false,
    candado       text,                                        -- trabajador que lo lleva…
    candado_hasta timestamptz,                                 -- …y hasta cuándo (lo renueva mientras trabaja)
    editor        text,                                        -- pestaña que ejecuta las herramientas del navegador…
    editor_hasta  timestamptz,                                 -- …y hasta cuándo
    revisar       jsonb,                                       -- editor: ids para la revisión final (la hace una pestaña)
    creado        timestamptz NOT NULL DEFAULT now(),
    actualizado   timestamptz NOT NULL DEFAULT now(),
    terminado     timestamptz
);
-- Un solo encargo activo por conversación, también con varios procesos.
CREATE UNIQUE INDEX asistente_encargos_activo ON asistente_encargos (sesion_id) WHERE estado IN ('en_cola', 'trabajando', 'esperando');
CREATE INDEX asistente_encargos_sesion ON asistente_encargos (sesion_id, creado DESC);
CREATE INDEX asistente_encargos_cola ON asistente_encargos (estado, candado_hasta) WHERE estado IN ('en_cola', 'trabajando', 'esperando');
