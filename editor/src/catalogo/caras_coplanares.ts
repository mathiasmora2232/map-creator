/* Editor del mapa: desempate de caras coplanares (evita el parpadeo, «z-fighting»).
   Muchos objetos del catálogo están hechos de cajas que comparten caras en el mismo plano mirando hacia el mismo lado (una franja
   pegada a un lateral, una tapa del mismo tamaño que la caja…). La tarjeta gráfica no sabe cuál dibujar delante y la superficie
   parpadea o sale con rayas. Aquí, al construir las piezas, la caja más pequeña de cada pareja sobresale 2 mm por esa cara: los detalles
   siguen viéndose y ya no se pelean. Solo cajas sin girar; la estructura (paredes, pisos, techos, escaleras…) queda con sus medidas
   exactas. Envuelve OO.construir (se carga después de los demás envoltorios y antes de editor.js). */
(function () {
  'use strict';
  const OO = window.OO; if (!OO || !OO.construir) return;
  const EXACTA = new Set<any>(['muro', 'habitacion', 'techo', 'fundacion', 'escalera', 'rampa', 'puerta', 'ventana', 'hueco', 'calle', 'edificio', 'nota', 'luz', 'texto', 'terreno']);
  const E = 0.002, PLANO = 2e-4, AREA = 2e-4;
  const recta = (p?) => p && p.f === 'b' && Array.isArray(p.p) && Array.isArray(p.s) && !(p.r && (p.r[0] || p.r[1] || p.r[2])) && !(p.q && Math.abs(p.q[0]) + Math.abs(p.q[1]) + Math.abs(p.q[2]) > 1e-6);
  function desempatar(ps?) {
    const bs = []; for (let i = 0; i < ps.length; i++) if (recta(ps[i])) bs.push(i);
    if (bs.length < 2 || bs.length > 600) return ps;
    const out = ps.slice(), vol = (p?) => p.s[0] * p.s[1] * p.s[2];
    const copia = (i?) => { if (out[i] === ps[i]) out[i] = Object.assign({}, ps[i], { p: ps[i].p.slice(), s: ps[i].s.slice() }); return out[i]; };
    for (let x = 0; x < bs.length; x++) for (let y = x + 1; y < bs.length; y++) {
      const A = out[bs[x]], B = out[bs[y]];
      for (let a = 0; a < 3; a++) for (const sg of [-1, 1]) {
        if (Math.abs(A.p[a] + sg * A.s[a] / 2 - (B.p[a] + sg * B.s[a] / 2)) > PLANO) continue;
        let area = 1; for (let k = 0; k < 3; k++) { if (k === a) continue; area *= Math.max(0, Math.min(A.p[k] + A.s[k] / 2, B.p[k] + B.s[k] / 2) - Math.max(A.p[k] - A.s[k] / 2, B.p[k] - B.s[k] / 2)); }
        if (area <= AREA) continue;
        const i = vol(A) <= vol(B) ? bs[x] : bs[y], p = copia(i); /* la más pequeña sobresale */
        p.s[a] += E; p.p[a] += sg * E / 2;
      }
    }
    return out;
  }
  /* Memoria: comparar cada caja con todas es O(n²) y se repetía en cada renderTodo (una casa de 180 piezas: 16 000 parejas, unos 2 ms;
     40 casas, 86 de los 90 ms de rehacer la escena). El resultado solo depende de las cajas rectas (orden, posición y tamaño), así que se
     guarda qué cajas cambian y cómo, con una huella exacta de esas cajas (se comparan todos los números, no solo el hash). */
  const memoria = new Map<string, { firma: Float64Array; cambios: [number, number[], number[]][] }>(), MAX_MEMORIA = 600;
  const _f = new Float64Array(1), _u = new Uint32Array(_f.buffer);
  function firmaDe(ps?) {
    const bs = []; for (let i = 0; i < ps.length; i++) if (recta(ps[i])) bs.push(i);
    const firma = new Float64Array(bs.length * 7); let h1 = 2166136261 >>> 0, h2 = 5381 >>> 0, k = 0;
    for (const i of bs) { const p = ps[i]; const v = [i, +p.p[0], +p.p[1], +p.p[2], +p.s[0], +p.s[1], +p.s[2]];
      for (const x of v) { firma[k++] = x; _f[0] = x; for (let j = 0; j < 2; j++) { h1 = Math.imul(h1 ^ _u[j], 16777619) >>> 0; h2 = (Math.imul(h2, 33) ^ _u[j]) >>> 0; } } }
    return { firma, clave: ps.length + ':' + bs.length + ':' + h1.toString(36) + ':' + h2.toString(36) };
  }
  const iguales = (a?: Float64Array, b?: Float64Array) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !(a[i] !== a[i] && b[i] !== b[i])) return false; return true; };
  function desempatarMemo(ps?) {
    const { firma, clave } = firmaDe(ps), m = memoria.get(clave);
    if (m && iguales(m.firma, firma)) {
      if (!m.cambios.length) return ps;
      const out = ps.slice(); for (const [i, p, sz] of m.cambios) out[i] = Object.assign({}, ps[i], { p: p.slice(), s: sz.slice() }); return out;
    }
    const out = desempatar(ps), cambios: [number, number[], number[]][] = [];
    for (let i = 0; i < out.length; i++) if (out[i] !== ps[i]) cambios.push([i, out[i].p.slice(), out[i].s.slice()]);
    if (memoria.size >= MAX_MEMORIA) memoria.delete(memoria.keys().next().value);
    memoria.set(clave, { firma, cambios }); return out;
  }
  const base = OO.construir;
  OO.construir = function (o?) {
    const ps = base(o); const t = String((o && o.tipo) || ''), b = t.split(':')[0];
    if (!Array.isArray(ps) || EXACTA.has(b)) return ps;
    try { return desempatarMemo(ps); } catch (e) { return ps; }
  };
  window.OOCaras = { desempatar, desempatarMemo };
})();
