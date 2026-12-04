#!/bin/sh
# Comprueba que el respaldo del despliegue (pg_dump -Fc de toda la base, deploy.yml) incluye las sesiones del asistente y se restaura.
# Solo con una base de PRUEBA:   sh api/pruebas/prueba_respaldo.sh <contenedor de postgres>
# Crea y borra la base «mc_restaurada» dentro de ese contenedor; la original solo se lee.
set -eu
DB="$1"; D="$(mktemp -d)"
limpiar() { rm -rf "$D"; podman exec "$DB" dropdb -U mapcreator --if-exists mc_restaurada >/dev/null 2>&1 || true; }
trap limpiar EXIT
huella() {  # filas y contenido de las dos tablas
  podman exec "$DB" psql -U mapcreator -d "$1" -Atc "SELECT 'sesiones', count(*), md5(coalesce(string_agg(s::text, '' ORDER BY s.id), '')) FROM asistente_sesiones s
    UNION ALL SELECT 'mensajes', count(*), md5(coalesce(string_agg(m::text, '' ORDER BY m.sesion_id, m.n), '')) FROM asistente_mensajes m ORDER BY 1"
}
podman exec "$DB" pg_dump -U mapcreator -d mapcreator -Fc > "$D/r.dump"      # igual que en deploy.yml
podman exec -i "$DB" pg_restore -l < "$D/r.dump" > "$D/lista"
for t in asistente_sesiones asistente_mensajes; do grep -q "TABLE DATA public $t " "$D/lista" || { echo "FALLA  el respaldo no trae $t"; exit 1; }; done
echo "BIEN   el respaldo trae las dos tablas con datos"
podman exec "$DB" createdb -U mapcreator mc_restaurada
podman exec -i "$DB" pg_restore -U mapcreator -d mc_restaurada --exit-on-error < "$D/r.dump"
A="$(huella mapcreator)"; B="$(huella mc_restaurada)"
echo "$A" | grep -q "mensajes|0|" && { echo "FALLA  la base de prueba no tiene mensajes: corre antes prueba_asistente.py"; exit 1; }
[ "$A" = "$B" ] || { echo "FALLA  lo restaurado no es igual"; exit 1; }
echo "BIEN   restaurado idéntico: $(echo "$A" | cut -d'|' -f1,2 | tr '\n' ' ')"
