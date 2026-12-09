import { planear, piezas, balcon } from './modelo.js';
const roble = { color: '#b9824c', roughness: 0.55 }, nogal = { color: '#6b4426', roughness: 0.5 }, blanco = { color: '#f1eee8', roughness: 0.85 };
const acero = { color: '#2d3236', roughness: 0.45, metalness: 0.7 }, inox = { color: '#d5d8da', roughness: 0.22, metalness: 1 }, vidrio = { color: '#a9d3d4', roughness: 0.03, transparent: true, opacity: 0.38, metalness: 0, clearcoat: 1 };
const concreto = { color: '#b7b2a8', roughness: 0.92 }, piedra = { color: '#a39a8a', roughness: 0.95 }, piedraOsc = { color: '#8a8172', roughness: 0.95 };
const pared = (x0, z0, x1, z1, h, m = blanco, g = 0.15) => { const la = Math.hypot(x1 - x0, z1 - z0); return { t: 'prisma', o: [x0, z0], u: [(x1 - x0) / la, (z1 - z0) / la], pts: [[0, 0], [la, 0], [la, h], [0, h]], gros: g / 2, mat: m }; };
const losa = (x0, z0, x1, z1, y, e, m) => ({ t: 'losa', poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0: y - e, y1: y, mat: m });

export const PRESETS = [
  { titulo: 'Casa de madera · en L', sub: 'Zancas laterales, contrahuella cerrada, barrotes torneados y postes de arranque · 16 × 17,5 cm, huella 28 cm (2c + h = 63 cm)',
    cam: [7.4, 3.4, 4.4], mira: [2.0, 1.2, -1.2], fov: 42, suelo: { color: '#c9b79c', roughness: 0.8 },
    piezas: () => { const p = planear({ alto: 2.8, ancho: 1.0, forma: 'L', giro: 'izq' });
      const est = { estructura: 'zancas', contrahuella: 'cerrada', grosorHuella: 0.04, mat: { huella: roble, contra: blanco, zanca: nogal, pasamanos: nogal, poste: nogal, balaustre: blanco }, baranda: { der: 'madera', izq: 'madera' } };
      const f2 = p.seg[2], ze = f2.o[1] - (f2.n - 1) * p.h;
      return [...piezas(p, est), losa(f2.o[0] - 2.5, ze - 3, f2.o[0] + 0.5 + 0.3, ze, 2.8, 0.22, blanco), pared(f2.o[0] + 0.575, ze - 3, f2.o[0] + 0.575, ze + 0.0, 2.8, blanco, 0.15)]; } },
  { titulo: 'Moderna flotante · recta', sub: 'Peldaños volados empotrados en la pared, contrahuella abierta, vidrio templado y pasamanos de pared · 16 × 17,5 cm',
    cam: [5.8, 1.9, 6.6], mira: [2.1, 1.45, -0.2], fov: 44, suelo: { color: '#d9d4cc', roughness: 0.6 },
    piezas: () => { const p = planear({ alto: 2.8, ancho: 0.95, descanso: false });
      const est = { estructura: 'volado', contrahuella: 'abierta', grosorHuella: 0.07, nariz: 0, metidoBaranda: 0.04, mat: { huella: roble, pasamanos: inox, metal: inox, vidrio }, baranda: { der: 'vidrio', izq: 'ninguna' }, pasamanosPared: 'izq' };
      return [...piezas(p, est), pared(-1, -0.535, 6, -0.535, 3.2, { color: '#e9e6df', roughness: 0.9 }, 0.12)]; } },
  { titulo: 'Industrial · en U', sub: 'Zancas de chapa de acero, peldaños de chapa estriada abiertos, barrotes y pasamanos tubular continuo · 18 × 16,5 cm',
    cam: [-4.6, 4.4, 6.6], mira: [1.0, 1.4, -0.9], fov: 40, suelo: { color: '#9b9a96', roughness: 0.85 },
    piezas: () => { const p = planear({ alto: 3.0, ancho: 1.0, forma: 'U', giro: 'izq', ojo: 0.15 });
      const est = { estructura: 'metal', contrahuella: 'abierta', grosorHuella: 0.008, nariz: 0.0, mat: { huella: { color: '#7d8287', roughness: 0.4, metalness: 0.8 }, zanca: acero, pasamanos: acero, metal: acero }, baranda: { der: 'barrotes', izq: 'barrotes' } };
      return piezas(p, est); } },
  { titulo: 'Exterior de concreto · recta ancha', sub: 'Maciza con nariz marcada, muros bajos a los lados y pasamanos de acero en uno · 7 × 15 cm, huella 33 cm',
    cam: [-3.4, 2.4, 4.4], mira: [1.0, 0.5, 0], suelo: { color: '#8fae6a', roughness: 1 },
    piezas: () => { const p = planear({ alto: 1.05, ancho: 1.8, huella: 0.33, contrahuellaMax: 0.15 });
      const est = { estructura: 'macizo', hastaSuelo: true, narizMarcada: true, metidoBaranda: -0.075, mat: { huella: concreto, nariz: { color: '#8d8a84', roughness: 0.7 }, muro: concreto, remate: { color: '#d2cdc3', roughness: 0.8 }, pasamanos: acero }, baranda: { izq: 'muro', der: 'muro' }, pasamanosPared: 'izq' };
      const L = (p.seg[0].n - 1) * p.h; return [...piezas(p, est), losa(L, -2.5, L + 3, 2.5, 1.05, 1.05, concreto), pared(L + 2.6, -2.5, L + 2.6, 2.5, 3.6, { color: '#e8e1d2', roughness: 0.9 }, 0.25)]; } },
  { titulo: 'Balcón de castillo · se pega a la pared', sub: 'Toma el nivel del piso interior (3,2 m), losa con ménsulas de piedra, almenas en los lados abiertos y puerta de salida abierta',
    cam: [6.2, 6.4, 4.6], mira: [0.2, 3.5, 0], fov: 40, suelo: { color: '#7d9a5c', roughness: 1 },
    piezas: () => { const est = { baranda: 'almenas', mat: { losa: piedra, mensula: piedraOsc, muro: piedra, remate: piedraOsc } };
      const out = balcon({ ancho: 3.0, fondo: 1.4, y: 3.2, grosor: 0.25, mensulas: true, est });
      /* muro del castillo (0,6 m) con la puerta de salida: dos machones y un dintel */
      const m = { color: '#9c9383', roughness: 0.95 };
      out.push({ t: 'caja', c: [-0.3, 3.5, -2.9], s: [0.6, 7, 4.4], rot: 0, mat: m }, { t: 'caja', c: [-0.3, 3.5, 2.9], s: [0.6, 7, 4.4], rot: 0, mat: m },
        { t: 'caja', c: [-0.3, 1.6, 0], s: [0.6, 3.2, 1.4], rot: 0, mat: m }, { t: 'caja', c: [-0.3, 5.9, 0], s: [0.6, 2.2, 1.4], rot: 0, mat: m },
        { t: 'caja', c: [-0.45, 4.2, 0], s: [0.06, 2.0, 1.4], rot: 0, mat: { color: '#3b2a1c', roughness: 0.7 } });
      return out; } }
];
