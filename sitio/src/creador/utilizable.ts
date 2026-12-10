/* «Uso en el juego» del creador (docs/DISENO_UTILIZABLES_EFECTOS.md): marcar el modelo como arma, vehículo, herramienta, llave, consumible o
   recogible con sus datos, o dejarlo como prop. Los puntos (agarre, disparo, asientos, entradas, ruedas, cámara) se ven como bolitas de color
   en la vista y se pueden tomar del centro de la pieza elegida. Se guarda con el asset (columna utilizable, PATCH /api/biblioteca/assets). */
import * as THREE from 'three';
import { esc } from '../comun';
import * as C from '../componentes';
import type { Pieza } from '../tipos';

type Obj = Record<string, any>;
export interface AnfitrionUtilizable {
  escena: THREE.Scene;
  piezas(): Pieza[];
  sel(): number[];
  obtener(): Obj | null;
  poner(u: Obj | null): void;
}
const COLORES: Record<string, string> = { agarre: '#2ecc71', disparo: '#e74c3c', asientos: '#3498db', entradas: '#f1c40f', ruedas: '#95a5a6', camara: '#9b59b6', camara_mira: '#c39bd3' };
const NOMBRES: Record<string, string> = { tipo: 'Tipo', dano: 'Daño', cadencia: 'Cadencia (por s)', municion: 'Munición (−1 = infinita)', cargador: 'Cargador', recarga: 'Recarga (s)',
  alcance: 'Alcance (m)', proyectil: 'Proyectil', agarre: 'Punto de agarre', disparo: 'Punto de disparo', estela: 'Deja estela', velocidad: 'Velocidad (km/h)',
  aceleracion: 'Aceleración (m/s²)', asientos: 'Asientos (el 1.º conduce)', entradas: 'Puntos de entrada', ruedas: 'Ruedas', camara: 'Cámara', camara_mira: 'La cámara mira a',
  uso: 'Uso', durabilidad: 'Durabilidad (−1 = no se gasta)', numero: 'Número de llave', abre: 'Abre', efecto: 'Efecto', cantidad: 'Cantidad', duracion: 'Duración (s)',
  valor: 'Valor', apilable: 'Se apila', max_pila: 'Máximo por pila', peso: 'Peso (kg)', recoger: 'Se puede recoger' };
const n3 = (v: unknown): number => Number.isFinite(+(v as number)) ? Math.round(+(v as number) * 1000) / 1000 : 0;

export function iniciarUtilizable(an: AnfitrionUtilizable): { abrir(): void; pintarPuntos(): void; poner(u: unknown): Obj | null } {
  const grupo = new THREE.Group(); grupo.name = 'puntosUtilizable'; an.escena.add(grupo);
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const dlg = document.createElement('dialog'); dlg.className = 'cr-dialogo'; dlg.id = 'crJuego'; document.body.appendChild(dlg);
  let borrador: Obj | null = null;

  function pintarPuntos(): void {
    while (grupo.children.length) grupo.remove(grupo.children[0]);
    const u = dlg.open ? borrador : an.obtener(); if (!u) return;
    const l: [string, number[], number?][] = [];
    for (const k of ['agarre', 'disparo', 'camara', 'camara_mira']) if (Array.isArray(u[k])) l.push([k, u[k]]);
    for (const k of ['asientos', 'entradas']) for (const p of u[k] || []) l.push([k, p]);
    for (const r of u.ruedas || []) l.push(['ruedas', r.p, r.radio]);
    for (const [k, p, radio] of l) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COLORES[k] || '#ffffff', depthTest: false, transparent: true, opacity: 0.9 }));
      m.renderOrder = 999; m.position.set(p[0], p[1], p[2]); m.scale.setScalar(k === 'ruedas' ? Math.max(0.04, (radio || 0.3) * 0.35) : 0.04); m.userData.punto = k; grupo.add(m);
    }
  }
  const centroElegida = (): number[] | null => { const i = an.sel()[0], p = i == null ? null : an.piezas()[i]; return p ? p.centro.map(n3) : null; };

  function campo(k: string, d: C.Def, v: any): string {
    const at = `data-k="${esc(k)}"`, lb = esc(NOMBRES[k] || k), pieza = '<button type="button" class="btn peq" data-pieza-punto title="Centro de la pieza elegida">Pieza elegida</button>';
    const xyz = (p: number[], extra: string): string => [0, 1, 2].map(i => `<input type="number" step="0.05" ${at} ${extra} data-i="${i}" value="${n3(p[i])}" aria-label="${'xyz'[i]}">`).join('');
    const bola = `<i class="cr-punto" style="background:${COLORES[k] || '#888'}"></i>`;
    switch (d.t) {
      case 'bool': return `<label class="chk"><input type="checkbox" ${at} ${v ? 'checked' : ''}> ${lb}</label>`;
      case 'opcion': return `<label class="campo"><span>${lb}</span><select ${at}>${(d.opciones || []).map(x => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x || '(ninguno)')}</option>`).join('')}</select></label>`;
      case 'texto': return `<label class="campo"><span>${lb}</span><input type="text" maxlength="60" ${at} value="${esc(v)}"></label>`;
      case 'color': return `<label class="campo"><span>${lb}</span><input type="color" ${at} value="${esc(v)}"></label>`;
      case 'punto': return `<div class="campo cr-jxyz" data-campo="${esc(k)}"><span>${bola}${lb}</span><div>${xyz(v || [0, 0, 0], '')}${pieza}</div></div>`;
      case 'puntos': return `<div class="campo cr-jxyz" data-campo="${esc(k)}"><span>${bola}${lb}</span>${(v || []).map((p: number[], j: number) => `<div>${xyz(p, `data-j="${j}"`)}<button type="button" class="btn peq" data-quitar="${j}">Quitar</button></div>`).join('')}<div><button type="button" class="btn peq" data-anadir>Añadir</button>${pieza.replace('Pieza elegida', 'Añadir la pieza elegida')}</div></div>`;
      case 'ruedas': return `<div class="campo cr-jxyz" data-campo="${esc(k)}"><span>${bola}${lb}</span>${(v || []).map((r: Obj, j: number) => `<div>${xyz(r.p, `data-j="${j}"`)}<input type="number" step="0.05" ${at} data-j="${j}" data-r="radio" value="${n3(r.radio)}" title="Radio (m)" aria-label="radio"><label class="chk" title="Motriz"><input type="checkbox" ${at} data-j="${j}" data-r="motriz" ${r.motriz ? 'checked' : ''}>M</label><label class="chk" title="Gira"><input type="checkbox" ${at} data-j="${j}" data-r="gira" ${r.gira ? 'checked' : ''}>G</label><button type="button" class="btn peq" data-quitar="${j}">Quitar</button></div>`).join('')}<div><button type="button" class="btn peq" data-anadir>Añadir</button>${pieza.replace('Pieza elegida', 'Añadir la pieza elegida')}</div></div>`;
    }
    return `<label class="campo"><span>${lb}</span><input type="number" step="${d.t === 'entero' ? 1 : 0.1}" ${at} value="${esc(v)}"></label>`;
  }
  function pintar(): void {
    const u = borrador, clases = C.TABLA.utilizables;
    dlg.innerHTML = `<form method="dialog"><h2>Uso en el juego</h2>
      <p class="cr-ayuda">Un <b>prop</b> es decoración. Un <b>utilizable</b> tiene comportamiento: se exporta con sus datos a Unity y Godot y el editor lo pone en el catálogo «Utilizables». Los puntos van en metros desde la base del modelo (+x al frente) y se ven como bolitas de color.</p>
      <label class="campo"><span>Es</span><select data-clase><option value="">Prop (decoración, sin comportamiento)</option>${Object.entries(clases).map(([k, c]) => `<option value="${k}"${u && u.clase === k ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
      ${u ? `<div class="cr-juego-campos">${Object.entries({ ...clases[u.clase].campos, ...C.TABLA.comunes_utilizable }).map(([k, d]) => campo(k, d, u[k])).join('')}</div>` : ''}
      <p class="error-form" data-juego-err></p><div class="cr-dialogo-pie"><button class="btn fantasma" value="cancelar" formnovalidate>Cancelar</button><button class="btn prim" value="ok" data-juego-ok>Aplicar</button></div></form>`;
    pintarPuntos();
  }
  function poner(vals: Obj, el: HTMLInputElement, valor?: unknown): void {
    const k = el.dataset.k as string, v = valor !== undefined ? valor : el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
    if (typeof v === 'number' && !Number.isFinite(v)) return;
    if (el.dataset.j != null) {
      const j = +el.dataset.j, l = (vals[k] = (vals[k] || []).slice());
      if (el.dataset.r) l[j] = { ...l[j], [el.dataset.r]: v };
      else if (l[j] && l[j].p) { const p = l[j].p.slice(); p[+(el.dataset.i as string)] = v; l[j] = { ...l[j], p }; }
      else { const p = (l[j] || [0, 0, 0]).slice(); p[+(el.dataset.i as string)] = v; l[j] = p; }
    } else if (el.dataset.i != null) { const p = (vals[k] || [0, 0, 0]).slice(); p[+el.dataset.i] = v; vals[k] = p; }
    else vals[k] = v;
  }
  dlg.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    if (el.matches('[data-clase]')) {
      const actual = an.obtener();
      borrador = el.value ? C.utilizable(actual && actual.clase === el.value ? actual : { clase: el.value }) as Obj : null; pintar(); return;
    }
    if (!borrador || !el.dataset.k) return;
    const u = { ...borrador }; poner(u, el); borrador = C.utilizable(u) as Obj; pintarPuntos();
  });
  dlg.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-anadir],[data-quitar],[data-pieza-punto]'); if (!b || !borrador) return;
    e.preventDefault();
    const k = (b.closest('[data-campo]') as HTMLElement | null)?.dataset.campo; if (!k) return;
    const u: Obj = { ...borrador }, d = C.TABLA.utilizables[u.clase].campos[k];
    if (b.dataset.piezaPunto !== undefined) {
      const c = centroElegida(), err = dlg.querySelector<HTMLElement>('[data-juego-err]'); if (err) err.textContent = c ? '' : 'Elige una pieza en la vista: se usa su centro.'; if (!c) return;
      if (d.t === 'punto') u[k] = c; else u[k] = (u[k] || []).concat([d.t === 'ruedas' ? { p: c, radio: 0.35, motriz: false, gira: false } : c]);
    } else if (b.dataset.quitar !== undefined) { u[k] = (u[k] || []).slice(); u[k].splice(+b.dataset.quitar, 1); }
    else u[k] = (u[k] || []).concat([d.t === 'ruedas' ? { p: [0, 0.35, 0], radio: 0.35, motriz: false, gira: false } : [0, 0.5, 0]]);
    borrador = C.utilizable(u) as Obj; pintar();
  });
  dlg.addEventListener('close', () => { if (dlg.returnValue === 'ok') an.poner(borrador); pintarPuntos(); });
  return {
    abrir(): void { borrador = an.obtener(); pintar(); dlg.returnValue = ''; dlg.showModal(); },
    pintarPuntos,
    /** del asistente: limpia y aplica (null / 'prop' = prop) */
    poner(u: unknown): Obj | null {
      const bruto = typeof u === 'string' ? { clase: u } : u as Obj, actual = an.obtener();
      const v = u == null || u === false || u === '' || u === 'prop' ? null : C.utilizable(actual && bruto && actual.clase === bruto.clase ? { ...actual, ...bruto } : bruto);
      if (u != null && u !== false && u !== '' && u !== 'prop' && !v) throw new Error('utilizable: la clase tiene que ser una de ' + Object.keys(C.TABLA.utilizables).join(', ') + ' (o null para dejarlo como prop).');
      an.poner(v as Obj | null); pintarPuntos(); return v as Obj | null;
    },
  };
}
