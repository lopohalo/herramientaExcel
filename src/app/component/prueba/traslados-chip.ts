const campos = ['saldoAnterior', 'debito', 'credito', 'nuevoSaldo', 'tipoDeCuenta', 'compartidoTipo'];
const numero = (f: any, c: string) => Number(f?.[c]) || 0;
const redondear = (v: number) => Math.round(v * 100) / 100;
/** Incorpora cambios del original conservando solamente las diferencias propias de CHIP. */
export function sincronizarFuenteChip(anterior: any[], nueva: any[], chip: any[]): any[] {
  if (!chip.length) return [];
  const antes = new Map(anterior.map(f => [f.codigo, f]));
  const actuales = new Map(nueva.map(f => [f.codigo, f]));
  const salida = new Map(chip.map(f => [f.codigo, { ...f }]));
  new Set([...antes.keys(), ...actuales.keys()]).forEach(codigo => {
    const original = actuales.get(codigo), previo = antes.get(codigo), fila = { ...(salida.get(codigo) || previo || { codigo, nombre: original?.nombre }) };
    campos.forEach(c => fila[c] = redondear(numero(fila, c) + numero(original, c) - numero(previo, c)));
    if (original) fila.nombre = original.nombre;
    const natural = ['1', '5', '6', '7', '8'].includes(codigo.split('.')[0]) ? 'DB' : 'CR';
    const contrario = natural === 'DB' ? 'CR' : 'DB';
    if (fila.tipoSaldoAnterior) fila.tipoSaldoAnterior = fila.saldoAnterior < 0 ? contrario : natural;
    if (fila.tipoSaldoNuevo) fila.tipoSaldoNuevo = fila.nuevoSaldo < 0 ? contrario : natural;
    salida.set(codigo, fila);
  });
  return Array.from(salida.values());
}
export function cuentasLocalesChip(fuente: any[]): any[] {
  return fuente.filter(f => /^LOCAL(?:\s|-)/i.test(String(f.nombre || '').trim()) &&
    !fuente.some(h => String(h.codigo).startsWith(f.codigo + '.')) && campos.some(c => numero(f, c) !== 0));
}
// Correspondencias indicadas por la contadora; los importes siempre vienen de la fuente.
export function resolverDestinosLocalesChip(fuente: any[], guardados: { [codigo: string]: string }): { [codigo: string]: string } {
  const destinos = { ...guardados };
  const reglas: { [codigo: string]: string } = {
    '2.4.36.01': '2.4.36.15', '2.4.90.07': '2.4.90.90',
    '5.1.02.06': '5.1.03.07', '5.1.11.65': '5.1.11.59',
  };
  cuentasLocalesChip(fuente).forEach(local => {
    const prefijo = Object.keys(reglas).find(c => local.codigo === c || local.codigo.startsWith(c + '.'));
    if (!prefijo || Object.prototype.hasOwnProperty.call(destinos, local.codigo)) return;
    const destino = reglas[prefijo];
    if (fuente.some(f => f.codigo === destino) && !fuente.some(f => f.codigo.startsWith(destino + '.') && f.codigo.replace(/\./g, '').length <= 6)) destinos[local.codigo] = destino;
  });
  return destinos;
}
/** Adición de presentación exclusiva de CHIP: no recalcula ni modifica padres u origen. */
export function trasladarLocalesChip(fuente: any[], destinos: { [codigo: string]: string }): any[] {
  const mapa = new Map(fuente.map(f => [f.codigo, { ...f }]));
  Object.entries(destinos).forEach(([origen, destino]) => {
    if (!destino) return; // Mantener una decisión manual de no reasignar.
    const local = cuentasLocalesChip(fuente).find(f => f.codigo === origen), receptor = mapa.get(destino);
    if (!local) return;
    if (!receptor || origen === destino || origen.startsWith(destino + '.') || origen.split('.')[0] !== destino.split('.')[0] || destino.replace(/\./g, '').length > 6 || fuente.some(f => f.codigo.startsWith(destino + '.') && f.codigo.replace(/\./g, '').length <= 6)) {
      throw new Error(`${origen}: elige una cuenta hija CHIP de la misma clase, fuera de la rama local.`);
    }
    campos.forEach(c => receptor[c] = redondear(numero(receptor, c) + numero(local, c)));
    const importe = (v: number) => v.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const observacion = `Reasignación aplicada: ${origen} → ${destino}. Saldo anterior: ${importe(numero(local, 'saldoAnterior'))}; débito: ${importe(numero(local, 'debito'))}; crédito: ${importe(numero(local, 'credito'))}; saldo final: ${importe(numero(local, 'nuevoSaldo'))}. Sin recalcular padres ni información original.`;
    receptor.observacionReasignacionChip = [receptor.observacionReasignacionChip, observacion].filter(Boolean).join(' ');
    receptor.chipTrasladoLocal = true;
    receptor.chipNoRecalcular = true;
  });
  return Array.from(mapa.values());
}
