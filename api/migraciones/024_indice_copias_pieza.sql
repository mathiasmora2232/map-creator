-- Auditoría 2 (bajos): «usos» de una pieza se cuenta por sus copias de verdad en los mapas, y actualizar_copias las busca igual.
CREATE INDEX IF NOT EXISTS documentos_pieza ON documentos ((datos->'props'->'pieza'->>'id')) WHERE coleccion = 'cambios';
