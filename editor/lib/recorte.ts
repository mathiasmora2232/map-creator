/* Recorte de losas con sus huecos. Va empaquetado aparte (editor/js/lib/recorte.js) porque usa una librería de npm.
   window.OORecorte.losa(contorno, huecos) → [{ pts, agujeros }]: lo que queda de la losa. Los huecos pueden montarse entre sí, tocar el
   borde, salirse o partir la losa en varias piezas (dibujarlos tal cual como agujeros de la forma daba caras rotas). */
import pc from 'polygon-clipping';

type P = [number, number];
const anillo = (p: P[]): P[] => p.map(([x, z]) => [+(+x).toFixed(4), +(+z).toFixed(4)]);
const abrir = (a: P[]): P[] => (a.length > 1 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1] ? a.slice(0, -1) : a);
const area = (a: P[]): number => Math.abs(a.reduce((s, p, i) => { const q = a[(i + 1) % a.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const sirve = (h: unknown): h is P[] => Array.isArray(h) && h.length >= 3 && h.every((p) => Array.isArray(p) && isFinite(+p[0]) && isFinite(+p[1]));

function losa(contorno: P[], huecos: P[][]): { pts: P[]; agujeros: P[][] }[] {
  const hs = (Array.isArray(huecos) ? huecos : []).filter(sirve);
  if (!sirve(contorno) || !hs.length) return [{ pts: contorno, agujeros: [] }];
  try {
    const r = pc.difference([anillo(contorno)], ...hs.map((h) => [anillo(h)] as [P[]]));
    return r.map((pol) => ({ pts: abrir(pol[0] as P[]), agujeros: pol.slice(1).map((a) => abrir(a as P[])).filter((a) => area(a) > 1e-4) })).filter((x) => area(x.pts) > 1e-3);
  } catch (e) {
    console.warn('recorte de losa', e);
    return [{ pts: contorno, agujeros: hs }];
  }
}
const seTocan = (a: P[], b: P[]): boolean => {
  if (!sirve(a) || !sirve(b)) return false;
  try { return pc.intersection([anillo(a)], [anillo(b)]).some((p) => area(p[0] as P[]) > 0.01); } catch { return false; }
};

(window as unknown as { OORecorte: unknown }).OORecorte = { losa, seTocan };
