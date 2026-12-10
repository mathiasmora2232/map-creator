-- «Pedir acceso» desde la portada: la plataforma es por invitación; el administrador las ve en Administración → Solicitudes.
CREATE TABLE IF NOT EXISTS solicitudes_acceso (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre     text NOT NULL,
    email      text NOT NULL,
    mensaje    text NOT NULL DEFAULT '',
    estado     text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'atendida', 'descartada')),
    ip         inet,
    creado     timestamptz NOT NULL DEFAULT now(),
    atendida   timestamptz,
    atendida_por uuid REFERENCES usuarios(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS solicitudes_acceso_pendiente ON solicitudes_acceso (lower(email)) WHERE estado = 'pendiente';
CREATE INDEX IF NOT EXISTS solicitudes_acceso_creado ON solicitudes_acceso (creado DESC);
