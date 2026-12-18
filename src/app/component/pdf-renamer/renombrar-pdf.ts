export interface ReglaNombrePdf { origen: string; destino: string; aliases?: string[]; }
export interface OpcionesCarpetaPdf { carpeta: string; sufijo: string; usarFecha: boolean; fecha: string; }
export interface ArchivoCarpetaPdf { archivo: File; ruta: string; }
export interface CambioNombrePdf extends ArchivoCarpetaPdf { salida: string; estado: 'Renombrado' | 'Sin cambios' | 'Sin coincidencia' | 'Revisar'; detalle: string; }
const quitarExtension = (nombre: string) => nombre.replace(/\.pdf$/i, '');
export function fechaCompacta(fecha: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Selecciona una fecha válida.');
  const d = new Date(fecha + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) throw new Error('La fecha no existe.');
  return fecha.replace(/-/g, '');
}
function validarNombre(nombre: string): void {
  if (!nombre || /[<>:"/\\|?*\x00-\x1f]/.test(nombre) || /[. ]$/.test(nombre)) throw new Error('El nombre contiene caracteres no permitidos.');
}
export function validarRutaPdf(ruta: string): void {
  if (!ruta || ruta.startsWith('/') || ruta.includes('\\') || ruta.split('/').some(p => !p || p === '.' || p === '..')) throw new Error('La ruta de la carpeta no es válida.');
}
function separarNombre(nombre: string): { numero: string; resto: string } | null {
  const m = quitarExtension(nombre.trim()).match(/^(\d+)_(.+)$/);
  return m ? { numero: m[1], resto: m[2] } : null;
}
function sinFecha(nombre: string): string {
  const m = nombre.match(/^(\d{4})(\d{2})(\d{2})_(.+)$/);
  if (!m) return nombre;
  try { fechaCompacta(`${m[1]}-${m[2]}-${m[3]}`); return m[4]; } catch { return nombre; }
}
export function claveNombrePdf(nombre: string): string {
  const limpio = quitarExtension(nombre.trim());
  const partes = separarNombre(limpio);
  return (partes ? sinFecha(partes.resto) : limpio).normalize('NFC').toLocaleLowerCase('es-CO').replace(/\s+/g, ' ');
}
// Reconoce códigos de formulario completos y distingue el documento de sus anexos.
function claveFormulario(nombre: string, desdeCatalogo = false): string | null {
  const limpio = claveNombrePdf(nombre);
  const m = limpio.match(desdeCatalogo ? /^(?:\d+_)?([a-z]+\.\d+)(?:[_ ].*)?$/i : /^([a-z]+\.\d+)(?:[_ ]+(anexos?))?$/i);
  if (!m) return null;
  return m[1] + (/(?:^|[_ ])anexos?(?:$|[_ ])/i.test(limpio) ? ':anexos' : ':principal');
}
/** Coincidencia exacta o por código completo de formulario; ambigüedades requieren revisión. */
export function prepararRenombradoPdf(archivos: ArchivoCarpetaPdf[], reglas: ReglaNombrePdf[], opciones: OpcionesCarpetaPdf[]): CambioNombrePdf[] {
  const origenes = new Map<string, Set<string>>(), destinos = new Map<string, Set<string>>();
  const literalesOrigen = new Map<string, Set<string>>(), literalesDestino = new Map<string, Set<string>>();
  const literal = (nombre: string) => {
    const partes = separarNombre(nombre);
    const texto = partes ? `${partes.numero.replace(/^0+(?=\d)/, '')}_${sinFecha(partes.resto)}` : quitarExtension(nombre.trim());
    return texto.normalize('NFC').toLocaleLowerCase('es-CO').replace(/\s+/g, ' ');
  };
  const agregar = (mapa: Map<string, Set<string>>, clave: string, destino: string) => {
    if (!mapa.has(clave)) mapa.set(clave, new Set());
    mapa.get(clave)!.add(destino);
  };
  reglas.forEach(r => {
    const destino = quitarExtension(r.destino.trim()); validarNombre(destino);
    if (!separarNombre(destino)) throw new Error(`El nombre correcto debe comenzar con número y guion bajo: ${r.destino}`);
    agregar(destinos, claveNombrePdf(destino), destino);
    agregar(literalesDestino, literal(destino), destino);
    for (const nombre of [r.origen, ...(r.aliases || [])].filter(v => !!v?.trim() && v.trim() !== '_')) {
      agregar(origenes, claveNombrePdf(nombre), destino);
      agregar(literalesOrigen, literal(nombre), destino);
    }
  });
  const formularios = new Map<string, Set<string>>();
  reglas.forEach(r => {
    const clave = claveFormulario(r.destino, true);
    if (clave) agregar(formularios, clave, quitarExtension(r.destino.trim()));
  });
  const configuracion = new Map(opciones.map(o => [o.carpeta, o]));
  const cambios: CambioNombrePdf[] = archivos.map(f => {
    validarRutaPdf(f.ruta);
    const nombre = f.ruta.split('/').pop()!;
    const carpeta = f.ruta.split('/').slice(0, -1).join('/');
    const base: CambioNombrePdf = { ...f, salida: f.ruta, estado: 'Sin cambios', detalle: 'Se conserva el archivo original.' };
    if (!/\.pdf$/i.test(nombre)) return base;
    // Priorizar el nombre completo (incluido índice) evita cruzar documentos
    // con nombres iguales en índices distintos. Solo después comparar sin prefijo.
    const candidatos = literalesOrigen.get(literal(nombre)) || literalesDestino.get(literal(nombre)) ||
      origenes.get(claveNombrePdf(nombre)) || destinos.get(claveNombrePdf(nombre)) ||
      formularios.get(claveFormulario(nombre) || '');
    if (!candidatos?.size) return { ...base, estado: 'Sin coincidencia', detalle: 'No aparece en el Excel. Se devolverá con su nombre original.' };
    if (candidatos.size > 1) return { ...base, estado: 'Revisar', detalle: 'Hay varios nombres correctos para este documento en el Excel.' };
    const opcion = configuracion.get(carpeta);
    if (!opcion) return { ...base, estado: 'Revisar', detalle: 'Falta la configuración de esta carpeta.' };
    try {
      const sufijo = opcion.sufijo.trim();
      if (sufijo && /[<>:"/\\|?*\x00-\x1f]/.test(sufijo)) throw new Error('El texto final contiene caracteres no permitidos.');
      const destino = [...candidatos][0], partes = separarNombre(destino)!;
      const fecha = opcion.usarFecha ? fechaCompacta(opcion.fecha) + '_' : '';
      const resto = opcion.usarFecha ? sinFecha(partes.resto) : partes.resto;
      const extension = nombre.slice(-4);
      const nuevo = `${partes.numero.padStart(4, '0')}_${fecha}${resto}${sufijo}${extension}`;
      validarNombre(nuevo);
      return { ...base, salida: (carpeta ? carpeta + '/' : '') + nuevo, estado: nuevo === nombre ? 'Sin cambios' : 'Renombrado', detalle: 'Coincidencia con el Excel.' };
    } catch (e) { return { ...base, estado: 'Revisar', detalle: e instanceof Error ? e.message : 'Revisa la configuración.' }; }
  });
  const rutas = new Map<string, CambioNombrePdf[]>();
  cambios.forEach(c => { const clave = c.salida.normalize('NFC').toLocaleLowerCase('es-CO'); rutas.set(clave, [...(rutas.get(clave) || []), c]); });
  rutas.forEach(grupo => { if (grupo.length > 1) grupo.forEach(c => { c.estado = 'Revisar'; c.detalle = 'Dos archivos terminarían en la misma ruta. Cambia el Excel o la configuración.'; }); });
  return cambios;
}
