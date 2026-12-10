-- Auditoría 2, alto 8: también lo que guarda el editor (a mano o con su asistente) entra en el historial como lotes que se deshacen.
-- Las escrituras seguidas de una persona se juntan en el mismo lote mientras no pasen unos segundos sin escribir («ultimo»).
ALTER TABLE historial_lotes ADD COLUMN ultimo timestamptz NOT NULL DEFAULT now();
CREATE INDEX historial_lotes_abiertos ON historial_lotes (proyecto_id, usuario_id, via, ultimo DESC) WHERE deshecho IS NULL;
CREATE INDEX historial_cambios_doc ON historial_cambios (lote_id, coleccion, doc_id);
