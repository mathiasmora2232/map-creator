-- Conversaciones de la burbuja del creador de assets (sus herramientas cambian el modelo abierto en la página).
ALTER TABLE asistente_sesiones DROP CONSTRAINT asistente_sesiones_origen_check;
ALTER TABLE asistente_sesiones ADD CONSTRAINT asistente_sesiones_origen_check CHECK (origen IN ('panel', 'editor', 'creador'));
