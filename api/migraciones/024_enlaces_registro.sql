-- Enlaces de invitación que se pueden volver a ver y enlaces de registro con rol y permisos.

-- El token, cifrado con la clave del servidor (api/app/cifrado.py), para poder mostrar y copiar el enlace siempre (solo el admin, o el
-- dueño si es de un mapa). Se sigue buscando por token_hash. Los enlaces anteriores no lo tienen: no se pueden recuperar.
ALTER TABLE invitaciones ADD COLUMN token_cifrado bytea;

-- Lo que recibe quien crea su cuenta con un enlace de registro (sin proyecto): rol de la cuenta y permisos propios por sección
-- (mismo formato que usuarios.permisos). Nunca «admin»: eso se da a mano en Administración.
ALTER TABLE invitaciones ADD COLUMN cuenta_rol text CHECK (cuenta_rol IN ('editor', 'lector'));
ALTER TABLE invitaciones ADD COLUMN cuenta_permisos jsonb NOT NULL DEFAULT '{}';
