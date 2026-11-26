import { normalizarFuenteBalance } from './fuente-balance';

// Correspondencias de servicios del catálogo CHIP, sin importes predefinidos.
const destinos: { [codigo: string]: string } = {
  '7.2.08': '6.3.05.08', '7.2.09': '6.3.05.09',
  '7.3.01': '6.3.10.01', '7.3.10': '6.3.10.15', '7.3.11': '6.3.10.16',
  '7.3.12': '6.3.10.17', '7.3.13': '6.3.10.18', '7.3.14': '6.3.10.19',
  '7.3.20': '6.3.10.25', '7.3.24': '6.3.10.29', '7.3.40': '6.3.10.40',
  '7.3.41': '6.3.10.41', '7.3.42': '6.3.10.42', '7.3.43': '6.3.10.43',
  '7.3.49': '6.3.10.50', '7.3.52': '6.3.10.53', '7.3.56': '6.3.10.56',
  '7.3.87': '6.3.10.67',
};
const campos = ['saldoAnterior', 'debito', 'credito', 'nuevoSaldo'];
const redondear = (v: number) => Math.round(v * 100) / 100;
const numero = (f: any, c: string) => Number(f?.[c]) || 0;

/** Proyección exclusiva de CHIP. Nunca modifica la fuente de estados y notas. */
export function proyectarCostosChip(fuente: any[]): { cuentas: any[]; avisos: string[] } {
  const filas = normalizarFuenteBalance(fuente);
  const mapa = new Map<string, any>(filas.map(f => [f.codigo, { ...f }]));
  const avisos: string[] = [];
  const hijos = (codigo: string) => Array.from(mapa.values()).filter(f =>
    f.codigo.split('.').slice(0, -1).join('.') === codigo);
  const suma = (filas: any[], campo: string) => redondear(filas.reduce((s, f) => s + numero(f, campo), 0));
  const iguales = (a: any, b: any) => campos.every(c => Math.abs(numero(a, c) - numero(b, c)) < .015);
  const tieneSaldo = (f: any) => campos.some(c => numero(f, c) !== 0);
  const completar = (fila: any) => ({ ...fila, saldoRecalculadoChip: true,
    tipoSaldoAnterior: numero(fila, 'saldoAnterior') < 0 ? 'CR' : 'DB',
    tipoSaldoNuevo: numero(fila, 'nuevoSaldo') < 0 ? 'CR' : 'DB',
    tipoDeCuenta: 0, compartidoTipo: numero(fila, 'nuevoSaldo') });
  // Incrementar únicamente por la diferencia evita duplicar destinos existentes.
  const colocar = (codigo: string, propuesta: any) => {
    const anterior = mapa.get(codigo);
    mapa.set(codigo, completar({ ...anterior, ...propuesta, codigo }));
    const partes = codigo.split('.');
    for (let n = partes.length - 1; n > 0; n--) {
      const padre = partes.slice(0, n).join('.');
      const fila = { ...mapa.get(padre), codigo: padre };
      campos.forEach(c => fila[c] = redondear(numero(fila, c) + numero(propuesta, c) - numero(anterior, c)));
      mapa.set(padre, completar(fila));
    }
  };
  const grupos = Array.from(mapa.keys()).filter(c => /^7\.\d+\.\d+$/.test(c));
  grupos.forEach(grupo => {
    const detalle = hijos(grupo).filter(f => f.codigo !== grupo + '.95');
    if (!detalle.length) return;
    const costos: any = {};
    campos.forEach(c => costos[c] = suma(detalle, c));
    if (!tieneSaldo(costos) && !mapa.get(grupo + '.95')?.costoGeneradoChip) return;
    const destino = destinos[grupo];
    if (!destino) { avisos.push(`${grupo}: falta definir la cuenta destino de costos en clase 6.`); return; }
    const codigoTraslado = grupo + '.95';
    const traslado = { saldoAnterior: -costos.saldoAnterior, debito: costos.credito,
      credito: costos.debito, nuevoSaldo: -costos.nuevoSaldo };
    const actual = mapa.get(codigoTraslado), final = mapa.get(destino);
    if (actual && !actual.costoGeneradoChip && (tieneSaldo(actual) || actual.chipCuentaCostoEditada) && !iguales(actual, traslado)) {
      avisos.push(`${codigoTraslado}: el traslado registrado no compensa los costos; requiere revisión.`); return;
    }
    if (final && !final.costoGeneradoChip && (tieneSaldo(final) || final.chipCuentaCostoEditada) && !iguales(final, costos)) {
      avisos.push(`${destino}: el saldo existente difiere del costo de ${grupo}; no se reemplazó.`); return;
    }
    if (!actual || actual.costoGeneradoChip || !tieneSaldo(actual)) {
      colocar(codigoTraslado, { ...traslado, nombre: 'TRASLADO DE COSTOS (CR)', costoGeneradoChip: true });
    }
    if (!final || final.costoGeneradoChip || !tieneSaldo(final)) {
      colocar(destino, { ...costos, nombre: mapa.get(grupo)?.nombre || 'COSTO DE SERVICIOS', costoGeneradoChip: true });
    }
  });
  // Padres de clase 7: sumar hijos inmediatos, incluyendo el traslado negativo.
  Array.from(mapa.keys()).filter(c => /^7(?:\.|$)/.test(c))
    .sort((a, b) => b.split('.').length - a.split('.').length).forEach(codigo => {
      const detalle = hijos(codigo);
      if (!detalle.length || mapa.get(codigo)?.chipCuentaCostoEditada) return;
      const fila = { ...mapa.get(codigo) };
      campos.forEach(c => fila[c] = suma(detalle, c));
      mapa.set(codigo, completar(fila));
    });
  return { cuentas: Array.from(mapa.values()), avisos };
}
