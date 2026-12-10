import { interpretarImportePegado } from './modall/importe-pegado';

export interface SaldoAnteriorChipImportado { codigo: string; nombre: string; saldoFinal: number; }
export interface RevisionSaldoAnteriorChip {
  codigo: string; nombre: string; anterior: number; reemplazo: number;
  diferencia: number; nuevoAnterior: number; nuevoCalculado: number; revisar: boolean; motivo: string; propagada?: boolean; padre?: boolean;
}
const redondear = (n: number) => Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100;
const encabezado = (v: any) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const estructurar = (v: any): string => {
  const raw = String(v ?? '').trim().replace(/\./g, '');
  if (!/^[1-9]\d*$/.test(raw) || ![1, 2, 4, 6].includes(raw.length)) throw new Error(`Código CHIP inválido: ${String(v)}. Se esperan códigos de clase, grupo, cuenta o subcuenta.`);
  return raw.length === 1 ? raw : [raw[0], raw[1], ...(raw.slice(2).match(/.{2}/g) || [])].join('.');
};

/** Lee Saldo final por su encabezado, sin confundirlo con corriente/no corriente. */
export function leerSaldoAnteriorChip(hojas: any[][][]): SaldoAnteriorChipImportado[] {
  const cuentas = new Map<string, SaldoAnteriorChipImportado>();
  let detectado = false;
  hojas.forEach(filas => {
    const indice = filas.findIndex(f => f.some(v => encabezado(v) === 'codigo') && f.some(v => ['saldofinal', 'saldofinalpesos'].includes(encabezado(v))));
    if (indice < 0) return;
    detectado = true;
    const codigoCol = filas[indice].findIndex(v => encabezado(v) === 'codigo');
    const saldoCol = filas[indice].findIndex(v => ['saldofinal', 'saldofinalpesos'].includes(encabezado(v)));
    const nombreCol = filas[indice].findIndex(v => encabezado(v) === 'nombre');
    filas.slice(indice + 1).forEach((fila, i) => {
      const raw = String(fila[codigoCol] ?? '').trim();
      if (!raw || encabezado(raw) === 'codigo' || /^total/i.test(raw)) return;
      const codigo = estructurar(raw);
      const bruto = fila[saldoCol];
      const saldo = typeof bruto === 'number' ? bruto : interpretarImportePegado(String(bruto ?? ''));
      if (saldo === null || !Number.isFinite(saldo)) throw new Error(`${codigo}: saldo final inválido en la fila ${indice + i + 2}. Un vacío no se interpreta como cero.`);
      if (cuentas.has(codigo)) throw new Error(`La cuenta ${codigo} está repetida en el archivo.`);
      cuentas.set(codigo, { codigo, nombre: String(fila[nombreCol] ?? '').trim(), saldoFinal: redondear(saldo) });
    });
  });
  if (!detectado) throw new Error('No se encontraron los encabezados CÓDIGO y SALDO FINAL (Pesos).');
  if (!cuentas.size) throw new Error('No hay saldos finales para aplicar.');
  return Array.from(cuentas.values());
}

/** Proyección sobre una copia del CHIP visible; jamás modifica la fuente contable. */
export function prepararAjusteSaldoAnteriorChip(registros: SaldoAnteriorChipImportado[], vista: any[]): {
  revision: RevisionSaldoAnteriorChip[]; ajustes: any[]; propagadas: string[];
  diferenciasPadres: { codigo: string; archivo: number; calculado: number; diferencia: number }[];
} {
  const campos = ['saldoAnterior', 'debito', 'credito', 'nuevoSaldo', 'tipoDeCuenta', 'compartidoTipo'];
  const originales = new Map(vista.map(f => [String(f.codigo).trim(), f]));
  const nuevas = new Map<string, any>();
  const revision: RevisionSaldoAnteriorChip[] = [];
  registros.forEach(registro => {
    const actual = originales.get(registro.codigo);
    // Las vistas antiguas de orden pueden conservar auxiliares de ocho dígitos.
    // Su presencia no convierte la subcuenta CHIP de seis dígitos en un padre
    // importable: el archivo CGN termina en ese nivel y debe poder ajustarlo.
    const subcuentaOrden = /^[89]\.\d\.\d{2}\.\d{2}$/.test(registro.codigo);
    const esPadre = !registro.codigo.includes('.') || (!subcuentaOrden &&
      (vista.some(f => String(f.codigo).trim().startsWith(`${registro.codigo}.`)) ||
       registros.some(f => f.codigo.startsWith(`${registro.codigo}.`))));
    if (!actual) {
      revision.push({ codigo: registro.codigo, nombre: registro.nombre, anterior: 0, reemplazo: registro.saldoFinal,
        diferencia: 0, nuevoAnterior: 0, nuevoCalculado: 0, revisar: false, padre: esPadre, motivo: esPadre ? 'Cuenta padre: se recalcula desde las cuentas hijas del CHIP' : 'No existe en el reporte CHIP actual; no se reemplaza' });
      return;
    }
    if (esPadre) {
      revision.push({ codigo: registro.codigo, nombre: actual.nombre || registro.nombre, anterior: Number(actual.saldoAnterior || 0),
        reemplazo: registro.saldoFinal, diferencia: 0, nuevoAnterior: Number(actual.nuevoSaldo || 0), nuevoCalculado: Number(actual.nuevoSaldo || 0),
        revisar: false, padre: true, motivo: 'Cuenta padre: se recalcula desde las cuentas hijas del CHIP' });
      return;
    }
    if (!campos.every(c => Number.isFinite(Number(actual[c] ?? 0)))) throw new Error(`${registro.codigo}: revisa los valores actuales del CHIP.`);
    const anterior = redondear(Number(actual.saldoAnterior || 0));
    const diferencia = redondear(registro.saldoFinal - anterior);
    const deudora = ['1', '5', '6', '7', '8'].includes(registro.codigo.split('.')[0]);
    const nuevoCalculado = redondear(registro.saldoFinal + (deudora ? 1 : -1) * (Number(actual.debito || 0) - Number(actual.credito || 0)));
    const nueva = { ...actual, saldoAnterior: registro.saldoFinal, nuevoSaldo: nuevoCalculado };
    if (/^[12](?:\.|$)/.test(registro.codigo)) {
      const corriente = Number(actual.tipoDeCuenta || 0), noCorriente = Number(actual.compartidoTipo || 0);
      if (Math.abs(corriente) > Math.abs(noCorriente)) {
        nueva.compartidoTipo = noCorriente;
        nueva.tipoDeCuenta = redondear(nuevoCalculado - noCorriente);
      } else {
        nueva.tipoDeCuenta = corriente;
        nueva.compartidoTipo = redondear(nuevoCalculado - corriente);
      }
    }
    if (/^[89](?:\.|$)/.test(registro.codigo)) {
      nueva.tipoDeCuenta = 0; nueva.compartidoTipo = 0;
    }
    nuevas.set(registro.codigo, nueva);
    revision.push({ codigo: registro.codigo, nombre: actual.nombre || registro.nombre, anterior, reemplazo: registro.saldoFinal,
      diferencia, nuevoAnterior: Number(actual.nuevoSaldo || 0), nuevoCalculado,
      revisar: Math.abs(diferencia) > 1000 || Math.abs(redondear(nuevoCalculado - Number(actual.nuevoSaldo || 0))) > 1000, motivo: '' });
  });
  const directas = Array.from(nuevas.keys());
  const propagadas: string[] = [];
  // Los padres no se reemplazan desde el archivo: reciben una sola vez los
  // deltas de las cuentas hijas del último nivel del reporte CHIP.
  originales.forEach((padre, codigo) => {
    if (nuevas.has(codigo)) return;
    const ramas = directas.filter(hijo => hijo.startsWith(`${codigo}.`) &&
      !directas.some(otro => otro !== hijo && otro.startsWith(`${codigo}.`) && hijo.startsWith(`${otro}.`)));
    if (!ramas.length) return;
    const actualizado = { ...padre };
    for (const campo of ['saldoAnterior', 'nuevoSaldo', 'tipoDeCuenta', 'compartidoTipo']) {
      actualizado[campo] = redondear(Number(padre[campo] || 0) + ramas.reduce((s, hijo) =>
        s + Number(nuevas.get(hijo)[campo] || 0) - Number(originales.get(hijo)[campo] || 0), 0));
    }
    nuevas.set(codigo, actualizado);
    propagadas.push(codigo);
    const diferencia = redondear(actualizado.saldoAnterior - Number(padre.saldoAnterior || 0));
    revision.push({ codigo, nombre: padre.nombre || codigo, anterior: Number(padre.saldoAnterior || 0), reemplazo: actualizado.saldoAnterior,
      diferencia, nuevoAnterior: Number(padre.nuevoSaldo || 0), nuevoCalculado: actualizado.nuevoSaldo,
      revisar: false, motivo: '', propagada: true });
  });
  // Contrastar los padres sin reemplazarlos ni exigir confirmaciones por ellos.
  // Su redondeo en el archivo puede diferir de la suma de subcuentas ajustadas.
  const diferenciasPadres = revision.filter(r => r.padre && originales.has(r.codigo)).flatMap(r => {
    const calculado = redondear(Number((nuevas.get(r.codigo) || originales.get(r.codigo)).saldoAnterior || 0));
    const diferencia = redondear(r.reemplazo - calculado);
    return Math.abs(diferencia) > .005 ? [{ codigo: r.codigo, archivo: r.reemplazo, calculado, diferencia }] : [];
  });
  return { revision, ajustes: Array.from(nuevas.values()), propagadas, diferenciasPadres };
}
