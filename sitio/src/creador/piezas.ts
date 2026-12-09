/* Piezas reutilizables en el creador de assets (docs/DISENO_PIEZAS.md): pestaña «Piezas» para insertar (búsqueda y categorías),
   «Guardar como pieza» con lo elegido, y copias enlazadas: cada parte insertada lleva `pieza = {id, v, ins, o}`. Si la pieza original
   cambia de versión, sale un aviso para actualizar las copias; desde una copia se puede guardar el cambio en la pieza. */
import { api, aviso, esc } from '../comun';
import type { Pieza, V3 } from '../tipos';

export interface PiezaApi {
  id: string; nombre: string; categoria: string; etiquetas: string[]; origen: 'mapa' | 'modelo'; miniatura: string | null; version: number;
  mia: boolean; autor: string; publicada: boolean; tamano: V3 | null; contenido?: { objetos: unknown[]; partes: Pieza[] };
}
export interface AnfitrionPiezas {
  piezas(): Pieza[];
  sel(): number[];
  /** añade partes (ya colocadas) y las deja elegidas */
  anadir(ps: Pieza[]): void;
  /** sustituye todas las partes por estas (un paso de deshacer) */
  cargar(ps: Pieza[]): void;
  foto(ps: Pieza[]): string | null;
  hueco(t: V3): V3;   // dónde poner algo de ese tamaño (base): al lado del modelo o en el centro
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const ins = () => 'i' + Math.random().toString(36).slice(2, 10);

/** Partes relativas a su base (centro en planta, y = 0 abajo) para guardarlas como pieza. */
export function relativas(ps: Pieza[]): { partes: Pieza[]; base: V3 } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of ps) {
    const h = p.giro && p.giro.some(g => g) ? Math.max(...p.tamano) / 2 : 0;
    const hx = h || p.tamano[0] / 2, hy = h || p.tamano[1] / 2, hz = h || p.tamano[2] / 2;
    x0 = Math.min(x0, p.centro[0] - hx); x1 = Math.max(x1, p.centro[0] + hx); y0 = Math.min(y0, p.centro[1] - hy);
    z0 = Math.min(z0, p.centro[2] - hz); z1 = Math.max(z1, p.centro[2] + hz);
  }
  const base: V3 = [(x0 + x1) / 2, y0, (z0 + z1) / 2];
  return { base, partes: ps.map(p => { const { pieza: _e, ...q } = structuredClone(p); q.centro = [r4(p.centro[0] - base[0]), r4(p.centro[1] - base[1]), r4(p.centro[2] - base[2])]; return q; }) };
}

/** Partes de una pieza colocadas con su base en `o` (sin giro: en el creador se gira después con el gizmo), con el enlace. */
export function colocadas(pz: PiezaApi, o: V3, insId = ins()): Pieza[] {
  return (pz.contenido?.partes || []).map(p => ({ ...structuredClone(p), centro: [r4(p.centro[0] + o[0]), r4(p.centro[1] + o[1]), r4(p.centro[2] + o[2])] as V3,
    pieza: { id: pz.id, v: pz.version, ins: insId, o: [o[0], o[1], o[2], 0] } }));
}

export function iniciarPiezas(h: AnfitrionPiezas) {
  let lista: PiezaApi[] = [], pedido = 0;
  const cache = new Map<string, PiezaApi>();
  const caja = document.getElementById('crPiezasLista'), buscar = document.getElementById('crPiezasBuscar') as HTMLInputElement | null;
  const cat = document.getElementById('crPiezasCat') as HTMLSelectElement | null;

  async function completa(id: string): Promise<PiezaApi> {
    const ya = cache.get(id); if (ya && ya.contenido) return ya;
    const p = await api<PiezaApi>('/api/piezas/' + encodeURIComponent(id)); cache.set(id, p); return p;
  }

  async function refrescar(): Promise<void> {
    if (!caja) return;
    const n = ++pedido, q = new URLSearchParams({ q: buscar?.value || '', categoria: cat?.value || '' });
    try {
      const r = await api<{ piezas: PiezaApi[] }>('/api/piezas?' + q.toString());
      if (n !== pedido) return;
      lista = r.piezas;
    } catch (e) { caja.innerHTML = `<p class="cr-ayuda">${esc((e as Error).message)}</p>`; return; }
    caja.innerHTML = lista.length ? lista.map(p => `<button class="cr-pieza-lib" data-pieza-lib="${esc(p.id)}" title="${esc(p.nombre + (p.mia ? '' : ' · de ' + p.autor) + (p.origen === 'mapa' ? ' · hecha en un mapa (entra aproximada con cajas)' : ''))}">
        <span class="cr-pl-mini">${p.miniatura ? `<img src="${esc(p.miniatura)}" alt="" loading="lazy">` : ''}</span><span>${esc(p.nombre)}</span>
        <small>${esc(p.categoria)}${p.mia ? '' : ' · ' + esc(p.autor)}</small></button>`).join('')
      : '<p class="cr-ayuda">No hay piezas con esa búsqueda. Elige algo del modelo y pulsa «Guardar como pieza» para crear la primera.</p>';
  }
  async function categorias(): Promise<void> {
    if (!cat) return;
    try {
      const r = await api<{ categorias: { id: string; n: number }[] }>('/api/piezas/categorias');
      cat.innerHTML = '<option value="">Todas</option>' + r.categorias.map(c => `<option value="${esc(c.id)}">${esc(c.id)}${c.n ? ' (' + c.n + ')' : ''}</option>`).join('');
    } catch { /* sin permiso: la lista lo dirá */ }
  }

  /** añade la pieza al modelo (base en `donde` o al lado); devuelve los índices nuevos. Lanza si no se puede. */
  async function insertarEn(id: string, donde?: V3): Promise<{ pieza: PiezaApi; indices: number[] }> {
    const p = await completa(id);
    if (!p.contenido?.partes?.length) throw new Error('Esta pieza no tiene partes de modelo.');
    const antes = h.piezas().length, nuevas = colocadas(p, donde || h.hueco(p.tamano || [1, 1, 1]));
    h.anadir(nuevas);
    api('/api/piezas/' + encodeURIComponent(id) + '/usada', { method: 'POST' }).catch(() => undefined);
    return { pieza: p, indices: nuevas.map((_, i) => antes + i) };
  }
  async function insertar(id: string): Promise<void> {
    try {
      const { pieza: p } = await insertarEn(id);
      aviso(`«${p.nombre}» insertada. Queda enlazada: si la pieza cambia, podrás actualizar esta copia.`);
    } catch (e) { aviso((e as Error).message, 'err'); }
  }

  /* ───────────── guardar como pieza ───────────── */
  function dialogo(titulo: string, nombre: string, categoria: string, etiquetas: string, cats: string[]): Promise<{ nombre: string; categoria: string; etiquetas: string } | null> {
    return new Promise(ok => {
      const d = document.createElement('dialog'); d.className = 'cr-dialogo'; d.id = 'crPiezaDlg';
      d.innerHTML = `<form method="dialog"><h2>${esc(titulo)}</h2>
        <p class="cr-ayuda">Queda en tus piezas (privada). Podrás insertarla en cualquier asset o mapa, y publicarla desde el panel → Piezas.</p>
        <label class="campo"><span>Nombre</span><input name="nombre" required maxlength="80" value="${esc(nombre)}"></label>
        <label class="campo"><span>Categoría</span><input name="categoria" list="crPiezaCats" maxlength="40" value="${esc(categoria)}"></label>
        <datalist id="crPiezaCats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        <label class="campo"><span>Etiquetas</span><input name="etiquetas" maxlength="300" value="${esc(etiquetas)}" placeholder="separadas por comas"></label>
        <div class="cr-dialogo-pie"><button class="btn fantasma" value="no">Cancelar</button><button class="btn prim" value="si">Guardar pieza</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => {
        const f = new FormData(d.querySelector('form') as HTMLFormElement);
        ok(d.returnValue === 'si' && String(f.get('nombre') || '').trim() ? { nombre: String(f.get('nombre')).trim(), categoria: String(f.get('categoria') || 'general'), etiquetas: String(f.get('etiquetas') || '') } : null);
        d.remove();
      });
      d.showModal();
    });
  }

  async function guardar(): Promise<void> {
    const ps = h.piezas(), s = h.sel();
    const elegidas = (s.length ? s : ps.map((_, i) => i)).map(i => ps[i]);
    if (!elegidas.length) { aviso('Añade alguna pieza al modelo primero.', 'err'); return; }
    const cats = cat ? [...cat.options].map(o => o.value).filter(Boolean) : [];
    const r = await dialogo(s.length ? `Guardar ${s.length === 1 ? 'la parte elegida' : 'las ' + s.length + ' partes elegidas'} como pieza` : 'Guardar todo el modelo como pieza',
      elegidas[0].nombre || 'Mi pieza', 'general', '', cats);
    if (!r) return;
    try {
      const p = await guardarIndices(s.length ? s : ps.map((_, i) => i), r);
      aviso(`Pieza «${p.nombre}» guardada. Está en la pestaña Piezas.`);
    } catch (e) { aviso((e as Error).message, 'err'); }
  }
  /** guarda esas partes como pieza nueva y las deja enlazadas a ella (también lo usa el asistente) */
  async function guardarIndices(indices: number[], r: { nombre: string; categoria: string; etiquetas: string }): Promise<PiezaApi> {
    const ps = h.piezas(), validos = [...new Set(indices)].filter(i => Number.isInteger(i) && i >= 0 && i < ps.length);
    if (!validos.length) throw new Error('No hay partes para guardar.');
    const elegidas = validos.map(i => ps[i]);
    const { partes, base } = relativas(elegidas);
    const p = await api<PiezaApi>('/api/piezas', { method: 'POST', json: { nombre: r.nombre, categoria: r.categoria, etiquetas: r.etiquetas, origen: 'modelo', contenido: { partes }, miniatura: h.foto(elegidas) } });
    cache.set(p.id, p);
    // lo elegido pasa a ser una copia enlazada de la pieza nueva
    const id = ins(), todas = h.piezas().map(q => structuredClone(q));
    validos.forEach(i => { todas[i].pieza = { id: p.id, v: p.version, ins: id, o: [r4(base[0]), r4(base[1]), r4(base[2]), 0] }; });
    h.cargar(todas);
    refrescar(); categorias();
    return p;
  }

  /* ───────────── copias enlazadas ───────────── */
  const copiaElegida = (): string | null => {
    const ps = h.piezas(), s = h.sel();
    const insIds = new Set(s.map(i => ps[i]?.pieza?.ins).filter(Boolean));
    return insIds.size === 1 && s.every(i => ps[i].pieza) ? [...insIds][0] as string : null;
  };
  function partesDe(insId: string): number[] { return h.piezas().map((p, i) => p.pieza?.ins === insId ? i : -1).filter(i => i >= 0); }

  async function guardarCambios(): Promise<void> {
    const insId = copiaElegida(); if (!insId) return;
    const ps = h.piezas(), idx = partesDe(insId), enlace = ps[idx[0]].pieza as NonNullable<Pieza['pieza']>;
    try {
      const actual = await completa(enlace.id);
      if (!actual.mia) { aviso('Esa pieza es de otra persona: guárdala como pieza nueva (Guardar como pieza).', 'err'); return; }
      if (!confirm(`¿Guardar esta copia como la nueva versión de «${actual.nombre}»? Las demás copias podrán actualizarse.`)) return;
      const elegidas = idx.map(i => ps[i]), o = enlace.o || [0, 0, 0, 0];
      const partes = elegidas.map(p => { const { pieza: _e, ...q } = structuredClone(p); q.centro = [r4(p.centro[0] - o[0]), r4(p.centro[1] - o[1]), r4(p.centro[2] - o[2])]; return q; });
      const nueva = await api<PiezaApi>('/api/piezas/' + encodeURIComponent(enlace.id), { method: 'PATCH', json: { contenido: { partes }, miniatura: h.foto(elegidas) } });
      cache.set(nueva.id, nueva);
      const todas = ps.map(q => structuredClone(q));
      for (const i of idx) (todas[i].pieza as NonNullable<Pieza['pieza']>).v = nueva.version;
      h.cargar(todas);
      aviso(`Guardada la versión ${nueva.version} de «${nueva.nombre}».`);
      revisar();
    } catch (e) { aviso((e as Error).message, 'err'); }
  }

  function desenlazar(): void {
    const insId = copiaElegida(); if (!insId) return;
    h.cargar(h.piezas().map(q => { const c = structuredClone(q); if (c.pieza?.ins === insId) delete c.pieza; return c; }));
    aviso('Copia desenlazada: ya no se actualiza con la pieza.');
  }

  /** Sustituye las copias (todas las de esa pieza, o una inserción) por la versión de ahora, en su sitio. */
  async function actualizar(id: string, soloIns?: string): Promise<number> {
    cache.delete(id);
    const p = await completa(id);
    let todas = h.piezas().map(q => structuredClone(q));
    const inserciones = new Map<string, number[]>();
    for (const q of todas) if (q.pieza?.id === id && q.pieza.v < p.version && (!soloIns || q.pieza.ins === soloIns)) inserciones.set(q.pieza.ins, q.pieza.o || [0, 0, 0, 0]);
    for (const [insId, o] of inserciones) {
      todas = todas.filter(q => q.pieza?.ins !== insId).concat(colocadas(p, [o[0], o[1], o[2]], insId));
    }
    if (inserciones.size) h.cargar(todas);
    return inserciones.size;
  }

  let avisoVersiones: HTMLElement | null = null;
  async function revisar(): Promise<void> {
    const viejas = new Map<string, number>();
    for (const q of h.piezas()) if (q.pieza) viejas.set(q.pieza.id, Math.min(viejas.get(q.pieza.id) ?? Infinity, q.pieza.v));
    const pendientes: PiezaApi[] = [];
    for (const [id, v] of viejas) {
      try { cache.delete(id); const p = await completa(id); if (p.version > v) pendientes.push(p); } catch { /* borrada o sin permiso: queda como está */ }
    }
    avisoVersiones?.remove(); avisoVersiones = null;
    if (!pendientes.length) return;
    const el = document.createElement('div'); el.className = 'cr-aviso-piezas'; el.id = 'crAvisoPiezas'; el.setAttribute('role', 'status');
    el.innerHTML = `<span>Hay versión nueva de ${pendientes.map(p => '«' + esc(p.nombre) + '» (v' + p.version + ')').join(', ')}.
      Al actualizar, cada copia se cambia por la pieza nueva en su sitio (lo que hayas cambiado a mano en la copia se pierde).</span>
      <button class="btn peq prim" data-a="piezas-actualizar">Actualizar copias</button><button class="btn peq fantasma" data-a="piezas-ignorar">Ahora no</button>`;
    document.getElementById('crVista')?.appendChild(el);
    avisoVersiones = el;
    el.querySelector('[data-a=piezas-actualizar]')?.addEventListener('click', async () => {
      let n = 0; for (const p of pendientes) n += await actualizar(p.id);
      el.remove(); aviso(n === 1 ? 'Copia actualizada.' : n + ' copias actualizadas.');
    });
    el.querySelector('[data-a=piezas-ignorar]')?.addEventListener('click', () => el.remove());
  }

  /** botones para el panel de propiedades */
  function panel(): string {
    const insId = copiaElegida();
    const ps = h.piezas(), s = h.sel();
    const enlace = insId ? ps[s[0]].pieza : null, info = enlace ? cache.get(enlace.id) : null;
    return `<h3 class="cr-sub">Pieza reutilizable</h3>
      ${enlace ? `<p class="cr-ayuda">Copia de ${info ? '«' + esc(info.nombre) + '»' : 'una pieza'} (versión ${enlace.v}).</p>
        <div class="cr-botones"><button class="btn peq" data-a="pieza-guardar-cambios" title="La copia pasa a ser la pieza (versión nueva)">Guardar cambios en la pieza</button>
        <button class="btn peq" data-a="pieza-actualizar-esta">Actualizar esta copia</button><button class="btn peq fantasma" data-a="pieza-desenlazar">Desenlazar</button></div>` : ''}
      <button class="btn peq ancho" data-a="pieza-guardar">Guardar ${s.length > 1 ? 'lo elegido' : 'esta parte'} como pieza</button>`;
  }

  async function accion(a: string): Promise<boolean> {
    if (a === 'pieza-guardar') { await guardar(); return true; }
    if (a === 'pieza-guardar-cambios') { await guardarCambios(); return true; }
    if (a === 'pieza-desenlazar') { desenlazar(); return true; }
    if (a === 'pieza-actualizar-esta') {
      const insId = copiaElegida(); if (!insId) return true;
      const e = h.piezas()[h.sel()[0]].pieza as NonNullable<Pieza['pieza']>;
      try { const n = await actualizar(e.id, insId); aviso(n ? 'Copia actualizada.' : 'Esta copia ya tiene la última versión.'); } catch (ex) { aviso((ex as Error).message, 'err'); }
      return true;
    }
    return false;
  }

  let t: ReturnType<typeof setTimeout> | undefined;
  buscar?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(refrescar, 200); });
  cat?.addEventListener('change', refrescar);
  caja?.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pieza-lib]'); if (b) insertar(b.dataset.piezaLib as string); });

  return { refrescar, categorias, revisar, panel, accion, guardar, guardarIndices, insertar, insertarEn, actualizar, completa };
}
export type Piezas = ReturnType<typeof iniciarPiezas>;
