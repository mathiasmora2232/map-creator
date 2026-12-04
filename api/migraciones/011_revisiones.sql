-- Lo que dijo el revisor automático al terminar cada respuesta: {"<mensajes que había>": "texto"}.
ALTER TABLE asistente_sesiones ADD COLUMN revisiones jsonb NOT NULL DEFAULT '{}'::jsonb;
