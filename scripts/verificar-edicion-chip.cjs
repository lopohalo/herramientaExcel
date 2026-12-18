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
const entorno = { ...cargar('traslados-chip.ts'), ...cargar('costos-chip.ts'), ...normalizacion, Subject: require('rxjs').Subject, localStorage: {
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
  assert(c.puedeEditarDistribucion(vista(c, '1.1')), 'Permitir una cuenta hija del reporte CHIP');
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
  assert.equal(base(c, '1').nuevoSaldo, 300,  'Recalcular 1.2 usa 1.1=100, no el 777 manual');
  assert.equal(base(c, '1').debito, 0);
  assert.equal(vista(c, '1').nuevoSaldo, 350, 'Recalcular padres únicamente dentro del CHIP');
  assert.equal(c.baseRecalculoChip.find(f=>f.codigo==='1').debito,50);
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
  assert.equal(base(restaurado, '1').nuevoSaldo, 300);
  const volver = editar(restaurado, '1.1');
  assert.equal(volver.noRecalcular[0], true);
  volver.noRecalcular[0] = false; volver.cambiarModoChip(0);
  assert.equal(volver.saldosAnteriores[0], 100); assert.equal(volver.debitos[0], 0);
  assert.equal(volver.creditos[0], 0); assert.equal(volver.nuevosSaldos[0], 100);
  volver.creditos[0] = 10; volver.actualizarMovimientos(0); aplicar(restaurado, volver);
  assert.equal(vista(restaurado, '1.1').nuevoSaldo, 90);
  assert.equal(base(restaurado, '1').nuevoSaldo, 300);
  assert.equal(restaurado.ajustesManualesChip['1.1'], undefined);
  const fuera = editar(restaurado, '1.2', 'original');
  assert.equal(fuera.esChip, false, 'No ofrecer la nueva modalidad en otras vistas');
  // Las cuentas padre no se vuelven editables al aplicar filtros ni por API.
  const conHijos = crear();
  conHijos.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([{ codigo: '1.1.01', saldoAnterior: 100, debito: 0, credito: 0, nuevoSaldo: 100, tipoDeCuenta: 100, compartidoTipo: 0 }]);
  conHijos.modeloReporteChip = conHijos.tablaInicialGuardada.map(f => ({ codigo: f.codigo })); conHijos.generarReporteChip();
  assert.equal(conHijos.puedeEditarDistribucion(vista(conHijos, '1.1')), false);
  assert.equal(conHijos.puedeEditarDistribucion(vista(conHijos, '1')), false);
  assert.equal(conHijos.puedeEditarDistribucion(vista(conHijos, '1.1.01')), true);
  conHijos.datosTabla = [vista(conHijos, '1.1')];
  assert.equal(conHijos.puedeEditarDistribucion(conHijos.datosTabla[0]), false, 'El filtro no habilita al padre');
  const antesError = JSON.stringify(conHijos.tablaInicialGuardada);
  for (const chipNoRecalcular of [true, false]) {
    assert.throws(() => conHijos.aplicarEdicionChip([{ ...base(conHijos, '1.1'), chipNoRecalcular }]), /cuentas hijas/);
  }
  assert.equal(JSON.stringify(conHijos.tablaInicialGuardada), antesError, 'Rechazar sin modificar base');
  const credito = crear();
  credito.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([{ codigo: '1.2.80.42', saldoAnterior: -100, debito: 0, credito: 0, nuevoSaldo: -100, tipoSaldoAnterior: 'CR', tipoSaldoNuevo: 'CR', tipoDeCuenta: 0, compartidoTipo: -100 }]);
  credito.modeloReporteChip = credito.tablaInicialGuardada.map(f => ({ codigo: f.codigo })); credito.generarReporteChip();
  const cr = editar(credito, '1.2.80.42'); cr.debitos[0] = 5; cr.actualizarMovimientos(0); aplicar(credito, cr);
  assert.equal(vista(credito, '1.2.80.42').nuevoSaldo, -95, 'Conservar el signo CR al recalcular movimientos');
  assert.equal(vista(credito, '1.2.80').nuevoSaldo, -95);
  assert.equal(base(credito, '1.2.80.42').nuevoSaldo, -100);
  const cero = crear();
  cero.aplicarEdicionChip([{ ...base(cero, '1.3'), saldoAnterior: 2, debito: 5, credito: 1, nuevoSaldo: 99, tipoDeCuenta: 8, compartidoTipo: 9, chipNoRecalcular: true }]);
  assert.equal(vista(cero, '1.3').nuevoSaldo, 99); assert.equal(base(cero, '1.3').nuevoSaldo, 0);
  // Regresión: subcuentas ausentes del catálogo fijo deben aparecer en CHIP/XLSX.
  const faltantes = ['4.4.28.02', '4.8.02.33', '5.1.11.06', '5.1.11.50', '5.1.11.59', '5.3.68.90', '7.3.14.04', '7.3.20.05'];
  const completo = new Componente(); completo.mostrarReporteGenerado = () => {};
  assert(faltantes.every(codigo => !completo.modeloReporteChip.some(f => f.codigo.trim() === codigo)), 'Reproducir omisiones del catálogo original');
  completo.tablaInicialGuardada = normalizacion.normalizarFuenteBalance(faltantes.map((codigo, i) => ({
    codigo: codigo + '.01', nombre: 'Prueba ' + codigo, saldoAnterior: 100 + i,
    debito: 10, credito: 5, nuevoSaldo: 105 + i, tipoDeCuenta: 0, compartidoTipo: 105 + i,
  })));
  const fuenteAntesChip = JSON.stringify(completo.tablaInicialGuardada);
  completo.generarReporteChip();
  for (const codigo of faltantes) {
    assert(vista(completo, codigo), codigo + ' debe estar en pantalla');
    assert(completo.puedeEditarDistribucion(vista(completo, codigo)), codigo + ' es hija editable del nivel CHIP');
    assert(!vista(completo, codigo + '.01'), 'No exportar auxiliar de ocho dígitos ' + codigo);
  }
  assert.equal(JSON.stringify(completo.tablaInicialGuardada), fuenteAntesChip, 'No alterar fuente contable');
  completo.exportarLibroInstitucional();
  const libroCompleto = XLSX.read(XLSX.write(exportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const reporteCompleto = XLSX.utils.sheet_to_json(libroCompleto.Sheets.Reporte, { header: 1 });
  for (const codigo of faltantes) assert.equal(reporteCompleto.filter(f => f[0] === codigo).length, 1, codigo + ' aparece una sola vez en Reporte');
  const vistaAntesChip = JSON.stringify(completo.datosReporteActual);
  completo.generarReporteChip();
  assert.equal(JSON.stringify(completo.datosReporteActual), vistaAntesChip, 'Regenerar no duplica ni altera importes');
  console.log('OK: las ocho subcuentas omitidas aparecen en pantalla y en la hoja Reporte, sin auxiliares ni duplicados.');
  if (process.argv[2]) {
    const { leerBalanceOficialTxt } = cargar('importar-balance.ts');
    const { prepararDetalleHistorico, agruparDetalleHistorico } = cargar('balance-historico.ts');
    const real = new Componente(); real.mostrarReporteGenerado = () => {};
    const txt = new TextDecoder('windows-1252').decode(fs.readFileSync(process.argv[2]));
    real.tablaInicialGuardada = agruparDetalleHistorico(prepararDetalleHistorico(leerBalanceOficialTxt(txt), real.modeloDeDatosContabilidad), real.modeloDeDatosSistemaContaduria);
    real.tablaInicialGuardada = normalizacion.normalizarFuenteBalance(real.tablaInicialGuardada);
    const originalReal = JSON.stringify(real.tablaInicialGuardada);
    real.generarReporteChip(); real.exportarLibroInstitucional();
    const wbReal = XLSX.read(XLSX.write(exportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
    const filasReales = XLSX.utils.sheet_to_json(wbReal.Sheets.Reporte, { header: 1 });
    for (const codigo of faltantes) {
      assert(vista(real, codigo), codigo + ': presente desde TXT real');
      assert.equal(filasReales.filter(f => f[0] === codigo).length, 1, codigo + ': exportado una vez desde TXT real');
      assert.equal(vista(real, codigo).nuevoSaldo, real.tablaInicialGuardada.find(f => f.codigo === codigo).nuevoSaldo, codigo + ': conserva saldo');
    }
    assert.equal(JSON.stringify(real.tablaInicialGuardada), originalReal);
    console.log('OK TXT real: ocho cuentas conservadas en pantalla y descarga, con sus saldos y sin modificar la fuente.');
  }
  if(process.env.CHIP_REVISION_XLSX){
    const wb=XLSX.readFile(process.env.CHIP_REVISION_XLSX);
    const rows=XLSX.utils.sheet_to_json(wb.Sheets['Información original'],{header:1}).slice(5).filter(f=>/^[1-9](?:\.|$)/.test(String(f[0])));
    const real=new Componente();real.mostrarReporteGenerado=()=>{};
    real.tablaInicialGuardada=normalizacion.normalizarFuenteBalance(rows.map(f=>({codigo:String(f[0]),nombre:f[1],saldoAnterior:f[2],debito:f[3],credito:f[4],nuevoSaldo:f[5],tipoSaldoAnterior:f[6],tipoSaldoNuevo:f[7],tipoDeCuenta:f[8],compartidoTipo:f[9]})));
    real.destinosLocalesChip={'2.4.36.01.01':'','2.4.90.07.01':'','5.1.02.06.01':'','5.1.11.65.91':''};
    real.generarReporteChip();const antes=JSON.stringify(real.tablaInicialGuardada), prev=real.clonarDatos(real.datosReporteActual);
    const locales=entorno.cuentasLocalesChip(real.tablaInicialGuardada);
    for(const codigo of ['2.4.36.01.01','2.4.90.07.01','5.1.02.06.01','5.1.11.65.91'])assert(locales.some(f=>f.codigo===codigo),'Detectar local con movimientos aunque saldo final sea cero '+codigo);
    real.destinosLocalesChip={};
    real.generarReporteChip();
    assert.equal(Object.keys(real.destinosLocalesChip).length,0,'Generar CHIP no aplica sugerencias automáticamente');
    real.reasignarLocalesSeleccionadasChip([{origen:'2.4.36.01.01',destino:'2.4.36.15'}]);
    assert.equal(Object.keys(real.destinosLocalesChip).length,1,'Aplicar solamente la selección');
    assert.equal(vista(real,'2.4.90.90').debito,prev.find(f=>f.codigo==='2.4.90.90').debito,'No alterar local no seleccionada');
    const asignadas=JSON.stringify(real.destinosLocalesChip);
    assert.throws(()=>real.reasignarLocalesSeleccionadasChip([{origen:'2.4.90.07.01',destino:'2'}]),/cuenta hija/);
    assert.equal(JSON.stringify(real.destinosLocalesChip),asignadas,'Destino inválido no guarda cambios');
    real.reasignarLocalesSeleccionadasChip([{origen:'2.4.90.07.01',destino:'2.4.90.90'},{origen:'5.1.02.06.01',destino:'5.1.03.07'},{origen:'5.1.11.65.91',destino:'5.1.11.59'}]);
    assert.equal(Object.keys(real.destinosLocalesChip).length,4,'Aplicar selección múltiple');
    for(const [origen,destino] of Object.entries(real.destinosLocalesChip)){
      assert(vista(real,destino).observacionReasignacionChip.includes(origen+' → '+destino));
      const local=locales.find(f=>f.codigo===origen), previo=prev.find(f=>f.codigo===destino),actual=vista(real,destino);
      for(const campo of ['saldoAnterior','debito','credito','nuevoSaldo','tipoDeCuenta','compartidoTipo'])assert(Math.abs(actual[campo]-(previo[campo]+local[campo]))<.005, destino+' traslado '+campo);
    }
    for(const [origen,destino] of Object.entries(real.destinosLocalesChip)){
      assert(vista(real,destino).chipNoRecalcular,'Destino marcado sin recálculo');
      const partes=destino.split('.');
      for(let n=1;n<partes.length;n++){
        const codigo=partes.slice(0,n).join('.');
        for(const campo of ['saldoAnterior','debito','credito','nuevoSaldo','tipoDeCuenta','compartidoTipo'])assert.equal(vista(real,codigo)[campo],prev.find(f=>f.codigo===codigo)[campo],'NO recalcular padre '+codigo+' '+campo);
      }
      const local=locales.find(f=>f.codigo===origen);
      assert.equal(real.obtenerBaseCalculoChip().find(f=>f.codigo===origen).debito,local.debito,'Conservar local original almacenada');
    }
    const fireAnterior=entorno.Swal.fire;let panelLocales;
    entorno.Swal.fire=async opciones=>{panelLocales=opciones;return {isConfirmed:false};};
    await real.mostrarLocalesChip();
    assert(panelLocales.html.includes('SIN recalcular padres'));
    assert(panelLocales.html.includes('Aplicado sin recalcular → 2.4.36.15'));
    assert(panelLocales.html.includes('2.4.90.07.01'));
    assert.equal(panelLocales.confirmButtonText,'Reasignar seleccionadas');
    let validacion='';entorno.Swal.showValidationMessage=m=>validacion=m;
    entorno.document={getElementById:()=>({checked:false,value:'__elegir__'})};
    assert.equal(panelLocales.preConfirm(),false,'Exigir selección');assert(validacion.includes('Selecciona'));
    entorno.document={getElementById:id=>id==='local-chip-seleccion-0'?{checked:true}:id==='local-chip-destino-0'?{value:'__elegir__'}:{checked:false}};
    assert.equal(panelLocales.preConfirm(),false,'Exigir destino solo en filas seleccionadas');
    entorno.document={getElementById:id=>id==='local-chip-seleccion-0'?{checked:true}:id==='local-chip-destino-0'?{value:'1.1.05.02'}:{checked:false}};
    assert.equal(panelLocales.preConfirm().length,1,'Ignorar filas sin marcar');
    entorno.Swal.fire=fireAnterior;
    real.exportarLibroInstitucional();
    const salidaLocal=XLSX.utils.sheet_to_json(exportado.Sheets.Reporte,{header:1});
    const cabecera=salidaLocal.find(f=>f[0]==='Código');
    const destinoExportado=salidaLocal.find(f=>f[0]==='2.4.36.15');
    assert(destinoExportado[cabecera.indexOf('Observaciones de reasignación CHIP')].includes('Sin recalcular padres'));
    assert.equal(destinoExportado[cabecera.indexOf('Débito')],Math.round(vista(real,'2.4.36.15').debito),'Destino incluido en descarga');
    for(const codigo of ['2','5'])for(const campo of ['saldoAnterior','debito','credito','nuevoSaldo'])assert.equal(vista(real,codigo)[campo],prev.find(f=>f.codigo===codigo)[campo],'Totales de clase se conservan');
    assert.equal(JSON.stringify(real.tablaInicialGuardada),antes,'Original intacto en cuatro traslados');
    const unaVez=JSON.stringify(real.datosReporteActual);real.generarReporteChip();assert.equal(JSON.stringify(real.datosReporteActual),unaVez,'No duplicar al regenerar');
    real.guardarProgreso();const recuperado=new Componente();recuperado.restaurarProgreso();recuperado.generarReporteChip();assert.equal(JSON.stringify(recuperado.destinosLocalesChip),JSON.stringify(real.destinosLocalesChip));
    assert.equal(vista(recuperado,'2.4.36.15').debito,vista(real,'2.4.36.15').debito,'Recuperar destino y valores');
    const finalAntes={...vista(real,'2.4.36.15')};
    real.aplicarEdicionChip([{...finalAntes,debito:finalAntes.debito+1,credito:finalAntes.credito+1,chipNoRecalcular:true}]);
    assert.equal(vista(real,'2.4.36.15').debito,finalAntes.debito+1,'Manual y reasignación se muestran una sola vez');
    real.generarReporteChip();assert.equal(vista(real,'2.4.36.15').credito,finalAntes.credito+1);
    assert.equal(JSON.stringify(real.tablaInicialGuardada),antes,'Edición posterior sigue aislada del original');
    console.log('OK Excel contadora: cuatro locales detectadas y trasladadas, incluidos movimientos con saldo cero; totales intactos, sin duplicar y con persistencia.');
  }
  const originales = crear();
  originales.aplicarEdicionChip([{...vista(originales,'1.2'),saldoAnterior:200,debito:50,credito:0,nuevoSaldo:250,tipoDeCuenta:250,compartidoTipo:0}]);
  const nuevaFuente=originales.clonarDatos(originales.tablaInicialGuardada);
  for(const f of nuevaFuente.filter(f=>['1','1.1'].includes(f.codigo))){f.saldoAnterior+=10;f.nuevoSaldo+=10;f.tipoDeCuenta+=10;}
  originales.guardarFuenteOriginal(nuevaFuente);originales.generarReporteChip();
  assert.equal(vista(originales,'1.1').nuevoSaldo,110,'Original actualizado llega a CHIP');
  assert.equal(vista(originales,'1.2').nuevoSaldo,250,'Conservar ajuste exclusivo CHIP');
  assert.equal(base(originales,'1.2').nuevoSaldo,200,'CHIP no altera original');
  const ceros = crear();
  assert(!ceros.datosTabla.some(f => f.codigo === '1.3'), 'Ocultar fila CHIP con todos sus importes cero');
  assert(vista(ceros, '1.3'), 'Conservar cero en base completa para importaciones y futuras ediciones');
  ceros.exportarLibroInstitucional();
  assert(!XLSX.utils.sheet_to_json(exportado.Sheets.Reporte, { header: 1 }).some(f => f[0] === '1.3'), 'No exportar cuentas totalmente cero');
  ceros.tablaInicialGuardada = normalizacion.normalizarFuenteBalance([
    { codigo: '1.1', saldoAnterior: 0, debito: 50, credito: 50, nuevoSaldo: 0, tipoDeCuenta: 0, compartidoTipo: 0 },
    { codigo: '1.2', saldoAnterior: -5, debito: 0, credito: 0, nuevoSaldo: -5, tipoDeCuenta: 0, compartidoTipo: -5 },
    { codigo: '1.3', saldoAnterior: 0, debito: 0, credito: 0, nuevoSaldo: 0, tipoDeCuenta: 0, compartidoTipo: 0 },
  ]);
  ceros.generarReporteChip();
  assert(ceros.datosTabla.some(f => f.codigo === '1.1'), 'Saldo cero con movimientos sí aparece');
  assert(ceros.datosTabla.some(f => f.codigo === '1.2'), 'Importes negativos sí aparecen');
  ceros.miFuncion('todos');
  assert(!ceros.datosTabla.some(f => f.codigo === '1.3'), 'Quitar filtros no vuelve a mostrar cero');
  console.log('OK CHIP: ocultar ceros en pantalla y descarga, conservando movimientos, negativos y base de trabajo.');
  const redondeo = crear();
  const activos = { codigo: '1', saldoAnterior: 2649160148047, debito: 848893598826.29,
    credito: 780899055973.70, nuevoSaldo: 2717154690899.59,
    tipoDeCuenta: 158981734997, compartidoTipo: 2558172955902.59 };
  const activosAntes = JSON.stringify(activos);
  const pesos = redondeo.importesEnterosChip(activos);
  assert.equal(redondeo.valorVisibleCuenta(activos, 'nuevoSaldo'), 2717154690899, 'La tabla CHIP muestra el saldo calculado en pesos');
  redondeo.reporteActivo = 'original';
  assert.equal(redondeo.valorVisibleCuenta(activos, 'nuevoSaldo'), activos.nuevoSaldo, 'La tabla original conserva los centavos');
  redondeo.reporteActivo = 'chip';
  assert.equal(pesos.nuevoSaldo, 2717154690899, 'Un peso de la captura: saldo desde anterior + débito − crédito');
  assert.equal(pesos.tipoDeCuenta + pesos.compartidoTipo, pesos.nuevoSaldo, 'Distribución cuadra con el saldo en pesos');
  assert.equal(JSON.stringify(activos), activosAntes, 'No modificar los centavos de la base');
  const acreedora = redondeo.importesEnterosChip({ codigo: '2.4', saldoAnterior: 100.49, debito: 1.25, credito: .11, nuevoSaldo: 99.35, tipoDeCuenta: 40, compartidoTipo: 59.35 });
  assert.equal(acreedora.nuevoSaldo, 99, 'Naturaleza acreedora: anterior − débito + crédito');
  const contra = redondeo.importesEnterosChip({ codigo: '8.9', saldoAnterior: -10.5, debito: .5, credito: 0, nuevoSaldo: -10, tipoDeCuenta: 0, compartidoTipo: 0 });
  assert.equal(contra.nuevoSaldo, -10, 'Contrapartida con signo y mitades negativas');
  assert.equal(contra.tipoDeCuenta + contra.compartidoTipo, 0, 'Cuentas de orden sin distribución');
  const manualPesos = redondeo.importesEnterosChip({ ...activos, chipNoRecalcular: true, nuevoSaldo: 777.6 });
  assert.equal(manualPesos.nuevoSaldo, 778, 'No recalcular conserva el saldo manual independiente');
  if (process.argv[3]) {
    const libroEntrada = XLSX.readFile(process.argv[3]);
    const filasEntrada = XLSX.utils.sheet_to_json(libroEntrada.Sheets.Reporte, { header: 1 }).slice(5).filter(f => /^[1-9](?:\.|$)/.test(String(f[0])));
    const reales = new Componente(); reales.mostrarReporteGenerado = () => {};
    reales.reporteActivo = 'chip';
    reales.datosReporteActual = filasEntrada.map(f => ({ codigo: f[0], nombre: f[1], saldoAnterior: f[2], debito: f[3], credito: f[4], nuevoSaldo: f[5], tipoSaldoAnterior: f[6], tipoSaldoNuevo: f[7], tipoDeCuenta: f[8], compartidoTipo: f[9] }));
    const original = JSON.stringify(reales.datosReporteActual);
    reales.exportarLibroInstitucional();
    const salida = XLSX.read(XLSX.write(exportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
    for (const nombre of ['Reporte', 'Corriente', 'No corriente']) {
      const filas = XLSX.utils.sheet_to_json(salida.Sheets[nombre], { header: 1 }).slice(5);
      for (const f of filas) {
        const deudora = ['1', '5', '6', '7', '8'].includes(String(f[0]).split('.')[0]);
        assert.equal(f[5], f[2] + (deudora ? 1 : -1) * (f[3] - f[4]), nombre + ': operación exacta ' + f[0]);
        if (/^[12](?:\.|$)/.test(f[0])) assert.equal(f[8] + f[9], f[5], nombre + ': distribución exacta ' + f[0]);
      }
    }
    const filaUno = XLSX.utils.sheet_to_json(salida.Sheets.Reporte, { header: 1 }).find(f => f[0] === '1');
    assert.equal(filaUno[5], 2717154690899);
    const columnas = { saldoAnterior: 2, debito: 3, credito: 4, nuevoSaldo: 5, tipoSaldoNuevo: 7, tipoDeCuenta: 8, compartidoTipo: 9 };
    const filasReporte = XLSX.utils.sheet_to_json(salida.Sheets.Reporte, { header: 1 }).slice(5);
    for (const cuenta of reales.datosReporteActual) {
      const exportada = filasReporte.find(f => f[0] === cuenta.codigo);
      for (const [campo, columna] of Object.entries(columnas)) {
        assert.equal(reales.valorVisibleCuenta(cuenta, campo), exportada[columna], 'Pantalla coincide con Excel: ' + cuenta.codigo + ' ' + campo);
      }
    }

    assert.equal(JSON.stringify(reales.datosReporteActual), original);
    console.log('OK archivo 17/12: operaciones exactas en Reporte, Corriente y No corriente; activos 2.717.154.690.899.');
  }
  console.log('OK redondeo CHIP: saldo desde insumos enteros, signos, distribución, manuales y fuente intacta.');
  await restaurado.eliminarProgreso();
  assert.equal(Object.keys(restaurado.ajustesManualesChip).length, 0);
  console.log('OK CHIP: campos independientes, solo hijos editables (también cero), recálculo con base previa, movimientos y padres, persistencia, exportación manual y borrado.');
})().catch(error => { console.error(error); process.exitCode = 1; });
