/* ZIP sin compresión (los .glb ya van comprimidos por dentro), como el del editor (editor/src/archivos/exportar.ts). Lo usa
   «Exportar el juego entero» del panel. Sin dependencias. */
export interface ArchivoZip { nombre: string; datos: string | ArrayBuffer | Uint8Array | Blob }

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(u8: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function bytes(d: ArchivoZip['datos']): Promise<Uint8Array> {
  if (typeof d === 'string') return new TextEncoder().encode(d);
  if (d instanceof Blob) return new Uint8Array(await d.arrayBuffer());
  return d instanceof Uint8Array ? d : new Uint8Array(d);
}

export async function zip(archivos: ArchivoZip[]): Promise<Blob> {
  const enc = new TextEncoder(), ahora = new Date(), partes: BlobPart[] = [], central: BlobPart[] = [];
  const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1);
  const dia = ((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate();
  let off = 0, tamC = 0;
  for (const a of archivos) {
    const datos = await bytes(a.datos), nom = enc.encode(a.nombre), crc = crc32(datos), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, hora, true); h.setUint16(12, dia, true);
    h.setUint32(14, crc, true); h.setUint32(18, datos.length, true); h.setUint32(22, datos.length, true); h.setUint16(26, nom.length, true);
    partes.push(h.buffer, nom as BlobPart, datos as BlobPart);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, hora, true); c.setUint16(14, dia, true);
    c.setUint32(16, crc, true); c.setUint32(20, datos.length, true); c.setUint32(24, datos.length, true); c.setUint16(28, nom.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, nom as BlobPart);
    off += 30 + nom.length + datos.length; tamC += 46 + nom.length;
  }
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true); fin.setUint32(12, tamC, true); fin.setUint32(16, off, true);
  return new Blob([...partes, ...central, fin.buffer], { type: 'application/zip' });
}
