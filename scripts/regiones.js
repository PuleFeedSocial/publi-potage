const regionTypes={huevos:'Huevos',pollos:'Pollos',cerdos:'Cerdos',carnes:'Carnes'};
let regionsData=null,regionBranches=[],regionDirectoryError='',regionEditing=null,regionsBusy=false;
const re=id=>document.getElementById(id);
const regionCanEdit=()=>sessionRole()==='admin'||currentPermissions?.edit_productos===true;
const regionText=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function rn(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
function regionEnabled(id,type){return !regionsData.regionProductos.some(r=>r.region_id===id&&r.tipo===type&&r.activo!=='Sí');}
async function loadRegions(){
 if(regionsBusy)return;regionsBusy=true;re('regions-refresh').disabled=true;re('regions-add').disabled=true;re('regions-status').textContent='Cargando regiones…';
 try{
  const {status,body}=await apiFetch('/api/productos',{signal:AbortSignal.timeout(20000)});if(status!==200)throw Error(body.error||'No se pudieron cargar las regiones.');
  regionsData=body;renderRegions();re('regions-status').textContent=body.regiones.length+' regiones';
 }catch(error){regionsData=null;re('regions-rows').replaceChildren();re('regions-status').textContent=error.message;}
 finally{regionsBusy=false;re('regions-refresh').disabled=false;re('regions-add').disabled=!regionsData;}
}
function renderRegions(){
 const query=regionText(re('regions-search').value);
 const rows=regionsData.regiones.slice().sort((a,b)=>a.nombre_region.localeCompare(b.nombre_region,'es')).filter(region=>{
  const branches=regionsData.locales.filter(r=>r.region_id===region.region_id);
  return regionText(region.nombre_region+' '+branches.map(r=>r.nombre_local).join(' ')).includes(query);
 });
 const paginator=window._regionesPaginator||(window._regionesPaginator=createTablePaginator('regions-rows',{filterIds:['regions-search']}));
 paginator.render(rows,region=>{
  const branches=regionsData.locales.filter(r=>r.region_id===region.region_id);
  const tr=rn('tr');
  const types=Object.keys(regionTypes).filter(t=>regionEnabled(region.region_id,t)).map(t=>regionTypes[t]);
  for(const [label,value]of [['Región',region.nombre_region],['Estado',region.activa==='Sí'?'Activa':region.activa==='No'?'Inactiva':'Revisar estado'],['Sucursales',branches.map(r=>r.nombre_local).join(', ')||'Sin sucursales'],['Productos habilitados',types.join(', ')||'Ninguno']]){const td=rn('td',value);td.dataset.label=label;td.style.whiteSpace='normal';tr.append(td);}
  makeTableRowInteractive(tr,()=>openRegionDetail(region),'Ver detalle de la región '+(region.nombre_region||''));return tr;
 },'<tr><td colspan="4" class="text-center text-muted">No hay regiones que coincidan.</td></tr>');
}
function openRegionDetail(region){
 if(!region)return;
 const modalEl=re('regionDetailModal'),body=re('regionDetailBody'),footer=re('regionDetailFooter');
 if(!modalEl||!body||!footer)return;
 const branches=regionsData.locales.filter(r=>r.region_id===region.region_id).map(r=>r.nombre_local).filter(Boolean);
 const types=Object.keys(regionTypes).filter(t=>regionEnabled(region.region_id,t)).map(t=>regionTypes[t]);
 const estado=region.activa==='Sí'?'<span class="badge-estatus est-publicada">Activa</span>':region.activa==='No'?'<span class="badge-estatus est-eliminada">Inactiva</span>':'<span class="badge-estatus est-suprimida">Revisar estado</span>';
 const cell=(label,value)=>'<div class="col-12 col-md-6"><div class="text-muted small">'+label+'</div><div class="fw-medium text-break">'+value+'</div></div>';
 body.innerHTML='<div class="row g-3">'+cell('Región',escHtml(region.nombre_region||'—'))+cell('Estado',estado)+cell('Sucursales',escHtml(branches.join(', ')||'Sin sucursales'))+cell('Productos habilitados',escHtml(types.join(', ')||'Ninguno'))+'</div>';
 const canEdit=regionCanEdit();
 footer.innerHTML='<button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">Cerrar</button>'+
  '<a class="btn btn-sm btn-outline-primary" href="productos.html?region='+encodeURIComponent(region.region_id)+'"><i class="bi bi-tag me-1"></i>Ver precios</a>'+
  (canEdit?'<button type="button" class="btn btn-sm btn-action-primary" id="region-detail-edit"><i class="bi bi-pencil-fill me-1"></i>Modificar</button>'+
   '<button type="button" class="btn btn-sm btn-outline-danger" id="region-detail-delete"><i class="bi bi-trash3-fill me-1"></i>Eliminar</button>':'');
 const modal=bootstrap.Modal.getOrCreateInstance(modalEl);
 if(canEdit){
  footer.querySelector('#region-detail-edit').onclick=()=>{modal.hide();openRegion(region);};
  footer.querySelector('#region-detail-delete').onclick=()=>{modal.hide();deleteRegion(region);};
 }
 modal.show();
}
async function deleteRegion(region){
 if(!region||!regionCanEdit()||regionsBusy)return;
 if(!confirm('¿Eliminar esta región y desvincular sus sucursales? Las sucursales se conservarán. Si tiene productos, primero deberás retirarlos o desactivar la región.'))return;
 regionsBusy=true;
 let saved=false;
 try{
  const {status,body}=await apiFetch('/api/productos/region-config',{method:'DELETE',body:JSON.stringify({region_id:region.region_id,_configRevision:region._configRevision}),signal:AbortSignal.timeout(30000)});
  if(status!==200)throw Error(body.error||'No se pudo guardar.');
  saved=true;
 }catch(error){alert(error.name==='TimeoutError'||error instanceof TypeError?'No pudimos confirmar el guardado. Cerrá y actualizá antes de volver a intentar.':error.message);}
 finally{regionsBusy=false;}
 if(saved)await loadRegions();
}
function regionCheckbox(id,label,checked,isSwitch=false){
 const box=rn('div',undefined,'form-check '+(isSwitch?'form-switch ':'')+'my-3');const input=rn('input');input.type='checkbox';input.id=id;input.className='form-check-input';input.checked=checked;if(isSwitch)input.setAttribute('role','switch');
 const lab=rn('label',label,'form-check-label');lab.htmlFor=id;box.append(input,lab);return {box,input};
}
function filterRegionBranches(){
 const company=re('region-branch-company').value,zone=re('region-branch-zone').value;
 const query=regionText(re('region-branch-search').value).trim(),digits=query.replace(/\D/g,'');
 let visible=0,selected=0;
 const rows=Array.from(re('region-branches').children);
 for(const row of rows){
  const phoneMatch=digits.length>=3&&/^[\d\s+().-]+$/.test(query)&&row.dataset.phone.includes(digits);
  row.hidden=!!((company&&row.dataset.company!==company)||(zone&&row.dataset.zone!==zone)||(query&&!row.dataset.search.includes(query)&&!phoneMatch));
  if(!row.hidden)visible++;
  if(row.querySelector('input').checked)selected++;
 }
 re('region-branch-count').textContent=`${visible} de ${rows.length} sucursales · ${selected} seleccionadas`;
 re('region-branch-empty').hidden=visible>0;
}
function resetRegionBranchFilters(){
 for(const id of ['region-branch-company','region-branch-zone','region-branch-search'])re(id).value='';
 filterRegionBranches();
}
function populateRegionBranchFilter(id,values,placeholder){
 const select=re(id);select.replaceChildren(new Option(placeholder,''));
 const unique=new Map();
 for(const value of values){const label=String(value||'').trim();if(label)unique.set(regionText(label),label);}
 for(const [value,label]of [...unique].sort((a,b)=>a[1].localeCompare(b[1],'es')))select.add(new Option(label,value));
}
function openRegion(region=null){
 if(regionsBusy||!regionsData||!regionCanEdit())return;
 regionEditing=region;re('region-form').reset();re('region-error').textContent='';re('region-fields').disabled=false;
 re('region-form-title').textContent=region?'Modificar región':'Añadir región';re('region-name').value=region?.nombre_region||'';re('region-active').checked=region?region.activa==='Sí':true;re('region-image-template').checked=region?region.plantilla_imagen!=='No':true;re('region-delete').hidden=!region;
 const switches=re('region-switches');switches.replaceChildren();
 for(const [type,label]of Object.entries(regionTypes))switches.append(regionCheckbox('region-type-'+type,label,region?regionEnabled(region.region_id,type):true,true).box);
 const selected=regionsData.locales.filter(r=>r.region_id===region?.region_id),list=re('region-branches');list.replaceChildren();
 const choices=[...regionBranches];
 for(const old of selected)if(!choices.some(b=>b.id===old.local_id))choices.push({id:old.local_id,ubicacion:old.nombre_local,legacy:true});
 choices.sort((a,b)=>a.ubicacion.localeCompare(b.ubicacion,'es')).forEach((branch,index)=>{
  const owner=regionsData.locales.find(r=>r.local_id===branch.id&&r.region_id!==region?.region_id);
  const {box,input}=regionCheckbox('region-branch-'+index,'',selected.some(r=>r.local_id===branch.id));
  box.className='region-branch-row';input.dataset.branchId=branch.id;input.disabled=!!owner;
  const label=box.querySelector('label');label.append(rn('strong',branch.ubicacion||'Sucursal sin nombre'));
  for(const detail of [[branch.empresa,branch.zona].filter(Boolean).join(' · '),branch.direccion,branch.contacto])if(detail)label.append(rn('span',detail));
  if(branch.legacy)label.append(rn('span','Asociación anterior','region-branch-note'));
  if(owner)label.append(rn('span','Asignada a '+(regionsData.regiones.find(r=>r.region_id===owner.region_id)?.nombre_region||owner.region_id),'region-branch-note'));
  box.dataset.company=regionText(String(branch.empresa||'').trim());box.dataset.zone=regionText(String(branch.zona||'').trim());
  box.dataset.search=regionText([branch.ubicacion,branch.direccion,branch.contacto].filter(Boolean).join(' '));
  box.dataset.phone=String(branch.contacto||'').replace(/\D/g,'');input.onchange=filterRegionBranches;list.append(box);
 });
 populateRegionBranchFilter('region-branch-company',choices.map(b=>b.empresa),'Todas las empresas');
 populateRegionBranchFilter('region-branch-zone',choices.map(b=>b.zona),'Todas las zonas');
 resetRegionBranchFilters();
 re('region-branches-status').textContent=regionDirectoryError||'Cada sucursal puede pertenecer a una región. Desmarcarla no elimina la sucursal del sistema.';
 re('region-dialog').showModal();
}
async function saveRegionForm(remove=false){
 if(regionsBusy||!regionCanEdit())return;
 if(!remove&&!re('region-form').reportValidity())return;
 if(remove&&(!regionEditing||!confirm('¿Eliminar esta región y desvincular sus sucursales? Las sucursales se conservarán. Si tiene productos, primero deberás retirarlos o desactivar la región.')))return;
 const payload={region_id:regionEditing?.region_id||'REG-'+crypto.randomUUID().slice(0,8).toUpperCase(),_configRevision:regionEditing?._configRevision,nombre_region:re('region-name').value.trim(),activa:re('region-active').checked?'Sí':'No',plantilla_imagen:re('region-image-template').checked?'Sí':'No',tipos:Object.fromEntries(Object.keys(regionTypes).map(t=>[t,re('region-type-'+t).checked])),sucursales:Array.from(re('region-branches').querySelectorAll('input:checked')).map(el=>el.dataset.branchId)};
 regionsBusy=true;re('region-fields').disabled=true;re('region-error').textContent='Guardando…';
 try{
  const {status,body}=await apiFetch('/api/productos/region-config',{method:remove?'DELETE':regionEditing?'PUT':'POST',body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
  if(status!==200)throw Error(body.error||'No se pudo guardar.');
  re('region-dialog').close();regionsBusy=false;await loadRegions();
 }catch(error){re('region-error').textContent=error.name==='TimeoutError'||error instanceof TypeError?'No pudimos confirmar el guardado. Cerrá y actualizá antes de volver a intentar.':error.message;}
 finally{regionsBusy=false;re('region-fields').disabled=false;}
}
async function initRegionesPage(){
 const user=getCurrentSession();if(!user){location.href='/pages/login.html';return;}guardPage('view_productos');
 for(const id of ['display-user-name','nav-user-name'])re(id).textContent=user.name||'Cuenta';
 for(const id of ['display-avatar','nav-avatar'])re(id).textContent=(user.name||'?').slice(0,2).toUpperCase();
 re('display-user-role').textContent=user.role;for(const id of ['gestion-label','gestion-items'])re(id).hidden=sessionRole()!=='admin';
 re('regions-refresh').onclick=async()=>{if(typeof PageLoader!=='undefined')await PageLoader.track(async()=>{await loadRegionDirectory();await loadRegions();},'Actualizando regiones…');else{await loadRegionDirectory();await loadRegions();}};re('regions-search').oninput=()=>{if(regionsData)renderRegions();};re('regions-add').onclick=()=>openRegion();
 for(const id of ['region-branch-company','region-branch-zone'])re(id).onchange=filterRegionBranches;
 re('region-branch-search').oninput=filterRegionBranches;re('region-branch-clear').onclick=resetRegionBranchFilters;
 re('region-form').onsubmit=e=>{e.preventDefault();saveRegionForm();};re('region-delete').onclick=()=>saveRegionForm(true);re('region-cancel').onclick=()=>re('region-dialog').close();re('region-dialog').addEventListener('cancel',e=>{if(regionsBusy)e.preventDefault();});
 await loadMyPermissions();re('regions-add').hidden=!regionCanEdit();await loadRegionDirectory();await loadRegions();
}
document.addEventListener('DOMContentLoaded',()=>{
 const task=()=>initRegionesPage();
 if(typeof PageLoader!=='undefined')PageLoader.track(task,'Cargando regiones y sucursales…');else task().catch(()=>{});
});
async function loadRegionDirectory(){
 try{const {status,body}=await apiFetch('/api/productos/sucursales',{signal:AbortSignal.timeout(15000)});if(status!==200)throw Error();regionBranches=body.data||[];regionDirectoryError='';}
 catch{regionBranches=[];regionDirectoryError='No se pudo cargar el catálogo de sucursales. Se conservan las asociaciones actuales. Pulsá Actualizar para reintentar.';}
}
