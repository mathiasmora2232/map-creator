/* Desempate de caras coplanares con memoria (caras_coplanares.ts): da exactamente lo mismo que sin memoria, también al repetir,
   con cajas que se tocan, giradas, con otros campos y tras cambiar un número. Sin navegador: node editor/pruebas/prueba_caras_memo.mjs
   (necesita npm run build: lee editor/js/catalogo/caras_coplanares.js). */
import fs from 'node:fs';
import vm from 'node:vm';
const codigo = fs.readFileSync(new URL('../js/catalogo/caras_coplanares.js', import.meta.url), 'utf8');
let siguiente = null;
const ctx = { window: { OO: { construir: () => siguiente } } }; ctx.window.window = ctx.window; vm.createContext(ctx);
vm.runInContext(codigo, ctx);
const { desempatar, desempatarMemo } = ctx.window.OOCaras, construir = ctx.window.OO.construir;
let mal = 0; const ok = (c, t) => { console.log((c ? 'BIEN  ' : 'FALLA ') + t); if (!c) mal++; };
let sem = 3; const rnd = () => { sem = (sem * 16807) % 2147483647; return (sem - 1) / 2147483646; };
const caja = () => { const r = rnd(); const p = [Math.round(rnd() * 8) / 4, Math.round(rnd() * 8) / 4, Math.round(rnd() * 8) / 4], s = [0.25 + Math.round(rnd() * 4) / 4, 0.25 + Math.round(rnd() * 4) / 4, 0.25 + Math.round(rnd() * 4) / 4];
  return r < 0.1 ? { f: 'c', p, s, c: '#111' } : r < 0.2 ? { f: 'b', p, s, q: [0, 0.38, 0, 0.92], c: '#222' } : { f: 'b', p, s, c: '#' + Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0'), t: rnd() < 0.1 }; };
const json = (x) => JSON.stringify(x);
let iguales = 0, total = 0, conCambios = 0;
const casos = []; for (let k = 0; k < 60; k++) { const n = 2 + Math.floor(rnd() * 60); casos.push(Array.from({ length: n }, caja)); }
for (let vuelta = 0; vuelta < 3; vuelta++) for (const ps of casos) {
  const esperado = json(desempatar(JSON.parse(json(ps)))); siguiente = JSON.parse(json(ps));
  const obtenido = json(construir({ tipo: 'copia', datos: {} })); total++; if (obtenido === esperado) iguales++; if (esperado !== json(ps)) conCambios++;
}
ok(iguales === total, `con memoria da lo mismo que sin ella (${iguales}/${total}, ${conCambios / 3} casos con cajas que se tocan)`);
/* cambiar un número de una caja: no puede servir lo guardado */
const base = casos.find((c) => json(desempatar(JSON.parse(json(c)))) !== json(c)); const otro = JSON.parse(json(base)); otro[0].s[0] += 0.5;
siguiente = JSON.parse(json(otro)); ok(json(construir({ tipo: 'copia', datos: {} })) === json(desempatar(JSON.parse(json(otro)))), 'un cambio en una caja no usa lo guardado');
/* lo devuelto se puede tocar (partesMundo escribe pt.m) sin estropear la siguiente copia */
siguiente = JSON.parse(json(base)); const a = construir({ tipo: 'copia', datos: {} }); a.forEach((p) => { p.m = 1; p.p[0] += 100; });
siguiente = JSON.parse(json(base)); ok(json(construir({ tipo: 'copia', datos: {} })) === json(desempatar(JSON.parse(json(base)))), 'tocar lo devuelto no cambia la siguiente copia');
/* la estructura (paredes) no se toca */
siguiente = JSON.parse(json(base)); ok(json(construir({ tipo: 'muro', datos: {} })) === json(base), 'las paredes quedan con sus medidas exactas');
/* rapidez: 40 casas de 180 cajas, dos pasadas */
const casa = Array.from({ length: 180 }, caja); let t = performance.now(); for (let i = 0; i < 40; i++) desempatar(JSON.parse(json(casa))); const sin = performance.now() - t;
t = performance.now(); for (let i = 0; i < 40; i++) { siguiente = JSON.parse(json(casa)); construir({ tipo: 'copia', datos: {} }); } const con = performance.now() - t;
console.log(`40 casas de 180 cajas: sin memoria ${sin.toFixed(1)} ms, con memoria ${con.toFixed(1)} ms (incluye copiar la entrada)`);
ok(con < sin, 'con memoria es más rápido');
console.log('fallos=' + mal); process.exit(mal ? 1 : 0);
