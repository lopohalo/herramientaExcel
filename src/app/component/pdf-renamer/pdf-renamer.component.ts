import { Component } from '@angular/core';
import * as XLSX from 'xlsx';
import { ArchivoCarpetaPdf, CambioNombrePdf, OpcionesCarpetaPdf, ReglaNombrePdf, prepararRenombradoPdf, validarRutaPdf } from './renombrar-pdf';
import { crearZipCarpetas } from './zip-carpetas';
@Component({ selector: 'app-pdf-renamer', templateUrl: './pdf-renamer.component.html', styleUrls: ['./pdf-renamer.component.scss'] })
export class PdfRenamerComponent {
  libro?: XLSX.WorkBook;
  nombreExcel = '';
  hoja = '';
  encabezados = true;
  columnas: string[] = [];
  filas: string[][] = [];
  columnaDestino = 0;
  columnaOrigen = -1;
  columnaNumero = -1;
  reconocerNombreIndex = false;
  avisosCatalogo: string[] = [];
  archivos: ArchivoCarpetaPdf[] = [];
  carpetas: OpcionesCarpetaPdf[] = [];
  vista: CambioNombrePdf[] = [];
  error = '';
  ocupado = false;
  progreso = '';
  filtro = '';
  get hojas(): string[] { return this.libro?.SheetNames || []; }
  get pdfs(): number { return this.archivos.filter(f => /\.pdf$/i.test(f.ruta)).length; }
  get renombrados(): number { return this.vista.filter(f => f.estado === 'Renombrado').length; }
  get pendientes(): number { return this.vista.filter(f => f.estado === 'Sin coincidencia').length; }
  get conflictos(): number { return this.vista.filter(f => f.estado === 'Revisar').length; }
  get vistaFiltrada(): CambioNombrePdf[] {
    const filtro = this.filtro.toLocaleLowerCase('es-CO');
    return this.vista.filter(f => (f.ruta + ' ' + f.salida + ' ' + f.estado).toLocaleLowerCase('es-CO').includes(filtro)).slice(0, 150);
  }
  async cargarExcel(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement, archivo = input.files?.[0];
    if (!archivo) return;
    this.ocupado = true;
    try {
      const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
      if (!libro.SheetNames.length) throw new Error('El Excel no contiene hojas.');
      this.libro = libro; this.nombreExcel = archivo.name; this.hoja = libro.SheetNames[0];
      const filas = XLSX.utils.sheet_to_json<any[]>(libro.Sheets[this.hoja], { header: 1, raw: false, defval: '' });
      this.encabezados = (filas[0] || []).some(v => /nombre|archivo|origen|destino|consecutivo|c[oó]digo|orden/i.test(String(v)) && !/^\d+_.+/.test(String(v)));
      this.leerHoja();
    } catch (e) { this.error = e instanceof Error ? e.message : 'No se pudo leer el Excel.'; this.libro = undefined; this.filas = []; this.vista = []; }
    finally { this.ocupado = false; input.value = ''; }
  }
  leerHoja(): void {
    if (!this.libro) return;
    const datos = XLSX.utils.sheet_to_json<any[]>(this.libro.Sheets[this.hoja], { header: 1, raw: false, defval: '' }).map(f => f.map(v => String(v ?? '').trim()));
    const ancho = Math.max(0, ...datos.map(f => f.reduce((ultimo, valor, i) => valor ? i + 1 : ultimo, 0)));
    this.columnas = Array.from({ length: ancho }, (_, i) => this.encabezados ? (datos[0]?.[i] || `Columna ${i + 1}`) : `Columna ${i + 1}`);
    this.filas = datos.slice(this.encabezados ? 1 : 0).filter(f => f.some(v => !!v));
    const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const documental = this.columnas.findIndex(v => norm(v) === 'nombre documental');
    const candidato = documental >= 0 ? documental : this.columnas.findIndex(v => /correcto|destino|nuevo|nombre.*archivo|^nombre$|^documento$/i.test(norm(v)));
    const porDatos = this.columnas.map((_, i) => this.filas.filter(f => /^\d+_.+/.test(f[i] || '')).length);
    this.columnaDestino = candidato >= 0 ? candidato : Math.max(0, porDatos.indexOf(Math.max(0, ...porDatos)));
    this.columnaOrigen = this.columnas.findIndex((v, i) => i !== this.columnaDestino && (documental >= 0 && norm(v) === 'nombre' || /original|actual|origen|buscar/i.test(norm(v))));
    this.reconocerNombreIndex = documental >= 0 && this.columnas.some(v => norm(v) === 'nombre index');
    this.columnaNumero = this.columnas.findIndex((v, i) => i !== this.columnaDestino && /^(numero|orden|codigo|consecutivo|index)/i.test(norm(v)));
    this.actualizarVista();
  }
  private reglasExcel(): ReglaNombrePdf[] {
    if (!this.libro || !this.filas.length) throw new Error('Carga un Excel con los nombres correctos.');
    if (!this.columnas.some(v => v.trim().toLowerCase() === 'nombre documental')) throw new Error('El Excel debe contener la columna «Nombre documental».');
    this.avisosCatalogo = [];
    const indiceAlias = this.columnas.findIndex(v => v.trim().toLowerCase() === 'nombre index');
    const indices = new Map<string, string[]>();
    const reglas = this.filas.map((f, i) => {
      let destino = f[this.columnaDestino] || '';
      if (!destino) throw new Error(`Falta el nombre correcto en la fila ${i + (this.encabezados ? 2 : 1)}.`);
      if (!/^\d+_.+/.test(destino) && this.columnaNumero >= 0) {
        const numero = f[this.columnaNumero] || '';
        if (!/^\d+$/.test(numero)) throw new Error(`Número de orden inválido en la fila ${i + (this.encabezados ? 2 : 1)}.`);
        destino = numero.padStart(4, '0') + '_' + destino;
      }
      const prefijo = destino.match(/^(\d+)_/);
      const origen = this.columnaOrigen >= 0 ? f[this.columnaOrigen] || '' : '';
      const fila = i + (this.encabezados ? 2 : 1);
      if (!origen && this.columnaOrigen >= 0) this.avisosCatalogo.push(`Registro ${fila}: no tiene nombre original. Se buscará por el nombre documental.`);
      if (prefijo) {
        const numero = String(Number(prefijo[1]));
        indices.set(numero, [...(indices.get(numero) || []), destino]);
        if (this.columnaNumero >= 0 && /^\d+$/.test(f[this.columnaNumero] || '') && Number(f[this.columnaNumero]) !== Number(numero)) {
          this.avisosCatalogo.push(`Registro ${fila}: Index ${f[this.columnaNumero]} difiere del prefijo ${prefijo[1]}. Se respetará ${destino}.`);
        }
      }
      const aliases = this.reconocerNombreIndex && indiceAlias >= 0 ? [f[indiceAlias] || ''].filter(v => v && v !== '_') : [];
      return { destino, origen, aliases };
    });
    indices.forEach((nombres, numero) => {
      if (new Set(nombres).size > 1) this.avisosCatalogo.push(`Índice ${numero} repetido con nombres distintos. Se conservarán los nombres documentales; revisa la vista previa.`);
    });
    return reglas;
  }
  agregarCarpetas(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const nuevas = Array.from(input.files || []).map(archivo => ({ archivo, ruta: archivo.webkitRelativePath || archivo.name }));
    input.value = '';
    if (!nuevas.length) return;
    try {
      const rutas = new Set(this.archivos.map(f => f.ruta.normalize('NFC').toLocaleLowerCase('es-CO')));
      nuevas.forEach(f => {
        validarRutaPdf(f.ruta); const clave = f.ruta.normalize('NFC').toLocaleLowerCase('es-CO');
        if (rutas.has(clave)) throw new Error(`Ya existe la ruta ${f.ruta}. Quita la carpeta anterior antes de reemplazarla.`);
        rutas.add(clave);
      });
      this.archivos = [...this.archivos, ...nuevas];
      const carpetas = new Set(this.archivos.filter(f => /\.pdf$/i.test(f.ruta)).map(f => f.ruta.split('/').slice(0, -1).join('/')));
      this.carpetas = [...carpetas].sort().map(carpeta => this.carpetas.find(c => c.carpeta === carpeta) || { carpeta, sufijo: '', usarFecha: false, fecha: '' });
      this.actualizarVista();
    } catch (e) { this.error = e instanceof Error ? e.message : 'No se pudo agregar la carpeta.'; }
  }
  quitarCarpeta(carpeta: string): void {
    this.archivos = this.archivos.filter(f => !(f.ruta.startsWith(carpeta + '/') || (!carpeta && !f.ruta.includes('/'))));
    this.carpetas = this.carpetas.filter(c => c.carpeta !== carpeta && !c.carpeta.startsWith(carpeta + '/')); this.actualizarVista();
  }
  contarPdf(carpeta: string): number { return this.archivos.filter(f => /\.pdf$/i.test(f.ruta) && f.ruta.split('/').slice(0, -1).join('/') === carpeta).length; }
  actualizarVista(): void {
    this.error = ''; this.vista = [];
    if (!this.libro) return;
    try { this.vista = prepararRenombradoPdf(this.archivos, this.reglasExcel(), this.carpetas); }
    catch (e) { this.error = e instanceof Error ? e.message : 'Revisa el Excel.'; }
  }
  limpiar(): void { this.archivos = []; this.carpetas = []; this.vista = []; this.error = ''; this.progreso = ''; }
  async descargar(): Promise<void> {
    this.actualizarVista();
    if (this.error || !this.pdfs || !this.vista.length || this.conflictos) return;
    const salida = this.vista.map(f => ({ archivo: f.archivo, ruta: f.salida }));
    this.ocupado = true;
    try {
      const zip = await crearZipCarpetas(salida, n => this.progreso = `Preparando ${n} de ${salida.length} archivos…`);
      const url = URL.createObjectURL(zip), enlace = document.createElement('a');
      enlace.href = url; enlace.download = 'Carpetas_PDF_renombradas.zip'; document.body.appendChild(enlace); enlace.click(); enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000); this.progreso = 'ZIP listo. Revisa la carpeta de descargas.';
    } catch (e) { this.error = e instanceof Error ? e.message : 'No se pudo crear el ZIP.'; }
    finally { this.ocupado = false; }
  }
}
