import { ArchivoCarpetaPdf, validarRutaPdf } from './renombrar-pdf';
const tablaCrc = Array.from({ length: 256 }, (_, i) => {
  let c = i; for (let b = 0; b < 8; b++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
});
function crc32(datos: Uint8Array): number {
  let c = 0xffffffff; for (const b of datos) c = tablaCrc[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
/** ZIP sin compresión ni transformación del PDF: conserva exactamente sus bytes. */
export async function crearZipCarpetas(archivos: ArchivoCarpetaPdf[], progreso?: (hechos: number) => void): Promise<Blob> {
  if (!archivos.length || archivos.length > 65535) throw new Error('Selecciona entre 1 y 65.535 archivos por descarga.');
  const partes: BlobPart[] = [], central: Uint8Array[] = [], rutas = new Set<string>();
  const codificar = new TextEncoder(); let posicion = 0, tamanoCentral = 0;
  for (let i = 0; i < archivos.length; i++) {
    const { archivo, ruta } = archivos[i]; validarRutaPdf(ruta);
    const clave = ruta.normalize('NFC').toLocaleLowerCase('es-CO');
    if (rutas.has(clave)) throw new Error('Hay archivos con rutas de salida duplicadas.'); rutas.add(clave);
    const nombre = codificar.encode(ruta);
    if (nombre.length > 65535 || archivo.size >= 0xffffffff || posicion + archivo.size + nombre.length + 30 >= 0xffffffff) throw new Error('El lote supera el tamaño ZIP admitido (4 GB). Descarga menos carpetas juntas.');
    const bytes = new Uint8Array(await archivo.arrayBuffer()), crc = crc32(bytes);
    const fecha = new Date(archivo.lastModified || Date.now());
    const anio = Math.min(2107, Math.max(1980, fecha.getFullYear()));
    const dia = ((anio - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate();
    const hora = (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | Math.floor(fecha.getSeconds() / 2);
    const cabecera = new Uint8Array(30 + nombre.length), v = new DataView(cabecera.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
    v.setUint16(10, hora, true); v.setUint16(12, dia, true); v.setUint32(14, crc, true);
    v.setUint32(18, bytes.length, true); v.setUint32(22, bytes.length, true); v.setUint16(26, nombre.length, true); cabecera.set(nombre, 30);
    const registro = new Uint8Array(46 + nombre.length), d = new DataView(registro.buffer);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x0800, true);
    d.setUint16(12, hora, true); d.setUint16(14, dia, true); d.setUint32(16, crc, true);
    d.setUint32(20, bytes.length, true); d.setUint32(24, bytes.length, true); d.setUint16(28, nombre.length, true); d.setUint32(42, posicion, true); registro.set(nombre, 46);
    partes.push(cabecera, bytes); central.push(registro); posicion += cabecera.length + bytes.length; tamanoCentral += registro.length;
    progreso?.(i + 1);
  }
  if (posicion + tamanoCentral + 22 >= 0xffffffff) throw new Error('El lote supera el tamaño ZIP admitido.');
  const fin = new Uint8Array(22), v = new DataView(fin.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, archivos.length, true); v.setUint16(10, archivos.length, true);
  v.setUint32(12, tamanoCentral, true); v.setUint32(16, posicion, true);
  return new Blob([...partes, ...central, fin], { type: 'application/zip' });
}
