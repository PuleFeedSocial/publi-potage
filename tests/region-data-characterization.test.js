const {test}=require('node:test');
const assert=require('node:assert/strict');
const artwork=require('../scripts/price-artwork');
const {build}=require('../scripts/price-text');

test('caracterización: artwork ordena sucursales por ubicacion y conserva mensajes/fallbacks',()=>{
 const data={regiones:[{region_id:'A',activa:'Sí'}],locales:[{region_id:'A',local_id:'2',nombre_local:'Z'},{region_id:'A',local_id:'1',nombre_local:'A'}],huevos:[]};
 const directory=[
  {id:'2',empresa:'Potage SRL',ubicacion:'Zulu',direccion:'Dir Z',contacto:'222',activo:true},
  {id:'1',empresa:'Potage SRL',ubicacion:'Alpha',direccion:'',contacto:'',activo:true},
 ];
 const out=artwork.branches(data,'A',directory,'Potage SRL');
 assert.deepEqual(out.map(b=>b.ubicacion),['Alpha','Zulu']);
 assert.equal(out[0].direccion,'Consultá por WhatsApp');
 assert.equal(out[0].contacto,'Consultá en sucursal');
 assert.throws(()=>artwork.branches({regiones:[],locales:[],huevos:[]},'A',[]),/Vinculá las sucursales de esta región desde Regiones → Modificar\./);
});

test('caracterización: price-text ordena sucursales por ubicacion y conserva mensajes',()=>{
 const data={regiones:[{region_id:'R1',nombre_region:'AMBA',activa:'Sí'}],locales:[{region_id:'R1',local_id:'2',nombre_local:'Z'},{region_id:'R1',local_id:'1',nombre_local:'A'}],regionProductos:[],huevos:[{region_id:'R1',lista_id:'GENERAL',tipo_huevo:'B1',categoria:'Estándar',precio_maple:100,precio_cajon:1200}],carnes:[]};
 const directory=[{id:'2',ubicacion:'Zulu',direccion:'D2',horario:'H2',contacto:'2',activo:true},{id:'1',ubicacion:'Alpha',direccion:'D1',horario:'H1',contacto:'1',activo:true}];
 const {text}=build(data,directory,{region:'R1'});
 assert.ok(text.indexOf('Sede Alpha') < text.indexOf('Sede Zulu'));
 assert.throws(()=>build({...data,locales:[]},directory,{region:'R1'}),/La sucursal seleccionada no pertenece a esta región o no hay sucursales vinculadas\. Revisá Regiones\./);
});
