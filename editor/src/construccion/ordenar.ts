/* Capas y grupos solos para lo que construye el asistente del editor (gemela simple de api/app/ordenar.py, que usa el MCP):
   - cada objeto nuevo que cae en «General» va a la capa de su tipo (Murallas, Interiores, Decoración, Luces, Terreno); si la persona tiene
     otra capa activa, se respeta;
   - lo de una llamada a construir queda en un grupo (Torre, Edificio, Muralla o Construcción); las puertas y ventanas de una pared que ya
     está en un grupo entran en ese grupo.
   Se guarda en el mismo paso de Deshacer que lo construido. Si cambias las capas o los nombres, cambia también ordenar.py.
   API: OOOrdenar.capaDe(tipo, datos), ponerCapas(lista), agrupar(ids, etiqueta). */
(function () {
  'use strict';
  const E = window.OOEditor, A = E.api;
  const CAPAS: Record<string, [string, number]> = {
    Murallas: ['#8d7b68', 1], Interiores: ['#b07d4f', 2], 'Decoración': ['#7aa874', 3], Luces: ['#e8c547', 4], Terreno: ['#5f8f5a', 5],
  };
  const CONSTRUCCION = new Set(['muro', 'techo', 'habitacion', 'fundacion', 'puerta', 'ventana', 'hueco', 'trampilla', 'escalera', 'rampa', 'balcon', 'edificio', 'kit', 'suelo']);
  const CAT: Record<string, string> = { iluminacion: 'Luces', naturaleza: 'Terreno', edificios: 'Murallas', estructura: 'Murallas', urbanismo: 'Terreno' };
  const tb = (t: string) => A.tipoBase(t || '');

  /** la capa que le toca por lo que ES (tipo y categoría del catálogo), como capa_de de ordenar.py sin mirar el nombre */
  function capaDe(tipo: string, datos?: any): string {
    const b = tb(tipo);
    if (b === 'luz') return 'Luces';
    if (b === 'vegetacion' || (datos && Array.isArray(datos.plantas))) return 'Terreno';
    if (CONSTRUCCION.has(b)) return 'Murallas';
    const it = A.itemPorId && A.itemPorId(tipo); const c = it && (it.categoria || it.cat);
    return (c && CAT[c]) || 'Decoración';
  }
  /** pone la capa a los documentos nuevos que van a «General» (antes de guardarlos) y crea las capas que falten */
  function ponerCapas(lista: any[]): void {
    const hay = new Set<string>((A.capasLista() || []).map((c: any) => c.nombre));
    for (const f of lista) {
      const d = f && f.data; if (!d || (d.capa && d.capa !== 'General')) continue;
      const c = capaDe(d.tipo, d.datos); d.capa = c;
      if (!hay.has(c)) { hay.add(c); A.guardarCapa(c, { color: CAPAS[c][0], orden: CAPAS[c][1] }); }
    }
  }
  /** un grupo con lo recién construido (claves «n…»), en el último paso de Deshacer */
  function agrupar(ids: string[]): string | null {
    const nv = E.nuevos(), grupos = A.efectivos('grupos'), mapa = A.mapa;
    const grupoDe = new Map<string, string>();
    for (const [gid, g] of grupos as any) if (g && g.mapa === mapa && Array.isArray(g.miembros)) for (const k of g.miembros) grupoDe.set(k, gid);
    const sueltos: string[] = [], a: Map<string, string[]> = new Map();
    for (const k of ids) {
      const o = nv.get(String(k).slice(1)); if (!o) continue;
      const m = o.datos && o.datos.muro, gid = typeof m === 'string' ? grupoDe.get('n' + m) : null;
      if (gid && !ids.includes('n' + m)) { if (!a.has(gid)) a.set(gid, []); a.get(gid)!.push(k); } else sueltos.push(k);
    }
    for (const [gid, ks] of a) { const g = grupos.get(gid); A.guardarColPaso('grupos', gid, Object.assign({}, g, { miembros: [...new Set<string>(g.miembros.concat(ks))] }), { unir: true }); }
    if (sueltos.length < 2) return null;
    const bases = sueltos.map((k) => { const o = nv.get(k.slice(1)); return { b: tb(o.tipo), n: String((o.props && o.props.nombre) || '').toLowerCase() }; });
    const nombre = bases.some((x) => /\btorre|torreón|torreon\b/.test(x.n)) ? 'Torre' : bases.some((x) => x.b === 'habitacion' || x.b === 'techo') ? 'Edificio'
      : bases.every((x) => ['muro', 'puerta', 'ventana', 'hueco'].includes(x.b)) ? 'Muralla' : 'Construcción';
    const id = 'grp-' + mapa + '-' + Date.now().toString(36);
    A.guardarColPaso('grupos', id, { mapa, nombre, miembros: sueltos, capa: 'Murallas', creado: new Date().toISOString(), autor: 'asistente' }, { unir: true });
    return id;
  }
  window.OOOrdenar = { capaDe, ponerCapas, agrupar, CAPAS };
})();
