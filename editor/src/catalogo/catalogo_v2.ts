/* Editor del mapa (catálogo mejorado): versión 2 de los modelos de fábrica, con el mismo id.
   - Versión del modelo en `datos.mv`. Lo que se coloca desde ahora sale con mv: 2 (este módulo se la pone a los datos de cada ficha de
     OO.ITEMS, y de ahí la toman la herramienta Colocar, el asistente y el MCP por editor/js/catalogo_items.json). Lo que ya estaba en
     un mapa no lleva `mv` y se sigue dibujando igual que siempre (versión 1) hasta que alguien pulse «Actualizar al modelo nuevo» en el
     inspector o «Actualizar modelos del catálogo» (actualizar.ts); se puede volver a la versión 1 igual.
   - Cada modelo v2 es una función (color, datos, [ancho, alto, fondo]) que recibe las medidas reales: es paramétrico de verdad (una
     mesa más larga conserva el grosor de las patas) y siempre cabe en la misma caja que la v1 (misma huella y misma colisión).
   - Las piezas llevan acabado PBR (`a`: madera, metal, cromo, tela, plástico…; apariencia/acabados.ts) y canto suave (`bv`). Lo que
     exportan Unity, Godot, FBX y GLB es la misma lista de piezas (cajas, cilindros y esferas) con su color, como antes.
   - Los objetos sin v2 propia también pasan a mv: 2 y ganan el canto suave en sus cajas.
   Convención de catalogo.js: y = 0 en el suelo, el frente mira a +Z, el ancho va en X; los vehículos, con el morro hacia +X. */
(function () {
  'use strict';
  const OO = window.OO; if (!OO) return;
  const { OBJ, ITEMS, oscuro } = OO;
  const PI = Math.PI;
  type Pz = any;
  const ac = (a?: string): any => (a ? (a === 'liso' ? { bv: true } : { a }) : {});
  /* caja, cilindro (vertical, a lo largo de X o de Z) y esfera con acabado */
  const B = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: string, a?: string, o?: any): Pz => Object.assign({ f: 'b', p: [x, y, z], s: [sx, sy, sz], c }, ac(a), o || {});
  const C = (x: number, y: number, z: number, d: number, h: number, c: string, a?: string, o?: any): Pz => Object.assign({ f: 'c', p: [x, y, z], s: [d, h, d], c }, ac(a), o || {});
  const CX = (x: number, y: number, z: number, d: number, l: number, c: string, a?: string): Pz => C(x, y, z, d, l, c, a, { r: [0, 0, PI / 2] });
  const CZ = (x: number, y: number, z: number, d: number, l: number, c: string, a?: string): Pz => C(x, y, z, d, l, c, a, { r: [PI / 2, 0, 0] });
  const S = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: string, a?: string, o?: any): Pz => Object.assign({ f: 's', p: [x, y, z], s: [sx, sy, sz], c }, ac(a), o || {});
  const V = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c = '#9fc6dd'): Pz => ({ f: 'b', p: [x, y, z], s: [sx, sy, sz], c, t: true });   /* vidrio */
  const giro = (p: Pz, r: number[]): Pz => Object.assign(p, { r });
  const az = (i: number, s = 1): number => { const x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return x - Math.floor(x); };   /* azar estable */
  const CROMO = '#c9ccd0', NEGRO = '#1d1f22', GOMA = '#1a1a1a', ACERO = '#8d949b';
  const patas4 = (W: number, D: number, h: number, g: number, m: number, c: string, a: string, y0 = 0): Pz[] => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, k]) => B(i * (W / 2 - m - g / 2), y0 + h / 2, k * (D / 2 - m - g / 2), g, h, g, c, a));
  const tirador = (x: number, y: number, z: number, l: number, vertical = false): Pz[] => vertical
    ? [C(x, y, z + 0.03, 0.014, l, CROMO, 'cromo'), B(x, y + l / 2 - 0.01, z + 0.015, 0.012, 0.012, 0.03, CROMO, 'cromo'), B(x, y - l / 2 + 0.01, z + 0.015, 0.012, 0.012, 0.03, CROMO, 'cromo')]
    : [CX(x, y, z + 0.03, 0.014, l, CROMO, 'cromo'), B(x - l / 2 + 0.01, y, z + 0.015, 0.012, 0.012, 0.03, CROMO, 'cromo'), B(x + l / 2 - 0.01, y, z + 0.015, 0.012, 0.012, 0.03, CROMO, 'cromo')];

  /* ───────── oficina y casa ───────── */
  const V2: Record<string, (c: string, e: any, s: number[]) => Pz[]> = {
    mesa: (c, e, [W, H, D]) => {
      const t = 0.035, g = 0.045, m = 0.05, pata = '#2b2e31', a = [B(0, H - t / 2, 0, W, t, D, c, 'madera')];
      a.push(...patas4(W, D, H - t, g, m, pata, 'metal'), ...patas4(W, D, 0.012, g + 0.012, m - 0.006, GOMA, 'goma'));
      const fy = H - t - 0.045, ix = W / 2 - m - g, iz = D / 2 - m - g;
      a.push(B(0, fy, D / 2 - m - g / 2, 2 * ix, 0.06, 0.02, pata, 'metal'), B(0, fy, -(D / 2 - m - g / 2), 2 * ix, 0.06, 0.02, pata, 'metal'));
      a.push(B(W / 2 - m - g / 2, fy, 0, 0.02, 0.06, 2 * iz, pata, 'metal'), B(-(W / 2 - m - g / 2), fy, 0, 0.02, 0.06, 2 * iz, pata, 'metal'));
      return a;
    },
    escritorio: (c, e, [W, H, D]) => {
      const t = 0.03, lat = oscuro(c, 0.86), cajonera = Math.min(0.45, W * 0.33), a = [B(0, H - t / 2, 0, W, t, D, c, 'madera')];
      a.push(B(-W / 2 + 0.0125, (H - t) / 2, 0, 0.025, H - t, D - 0.04, lat, 'madera'));
      const cx = W / 2 - cajonera / 2 - 0.01; a.push(B(cx, (H - t) / 2, 0, cajonera, H - t, D - 0.04, lat, 'madera'));
      const n = 3, hc = (H - t - 0.08) / n; for (let i = 0; i < n; i++) { const y = 0.06 + hc * (i + 0.5); a.push(B(cx, y, D / 2 - 0.02 + 0.006, cajonera - 0.03, hc - 0.012, 0.012, c, 'madera'), ...tirador(cx, y + hc * 0.22, D / 2 - 0.006, Math.min(0.14, cajonera * 0.4))); }
      a.push(B((-W / 2 + cx - cajonera / 2) / 2, H * 0.55, -D / 2 + 0.04, cx - cajonera / 2 + W / 2 - 0.03, H * 0.45, 0.018, lat, 'madera'));   /* faldón de modestia */
      return a;
    },
    estanteria: (c, e, [W, H, D]) => {
      const g = 0.025, n = Math.max(2, Math.round(H / 0.4)), a = [B(-W / 2 + g / 2, H / 2, 0, g, H, D, c, 'madera'), B(W / 2 - g / 2, H / 2, 0, g, H, D, c, 'madera'), B(0, H / 2, -D / 2 + 0.006, W - 2 * g, H - 0.02, 0.012, oscuro(c, 0.8), 'madera'), B(0, H - g / 2, 0, W, g, D, c, 'madera'), B(0, 0.04, D / 2 - 0.02, W - 2 * g, 0.08, 0.02, oscuro(c, 0.85), 'madera')];
      const LIB = ['#7b2d26', '#2f4f6f', '#3f6b3a', '#c9a34a', '#5a3e6b', '#d8d2c4', '#2b2b2b', '#a0522d'];
      for (let k = 0; k < n; k++) {
        const y = 0.08 + k * (H - 0.1) / n; a.push(B(0, y, 0.0, W - 2 * g, g, D - 0.02, c, 'madera'));
        if (k === n - 1) continue;
        let x = -W / 2 + g + 0.01; const hmax = (H - 0.1) / n - g - 0.03;
        for (let i = 0; i < 40 && x < W / 2 - g - 0.06; i++) {
          const w = 0.025 + az(i, k) * 0.03, h = hmax * (0.7 + az(i + 3, k) * 0.28); if (az(i + 7, k) < 0.12) { x += 0.06; continue; }
          a.push(B(x + w / 2, y + g / 2 + h / 2, -D / 2 + 0.03 + (D - 0.08) * 0.35, w, h, Math.min(0.22, D * 0.6), LIB[Math.floor(az(i + 11, k) * LIB.length)], 'tela')); x += w + 0.002;
        }
      }
      return a;
    },
    sofa: (c, e, [W, H, D]) => {
      const k = oscuro(c, 0.84), brazo = 0.18, base = 0.14, a: Pz[] = [], wi = W - 2 * brazo;
      for (const x of [-1, 1]) for (const z of [-1, 1]) a.push(C(x * (W / 2 - 0.08), 0.035, z * (D / 2 - 0.08), 0.05, 0.07, '#3a2a1e', 'madera'));
      a.push(B(0, base + 0.12, 0.03, wi, 0.2, D - 0.06, k, 'tela'));
      const n = wi > 1.5 ? 3 : 2, cw = wi / n;
      for (let i = 0; i < n; i++) { const x = -wi / 2 + cw * (i + 0.5); a.push(B(x, base + 0.3, 0.07, cw - 0.015, 0.16, D - 0.26, c, 'tela'), B(x, base + 0.53, -D / 2 + 0.19, cw - 0.02, H - base - 0.5, 0.16, c, 'tela', { r: [-0.12, 0, 0] })); }
      a.push(B(0, (H + base) / 2 - 0.02, -D / 2 + 0.07, wi, H - base - 0.04, 0.14, k, 'tela'));
      for (const x of [-1, 1]) { a.push(B(x * (W / 2 - brazo / 2), base + (0.6 - base) / 2 + 0.04, 0, brazo, 0.6 - base, D, k, 'tela'), CZ(x * (W / 2 - brazo / 2), 0.64, 0.0, brazo, D, k, 'tela')); }
      return a;
    },
    archivador: (c, e, [W, H, D]) => {
      const n = Math.max(2, Math.round(H / 0.42)), a = [B(0, H / 2 + 0.03, 0, W, H - 0.06, D - 0.02, c, 'pintura'), B(0, 0.03, 0, W - 0.04, 0.06, D - 0.06, NEGRO, 'plastico')];
      const hc = (H - 0.08) / n;
      for (let i = 0; i < n; i++) { const y = 0.07 + hc * (i + 0.5); a.push(B(0, y, D / 2 - 0.004, W - 0.04, hc - 0.016, 0.012, oscuro(c, 1.05), 'pintura'), ...tirador(0, y + hc * 0.15, D / 2, Math.min(0.22, W * 0.4)), B(0, y + hc * 0.32, D / 2 + 0.004, 0.09, 0.035, 0.004, '#e8e4da', 'plastico')); }
      return a;
    },
    armario: (c, e, [W, H, D]) => {
      const a = [B(0, H / 2 + 0.04, 0, W, H - 0.08, D - 0.02, c, 'madera'), B(0, 0.04, 0, W - 0.04, 0.08, D - 0.06, oscuro(c, 0.6), 'madera'), B(0, H - 0.015, 0.005, W + 0.03, 0.03, D + 0.01, oscuro(c, 0.85), 'madera')];
      const hw = (W - 0.03) / 2;
      for (const s of [-1, 1]) { const x = s * (hw / 2 + 0.005); a.push(B(x, H / 2 + 0.04, D / 2 - 0.004, hw - 0.008, H - 0.14, 0.014, c, 'madera'), B(x, H / 2 + 0.04, D / 2 + 0.005, hw - 0.1, H - 0.28, 0.008, oscuro(c, 0.9), 'madera'), ...tirador(s * 0.035, H * 0.55, D / 2 + 0.004, 0.12, true)); }
      return a;
    },
    refrigeradora: (c, e, [W, H, D]) => {
      const a = [B(0, H / 2 + 0.03, -0.02, W, H - 0.06, D - 0.04, c, 'pintura'), B(0, 0.03, 0, W - 0.06, 0.06, D - 0.1, NEGRO, 'plastico')];
      const hf = (H - 0.08) * 0.32, y0 = 0.07;
      a.push(B(0, y0 + hf / 2, D / 2 - 0.035, W - 0.01, hf - 0.008, 0.05, c, 'pintura'), B(0, y0 + hf + (H - 0.08 - hf) / 2, D / 2 - 0.035, W - 0.01, H - 0.08 - hf - 0.008, 0.05, c, 'pintura'));
      a.push(...tirador(-W / 2 + 0.06, y0 + hf - 0.18, D / 2 - 0.01, 0.26, true), ...tirador(-W / 2 + 0.06, y0 + hf + 0.3, D / 2 - 0.01, 0.42, true));
      a.push(B(W / 2 - 0.12, H - 0.18, D / 2 - 0.008, 0.1, 0.03, 0.004, '#9aa2a8', 'cromo'));
      return a;
    },
    meson_cocina: (c, e, [W, H, D]) => {
      const t = 0.04, mes = '#2e2f31', a = [B(0, H - t / 2, 0.01, W, t, D, mes, 'marmol'), B(0, 0.05, -0.02, W - 0.04, 0.1, D - 0.1, NEGRO, 'plastico'), B(0, (H - t + 0.1) / 2, -0.03, W - 0.02, H - t - 0.1, D - 0.08, c, 'pintura')];
      const n = Math.max(1, Math.round(W / 0.45)), pw = (W - 0.02) / n;
      for (let i = 0; i < n; i++) { const x = -W / 2 + 0.01 + pw * (i + 0.5); a.push(B(x, (H - t + 0.1) / 2, D / 2 - 0.05, pw - 0.006, H - t - 0.12, 0.018, c, 'pintura'), ...tirador(x + (i % 2 ? -1 : 1) * (pw / 2 - 0.05), H - t - 0.12, D / 2 - 0.04, 0.1, true)); }
      const sx = W * 0.22; a.push(B(sx, H - 0.06, 0.02, 0.5, 0.04, 0.36, '#9aa2a8', 'metal'), B(sx, H - 0.075, 0.02, 0.44, 0.012, 0.3, '#6c7378', 'metal'));
      a.push(C(sx, H + 0.1, -D / 2 + 0.12, 0.03, 0.2, CROMO, 'cromo'), B(sx, H + 0.19, -D / 2 + 0.2, 0.025, 0.025, 0.16, CROMO, 'cromo'));
      return a;
    },
    mesa_marmol: (c, e, [W, H, D]) => {
      const pie = oscuro(c, 0.72), mt = 0.06, bD = Math.min(0.36, D * 0.2), a = [B(0, H * 0.83 - mt / 2, 0, W, mt, D - 2 * bD - 0.18, c, 'marmol')];
      for (const x of [-1, 1]) a.push(B(x * W * 0.32, (H * 0.83 - mt) / 2, 0, 0.14, H * 0.83 - mt, 0.42, pie, 'hormigon'), B(x * W * 0.32, 0.03, 0, 0.3, 0.06, 0.55, pie, 'hormigon'));
      for (const z of [-1, 1]) { const zb = z * (D / 2 - bD / 2); a.push(B(0, 0.45, zb, W, 0.06, bD, c, 'marmol')); for (const x of [-1, 1]) a.push(B(x * W * 0.32, 0.21, zb, 0.13, 0.42, bD * 0.7, pie, 'hormigon')); }
      return a;
    },
    planta_maceta: (c, e, [W, H, D]) => {
      const dm = Math.min(W, D) * 0.55, hm = H * 0.32, maceta = '#a65a3a', a = [C(0, hm * 0.45, 0, dm * 0.86, hm * 0.9, maceta, 'ceramica'), C(0, hm * 0.95, 0, dm, hm * 0.12, oscuro(maceta, 0.9), 'ceramica'), C(0, hm * 0.98, 0, dm * 0.88, 0.02, '#4a3527')];
      a.push(C(0, hm + (H - hm) * 0.25, 0, 0.035, (H - hm) * 0.5, '#5b4630', 'corteza'));
      for (let i = 0; i < 7; i++) { const g = i * 2.4, r = i ? 0.22 : 0, k = 0.55 + az(i, 2) * 0.35; a.push(S(Math.cos(g) * r * W * 0.5, hm + (H - hm) * (0.5 + az(i, 5) * 0.3), Math.sin(g) * r * D * 0.5, W * 0.48 * k, (H - hm) * 0.42 * k, D * 0.48 * k, oscuro(c, 0.85 + az(i, 9) * 0.3), 'hojas')); }
      return a;
    },
    /* ───────── exterior ───────── */
    banca: (c, e, [W, H, D]) => {
      const hierro = '#26292c', a: Pz[] = [], n = 4, ys = 0.43;
      for (const x of [-1, 1]) {
        const lx = x * (W / 2 - 0.12);
        a.push(B(lx, 0.21, D * 0.22, 0.05, 0.42, 0.05, hierro, 'metal'), B(lx, 0.21, -D * 0.22, 0.05, 0.42, 0.05, hierro, 'metal'), B(lx, ys - 0.03, 0, 0.05, 0.05, D * 0.85, hierro, 'metal'));
        a.push(giro(B(lx, ys + (H - ys) / 2, -D * 0.33, 0.05, H - ys + 0.02, 0.05, hierro, 'metal'), [-0.2, 0, 0]), giro(B(lx, 0.62, D * 0.05, 0.045, 0.04, D * 0.5, hierro, 'metal'), [0, 0, 0]), B(lx, 0.02, 0, 0.09, 0.04, D * 0.62, hierro, 'metal'));
      }
      for (let i = 0; i < n; i++) a.push(B(0, ys + 0.015, -D * 0.25 + i * (D * 0.6 / (n - 1)), W, 0.03, D * 0.12, c, 'madera'));
      for (let i = 0; i < 3; i++) a.push(giro(B(0, ys + 0.14 + i * (H - ys - 0.18) / 3 + 0.05, -D * 0.33 - 0.04 - i * 0.03, W, 0.09, 0.025, c, 'madera'), [-0.2, 0, 0]));
      return a;
    },
    tacho: (c, e, [W, H, D]) => {
      const d = Math.min(W, D), a = [C(0, H * 0.46, 0, d * 0.9, H * 0.88, c, 'plastico'), C(0, 0.02, 0, d * 0.82, 0.04, oscuro(c, 0.7), 'plastico'), C(0, H * 0.91, 0, d, 0.05, oscuro(c, 0.8), 'plastico'), C(0, H * 0.96, 0, d * 0.94, 0.06, oscuro(c, 0.85), 'plastico')];
      for (const y of [0.3, 0.62]) a.push(C(0, H * y, 0, d * 0.92, 0.025, oscuro(c, 0.88), 'plastico'));
      a.push(B(0, H * 0.99, 0, d * 0.4, 0.03, 0.05, NEGRO, 'plastico'));
      return a;
    },
    macetero: (c, e, [W, H, D]) => {
      const hh = H * 0.62, a = [B(0, hh / 2, 0, W - 0.04, hh, D - 0.04, c, 'hormigon'), B(0, hh + 0.025, 0, W, 0.05, D, oscuro(c, 1.06), 'hormigon'), B(0, hh + 0.04, 0, W - 0.12, 0.02, D - 0.12, '#4a3527')];
      const n = Math.max(2, Math.round(W / 0.35));
      for (let i = 0; i < n; i++) { const k = 0.7 + az(i, 4) * 0.4; a.push(S(-W / 2 + 0.12 + (W - 0.24) * (i + 0.5) / n, hh + (H - hh) * 0.5, (az(i, 6) - 0.5) * D * 0.25, (W - 0.1) / n * 1.3 * k, (H - hh) * 0.95 * k, D * 0.75 * k, oscuro('#4f8a3a', 0.85 + az(i, 8) * 0.3), 'hojas')); }
      return a;
    },
    toldo: (c, e, [W, H, D]) => {
      const met = '#6f767d', a: Pz[] = [];
      for (const x of [-1, 1]) for (const z of [-1, 1]) a.push(C(x * (W / 2 - 0.1), (H - 0.08) / 2, z * (D / 2 - 0.1), 0.06, H - 0.08, met, 'metal'), C(x * (W / 2 - 0.1), 0.01, z * (D / 2 - 0.1), 0.16, 0.02, met, 'metal'));
      for (const z of [-1, 1]) a.push(CX(0, H - 0.1, z * (D / 2 - 0.1), 0.05, W - 0.2, met, 'metal'));
      for (const x of [-1, 1]) a.push(CZ(x * (W / 2 - 0.1), H - 0.1, 0, 0.05, D - 0.2, met, 'metal'));
      a.push(B(0, H - 0.04, 0, W, 0.03, D, c, 'tela'));
      const n = Math.max(4, Math.round(W / 0.33));
      for (let i = 0; i < n; i++) { const x = -W / 2 + W * (i + 0.5) / n; for (const z of [-1, 1]) a.push(B(x, H - 0.12, z * (D / 2 + 0.005), W / n - 0.01, 0.16, 0.012, i % 2 ? c : oscuro(c, 1.25), 'tela')); }
      return a;
    },
    caseta: (c, e, [W, H, D]) => {
      const hw = H - 0.25, a = [B(0, 0.06, 0, W + 0.1, 0.12, D + 0.1, '#9b968c', 'hormigon'), B(0, 0.12 + (hw - 0.12) / 2, 0, W, hw - 0.12, D, c, 'enlucido'), B(0, hw + 0.08, 0, W + 0.36, 0.16, D + 0.36, oscuro(c, 0.7), 'hormigon'), B(0, hw + 0.165, 0, W + 0.4, 0.01, D + 0.4, '#5d6166', 'chapa')];
      const marco = '#3c4247';
      /* ventanas al frente y a un lado, con marco de aluminio y antepecho */
      for (const [x, z, sx, sz] of [[0, D / 2, W * 0.66, 0.06], [-W / 2, 0.2, 0.06, D * 0.5]] as number[][]) {
        a.push(V(x, 1.5, z, sx, 0.85, sz)); const fx = sx > sz;
        a.push(B(x, 1.5 + 0.45, z, fx ? sx + 0.06 : 0.08, 0.05, fx ? 0.08 : sz + 0.06, marco, 'metal'), B(x, 1.5 - 0.45, z, fx ? sx + 0.1 : 0.12, 0.05, fx ? 0.12 : sz + 0.1, marco, 'metal'));
        a.push(B(x + (fx ? sx / 2 : 0), 1.5, z + (fx ? 0 : sz / 2), 0.05, 0.9, 0.08, marco, 'metal'), B(x - (fx ? sx / 2 : 0), 1.5, z - (fx ? 0 : sz / 2), 0.05, 0.9, 0.08, marco, 'metal'));
      }
      a.push(B(W / 2 + 0.005, 1.05, 0.45, 0.04, 1.9, 0.8, '#5a6066', 'metal'), ...tirador(W / 2 + 0.02, 1.05, 0.15, 0.12, true).map((p: Pz) => giro(p, [0, PI / 2, 0])));
      return a;
    },
    /* ───────── naturaleza ───────── */
    arbusto: (c, e, [W, H, D]) => {
      const a: Pz[] = [];
      for (let i = 0; i < 7; i++) { const g = i * 2.1 + 0.3, r = i ? 0.28 : 0, k = i ? 0.55 + az(i, 1) * 0.25 : 0.8; a.push(S(Math.cos(g) * r * W, H * (i ? 0.38 + az(i, 3) * 0.2 : 0.5), Math.sin(g) * r * D, W * k, H * k * 1.1, D * k, oscuro(c, 0.82 + az(i, 7) * 0.35), 'hojas')); }
      return a;
    },
    roca: (c, e, [W, H, D]) => [S(0, H * 0.42, 0, W * 0.92, H * 0.95, D * 0.85, c, 'piedra', { r: [0.15, 0.4, -0.1] }), S(W * 0.22, H * 0.3, D * 0.12, W * 0.55, H * 0.6, D * 0.6, oscuro(c, 0.92), 'piedra', { r: [-0.2, 1.1, 0.2] }), S(-W * 0.25, H * 0.22, -D * 0.15, W * 0.45, H * 0.45, D * 0.5, oscuro(c, 1.06), 'piedra', { r: [0.3, 2.2, 0] })],
    palmera: (c, e, [W, H, D]) => {
      const a: Pz[] = [], n = 9, tronco = '#8a7356'; let x = 0;
      for (let i = 0; i < n; i++) { const h = (H * 0.9) / n, y = h * (i + 0.5), nx = Math.sin((i + 1) / n * 1.2) * W * 0.06; a.push(C((x + nx) / 2, y, 0, 0.34 - i * 0.012, h * 1.02, i % 2 ? tronco : oscuro(tronco, 0.9), 'corteza')); x = nx; }
      const top = H * 0.9, R = Math.min(W, D) / 2;
      /* 9 hojas en arco: 4 tramos seguidos que van cayendo (cada tramo empieza donde acaba el anterior) */
      for (let k = 0; k < 9; k++) {
        const g = k * 2 * PI / 9 + 0.2, l = R * 0.27; let px = x, py = top + 0.05, pz = 0, pitch = 0.45 - az(k, 21) * 0.2;
        for (let j = 0; j < 4; j++) {
          const dx = Math.cos(pitch) * Math.cos(g), dy = Math.sin(pitch), dz = -Math.cos(pitch) * Math.sin(g);
          a.push(B(px + dx * l / 2, py + dy * l / 2, pz + dz * l / 2, l * 1.08, 0.03, 0.42 - j * 0.08, oscuro(c, 0.88 + j * 0.06), 'hojas', { r: [0, g, pitch] }));
          px += dx * l; py += dy * l; pz += dz * l; pitch -= 0.38;
        }
      }
      for (let k = 0; k < 4; k++) a.push(S(x + Math.cos(k * 1.6) * 0.16, top - 0.12, Math.sin(k * 1.6) * 0.16, 0.16, 0.18, 0.16, '#6b4a2a', 'madera'));
      return a;
    },
    /* ───────── industrial y bodega ───────── */
    tarima: (c, e, [W, H, D]) => {
      const a: Pz[] = [], tt = H * 0.16, bl = H - 2 * tt, k = oscuro(c, 0.85);
      for (let i = 0; i < 7; i++) a.push(B(0, H - tt / 2, -D / 2 + 0.05 + i * (D - 0.1) / 6, W, tt, 0.1, i % 2 ? c : oscuro(c, 0.95), 'madera'));
      for (const x of [-1, 0, 1]) { a.push(B(x * (W / 2 - 0.05), tt + bl / 2, 0, 0.1, 0.02, D, k, 'madera')); for (const z of [-1, 0, 1]) a.push(B(x * (W / 2 - 0.05), tt + bl / 2, z * (D / 2 - 0.06), 0.1, bl, 0.12, k, 'madera')); a.push(B(x * (W / 2 - 0.05), tt / 2, 0, 0.1, tt, D, c, 'madera')); }
      return a;
    },
    barril: (c, e, [W, H, D]) => {
      const d = Math.min(W, D), a = [C(0, H / 2, 0, d * 0.96, H - 0.02, c, 'metal'), C(0, 0.012, 0, d, 0.024, oscuro(c, 0.8), 'metal'), C(0, H - 0.012, 0, d, 0.024, oscuro(c, 0.8), 'metal')];
      for (const y of [0.33, 0.66]) a.push(C(0, H * y, 0, d, 0.03, oscuro(c, 0.9), 'metal'));
      a.push(C(d * 0.25, H + 0.004, 0, 0.06, 0.012, '#9aa2a8', 'metal'), C(-d * 0.28, H + 0.003, 0.05, 0.04, 0.008, '#9aa2a8', 'metal'));
      return a;
    },
    caja_madera: (c, e, [W, H, D]) => {
      const a = [B(0, H / 2, 0, W - 0.03, H - 0.03, D - 0.03, oscuro(c, 0.92), 'madera')], k = oscuro(c, 0.75), t = 0.07, g = 0.022;
      for (const y of [t / 2, H - t / 2]) for (const z of [-1, 1]) { a.push(B(0, y, z * (D / 2 - g / 2), W, t, g, k, 'madera')); a.push(B(z * (W / 2 - g / 2), y, 0, g, t, D, k, 'madera')); }
      for (const x of [-1, 1]) for (const z of [-1, 1]) a.push(B(x * (W / 2 - t / 2), H / 2, z * (D / 2 - g / 2), t, H, g, k, 'madera'));
      for (const z of [-1, 1]) a.push(giro(B(0, H / 2, z * (D / 2 - g / 2 + 0.002), Math.hypot(W, H) - 0.15, t * 0.9, g, k, 'madera'), [0, 0, Math.atan2(H, W) * z]));
      return a;
    },
    tanque: (c, e, [W, H, D]) => {
      const d = Math.min(W, D), hp = 0.3, a = [C(0, hp + (H - hp - d * 0.12) / 2, 0, d, H - hp - d * 0.12, c, 'metal'), S(0, H - d * 0.12, 0, d, d * 0.24, d, c, 'metal')];
      for (const y of [0.35, 0.6, 0.85]) a.push(C(0, hp + (H - hp) * y, 0, d + 0.02, 0.04, oscuro(c, 0.88), 'metal'));
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) a.push(B(x * d * 0.33, hp / 2, z * d * 0.33, 0.1, hp, 0.1, ACERO, 'metal'));
      for (let i = 0; i < Math.floor((H - hp) / 0.3); i++) a.push(B(d / 2 + 0.06, hp + 0.15 + i * 0.3, 0, 0.03, 0.025, 0.4, '#5d646a', 'metal'));
      for (const z of [-1, 1]) a.push(B(d / 2 + 0.06, H / 2, z * 0.2, 0.04, H - 0.2, 0.04, '#5d646a', 'metal'));
      return a;
    },
    /* ───────── señalización ───────── */
    cono: (c, e, [W, H, D]) => {
      const a = [B(0, 0.015, 0, W, 0.03, D, GOMA, 'goma')], n = 6;
      for (let i = 0; i < n; i++) { const f = i / n, d0 = W * 0.78 * (1 - f * 0.85), h = (H - 0.05) / n; const banda = i === 2 || i === 4; a.push(C(0, 0.03 + h * (i + 0.5), 0, d0 * (1 - 0.85 / n / 2), h * 1.01, banda ? '#f2f2ee' : c, banda ? 'pintura' : 'plastico')); }
      return a;
    },
    valla: (c, e, [W, H, D]) => {
      /* barrera tipo New Jersey: pie ancho, cara inclinada y lomo estrecho, con ranuras para la grúa */
      const k = oscuro(c, 0.95), a = [B(0, 0.04, 0, W, 0.08, D, c, 'hormigon'), B(0, 0.08 + 0.12, 0, W, 0.24, D * 0.86, c, 'hormigon'), B(0, 0.32 + (H - 0.32) / 2, 0, W, H - 0.32, D * 0.36, c, 'hormigon')];
      for (const z of [-1, 1]) a.push(giro(B(0, 0.42, z * D * 0.26, W, 0.36, 0.06, k, 'hormigon'), [z * 0.38, 0, 0]));
      for (const x of [-1, 1]) a.push(B(x * W * 0.3, 0.05, 0, 0.16, 0.06, D + 0.002, '#5f5c55'));
      return a;
    }
  };

  /* ───────── vehículos: carrocería con capó, habitáculo con vidrios y pilares, ruedas con llanta, luces y parachoques ───────── */
  function rueda(x: number, z: number, d: number, w: number, y = d / 2): Pz[] { return [CZ(x, y, z, d, w, GOMA, 'goma'), CZ(x, y, z + Math.sign(z) * 0.006, d * 0.62, w + 0.012, CROMO, 'cromo'), CZ(x, y, z + Math.sign(z) * 0.012, d * 0.18, w + 0.02, '#5c6166', 'metal')]; }
  function cocheV2(tipo: string, col: string, [L, H, W]: number[]): Pz[] {
    if (tipo === 'camion') return camionV2(col, [L, H, W]);
    const P: Record<string, any> = { sedan: { dr: 0.66, cab: [-0.28, 0.2], capo: 0.5, techo: 1 }, suv: { dr: 0.76, cab: [-0.42, 0.22], capo: 0.58, techo: 1 }, hatchback: { dr: 0.64, cab: [-0.46, 0.18], capo: 0.52, techo: 1 }, pickup: { dr: 0.78, cab: [-0.06, 0.24], capo: 0.6, techo: 1 } };
    const p = P[tipo] || P.sedan, dr = p.dr, g = dr * 0.28, hb = H * (tipo === 'suv' || tipo === 'pickup' ? 0.48 : 0.44), yb = g + hb / 2, a: Pz[] = [];
    const vid = '#26323b', mold = '#2a2d30', x0 = p.cab[0] * L, x1 = p.cab[1] * L, hc = H - g - hb;
    a.push(B(0, yb, 0, L - 0.12, hb, W - 0.04, col, 'pintura'));                                                        /* carrocería */
    a.push(B(L / 2 - 0.08, g + hb * 0.38, 0, 0.16, hb * 0.55, W - 0.08, mold, 'plastico'), B(-L / 2 + 0.08, g + hb * 0.38, 0, 0.16, hb * 0.55, W - 0.08, mold, 'plastico'));   /* parachoques */
    a.push(B(L * 0.36, g + hb + 0.01, 0, L * 0.26, 0.02, W - 0.12, oscuro(col, 0.96), 'pintura'));                         /* capó */
    if (tipo === 'pickup') { const xb = (x0 - L / 2 + 0.1) / 2, lb = x0 - (-L / 2 + 0.1); for (const z of [-1, 1]) a.push(B(xb, g + hb + 0.2, z * (W / 2 - 0.05), lb, 0.4, 0.06, col, 'pintura')); a.push(B(-L / 2 + 0.13, g + hb + 0.2, 0, 0.06, 0.4, W - 0.06, col, 'pintura'), B(xb, g + hb + 0.01, 0, lb, 0.02, W - 0.16, '#2b2d2f', 'goma')); }
    /* habitáculo: techo, vidrios inclinados y pilares */
    const yc = g + hb + hc / 2, inc = 0.32;
    a.push(B((x0 + x1) / 2, H - 0.035, 0, x1 - x0 - hc * 0.5, 0.07, W * 0.84, col, 'pintura'));
    a.push(giro(V(x1 - hc * 0.2, yc, 0, 0.03, hc / Math.cos(inc + 0.5), W * 0.8, vid), [0, 0, inc + 0.5]));                /* parabrisas */
    a.push(giro(V(x0 + hc * (tipo === 'hatchback' || tipo === 'suv' ? 0.08 : 0.2), yc, 0, 0.03, hc / Math.cos(inc + 0.3), W * 0.8, vid), [0, 0, -(inc + (tipo === 'hatchback' || tipo === 'suv' ? 0.05 : 0.3))]));
    for (const z of [-1, 1]) { a.push(V((x0 + x1) / 2, yc, z * W * 0.43, x1 - x0 - hc * 0.55, hc * 0.86, 0.02, vid)); a.push(B((x0 + x1) / 2 + (x1 - x0) * 0.05, yc, z * W * 0.432, 0.06, hc * 0.86, 0.025, mold, 'plastico')); }
    for (const z of [-1, 1]) { a.push(B(L / 2 - 0.05, g + hb * 0.78, z * (W / 2 - 0.2), 0.04, hb * 0.18, 0.3, '#f4f1e2', 'cromo'), B(-L / 2 + 0.05, g + hb * 0.8, z * (W / 2 - 0.18), 0.04, hb * 0.16, 0.26, '#b0161c', 'plastico')); }   /* faros y pilotos */
    for (const z of [-1, 1]) a.push(B(x1 - 0.12, g + hb + 0.1, z * (W / 2 + 0.03), 0.12, 0.08, 0.06, oscuro(col, 0.9), 'pintura'));   /* retrovisores */
    a.push(B(L / 2 - 0.045, g + hb * 0.55, 0, 0.03, hb * 0.28, W * 0.36, '#151719', 'cromo'));                              /* parrilla */
    for (const z of [-1, 1]) for (const x of [L * 0.32, -L * 0.3]) a.push(B(x, g + hb * 0.62, z * (W / 2 - 0.018), 0.14, 0.02, 0.012, CROMO, 'cromo'));   /* manillas */
    const wd = Math.min(0.26, W * 0.14); for (const x of [L * 0.31, -L * 0.31]) for (const z of [-1, 1]) a.push(...rueda(x, z * (W / 2 - wd / 2 + 0.01), dr, wd));
    return a;
  }
  function camionV2(col: string, [L, H, W]: number[]): Pz[] {
    const dr = 1.0, g = 0.62, a: Pz[] = [], lc = L * 0.24, xc = L / 2 - lc / 2, carga = '#e9e8e3';
    a.push(B(-L * 0.05, g + 0.12, 0, L * 0.88, 0.24, W * 0.5, '#2a2d30', 'metal'));                                        /* chasis */
    a.push(B(xc, g + 0.24 + (H * 0.72 - 0.24) / 2, 0, lc, H * 0.72 - 0.24, W, col, 'pintura'), B(xc - 0.05, H * 0.76, 0, lc - 0.2, H * 0.08, W - 0.1, oscuro(col, 0.9), 'pintura'));
    a.push(V(L / 2 + 0.005, g + 0.24 + (H * 0.72 - 0.24) * 0.68, 0, 0.03, (H * 0.72 - 0.24) * 0.4, W - 0.25, '#26323b'));
    for (const z of [-1, 1]) { a.push(V(xc + 0.15, g + 0.24 + (H * 0.72 - 0.24) * 0.66, z * (W / 2 + 0.005), lc * 0.42, (H * 0.72 - 0.24) * 0.38, 0.02, '#26323b'), B(L / 2 - 0.08, g + 0.5, z * (W / 2 - 0.25), 0.05, 0.16, 0.36, '#f4f1e2', 'cromo'), B(L / 2 - 0.25, H * 0.6, z * (W / 2 + 0.16), 0.06, 0.32, 0.04, '#2a2d30', 'plastico')); }
    a.push(B(L / 2 - 0.02, g + 0.25, 0, 0.12, 0.3, W, '#2a2d30', 'plastico'), B(L / 2 + 0.005, g + 0.75, 0, 0.02, 0.42, W * 0.5, '#151719', 'cromo'));
    const lk = L - lc - 0.25, xk = -L / 2 + lk / 2; a.push(B(xk, g + 0.24 + (H - g - 0.24) / 2, 0, lk, H - g - 0.24, W, carga, 'pintura'));
    for (let i = 1; i < Math.floor(lk / 0.6); i++) for (const z of [-1, 1]) a.push(B(-L / 2 + i * lk / Math.floor(lk / 0.6), g + 0.24 + (H - g - 0.24) / 2, z * (W / 2 + 0.006), 0.04, H - g - 0.3, 0.012, '#cfcdc6', 'pintura'));
    for (const z of [-1, 1]) a.push(B(-L / 2 - 0.004, g + 0.24 + (H - g - 0.24) / 2, z * W * 0.25, 0.012, H - g - 0.3, W * 0.48, '#d9d7d0', 'pintura'));
    for (const x of [L * 0.34, -L * 0.18, -L * 0.32]) for (const z of [-1, 1]) a.push(...rueda(x, z * (W / 2 - 0.17), dr, 0.32));
    return a;
  }

  /* ───────── árbol (tipo «arbol»): tronco con ramas y copa de varias masas ───────── */
  function arbolV2(col: string, [W, H, D]: number[]): Pz[] {
    const ht = H * 0.42, tronco = '#5e4630', a: Pz[] = [C(0, ht / 2, 0, 0.3, ht, tronco, 'corteza'), C(0, 0.08, 0, 0.42, 0.16, oscuro(tronco, 0.9), 'corteza')];
    for (const [g, k] of [[0.4, 1], [2.5, 0.8], [4.4, 0.9]]) a.push(C(Math.cos(g) * 0.22, ht + 0.45, -Math.sin(g) * 0.22, 0.12 * k, 0.8, tronco, 'corteza', { r: [Math.sin(g) * 0.6, 0, Math.cos(g) * 0.6] }));
    const yc = ht + (H - ht) * 0.44;
    a.push(S(0, yc, 0, W * 0.74, (H - ht) * 0.8, D * 0.74, col, 'hojas'));
    for (let i = 0; i < 7; i++) { const g = i * 0.9 + 0.2, r = 0.26, k = 0.42 + az(i, 13) * 0.16; a.push(S(Math.cos(g) * r * W, yc + (az(i, 17) - 0.4) * (H - ht) * 0.4, Math.sin(g) * r * D, W * k, (H - ht) * k * 0.9, D * k, oscuro(col, 0.82 + az(i, 19) * 0.32), 'hojas')); }
    return a;
  }

  /* ───────── registrar: v2 en las fichas, mv: 2 en lo que se coloca desde ahora ───────── */
  for (const k in V2) if (OBJ[k]) OBJ[k].v2 = V2[k];
  OO.cocheV2 = cocheV2; OO.arbolV2 = arbolV2; OO.V2 = V2;
  const VERSION_ACTUAL = 2;
  for (const it of ITEMS) {
    const t = String(it.tipo || ''), sub = t.slice(t.indexOf(':') + 1);
    const conV2 = (t.startsWith('objeto:') && OBJ[sub]) || t === 'coche' || t === 'arbol' || t.startsWith('proc:');
    if (conV2 && it.datos) it.datos.mv = VERSION_ACTUAL;
  }
  /* modelo v2 de un objeto ya construido en v1 por catalogo.js: canto suave en sus cajas (los procedurales y los objetos sin v2 propia) y
     acabados por color en la vegetación procedural */
  function suavizar(parts: Pz[], vegetacion: boolean): Pz[] {
    for (const p of parts) {
      if (p.t || p.a || p.f === 't' || p.f === 'l' || p.f === 'poly') continue;
      if (vegetacion && p.c) { const cc = new (window as any).THREE.Color(p.c), hsl: any = {}; cc.getHSL(hsl); if (hsl.h > 0.17 && hsl.h < 0.45 && hsl.s > 0.2) { p.a = 'hojas'; continue; } if (hsl.h < 0.12 && hsl.s > 0.15 && hsl.l < 0.45) { p.a = 'corteza'; continue; } if (hsl.s < 0.12 && p.f === 's') { p.a = 'piedra'; continue; } }
      if (p.f === 'b') p.bv = true;
    }
    return parts;
  }
  /* la v2 cabe siempre en la caja de la ficha (ancho W, alto H, fondo D, base en y = 0): si una manilla, un retrovisor o la copa de un árbol
     sale de ella, el modelo se ajusta en ese eje (misma huella y misma colisión que la v1) */
  function encajar(parts: Pz[], W: number, H: number, D: number, vuelta = 0): Pz[] {
    const T3 = (window as any).THREE; if (!T3) return parts;
    const b = new T3.Box3(), v = new T3.Vector3(), m = new T3.Matrix4(), q = new T3.Quaternion(), e = new T3.Euler();
    const matriz = (p: Pz) => { if (p.q) q.fromArray(p.q); else if (p.r) q.setFromEuler(e.set(p.r[0], p.r[1], p.r[2])); else q.set(0, 0, 0, 1); return m.compose(v.set(p.p[0], p.p[1], p.p[2]), q, new T3.Vector3(p.s[0], p.s[1], p.s[2])); };
    for (const p of parts) { if (!p.p || !p.s || p.f === 'poly' || p.f === 't') continue; const mm = matriz(p).clone(); for (let i = 0; i < 8; i++) b.expandByPoint(new T3.Vector3(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5).applyMatrix4(mm)); }
    if (b.isEmpty()) return parts;
    const k = (lo: number, hi: number, a: number, c: number) => (lo >= a - 1e-4 && hi <= c + 1e-4) ? null : { f: (c - a) / Math.max(1e-6, hi - lo), lo, a };
    const ax = [k(b.min.x, b.max.x, -W / 2, W / 2), k(b.min.y, b.max.y, Math.max(-0.02, Math.min(0, b.min.y)), H), k(b.min.z, b.max.z, -D / 2, D / 2)];
    if (!ax[0] && !ax[1] && !ax[2]) return parts;
    for (const p of parts) for (let i = 0; i < 3; i++) { const c = ax[i]; if (!c || !p.p) continue; p.p[i] = c.a + (p.p[i] - c.lo) * c.f; if (p.s) p.s[i] *= c.f; }
    return vuelta < 3 ? encajar(parts, W, H, D, vuelta + 1) : parts;   /* las piezas giradas no escalan justo por eje: otra vuelta */
  }
  /* puertas y ventanas (todas, las de siempre y las nuevas: solo cambia el sombreado, no las piezas): madera, metal o pintura por el
     color de cada pieza y canto suave en las cajas */
  function acabarAbertura(parts: Pz[]): Pz[] {
    const T3 = (window as any).THREE; if (!T3) return parts;
    const hsl: any = {};
    for (const p of parts) {
      if (!p || p.t || p.a || p.oculta || p.ayuda || p.f === 't' || p.f === 'l' || p.f === 'poly' || !p.c) continue;
      new T3.Color(p.c).getHSL(hsl);
      const chico = p.s && Math.max(p.s[0], p.s[1], p.s[2]) < 0.4;
      if (hsl.h > 0.02 && hsl.h < 0.13 && hsl.s > 0.22 && hsl.l < 0.72) p.a = 'madera';
      else if (hsl.s < 0.1 && chico) p.a = hsl.l > 0.4 ? 'cromo' : 'metal';
      else if (hsl.s < 0.14 && hsl.l < 0.62) p.a = 'metal';
      else if (p.f === 'b') p.bv = true;
    }
    return parts;
  }
  /* construir con versión: catalogo.js dibuja la v1; aquí la v2 cuando el objeto la pide */
  const construirBase = OO.construir;
  let clasico = false; try { clasico = localStorage.getItem('oo-catalogo-v1') === '1'; } catch (e) { /* sin almacenamiento */ }   /* interruptor oculto: modelos de antes (comparar rendimiento) */
  OO.catalogoClasico = clasico;
  const real = (k: string): boolean => !!(window.OOModelos && window.OOModelos.listo(k));
  OO.construir = function (o: any) {
    if (clasico) return construirBase(o);
    const e = (o && o.datos) || {}, t = String((o && o.tipo) || '');
    const b0 = t.split(':')[0];
    if ((b0 === 'puerta' || b0 === 'ventana') && !e.modelo) { try { return acabarAbertura(construirBase(o)); } catch (err) { console.warn('aberturas', err); } }
    if ((+e.mv || 1) >= 2) {
      const ci = t.indexOf(':'), base = ci < 0 ? t : t.slice(0, ci), sub = ci < 0 ? '' : t.slice(ci + 1);
      try {
        if (base === 'objeto' && OBJ[sub]) {
          const c = OBJ[sub], s = [+e.sx || c.d[0], +e.sy || c.d[1], +e.sz || c.d[2]];
          if (c.modelo && real(c.modelo)) return construirBase(o);   /* la malla real del juego manda (catalogo_extra.ts) */
          if (c.v2) return encajar(c.v2(e.color || c.color, e, s), s[0], s[1], s[2]);
          return suavizar(construirBase(o), false);
        }
        if (base === 'coche') { const k = OO.COCHES[e.subtipo] ? e.subtipo : 'sedan', cc = OO.COCHES[k]; if (cc.modelo && real(cc.modelo)) return construirBase(o); const s = [+e.sx || cc[1], +e.sy || cc[2], +e.sz || cc[3]]; return encajar(cocheV2(k, e.color || '#8a1f22', s), s[0], s[1], s[2]); }
        if (base === 'arbol') { const s = [+e.sx || 3.5, +e.sy || 5.5, +e.sz || 3.5]; return encajar(arbolV2(e.color || '#4f7a3a', s), s[0], s[1], s[2]); }
        if (base === 'puerta' || base === 'ventana') return acabarAbertura(construirBase(o));
        if (base === 'proc') return suavizar(construirBase(o), /arbol|arbusto|palmera|maceta|jardinera|roca|tronco|seto|cesped|flor/.test(sub));
      } catch (err) { console.warn('catálogo v2', t, err); }
    }
    return construirBase(o);
  };
  OO.VERSION_MODELOS = VERSION_ACTUAL;
  /* ¿tiene este objeto una versión más nueva de su modelo? (inspector y «Actualizar modelos del catálogo») */
  OO.versionDe = (o: any): { tiene: number; ultima: number } | null => {
    const t = String((o && o.tipo) || ''), sub = t.slice(t.indexOf(':') + 1);
    const versionable = (t.startsWith('objeto:') && OBJ[sub]) || t === 'coche' || t === 'arbol' || t.startsWith('proc:');
    if (!versionable) return null;
    return { tiene: +((o.datos || {}).mv) || 1, ultima: VERSION_ACTUAL };
  };
})();
