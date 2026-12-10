-- Utilizables (docs/DISENO_UTILIZABLES_EFECTOS.md): un asset puede ser arma, vehículo, herramienta, llave, consumible o recogible, con sus
-- datos limpios por api/app/componentes.py. NULL = prop (decoración estática).
ALTER TABLE biblioteca_assets ADD COLUMN utilizable jsonb;
CREATE INDEX biblioteca_assets_utilizables ON biblioteca_assets ((utilizable->>'clase')) WHERE utilizable IS NOT NULL;
