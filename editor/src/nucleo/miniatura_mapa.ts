/* Miniatura real del mapa para el panel (Inicio, Mis mapas): vista 3/4 desde arriba de lo construido (capturaMiniatura de editor.ts).
   Se sube a /api/proyectos/<id>/miniatura cuando el mapa cambió y lleva unos segundos quieto, y al salir del editor; si el mapa queda
   vacío se quita y el panel vuelve al plano de «mapa vacío». Solo en modo nube, con permiso de edición y fuera del marco de exportar. */
(function () {
  'use strict';
  const NB = window.OONube; if (!NB || window.parent !== window) return;
  const URL_MINI = '/api/proyectos/' + encodeURIComponent(NB.proyecto) + '/miniatura';
  let puede = false, tiene = false, ultima: string | null = null, anterior: string | null = null, listo = false;

  /* firma barata de lo que se ve: piezas del mapa y datos de los objetos nuevos (FNV-1a) */
  function firma(): string | null {
    const E = window.OOEditor; if (!E || !E.api || !E.api.D) return null;
    let h = 2166136261;
    const s = (t: string) => { for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } };
    s(String(E.api.N)); s(String(E.api.mapa || ''));
    for (const [k, o] of E.nuevos()) { s(k); s(JSON.stringify(o.datos)); }
    return String(h >>> 0);
  }
  /* toDataURL es síncrono: sirve también al salir de la página (con keepalive, que admite hasta 64 KB) */
  function blobDe(cv: HTMLCanvasElement): Blob | null {
    for (const [tipo, q] of [['image/webp', 0.8], ['image/webp', 0.6], ['image/jpeg', 0.7]] as [string, number][]) {
      const url = cv.toDataURL(tipo, q); if (!url.startsWith('data:' + tipo)) continue;
      const bin = atob(url.slice(url.indexOf(',') + 1)), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (u8.length < 60000) return new Blob([u8], { type: tipo });
    }
    return null;
  }
  function subir(alSalir = false): void {
    if (!puede || !listo) return;
    const f = firma(); if (f === null || f === ultima) return;
    let cv: HTMLCanvasElement | null = null;
    try { cv = window.OOEditor.api.capturaMiniatura(480, 270); } catch (e) { cv = null; }
    if (!cv) {
      if (tiene) fetch(URL_MINI, { method: 'DELETE', keepalive: alSalir }).then((r) => { if (r.ok) tiene = false; }).catch(() => { });
      ultima = f; return;
    }
    const b = blobDe(cv); if (!b) return;
    ultima = f;
    fetch(URL_MINI, { method: 'PUT', headers: { 'Content-Type': b.type }, body: b, keepalive: alSalir })
      .then((r) => { if (r.ok) tiene = true; else ultima = null; }).catch(() => { ultima = null; });
  }

  NB.info.then((p: any) => {
    if (!p) return;
    puede = p.rol === 'dueno' || p.rol === 'editor'; tiene = !!p.miniatura;
    if (!puede) return;
    (function esperar() {
      const c = document.getElementById('carga');
      if (c && !c.hidden && getComputedStyle(c).display !== 'none') { setTimeout(esperar, 800); return; }
      setTimeout(() => {
        listo = true;
        /* con miniatura ya guardada y sin cambios no se vuelve a subir; sin miniatura (mapas de antes) se saca la primera */
        if (tiene) ultima = firma();
        anterior = firma();
        subir();
      }, 2500);
    })();
    /* cada 15 s: si cambió y ya no cambia (no se sube a mitad de una edición) */
    setInterval(() => {
      if (document.hidden || !listo) return;
      const f = firma(); if (f !== null && f === anterior) subir(); anterior = f;
    }, 15000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') subir(true); });
    addEventListener('pagehide', () => subir(true));
  });
})();
