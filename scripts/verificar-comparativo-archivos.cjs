// Ejecutar con: balance actual TXT, ciclo actual XLSX, balance base TXT, ciclo base XLSX.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const assert = require('assert/strict');
const XLSX = require('xlsx-js-style');
const raiz = path.resolve(__dirname, '../src/app/component/prueba');
function cargar(nombre) {
  const contexto = { exports: {}, TextDecoder, require: ruta => ruta.startsWith('.') ? cargar(path.relative(raiz, path.resolve(raiz, path.dirname(nombre), ruta + '.ts'))) : require(ruta) };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(raiz, nombre), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, contexto);
  return contexto.exports;
}
const modulos = ['importar-balance.ts', 'balance-historico.ts', 'saldos-ciclo.ts', 'fuente-balance.ts', 'cuentas-orden.ts', 'notas-financieras.ts', 'estados-institucionales.ts', 'modall/importe-pegado.ts'];
const funciones = Object.assign({}, ...modulos.map(cargar));
const { leerBalanceOficialTxt, prepararDetalleHistorico, leerSaldosCiclo, revisarSaldosCiclo, agruparDetalleHistorico, interpretarImportePegado } = funciones;
let libroExportado, mensajeValidacion = '', confirmaciones = 0;
const almacenamiento = new Map();
const leerCiclo = ruta => {
  const libro = XLSX.readFile(ruta);
  return leerSaldosCiclo(libro.SheetNames.map(nombre => XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header: 1, defval: null })));
};
const cerca = (a, b, texto) => assert(Math.abs(a - b) < .005, `${texto}: ${a} != ${b}`);
const entorno = {
  ...funciones, XLSX, TextDecoder, Subject: require('rxjs').Subject,
  XLSXStyle: { ...XLSX, writeFile: libro => { libroExportado = libro; } },
  localStorage: { getItem: k => almacenamiento.get(k) || null, setItem: (k, v) => almacenamiento.set(k, v), removeItem: k => almacenamiento.delete(k) },
  console: { log() {} }, setTimeout() {},
  Swal: { showValidationMessage: mensaje => { mensajeValidacion = mensaje; }, fire: async opciones => {
    if (!opciones.preConfirm) return { isConfirmed: true };
    const entradas = Array.from(opciones.html.matchAll(/data-corriente-base="(\d+)" value="([^"]*)"/g), m => ({
      value: m[2], dataset: { corrienteBase: m[1] },
      atributos: {}, focus() { this.enfocado = true; }, scrollIntoView() {},
      setAttribute(k, v) { this.atributos[k] = v; }, removeAttribute(k) { delete this.atributos[k]; },
    }));
    assert(entradas.length > 1000, 'Procesar todos los inputs del modal real');
    entorno.document = { querySelectorAll: () => entradas };
    assert.equal(opciones.preConfirm(), true, `Aceptar importes sin editarlos: ${mensajeValidacion}`);
    // Un dato inválido debe indicar y enfocar la cuenta, sin aceptar la descarga.
    const indice = 5;
    const anterior = entradas[indice].value;
    entradas[indice].value = 'importe inválido';
    assert.equal(opciones.preConfirm(), false);
    assert(mensajeValidacion.includes('cuenta 1.'), 'Identificar la cuenta, no un error genérico');
    assert.equal(entradas[indice].enfocado, true);
    assert.equal(entradas[indice].atributos['aria-invalid'], 'true');
    entradas[indice].value = anterior;
    assert.equal(opciones.preConfirm(), true);
    assert.equal(entradas[indice].atributos['aria-invalid'], undefined);
    confirmaciones++;
    return { isConfirmed: true };
  } },
};
const fuente = ts.createSourceFile('prueba.component.ts', fs.readFileSync(path.join(raiz, 'prueba.component.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const clase = fuente.statements.find(ts.isClassDeclaration);
const miembros = clase.members.filter(n => !ts.isConstructorDeclaration(n) && !(ts.canHaveDecorators(n) && ts.getDecorators(n)?.length)).map(n => n.getText(fuente)).join('\n');
vm.runInNewContext(ts.transpile(`class Completo {${miembros}}; globalThis.PruebaComponent = Completo;`, { target: ts.ScriptTarget.ES2022 }), entorno);
(async () => {
  const [balanceActual, cicloActual, balanceBase, cicloBase] = process.argv.slice(2);
  assert(cicloBase, 'Indica los cuatro archivos: balance actual, ciclo actual, balance base y ciclo base.');
  const actual = new entorno.PruebaComponent();
  actual.datosTabla = prepararDetalleHistorico(leerBalanceOficialTxt(new TextDecoder('windows-1252').decode(fs.readFileSync(balanceActual))), actual.modeloDeDatosContabilidad);
  actual.aplicarDistribucionAutomaticaInicial();
  const revisionActual = revisarSaldosCiclo(leerCiclo(cicloActual), actual.datosTabla);
  revisionActual.filter(f => !f.motivo).forEach(f => Object.assign(actual.datosTabla.find(c => c.codigo === f.codigo), { tipoDeCuenta: f.corriente, compartidoTipo: f.noCorriente, clasificacionPendiente: false }));
  actual.tablaInicialGuardada = agruparDetalleHistorico(actual.datosTabla, actual.modeloDeDatosSistemaContaduria);
  const fuenteAntes = JSON.stringify(actual.tablaInicialGuardada), almacenamientoAntes = JSON.stringify([...almacenamiento]);
  const registrosBase = leerCiclo(cicloBase);
  const gasto = registrosBase.find(f => f.rubro === '19050501');
  cerca(gasto.corriente, 2133420412.62, 'Normalizar el importe problemático del ciclo 2025');
  assert.equal(String(gasto.corriente), '2133420412.62');
  assert(registrosBase.every(f => interpretarImportePegado(String(f.corriente)) !== null));
  const archivo = ruta => ({ name: path.basename(ruta), arrayBuffer: async () => Uint8Array.from(fs.readFileSync(ruta)).buffer });
  await actual.generarComparativoDesdeOriginal(archivo(balanceBase), archivo(cicloBase), 'Septiembre 2026', 'Septiembre 2025');
  assert.equal(confirmaciones, 1, 'Confirmar el modal de revisión');
  assert(libroExportado, 'Generar el XLSX comparativo');
  assert.equal(JSON.stringify(actual.tablaInicialGuardada), fuenteAntes, 'Conservar el periodo actual');
  assert.equal(JSON.stringify([...almacenamiento]), almacenamientoAntes, 'El histórico no escribe en el progreso actual');
  const reabierto = XLSX.read(XLSX.write(libroExportado, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const filas = XLSX.utils.sheet_to_json(reabierto.Sheets['Detalle periodo base'], { header: 1 });
  const f = filas.find(f => f[0] === '1.9.05.05.01');
  cerca(f[6], 2133420412.62, 'Corriente del ciclo 2025 en el Excel descargado');
  cerca(f[6] + f[7], f[5], 'Corriente + no corriente conserva el saldo del periodo base');
  assert.equal(reabierto.SheetNames.filter(n => /^Nota /.test(n)).length, 30);
  console.log(`OK: cuatro archivos reales, ${filas.length - 1} cuentas históricas con padres, confirmación sin editar, error localizado, ciclo redondeado a centavos y XLSX comparativo con 30 notas.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
