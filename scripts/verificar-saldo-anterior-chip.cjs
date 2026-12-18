// node scripts/verificar-saldo-anterior-chip.cjs informe-cgn.xls [balance-actual.txt]
const fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript'), assert = require('assert/strict');
const XLSX = require('xlsx-js-style');
const raiz = path.resolve(__dirname, '../src/app/component/prueba');
function cargar(nombre) {
  const c = { exports: {}, TextDecoder, require: r => r.startsWith('.') ? cargar(path.relative(raiz, path.resolve(raiz, path.dirname(nombre), r + '.ts'))) : require(r) };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(raiz, nombre), 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText, c);
  return c.exports;
}
const { leerSaldoAnteriorChip, prepararAjusteSaldoAnteriorChip } = cargar('importar-saldo-chip.ts');
const funciones = Object.assign({}, ...['traslados-chip.ts', 'costos-chip.ts', 'fuente-balance.ts', 'importar-saldo-chip.ts', 'balance-historico.ts', 'importar-balance.ts'].map(cargar));
const cerca = (a, b, texto) => assert(Math.abs(a - b) < .005, `${texto}: ${a} != ${b}`);
const fila = (codigo, importe) => ({ codigo, nombre: codigo, saldoAnterior: importe, debito: 0, credito: 0, nuevoSaldo: importe, tipoDeCuenta: 0, compartidoTipo: importe });
const registro = (codigo, importe) => ({ codigo, nombre: codigo, saldoFinal: importe });
const simple = [fila('1', 1000), fila('1.1', 400), fila('1.1.05', 400), fila('1.2', 600)];
const jerarquia = prepararAjusteSaldoAnteriorChip([registro('1', 1010), registro('1.1', 410), registro('1.1.05', 410)], simple);
assert.equal(jerarquia.ajustes.find(f => f.codigo === '1').saldoAnterior, 1010, 'El padre se calcula desde el cambio del hijo');
assert(jerarquia.revision.find(f => f.codigo === '1' && !f.propagada).motivo.includes('padre'));
const parcial = prepararAjusteSaldoAnteriorChip([registro('1.1', 410), registro('1.1.05', 410)], simple);
assert.equal(parcial.ajustes.find(f => f.codigo === '1').saldoAnterior, 1010, 'Propagar una sola vez ramas de un padre no incluido');
for (const [delta, alerta] of [[1000, false], [-1000, false], [1000.01, true], [-1000.01, true], [1, false]]) {
  assert.equal(prepararAjusteSaldoAnteriorChip([registro('1.1', 1000 + delta)], [fila('1.1', 1000)]).revision[0].revisar, alerta, `Umbral absoluto estricto ${delta}`);
}
const padreAcumulado = prepararAjusteSaldoAnteriorChip([registro('1.1.05', 1000), registro('1.2', 1200)], simple);
assert.equal(padreAcumulado.revision.find(f => f.codigo === '1').revisar, false, 'El padre no genera alerta aunque acumule más de 1000');
assert(padreAcumulado.revision.filter(f => !f.motivo && !f.propagada).every(f => !f.revisar), 'Dos diferencias hijas menores a 1000 no requieren revisión por la suma del padre');
const cr = prepararAjusteSaldoAnteriorChip([registro('1.2.80', -12220888)], [fila('1.2.80', -12220887)]).ajustes[0];
assert.equal(cr.nuevoSaldo, -12220888); assert.equal(cr.compartidoTipo, -12220888);
assert.equal(prepararAjusteSaldoAnteriorChip([registro('9.9', 1)], simple).revision[0].motivo.includes('No existe'), true);
assert.throws(() => leerSaldoAnteriorChip([[['CODIGO', 'SALDO FINAL(Pesos)'], ['1', null]]]), /inválido/);
assert.throws(() => leerSaldoAnteriorChip([[['CODIGO', 'SALDO FINAL(Pesos)'], ['1', 0], ['1', 1]]]), /repetida/);
// Las subcuentas de orden son terminales CHIP aunque una vista antigua tenga auxiliares.
const vistaOrden = [fila('9', 17890012410), fila('9.3', 17890012410), fila('9.3.90', 17890012410), fila('9.3.90.90', 17890012410), fila('9.3.90.90.01', 17890012410)];
const ajusteOrden = prepararAjusteSaldoAnteriorChip([registro('9.3.90.90', 17890012412)], vistaOrden);
for (const codigo of ['9', '9.3', '9.3.90', '9.3.90.90']) {
  assert.equal(ajusteOrden.ajustes.find(f => f.codigo === codigo).saldoAnterior, 17890012412, codigo + ': sumar los dos pesos una sola vez');
}
assert(!ajusteOrden.ajustes.some(f => f.codigo === '9.3.90.90.01'), 'No reemplazar auxiliares de ocho dígitos');
assert.equal(ajusteOrden.ajustes.find(f => f.codigo === '9.3.90.90').compartidoTipo, 0);
const revisionPadres = prepararAjusteSaldoAnteriorChip([registro('9.3', 17890012413), registro('9.3.90.90', 17890012412)], vistaOrden);
assert.equal(revisionPadres.diferenciasPadres.find(f => f.codigo === '9.3').diferencia, 1, 'Informar redondeos pendientes sin reemplazar padres');
const almacen = new Map(); let exportado, modo = 'cancelar', revisiones = 0;
const entorno = { ...funciones, XLSX, TextDecoder, Subject: require('rxjs').Subject, console: { log() {} },
  XLSXStyle: { ...XLSX, writeFile: libro => exportado = libro },
  localStorage: { get length() { return almacen.size; }, key: i => [...almacen.keys()][i], getItem: k => almacen.get(k) || null, setItem: (k, v) => almacen.set(k, v), removeItem: k => almacen.delete(k) },
  Swal: { showValidationMessage() {}, fire: async (opciones, detalle) => {
    if (typeof opciones === 'string' && opciones.startsWith('No se ajustó')) throw new Error(detalle);
    if (!opciones.preConfirm) return { isConfirmed: true };
    assert(opciones.html.includes('Saldo anterior propuesto'));
    const cuerpo = opciones.html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    assert(!cuerpo.includes('padre recalculado'), 'No incluir padres derivados en la tabla de revisión');
    const codigos = Array.from(cuerpo.matchAll(/<td>([1-9](?:\.\d+)*) /g), m => m[1]);
    for (const codigo of codigos) assert(!entorno.reporteParaValidar.some(f => String(f.codigo).startsWith(codigo + '.')), `Solo hijas en revisión: ${codigo}`);
    assert(!opciones.html.includes('Cuentas padre o sin coincidencia'));
    assert.equal(Number(opciones.html.match(/<strong>(\d+) cuentas hijas requieren revisión/)[1]), entorno.alertasEsperadas);
    if (modo === 'cancelar') return { isConfirmed: false };
    const casilla = { checked: false }; entorno.document = { getElementById: () => casilla };
    if (entorno.alertasEsperadas > 0) {
      assert.equal(opciones.preConfirm(), false, 'Exigir confirmación únicamente por diferencias grandes en hijas');
      casilla.checked = true;
    }
    assert.equal(opciones.preConfirm(), true);
    revisiones++; return { isConfirmed: true };
  } },
};
const src = ts.createSourceFile('prueba.component.ts', fs.readFileSync(path.join(raiz, 'prueba.component.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const clase = src.statements.find(ts.isClassDeclaration);
const miembros = clase.members.filter(n => !ts.isConstructorDeclaration(n) && !(ts.canHaveDecorators(n) && ts.getDecorators(n)?.length)).map(n => n.getText(src)).join('\n');
vm.runInNewContext(ts.transpile(`class Completo {${miembros}};globalThis.Completo=Completo;`, { target: 9 }), entorno);
(async () => {
  assert(process.argv[2], 'Indica el informe CGN de ejemplo.');
  const bytes = fs.readFileSync(process.argv[2]), libro = XLSX.read(bytes, { type: 'buffer' });
  const registros = leerSaldoAnteriorChip(libro.SheetNames.map(n => XLSX.utils.sheet_to_json(libro.Sheets[n], { header: 1, defval: null })));
  assert.equal(registros.length, 504);
  assert.equal(registros.find(f => f.codigo === '1').saldoFinal, 2649160148047);
  assert.equal(registros.find(f => f.codigo === '1.2.80').saldoFinal, -12220888);
  const c = new entorno.Completo(); c.mostrarReporteGenerado = () => {};
  if (process.argv[3]) {
    const contenido = new TextDecoder('windows-1252').decode(fs.readFileSync(process.argv[3]));
    c.datosTabla = funciones.prepararDetalleHistorico(funciones.leerBalanceOficialTxt(contenido), c.modeloDeDatosContabilidad);
    c.aplicarDistribucionAutomaticaInicial();
    c.tablaInicialGuardada = funciones.agruparDetalleHistorico(c.datosTabla, c.modeloDeDatosSistemaContaduria);
  } else {
    c.tablaInicialGuardada = funciones.normalizarFuenteBalance(registros.map(r => fila(r.codigo, r.saldoFinal + 2000)));
    c.modeloReporteChip = registros.map(r => ({ codigo: r.codigo }));
  }
  c.generarReporteChip();
  if (process.argv[3]) {
    const raiz7 = c.datosReporteActual.find(f => f.codigo === '7');
    cerca(raiz7.saldoAnterior, 0, 'Clase 7 inicial compensada');
    cerca(raiz7.nuevoSaldo, 0, 'Clase 7 final compensada');
    c.exportarLibroInstitucional();
    const tablaChip = XLSX.utils.sheet_to_json(exportado.Sheets.Reporte, { header: 1 });
    const descarga7 = tablaChip.find(f => f[0] === '7');
    cerca(descarga7[2], 0, 'Descarga CHIP clase 7 inicial');
    cerca(descarga7[5], 0, 'Descarga CHIP clase 7 final');
    cerca(c.datosReporteActual.find(f => f.codigo === '6').nuevoSaldo,
      c.tablaInicialGuardada.find(f => f.codigo === '7').nuevoSaldo, 'Clase 6 recibe costos solo en CHIP');
  }
  const fuenteAntes = JSON.stringify(c.tablaInicialGuardada), manualAntes = JSON.stringify(c.ajustesManualesChip);
  const proyeccion = prepararAjusteSaldoAnteriorChip(registros, c.datosReporteActual);
  entorno.reporteParaValidar = c.datosReporteActual;
  entorno.alertasEsperadas = proyeccion.revision.filter(f => !f.motivo && !f.propagada && f.revisar).length;
  assert(proyeccion.revision.filter(r => !r.motivo).length > 100);
  const evento = { target: { files: [{ name: path.basename(process.argv[2]), arrayBuffer: async () => Uint8Array.from(bytes).buffer }], value: 'archivo' } };
  await c.cargarSaldoAnteriorChip(evento);
  assert.equal(JSON.stringify(c.tablaInicialGuardada), fuenteAntes); assert.equal(JSON.stringify(c.ajustesManualesChip), manualAntes, 'Cancelar no aplica ajustes');
  modo = 'confirmar'; await c.cargarSaldoAnteriorChip(evento);
  assert.equal(revisiones, 1);
  assert.equal(JSON.stringify(c.tablaInicialGuardada), fuenteAntes, 'Recalcular únicamente CHIP conserva la base de todos los otros informes');
  for (const revision of proyeccion.revision.filter(f => !f.motivo)) {
    const mostrada = c.datosReporteActual.find(f => f.codigo === revision.codigo);
    cerca(mostrada.saldoAnterior, revision.reemplazo, 'Saldo anterior reemplazado ' + revision.codigo);
    cerca(mostrada.nuevoSaldo, revision.nuevoCalculado, 'Nuevo saldo recalculado solo en CHIP');
    assert.equal(mostrada.saldoAnteriorImportadoChip, true);
  }
  const raizAntes = c.datosReporteActual.find(f => f.codigo === '1');
  c.exportarLibroInstitucional();
  const reabierto = XLSX.read(XLSX.write(exportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const descargada = XLSX.utils.sheet_to_json(reabierto.Sheets.Reporte, { header: 1 }).find(f => f[0] === '1');
  cerca(descargada[2], proyeccion.ajustes.find(f => f.codigo === '1').saldoAnterior, 'Padre recalculado desde hijos en descarga CHIP');
  const anteriorSnapshot = JSON.stringify(c.datosReporteActual.map(f => [f.codigo, f.saldoAnterior, f.nuevoSaldo, f.tipoDeCuenta, f.compartidoTipo]));
  entorno.alertasEsperadas = prepararAjusteSaldoAnteriorChip(registros, c.datosReporteActual).revision.filter(f => !f.motivo && !f.propagada && f.revisar).length;
  await c.cargarSaldoAnteriorChip(evento);
  assert.equal(JSON.stringify(c.datosReporteActual.map(f => [f.codigo, f.saldoAnterior, f.nuevoSaldo, f.tipoDeCuenta, f.compartidoTipo])), anteriorSnapshot, 'Repetir el mismo archivo no vuelve a sumar las diferencias');
  const recuperado = new entorno.Completo(); recuperado.restaurarProgreso();
  assert.equal(recuperado.datosReporteActual.find(f => f.codigo === '1').saldoAnteriorImportadoChip, true);
  cerca(recuperado.datosReporteActual.find(f => f.codigo === '1').nuevoSaldo, raizAntes.nuevoSaldo, 'Recuperar el cálculo local tras recargar');
  assert.equal(JSON.stringify(recuperado.tablaInicialGuardada), fuenteAntes);
  // Los recálculos posteriores del CHIP usan el saldo inicial importado,
  // no regresan a la fuente global ni borran el ajuste del resto de padres.
  recuperado.mostrarReporteGenerado = () => {};
  const codigo12 = recuperado.datosReporteActual.find(f => f.codigo.startsWith('1.2.') && recuperado.puedeEditarDistribucion(f)).codigo;
  const calculo12 = recuperado.baseRecalculoChip.find(f => f.codigo === codigo12);
  const nuevo12 = Math.round((calculo12.nuevoSaldo + 1) * 100) / 100;
  recuperado.aplicarEdicionChip([{ ...calculo12, debito: calculo12.debito + 1, nuevoSaldo: nuevo12,
    tipoDeCuenta: calculo12.tipoDeCuenta, compartidoTipo: Math.round((nuevo12 - calculo12.tipoDeCuenta) * 100) / 100,
    chipNoRecalcular: false }]);
  cerca(recuperado.datosReporteActual.find(f => f.codigo === codigo12).saldoAnterior, registros.find(f => f.codigo === codigo12).saldoFinal, 'Conservar reemplazo al recalcular posteriormente');
  cerca(recuperado.datosReporteActual.find(f => f.codigo === codigo12).nuevoSaldo, nuevo12, 'Recalcular contra la base propia de CHIP');
  assert.equal(JSON.stringify(recuperado.tablaInicialGuardada), fuenteAntes, 'El recálculo posterior tampoco contamina otros informes');
  c.mostrarInformacionOriginal();
  assert.equal(JSON.stringify(c.tablaInicialGuardada), fuenteAntes);
  const saldoOriginal = c.datosReporteActual.find(f => f.codigo === '1').saldoAnterior;
  cerca(saldoOriginal, JSON.parse(fuenteAntes).find(f => f.codigo === '1').saldoAnterior, 'El original conserva su saldo anterior');
  const orden = new entorno.Completo(); orden.mostrarReporteGenerado = () => {};
  const registrosOrden = registros.filter(f => /^[89]\.\d\.\d{2}\.\d{2}$/.test(f.codigo));
  assert.equal(registros.find(f => f.codigo === '9.3.90.90').saldoFinal, 17890012412, 'Saldo del archivo proporcionado');
  orden.tablaInicialGuardada = funciones.normalizarFuenteBalance(registrosOrden.map(f => ({
    ...fila(f.codigo + '.01', f.saldoFinal - Math.sign(f.saldoFinal) * 2), tipoDeCuenta: 0, compartidoTipo: 0,
  })));
  const fuenteOrdenAntes = JSON.stringify(orden.tablaInicialGuardada);
  orden.generarReporteChip();
  assert(orden.datosReporteActual.every(f => f.codigo.replace(/\./g, '').length <= 6), 'CHIP no muestra ocho dígitos');
  entorno.reporteParaValidar = orden.datosReporteActual;
  entorno.alertasEsperadas = 0;
  await orden.cargarSaldoAnteriorChip(evento);
  assert.equal(orden.datosReporteActual.find(f => f.codigo === '9.3.90.90').saldoAnterior, 17890012412, 'Importación real: aumentar dos pesos');
  for (const f of registrosOrden) {
    cerca(orden.datosReporteActual.find(a => a.codigo === f.codigo).saldoAnterior, f.saldoFinal, 'Orden ' + f.codigo);
  }
  orden.exportarLibroInstitucional();
  const reporteOrden = XLSX.utils.sheet_to_json(exportado.Sheets.Reporte, { header: 1 });
  assert.equal(reporteOrden.find(f => f[0] === '9.3.90.90')[2], 17890012412, 'Los dos pesos están en el Excel');
  assert(!reporteOrden.some(f => typeof f[0] === 'string' && /^[89]\./.test(f[0]) && f[0].replace(/\./g, '').length > 6), 'No exportar auxiliares de orden');
  assert.equal(JSON.stringify(orden.tablaInicialGuardada), fuenteOrdenAntes);
  const ordenRestaurada = new entorno.Completo(); ordenRestaurada.restaurarProgreso();
  assert.equal(ordenRestaurada.datosReporteActual.find(f => f.codigo === '9.3.90.90').saldoAnterior, 17890012412, 'Conservar los dos pesos al restaurar');
  console.log('OK cuentas de orden: seis dígitos, ajuste de dos pesos, contrapartidas, descarga y persistencia sin cambiar fuente.');
  console.log(`OK: 504 códigos CGN, columna F, signos CR, revisión estricta >1000, padres sin duplicación, cancelación, idempotencia, persistencia, descarga y base contable intacta.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
