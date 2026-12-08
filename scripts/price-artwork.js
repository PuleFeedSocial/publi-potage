(function(root){
 const CompanyTemplates=typeof module!=='undefined'&&module.exports?require('./company-templates'):root.CompanyTemplates;
 const regionData=typeof module!=='undefined'&&module.exports?require('./region-data'):root.RegionData;
 const normal=value=>String(value||'').trim().toUpperCase().replace(/\s+/g,'');
 const templates={amba:{name:'AMBA · Beige',image:'/img/precios/amba.jpg',defaults:['B1','B2','B3']},costa:{name:'Costa · Amarilla',image:'/img/precios/costa.jpg',defaults:['B1','B2','B3','C1','C2','C3']}};
 const companyKey=value=>CompanyTemplates?CompanyTemplates.normalize(value):normal(value);
 function candidates(data,id){return (data.huevos||[]).filter(r=>r.region_id===id&&normal(r.lista_id)==='GENERAL'&&r.categoria==='Estándar');}
 function branches(data,id,directory,empresa){
  const links=regionData.resolveBranchLinks(data,id,directory);
  if(!links.length)throw Error('Vinculá las sucursales de esta región desde Regiones → Modificar.');
  const key=companyKey(empresa);
  const result=links.map(({link,branch,ambiguous})=>{
   if(ambiguous||!branch)throw Error('Revisá la vinculación de '+link.nombre_local+' en Regiones: no coincide con una sucursal del catálogo.');
   return branch;
  }).filter(b=>b.activo!==false).filter(b=>!key||companyKey(b.empresa)===key);
  if(!result.length)throw Error(key?'Esta empresa no tiene sucursales activas en esta región.':'Esta región no tiene sucursales activas para publicar.');
  return result.sort((a,b)=>a.ubicacion.localeCompare(b.ubicacion,'es')).map(branch=>{
   const missingAddress=!String(branch.direccion||'').trim(),missingContact=!String(branch.contacto||'').trim();
   return {...branch,_incompleteDetails:missingAddress||missingContact,direccion:missingAddress?'Consultá por WhatsApp':branch.direccion,contacto:missingContact?'Consultá en sucursal':branch.contacto};
  });
 }
 function incompleteBranches(branches){
  return (branches||[]).filter(branch=>branch._incompleteDetails);
 }
 function companies(data,id,directory){
  const links=(data.locales||[]).filter(r=>r.region_id===id);
  const active=[];
  for(const link of links){
   const matches=directory.filter(b=>b.id===link.local_id);
   if(matches.length!==1||matches[0].activo===false)continue;
   active.push(matches[0]);
  }
  return CompanyTemplates?CompanyTemplates.companiesForBranches(active):[];
 }
 function rows(data,id,keys,{allowEmpty=false}={}){
  const region=(data.regiones||[]).find(r=>r.region_id===id);
  if(!region||region.activa!=='Sí')throw Error('Seleccioná una región activa.');
  if((data.regionProductos||[]).some(r=>r.region_id===id&&r.tipo==='huevos'&&r.activo!=='Sí'))throw Error('Los huevos están desactivados en esta región.');
  if(!keys.some(Boolean)||(!allowEmpty&&keys.some(k=>!k)))throw Error('Seleccioná '+(allowEmpty?'al menos un producto.':'un producto para cada fila.'));
  if(new Set(keys.filter(Boolean).map(normal)).size!==keys.filter(Boolean).length)throw Error('No repitas un producto en varias filas.');
  return keys.map(key=>{
   if(!key&&allowEmpty)return null;
   const matches=candidates(data,id).filter(r=>r.tipo_huevo===key);
   if(matches.length!==1)throw Error('Un producto seleccionado ya no está disponible.');
   const row=matches[0];
   if(![row.precio_maple,row.precio_cajon].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e10))throw Error('Faltan precios válidos en '+row.tipo_huevo+'. Completalos en Productos.');
   if(Math.abs(row.precio_cajon-row.precio_maple*12)>0.061)throw Error('Revisá los precios de '+row.tipo_huevo+': el cajón debe equivaler a 12 maples.');
   return row;
  });
 }
 const api={templates,candidates,rows,branches,companies,incompleteBranches,normal};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PriceArtwork=api;
 })(typeof globalThis!=='undefined'?globalThis:this);
