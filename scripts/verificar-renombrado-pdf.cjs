const fs=require('fs'),path=require('path'),vm=require('vm'),ts=require('typescript'),assert=require('assert/strict'),crypto=require('crypto'),os=require('os'),cp=require('child_process'),XLSX=require('xlsx');
const base=path.resolve(__dirname,'../src/app/component/pdf-renamer');
function cargar(n){const c={exports:{},File,Blob,TextEncoder,TextDecoder,DataView,Uint8Array,require:r=>r.startsWith('.')?cargar(path.relative(base,path.resolve(base,path.dirname(n),r+'.ts'))):require(r)};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(base,n),'utf8'),{compilerOptions:{module:1,target:9}}).outputText,c);return c.exports;}
const motor=cargar('renombrar-pdf.ts'),zip=cargar('zip-carpetas.ts');
const make=(ruta,contenido='%PDF-1.7\ncontenido binario\u0000\u00ff\n%%EOF')=>{const f=new File([Buffer.from(contenido,'latin1')],ruta.split('/').pop(),{lastModified:1700000000000});Object.defineProperty(f,'webkitRelativePath',{value:ruta});return {archivo:f,ruta};};
const opcion=(carpeta,sufijo='20',usarFecha=false,fecha='')=>({carpeta,sufijo,usarFecha,fecha});
(async()=>{
 const archivos=[make('Lote/Contrato A/pago1.pdf'),make('Lote/Contrato A/anexo.pdf'),make('Lote/Contrato B/0007_20250101_PAGO1.PDF'),make('Lote/Contrato B/soporte.txt','Texto sin cambios')];
 const reglas=[{origen:'pago1',destino:'0001_pago1'}];
 const opciones=[opcion('Lote/Contrato A'),opcion('Lote/Contrato B','21',true,'2026-11-10')];
 const antes=JSON.stringify(archivos.map(f=>[f.ruta,f.archivo.name,f.archivo.size]));
 const vista=motor.prepararRenombradoPdf(archivos,reglas,opciones);
 assert.equal(vista[0].salida,'Lote/Contrato A/0001_pago120.pdf');
 assert.equal(vista[1].salida,archivos[1].ruta);assert.equal(vista[1].estado,'Sin coincidencia');
 assert.equal(vista[2].salida,'Lote/Contrato B/0001_20261110_pago121.PDF');
 assert.equal(vista[3].salida,archivos[3].ruta);
 assert.equal(JSON.stringify(archivos.map(f=>[f.ruta,f.archivo.name,f.archivo.size])),antes,'No modificar originales');
 assert.equal(motor.prepararRenombradoPdf([make('A/pago10.pdf')],reglas,[opcion('A')])[0].estado,'Sin coincidencia','No confundir pago1 con pago10');
 assert.equal(motor.prepararRenombradoPdf([make('A/pago1.pdf')],[...reglas,{origen:'pago1',destino:'0002_otro'}],[opcion('A')])[0].estado,'Revisar','No elegir entre destinos ambiguos');
 const formularios=[{origen:'',destino:'1_FCO.76_Informe'},{origen:'',destino:'2_FCO.76_Otro_Informe'}];
 assert.equal(motor.prepararRenombradoPdf([make('A/FCO.76.pdf')],formularios,[opcion('A')])[0].estado,'Revisar','No elegir un formulario ambiguo');
 assert.equal(motor.prepararRenombradoPdf([make('A/FCO.7.pdf')],formularios,[opcion('A')])[0].estado,'Sin coincidencia','No confundir códigos por coincidencia parcial');
 const duplicados=motor.prepararRenombradoPdf([make('A/pago1.pdf'),make('A/0002_pago1.pdf')],reglas,[opcion('A')]);assert(duplicados.every(f=>f.estado==='Revisar'));
 assert.equal(motor.prepararRenombradoPdf([make('A/pago1.pdf')],reglas,[opcion('A','20',true,'2026-02-30')])[0].estado,'Revisar');
 assert.equal(motor.prepararRenombradoPdf([make('A/pago1.pdf')],reglas,[opcion('A','../20')])[0].estado,'Revisar');
 assert.throws(()=>motor.prepararRenombradoPdf([make('../A/pago1.pdf')],reglas,[opcion('A')]),/ruta/);
 assert.throws(()=>motor.prepararRenombradoPdf([], [{origen:'pago1',destino:'sin_numero'}],[]),/número/);
 const sinFecha=motor.prepararRenombradoPdf([make('A/pago1.pdf')],[{origen:'pago1',destino:'0001_20251101_pago1.pdf'}],[opcion('A','')]);assert.equal(sinFecha[0].salida,'A/0001_20251101_pago1.pdf');
 const carpetaAcento=make('Lote/Contrató ñ/pago1.pdf');
 const conAcentos=motor.prepararRenombradoPdf([carpetaAcento],reglas,[opcion('Lote/Contrató ñ')]);
 const entradas=[...vista,...conAcentos].map(f=>({ruta:f.salida,archivo:f.archivo}));
 const blob=await zip.crearZipCarpetas(entradas);const temp=fs.mkdtempSync(path.join(os.tmpdir(),'verificar-pdf-nombres-'));
 try{
  fs.writeFileSync(path.join(temp,'lote.zip'),Buffer.from(await blob.arrayBuffer()));
  const esperado={};for(const f of entradas)esperado[f.ruta]=crypto.createHash('sha256').update(Buffer.from(await f.archivo.arrayBuffer())).digest('hex');
  fs.writeFileSync(path.join(temp,'esperado.json'),JSON.stringify(esperado));
  cp.execFileSync('python3',['-c',`import zipfile,json,hashlib,sys\np=sys.argv[1]\nwith zipfile.ZipFile(p+'/lote.zip') as z:\n assert z.testzip() is None\n expected=json.load(open(p+'/esperado.json'))\n assert set(z.namelist())==set(expected)\n for n,h in expected.items(): assert hashlib.sha256(z.read(n)).hexdigest()==h\n`,temp]);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
 await assert.rejects(zip.crearZipCarpetas([entradas[0],entradas[0]]),/duplicadas/);
 // Métodos reales de la pantalla: Excel, configuraciones separadas y descarga.
 let descargado,clicks=0;const contexto={...motor,...zip,XLSX,File,Blob,Uint8Array,console,setTimeout:()=>0,
 URL:{createObjectURL:b=>{descargado=b;return 'blob:prueba';},revokeObjectURL(){}},
 document:{body:{appendChild(){}},createElement:()=>({click(){clicks++;},remove(){}})}};
 const src=ts.createSourceFile('c.ts',fs.readFileSync(path.join(base,'pdf-renamer.component.ts'),'utf8'),99,true),clase=src.statements.find(ts.isClassDeclaration);
 const miembros=clase.members.map(m=>m.getText(src)).join('\n');vm.runInNewContext(ts.transpile(`class C{${miembros}};globalThis.C=C;`,{target:9}),contexto);
 const c=new contexto.C();
 function excel(rows){const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet(rows),'Referencia');return new File([XLSX.write(b,{type:'buffer',bookType:'xlsx'})],'referencia.xlsx');}
 await c.cargarExcel({target:{files:[excel([['Nombre','Nombre documental'],['pago1','0001_pago1']])],value:'archivo'}});
 assert.equal(c.error,'');assert.equal(c.columnaDestino,1);assert.equal(c.columnaOrigen,0);
 c.agregarCarpetas({target:{files:archivos.map(f=>f.archivo),value:'carpeta'}});
 assert.equal(c.carpetas.length,2);for(const o of c.carpetas){o.sufijo='20';o.usarFecha=false;}
 c.actualizarVista();assert.equal(c.conflictos,0);assert.equal(c.renombrados,2);assert.equal(c.pendientes,1);
 await c.descargar();assert.equal(clicks,1);assert(descargado.size>0);
 c.carpetas[0].usarFecha=true;c.carpetas[0].fecha='';c.actualizarVista();await c.descargar();assert.equal(clicks,1,'Bloquear descarga si falta fecha');
 c.limpiar();assert.equal(c.archivos.length,0);
 await c.cargarExcel({target:{files:[excel([['Número','Nombre documental'],[1,'pago1']])],value:''}});
 c.agregarCarpetas({target:{files:[make('Contrato/pago1.pdf').archivo],value:''}});c.actualizarVista();
 assert.equal(c.vista[0].salida,'Contrato/0001_pago1.pdf','Número separado con cuatro posiciones');
 if(process.argv[2]){
  const ruta=process.argv[2],datos=fs.readFileSync(ruta),hash=crypto.createHash('sha256').update(datos).digest('hex');
  await c.cargarExcel({target:{files:[new File([datos],path.basename(ruta))],value:''}});
  assert.equal(c.error,'');assert.equal(c.columnas[c.columnaDestino],'Nombre documental');assert.equal(c.columnas[c.columnaOrigen],'Nombre');assert.equal(c.filas.length,121);assert(c.reconocerNombreIndex);
  const casos=[['202_FCO.55_Informe_Oportunidad','0001_FCO.55_Informe_Oportunidad'],['6_Anexo_Cotizacion','0006_Anexo_Cotizaciones'],['0006_Anexo_Cotizaciones','0006_Anexo_Cotizaciones'],['112_FCO.74_Acta_Pago_Final','0112_FCO.74_Acta_Pago_Final'],['202_Minuta_Adicion','0006_Minuta_Adicion']];
  for(const [nombre,esperado] of casos){
   c.limpiar();c.agregarCarpetas({target:{files:[make('Carpeta/'+nombre+'.pdf').archivo],value:''}});c.carpetas[0].sufijo='20';c.actualizarVista();assert.equal(c.error,'');assert.equal(c.vista[0].salida,'Carpeta/'+esperado+'20.pdf');assert.notEqual(c.vista[0].estado,'Revisar');
  }
  const abreviados=[['FCO.66','0107_FCO.66_Acta_Finalizacion'],['FCO.70','0110_FCO.70_Evaluacion_Proveedor'],['FCO.74','0112_FCO.74_Acta_Pago_Final'],['FCO.76','0093_FCO.76_Informe_Cumplimiento_Actividades'],['FCO.76 anexos','0094_FCO.76_Informe_Cumplimiento_Actividades_Anexos']];
  for(const [nombre,esperado] of abreviados){
   c.limpiar();c.agregarCarpetas({target:{files:[make('Carpeta/'+nombre+'.pdf').archivo],value:''}});Object.assign(c.carpetas[0],{sufijo:'20',usarFecha:true,fecha:'2026-11-10'});c.actualizarVista();
   assert.equal(c.vista[0].salida,'Carpeta/'+esperado.replace('_','_20261110_')+'20.pdf');assert.equal(c.conflictos,0);
  }
  assert(c.avisosCatalogo.some(v=>v.includes('Index 64')));assert.equal(crypto.createHash('sha256').update(fs.readFileSync(ruta)).digest('hex'),hash);
  console.log('OK Excel real: 121 registros, Nombre documental como destino, alias Nombre index, cuatro dígitos y advertencias del catálogo.');
 }
 console.log('OK: nombres, sufijos y fechas por carpeta, coincidencias exactas, ambigüedad, colisiones, Excel y descarga.');
 console.log('OK ZIP: rutas Unicode, PDF y archivos adicionales con SHA-256 idéntico al original; sin tocar el analizador.');
})().catch(e=>{console.error(e);process.exitCode=1});
