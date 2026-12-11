/* Asistente del editor (bot con Claude). Solo en modo nube (?p=<proyecto>) y si el servidor tiene ANTHROPIC_API_KEY (/api/config).
   El trabajo corre en el SERVIDOR (api/app/rutas/encargos.py): enviar crea un encargo y esta página solo mira su avance por eventos
   (/api/asistente/sesiones/<id>/vivo, se reconectan solos) y lo retoma al volver. Las herramientas de este editor las ejecuta una sola
   pestaña del mapa: cuando el encargo queda «esperando», la que llega primero las toma, las ejecuta y entrega los resultados. Si no hay
   ninguna abierta, el encargo espera hasta que se abra el mapa. Las conversaciones se guardan en la base (/api/asistente/sesiones),
   con su proyecto y mapa; ?chat=<id> abre una.
   Herramientas: estado_mapa, buscar_catalogo, generar_terreno, colocar_objetos, pintar_vegetacion, borrar_objetos, guardar_version,
   crear_modelo (piezas → biblioteca y proyecto, por /api/biblioteca/modelos), deshacer. API: OOAsistente.abrir(), enviar(texto), herramientas (para las pruebas). */
(function () {
  'use strict';
  const E = window.OOEditor; if (!E || !E.api) return;
  const A = E.api, esc = A.esc;
  const PROYECTO = new URLSearchParams(location.search).get('p');
  if (!PROYECTO) return;
  const CLAVE = 'mc-asistente-' + PROYECTO;
  const RUTA = '/api/asistente/sesiones', ENC = '/api/asistente/encargos/';
  const PESTANA = Math.random().toString(36).slice(2) + Date.now().toString(36);   /* para tomar las herramientas que esperan al editor */
  let historial: any[] = [], revisiones: Record<string, string> = {}, sesion: any = null, cargada = false, importado: Promise<void> | null = null;
  let ocupado = false, enviando = false, encargo: any = null, fuente: EventSource | null = null, ejecutando = false, revisando = false, enCurso = '';
  const activo = (e: any): boolean => !!e && ['en_cola', 'trabajando', 'esperando'].includes(e.estado);
  /* la respuesta de un POST puede llegar después del evento que ya trae un estado más nuevo: gana el más reciente */
  const masNuevo = (viejo: any, nuevo: any): any => (viejo && nuevo && viejo.id === nuevo.id && viejo.actualizado > nuevo.actualizado ? viejo : nuevo);

  /* ───────── herramientas ───────── */
  const sinTilde = (s: any): string => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  const num = (v: any): number | null => (typeof v === 'number' && isFinite(v) ? v : null);
  const nombreCat = (c: string): string => ((A.CATEGORIAS || []).find((x: any) => x[0] === c) || [])[1] || c;

  /* ───────── medidas exactas y revisor (los calcula el servidor: api/app/espacio.py) ───────── */
  let creados: string[] = [];   /* lo que colocó el asistente desde el último mensaje del usuario */
  const sinN = (ids: any): string[] => (Array.isArray(ids) ? ids : []).map((i: any) => String(i).replace(/^n/, ''));
  /* lo que hay en el editor puede no haberse guardado aún: va con la petición lo que cambió en los últimos minutos */
  function frescos(): Record<string, any> {
    const r: Record<string, any> = {}, desde = Date.now() - 180000; let n = 0;
    for (const o of E.nuevos().values()) {
      const d = docDe(o); if (n < 1500 && (creados.includes('n' + o.id) || !d.actualizado || Date.parse(d.actualizado) > desde)) { r[o.id] = { tipo: o.tipo, datos: o.datos, props: o.props || {} }; n++; }
    }
    return r;
  }
  const docDe = (o: any): any => A.efectivos('cambios').get(o.docId) || {};
  function cambioDe(o: any, datos: any, props?: any): any {
    const antes = o.datos, p0 = o.props; o.datos = Object.assign({}, antes, datos); if (props) o.props = props;
    const doc = A.docActualizado(o); o.datos = antes; o.props = p0;   /* lo cambia de verdad A.guardar, que también apila el deshacer */
    if (doc && props) doc.data = Object.assign({}, doc.data, { props });
    return doc;
  }
  const espacio = (op: string, datos: any, mas: any = {}): Promise<any> => pedir('/api/proyectos/' + encodeURIComponent(PROYECTO as string) + '/espacio', 'POST', { op, datos: { ...datos, mapa: A.mapa }, docs: frescos(), ...mas });
  const conN = (p: any): any => ({ ...p, id: 'n' + p.id, ...(p.con ? { con: 'n' + p.con } : {}), ...(p.sitio_libre ? { sitio_libre: { ...p.sitio_libre, id: 'n' + p.sitio_libre.id } } : {}) });
  /* revisor de la construcción del editor (revisor_obra.ts): huecos, bordes sin baranda, pasos bloqueados, flotando, atravesado */
  function conObra(r: any, ids: string[] | null): any {
    if (!window.OORevisorObra) return r;
    try { const o = OORevisorObra.revisar({ ids }); if (!o.avisos.length) return r; const obra = o.avisos.slice(0, 30).map((a: any) => ({ clase: a.clase, ids: a.ids, texto: a.texto }));
      const out = Object.assign({}, r, { obra }); if (out.todo_bien) delete out.todo_bien; return out; }
    catch (e: any) { return Object.assign({}, r, { obra_aviso: 'No se pudo revisar la construcción: ' + e.message }); }
  }
  async function revisarIds(ids: string[] | null): Promise<any> {
    try { const r = await espacio('revisar', ids ? { ids: sinN(ids) } : {}); return r.pendiente.length ? { pendiente: r.pendiente.map(conN), mas: r.mas_pendientes || undefined } : { todo_bien: true }; }
    catch (e: any) { return { aviso: 'No se pudo revisar: ' + e.message }; }
  }
  /** Al terminar un encargo: arregla lo seguro de lo que colocó el asistente (un paso de deshacer) y dice qué queda. La hace una sola
      pestaña (la que pide /revisar primero); ids y n vienen del servidor. */
  async function revisionFinal(ids: string[], n: number): Promise<void> {
    if (!ids.length || !sesion) return;
    creados = ids;
    const r = await espacio('revisar', { ids: sinN(ids), propios: true }, { sesion: sesion.id, n });
    const lista = r.cambios.map((c: any) => { const o = E.nuevos().get(c.id); return o && cambioDe(o, { y: c.y }); }).filter(Boolean);
    pasosHerr = [];
    if (lista.length) guardarPaso(lista, 'Revisor: apoyar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's'));
    if (pasosHerr.length) pasosPor.set('rev:' + n, pasosHerr);
    revisiones[String(n)] = r.resumen; pintar(); avisoCerrado(pasosHerr);
  }

  /* ───────── vista en vivo (asistente_vivo.ts): cada cambio se resalta y queda como un paso que se puede deshacer ───────── */
  const vivo = (): any => window.OOAsistenteVivo;
  /* Pasos de esta pestaña (los hizo ella, solo ella los puede deshacer): por herramienta (id del tool_use) y por revisión ('rev:<n>'). */
  const pasosPor = new Map<string, any[]>();
  let pasosHerr: any[] = [], pasosEncargo: any[] = [], encargoPasos = '';
  function guardarPaso(lista: any[], etiqueta: string, quitadas?: any[]): void {
    const pila = A.pasosDeshacer, prev = pila[pila.length - 1];
    A.guardar(lista, { etiqueta });
    const ult = pila[pila.length - 1]; if (!ult || ult === prev || !vivo()) return;
    const p = vivo().paso(ult, quitadas); if (!p) return;
    p.etiqueta = etiqueta; pasosHerr.push(p);
    if (encargo && encargo.id !== encargoPasos) { encargoPasos = encargo.id; pasosEncargo = []; }
    pasosEncargo.push(p);
  }

  /** como guardarPaso, para acciones de otros módulos que ya guardan solas (OOPiezas.insertar): apunta el paso para Deshacer del asistente */
  async function conPaso<T>(etiqueta: string, fn: () => Promise<T>): Promise<T> {
    const pila = A.pasosDeshacer, prev = pila[pila.length - 1];
    const r = await fn();
    const ult = pila[pila.length - 1];
    if (ult && ult !== prev && vivo()) {
      const p = vivo().paso(ult); if (p) {
        p.etiqueta = etiqueta; pasosHerr.push(p);
        if (encargo && encargo.id !== encargoPasos) { encargoPasos = encargo.id; pasosEncargo = []; }
        pasosEncargo.push(p);
      }
    }
    return r;
  }

  /* los mismos que ESTILOS_PUERTA de api/app/plataforma.py */
  const ESTILOS_PUERTA = ['metal_oficina', 'madera', 'paneles', 'doble', 'simple', 'vidrio_aluminio', 'vidrio', 'bano_gris', 'corrediza', 'granero', 'bolsillo', 'persiana', 'seccional', 'basculante', 'reja', 'medieval', 'porton_castillo', 'moderna'];
  /* los mismos que MODELOS_VENTANA de api/app/plataforma.py */
  const MODELOS_VENTANA = ['', 'fija', 'dos_hojas', 'corredera', 'guillotina', 'cuadricula', 'contraventanas', 'arco', 'medieval', 'aspillera'];
  /* = COLORES_PUERTA y _de_lista de plataforma.py: colores por estilo y nada desconocido se cambia sin avisar (auditoría 2, medio 14) */
  const MADERA = ['#6b4a2f', '#9a6a42'];
  const COLORES_PUERTA: Record<string, string[]> = { madera: MADERA, paneles: MADERA, doble: MADERA, simple: ['#e8e4dc', '#f2efe8'], granero: ['#5a3a24', '#8b4a2b'], medieval: ['#4a3220', '#6b4a2f'], porton_castillo: ['#3e2a1a', '#5e4128'], moderna: ['#2f3338', '#3a3f45'] };
  const ALIAS_VENTANA: Record<string, string> = { clasica: '', 'clásica': '', normal: '' };
  function deLista(v: any, validos: string[], defecto: string, que: string, alias: Record<string, string> = {}): string {
    if (v == null || v === '') return defecto;
    const k = String(v).trim().toLowerCase(), w = k in alias ? alias[k] : v;
    if (!validos.includes(w)) throw new Error(`${que} «${v}» no existe. Usa uno de: ${validos.map((x) => x || 'clasica').join(', ')}`);
    return w;
  }
  /* Qué cara de una pared da afuera en `u` (metros desde su centro): +1 la +Z local, −1 la −Z, 0 muro interior, null no se sabe. Un lado
     está «dentro» si tiene techo o piso encima (1,2 a 15 m sobre la base de la pared): un patio con piso pero sin techo es fuera. Sin
     techos, decide el piso a su altura si solo hay uno. Gemela de lado_exterior de api/app/plataforma.py: si cambias una, cambia la otra. */
  function poligono(d: any): number[][] {
    const g = (+d.giroY || 0) * A.DEG, c = Math.cos(g), s = Math.sin(g), x0 = +d.x || 0, z0 = +d.z || 0;
    const pts = Array.isArray(d.puntos) && d.puntos.length >= 3 ? d.puntos : [[-(+d.sx || 0) / 2, -(+d.sz || 0) / 2], [(+d.sx || 0) / 2, -(+d.sz || 0) / 2], [(+d.sx || 0) / 2, (+d.sz || 0) / 2], [-(+d.sx || 0) / 2, (+d.sz || 0) / 2]];
    return pts.map((p: any) => [x0 + (+p[0]) * c + (+p[1]) * s, z0 - (+p[0]) * s + (+p[1]) * c]);
  }
  function ladoExterior(m: any, u: number, losas: { tipo: string; d: any }[]): number | null {
    const g = (+m.giroY || 0) * A.DEG, y = +m.y || 0, px = +m.x + u * Math.cos(g), pz = +m.z - u * Math.sin(g), nx = Math.sin(g), nz = Math.cos(g), dd = (+m.sz || 0.15) / 2 + 0.5;
    const polis = losas.map((l) => ({ ...l, pts: poligono(l.d) }));
    const cubierto = (x: number, z: number) => polis.some((l) => { const ly = +l.d.y || 0; return ly > y + 1.2 && ly <= y + 15 && A.dentroPoligono(x, z, l.pts); });
    const enPiso = (x: number, z: number) => polis.some((l) => l.tipo === 'habitacion' && Math.abs((+l.d.y || 0) - y) <= 0.6 && A.dentroPoligono(x, z, l.pts));
    for (const f of [cubierto, enPiso]) {
      const a = f(px + nx * dd, pz + nz * dd), b = f(px - nx * dd, pz - nz * dd);
      if (a && b) return f === cubierto ? 0 : null;
      if (a || b) return a ? -1 : 1;
    }
    return null;
  }
  const herramientas: Record<string, (e: any) => Promise<any> | any> = {
    estado_mapa() {
      const L = A.limitesMapa, porTipo: Record<string, number> = {}, ult: any[] = [];
      for (const o of E.nuevos().values()) {
        const t = A.tipoBase(o.tipo); if (t === 'nota') continue; porTipo[t] = (porTipo[t] || 0) + 1;
        ult.push({ id: 'n' + o.id, tipo: o.tipo, nombre: A.nombreEntidades(['n' + o.id]), x: r1(+o.datos.x || 0), z: r1(+o.datos.z || 0) });
      }
      const T0 = window.OOTerreno && OOTerreno.datos();
      let terreno: any = null;
      if (T0) {
        const zonas: Record<string, number> = {}; for (let k = 0; k < T0.pin.length; k++) if (T0.pin[k] !== 255) { const z = T0.paleta[T0.pin[k]] || '?'; zonas[z] = (zonas[z] || 0) + 1; }
        const pct: Record<string, string> = {}; for (const [z, n] of Object.entries(zonas)) pct[z] = Math.round(n / T0.pin.length * 100) + '%';
        terreno = { desde: [T0.x0, T0.z0], hasta: [r1(T0.x0 + (T0.nx - 1) * T0.paso), r1(T0.z0 + (T0.nz - 1) * T0.paso)], paso_m: T0.paso, agua: T0.agua, zonas: pct };
      }
      return {
        mapa: A.mapa, suelo_base: A.N ? { desde: [r1(L.min.x), r1(L.min.z)], hasta: [r1(L.max.x), r1(L.max.z)], centro: [r1((L.min.x + L.max.x) / 2), r1((L.min.z + L.max.z) / 2)] } : null,
        piezas_del_mapa: A.N, objetos_añadidos: porTipo, ultimos_objetos: ult.slice(-15), terreno, seleccion: (A.sel || []).slice(0, 20),
        motor_rust: !!(window.OOMotor && OOMotor.activo())
      };
    },
    buscar_catalogo(e) {
      const ws = sinTilde(e.texto).split(/\s+/).filter(Boolean); if (!ws.length) throw new Error('Escribe qué buscar.');
      const lista = (A.ITEMS || []).filter((i: any) => { const t = sinTilde(i.n + ' ' + nombreCat(i.cat) + ' ' + String(i.id).replace(/_/g, ' ')); return ws.every((w) => t.includes(w)); });
      return { total: lista.length, objetos: lista.slice(0, 20).map((i: any) => ({ id: i.id, nombre: i.n, categoria: nombreCat(i.cat), tamano_m: [num(+i.datos?.sx) ?? null, num(+i.datos?.sy) ?? null, num(+i.datos?.sz) ?? null] })) };
    },
    async generar_terreno(e) {
      if (!window.OOProcedural) throw new Error('El terreno procedural no está disponible en este editor.');
      return OOProcedural.generar(e);
    },
    async colocar_objetos(e) {
      const objs = Array.isArray(e.objetos) ? e.objetos : []; if (!objs.length) throw new Error('No hay objetos que colocar.');
      if (objs.length > 200) throw new Error('Máximo 200 objetos por llamada.');
      const lista: any[] = [], ids: string[] = [], errores: string[] = [];
      objs.forEach((o: any, j: number) => {
        const it = A.itemPorId(String(o.tipo || '').replace(/^modelo:/, 'asset:')); const x = num(o.x), z = num(o.z);
        if (!it) { errores.push(`#${j}: «${o.tipo}» no está en el catálogo (usa buscar_catalogo)`); return; }
        if (x == null || z == null) { errores.push(`#${j}: faltan x o z`); return; }
        const suelo = window.OOTerreno ? OOTerreno.alturaEn(x, z) : 0, f = num(o.escala);
        let y = num(o.y) ?? suelo; if (y < suelo - 0.01 && o.en_alto !== true) y = suelo;      /* una y bajo el terreno lo enterraría */
        const d = A.clon(it.datos || {});
        Object.assign(d, { x: A.r3(x), y: A.r3(y), z: A.r3(z), giroY: A.r3(num(o.giro) ?? 0) });
        if (f && f > 0 && f !== 1) for (const k of ['sx', 'sy', 'sz']) if (d[k] != null) d[k] = A.r3(+d[k] * f);
        if (A.tipoBase(it.tipo) === 'copia' && Array.isArray(d.d0)) { d.origen = 'centro'; d.y = A.r3(y + d.d0[1] / 2); }
        const id = A.nuevoId() + 'a' + j; ids.push('n' + id);
        lista.push({ id, data: A.docNuevo(id, it.tipo, d, { props: { ia: true, ...(o.nombre ? { nombre: String(o.nombre).slice(0, 80) } : {}), ...(o.en_alto === true ? { libre: true } : {}) } }) });
      });
      if (lista.length && window.OOOrdenar) OOOrdenar.ponerCapas(lista);   /* capas por tipo (construccion/ordenar.ts) */
      if (lista.length) guardarPaso(lista, 'Asistente: colocar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's'));
      creados.push(...ids);
      return { colocados: ids.length, ids, errores, revision: await revisarIds(ids) };
    },
    /* efectos y utilizables (docs/DISENO_UTILIZABLES_EFECTOS.md): mismas reglas que crear_efectos / marcar_utilizable del MCP (mcp_servidor.py) */
    async crear_efectos(e) {
      const C = window.OOComponentes; if (!C) throw new Error('Los efectos no están disponibles.');
      const efs = Array.isArray(e.efectos) ? e.efectos : []; if (!efs.length || efs.length > 100) throw new Error('Entre 1 y 100 efectos por llamada.');
      const TAM = { luz: [0.3, 0.3, 0.3], foco: [0.3, 0.3, 0.3], area: [1.2, 0.05, 0.6], particulas: [1, 1, 1], estela: [0.3, 0.3, 0.3], decal: [1.5, 0.2, 1.5], niebla: [8, 3, 8], postpro: [12, 5, 12] };
      const lista: any[] = [], ids: string[] = [], pegados = new Map<string, any[]>();
      efs.forEach((f: any, j: number) => {
        const clase = String(f && f.clase || ''); if (!C.TABLA.efectos[clase]) throw new Error(`#${j}: la clase «${clase}» no existe; usa una de ${Object.keys(C.TABLA.efectos).join(', ')}.`);
        if (f.en_objeto) {
          const o = E.nuevos().get(String(f.en_objeto).replace(/^n/, '')); if (!o) throw new Error(`#${j}: el objeto ${f.en_objeto} no está en el mapa.`);
          const k = String(o.id); if (!pegados.has(k)) pegados.set(k, []);
          pegados.get(k).push(C.componente({ clase, p: f.p, giro: f.giro, tam: f.tamano, fx: f.fx || {} })); return;
        }
        const x = num(f.x), z = num(f.z); if (x == null || z == null) throw new Error(`#${j}: un efecto suelto necesita x y z (o en_objeto).`);
        const tam = (Array.isArray(f.tamano) && f.tamano.length === 3 ? f.tamano : TAM[clase]).map((t: any) => Math.min(500, Math.max(0.02, +t || 0.02)));
        const suelo = window.OOTerreno ? OOTerreno.alturaEn(x, z) : 0;
        const y = num(f.y) ?? suelo + (['niebla', 'postpro', 'decal', 'particulas'].includes(clase) ? 0 : 1.5);
        const fx = C.fx(clase, f.fx || {}), sub = clase === 'particulas' ? fx.preset : clase;
        const d = { x: A.r3(x), y: A.r3(y), z: A.r3(z), giroY: A.r3(Array.isArray(f.giro) ? +f.giro[0] || 0 : num(f.giro) ?? 0), sx: A.r3(tam[0]), sy: A.r3(tam[1]), sz: A.r3(tam[2]), efecto: clase, fx };
        const id = A.nuevoId() + 'e' + j; ids.push('n' + id);
        const nombre = String(f.nombre || C.nombreEfecto(clase) + (clase === 'particulas' ? ' (' + sub + ')' : '')).slice(0, 80);
        lista.push({ id, data: A.docNuevo(id, 'efecto:' + sub, d, { props: { ia: true, nombre, libre: true } }) });
      });
      let n = 0;
      for (const [k, nuevos] of pegados) {
        const o = E.nuevos().get(k), ya = C.componentes((o.props && o.props.efectos) || []);
        if (ya.length + nuevos.length > 8) throw new Error(`El objeto n${k} tendría más de 8 efectos pegados.`);
        const doc = cambioDe(o, {}, Object.assign({}, o.props || {}, { efectos: ya.concat(nuevos) })); if (doc) { lista.push(doc); n += nuevos.length; }
      }
      if (ids.length && window.OOOrdenar) OOOrdenar.ponerCapas(lista.filter((x) => ids.includes('n' + x.id)));
      if (lista.length) guardarPaso(lista, 'Asistente: ' + (ids.length + n) + ' efecto' + (ids.length + n === 1 ? '' : 's'));
      creados.push(...ids);
      return { ids, componentes: n, errores: [] };
    },
    marcar_utilizable(e) {
      const C = window.OOComponentes, U = window.OOUtilizables; if (!C || !U) throw new Error('Los utilizables no están disponibles.');
      const ids = Array.isArray(e.ids) ? e.ids : []; if (!ids.length || ids.length > 200) throw new Error('Entre 1 y 200 objetos.');
      let valor: any = false;
      if (!(e.utilizable == null || e.utilizable === false || e.utilizable === '' || e.utilizable === 'prop')) {
        const bruto = typeof e.utilizable === 'string' ? { clase: e.utilizable } : e.utilizable, limpio = C.utilizable(bruto);
        if (!limpio) throw new Error('utilizable: la clase tiene que ser una de ' + Object.keys(C.TABLA.utilizables).join(', ') + ' (o null para dejarlo como prop).');
        valor = {}; for (const k of Object.keys(bruto)) if (k in limpio) valor[k] = limpio[k];   /* solo lo que se pasó: lo demás sale del asset o del catálogo */
      }
      const lista: any[] = [], no: string[] = [];
      for (const k of ids) {
        const o = E.nuevos().get(String(k).replace(/^n/, '')); if (!o) { no.push(String(k)); continue; }
        const p = Object.assign({}, o.props || {});
        if (valor) p.utilizable = valor; else if (U.catalogoDe(o) || U.assetDe(o)) p.utilizable = false; else delete p.utilizable;
        const doc = cambioDe(o, {}, p); if (doc) lista.push(doc);
      }
      if (no.length) throw new Error('No están en el mapa: ' + no.slice(0, 10).join(', ') + '.');
      if (lista.length) guardarPaso(lista, 'Asistente: ' + (valor ? 'utilizable' : 'prop') + ' (' + lista.length + ')');
      return { marcados: lista.length, utilizables: ids.map((k: any) => { const o = E.nuevos().get(String(k).replace(/^n/, '')); return { id: String(k), utilizable: o ? U.utilizableDe(o) : null }; }) };
    },
    async editar_objetos(e) {
      const lista: any[] = [], no: string[] = [], ids: string[] = [];
      for (const c of Array.isArray(e.cambios) ? e.cambios : []) {
        const o = E.nuevos().get(String(c.id).replace(/^n/, '')); if (!o) { no.push(String(c.id)); continue; }
        const datos: any = {};
        for (const [k, kd] of [['x', 'x'], ['y', 'y'], ['z', 'z'], ['giro', 'giroY']]) { const v = num(c[k]); if (v != null) datos[kd] = A.r3(v); }
        const libre = typeof c.en_alto === 'boolean' ? c.en_alto : !!(o.props && o.props.libre);
        if (!libre && window.OOTerreno && A.tipoBase(o.tipo) !== 'copia') {    /* al moverlo en planta sigue igual de alto sobre el terreno, nunca debajo */
          const x0 = +o.datos.x || 0, z0 = +o.datos.z || 0, x1 = datos.x ?? x0, z1 = datos.z ?? z0, s1 = OOTerreno.alturaEn(x1, z1);
          let y = datos.y ?? (+o.datos.y || 0); if (datos.y == null && (x1 !== x0 || z1 !== z0)) y += s1 - OOTerreno.alturaEn(x0, z0);
          if (y < s1 - 0.01) y = s1; if (Math.abs(y - (+o.datos.y || 0)) > 1e-3 || datos.y != null) datos.y = A.r3(y);
        }
        const f = num(c.escala); if (f && f > 0) for (const k of ['sx', 'sy', 'sz']) if (o.datos[k] != null) datos[k] = A.r3(+o.datos[k] * f);
        const props: any = Object.assign({}, o.props || {}); if (c.nombre) props.nombre = String(c.nombre).slice(0, 80); if (typeof c.en_alto === 'boolean') props.libre = c.en_alto; if (typeof c.animacion === 'string' && c.animacion) props.animacion = c.animacion.slice(0, 20);   /* personajes: qué animación hace (= plataforma.editar) */
        const doc = cambioDe(o, datos, props); if (doc) { lista.push(doc); ids.push('n' + o.id); }
      }
      if (lista.length) guardarPaso(lista, 'Asistente: cambiar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's'));
      return { editados: lista.length, no_encontrados: no, revision: await revisarIds(ids) };
    },
    medir: (e) => espacio('medir', { ...e, objetos: sinN(e.objetos), pares: (e.pares || []).map(sinN), cerca_de: e.cerca_de ? sinN([e.cerca_de])[0] : undefined }),
    buscar_espacio_libre: (e) => espacio('libre', e),
    analizar_mapa: () => espacio('analizar', {}, { docs: frescos() }),
    async alinear_objetos(e) {
      const r = await espacio('alinear', { ...e, ids: sinN(e.ids), referencia: e.referencia ? sinN([e.referencia])[0] : undefined });
      const lista = r.cambios.map((c: any) => { const o = E.nuevos().get(c.id); const { id, ...d } = c; return o && cambioDe(o, d); }).filter(Boolean);
      if (lista.length) guardarPaso(lista, 'Asistente: alinear ' + lista.length + ' objetos');
      return { alineados: lista.length, cambios: r.cambios.map((c: any) => ({ ...c, id: 'n' + c.id })), revision: await revisarIds(e.ids || []) };
    },
    async revisar_mapa(e) { const ids = Array.isArray(e.ids) ? e.ids : null; return conObra(await revisarIds(ids), ids); },
    /* mismos objetos y mismas reglas que a mano: pasa por A.guardar, que abre los huecos de las escaleras */
    async construir(e) {
      const lista: any[] = [], ids: string[] = [], errores: string[] = [], avisos: string[] = []; let k = 0;
      const nuevo = (tipo: string, datos: any, nombre: string) => { const id = A.nuevoId() + 'c' + (k++); ids.push('n' + id); lista.push({ id, data: A.docNuevo(id, tipo, datos, { props: { ia: true, nombre } }) }); };
      const cada = (l: any, que: string, f: (t: any) => void) => (Array.isArray(l) ? l : []).slice(0, 300).forEach((t: any, j: number) => { try { f(t || {}); } catch (e: any) { errores.push(`${que} #${j}: ` + (e && / no existe\. /.test(e.message) ? e.message : 'faltan medidas o no son números')); } });
      const n = (v: any, def?: number): number => { const r = num(v) ?? def; if (r == null) throw new Error('medida'); return r; };
      const losa = (t: any) => {
        let p: number[][];
        if (Array.isArray(t.puntos)) { p = t.puntos.map((q: any) => [n(q[0]), n(q[1])]); if (p.length < 3) throw new Error('puntos'); }
        else { const x = n(t.x), z = n(t.z), w = n(t.ancho) / 2, f = n(t.fondo) / 2; if (w <= 0 || f <= 0) throw new Error('tamaño'); p = [[x - w, z - f], [x + w, z - f], [x + w, z + f], [x - w, z + f]]; }
        const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length, xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
        return { x: A.r3(cx), z: A.r3(cz), giroY: 0, puntos: p.map((q) => [A.r3(q[0] - cx), A.r3(q[1] - cz)]), sx: A.r3(Math.max(...xs) - Math.min(...xs)), sz: A.r3(Math.max(...zs) - Math.min(...zs)) };
      };
      const col = (t: any, def: string) => String(t.color || def).slice(0, 9);
      const muros: { id: string; d: any }[] = [];   /* las paredes de esta llamada, por su número (las puertas pueden apuntar a ellas) */
      /* prevenir antes que arreglar: los extremos que casi se tocan se juntan, con las paredes que ya hay y entre sí (OOUnionParedes en
         nucleo/menu.ts, gemela de unir_extremos en plataforma.py); así el recinto se cierra y la habitación no sale con 0 m² */
      const listaP = (Array.isArray(e.paredes) ? e.paredes : []).slice(0, 300);
      const crudos = listaP.map((t: any) => { t = t || {}; const v = [+t.x1, +t.z1, +t.x2, +t.z2, +(t.y || 0)]; return v.every(Number.isFinite) ? v : null; });
      const fijos = [...E.nuevos().values()].filter((o: any) => A.tipoBase(o.tipo) === 'muro' && !(+o.datos.curva)).map((o: any) => {
        const d = o.datos, g = (+d.giroY || 0) * A.DEG, L = (+d.sx || 0) / 2, ux = Math.cos(g), uz = -Math.sin(g);
        return [+d.x - ux * L, +d.z - uz * L, +d.x + ux * L, +d.z + uz * L, +d.y || 0];
      });
      const validos = crudos.filter(Boolean) as number[][];
      const unidos = window.OOUnionParedes ? OOUnionParedes.unirExtremos(validos, fijos) : validos;
      let iu = 0; const unidas = crudos.map((c: any) => (c ? unidos[iu++] : null));
      let jp = -1;
      cada(e.paredes, 'pared', (t) => {
        const u = unidas[++jp]; if (u) t = Object.assign({}, t, { x1: u[0], z1: u[1], x2: u[2], z2: u[3] });
        const x1 = n(t.x1), z1 = n(t.z1), x2 = n(t.x2), z2 = n(t.z2), L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.05) { muros.push(null as any); return; }
        const pre = window.OOPresetsMuro && t.tipo ? OOPresetsMuro.PRESETS[t.tipo] : null; /* tipos del editor: bajo, tabique, bloque… (presets_muro.ts) */
        const d: any = { x: A.r3((x1 + x2) / 2), y: n(t.y, 0), z: A.r3((z1 + z2) / 2), sx: A.r3(L), sy: n(t.alto, pre ? pre.sy : 2.6), sz: n(t.grosor, pre ? pre.sz : 0.15), giroY: A.r3(Math.atan2(-(z2 - z1), x2 - x1) / A.DEG), material: pre ? pre.material : 'pintura', color: col(t, pre ? pre.color : '#d8d4cc') };
        if (pre) d.preset = t.tipo;
        nuevo('muro', d, t.nombre || (pre ? pre.n : 'Pared')); muros.push({ id: ids[ids.length - 1].slice(1), d });
      });
      cada(e.pisos, 'piso', (t) => { const g = n(t.grosor, 0.03); const l = losa(t); nuevo('habitacion', { ...l, area: A.r3(A.areaPol(l.puntos)), y: n(t.y, 0), grosor: g, sy: g, alto: 2.6, color: col(t, '#cfc7b8') }, t.nombre || 'Piso'); });
      cada(e.techos, 'techo', (t) => {
        const g = n(t.grosor, 0.15), d: any = { ...losa(t), y: n(t.y, 2.6), grosor: g, sy: g, color: col(t, '#b9b4aa') };
        if (t.forma && window.OOTechos && OOTechos.DEF[t.forma]) { d.forma = t.forma; if (!t.color) delete d.color; if (num(t.inclinacion)) d.inclinacion = n(t.inclinacion); } /* sin color, el de su cubierta (gemela: datos_losa de plataforma.py) */
        nuevo('techo', d, t.nombre || 'Techo');
      });
      /* escalera nueva (escalera_nueva.ts): mismas cuentas que datos_escalera de plataforma.py; con `llegada`, el solucionador del editor
         prueba la forma que quepa sin chocar con las paredes y termina en ese borde */
      cada(e.escaleras, 'escalera', (t) => {
        const PL = window.OOEscaleraPlan, X = window.OOEscaleraNueva, P = PL.PRESETS, preset = P[t.preset] ? t.preset : 'madera', pr = P[preset];
        const formaP = ['recta', 'L', 'U', 'caracol'].includes(t.forma) ? t.forma : 'auto';
        const d: any = { v: 2, preset, forma: formaP === 'auto' ? (pr.forma === 'auto' ? 'recta' : pr.forma) : formaP, giro: t.lado === 'der' ? 'der' : 'izq', ancho: n(t.ancho, pr.ancho), alto: Math.min(30, Math.max(0.15, n(t.alto, 2.8))), y: n(t.y, 0), giroY: n(t.giro, 0), estructura: pr.estructura, abierta: pr.abierta, color: col(t, pr.color) };
        const bar: any = {}, estilo = PL.BARANDAS.some((b: string[]) => b[0] === t.baranda) ? t.baranda : null, lados = ['ninguna', 'izq', 'der', 'ambas'].includes(t.barandas) ? t.barandas : null;
        for (const k of ['izq', 'der']) { if (lados && lados !== 'ambas' && lados !== k) bar[k] = { estilo: 'ninguna' }; else if (estilo) bar[k] = { estilo }; }
        if (Object.keys(bar).length) d.baranda = bar;
        if (Array.isArray(t.llegada) && t.llegada.length === 2) {
          const obst = muros.filter((m) => (+m.d.y || 0) < d.y + d.alto - 0.1).map((m) => ({ pts: PL.rectObj(+m.d.x, +m.d.z, +m.d.sx, Math.max(0.05, +m.d.sz || 0.15), m.d.giroY), pared: true, nombre: 'una pared' }));
          const res = X.proponer({ S: [n(t.x), n(t.z)], E: [n(t.llegada[0]), n(t.llegada[1])], y: d.y, alto: d.alto, preset, forma: formaP, datos: d, obst });
          if (!res.ok) { errores.push('escalera: ' + res.motivo); return; }
          const p = res.propuestas.find((q: any) => formaP === 'auto' || q.forma === formaP) || res.propuestas[0];
          if (formaP !== 'auto' && p.forma !== formaP) avisos.push(`escalera «${t.nombre || 'Escalera'}»: la forma ${formaP} no cabe; se puso ${p.nombre}`);
          nuevo('escalera', p.datos, t.nombre || 'Escalera'); return;
        }
        PL.normalizar(d); PL.conPie(d, [n(t.x), n(t.z)]); nuevo('escalera', d, t.nombre || 'Escalera');
      });
      /* puertas: en una pared de esta llamada (número) o una que ya existe (n…); mismas cuentas que datos_puerta de plataforma.py */
      cada(e.puertas, 'puerta', (t) => {
        let m: { id: string; d: any } | null = null;
        if (typeof t.pared === 'number') m = muros[t.pared] || null;
        else { const k = String(t.pared || '').replace(/^n/, ''), o = E.nuevos().get(k); if (o && A.tipoBase(o.tipo) === 'muro') m = { id: k, d: o.datos }; }
        if (!m) { errores.push(`puerta: «pared» tiene que ser el número de una pared de esta llamada o el id n… de una pared nueva (${JSON.stringify(t.pared)})`); return; }
        const g = (+m.d.giroY || 0) * A.DEG, largo = +m.d.sx, altoM = +m.d.sy, w = Math.min(Math.max(0.4, n(t.ancho, 0.9)), Math.max(0.4, largo - 0.1));
        const u = Math.max(-(largo - w) / 2, Math.min((largo - w) / 2, n(t.u, 0))), estilo = deLista(t.estilo, ESTILOS_PUERTA, 'metal_oficina', 'puerta: estilo'), cp = COLORES_PUERTA[estilo] || ['#5d666b', '#4a555a'];
        const d: any = { x: A.r3(+m.d.x + u * Math.cos(g)), y: +m.d.y || 0, z: A.r3(+m.d.z - u * Math.sin(g)), giroY: A.r3((+m.d.giroY || 0) + (t.abre_al_otro_lado ? 180 : 0)), sx: A.r3(w), sy: A.r3(Math.min(n(t.alto, 2.1), altoM - 0.1)), sz: +m.d.sz || 0.15, alfeizar: 0, color: col(t, cp[0]), hoja: String(t.hoja || cp[1]).slice(0, 9), muro: m.id, muro_alto: altoM, estilo };
        if (t.auto === 'si' || t.auto === 'no') d.auto = t.auto;
        if (t.hojas === 1 || t.hojas === 2) d.hojas = t.hojas;
        if (d.sy < 0.5) throw new Error('alto');
        nuevo('puerta', d, t.nombre || 'Puerta');
      });
      cada(e.trampillas, 'trampilla', (t) => {
        const tipo = t.tipo === 'sotano' ? 'sotano' : t.tipo === 'lisa' ? 'lisa' : '';
        nuevo('trampilla', { x: n(t.x), y: n(t.y, 0), z: n(t.z), giroY: n(t.giro, 0), sx: Math.max(0.3, n(t.ancho, tipo === 'sotano' ? 1.4 : 0.9)), sz: Math.max(0.3, n(t.largo, tipo === 'sotano' ? 1.6 : 0.9)), apertura: 0, fondo: Math.max(0.5, n(t.fondo, 2.6)), modeloTrampilla: tipo, color: col(t, '#55595e'), hoja: String(t.hoja || '#7a5a3c').slice(0, 9) }, t.nombre || (tipo === 'sotano' ? 'Puerta de sótano' : 'Trampilla'));
      });
      if (lista.length && window.OOOrdenar) OOOrdenar.ponerCapas(lista);   /* capas por tipo (construccion/ordenar.ts) */
      if (lista.length) guardarPaso(lista, 'Asistente: construir ' + lista.length + ' pieza' + (lista.length === 1 ? '' : 's'));
      /* balcones, terrazas, pasarelas y almenas (balcones.ts): van después, porque se pegan a las paredes y pisos ya guardados (también los
         de esta llamada); se pegan solos, toman la altura del piso, abren la puerta y ponen baranda solo en los lados abiertos */
      const listaB = (Array.isArray(e.balcones) ? e.balcones : []).slice(0, 100);
      if (listaB.length && window.OOBalcones) {
        const lb: any[] = [];
        listaB.forEach((t0: any, j: number) => {
          const t = Object.assign({}, t0 || {}); if (typeof t.pared === 'number') { const m = muros[t.pared]; if (!m) { errores.push(`balcón #${j}: no hay pared ${t.pared} en esta llamada`); return; } t.pared = m.id; }
          let r: any; try { r = OOBalcones.pedido(t); } catch { r = { error: 'faltan medidas o no son números' }; }
          if (r.error) { errores.push(`balcón #${j}: ${r.error}`); return; }
          const id = A.nuevoId() + 'b' + (k++), nom = t.nombre || { balcon: 'Balcón', terraza: 'Terraza', pasarela: 'Pasarela', almena: 'Almenas' }[r.datos.variante as string];
          ids.push('n' + id); lb.push({ id, data: A.docNuevo(id, 'balcon', r.datos, { props: { ia: true, nombre: nom } }) }, ...r.extra);
          if (r.libre != null && r.libre < 2.1) avisos.push(`${nom}: el techo o alero de encima queda a ${A.r3(r.libre)} m`);
          if (/sin salida/.test(r.que || '')) avisos.push(`${nom}: ${r.que}`);
        });
        if (lb.length && window.OOOrdenar) OOOrdenar.ponerCapas(lb);   /* capas por tipo (construccion/ordenar.ts) */
        if (lb.length) guardarPaso(lb, 'Asistente: ' + lb.length + ' balcón(es) y salidas');
      }
      /* como al dibujar paredes a mano: si cierran un recinto, sale su habitación (con su área), en el mismo paso de deshacer */
      const idsMuros = muros.filter(Boolean).map((m) => m.id);
      const habs: string[] = idsMuros.length && A.detectarHabitaciones ? (A.detectarHabitaciones(true, { muros: idsMuros }) || []).map((h: string) => 'n' + h) : [];
      ids.push(...habs);
      /* ventanas: después de crear lo demás (pisos y techos de esta llamada cuentan para saber qué cara da afuera); mismas cuentas que
         datos_ventana de plataforma.py. Solo en muros exteriores. */
      if (Array.isArray(e.ventanas) && e.ventanas.length) {
        const lv: any[] = [], idsV: string[] = []; let kv = 0;
        const losas = [...E.nuevos().values()].filter((o: any) => ['habitacion', 'techo'].includes(A.tipoBase(o.tipo))).map((o: any) => ({ tipo: A.tipoBase(o.tipo), d: o.datos }));
        cada(e.ventanas, 'ventana', (t) => {
          let id = '';
          if (typeof t.pared === 'number') id = (muros[t.pared] || { id: '' }).id; else id = String(t.pared || '').replace(/^n/, '');
          const o = id ? E.nuevos().get(id) : null, md = o && A.tipoBase(o.tipo) === 'muro' ? o.datos : null;
          if (!md) { errores.push(`ventana: «pared» tiene que ser el número de una pared de esta llamada o el id n… de una pared nueva (${JSON.stringify(t.pared)})`); return; }
          const largo = +md.sx, altoM = +md.sy, w = Math.min(Math.max(0.2, n(t.ancho, 1.2)), Math.max(0.2, largo - 0.3));
          const u = Math.max(-(largo - w) / 2 + 0.1, Math.min((largo - w) / 2 - 0.1, n(t.u, 0))), modelo = deLista(t.modelo, MODELOS_VENTANA, '', 'ventana: modelo', ALIAS_VENTANA);
          const al = Math.max(0, n(t.alfeizar, 0.9)), h = Math.min(n(t.alto, 1.2), altoM - al - 0.15); if (h < 0.2) throw new Error('alto');
          const lado = ladoExterior(md, u, losas);
          if (lado === 0) { errores.push(`ventana #${kv++}: la pared es interior (hay techo a los dos lados); las ventanas van en muros exteriores`); return; }
          kv++;
          const g = (+md.giroY || 0) * A.DEG;
          const d: any = { x: A.r3(+md.x + u * Math.cos(g)), y: +md.y || 0, z: A.r3(+md.z - u * Math.sin(g)), giroY: A.r3((+md.giroY || 0) + (lado === -1 ? 180 : 0)), sx: A.r3(w), sy: A.r3(h), sz: +md.sz || 0.15, alfeizar: A.r3(al),
            color: col(t, ['arco', 'medieval'].includes(modelo) ? '#4a3220' : '#f2efe8'), hoja: String(t.hoja || '#3f6b4a').slice(0, 9), muro: id, muro_alto: altoM, modeloVentana: modelo };
          const vid = A.nuevoId() + 'v' + (kv - 1); idsV.push('n' + vid); lv.push({ id: vid, data: A.docNuevo(vid, 'ventana', d, { props: { ia: true, nombre: t.nombre || 'Ventana' } }) });
        });
        if (lv.length && window.OOOrdenar) OOOrdenar.ponerCapas(lv);   /* capas por tipo (construccion/ordenar.ts) */
        if (lv.length) { guardarPaso(lv, 'Asistente: ' + lv.length + ' ventana' + (lv.length === 1 ? '' : 's')); ids.push(...idsV); }
      }
      let grupo: string | null = null;
      if (ids.length && window.OOOrdenar) { try { grupo = OOOrdenar.agrupar(ids); } catch (err) { console.warn('ordenar', err); } }   /* lo construido, en un grupo */
      creados.push(...ids);
      return { creados: ids.length, ids, grupo: grupo || undefined, habitaciones_detectadas: habs.length || undefined, errores, avisos: avisos.length ? avisos : undefined, revision: conObra(await revisarIds(ids), ids) };
    },
    pintar_vegetacion(e) {
      if (!window.OOTerrenoPro) throw new Error('La vegetación no está disponible.');
      const x = num(e.x), z = num(e.z), radio = num(e.radio); if (x == null || z == null || !radio || radio <= 0) throw new Error('Faltan x, z o radio.');
      const id = OOTerrenoPro.pintarVegetacionGrupo([[x, z]], Math.min(radio, 300), { tipo: e.tipo || 'mezcla', densidad: num(e.densidad) ?? 4 });
      return id ? { id: 'n' + id } : { aviso: 'No cabía ninguna planta (zona ocupada o radio pequeño).' };
    },
    borrar_objetos(e) {
      const ids = Array.isArray(e.ids) ? e.ids : [], lista: any[] = [], noEstan: string[] = [];
      for (const k of ids) { const o = String(k).startsWith('n') ? E.nuevos().get(String(k).slice(1)) : null; if (o) lista.push({ id: o.docId, data: null }); else noEstan.push(String(k)); }
      if (lista.length) { const cajas = ids.map((k: any) => (String(k).startsWith('n') ? A.cajaEntidad(String(k)) : null)).filter(Boolean); A.seleccionar([]); guardarPaso(lista, 'Asistente: borrar ' + lista.length + ' objeto' + (lista.length === 1 ? '' : 's'), cajas); }
      return { borrados: lista.length, no_encontrados: noEstan };
    },
    async guardar_version(e) {
      if (!window.OOProductividad) throw new Error('Las versiones no están disponibles.');
      const id = await OOProductividad.guardarVersion(String(e.nombre || 'Versión del asistente').slice(0, 100));
      if (!id) throw new Error('No se pudo guardar la versión.');
      return { id, como_volver: 'Historial (icono del reloj) → Versiones → Restaurar' };
    },
    async crear_modelo(e) {
      const r = await fetch('/api/biblioteca/modelos', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: e.nombre, piezas: e.piezas, descripcion: e.descripcion || '', categoria: e.categoria || 'general', proyecto: PROYECTO, estilo: e.estilo || 'realista', detalle: e.detalle }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
      const tipo = j.proyecto && j.proyecto.tipo_para_colocar; if (!tipo) throw new Error('El modelo se creó pero no se añadió al proyecto.');
      /* el documento «assets» llega por la sincronización: espera a que el catálogo lo conozca para poder colocarlo */
      const enCatalogo = tipo.replace(/^modelo:/, 'asset:');   /* el catálogo lista los modelos importados como asset:<id> */
      for (let k = 0; k < 40 && !A.itemPorId(enCatalogo); k++) await new Promise((res) => setTimeout(res, 250));
      return { tipo_para_colocar: tipo, listo: !!A.itemPorId(enCatalogo), tamano_m: j.resumen && j.resumen.tamano_m, triangulos: j.resumen && j.resumen.triangulos, revision: j.resumen && j.resumen.revision, biblioteca: j.asset && j.asset.id };
    },
    async buscar_piezas(e) {
      const q = new URLSearchParams({ q: String(e.texto || ''), categoria: String(e.categoria || ''), limite: '30' });
      const r = await fetch('/api/piezas?' + q, { credentials: 'same-origin' }); const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || j.detail || ('Error ' + r.status));
      return { total: (j.piezas || []).length, piezas: (j.piezas || []).slice(0, 30).map((p: any) => ({ id: p.id, nombre: p.nombre, categoria: p.categoria, etiquetas: p.etiquetas,
        tamano_m: p.tamano, origen: p.origen, version: p.version, mia: p.mia, publicada: p.publicada })) };
    },
    async insertar_pieza(e) {
      if (!window.OOPiezas) throw new Error('Las piezas no están disponibles en este editor.');
      const x = num(e.x), z = num(e.z); if (x == null || z == null) throw new Error('Faltan x y z.');
      const pz = await OOPiezas.completa(String(e.pieza || ''), true);
      const y = num(e.y) ?? (window.OOTerreno && OOTerreno.alturaEn ? (+OOTerreno.alturaEn(x, z) || 0) : 0);
      const ids: string[] = await conPaso('Asistente: insertar pieza «' + pz.nombre + '»', () => OOPiezas.insertar(pz, x, y, z, num(e.giro) || 0));
      return { ids: ids.map(i => 'n' + i), version: pz.version, objetos: ids.length, tamano_m: pz.tamano, como: pz.contenido?.objetos?.length ? 'objetos del editor' : 'modelo GLB' };
    },
    async guardar_pieza(e) {
      if (!window.OOPiezas) throw new Error('Las piezas no están disponibles en este editor.');
      const keys = (Array.isArray(e.ids) ? e.ids : []).map((k: any) => String(k)).filter((k: string) => k.startsWith('n') && E.nuevos().get(k.slice(1)));
      if (!keys.length) throw new Error('Ninguno de esos ids es un objeto del mapa (usa los «n…» de estado_mapa o de lo que creaste).');
      const p = await OOPiezas.guardarSeleccion({ nombre: String(e.nombre || 'Pieza del asistente').slice(0, 80), categoria: String(e.categoria || 'general').slice(0, 40),
        etiquetas: (Array.isArray(e.etiquetas) ? e.etiquetas : []).join(', '), sinPreguntar: true, keys });
      if (!p) throw new Error('No se pudo guardar la pieza.');
      return { id: p.id, nombre: p.nombre, version: p.version, objetos: keys.length, privada: true, como_publicar: 'Panel → Piezas → Publicar (lo decide la persona)' };
    },
    deshacer(e) {
      if (e.que === 'terreno') { if (!window.OOTerreno) throw new Error('No hay terreno.'); OOTerreno.deshacer(); return { hecho: 'terreno' }; }
      A.hacerDeshacer(); return { hecho: 'objetos' };
    }
  };
  const ETIQUETAS: Record<string, (e: any) => string> = {
    estado_mapa: () => 'Mirando el mapa', analizar_mapa: () => 'Analizando el mapa', buscar_catalogo: (e) => 'Buscando «' + (e.texto || '') + '» en el catálogo',
    generar_terreno: (e) => 'Generando terreno (' + ((window.OOProcedural && OOProcedural.ESTILOS[e.estilo]) || { n: e.estilo }).n + ')',
    colocar_objetos: (e) => 'Colocando ' + ((e.objetos || []).length) + ' objetos', crear_efectos: (e) => 'Creando ' + ((e.efectos || []).length) + ' efectos', marcar_utilizable: (e) => 'Marcando ' + ((e.ids || []).length) + ' objetos como ' + (e.utilizable && e.utilizable.clase || e.utilizable || 'prop'), pintar_vegetacion: () => 'Pintando vegetación',
    borrar_objetos: (e) => 'Borrando ' + ((e.ids || []).length) + ' objetos', guardar_version: (e) => 'Guardando la versión «' + (e.nombre || '') + '»',
    construir: () => 'Construyendo', buscar_piezas: (e) => 'Buscando piezas' + (e.texto ? ' «' + e.texto + '»' : ''),
    insertar_pieza: () => 'Insertando una pieza', guardar_pieza: (e) => 'Guardando la pieza «' + (e.nombre || '') + '»', editar_objetos: (e) => 'Cambiando ' + ((e.cambios || []).length) + ' objetos', medir: () => 'Midiendo', buscar_espacio_libre: () => 'Buscando un sitio libre',
    alinear_objetos: (e) => 'Alineando ' + ((e.ids || []).length) + ' objetos', revisar_mapa: () => 'Revisando', deshacer: (e) => 'Deshaciendo (' + (e.que || 'objetos') + ')', crear_modelo: (e) => 'Diseñando «' + (e.nombre || 'modelo') + '» (' + ((e.piezas || []).length) + ' piezas)'
  };

  /* ───────── interfaz ───────── */
  const css = document.createElement('style');
  css.textContent = `
  #asis{position:fixed;right:16px;bottom:84px;width:min(400px,calc(100vw - 24px));height:min(600px,calc(100vh - 150px));min-width:280px;min-height:280px;resize:both;z-index:60;display:flex;flex-direction:column;background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:12px;box-shadow:var(--sombra,0 12px 40px rgba(0,0,0,.35));overflow:hidden}
  #asis[hidden]{display:none}
  #asisBurbuja{position:fixed;right:16px;bottom:20px;z-index:59;width:52px;height:52px;border-radius:50%;border:0;background:var(--acc);color:var(--acc-fg,#fff);font-size:22px;cursor:pointer;box-shadow:0 6px 22px rgba(0,0,0,.4)}
  #asisBurbuja[hidden]{display:none}#asisBurbuja:hover{filter:brightness(1.08)}
  @media (max-width:699px){#asis{left:8px;right:8px;bottom:8px;width:auto;height:60vh;resize:none}}
  #asis .asis-cab{cursor:move;user-select:none;display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);font-weight:600}
  #asis .asis-cab span{margin-right:auto}
  #asis .asis-cab button{background:none;border:0;color:var(--fg2);cursor:pointer;padding:4px 8px;border-radius:6px;font:inherit;font-size:12.5px}
  #asis .asis-cab button:hover{background:var(--hover);color:var(--fg)}
  #asis .asis-msjs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px;font-size:13.5px;line-height:1.5}
  #asis .m-yo.m-adj{background:none;padding:0}
  #asis .m-mj{background:none;padding:0;align-self:stretch;max-width:100%}
  #asis .m-yo{align-self:flex-end;background:var(--acc);color:var(--acc-fg,#fff);padding:8px 11px;border-radius:12px 12px 2px 12px;max-width:85%;white-space:pre-wrap}
  #asis .m-ia{align-self:flex-start;background:var(--panel2);padding:8px 11px;border-radius:12px 12px 12px 2px;max-width:92%}
  #asis .m-ia p{margin:0 0 6px}#asis .m-ia p:last-child{margin:0}#asis .m-ia ul{margin:0 0 6px;padding-left:18px}#asis .m-ia li{margin:2px 0}
  #asis .m-her{align-self:flex-start;font-size:12px;color:var(--fg2);display:flex;gap:6px;align-items:center}
  #asis .m-her.ok::before{content:'✓';color:var(--ok)}#asis .m-her.err::before{content:'✕';color:var(--err)}#asis .m-her.av::before{content:'!';color:var(--err)}#asis .m-her.va::before{content:'…'}
  #asis .m-err{align-self:stretch;color:var(--err);font-size:12.5px;border:1px solid var(--err);border-radius:8px;padding:6px 9px}
  #asis .asis-vacio{color:var(--fg2);font-size:13px}
  #asis .asis-vacio button{display:block;width:100%;text-align:left;margin-top:6px;background:var(--panel2);border:1px solid var(--line);color:var(--fg);border-radius:8px;padding:7px 9px;cursor:pointer;font:inherit;font-size:12.5px}
  #asis .asis-vacio button:hover{border-color:var(--acc)}
  #asis .asis-lista input{width:100%;box-sizing:border-box;margin-bottom:8px;background:var(--input);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:7px;font:inherit}
  #asis .asis-fila{display:flex;gap:2px;border-radius:8px}#asis .asis-fila.on{background:var(--panel2)}
  #asis .asis-fila button{background:none;border:0;color:var(--fg2);cursor:pointer;padding:7px;border-radius:8px;font:inherit}
  #asis .asis-fila button:hover{background:var(--hover);color:var(--fg)}
  #asis .asis-fila button:first-child{display:block;height:auto;flex:1;min-width:0;text-align:left;color:var(--fg)}
  #asis .asis-fila b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#asis .asis-fila small{color:var(--fg2)}
  #asis form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}
  #asis textarea{flex:1;resize:none;min-height:40px;max-height:140px;background:var(--input);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;font-size:13.5px}
  #asis form button{background:var(--acc);color:var(--acc-fg,#fff);border:0;border-radius:8px;padding:0 14px;font:inherit;font-weight:600;cursor:pointer}
  #asis form button:disabled{opacity:.5;cursor:default}
  #asis form button.detener{background:var(--err,#c0392b)}
  #asis form button.adj-boton{background:none;color:var(--fg2);border:1px solid var(--line);font-weight:400;padding:0 9px}
  #asis .asis-estado button{margin-left:6px;background:none;border:1px solid currentColor;color:inherit;border-radius:6px;padding:1px 8px;cursor:pointer;font:inherit}
  #asisBurbuja.trabajando{animation:asisLatir 1.6s ease-in-out infinite}
  #asis .asis-cab button[aria-pressed=true]{background:var(--acc);color:var(--acc-fg,#fff)}
  #asis .m-paso{align-self:stretch;display:flex;gap:6px;align-items:flex-start;margin:-6px 0 0 18px;font-size:12px;color:var(--fg2)}
  #asis .m-paso ul{flex:1;margin:0;padding:0;list-style:none;cursor:pointer}#asis .m-paso li{margin:1px 0}#asis .m-paso li::first-letter{text-transform:uppercase}
  #asis .m-paso ul:hover{color:var(--fg)}
  #asis .m-paso button,#asis .m-encargo{background:none;border:1px solid var(--line);color:var(--fg2);border-radius:6px;padding:1px 7px;cursor:pointer;font:inherit;font-size:12px}
  #asis .m-paso button:hover,#asis .m-encargo:hover{border-color:var(--acc);color:var(--fg)}
  #asis .m-paso.hecho ul{text-decoration:line-through;opacity:.6}#asis .m-paso.hecho button{display:none}
  #asis .m-encargo{align-self:flex-start}
  #asisVivo{position:fixed;z-index:59;max-width:280px;background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:10px;padding:7px 10px;font-size:12.5px;box-shadow:0 6px 22px rgba(0,0,0,.35);pointer-events:none;transition:opacity .3s}
  #asisVivo[hidden]{display:none}#asisVivo div::first-letter{text-transform:uppercase}
  @keyframes asisLatir{50%{box-shadow:0 0 0 8px color-mix(in srgb,var(--acc) 30%,transparent)}}`;
  document.head.appendChild(css);
  const caja = document.createElement('section'); caja.id = 'asis'; caja.hidden = true; caja.setAttribute('aria-label', 'Asistente');
  caja.innerHTML = `<div class="asis-cab"><span>✦ Asistente</span><button type="button" data-asis="seguir" aria-pressed="false" title="La cámara va a cada cambio que hace el asistente">Seguir</button><button type="button" data-asis="lista" title="Tus conversaciones de este proyecto">Conversaciones</button><button type="button" data-asis="nueva" title="Empezar una conversación nueva">Nueva</button><button type="button" data-asis="cerrar" aria-label="Cerrar">✕</button></div>
    <div class="asis-msjs" aria-live="polite"></div>
    <form><textarea rows="2" placeholder="Pídele algo: «rodea el complejo de colinas con un río»…" aria-label="Mensaje para el asistente"></textarea><button type="submit">Enviar</button></form>`;
  document.body.appendChild(caja);
  const msjs = caja.querySelector('.asis-msjs') as HTMLElement, form = caja.querySelector('form') as HTMLFormElement, ta = caja.querySelector('textarea') as HTMLTextAreaElement, bEnviar = form.querySelector('button') as HTMLButtonElement;
  const SUGERENCIAS = ['Rodea el mapa de colinas con un río y bosque', 'Haz una isla tropical con playa y palmeras alrededor del mapa', 'Montañas nevadas al norte y un lago', 'Diseña una fuente de piedra y ponla en el centro', '¿Qué hay en este mapa?'];

  /* Markdown mínimo: párrafos, **negrita** y listas con «- » o «1. » */
  const formato = (t: string): string => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n{2,}/).map((p) => {
    const ls = p.split('\n'), lista = ls.length > 0 && ls.every((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l));
    if (lista) return '<ul>' + ls.map((l) => '<li>' + l.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '') + '</li>').join('') + '</ul>';
    const i = ls.findIndex((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l));
    if (i > 0 && ls.slice(i).every((l) => /^\s*(?:[-*•]|\d+\.)\s+/.test(l))) return '<p>' + ls.slice(0, i).join('<br>') + '</p><ul>' + ls.slice(i).map((l) => '<li>' + l.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '') + '</li>').join('') + '</ul>';
    return '<p>' + ls.join('<br>') + '</p>';
  }).join('');
  const abajo = (): void => { msjs.scrollTop = msjs.scrollHeight; };
  function añadir(clase: string, html: string): HTMLElement { const d = document.createElement('div'); d.className = clase; d.innerHTML = html; msjs.appendChild(d); abajo(); return d; }
  function pintarTodo(): void {
    msjs.innerHTML = '';
    if (!historial.length) {
      msjs.innerHTML = `<div class="asis-vacio">Puedo generar terreno, colocar objetos del catálogo, diseñar objetos nuevos, pintar vegetación y guardar versiones antes de cambiar nada. Prueba:${SUGERENCIAS.map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
      return;
    }
    const rev = (i: number): void => { const t = revisiones[String(i)]; if (t) añadir('m-her ' + (t.includes('Queda por mirar') ? 'av' : 'ok'), esc(t)); pintarPasos(pasosPor.get('rev:' + i)); };
    const res = new Map<string, any>();
    for (const m of historial) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') res.set(b.tool_use_id, b);
    for (const [i, m] of historial.entries()) {
      rev(i);
      if (m.role === 'user' && window.OOAdjuntos) { const h = OOAdjuntos.htmlDe(m.content); if (h) añadir('m-yo m-adj', h); }
      if (typeof m.content === 'string') { añadir(m.role === 'user' ? 'm-yo' : 'm-ia', m.role === 'user' ? esc(m.content) : formato(m.content)); continue; }
      for (const b of m.content || []) {
        if (b.type === 'text' && b.text && m.role === 'user' && b.text.startsWith('<contexto>')) continue;
        if (b.type === 'text' && b.text && m.role === 'assistant') añadir('m-ia', formato(b.text));
        else if (b.type === 'text' && b.text && m.role === 'user') añadir('m-yo', esc(b.text));
        else if (b.type === 'tool_use' && b.name === 'proponer_mejoras' && window.OOMejoras) {
          const r = res.get(b.id);
          añadir('m-mj', OOMejoras.html(b.id, b.input || {}, i === historial.length - 1 && !r && !activo(encargo) && !enviando, r ? String(r.content || '') : null));
        } else if (b.type === 'tool_use') {
          const r = res.get(b.id), el = añadir('m-her ' + (r ? (r.is_error ? 'err' : 'ok') : activo(encargo) ? 'va' : 'err'), esc((ETIQUETAS[b.name] || (() => b.name))(b.input || {})));
          if (r && r.is_error) el.title = String(r.content || '');
          pintarPasos(pasosPor.get(b.id));
        }
      }
    }
    rev(historial.length);
    botonEncargo();
  }
  /* ───────── pasos en el chat (vista en vivo) ───────── */
  function pintarPasos(pasos?: any[]): void {
    for (const p of pasos || []) {
      if (!p.lineas.length) continue;
      const d = document.createElement('div'); d.className = 'm-paso' + (p.hecho ? ' hecho' : '');
      d.innerHTML = `<ul title="Ver en el mapa">${p.lineas.map((l: string) => '<li>' + esc(l) + '</li>').join('')}</ul><button type="button" title="Deshacer este paso">↶ Deshacer</button>`;
      (d.querySelector('ul') as HTMLElement).addEventListener('click', () => { vivo().resaltar(p.keys); try { const b = A.cajaEntidades(p.keys); if (!b.isEmpty() && A.vista !== 'caminar') A.encuadrarCaja(b); } catch { /* ya no está */ } });
      (d.querySelector('button') as HTMLElement).addEventListener('click', () => deshacerPasos([p], 'Deshacer paso del asistente'));
      msjs.appendChild(d);
    }
  }
  /* «Deshacer todo este encargo», al final, cuando el encargo terminó y dejó al menos dos pasos sin deshacer en esta pestaña */
  function botonEncargo(): void {
    if (activo(encargo) || !encargo || encargo.id !== encargoPasos) return;
    const pasos = pasosEncargo.filter((p) => p.lineas.length && !p.hecho); if (pasos.length < 2) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'm-encargo'; b.textContent = '↶ Deshacer todo este encargo (' + pasos.length + ' pasos)';
    b.addEventListener('click', () => deshacerPasos(pasos, 'Deshacer encargo del asistente'));
    msjs.appendChild(b);
  }
  function deshacerPasos(pasos: any[], etiqueta: string): void {
    if (activo(encargo)) { añadir('m-her av', 'Espera a que el asistente termine para deshacer.'); return; }
    if (!vivo()) return;
    const r = vivo().deshacer(pasos, etiqueta);
    for (const p of pasos) p.hecho = true;
    pintar();
    añadir('m-her ok', esc('Deshecho: ' + r.vueltas + (r.vueltas === 1 ? ' pieza' : ' piezas') + (r.dejadas ? ' · ' + r.dejadas + ' se dejaron como están porque cambiaron después' : '') + '. Ctrl+Z lo rehace.'));
  }
  /* con el chat cerrado, los pasos salen un momento junto a la burbuja */
  const ticker = document.createElement('div'); ticker.id = 'asisVivo'; ticker.hidden = true; ticker.setAttribute('aria-live', 'polite'); document.body.appendChild(ticker);
  let tTicker = 0;
  function avisoCerrado(pasos: any[]): void {
    const lineas = pasos.flatMap((p) => p.lineas);
    const burbuja = document.getElementById('asisBurbuja');
    if (!caja.hidden || !lineas.length || !burbuja || burbuja.hidden) return;
    const r = burbuja.getBoundingClientRect();
    ticker.innerHTML = lineas.slice(-4).map((l: string) => '<div>' + esc(l) + '</div>').join('');
    ticker.hidden = false;
    const w = ticker.offsetWidth, h = ticker.offsetHeight;
    ticker.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    ticker.style.top = (r.top > h + 16 ? r.top - h - 10 : r.bottom + 10) + 'px';
    clearTimeout(tTicker); tTicker = window.setTimeout(() => { ticker.hidden = true; }, 4000);
  }
  function pintarSeguir(): void { const b = caja.querySelector('[data-asis="seguir"]'); if (b) b.setAttribute('aria-pressed', String(!!(vivo() && vivo().seguir))); }
  /** Qué hace ahora el encargo, en palabras. */
  function actividad(e: any): string {
    const [que, mas] = String(e.actividad || '').split(/:(.*)/s);
    if (e.estado === 'en_cola') return 'En cola…';
    if (que === 'reintentando') return 'La API de Claude no responde; reintento ' + mas + ' de 3…';
    if (que === 'revisando') return 'Revisando lo que hizo…';
    if (e.estado === 'esperando') {
      if (ejecutando) return (enCurso || 'Trabajando en este editor') + '…';
      if (e.tomado) return 'Otra pestaña de este mapa está ejecutando: ' + (mas || '').split(',').join(', ') + '…';
      if (sesion && sesion.mapa && sesion.mapa !== A.mapa) return 'Esperando a que abras el mapa «' + sesion.mapa + '» para seguir.';
      return 'Esperando al editor…';
    }
    return 'Pensando…';
  }
  function pintarEstado(): void {
    const e = encargo; if (!e) return;
    if (activo(e)) { añadir('m-her va asis-estado', esc(actividad(e)) + (e.pasos ? ` <small>· paso ${e.pasos}</small>` : '')); return; }
    if (e.estado === 'error') añadir('m-err asis-estado', esc(e.error || 'Falló el asistente.') + ' <button type="button" data-asis="reintentar">Reintentar</button>');
    else if (e.error && e.actualizado && Date.now() - Date.parse(e.actualizado) < 36e5) añadir('m-err asis-estado', esc(e.error));
    else if (e.estado === 'detenido' && e.motivo === 'detenido' && historial.length && Date.now() - Date.parse(e.actualizado) < 36e5) añadir('m-her av asis-estado', 'Detenido.');
  }
  function pintar(): void { const abajoYa = msjs.scrollHeight - msjs.scrollTop - msjs.clientHeight < 40; pintarTodo(); pintarEstado(); if (abajoYa) abajo(); estadoForm(); }
  function estadoForm(): void {
    const trabajando = activo(encargo);
    bEnviar.disabled = enviando || (ocupado && !trabajando);
    bEnviar.textContent = trabajando ? 'Detener' : 'Enviar';
    bEnviar.classList.toggle('detener', trabajando);
    document.getElementById('asisBurbuja')?.classList.toggle('trabajando', trabajando);
  }

  async function pedir(ruta: string, metodo = 'GET', json?: any): Promise<any> {
    const r = await fetch(ruta, { method: metodo, credentials: 'same-origin', cache: 'no-store', headers: json ? { 'Content-Type': 'application/json' } : {}, body: json ? JSON.stringify(json) : undefined });
    const j = await r.json().catch(() => ({ error: 'Se cortó la conexión. Lo que terminó está guardado.' }));
    if (!r.ok || j.error) throw Object.assign(new Error(j.error || ('Error ' + r.status)), { code: j.code, datos: j });
    return j;
  }
  async function abrirSesion(id: string): Promise<void> {
    const s = await pedir(RUTA + '/' + encodeURIComponent(id));
    if (s.origen !== 'editor' || !s.proyecto || s.proyecto.id !== PROYECTO) throw new Error('Esa conversación no es de este proyecto.');
    sesion = s; historial = s.mensajes || []; revisiones = s.revisiones || {}; encargo = s.encargo || null;
  }

  /* ───────── el encargo en el servidor: eventos, herramientas de este editor y revisión final ───────── */
  function cerrarFuente(): void { if (fuente) { fuente.close(); fuente = null; } }
  /** Mira la conversación abierta: mensajes nuevos, estado del encargo y lo que dijo el revisor. EventSource se reconecta solo
      y manda Last-Event-ID, así el servidor sigue justo donde se quedó. */
  function mirar(): void {
    cerrarFuente();
    if (!sesion) return;
    const sid = sesion.id, f = new EventSource(RUTA + '/' + encodeURIComponent(sid) + '/vivo?desde=' + historial.length);
    fuente = f;
    const mia = (): boolean => fuente === f && !!sesion && sesion.id === sid;
    f.addEventListener('mensaje', (ev: MessageEvent) => {
      if (!mia()) return;
      const d = JSON.parse(ev.data);
      if (d.n === historial.length) { historial.push({ role: d.role, content: d.content }); pintar(); }
      else if (d.n > historial.length) abrirSesion(sid).then(() => { pintar(); mirar(); }).catch(() => { /* lo intenta el próximo evento */ });
    });
    f.addEventListener('encargo', (ev: MessageEvent) => { if (mia()) { encargo = JSON.parse(ev.data); alCambiar(); } });
    f.addEventListener('revisiones', (ev: MessageEvent) => { if (mia()) { revisiones = JSON.parse(ev.data) || {}; pintar(); } });
  }
  function alCambiar(): void {
    pintar();
    const e = encargo; if (!e) return;
    if (e.estado === 'esperando' && !e.tomado) ejecutarPendientes();
    else if (e.revisar && !activo(e)) revisarFinal();
    if (!activo(e) && caja.hidden && !e.revisar) cerrarFuente();
  }
  /** Las herramientas que esperan al editor: esta pestaña las toma (solo una puede), las ejecuta y entrega los resultados. */
  async function ejecutarPendientes(): Promise<void> {
    const e = encargo;
    if (ejecutando || !e || !sesion || (sesion.mapa && sesion.mapa !== A.mapa)) return;
    ejecutando = true; let renovar = 0;
    try {
      const t = await pedir(ENC + e.id + '/tomar', 'POST', { pestana: PESTANA });
      if (!t.tomado) return;
      pintar();
      renovar = window.setInterval(() => { pedir(ENC + e.id + '/tomar', 'POST', { pestana: PESTANA }).catch(() => { /* el plazo lo cubre */ }); }, Math.max(1000, t.plazo * 1000 / 3));
      const resultados = [];
      for (const b of t.herramientas) resultados.push(await ejecutar(b));
      await pedir(ENC + e.id + '/resultados', 'POST', { pestana: PESTANA, resultados });
    } catch (ex: any) { añadir('m-err', esc(ex.message || String(ex))); }
    finally {
      clearInterval(renovar); ejecutando = false; enCurso = ''; pintar();
      /* si mientras tanto llegó «espera al editor» (la siguiente herramienta), se ignoró porque estaba ocupada: se toma ahora */
      const n = encargo; if (n && n.estado === 'esperando' && !n.tomado) setTimeout(ejecutarPendientes, 0);
    }
  }
  async function revisarFinal(): Promise<void> {
    const e = encargo;
    if (revisando || !e) return;
    revisando = true;
    try { const r = await pedir(ENC + e.id + '/revisar', 'POST', {}); if (r.ids && r.ids.length) await revisionFinal(r.ids, r.n); }
    catch { /* la respuesta ya está: sin revisión no se pierde nada */ }
    finally { revisando = false; if (!activo(encargo) && caja.hidden) cerrarFuente(); }
  }
  /** Al abrir el editor: si un encargo de este mapa sigue trabajando o espera al editor, lo retoma (aunque el chat esté cerrado). */
  async function retomar(): Promise<void> {
    try {
      const r = await pedir('/api/asistente/encargos?proyecto=' + encodeURIComponent(PROYECTO as string));
      const e = (r.encargos || []).find((x: any) => x.origen === 'editor' && (!x.mapa || x.mapa === A.mapa));
      if (!e || sesion || ocupado) return;
      cargada = true;
      await (importado || (importado = importar()));
      await abrirSesion(e.sesion); mirar(); if (!caja.hidden) pintar();
    } catch { /* sin encargos que retomar */ }
  }
  /* Lo que quedó en el navegador (antes vivía ahí) sube una vez; se borra solo si el servidor confirma que guardó lo mismo. */
  async function importar(): Promise<void> {
    for (const almacen of [() => localStorage, () => sessionStorage]) {
      try {
        const crudo = almacen().getItem(CLAVE), ms = JSON.parse(crudo || '[]');
        if (!Array.isArray(ms) || !ms.length) continue;
        const r = await pedir(RUTA + '/importar', 'POST', { origen: 'editor', proyecto: PROYECTO, mensajes: ms });
        if (r.id && r.guardados >= ms.length && almacen().getItem(CLAVE) === crudo) almacen().removeItem(CLAVE);
      } catch { /* se queda en el navegador y se prueba otra vez al volver */ }
    }
  }
  const consulta = (q = ''): Promise<any> => pedir(RUTA + '?limite=100&proyecto=' + encodeURIComponent(PROYECTO as string) + (q ? '&q=' + encodeURIComponent(q) : ''));
  /** La primera vez que se abre: la de ?chat=, o la última de este mapa. */
  async function cargarPrimera(): Promise<void> {
    if (cargada) return;
    cargada = true;
    const pedida = new URLSearchParams(location.search).get('chat');
    ocupado = true; bEnviar.disabled = true; msjs.innerHTML = '<div class="asis-vacio">Cargando…</div>';
    try {
      await (importado || (importado = importar()));
      if (pedida) await abrirSesion(pedida);
      else {
        const u = (await consulta()).sesiones.find((s: any) => s.origen === 'editor' && (!s.mapa || s.mapa === A.mapa));
        if (u) await abrirSesion(u.id);
      }
      ocupado = false; pintar(); mirar();
    } catch (e: any) { ocupado = false; pintar(); añadir('m-err', esc(e.message || String(e))); }
    finally { ocupado = false; estadoForm(); }
  }
  async function pintarLista(): Promise<void> {
    msjs.innerHTML = '<div class="asis-lista"><input type="search" placeholder="Buscar…" aria-label="Buscar conversaciones"><div></div></div>';
    const inp = msjs.querySelector('input') as HTMLInputElement, z = msjs.querySelector('.asis-lista > div') as HTMLElement; let reloj = 0, turno = 0;
    const cargar = async (): Promise<void> => {
      const t = ++turno;
      try {
        const r = await consulta(inp.value.trim()); if (t !== turno) return;
        z.innerHTML = r.sesiones.map((s: any) => `<div class="asis-fila${sesion && s.id === sesion.id ? ' on' : ''}"><button type="button" data-asis="abrir" data-sid="${esc(s.id)}" data-origen="${esc(s.origen)}"><b>${esc(s.titulo)}</b><small>${esc([s.mapa && s.mapa !== A.mapa ? 'mapa ' + s.mapa : '', s.origen === 'panel' ? 'en el panel' : s.origen === 'creador' ? 'en el creador' : '', new Date(s.actualizado).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · '))}</small></button>
          <button type="button" data-asis="renombrar" data-sid="${esc(s.id)}" data-titulo="${esc(s.titulo)}" title="Renombrar" aria-label="Renombrar">✎</button><button type="button" data-asis="archivar" data-sid="${esc(s.id)}" title="Archivar" aria-label="Archivar">🗄</button></div>`).join('')
          || `<p class="asis-vacio">${inp.value.trim() ? 'Nada coincide.' : 'Todavía no hay conversaciones de este proyecto.'}</p>`;
      } catch (e: any) { if (t === turno) z.innerHTML = `<p class="m-err">${esc(e.message)}</p>`; }
    };
    inp.addEventListener('input', () => { clearTimeout(reloj); reloj = window.setTimeout(cargar, 250); });
    await cargar();
  }
  async function ejecutar(b: any): Promise<any> {
    const f = herramientas[b.name];
    enCurso = (ETIQUETAS[b.name] || (() => b.name))(b.input || {}); pintar();
    pasosHerr = [];
    try {
      if (!f) throw new Error('Herramienta desconocida: ' + b.name);
      /* lo que guarde esta herramienta entra en el historial del servidor como del asistente (local.ts → X-OO-Via) */
      const w = window as any; w.OOVia = 'asistente'; clearTimeout(w.OOViaT);
      let res; try { res = await f(b.input || {}); } finally { w.OOViaT = setTimeout(() => { w.OOVia = ''; }, 1500); }
      if (pasosHerr.length) { pasosPor.set(b.id, pasosHerr); avisoCerrado(pasosHerr); }
      return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(res ?? { ok: true }) };
    } catch (e: any) {
      return { type: 'tool_result', tool_use_id: b.id, content: 'Error: ' + (e.message || String(e)), is_error: true };
    }
  }

  /** Manda un mensaje (o, sin texto, sigue lo que quedó a medias): crea el encargo y el servidor hace el resto. */
  async function enviar(texto?: string, eleccion?: { elegidas: number[] }): Promise<void> {
    const t = String(texto || '').trim(), ids: string[] = adj && texto !== undefined ? adj.ids() : [];
    if (enviando || ocupado || activo(encargo) || (texto !== undefined && !t && !ids.length)) return;
    if (eleccion) { creados = []; añadir('m-yo', eleccion.elegidas.length ? 'Aplicar ' + eleccion.elegidas.length + (eleccion.elegidas.length === 1 ? ' mejora' : ' mejoras') : 'Ninguna mejora'); }
    if (adj && adj.ocupado()) { añadir('m-her av', 'Espera a que terminen de subir los adjuntos.'); return; }
    enviando = true; estadoForm();
    if (t || ids.length) { creados = []; if (historial.length) pintarTodo(); else msjs.innerHTML = ''; if (ids.length) añadir('m-yo', '📎 ' + ids.length + (ids.length === 1 ? ' adjunto' : ' adjuntos')); if (t) añadir('m-yo', esc(t)); añadir('m-her va', 'Enviando'); }
    try {
      if (!sesion) sesion = await pedir(RUTA, 'POST', { origen: 'editor', proyecto: PROYECTO, mapa: A.mapa || undefined });
      const r = await pedir('/api/proyectos/' + encodeURIComponent(PROYECTO as string) + '/asistente', 'POST',
        { version: 2, sesion: sesion.id, desde: historial.length, mensaje: t || undefined, adjuntos: ids.length ? ids : undefined, eleccion, clave: PESTANA + '-' + Date.now() });
      if (ids.length) adj.vaciar();
      encargo = masNuevo(encargo, r.encargo);
      if (!fuente) mirar();
      pintar();
    } catch (e: any) {
      if (e.code === 'ocupada' && e.datos && e.datos.encargo) encargo = masNuevo(encargo, e.datos.encargo);
      else if (e.code === 'desactualizada' && sesion) await abrirSesion(sesion.id).catch(() => { /* se queda lo que había */ });
      if (sesion) mirar();
      pintar(); añadir('m-err', esc(e.message || String(e)));
      if (t && !ta.value) ta.value = t;
    }
    finally { enviando = false; estadoForm(); ta.focus(); }
  }
  async function detener(): Promise<void> {
    if (!encargo) return;
    /* primero la respuesta y después comparar: si se lee «encargo» antes del await, un evento que llegue mientras tanto se pisaría */
    try { const r = await pedir(ENC + encargo.id + '/detener', 'POST', {}); encargo = masNuevo(encargo, r.encargo); pintar(); }
    catch (e: any) { añadir('m-err', esc(e.message || String(e))); }
  }

  /* adjuntos: imágenes, PDF y modelos (sitio/src/adjuntos.ts, empaquetado en js/lib/adjuntos.js); se pueden soltar en toda la ventana del chat */
  const adj = window.OOAdjuntos ? OOAdjuntos.montar({ form, ta, zona: caja }) : null;
  /* «Proponer mejoras»: tarjetas de proponer_mejoras (elegir, Ver con la vista en vivo, ideas para seguir) */
  if (window.OOMejoras) OOMejoras.enlazar(msjs, (id: string) => {
    for (const m of historial) if (m.role === 'assistant' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use' && b.id === id) return b.input || null;
    return null;
  }, {
    aplicar: (elegidas: number[]) => { enviar(undefined, { elegidas }); },
    escribir: (texto: string) => { enviar(texto); },
    ver: (m: any) => {
      const keys = (m.ids || []).map((i: any) => String(i)).filter((k: string) => A.cajaEntidad && !A.cajaEntidad(k).isEmpty?.());
      const cajas: any[] = keys.map((k: string) => A.cajaEntidad(k));
      if (m.zona && isFinite(+m.zona.x) && isFinite(+m.zona.z)) { const r = Math.max(1, +m.zona.radio || 3), y = window.OOTerreno ? OOTerreno.alturaEn(+m.zona.x, +m.zona.z) : 0; cajas.push(new THREE.Box3(new THREE.Vector3(+m.zona.x - r, y, +m.zona.z - r), new THREE.Vector3(+m.zona.x + r, y + 2, +m.zona.z + r))); }
      if (!cajas.length) return;
      if (window.OOAsistenteVivo) OOAsistenteVivo.resaltar(cajas, 0x2f80ed);
      const b = new THREE.Box3(); cajas.forEach((c) => b.union(c)); if (A.vista === 'caminar') A.ponerVista('3d'); A.encuadrarCaja(b.expandByScalar(4));
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (activo(encargo)) { detener(); return; }
    const t = ta.value; if (ocupado || enviando || (!t.trim() && !(adj && adj.hay()))) return; ta.value = ''; enviar(t);
  });
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  caja.addEventListener('keydown', (e) => e.stopPropagation()); /* que los atajos del editor no salten mientras escribes */
  caja.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, s = t.closest<HTMLElement>('[data-sug]'), a = t.closest<HTMLElement>('[data-asis]');
    if (s) enviar(s.dataset.sug || '');
    else if (a && a.dataset.asis === 'cerrar') cerrar();
    else if (a && a.dataset.asis === 'reintentar') enviar();
    else if (a && a.dataset.asis === 'seguir') { if (vivo()) vivo().seguir = !vivo().seguir; pintarSeguir(); }
    else if (a && !ocupado) accion(a.dataset.asis || '', a).catch((ex: any) => añadir('m-err', esc(ex.message || String(ex))));
  });
  async function accion(q: string, a: HTMLElement): Promise<void> {
    const id = a.dataset.sid || '';
    if (q === 'nueva') { cerrarFuente(); historial = []; revisiones = {}; sesion = null; encargo = null; pintar(); ta.focus(); }
    else if (q === 'lista') await pintarLista();
    else if (q === 'abrir' && a.dataset.origen !== 'editor') window.open('/app#asistente?s=' + encodeURIComponent(id), '_blank', 'noopener');
    else if (q === 'abrir') { await abrirSesion(id); pintar(); mirar(); ta.focus(); }
    else if (q === 'renombrar') { const t = prompt('Nombre de la conversación', a.dataset.titulo || ''); if (t && t.trim()) { await pedir(RUTA + '/' + id, 'PATCH', { titulo: t }); await pintarLista(); } }
    else if (q === 'archivar') { await pedir(RUTA + '/' + id, 'PATCH', { archivada: true }); if (sesion && sesion.id === id) { cerrarFuente(); sesion = null; historial = []; revisiones = {}; encargo = null; } await pintarLista(); }
  }
  function abrir(): void { caja.hidden = false; pintarSeguir(); if (!cargada) cargarPrimera(); else { pintar(); if (sesion && !fuente) mirar(); } ta.focus(); }
  function cerrar(): void { caja.hidden = true; if (!activo(encargo) && !(encargo && encargo.revisar)) cerrarFuente(); }

  importado = importar();

  /* Burbuja y ventana flotante (la misma que sitio/src/flotante.ts): se arrastran y recuerdan dónde quedaron. */
  function flotante(burbuja: HTMLElement, ventana: HTMLElement, cabecera: HTMLElement, clave: string): void {
    const leer = (k: string): any => { try { return JSON.parse(localStorage.getItem(clave + k) || 'null'); } catch { return null; } };
    const guardar = (k: string, v: unknown): void => { try { localStorage.setItem(clave + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
    const poner = (el: HTMLElement, x: number, y: number): void => {
      x = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, x)); y = Math.max(6, Math.min(innerHeight - el.offsetHeight - 6, y));
      el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = el.style.bottom = 'auto';
    };
    const recolocar = (): void => {
      for (const [el, k] of [[burbuja, '-b'], [ventana, '-v']] as [HTMLElement, string][]) {
        const p = leer(k);
        if (el.hidden) continue;
        if (innerWidth < 700 && el === ventana) { el.removeAttribute('style'); continue; }   // en el móvil la coloca el CSS
        if (p && p.w && el === ventana) { el.style.width = Math.min(p.w, innerWidth - 12) + 'px'; el.style.height = Math.min(p.h, innerHeight - 12) + 'px'; }
        if (p) poner(el, p.x, p.y);
      }
    };
    function arrastrar(asa: HTMLElement, el: HTMLElement, k: string): void {
      let ini: { x: number; y: number; px: number; py: number } | null = null, movido = false;
      asa.style.touchAction = 'none';
      asa.addEventListener('pointerdown', e => {
        if (e.button || (asa !== burbuja && ((e.target as HTMLElement).closest('button') || innerWidth < 700))) return;
        const r = el.getBoundingClientRect(); ini = { x: r.left, y: r.top, px: e.clientX, py: e.clientY }; movido = false;
        asa.setPointerCapture(e.pointerId);
      });
      asa.addEventListener('pointermove', e => {
        if (!ini || (!movido && Math.hypot(e.clientX - ini.px, e.clientY - ini.py) < 5)) return;
        movido = true; poner(el, ini.x + e.clientX - ini.px, ini.y + e.clientY - ini.py);
      });
      const fin = (): void => {
        if (!ini) return;
        ini = null;
        if (movido) { const r = el.getBoundingClientRect(); guardar(k, { ...(leer(k) || {}), x: r.left, y: r.top }); }
      };
      asa.addEventListener('pointerup', fin); asa.addEventListener('pointercancel', fin);
      /* al soltar después de arrastrar, el clic no cuenta */
      asa.addEventListener('click', e => { if (movido) { e.stopImmediatePropagation(); e.preventDefault(); movido = false; } }, true);
    }
    arrastrar(burbuja, burbuja, '-b'); arrastrar(cabecera, ventana, '-v');
    ventana.addEventListener('pointerup', e => {
      const r = ventana.getBoundingClientRect();
      if (innerWidth >= 700 && r.right - e.clientX < 24 && r.bottom - e.clientY < 24) guardar('-v', { x: r.left, y: r.top, w: r.width, h: r.height });   // se estiró
    });
    addEventListener('resize', recolocar);
    new MutationObserver(recolocar).observe(ventana, { attributes: true, attributeFilter: ['hidden'] });
    new MutationObserver(recolocar).observe(burbuja, { attributes: true, attributeFilter: ['hidden'] });
    recolocar();
  }
  const burbuja = document.createElement('button'); burbuja.id = 'asisBurbuja'; burbuja.type = 'button'; burbuja.hidden = true; burbuja.textContent = '✦';
  burbuja.title = 'Asistente (se puede arrastrar)'; burbuja.setAttribute('aria-label', 'Abrir el asistente');
  document.body.appendChild(burbuja);
  flotante(burbuja, caja, caja.querySelector('.asis-cab') as HTMLElement, 'mc-burbuja-editor');
  burbuja.addEventListener('click', () => (caja.hidden ? abrir() : cerrar()));

  /* botón en la barra de arriba, solo si el servidor tiene el asistente configurado */
  fetch('/api/config', { cache: 'no-store' }).then((r) => r.json()).then((c) => {
    if (!c || !c.asistente) return;
    burbuja.hidden = false;
    if (new URLSearchParams(location.search).get('chat')) abrir(); else retomar();
    const ref = document.getElementById('bAtajos'); if (!ref || !ref.parentNode) return;
    const b = document.createElement('button'); b.id = 'bAsistente'; b.title = 'Asistente: pídele que genere terreno o coloque objetos';
    b.innerHTML = '<span aria-hidden="true">✦</span><span class="lbl">Asistente</span>';
    b.addEventListener('click', () => (caja.hidden ? abrir() : cerrar()));
    ref.parentNode.insertBefore(b, ref);
    
  }).catch(() => { /* sin asistente */ });

  window.OOAsistente = { abrir, enviar, detener, herramientas, historial: () => historial, encargo: () => encargo, pasos: () => pasosEncargo };
})();
