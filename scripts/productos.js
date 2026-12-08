const productFields = {
  huevos: [['region_id', 'Región'], ['lista_id', 'Lista'], ['tipo_huevo', 'Tipo de huevo'], ['categoria', 'Categoría', ['Estándar', 'Especial']], ['presentacion_maple', 'Presentación del maple'], ['unidades_maple', 'Unidades por maple', 'number'], ['precio_docena', 'Docena', 'number'], ['precio_maple', 'Maple', 'number'], ['precio_medio_cajon', 'Medio cajón', 'number'], ['precio_cajon', 'Cajón', 'number'], ['precio_pallet', 'Pallet (25 cajones)', 'number'], ['cambio_por_docena', 'Cambio por docena', 'number']],
  carnes: [['region_id', 'Región'], ['producto_id', 'Código del producto'], ['categoria', 'Categoría', ['Pollos', 'Cerdos', 'Carnes']], ['producto', 'Producto'], ['presentacion', 'Presentación'], ['precio', 'Precio', 'number']],
};
const productKeys = { huevos: ['region_id', 'lista_id', 'tipo_huevo'], carnes: ['region_id', 'producto_id'] };
let productsData = null, productsBusy = false, productEdit = null;
let productBranches = [], branchCatalogError = '', requestedBranch = new URLSearchParams(location.search).get('sucursal');
let activeProductTypeFilter = 'all';
const PRODUCT_TYPE_LABELS = { huevos: 'Huevos', pollos: 'Pollos', cerdos: 'Cerdos', carnes: 'Carnes' };
const PRODUCT_TYPE_ORDER = ['huevos', 'pollos', 'cerdos', 'carnes'];
const pe = id => document.getElementById(id);
const canEditProducts = () => sessionRole() === 'admin' || currentPermissions?.edit_productos === true;
function productNode(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
function productButton(text, fn, cls = 'btn btn-sm btn-outline-secondary') { const b = productNode('button', text, cls); b.type = 'button'; b.onclick = fn; return b; }
function productStatus(text, error = false) { pe('products-status').textContent = text; pe('products-status').className = 'products-status' + (error ? ' is-error' : ''); }
function productMoney(value) { return value === '' || value == null ? 'Sin cargar' : typeof value === 'number' ? value.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' }) : 'Revisar en hoja'; }
const productText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
function getRegionProductConfig(regionId) {
  if (!productsData?.regionProductos) return {};
  const map = {};
  for (const cfg of productsData.regionProductos) { if (cfg.region_id === regionId) map[cfg.tipo] = cfg.activo === 'Sí'; }
  return map;
}
function isProductTypeEnabled(regionId, type) {
  const cfg = getRegionProductConfig(regionId);
  if (Object.keys(cfg).length === 0) return true;
  return cfg[type] !== false;
}
function renderProductTypeFilters(regionId) {
  const container = pe('product-type-filters');
  if (!container) return;
  container.replaceChildren();
  const types = PRODUCT_TYPE_ORDER;
  const enabled = types.filter(t => isProductTypeEnabled(regionId, t));
  if (enabled.length <= 1) { container.style.display = 'none'; activeProductTypeFilter = 'all'; return; }
  if (activeProductTypeFilter !== 'all' && !enabled.includes(activeProductTypeFilter)) activeProductTypeFilter = 'all';
  container.style.display = 'flex';
  const makeBtn = (key, label) => {
    const btn = productNode('button', label, 'product-filter-tab' + (activeProductTypeFilter === key ? ' is-active' : ''));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(activeProductTypeFilter === key)); btn.onclick = () => { activeProductTypeFilter = key; renderProductTypeFilters(regionId); renderProductRegion(); };
    return btn;
  };
  container.append(makeBtn('all', 'Todos'));
  for (const t of enabled) container.append(makeBtn(t, PRODUCT_TYPE_LABELS[t]));
}
function productCategoryType(value) {
  const category = productText(value).trim();
  if (/pollo/.test(category)) return 'pollos';
  if (/cerdo|porcino/.test(category)) return 'cerdos';
  return 'carnes';
}
function filterProductRows(rows, region, search, order) {
  const query = productText(search).trim();
  return rows.filter(r => r.region_id === region && productText(r.tipo_huevo || r.producto).includes(query))
    .sort((a,b) => (order === 'desc' ? -1 : 1) * String(a.tipo_huevo || a.producto).localeCompare(String(b.tipo_huevo || b.producto), 'es', {numeric:true,sensitivity:'base'}));
}
async function loadProducts() {
  if (productsBusy) return; productsBusy = true; pe('products-refresh').disabled = true; productStatus('Cargando productos…');
  try {
    const { status, body } = await apiFetch('/api/productos', { signal: AbortSignal.timeout(20000) });
    if (status !== 200) throw new Error(body.error || 'No pudimos cargar los productos.');
    productsData = body; renderProducts(); productStatus('Datos actualizados desde Google Sheets.');
  } catch (e) { productsData = null; pe('product-tables').replaceChildren(); pe('product-locals').replaceChildren(); pe('product-controls').hidden = true; pe('product-new').disabled = true; productStatus(e.name === 'TimeoutError' ? 'La hoja tardó en responder. Volvé a intentar.' : e.message, true); }
  finally { productsBusy = false; pe('products-refresh').disabled = false; }
}
async function loadProductBranches() {
  try {
    const { status, body } = await apiFetch('/api/productos/sucursales', { signal: AbortSignal.timeout(15000) });
    if (status !== 200) throw Error();
    productBranches = body.data || []; branchCatalogError = '';
    // La información de sucursales mejora las etiquetas y los generadores, pero
    // no debe retrasar ni impedir que se vean los precios por región.
    if (productsData) { rebuildProductLocals(); renderProductRegion(); }
  } catch {
    branchCatalogError = 'No pudimos cargar Sucursales. Actualizá la página para reintentar. Los precios siguen disponibles.';
  }
}
function renderProducts() {
  const select = pe('product-region'), previous = select.value || new URLSearchParams(location.search).get('region');
  const regions = (productsData.regiones || []).filter(r => canEditProducts() || r.activa === 'Sí');
  select.replaceChildren(...regions.map(r => { const o = productNode('option', r.nombre_region + (r.activa === 'No' ? ' · Inactiva' : r.activa === 'Revisar' ? ' · Revisar estado' : '')); o.value = r.region_id; return o; }));
  if (regions.some(r => r.region_id === previous)) select.value = previous; else if (new URLSearchParams(location.search).has('region')) select.selectedIndex = -1;
  const linked = (productsData.locales || []).find(r => r.local_id === requestedBranch);
  if (linked && regions.some(r => r.region_id === linked.region_id)) select.value = linked.region_id;
  select.disabled = !regions.length; pe('product-controls').hidden = false;


  pe('product-new').disabled = !regions.length;
  rebuildProductLocals();
  if (linked && linked.region_id === select.value) pe('product-local').value = linked.local_id;
  activeProductTypeFilter = 'all';
  renderProductTypeFilters(select.value);
  renderProductRegion();
}
function rebuildProductLocals() {
  const select = pe('product-local'), previous = select.value;
  select.replaceChildren(new Option('Todas las sucursales', ''));
  const locals = (productsData.locales || []).filter(r => r.region_id === pe('product-region').value).sort((a, b) => a.nombre_local.localeCompare(b.nombre_local, 'es'));
  for (const local of locals) { const branch = productBranches.find(b => b.id === local.local_id); select.append(new Option(branch ? `${branch.ubicacion} · ${branch.empresa} · ${branch.direccion}` : local.nombre_local + ' (sin vincular)', local.local_id)); }
  if (locals.some(r => r.local_id === previous)) select.value = previous;
  select.disabled = !locals.length;
}
function renderProductRegion() {
  if (!productsData) return;
  const id = pe('product-region').value, region = (productsData.regiones || []).find(r => r.region_id === id);
  pe('region-title').textContent = region?.nombre_region || 'Sin regiones disponibles';
  const localsEl = pe('product-locals'); localsEl.replaceChildren();
  const regionLocals = (productsData.locales || []).filter(r => r.region_id === id);
  const selectedLocal = regionLocals.find(r => r.local_id === pe('product-local').value);
  const branch = productBranches.find(b => b.id === selectedLocal?.local_id);
  localsEl.textContent = selectedLocal ? `${branch ? [branch.ubicacion, branch.empresa, branch.direccion, branch.contacto].filter(Boolean).join(' · ') : selectedLocal.nombre_local} · Precios de la región ${region?.nombre_region || ''}` : regionLocals.length ? `Sucursales incluidas: ${regionLocals.map(r => r.nombre_local).join(', ')}` : 'No hay sucursales incluidas todavía.';
  const root = pe('product-tables'); root.replaceChildren(); if (!region) return;
  if (requestedBranch && !regionLocals.some(r => r.local_id === requestedBranch)) {
    pe('region-title').textContent = 'Sucursal sin región de precios disponible'; localsEl.textContent = 'Vinculá esta sucursal a una región activa desde Gestionar, o elegí una región para consultar su catálogo.'; pe('product-results').textContent = ''; root.append(productNode('p', 'No se muestran precios de otra sucursal.', 'product-empty')); return;
  }
  const search = pe('product-search').value, order = pe('product-order').value;
  const query = productText(search).trim();
  let totalCount = 0;
  if (isProductTypeEnabled(id, 'huevos') && (activeProductTypeFilter === 'all' || activeProductTypeFilter === 'huevos')) {
    const eggs = (productsData.huevos || []).filter(r => r.region_id === id && String(r.lista_id).trim().toUpperCase() === 'GENERAL' && productText(r.tipo_huevo).includes(query)).sort((a, b) => (order === 'desc' ? -1 : 1) * String(a.tipo_huevo).localeCompare(String(b.tipo_huevo), 'es', { numeric: true, sensitivity: 'base' }));
    totalCount += eggs.length;
    for (const special of [false, true]) {
      const rows = eggs.filter(r => (r.categoria === 'Especial') === special); if (!rows.length) continue;
      const cols = [['tipo_huevo', 'Tipo'], ['presentacion_maple', 'Presentación']];
      if (!special) cols.push(['precio_docena', 'Docena']); cols.push(['precio_maple', 'Maple'], ['precio_cajon', 'Cajón']); if(!special)cols.push(['precio_pallet','Pallet (25 cajones)']);
      root.append(productTable(`Huevos${special ? ' especiales' : ''}`, rows, cols, 'huevos'));
    }
  }
  const meatTypes = PRODUCT_TYPE_ORDER.filter(t => t !== 'huevos');
  const meatsAll = (productsData.carnes || []).filter(r => r.region_id === id && productText(r.producto).includes(query)).sort((a, b) => (order === 'desc' ? -1 : 1) * String(a.producto).localeCompare(String(b.producto), 'es', { numeric: true, sensitivity: 'base' }));
  for (const type of meatTypes) {
    if (!isProductTypeEnabled(id, type)) continue;
    if (activeProductTypeFilter !== 'all' && activeProductTypeFilter !== type) continue;
    const rows = type === 'pollos' ? ChickenCatalog.rows(productsData,id).filter(r=>productText(r.producto).includes(query)).sort((a,b)=>(order==='desc'?-1:1)*a.producto.localeCompare(b.producto,'es',{numeric:true})) : meatsAll.filter(r => productCategoryType(r.categoria) === type);
    if (!rows.length) continue;
    totalCount += rows.length;
    root.append(productTable(PRODUCT_TYPE_LABELS[type], rows, [['producto', 'Producto'], ['presentacion', 'Presentación'], ['precio', 'Precio']], 'carnes'));
  }
  if (!root.children.length) root.append(productNode('p', search ? 'No hay productos que coincidan con la búsqueda.' : 'Esta región no tiene productos habilitados o cargados.', 'product-empty'));
  pe('product-results').textContent = `${totalCount} productos · Precios compartidos por las sucursales de esta región`;
  const pending = (productsData.huevos || []).filter(row => row.region_id === id && row.lista_id === 'GENERAL' && row._needsPriceSave).length;
  if (pending) pe('product-results').textContent += ` · ${pending} precios anteriores corregidos a 12 maples. Editá y guardá para actualizar la hoja.`;
}
function productTable(title, rows, cols, kind) {
  const section = productNode('section', undefined, 'product-section'); section.append(productNode('h3', title));
  const wrap = productNode('div', undefined, 'product-table-wrap'); wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', title);
  const table = productNode('table', undefined, 'table mb-0'); const head = document.createElement('thead'), tr = document.createElement('tr');
  for (const [, label] of cols) { const th = productNode('th', label); th.scope = 'col'; tr.append(th); } head.append(tr); table.append(head);
  const body = document.createElement('tbody'); for (const row of rows) { const tr = document.createElement('tr'); for (const [field, label] of cols) { let text = field.startsWith('precio') || field === 'cambio_por_docena' ? productMoney(row[field]) : row[field] || '—'; if (field === 'presentacion_maple' && row.unidades_maple && !String(text).includes(String(row.unidades_maple))) text += ` (${row.unidades_maple} un.)`; const td = productNode('td', text); td.dataset.label = label; tr.append(td); }
    makeTableRowInteractive(tr, () => openProductDetail(kind, row), 'Ver detalle de ' + (row.tipo_huevo || row.producto || title));
    body.append(tr); } table.append(body); wrap.append(table); section.append(wrap); return section;
}

function openProductDetail(kind, row) {
  const modalEl = pe('productDetailModal');
  const body = pe('productDetailBody');
  const footer = pe('productDetailFooter');
  if (!modalEl || !body || !footer || !row) return;
  const fields = (productFields[kind] || []).filter(([key]) => key !== 'region_id' || row[key]);
  const cell = (label, value) => '<div class="col-12 col-md-6"><div class="text-muted small">' + label + '</div><div class="fw-medium text-break">' + value + '</div></div>';
  body.innerHTML = '<div class="row g-3">' + fields.map(([key, label]) => {
    let value = key.startsWith('precio') || key === 'cambio_por_docena' ? productMoney(row[key]) : row[key];
    if (key === 'presentacion_maple' && row.unidades_maple && !String(value || '').includes(String(row.unidades_maple))) value = (value || '—') + ` (${row.unidades_maple} un.)`;
    return cell(label, value === undefined || value === null || value === '' ? '—' : escHtml(String(value)));
  }).join('') + '</div>' +
    (row._ambiguous ? '<p class="small text-danger mt-3 mb-0">Este registro tiene duplicados en la hoja. Revisalo directamente en Google Sheets antes de editarlo.</p>' : '') +
    (row._needsPriceSave ? '<p class="small text-muted mt-3 mb-0">Precio anterior pendiente de corrección: cajón = maple × 12. Editá y guardá para actualizar la hoja.</p>' : '');
  const canEdit = canEditProducts() && !row._ambiguous;
  footer.innerHTML = '<button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">Cerrar</button>' +
    (canEdit ? '<button type="button" class="btn btn-sm btn-action-primary" id="product-detail-edit"><i class="bi bi-pencil-fill me-1"></i>' +
      (row._missing ? 'Cargar precio' : row._needsPriceSave ? 'Guardar corrección' : 'Editar') + '</button>' : '');
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  if (canEdit) footer.querySelector('#product-detail-edit').onclick = () => { modal.hide(); openProductForm(kind, row); };
  modal.show();
}
function openProductForm(kind, row = null) {
  if (productsBusy || !canEditProducts() || !productsData || !['huevos','carnes'].includes(kind)) return;
  const seed=row?._missing?row:null;if(seed)row=null;
  pe('product-create').close();
  productEdit = { kind, row }; pe('product-form').reset(); pe('product-form-error').textContent = ''; pe('product-form-title').textContent = (row ? 'Editar ' : 'Añadir ') + ({ regiones: 'región', locales: 'sucursal', huevos: 'huevos', carnes: 'producto', regionProductos: 'productos por región' }[kind] || kind);
  pe('product-delete').hidden = !row; pe('product-delete').textContent = 'Eliminar';
  const fields = pe('product-fields'); fields.replaceChildren();
  for (const [key, label, type] of productFields[kind]) {
    const box = productNode('div'), lab = productNode('label', label, 'form-label'); lab.htmlFor = 'pf-' + key; let input;
    const options = key === 'region_id' && kind !== 'regiones' ? (productsData.regiones || []).map(r => [r.region_id, r.nombre_region]) : Array.isArray(type) ? [...new Set([...type, ...(row?.[key] ? [row[key]] : [])])].map(v => [v, v]) : null;
    if (options) { input = document.createElement('select'); for (const [v, l] of options) { const o = productNode('option', l); o.value = v; input.append(o); } }
    else { input = document.createElement('input'); input.type = type === 'number' ? 'number' : 'text'; if (type === 'number') { input.min = key === 'unidades_maple' ? '1' : '0'; input.max = key === 'unidades_maple' ? '1000' : '10000000000'; input.step = key === 'unidades_maple' ? '1' : '0.01'; } else input.maxLength = 200; }
    input.id = 'pf-' + key; input.name = key; input.className = 'form-control custom-input';
    input.value = row?.[key] ?? seed?.[key] ?? (key === 'region_id' && kind !== 'regiones' ? pe('product-region').value : key === 'activa' ? 'Sí' : key === 'categoria' && kind === 'huevos' ? 'Estándar' : key === 'categoria' && kind === 'carnes' ? 'Pollos' : key === 'lista_id' ? 'GENERAL' : '');
    if (!row && ((kind === 'regiones' && key === 'region_id') || key === 'local_id' || key === 'producto_id')) input.value = ({ region_id: 'REG', local_id: 'LOC', producto_id: 'PC' }[key]) + '-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    input.required = (productKeys[kind] || []).includes(key) || ['nombre_region', 'nombre_local', 'producto', 'categoria', 'presentacion_maple'].includes(key);
    if (row && (productKeys[kind] || []).includes(key)) input.disabled = true;
    if (['lista_id', 'local_id', 'producto_id'].includes(key) || (key === 'region_id' && kind === 'regiones')) box.hidden = true;
    box.append(lab, input); fields.append(box);
    if (kind === 'huevos' && ['cambio_por_docena', 'precio_medio_cajon'].includes(key)) box.hidden = true;
  }
  if (kind === 'huevos') {
    const note = productNode('p', '', 'product-price-help'); note.id = 'product-price-help'; note.setAttribute('role', 'status'); fields.append(note);
    const calculate = source => {
      productEdit.priceSource = source;
      try {
        const inputEl = pe('pf-' + source); if (inputEl.validity.badInput) throw new Error('Ingresá un precio válido.');
        const values = EggPrices.calculate(source, inputEl.value === '' ? '' : Number(inputEl.value), pe('pf-categoria').value);
        for (const key of EggPrices.fields) if (key !== source) pe('pf-' + key).value = values[key];
        pe('product-form-error').textContent = '';
      } catch (error) { pe('product-form-error').textContent = error.message; }
    };
    const sync = (changed = false) => {
      const special = pe('pf-categoria').value === 'Especial';
      pe('pf-precio_pallet').disabled=special;pe('pf-precio_pallet').parentElement.hidden=special;if(special)pe('pf-precio_pallet').value='';
      productEdit.priceSource = undefined;
      pe('pf-precio_docena').disabled = special; if (special) pe('pf-precio_docena').value = '';
      pe('pf-unidades_maple').required = false; pe('pf-unidades_maple').disabled = true; pe('pf-presentacion_maple').readOnly = true;
      if (!special) { pe('pf-unidades_maple').value = 30; pe('pf-presentacion_maple').value = 'Maple de 30 unidades'; }
      else { pe('pf-unidades_maple').value = 20; pe('pf-presentacion_maple').value = 'Maple de 20 unidades'; }
      note.textContent = special ? '20 huevos por maple · 12 maples por cajón (240 huevos). Editá maple o cajón para calcular el otro automáticamente.' : '12 huevos por docena · 30 por maple · 12 maples por cajón (360 huevos). 1 pallet = 25 cajones (9.000 huevos). Editá docena, maple, cajón o pallet para calcular los demás.';
      if (changed) { const source = EggPrices.fields.find(key => !pe('pf-' + key).disabled && pe('pf-' + key).value !== ''); if (source) calculate(source); }
    };
    pe('pf-categoria').onchange = () => sync(true); sync();
    if (row?._needsPriceSave) { calculate('precio_maple'); pe('product-form-error').textContent = 'Corrección de la regla anterior: cajón = maple × 12. Guardá para actualizar Google Sheets.'; }
    for (const key of EggPrices.fields) pe('pf-' + key).addEventListener('input', () => calculate(key));
  }
  if (kind === 'carnes') {
    const catalogBox=productNode('div');const catalogLabel=productNode('label','Presentación de pollo','form-label');catalogLabel.htmlFor='pf-chicken';const catalogSelect=productNode('select',undefined,'form-select custom-input');catalogSelect.id='pf-chicken';
    for(const c of ChickenCatalog.catalog){const option=productNode('option',c.producto+' x '+c.presentacion);option.value=c.key;catalogSelect.append(option);}catalogBox.append(catalogLabel,catalogSelect);fields.prepend(catalogBox);
    catalogSelect.value=ChickenCatalog.key(row||seed||{})||ChickenCatalog.catalog[0].key;
    const syncChicken=()=>{const chicken=productCategoryType(pe('pf-categoria').value)==='pollos';catalogBox.hidden=!chicken;pe('pf-producto').readOnly=chicken;pe('pf-presentacion').readOnly=chicken;if(chicken){const c=ChickenCatalog.catalog.find(c=>c.key===catalogSelect.value);pe('pf-producto').value=c.producto;pe('pf-presentacion').value=c.presentacion;}};
    catalogSelect.onchange=syncChicken;pe('pf-categoria').onchange=syncChicken;syncChicken();
    const section = productNode('section', undefined, 'product-price-help');
    section.append(productNode('p', 'Precios independientes por presentación. Podés agrupar por Pollos/Cerdos/Carnes.'));
    if (row) {
      const related = (productsData.carnes || []).filter(item => item.region_id === row.region_id && item.producto_id !== row.producto_id && (productCategoryType(item.categoria)!=='pollos'||ChickenCatalog.key(item)) && productText(item.producto) === productText(row.producto) && productText(item.categoria) === productText(row.categoria));
      if (related.length) section.append(productNode('h3', 'Otras presentaciones', 'h6'));
      for (const item of related) { const line = productNode('div', undefined, 'product-management-row'); line.append(productNode('span', `${item.presentacion || 'Sin presentación'} · ${productMoney(item.precio)}`), productButton('Editar', () => { pe('product-dialog').close(); openProductForm('carnes', item); })); section.append(line); }
      section.append(productButton('Añadir presentación', () => { pe('product-dialog').close(); openProductForm('carnes'); for (const key of ['region_id', 'categoria', 'producto']) { const input=pe('pf-' + key); if (input.tagName==='SELECT' && !Array.from(input.options).some(o=>o.value===row[key])) input.append(new Option(row[key],row[key])); input.value = row[key]; } pe('pf-presentacion').focus(); }));
    }
    fields.append(section);
  }
  pe('product-dialog').showModal();
}
async function saveProduct(remove = false) {
  if (productsBusy) return;
  if (!remove && !pe('product-form').reportValidity()) return;
  if (remove && !confirm('¿Eliminar este registro de la hoja? Esta acción no se puede deshacer.')) return;
  const { kind, row } = productEdit; const payload = { _row: row?._row, _revision: row?._revision };
  if (!remove) {
    for (const [key,, type] of (productFields[kind] || [])) { const el = pe('pf-' + key); if (!el) continue; const value = el.value; payload[key] = type === 'number' && value !== '' ? Number(value) : value; }
  }
  if (!remove && kind === 'huevos' && productEdit.priceSource !== undefined) {
    payload.price_source = productEdit.priceSource;
    try { Object.assign(payload, EggPrices.calculate(payload.price_source, payload[payload.price_source], payload.categoria)); }
    catch (error) { pe('product-form-error').textContent = error.message; return; }
  }
  productsBusy = true; pe('product-form-error').textContent = 'Guardando…'; pe('product-form-set').disabled = true;
  try {
    const { status, body } = await apiFetch('/api/productos/' + kind, { method: remove ? 'DELETE' : row ? 'PUT' : 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(30000) });
    if (status !== 200) throw new Error(body.error || 'No se pudo guardar.');
    pe('product-dialog').close(); productsBusy = false; await loadProducts();
  } catch (e) { pe('product-form-error').textContent = e.name === 'TimeoutError' || e instanceof TypeError ? 'No pudimos confirmar el resultado. Actualizá los datos antes de repetir el cambio.' : e.message; }
  finally { productsBusy = false; pe('product-form-set').disabled = false; }
}
async function initProductosPage() {
  const user = getCurrentSession(); if (!user) { location.href = '/pages/login.html'; return; } guardPage('view_productos');
  for (const id of ['display-user-name', 'nav-user-name']) pe(id).textContent = user.name || 'Cuenta';
  for (const id of ['display-avatar', 'nav-avatar']) pe(id).textContent = (user.name || '?').slice(0, 2).toUpperCase();
  pe('display-user-role').textContent = user.role;
  for (const id of ['gestion-label', 'gestion-items']) pe(id).hidden = sessionRole() !== 'admin';
  pe('products-refresh').onclick = () => (typeof PageLoader !== 'undefined' ? PageLoader.track(loadProducts, 'Actualizando productos…') : loadProducts());
  pe('product-region').onchange = () => { requestedBranch = null; rebuildProductLocals(); activeProductTypeFilter = 'all'; renderProductTypeFilters(pe('product-region').value); renderProductRegion(); };
  pe('product-local').onchange = () => { requestedBranch = null; renderProductRegion(); };
  pe('product-order').onchange = renderProductRegion;
  let searchTimer; pe('product-search').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderProductRegion, 150); };
  pe('product-clear').onclick = () => { requestedBranch = null; pe('product-local').value = ''; pe('product-search').value = ''; pe('product-order').value = 'asc'; activeProductTypeFilter = 'all'; renderProductTypeFilters(pe('product-region').value); renderProductRegion(); };

  if (pe('product-new')) pe('product-new').onclick = () => pe('product-create').showModal();
  if (pe('product-create-eggs')) pe('product-create-eggs').onclick = () => openProductForm('huevos');
  if (pe('product-create-meat')) pe('product-create-meat').onclick = () => openProductForm('carnes');
  document.querySelectorAll('[data-close-dialog]').forEach(button => button.onclick = () => pe(button.dataset.closeDialog).close());
  if (pe('product-cancel')) pe('product-cancel').onclick = () => pe('product-dialog').close();
  if (pe('product-dialog')) pe('product-dialog').addEventListener('cancel', e => { if (productsBusy) e.preventDefault(); });
  if (pe('product-form')) pe('product-form').onsubmit = e => { e.preventDefault(); saveProduct(); };
  if (pe('product-delete')) pe('product-delete').onclick = () => saveProduct(true);
  await loadMyPermissions();
  if (pe('product-new')) pe('product-new').hidden = !canEditProducts();
  // No bloqueamos los precios por una consulta secundaria al directorio.
  void loadProductBranches();
  await loadProducts();
}
document.addEventListener('DOMContentLoaded', () => {
  const task = () => initProductosPage();
  if (typeof PageLoader !== 'undefined') PageLoader.track(task, 'Cargando productos y sucursales…');
  else task().catch(() => {});
});
