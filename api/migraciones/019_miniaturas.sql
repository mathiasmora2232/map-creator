-- Miniatura real de cada mapa (la saca el editor: vista 3/4 desde arriba de lo construido). El archivo va en
-- OO_DIR_ARCHIVOS/<proyecto>/miniatura.webp (se copia al duplicar y se borra con el proyecto); aquí solo cuándo cambió (NULL = sin miniatura:
-- el panel dibuja el plano de «mapa vacío»).
ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS miniatura_act timestamptz;
