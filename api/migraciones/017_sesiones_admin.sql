-- Sesiones con token de acceso y token de renovación con rotación, auditoría, roles, suspensión y permisos de IA por usuario.
--
-- OJO: borra la tabla de sesiones de antes. Al desplegar, todas las sesiones abiertas se cierran y cada persona vuelve a entrar una vez.

DROP TABLE IF EXISTS sesiones;

-- Una sesión = una «familia» de tokens (un inicio de sesión en un navegador). Si se reusa un token de renovación ya canjeado, se revoca
-- la familia entera. `ultimo_uso` mide la inactividad: pasada la ventana (2 h, o 7 días con «Mantener sesión») la sesión ya no vale.
CREATE TABLE sesiones (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id  uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    creado      timestamptz NOT NULL DEFAULT now(),
    ultimo_uso  timestamptz NOT NULL DEFAULT now(),
    user_agent  text,
    ip          inet,
    revocada    timestamptz,
    motivo      text                                   -- salir, cerrada, cerrar_todas, clave, recuperar, reuso, admin, suspendida…
);
CREATE INDEX sesiones_usuario ON sesiones (usuario_id);

-- Tokens de cada sesión: solo su SHA-256 (si se filtra la tabla, no sirven para entrar).
CREATE TABLE sesion_tokens (
    hash       bytea PRIMARY KEY,
    sesion_id  uuid NOT NULL REFERENCES sesiones (id) ON DELETE CASCADE,
    tipo       text NOT NULL CHECK (tipo IN ('acceso', 'renovacion')),
    creado     timestamptz NOT NULL DEFAULT now(),
    expira     timestamptz NOT NULL,
    usado      timestamptz                             -- renovación ya canjeada (reusarla después de la gracia revoca la sesión)
);
CREATE INDEX sesion_tokens_sesion ON sesion_tokens (sesion_id);
CREATE INDEX sesion_tokens_expira ON sesion_tokens (expira);

-- Registro de auditoría: sesiones (entrar, fallos, renovar, salir, revocar, reuso), administración y lo que se hace en la plataforma
-- (crear o borrar mapas, publicar, tokens, exportar…; ver permisos.EVENTOS). Nunca tokens.
CREATE TABLE auditoria (
    id          bigserial PRIMARY KEY,
    creado      timestamptz NOT NULL DEFAULT now(),
    tipo        text NOT NULL CHECK (tipo IN ('sesion', 'admin', 'plataforma')),
    evento      text NOT NULL,
    usuario_id  uuid REFERENCES usuarios (id) ON DELETE SET NULL,   -- a quién afecta
    actor_id    uuid REFERENCES usuarios (id) ON DELETE SET NULL,   -- quién lo hizo (en las de administración)
    email       text,                                               -- el correo escrito (entradas fallidas de cuentas que no existen)
    sesion_id   uuid,
    ip          inet,
    user_agent  text,
    detalle     jsonb
);
CREATE INDEX auditoria_usuario ON auditoria (usuario_id, creado DESC);
CREATE INDEX auditoria_tipo ON auditoria (tipo, creado DESC);

-- Roles de la plataforma (no los de cada mapa): admin, editor (lo normal) y lector (solo mira).
ALTER TABLE usuarios ADD COLUMN rol text NOT NULL DEFAULT 'editor' CHECK (rol IN ('admin', 'editor', 'lector'));
UPDATE usuarios SET rol = 'admin' WHERE es_admin;
ALTER TABLE usuarios ADD COLUMN suspendido timestamptz;
ALTER TABLE usuarios ADD COLUMN mantener_sesion boolean NOT NULL DEFAULT false;
-- Nivel por sección que decide el administrador ({"asistente": "ninguno", "biblioteca": "ver", …}); sin dato vale el del rol (permisos.py).
ALTER TABLE usuarios ADD COLUMN permisos jsonb NOT NULL DEFAULT '{}';
-- Límites propios de IA (NULL = los del servidor). El acceso a la IA es la sección «asistente» de permisos.
ALTER TABLE usuarios ADD COLUMN ia_llamadas_hora integer CHECK (ia_llamadas_hora >= 0);
ALTER TABLE usuarios ADD COLUMN ia_llamadas_dia integer CHECK (ia_llamadas_dia >= 0);
ALTER TABLE usuarios ADD COLUMN ia_tope_mes numeric(12, 4) CHECK (ia_tope_mes >= 0);       -- US$ por mes
ALTER TABLE usuarios ADD COLUMN ia_tokens_mes bigint CHECK (ia_tokens_mes >= 0);            -- tokens por mes

-- Cada llamada a Claude, por persona (consumo y límites; vale con varios procesos, a diferencia del contador en memoria de antes).
CREATE TABLE asistente_uso (
    id              bigserial PRIMARY KEY,
    usuario_id      uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    creado          timestamptz NOT NULL DEFAULT now(),
    origen          text NOT NULL DEFAULT '',
    modelo          text NOT NULL DEFAULT '',
    tokens_entrada  integer NOT NULL DEFAULT 0,
    tokens_salida   integer NOT NULL DEFAULT 0,
    gasto           numeric(12, 6) NOT NULL DEFAULT 0
);
CREATE INDEX asistente_uso_usuario ON asistente_uso (usuario_id, creado DESC);
