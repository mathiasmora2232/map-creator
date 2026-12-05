/* Vista en vivo del asistente: cada cambio que hace en el mapa se ve al momento.
   - Resaltado breve (caja de color que se apaga en 1,6 s) en lo que pone (verde), mueve o cambia (ámbar) o quita (rojo).
   - «Seguir»: si está encendido, la cámara va a cada cambio (no en Caminar, para no sacar a nadie de la primera persona).
   - Pasos: cada llamada que cambia el mapa queda como un paso con su lista legible («puso la pared «Norte»», «movió la puerta…»).
     Se puede deshacer un paso suelto o todo un encargo. Deshacer escribe el «antes» del paso con A.guardar (así Ctrl+Z lo rehace);
     si alguien cambió después una de esas piezas, esa pieza se deja como está y se avisa.
   API: OOAsistenteVivo.paso(entrada, quitadas?), resaltar(keys | Box3[], color), deshacer(pasos), seguir (get/set), describir(entrada). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api, T = A.THREE;
  const CLAVE = 'mc-asis-seguir';
  let seguir = localStorage.getItem(CLAVE) === '1';

  /* ───────── resaltado ───────── */
  const COLOR = { puso: '#22c55e', movio: '#f59e0b', cambio: '#f59e0b', quito: '#ef4444' } as Record<string, string>;
  const DUR = 1600, MAX = 80;
  const grupo = new T.Group(); grupo.name = 'asistente-vivo'; grupo.renderOrder = 999; A.scene.add(grupo);
  let marcas: { o: any; mats: any[]; t0: number }[] = [], corriendo = false;
  function caja(b: any, color: string): void {
    if (!b || b.isEmpty()) return;
    const s = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3());
    const g = new T.BoxGeometry(Math.max(s.x, 0.05) + 0.08, Math.max(s.y, 0.05) + 0.08, Math.max(s.z, 0.05) + 0.08);
    const relleno = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false });
    const borde = new T.LineBasicMaterial({ color, transparent: true, opacity: 1, depthTest: false });
    const m = new T.Mesh(g, relleno), l = new T.LineSegments(new T.EdgesGeometry(g), borde);
    const o = new T.Group(); o.add(m, l); o.position.copy(c); o.renderOrder = 999; m.renderOrder = 999; l.renderOrder = 999;
    grupo.add(o); marcas.push({ o, mats: [relleno, borde], t0: performance.now() });
  }
  function bucle(): void {
    const t = performance.now();
    marcas = marcas.filter((k) => {
      const f = (t - k.t0) / DUR;
      if (f >= 1) { grupo.remove(k.o); k.o.traverse((x: any) => x.geometry && x.geometry.dispose()); k.mats.forEach((m) => m.dispose()); return false; }
      const a = f < 0.15 ? 1 : 1 - (f - 0.15) / 0.85; k.mats[0].opacity = 0.22 * a; k.mats[1].opacity = a; return true;
    });
    A.marcar();
    if (marcas.length) requestAnimationFrame(bucle); else corriendo = false;
  }
  /** Marca un momento lo que se le pasa: claves del editor ('n…', 'p…') o cajas (THREE.Box3) ya calculadas. */
  function resaltar(cosas: any[], color = COLOR.puso): void {
    for (const k of (cosas || []).slice(0, MAX)) { try { caja(typeof k === 'string' ? A.cajaEntidad(k) : k, color); } catch { /* pieza que ya no existe */ } }
    if (marcas.length && !corriendo) { corriendo = true; requestAnimationFrame(bucle); }
  }
  function irA(keys: string[]): void {
    if (!seguir || !keys.length || A.vista === 'caminar') return;
    try { const b = A.cajaEntidades(keys); if (!b.isEmpty()) A.encuadrarCaja(b); } catch { /* sin caja */ }
  }

  /* ───────── descripción de un paso ───────── */
  const ARTICULO: Record<string, string> = { muro: 'la pared', puerta: 'la puerta', ventana: 'la ventana', hueco: 'el hueco', habitacion: 'el piso', techo: 'el techo', escalera: 'la escalera', rampa: 'la rampa', baranda: 'la baranda', arbol: 'el árbol', coche: 'el coche', luz: 'la luz', cartel: 'el cartel', calle: 'el suelo', fundacion: 'la fundación', edificio: 'el edificio' };
  const PLURAL: Record<string, string> = { muro: 'paredes', puerta: 'puertas', ventana: 'ventanas', hueco: 'huecos', habitacion: 'pisos', techo: 'techos', escalera: 'escaleras', arbol: 'árboles', coche: 'coches', luz: 'luces', fundacion: 'fundaciones' };
  const VERBO: Record<string, string> = { puso: 'puso', movio: 'movió', cambio: 'cambió', quito: 'quitó' };
  const pos = (d: any): string => d ? [d.x, d.y, d.z, d.giroY].map((v) => Math.round((+v || 0) * 1000)).join(',') : '';
  function queHizo(e: any): string {
    if (!e.antes) return 'puso'; if (!e.despues) return 'quito';
    return pos(e.antes.datos) !== pos(e.despues.datos) ? 'movio' : 'cambio';
  }
  /** Líneas legibles de una entrada de deshacer: «puso la pared «Norte»», «puso 12 árboles». */
  function describir(entrada: any[]): { lineas: string[]; por: Record<string, string[]> } {
    const grupos = new Map<string, { verbo: string; tipo: string; nombres: string[] }>(), por: Record<string, string[]> = {};
    for (const e of entrada || []) {
      const d = e.despues || e.antes; if (!d || !d.tipo) continue;   /* capas, grupos, guías… no son piezas */
      const v = queHizo(e), tipo = A.tipoBase(d.tipo), k = v + '|' + tipo, nombre = (d.props && d.props.nombre) || '';
      (por[v] = por[v] || []).push(e.id);
      const g = grupos.get(k) || { verbo: v, tipo, nombres: [] }; g.nombres.push(nombre); grupos.set(k, g);
    }
    const lineas: string[] = [];
    for (const g of grupos.values()) {
      const n = g.nombres.length, tn = String(A.nombreTipo(g.tipo) || g.tipo).toLowerCase();
      const art = ARTICULO[g.tipo], sust = art ? art.split(' ')[1] : tn;
      const nombres = g.nombres.filter((x) => x && x.toLowerCase() !== sust && x.toLowerCase() !== tn);
      if (n === 1) lineas.push(VERBO[g.verbo] + ' ' + (nombres.length ? (art ? art + ' ' : '') + '«' + nombres[0] + '»' : art || '«' + tn + '»'));
      else lineas.push(VERBO[g.verbo] + ' ' + n + ' ' + (PLURAL[g.tipo] || tn + 's') + (nombres.length && n <= 6 ? ': ' + nombres.map((x) => '«' + x + '»').join(', ') : ''));
    }
    return { lineas, por };
  }

  /* ───────── pasos y deshacer ───────── */
  const claveDoc = (id: string): string => { for (const o of E.nuevos().values()) if (o.docId === id) return 'n' + o.id; return ''; };
  /** Registra un paso (la última entrada de deshacer) y lo resalta. quitadas: cajas de lo borrado, calculadas antes de borrar. */
  function paso(entrada: any, quitadas?: any[]): any {
    if (!entrada || !entrada.length) return null;
    const { lineas, por } = describir(entrada);
    const tocadas = [...(por.puso || []), ...(por.movio || []), ...(por.cambio || [])];
    const keys = tocadas.map(claveDoc).filter(Boolean);
    resaltar((por.puso || []).map(claveDoc).filter(Boolean), COLOR.puso);
    resaltar([...(por.movio || []), ...(por.cambio || [])].map(claveDoc).filter(Boolean), COLOR.movio);
    if (quitadas && quitadas.length) resaltar(quitadas, COLOR.quito);
    irA(keys);
    return { entrada, lineas, keys, deshecho: false };
  }
  /* comparación sin depender del orden de las claves (la copia del servidor puede traerlas en otro orden) */
  function igual(a: any, b: any): boolean {
    if (a === b) return true; if (a == null || b == null) return a == b;
    if (typeof a !== 'object' || typeof b !== 'object') return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => igual(a[k], b[k]));
  }
  /** Deshace pasos (del más nuevo al más viejo) en un solo paso de deshacer. Devuelve cuántas piezas volvieron y cuántas se dejaron. */
  function deshacer(pasos: any[], etiqueta = 'Deshacer del asistente'): { vueltas: number; dejadas: number } {
    const ef = A.efectivos(), estado = new Map<string, any>(); let dejadas = 0;
    const vivos = pasos.filter((p) => p && !p.deshecho);
    for (const p of vivos.slice().reverse()) {
      for (const e of p.entrada.slice().reverse()) {
        const actual = estado.has(e.id) ? estado.get(e.id) : (ef.has(e.id) ? ef.get(e.id) : null);
        if (igual(actual, e.despues)) estado.set(e.id, e.antes); else dejadas++;
      }
    }
    const lista = [...estado].filter(([id, d]) => !igual(ef.has(id) ? ef.get(id) : null, d)).map(([id, data]) => ({ id, data: data ? A.clon(data) : null }));
    const cajas = lista.filter((x) => !x.data).map((x) => { const k = claveDoc(x.id); return k ? A.cajaEntidad(k) : null; }).filter(Boolean);
    if (lista.length) { A.seleccionar([]); A.guardar(lista, { etiqueta, sinAnclajes: true }); }
    vivos.forEach((p) => { p.deshecho = true; });
    resaltar(cajas, COLOR.quito);
    resaltar(lista.filter((x) => x.data).map((x) => claveDoc(x.id)).filter(Boolean), COLOR.movio);
    return { vueltas: lista.length, dejadas };
  }

  window.OOAsistenteVivo = {
    paso, resaltar, deshacer, describir, irA,
    get seguir() { return seguir; }, set seguir(v: boolean) { seguir = !!v; try { localStorage.setItem(CLAVE, seguir ? '1' : '0'); } catch { /* sin almacenamiento */ } },
    marcas: () => marcas.length
  };
})();
