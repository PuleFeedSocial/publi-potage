(function(){
  const $ = (id)=>document.getElementById(id);
  const q = (s,el=document)=>el.querySelector(s);
  const qa = (s,el=document)=>Array.from(el.querySelectorAll(s));
  const Schema = window.TemplateSchema;
  const Renderer = window.TemplateRenderer;
  const Logic = window.TemplateEditorLogic;

  const state = {
    template: null,
    history: null,
    selectedId: null,
    tool: 'select',
    zoom: 1,
    bgImage: null,
    bgWarn: '',
    warnings: [],
    snapOn: true,
    rows: { blancos:[{tipo:'B1',maple:4700,cajon:56400},{tipo:'B2',maple:4400,cajon:52800},{tipo:'B3',maple:3800,cajon:45600}], color:[{tipo:'C1',maple:4800,cajon:57600},{tipo:'C2',maple:4500,cajon:54000},{tipo:'C3',maple:3900,cajon:46800}] },
    branches: [{ubicacion:'Mar del Plata',direccion:'Av Presidente Alfonsin 1216',contacto:'11 0000-0000'}],
    extreme: false,
  };

  function api(path, opts){ return fetch(path, Object.assign({credentials:'same-origin', headers:{'Accept':'application/json'}}, opts)).then(async r=>{ const t=await r.text(); let b=null; try{b=t?JSON.parse(t):null;}catch{b=t;} if(!r.ok) throw Object.assign(new Error((b&&b.error)||('Error '+r.status)), {status:r.status, body:b}); return b; }); }

  function newTemplate(){
    return {
      schemaVersion:1, id:'nueva-plantilla', empresa:'Potage', producto:'huevos', nombre:'Nueva plantilla',
      background:{ url:'', w:940, h:788 }, output:{ w:2240, h:1880 }, fonts:[],
      blocks:[]
    };
  }

  function ensure(){
    if(!state.template) state.template = newTemplate();
    if(!state.history) state.history = Logic.createHistory(state.template);
  }

  function setTemplate(t, push){ ensure(); state.template = JSON.parse(JSON.stringify(t)); if(push!==false) state.history.set(state.template); renderAll(); }
  function getTpl(){ return state.template; }

  function selectBlock(id){ state.selectedId = id; renderOverlay(); renderInspector(); }
  function selectedBlock(){ return (getTpl().blocks||[]).find(b=>b.id===state.selectedId) || null; }

  function addBlock(type){
    const t = getTpl();
    const n = (t.blocks.length+1);
    let b;
    if(type==='text') b={id:'texto-'+n,type:'text',text:'Texto',x:0.1,y:0.1,maxWidth:0.3,style:{font:'Inter',weight:700,size:0.04,color:'#24180e',align:'left',fit:true,minSize:0.018,maxLines:2}};
    else if(type==='table') b={id:'tabla-'+n,type:'table',rows:3,defaultProducts:[],colX:[0.2,0.4,0.6],rowY:[0.5,0.6,0.7],columns:[{field:'egg.tipo',align:'center',format:'text'},{field:'egg.maple',align:'center',format:'money'},{field:'egg.cajon',align:'center',format:'money'}],style:{font:'Inter',weight:700,size:0.033,color:'#24180e',align:'center',fit:true,minSize:0.018},maxWidth:0.12,overrides:{},emptyRow:'dash'};
    else if(type==='branches') b={id:'sucursales-'+n,type:'branches',rect:{x:0.05,y:0.85,w:0.9,h:0.1},template:'{ubicacion} - {direccion} ? {contacto}',compactTemplate:'{ubicacion} ? {contacto}',compactAbove:3,gap:0.008,style:{font:'Inter',weight:600,size:0.024,color:'#6e3b20',align:'center',fit:true,minSize:0.013,lineHeight:1.2,maxLines:2}};
    else if(type==='image') b={id:'logo-'+n,type:'image',field:'logo',rect:{x:0.05,y:0.05,w:0.12,h:0.12},fit:'contain'};
    else return;
    t.blocks.push(b);
    state.selectedId=b.id;
    commit('Agregar bloque');
  }

  function deleteSelected(){
    const t=getTpl(); if(!state.selectedId) return;
    const i=t.blocks.findIndex(b=>b.id===state.selectedId); if(i<0) return;
    t.blocks.splice(i,1); state.selectedId=null; commit('Eliminar bloque');
  }

  function commit(){ state.history.set(state.template); renderAll(); }

  function undo(){ state.template = state.history.undo(); renderAll(); }
  function redo(){ state.template = state.history.redo(); renderAll(); }

  function setStatus(msg,err){ const el=$('tpl-status'); if(el){ el.textContent=msg||''; el.className='tpl-muted '+(err?'tpl-err':''); } }
  function setWarn(msg){ const el=$('tpl-bg-warn'); if(el){ el.textContent=msg||''; el.className='tpl-warn'; } }

  function bgUrl(){
    const t=getTpl();
    if(t && t._bgObjectUrl) return t._bgObjectUrl;
    if(t && t.id && String(t.id).match(/^\d+$/)) return `/api/plantillas/${t.id}/fondo`;
    const url = t && t.background && t.background.url;
    return url || '';
  }

  async function loadBg(){
    const url = bgUrl();
    if(!url){ state.bgImage=null; renderAll(); return; }
    try {
      const img = await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=()=>rej(new Error('No se pudo cargar el fondo.')); i.src=url; });
      state.bgImage=img;
      const t=getTpl();
      if(t.background){ t.background.w = img.naturalWidth; t.background.h = img.naturalHeight; }
      if(img.naturalWidth < 1500) setWarn(`Aviso: el fondo mide ${img.naturalWidth}px de ancho (< 1500px). Puede verse pixelado al exportar.`);
      else setWarn('');
      renderAll();
    } catch(e){ state.bgImage=null; setStatus(e.message,true); renderAll(); }
  }

  function renderAll(){ renderCanvas(); renderOverlay(); renderInspector(); renderJsonBox(); }

  function renderCanvas(){
    const c=$('tpl-canvas'); const wrap=$('tpl-canvas-wrap'); if(!c||!wrap) return;
    const t=getTpl(); const w=(t.background&&t.background.w)||940; const h=(t.background&&t.background.h)||788;
    c.width=w; c.height=h; c.style.width=w+'px'; c.style.height=h+'px';
    wrap.style.width=w+'px'; wrap.style.height=h+'px';
    const ctx=c.getContext('2d'); ctx.clearRect(0,0,w,h);
    if(state.bgImage) ctx.drawImage(state.bgImage,0,0,w,h);
    else { ctx.fillStyle='#f3f3f3'; ctx.fillRect(0,0,w,h); ctx.fillStyle='#999'; ctx.fillText('Sin fondo',20,30); }
    // preview render on top into separate preview canvas
    renderPreview();
  }

  async function renderPreview(){
    const p=$('tpl-preview'); if(!p) return;
    const t=getTpl(); if(!state.bgImage) { const ctx=p.getContext('2d'); p.width=(t.background&&t.background.w)||940; p.height=(t.background&&t.background.h)||788; ctx.clearRect(0,0,p.width,p.height); return; }
    try {
      const data = buildPreviewData();
      const r = await Renderer.render({ template: t, data, assets: { background: state.bgImage }, canvasFactory:(w,h)=>{ const c=document.createElement('canvas'); c.width=w; c.height=h; return c; } });
      p.width=r.canvas.width; p.height=r.canvas.height;
      p.getContext('2d').drawImage(r.canvas,0,0);
      state.warnings = r.warnings||[];
      renderWarnings();
      renderOverlay();
    } catch(e) { state.warnings=[{blockId:null, cell:null, reason:e.message}]; renderWarnings(); }
  }

  function buildPreviewData(){
    const extreme = state.extreme;
    const blancos = extreme ? [{tipo:'SUPER EXTRA GRANDE',maple:99999,cajon:999999},{tipo:'B2',maple:4400,cajon:52800},{tipo:'B3',maple:3800,cajon:45600}] : state.rows.blancos;
    const color = extreme ? [{tipo:'COLORADO XL',maple:99999,cajon:999999},{tipo:'C2',maple:4500,cajon:54000},{tipo:'C3',maple:3900,cajon:46800}] : state.rows.color;
    const branches = extreme ? [
      {ubicacion:'Sucursal con nombre larguisimo', direccion:'Av Presidente Alfonsin 1216 Piso 3 Local 4', contacto:'11 0000-0000 / 11 1111-1111'},
      {ubicacion:'Otra sede', direccion:'Calle 123456789', contacto:'11 2222-2222'},
      {ubicacion:'Tercera', direccion:'Direccion larga', contacto:'11 3333-3333'},
      {ubicacion:'Cuarta', direccion:'Direccion', contacto:'11 4444-4444'},
    ] : state.branches;
    return { tables: { 'huevos-blancos': blancos, 'huevos-colorados': color }, rows: blancos, branches };
  }

  function renderWarnings(){
    const el=$('tpl-warnings'); if(!el) return;
    const w = state.warnings||[];
    if(!w.length){ el.textContent='Sin warnings.'; el.className='tpl-muted'; return; }
    el.textContent = w.map(x=>`[${x.blockId||'general'}${x.cell?'/'+x.cell:''}] ${x.reason}`).join('\n');
    el.className='tpl-err';
  }


  function renderOverlay(){
    const ov=$('tpl-overlay'); const t=getTpl(); if(!ov||!t) return;
    ov.innerHTML='';
    const w=(t.background&&t.background.w)||940; const h=(t.background&&t.background.h)||788;
    ov.style.width=w+'px'; ov.style.height=h+'px';
    (t.blocks||[]).forEach(b=>{
      const box=document.createElement('div');
      box.className='tpl-box'+(state.selectedId===b.id?' selected':'') + (blockHasWarning(b.id)?' overflow':'');
      box.dataset.id=b.id;
      const r=blockRect(b,w,h);
      box.style.left=r.x+'px'; box.style.top=r.y+'px'; box.style.width=r.w+'px'; box.style.height=r.h+'px';
      const label=document.createElement('div'); label.className='label'; label.textContent=b.id+' ('+b.type+')';
      box.appendChild(label);
      const handle=document.createElement('div'); handle.className='handle'; handle.dataset.handle='se';
      box.appendChild(handle);
      box.addEventListener('pointerdown', onBoxPointerDown);
      handle.addEventListener('pointerdown', onHandlePointerDown);
      ov.appendChild(box);
    });
  }

  function blockHasWarning(id){ return (state.warnings||[]).some(w=>w.blockId===id); }

  function blockRect(b,w,h){
    if(b.type==='text'){
      const x=(b.x||0)*w; const y=(b.y||0)*h; const bw=(b.maxWidth||0.2)*w; const bh=((b.style&&b.style.size||0.04)*1.6)*h;
      let left=x; if((b.style&&b.style.align)==='center') left=x-bw/2; else if((b.style&&b.style.align)==='right') left=x-bw;
      return {x:left,y:y-bh/2,w:bw,h:bh};
    }
    if(b.type==='table'){
      const xs=b.colX||[0.2]; const ys=b.rowY||[0.5];
      const minX=Math.min.apply(null,xs); const maxX=Math.max.apply(null,xs);
      const minY=Math.min.apply(null,ys); const maxY=Math.max.apply(null,ys);
      const pad = (b.maxWidth||0.18)*w*0.6;
      return {x:minX*w-pad, y:minY*h-20, w:(maxX-minX)*w+pad*2, h:(maxY-minY)*h+40};
    }
    if((b.type==='branches'||b.type==='image') && b.rect){
      return {x:b.rect.x*w, y:b.rect.y*h, w:b.rect.w*w, h:b.rect.h*h};
    }
    return {x:10,y:10,w:100,h:30};
  }

  let drag=null;
  function onBoxPointerDown(e){
    if(e.target && e.target.dataset && e.target.dataset.handle) return;
    e.preventDefault(); e.stopPropagation();
    const id=e.currentTarget.dataset.id; selectBlock(id);
    const b=selectedBlock(); if(!b) return;
    drag={mode:'move',id:id,startX:e.clientX,startY:e.clientY,orig:JSON.parse(JSON.stringify(b))};
    e.currentTarget.setPointerCapture(e.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, {once:true});
  }
  function onHandlePointerDown(e){
    e.preventDefault(); e.stopPropagation();
    const box=e.currentTarget.parentElement; const id=box.dataset.id; selectBlock(id);
    const b=selectedBlock(); if(!b || !b.rect) return;
    drag={mode:'resize',id:id,handle:e.currentTarget.dataset.handle,startX:e.clientX,startY:e.clientY,orig:JSON.parse(JSON.stringify(b))};
    e.currentTarget.setPointerCapture(e.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, {once:true});
  }
  function onPointerMove(e){
    if(!drag) return;
    const t=getTpl(); const W=(t.background&&t.background.w)||940; const H=(t.background&&t.background.h)||788;
    const dx=(e.clientX-drag.startX)/W; const dy=(e.clientY-drag.startY)/H;
    const b=(t.blocks||[]).find(x=>x.id===drag.id); if(!b) return;
    const snapOn = state.snapOn && !e.altKey;
    const step = 0.005;
    if(drag.mode==='move'){
      const nb = Logic.moveBlock(drag.orig, snapOn?Logic.snap(dx,step):dx, snapOn?Logic.snap(dy,step):dy);
      Object.assign(b, nb);
    } else if(drag.mode==='resize' && drag.orig.rect){
      const nr = Logic.resizeRect(drag.orig.rect, drag.handle, snapOn?Logic.snap(dx,step):dx, snapOn?Logic.snap(dy,step):dy, 0.02, 0.02);
      b.rect = nr;
    }
    renderOverlay(); renderInspector();
  }
  function onPointerUp(){
    window.removeEventListener('pointermove', onPointerMove);
    if(drag){ drag=null; commit('Mover/Redimensionar'); }
  }

  function renderInspector(){
    const el=$('tpl-inspector'); if(!el) return;
    const b=selectedBlock();
    if(!b){ el.innerHTML='<div class="tpl-muted">Seleccion? un bloque.</div>'; return; }
    const rows=[];
    rows.push(field('ID', textInput('ins-id', b.id)));
    rows.push(field('Tipo', `<span>${esc(b.type)}</span>`));
    if(b.type==='text'){
      rows.push(field('Texto', textInput('ins-text', b.text||'')));
      rows.push(field('Campo', textInput('ins-field', b.field||'')));
      rows.push(field('X', numInput('ins-x', b.x, 0.001)));
      rows.push(field('Y', numInput('ins-y', b.y, 0.001)));
      rows.push(field('Ancho m?x', numInput('ins-maxw', b.maxWidth, 0.001)));
      rows.push(field('Alineaci?n', selectInput('ins-align', b.style&&b.style.align||'left',['left','center','right'])));
      rows.push(field('Tama?o', numInput('ins-size', b.style&&b.style.size||0.04, 0.001)));
      rows.push(field('Min tama?o', numInput('ins-minsize', b.style&&b.style.minSize||0.018, 0.001)));
      rows.push(field('Color', colorInput('ins-color', b.style&&b.style.color||'#24180e')));
    }
    if(b.type==='table'){
      rows.push(field('Filas', numInput('ins-rows', b.rows, 1)));
      rows.push(field('colX (coma)', textInput('ins-colx', (b.colX||[]).join(', '))));
      rows.push(field('rowY (coma)', textInput('ins-rowy', (b.rowY||[]).join(', '))));
      rows.push(field('Max ancho col', numInput('ins-maxw', b.maxWidth||0.18, 0.001)));
      rows.push(field('Tama?o', numInput('ins-size', b.style&&b.style.size||0.033, 0.001)));
      rows.push(field('Color', colorInput('ins-color', b.style&&b.style.color||'#24180e')));
      rows.push(field('Columnas (field|format|align por l?nea)', textareaInput('ins-cols', (b.columns||[]).map(c=>`${c.field}|${c.format||'text'}|${c.align||'center'}`).join('\n'))));
    }
    if(b.type==='branches' || b.type==='image'){
      const r=b.rect||{x:0,y:0,w:0.1,h:0.1};
      rows.push(field('X', numInput('ins-rx', r.x, 0.001)));
      rows.push(field('Y', numInput('ins-ry', r.y, 0.001)));
      rows.push(field('Ancho', numInput('ins-rw', r.w, 0.001)));
      rows.push(field('Alto', numInput('ins-rh', r.h, 0.001)));
    }
    if(b.type==='branches'){
      rows.push(field('Template', textareaInput('ins-tpl', b.template||'')));
      rows.push(field('Compacto', textareaInput('ins-ctpl', b.compactTemplate||'')));
      rows.push(field('Compactar >', numInput('ins-compactAbove', b.compactAbove||3,1)));
      rows.push(field('Tama?o', numInput('ins-size', b.style&&b.style.size||0.024, 0.001)));
      rows.push(field('Color', colorInput('ins-color', b.style&&b.style.color||'#6e3b20')));
    }
    if(b.type==='image'){
      rows.push(field('Campo/src', textInput('ins-field', b.field||b.src||'')));
    }
    rows.push('<div style="margin-top:8px"><button id="ins-apply" type="button">Aplicar</button> <button id="ins-delete" type="button">Eliminar bloque</button></div>');
    el.innerHTML = rows.join('');
    q('#ins-apply',el).onclick = applyInspector;
    q('#ins-delete',el).onclick = deleteSelected;
  }

  function field(label, control){ return `<div class="tpl-field"><label>${esc(label)}</label>${control}</div>`; }
  function textInput(id,val){ return `<input id="${id}" type="text" value="${escAttr(val)}">`; }
  function numInput(id,val,step){ return `<input id="${id}" type="number" step="${step}" value="${Number(val)||0}">`; }
  function colorInput(id,val){ return `<input id="${id}" type="color" value="${escAttr(val||'#000000')}">`; }
  function selectInput(id,val,opts){ return `<select id="${id}">${opts.map(o=>`<option value="${o}" ${o===val?'selected':''}>${o}</option>`).join('')}</select>`; }
  function textareaInput(id,val){ return `<textarea id="${id}" style="width:100%;min-height:60px">${esc(val)}</textarea>`; }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escAttr(s){ return esc(s).replace(/"/g,'&quot;'); }
  function num(id){ const el=$(id); return el?Number(el.value):0; }
  function val(id){ const el=$(id); return el?el.value:''; }

  function applyInspector(){
    const b=selectedBlock(); if(!b) return;
    const t=getTpl();
    const newId = val('ins-id').trim() || b.id;
    if(newId !== b.id && t.blocks.some(x=>x.id===newId)){ setStatus('Ya existe un bloque con ese ID.', true); return; }
    b.id=newId; state.selectedId=newId;
    if(b.type==='text'){
      b.text=val('ins-text'); b.field=val('ins-field').trim(); b.x=num('ins-x'); b.y=num('ins-y'); b.maxWidth=num('ins-maxw');
      b.style=b.style||{}; b.style.align=val('ins-align'); b.style.size=num('ins-size'); b.style.minSize=num('ins-minsize'); b.style.color=val('ins-color');
    }
    if(b.type==='table'){
      b.rows=Math.max(1,Math.round(num('ins-rows'))); b.maxWidth=num('ins-maxw');
      b.colX = val('ins-colx').split(',').map(s=>Number(s.trim())).filter(n=>Number.isFinite(n));
      b.rowY = val('ins-rowy').split(',').map(s=>Number(s.trim())).filter(n=>Number.isFinite(n));
      b.style=b.style||{}; b.style.size=num('ins-size'); b.style.color=val('ins-color');
      b.columns = val('ins-cols').split('\n').map(line=>line.trim()).filter(Boolean).map(line=>{ const [field,format,align]=line.split('|').map(s=> (s||'').trim()); return { field:field||'egg.tipo', format:format||'text', align:align||'center' }; });
    }
    if(b.type==='branches' || b.type==='image'){
      b.rect=b.rect||{x:0,y:0,w:0.1,h:0.1}; b.rect.x=num('ins-rx'); b.rect.y=num('ins-ry'); b.rect.w=num('ins-rw'); b.rect.h=num('ins-rh');
    }
    if(b.type==='branches'){
      b.template=val('ins-tpl'); b.compactTemplate=val('ins-ctpl'); b.compactAbove=Math.max(0,Math.round(num('ins-compactAbove')));
      b.style=b.style||{}; b.style.size=num('ins-size'); b.style.color=val('ins-color');
    }
    if(b.type==='image'){ const v=val('ins-field').trim(); if(v.startsWith('logo')||v==='logo') b.field=v; else b.src=v; }
    commit('Editar bloque');
  }

  function renderJsonBox(){
    const box=$('tpl-json'); if(!box) return;
    if(document.activeElement===box) return;
    box.value = JSON.stringify(getTpl(), null, 2);
  }

  function loadFromJsonBox(){
    const box=$('tpl-json'); if(!box) return;
    try { const t=JSON.parse(box.value); const v=Schema.validate(t); if(!v.ok){ setStatus('JSON inv?lido: '+v.errors.slice(0,3).map(e=>e.field+': '+e.message).join(' | '), true); return; } setTemplate(v.template,true); setStatus('Plantilla cargada desde JSON.'); }
    catch(e){ setStatus('JSON inv?lido: '+e.message, true); }
  }

  async function saveTemplate(){
    const t=getTpl();
    const v=Schema.validate(t); if(!v.ok){ setStatus('No se puede guardar: '+v.errors.slice(0,3).map(e=>e.field+': '+e.message).join(' | '), true); return; }
    try {
      const payload = { name: t.nombre||t.id, empresa: t.empresa, producto: t.producto, template: t };
      let res;
      if(String(t.id).match(/^\d+$/)) res = await api('/api/plantillas/'+t.id, { method:'PUT', headers:{'Content-Type':'application/json','Accept':'application/json'}, body: JSON.stringify(payload) });
      else res = await api('/api/plantillas', { method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'}, body: JSON.stringify(payload) });
      const saved = res.data || res;
      if(saved && saved.template){ saved.template.id = String(saved.id); setTemplate(saved.template, false); state.history.set(state.template); setStatus('Plantilla guardada.'); await refreshList(); }
    } catch(e){ setStatus(e.message||'No se pudo guardar.', true); }
  }

  async function uploadBg(file){
    const t=getTpl(); if(!String(t.id).match(/^\d+$/)){ setStatus('Guard? la plantilla antes de subir el fondo.', true); return; }
    try {
      const buf = await file.arrayBuffer();
      const res = await api('/api/plantillas/'+t.id+'/fondo', { method:'POST', headers:{'Content-Type': file.type || 'application/octet-stream','Accept':'application/json'}, body: buf });
      const saved = res.data || res;
      if(saved && saved.template){ saved.template.id = String(saved.id); state.template = saved.template; state.history.set(state.template); }
      setStatus('Fondo subido.');
      await loadBg();
    } catch(e){ setStatus(e.message||'No se pudo subir el fondo.', true); }
  }

  async function refreshList(){
    try {
      const res = await api('/api/plantillas');
      const list = (res && res.data) || [];
      const sel=$('tpl-list'); if(!sel) return;
      sel.innerHTML='<option value="">(nueva)</option>' + list.map(p=>`<option value="${p.id}">${esc(p.empresa)} / ${esc(p.producto)} / ${esc(p.name)} (#${p.id})</option>`).join('');
    } catch(e){ /* lista opcional */ }
  }

  async function loadSelected(){
    const sel=$('tpl-list'); if(!sel || !sel.value) { setTemplate(newTemplate(), true); return; }
    try {
      const res = await api('/api/plantillas/'+sel.value);
      const row = res.data || res;
      if(row && row.template){ row.template.id = String(row.id); setTemplate(row.template, true); await loadBg(); setStatus('Plantilla cargada.'); }
    } catch(e){ setStatus(e.message, true); }
  }

  function bind(){
    const addText=$('tpl-add-text'); if(addText) addText.onclick=()=>addBlock('text');
    const addTable=$('tpl-add-table'); if(addTable) addTable.onclick=()=>addBlock('table');
    const addBranches=$('tpl-add-branches'); if(addBranches) addBranches.onclick=()=>addBlock('branches');
    const addImage=$('tpl-add-image'); if(addImage) addImage.onclick=()=>addBlock('image');
    const del=$('tpl-delete'); if(del) del.onclick=deleteSelected;
    const undoBtn=$('tpl-undo'); if(undoBtn) undoBtn.onclick=undo;
    const redoBtn=$('tpl-redo'); if(redoBtn) redoBtn.onclick=redo;
    const save=$('tpl-save'); if(save) save.onclick=saveTemplate;
    const loadJson=$('tpl-load-json'); if(loadJson) loadJson.onclick=loadFromJsonBox;
    const copyJson=$('tpl-copy-json'); if(copyJson) copyJson.onclick=async()=>{ try{ await navigator.clipboard.writeText($('tpl-json').value); setStatus('JSON copiado.'); }catch{ $('tpl-json').select(); document.execCommand('copy'); setStatus('JSON copiado.'); } };
    const bgFile=$('tpl-bg-file'); if(bgFile) bgFile.onchange=(e)=>{ const f=e.target.files&&e.target.files[0]; if(f) uploadBg(f); };
    const list=$('tpl-list'); if(list) list.onchange=loadSelected;
    const refresh=$('tpl-refresh'); if(refresh) refresh.onclick=refreshList;
    const newBtn=$('tpl-new'); if(newBtn) newBtn.onclick=()=>{ setTemplate(newTemplate(), true); setStatus('Nueva plantilla.'); };
    const extreme=$('tpl-extreme'); if(extreme) extreme.onchange=(e)=>{ state.extreme=!!e.target.checked; renderPreview(); };
    const snap=$('tpl-snap'); if(snap) snap.onchange=(e)=>{ state.snapOn=!!e.target.checked; };

    window.addEventListener('keydown', (e)=>{
      if(e.target && (e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'||e.target.tagName==='SELECT'||e.target.isContentEditable)) return;
      if(e.key==='Delete' || e.key==='Backspace'){ if(state.selectedId){ e.preventDefault(); deleteSelected(); } }
      if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); if(e.shiftKey) redo(); else undo(); }
      if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); }
      const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if(arrows[e.key] && state.selectedId){ e.preventDefault(); const step=e.shiftKey?10:1; const t=getTpl(); const W=(t.background&&t.background.w)||940; const H=(t.background&&t.background.h)||788; const b=selectedBlock(); if(!b) return; const dx=arrows[e.key][0]*step/W; const dy=arrows[e.key][1]*step/H; Object.assign(b, Logic.moveBlock(b,dx,dy)); commit('Mover con teclado'); }
    });
  }

  async function init(){
    ensure(); bind(); renderAll(); await refreshList();
    setStatus('Listo. Guard? la plantilla antes de subir fondo.');
  }

  window.PlantillasEditor = { init };
})();
