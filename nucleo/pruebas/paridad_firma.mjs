/* Valores esperados de la firma de las copias de pieza, calculados con la versión en TypeScript que tenía el editor antes de pasar al
   motor (copia literal de editor/src/construccion/piezas.ts en main ca9480d). nucleo/src/operaciones/paridad.rs guarda su salida.
   Uso: node nucleo/pruebas/paridad_firma.mjs */
// Copia literal de editor/src/construccion/piezas.ts (main ca9480d): girar, cambiarIds, colocar (sin A), firma
const DEG = Math.PI / 180, r3 = (n) => Math.round((+n || 0) * 1000) / 1000;
function girar(x, z, g) { const r = g * DEG, c = Math.cos(r), s = Math.sin(r); return [x * c + z * s, -x * s + z * c]; }
function cambiarIds(v, ids) { if (typeof v === 'string') return ids.get(v) ?? v; if (Array.isArray(v)) return v.map(w => cambiarIds(w, ids)); if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = cambiarIds(v[k], ids); return o; } return v; }
function colocar(pz, x, y, z, g, base, insId) {
  const objs = pz.contenido?.objetos || [];
  const ids = new Map(); objs.forEach((o, j) => { if (o.id) ids.set(o.id, base + 'p' + j); });
  const nuevosIds = new Set(ids.values());
  return objs.map((o, j) => {
    const d = cambiarIds(JSON.parse(JSON.stringify(o.datos)), ids);
    if (typeof d.muro === 'string' && !nuevosIds.has(d.muro)) delete d.muro;
    const [px, pz2] = girar(+d.x || 0, +d.z || 0, g);
    d.x = r3(x + px); d.z = r3(z + pz2); d.y = r3(y + (+d.y || 0));
    d.giroY = r3(((+d.giroY || 0) + g + 540) % 360 - 180);
    for (const k of ['x1', 'z1', 'x2', 'z2', 'puntos_mundo']) delete d[k];
    const props = Object.assign({}, o.props || {}, { pieza: { id: pz.id, v: pz.version, ins: insId, o: [r3(x), r3(y), r3(z), r3(g)] } });
    return { id: ids.get(o.id) || base + 'p' + j, tipo: o.tipo, datos: d, props };
  });
}
const NO_FIRMA = new Set(['x', 'y', 'z', 'giroY', 'x1', 'z1', 'x2', 'z2', 'puntos_mundo', 'area']);
function firma(objs) {
  const l = objs.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))); if (!l.length) return '';
  const ids = new Map(l.map((o, j) => [o.id, '#' + j])), ref = l[0].datos, g0 = +ref.giroY || 0;
  const red = (v) => typeof v === 'number' ? Math.round(v * 100) / 100 : Array.isArray(v) ? v.map(red) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, red(v[k])])) : v;
  const filas = l.map((o) => {
    const d = o.datos, [dx, dz] = girar((+d.x || 0) - (+ref.x || 0), (+d.z || 0) - (+ref.z || 0), -g0), resto = {};
    for (const k of Object.keys(d)) if (!NO_FIRMA.has(k)) resto[k] = d[k];
    return [o.tipo, red(dx), red(dz), red((+d.y || 0) - (+ref.y || 0)), red((((+d.giroY || 0) - g0) % 360 + 540) % 360 - 180), red(cambiarIds(resto, ids))];
  });
  const t = JSON.stringify(filas); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return h.toString(36) + '.' + l.length;
}
const pieza = { id: 'pz1', version: 1, contenido: { objetos: [
  { id: 'a', tipo: 'muro', datos: { x: 0, y: 0, z: 0, sx: 4, sy: 2.6, sz: 0.15, giroY: 0 } },
  { id: 'b', tipo: 'puerta', datos: { x: 0.5, y: 0, z: 0, sx: 0.9, sy: 2.1, sz: 0.15, muro: 'a' } }] } };
console.log('ejemplo', firma(colocar(pieza, 0, 0, 0, 0, 'n-1', 'i1')));
const pieza2 = { id: 'pz2', version: 4, contenido: { objetos: [
  { id: 'x9', tipo: 'objeto:silla', datos: { x: -1.234, y: 0.5, z: 2.005, sx: 0.5, sy: 0.9, sz: 0.5, giroY: -35, color: '#aa00ff', nombre: 'Señal ñ "uno"', material: 'madera' } },
  { id: 'x1', tipo: 'habitacion', datos: { x: 1, y: 0, z: 1, puntos: [[-1.115, -1], [1, -1], [1, 1.005], [-1, 1]], suelo: true, area: 4 } },
  { id: 'x2', tipo: 'proc:mesa', datos: { x: 0, y: 0, z: -2, sx: 1.2, sy: 0.75, sz: 0.8, giroY: 179.5, soporte: { tipo: 'suelo', id: 'x1' } } }] } };
console.log('ejemplo2', firma(colocar(pieza2, 12.5, 0.3, -4.25, 33, 'n-q', 'i7')));
