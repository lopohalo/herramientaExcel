// Comprueba los métodos reales del formulario y la separación entre CHIP manual y base contable.
const fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript'), assert = require('assert/strict');
const XLSX = require('xlsx-js-style');
const raiz = path.resolve(__dirname, '../src/app/component/prueba');
function cargar(nombre) {
  const c = { exports: {}, TextDecoder, require: r => r.startsWith('.') ? cargar(path.relative(raiz, path.resolve(raiz, path.dirname(nombre), r + '.ts'))) : require(r) };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(raiz, nombre), 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText, c);
  return c.exports;
}
const normalizacion = cargar('fuente-balance.ts');
const almacen = new Map();
let exportado;
const entorno = { ...normalizacion, Subject: require('rxjs').Subject, localStorage: {
  get length() { return almacen.size; }, key: i => [...almacen.keys()][i], getItem: k => almacen.get(k) || null, setItem: (k, v) => almacen.set(k, v), removeItem: k => almacen.delete(k),
}, console: { log() {} }, Swal: { fire: async () => ({ isConfirmed: true }) }, XLSXStyle: { ...XLSX, writeFile: libro => exportado = libro }, interpretarImportePegado: cargar('modall/importe-pegado.ts').interpretarImportePegado };
function clase(nombre, identificador, conCampos) {
  const src = ts.createSourceFile(nombre, fs.readFileSync(path.join(raiz, nombre), 'utf8'), ts.ScriptTarget.Latest, true);
  const c = src.statements.find(ts.isClassDeclaration);
  const miembros = c.members.filter(n => !ts.isConstructorDeclaration(n) && !(ts.canHaveDecorators(n) && ts.getDecorators(n)?.length) && (conCampos || ts.isMethodDeclaration(n))).map(n => n.getText(src)).join('\n');
  vm.runInNewContext(ts.transpile(`class ${identificador} {${miembros}}; globalThis.${identificador}=${identificador};`, { target: 9 }), entorno);
  return entorno[identificador];
}
const Componente = clase('prueba.component.ts', 'Componente', true);
const Modal = clase('modall/modal.component.ts', 'Modal', false);
const crear = () => {
  const c = new Componente();
  c.mostrarReporteGenerado = () => {};
  c.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([
    { codigo: '1.1', nombre: 'EFECTIVO', saldoAnterior: 100, debito: 0, credito: 0, nuevoSaldo: 100, tipoDeCuenta: 100, compartidoTipo: 0 },
    { codigo: '1.2', nombre: 'INVERSIONES', saldoAnterior: 200, debito: 0, credito: 0, nuevoSaldo: 200, tipoDeCuenta: 200, compartidoTipo: 0 },
    { codigo: '1.3', nombre: 'LOCAL RETIRADO', saldoAnterior: 0, debito: 0, credito: 0, nuevoSaldo: 0, tipoDeCuenta: 0, compartidoTipo: 0 },
  ]);
  c.modeloReporteChip = c.tablaInicialGuardada.map(f => ({ codigo: f.codigo }));
  c.generarReporteChip();
  return c;
};
const base = (c, codigo) => c.tablaInicialGuardada.find(f => f.codigo === codigo);
const vista = (c, codigo) => c.datosReporteActual.find(f => f.codigo === codigo);
const editar = (c, codigo, reporte = 'chip') => {
  const m = new Modal();
  m.data = { tipo: 'ajustarCorrienteNoCorriente', reporte, basesChip: c.tablaInicialGuardada, data: [{ ...vista(c, codigo) }] };
  m.errorAjuste = '';
  m.dialogRef1 = { close: resultado => m.resultado = resultado };
  m.ngOnInit();
  return m;
};
const aplicar = (c, m) => { m.guardarAjustes(); assert(m.resultado, m.errorAjuste); c.aplicarEdicionChip(m.resultado); };
(async () => {
  const c = crear();
  assert(c.puedeEditarDistribucion(vista(c, '1.1')), 'Permitir editar padres CHIP');
  assert(c.puedeEditarDistribucion(vista(c, '1.3')), 'Permitir cuentas cero/locales');
  c.establecerVisibilidadColumna('debito', false);
  const fuenteAntes = JSON.stringify(c.tablaInicialGuardada);
  const m = editar(c, '1.1');
  m.noRecalcular[0] = true; m.cambiarModoChip(0);
  m.saldosAnteriores[0] = 999; m.actualizarSaldoAnterior(0);
  m.debitos[0] = 123; m.actualizarMovimientos(0);
  m.creditos[0] = 456; m.actualizarMovimientos(0);
  m.nuevosSaldos[0] = 777; m.totalesDistribucion[0] = 777;
  m.valoresCorrientes[0] = 88; m.actualizarDesdeCorriente(0);
  m.valoresNoCorrientes[0] = 99; m.actualizarDesdeNoCorriente(0);
  assert.equal(m.valoresCorrientes[0], 88); assert.equal(m.valoresNoCorrientes[0], 99);
  assert.equal(m.nuevosSaldos[0], 777, 'Los movimientos manuales no recalculan el saldo');
  aplicar(c, m);
  assert.equal(JSON.stringify(c.tablaInicialGuardada), fuenteAntes, 'Manual no altera la base ni los padres');
  assert.equal(vista(c, '1.1').nuevoSaldo, 777); assert.equal(vista(c, '1.1').saldoAnterior, 999);
  assert.equal(vista(c, '1.1').debito, 123); assert.equal(vista(c, '1.1').credito, 456);
  assert.equal(vista(c, '1.1').tipoDeCuenta, 88); assert.equal(vista(c, '1.1').compartidoTipo, 99);
  assert.equal(vista(c, '1').nuevoSaldo, 300);
  const n = editar(c, '1.2');
  n.debitos[0] = 50; n.actualizarMovimientos(0);
  assert.equal(n.nuevosSaldos[0], 250);
  aplicar(c, n);
  assert.equal(base(c, '1').nuevoSaldo, 350, 'Recalcular 1.2 usa 1.1=100, no el 777 manual');
  assert.equal(base(c, '1').debito, 50);
  assert.equal(vista(c, '1.1').nuevoSaldo, 777, 'La edición manual sigue visible');
  assert.equal(c.columnaVisible('debito'), false);
  c.exportarLibroInstitucional();
  const libro = XLSX.read(XLSX.write(exportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const tabla = XLSX.utils.sheet_to_json(libro.Sheets.Reporte, { header: 1 });
  const filaManual = tabla.find(f => f[0] === '1.1');
  assert.equal(filaManual[2], 999); assert.equal(filaManual[3], 123); assert.equal(filaManual[4], 456); assert.equal(filaManual[5], 777);
  c.mostrarInformacionOriginal();
  assert.equal(vista(c, '1.1').nuevoSaldo, 100, 'Original usa base, no edición manual CHIP');
  c.generarReporteChip();
  assert.equal(vista(c, '1.1').nuevoSaldo, 777);
  const restaurado = new Componente(); restaurado.mostrarReporteGenerado = () => {};
  restaurado.restaurarProgreso();
  assert.equal(vista(restaurado, '1.1').nuevoSaldo, 777, 'Recuperar manual tras cerrar y volver');
  assert.equal(base(restaurado, '1.1').nuevoSaldo, 100, 'Recuperar base anterior separada');
  assert.equal(base(restaurado, '1').nuevoSaldo, 350);
  const volver = editar(restaurado, '1.1');
  assert.equal(volver.noRecalcular[0], true);
  volver.noRecalcular[0] = false; volver.cambiarModoChip(0);
  assert.equal(volver.saldosAnteriores[0], 100); assert.equal(volver.debitos[0], 0);
  assert.equal(volver.creditos[0], 0); assert.equal(volver.nuevosSaldos[0], 100);
  volver.creditos[0] = 10; volver.actualizarMovimientos(0); aplicar(restaurado, volver);
  assert.equal(vista(restaurado, '1.1').nuevoSaldo, 90);
  assert.equal(base(restaurado, '1').nuevoSaldo, 340);
  assert.equal(restaurado.ajustesManualesChip['1.1'], undefined);
  const fuera = editar(restaurado, '1.2', 'original');
  assert.equal(fuera.esChip, false, 'No ofrecer la nueva modalidad en otras vistas');
  // Un grupo puesto explícitamente en cero debe conservar ese cero al guardar.
  const conHijos = crear();
  conHijos.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([{ codigo: '1.1.01', saldoAnterior: 100, debito: 0, credito: 0, nuevoSaldo: 100, tipoDeCuenta: 100, compartidoTipo: 0 }]);
  conHijos.modeloReporteChip = conHijos.tablaInicialGuardada.map(f => ({ codigo: f.codigo })); conHijos.generarReporteChip();
  conHijos.aplicarEdicionChip([{ ...base(conHijos, '1.1'), saldoAnterior: 0, debito: 0, credito: 0, nuevoSaldo: 0, tipoDeCuenta: 0, compartidoTipo: 0, chipNoRecalcular: false }]);
  assert.equal(base(conHijos, '1.1').nuevoSaldo, 0, 'No restaurar automáticamente un grupo recalculado en cero');
  const antesError = JSON.stringify(conHijos.tablaInicialGuardada);
  assert.throws(() => conHijos.aplicarEdicionChip([{ ...base(conHijos, '1.1'), debito: NaN }]), /importes/);
  assert.equal(JSON.stringify(conHijos.tablaInicialGuardada), antesError, 'Rechazar valores inválidos sin guardar parcialmente');
  assert.throws(() => conHijos.aplicarEdicionChip([
    { ...base(conHijos, '1.1'), chipNoRecalcular: false }, { ...base(conHijos, '1.1.01'), chipNoRecalcular: false },
  ]), /padre/, 'No duplicar el efecto de recalcular padre e hijo juntos');
  assert.equal(JSON.stringify(conHijos.tablaInicialGuardada), antesError);
  const credito = crear();
  credito.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([{ codigo: '1.2.80.42.01', saldoAnterior: -100, debito: 0, credito: 0, nuevoSaldo: -100, tipoSaldoAnterior: 'CR', tipoSaldoNuevo: 'CR', tipoDeCuenta: 0, compartidoTipo: -100 }]);
  credito.modeloReporteChip = credito.tablaInicialGuardada.map(f => ({ codigo: f.codigo })); credito.generarReporteChip();
  const cr = editar(credito, '1.2.80.42.01'); cr.debitos[0] = 5; cr.actualizarMovimientos(0); aplicar(credito, cr);
  assert.equal(base(credito, '1.2.80.42.01').nuevoSaldo, -95, 'Conservar el signo CR al recalcular movimientos');
  assert.equal(base(credito, '1.2.80').nuevoSaldo, -95);
  const cero = crear();
  cero.aplicarEdicionChip([{ ...base(cero, '1.3'), saldoAnterior: 2, debito: 5, credito: 1, nuevoSaldo: 99, tipoDeCuenta: 8, compartidoTipo: 9, chipNoRecalcular: true }]);
  assert.equal(vista(cero, '1.3').nuevoSaldo, 99); assert.equal(base(cero, '1.3').nuevoSaldo, 0);
  await restaurado.eliminarProgreso();
  assert.equal(Object.keys(restaurado.ajustesManualesChip).length, 0);
  console.log('OK CHIP: campos independientes, padres y cero editables, recálculo con base previa, movimientos y padres, persistencia, exportación manual y borrado.');
})().catch(error => { console.error(error); process.exitCode = 1; });
