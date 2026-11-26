const fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript'), assert = require('assert/strict'), XLSX = require('xlsx');
const raiz = path.resolve(__dirname, '../src/app/component/prueba');
function cargar(nombre) {
 const contexto = {exports:{}, require:r=>r.startsWith('.')?cargar(r.slice(2)):require(r)};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(raiz,nombre+'.ts'),'utf8'),{compilerOptions:{module:1,target:9}}).outputText,contexto);
 return contexto.exports;
}
const {proyectarCostosChip}=cargar('costos-chip');
const campos=['saldoAnterior','debito','credito','nuevoSaldo'];
const fila=(codigo,a,d,c)=>({codigo,saldoAnterior:a,debito:d,credito:c,nuevoSaldo:a+d-c,tipoDeCuenta:0,compartidoTipo:a+d-c});
const origen=[fila('7.2.08.01',100,30,5),fila('7.2.08.02',200,20,10)];
const original=JSON.stringify(origen);
let r=proyectarCostosChip(origen); const buscar=(c)=>r.cuentas.find(f=>f.codigo===c);
assert.equal(buscar('7').nuevoSaldo,0);assert.equal(buscar('7.2.08.95').nuevoSaldo,-335);assert.equal(buscar('6').nuevoSaldo,335);
assert.equal(buscar('7').debito,65);assert.equal(buscar('7').credito,65);
assert.equal(JSON.stringify(origen),original);
assert.deepEqual(proyectarCostosChip(r.cuentas).cuentas,r.cuentas,'Sin duplicar traslados al regenerar');
let editadas=r.cuentas.map(f=>f.codigo==='7.2.08.01'?fila(f.codigo,100,40,5):f);
r=proyectarCostosChip(editadas);assert.equal(buscar('7').nuevoSaldo,0);assert.equal(buscar('6').nuevoSaldo,345);
const ceros = r.cuentas.map(f=>/^7\.2\.08\.0[12]$/.test(f.codigo)?fila(f.codigo,0,0,0):f);
const vacio = proyectarCostosChip(ceros);
assert.equal(vacio.cuentas.find(f=>f.codigo==='6').nuevoSaldo,0,'Eliminar traslado generado si costos quedan en cero');
assert(proyectarCostosChip([...origen,fila('6.3.05.08',999,0,0)]).avisos.length,'No pisar costos ya contabilizados diferentes');
if(process.argv[2]) {
 const libro=XLSX.readFile(process.argv[2]);
 const datos=XLSX.utils.sheet_to_json(libro.Sheets['PARA SUBIR'],{header:1}).slice(1)
 .filter(f=>/^[1-9](?:\.|$)/.test(String(f[0])))
 .map(f=>({...fila(String(f[0]).replace(/\.$/,''),Number(f[2])||0,Number(f[3])||0,Number(f[4])||0),nuevoSaldo:Number(f[5])||0,compartidoTipo:Number(f[7])||0}));
 r=proyectarCostosChip(datos);assert.equal(r.avisos.length,0,r.avisos.join('\n'));
 for(const f of datos.filter(f=>/^[67](?:\.|$)/.test(f.codigo))) {
  const p=buscar(f.codigo);for(const c of campos)assert(Math.abs(p[c]-f[c])<.02,`${f.codigo} ${c}: ${p[c]} != ${f[c]}`);
 }
 console.log('Referencia Excel: todos los saldos y movimientos de clases 6 y 7 coinciden.');
}
if(process.argv[3]) {
 const {leerBalanceOficialTxt}=cargar('importar-balance');
 const {prepararDetalleHistorico,agruparDetalleHistorico}=cargar('balance-historico');
 const fuente=agruparDetalleHistorico(prepararDetalleHistorico(leerBalanceOficialTxt(new TextDecoder('windows-1252').decode(fs.readFileSync(process.argv[3]))),[]),[]);
 const copia=JSON.stringify(fuente);
 r=proyectarCostosChip(fuente);assert.equal(r.avisos.length,0,r.avisos.join('\n'));
 assert.equal(buscar('7').nuevoSaldo,0);assert.equal(buscar('7').saldoAnterior,0);
 assert.equal(JSON.stringify(fuente),copia);
 const costos=fuente.find(f=>f.codigo==='7');
 for(const campo of campos)assert(Math.abs(buscar('6')[campo]-costos[campo])<.02,`Fuente real: clase 6 ${campo}`);
 assert.equal(JSON.stringify(proyectarCostosChip(r.cuentas).cuentas),JSON.stringify(r.cuentas));
 console.log('Balance TXT real: clase 7 compensada, clase 6 sin duplicados y fuente intacta.');
}
console.log('OK: traslado, padres, destino clase 6, edición, idempotencia, aislamiento y conflictos.');
