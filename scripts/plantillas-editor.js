(function () {
  const $ = (id) => document.getElementById(id);
  const Schema = window.TemplateSchema;
  const Renderer = window.TemplateRenderer;
  const Logic = window.TemplateEditorLogic;

  const state = {
    template: null,
    history: null,
    selectedId: null,
    tool: 'select',
    bgImage: null,
    bgObjectUrl: '',
    pendingBgFile: null,
    warnings: [],
    snapOn: true,
    extreme: false,
    regionId: '',
    prodData: null,
    branchesDir: [],
    rows: {
      blancos: [{ tipo: 'B1', maple: 4700, cajon: 56400 }, { tipo: 'B2', maple: 4400, cajon: 52800 }, { tipo: 'B3', maple: 3800, cajon: 45600 }],
      color: [{ tipo: 'C1', maple: 4800, cajon: 57600 }, { tipo: 'C2', maple: 4500, cajon: 54000 }, { tipo: 'C3', maple: 3900, cajon: 46800 }]
    },
    branches: [{ ubicacion: 'Mar del Plata', direccion: 'Av Presidente Alfonsin 1216', contacto: '11 0000-0000' }]
  };

  async function requestRaw(path, opts) {
    if (typeof authFetch === 'function') return authFetch(path, opts);
    return fetch(path, Object.assign({ credentials: 'same-origin' }, opts));
  }

  async function api(path, opts) {
    const r = await requestRaw(path, Object.assign({ headers: { 'Accept': 'application/json' } }, opts));
    const t = await r.text();
    let b = null;
    try { b = t ? JSON.parse(t) : null; } catch { b = t; }
    if (!r.ok) throw Object.assign(new Error((b && b.error) || ('Error ' + r.status)), { status: r.status, body: b });
    return b;
  }

  function newTemplate() {
    return {
      schemaVersion: 1,
      id: 'nueva-plantilla',
      empresa: 'Potage SRL',
      producto: 'huevos',
      nombre: 'Nueva plantilla',
      background: { url: '', w: 940, h: 788 },
      output: { w: 2240, h: 1880 },
      fonts: [],
      blocks: []
    };
  }

  function ensure() {
    if (!state.template) state.template = newTemplate();
    if (!state.history) state.history = Logic.createHistory(state.template);
  }

  function setTemplate(t, push) {
    ensure();
    state.template = JSON.parse(JSON.stringify(t));
    if (push !== false) state.history.set(state.template);
    syncMetaInputs();
    renderAll();
  }

  function getTpl() { return state.template; }
  function selectBlock(id) { state.selectedId = id; renderOverlay(); renderInspector(); }
  function selectedBlock() { return (getTpl().blocks || []).find((b) => b.id === state.selectedId) || null; }

  function setTool(tool) {
    state.tool = tool || 'select';
    const selBtn = $('tpl-tool-select');
    if (selBtn) selBtn.classList.toggle('active', state.tool === 'select');
  }

  function addBlock(type) {
    const t = getTpl();
    let n = t.blocks.length + 1;
    const prefix = type === 'text' ? 'texto' : type === 'table' ? 'tabla' : type === 'branches' ? 'sucursales' : 'logo';
    while (t.blocks.some((b) => b.id === prefix + '-' + n)) n++;
    let b;
    if (type === 'text') b = { id: prefix + '-' + n, type: 'text', text: 'Texto', x: 0.1, y: 0.1, maxWidth: 0.3, style: { font: 'Inter', weight: 700, size: 0.04, color: '#24180e', align: 'left', fit: true, minSize: 0.018, maxLines: 2 } };
    else if (type === 'table') b = { id: prefix + '-' + n, type: 'table', rows: 3, defaultProducts: [], colX: [0.2, 0.4, 0.6], rowY: [0.5, 0.6, 0.7], columns: [{ field: 'egg.tipo', align: 'center', format: 'text' }, { field: 'egg.maple', align: 'center', format: 'money' }, { field: 'egg.cajon', align: 'center', format: 'money' }], style: { font: 'Inter', weight: 700, size: 0.033, color: '#24180e', align: 'center', fit: true, minSize: 0.018 }, maxWidth: 0.12, overrides: {}, emptyRow: 'dash' };
    else if (type === 'branches') b = { id: prefix + '-' + n, type: 'branches', rect: { x: 0.05, y: 0.85, w: 0.9, h: 0.1 }, template: '{ubicacion} - {direccion} · {contacto}', compactTemplate: '{ubicacion} · {contacto}', compactAbove: 3, gap: 0.008, style: { font: 'Inter', weight: 600, size: 0.024, color: '#6e3b20', align: 'center', fit: true, minSize: 0.013, lineHeight: 1.2, maxLines: 2 } };
    else if (type === 'image') b = { id: prefix + '-' + n, type: 'image', field: 'logo', rect: { x: 0.05, y: 0.05, w: 0.12, h: 0.12 }, fit: 'contain' };
    else return;
    t.blocks.push(b);
    state.selectedId = b.id;
    setTool('select');
    commit();
  }

  function deleteSelected() {
    const t = getTpl();
    if (!state.selectedId) return;
    const i = t.blocks.findIndex((b) => b.id === state.selectedId);
    if (i < 0) return;
    t.blocks.splice(i, 1);
    state.selectedId = null;
    commit();
  }

  function commit() { state.history.set(state.template); renderAll(); }
  function undo() { state.template = state.history.undo(); syncMetaInputs(); renderAll(); }
  function redo() { state.template = state.history.redo(); syncMetaInputs(); renderAll(); }

  function setStatus(msg, err) {
    const el = $('tpl-status');
    if (el) { el.textContent = msg || ''; el.className = 'tpl-muted mt-2 ' + (err ? 'tpl-err' : ''); }
  }
  function setWarn(msg) {
    const el = $('tpl-bg-warn');
    if (el) { el.textContent = msg || ''; el.className = 'tpl-warn mt-1'; }
  }

  function revokeBgUrl() {
    if (state.bgObjectUrl) {
      URL.revokeObjectURL(state.bgObjectUrl);
      state.bgObjectUrl = '';
    }
  }

  function bgSourceUrl() {
    const t = getTpl();
    if (state.pendingBgFile) return state.bgObjectUrl;
    if (t && t.id && /^\d+$/.test(String(t.id))) return '/api/plantillas/' + t.id + '/fondo';
    return (t && t.background && t.background.url) || '';
  }

  function loadImageElement(src) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('No se pudo cargar el fondo.'));
      i.src = src;
    });
  }

  async function loadBg() {
    const url = bgSourceUrl();
    if (!url) { state.bgImage = null; setWarn(''); renderAll(); return; }
    try {
      let src = url;
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        const res = await requestRaw(url);
        if (!res.ok) {
          if (res.status === 404) { state.bgImage = null; setWarn('La plantilla todavía no tiene fondo subido.'); renderAll(); return; }
          throw new Error('No se pudo cargar el fondo (' + res.status + ').');
        }
        const blob = await res.blob();
        revokeBgUrl();
        state.bgObjectUrl = URL.createObjectURL(blob);
        src = state.bgObjectUrl;
      }
      const img = await loadImageElement(src);
      state.bgImage = img;
      const t = getTpl();
      t.background = t.background || {};
      t.background.w = img.naturalWidth;
      t.background.h = img.naturalHeight;
      if (img.naturalWidth < 1500) {
        setWarn(`Aviso: el fondo mide ${img.naturalWidth} px de ancho (< 1500 px). Puede verse pixelado al exportar.`);
      } else {
        setWarn('');
      }
      renderAll();
    } catch (e) {
      state.bgImage = null;
      setStatus(e.message, true);
      renderAll();
    }
  }

  function syncMetaInputs() {
    const t = getTpl();
    if (!t) return;
    if ($('tpl-meta-nombre')) $('tpl-meta-nombre').value = t.nombre || '';
    if ($('tpl-meta-empresa')) $('tpl-meta-empresa').value = t.empresa || '';
    if ($('tpl-meta-producto')) $('tpl-meta-producto').value = t.producto || 'huevos';
    if ($('tpl-meta-outw')) $('tpl-meta-outw').value = (t.output && t.output.w) || 2240;
    if ($('tpl-meta-outh')) $('tpl-meta-outh').value = (t.output && t.output.h) || 1880;
    if ($('tpl-meta-minbranches')) $('tpl-meta-minbranches').value = t.branchRange && t.branchRange.min != null ? String(t.branchRange.min) : '';
    if ($('tpl-meta-maxbranches')) $('tpl-meta-maxbranches').value = t.branchRange && t.branchRange.max != null ? String(t.branchRange.max) : '';
    if ($('tpl-delete-tpl')) $('tpl-delete-tpl').disabled = !/^\d+$/.test(String(t.id || ''));
  }

  function applyMetaFromInputs() {
    const t = getTpl();
    t.nombre = ($('tpl-meta-nombre')?.value || '').trim() || 'Nueva plantilla';
    t.empresa = ($('tpl-meta-empresa')?.value || '').trim() || 'Potage SRL';
    t.producto = $('tpl-meta-producto')?.value || 'huevos';
    const ow = Math.max(100, Math.round(Number($('tpl-meta-outw')?.value) || 2240));
    const oh = Math.max(100, Math.round(Number($('tpl-meta-outh')?.value) || 1880));
    t.output = { w: ow, h: oh };
    const minRaw = ($('tpl-meta-minbranches')?.value || '').trim();
    const maxRaw = ($('tpl-meta-maxbranches')?.value || '').trim();
    const min = minRaw === '' ? null : Math.max(0, Math.round(Number(minRaw)));
    const max = maxRaw === '' ? null : Math.max(0, Math.round(Number(maxRaw)));
    if (min !== null || max !== null) t.branchRange = { min, max };
    else delete t.branchRange;
    commit();
  }

  function renderAll() { renderCanvas(); renderOverlay(); renderInspector(); renderJsonBox(); }

  function renderCanvas() {
    const c = $('tpl-canvas');
    if (!c) return;
    const t = getTpl();
    const w = (t.background && t.background.w) || 940;
    const h = (t.background && t.background.h) || 788;
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (state.bgImage) ctx.drawImage(state.bgImage, 0, 0, w, h);
    else { ctx.fillStyle = '#f3f3f3'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#999'; ctx.font = '20px Inter, sans-serif'; ctx.fillText('Subí una imagen de fondo (PNG/JPG/WEBP)', 24, 42); }
    renderPreview();
  }

  async function renderPreview() {
    const p = $('tpl-preview'); if (!p) return;
    const t = getTpl();
    if (!state.bgImage) {
      const ctx = p.getContext('2d');
      p.width = (t.background && t.background.w) || 940;
      p.height = (t.background && t.background.h) || 788;
      ctx.clearRect(0, 0, p.width, p.height);
      state.warnings = [];
      renderWarnings();
      return;
    }
    try {
      await Renderer.loadFonts(t, document);
      const data = buildPreviewData();
      const r = await Renderer.render({
        template: t,
        data,
        assets: { background: state.bgImage },
        canvasFactory: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
      });
      p.width = r.canvas.width; p.height = r.canvas.height;
      p.getContext('2d').drawImage(r.canvas, 0, 0);
      state.warnings = r.warnings || [];
      renderWarnings();
      renderOverlay();
    } catch (e) {
      state.warnings = [{ blockId: null, cell: null, reason: e.message }];
      renderWarnings();
      renderOverlay();
    }
  }

  function buildPreviewData() {
    const t = getTpl();
    if (state.extreme) {
      const blancos = [{ tipo: 'SUPER EXTRA GRANDE', maple: 999999, cajon: 9999999 }, { tipo: 'B2 XXL ESPECIAL', maple: 44400, cajon: 528000 }, { tipo: 'B3', maple: 3800, cajon: 45600 }];
      const color = [{ tipo: 'COLORADO EXTRA XL', maple: 999999, cajon: 9999999 }, { tipo: 'C2', maple: 4500, cajon: 54000 }, { tipo: 'C3', maple: 3900, cajon: 46800 }];
      const chicken = Array.from({ length: 7 }, (_, i) => ({ producto: 'Suprema sin hueso especial ' + (i + 1), presentacion: 'Caja x 15 kg', precio: 999999 }));
      const branches = [
        { ubicacion: 'Sucursal con nombre larguísimo', direccion: 'Av Presidente Alfonsín 1216 Piso 3 Local 4', contacto: '11 0000-0000 / 11 1111-1111' },
        { ubicacion: 'Otra sede', direccion: 'Calle 123456789', contacto: '11 2222-2222' },
        { ubicacion: 'Tercera sede', direccion: 'Dirección larga de ejemplo', contacto: '11 3333-3333' },
        { ubicacion: 'Cuarta sede', direccion: 'Dirección corta', contacto: '11 4444-4444' }
      ];
      return { tables: { 'huevos-blancos': blancos, 'huevos-colorados': color }, rows: t.producto === 'pollos' ? chicken : blancos, branches, region: { nombre: 'REGIÓN DE PRUEBA EXTREMADAMENTE LARGA' } };
    }

    if (state.regionId && state.prodData) {
      const region = (state.prodData.regiones || []).find((r) => String(r.region_id) === String(state.regionId));
      let branches = state.branches;
      try {
        if (window.PriceArtwork && typeof window.PriceArtwork.branches === 'function') {
          branches = window.PriceArtwork.branches(state.prodData, state.regionId, state.branchesDir, t.empresa);
        }
      } catch {
        const links = (state.prodData.locales || []).filter((l) => l.region_id === state.regionId);
        const mapped = links.map((l) => (state.branchesDir || []).find((b) => b.id === l.local_id)).filter(Boolean);
        if (mapped.length) branches = mapped;
      }
      if (t.producto === 'pollos') {
        const chickenRows = (state.prodData.pollos || []).filter((p) => p.region_id === state.regionId).map((p) => ({ producto: p.producto, presentacion: p.presentacion, precio: p.precio }));
        return { rows: chickenRows, branches, region: { nombre: region?.nombre_region || '' } };
      }
      const eggs = (state.prodData.huevos || [])
        .filter((r) => r.region_id === state.regionId && String(r.lista_id || '').trim().toUpperCase() === 'GENERAL')
        .map((r) => ({ tipo: r.tipo_huevo, docena: r.precio_docena, maple: r.precio_maple, cajon: r.precio_cajon, pallet: r.precio_pallet }));
      const blancos = eggs.filter((r) => /^B/i.test(r.tipo || ''));
      const color = eggs.filter((r) => /^C/i.test(r.tipo || ''));
      const tables = {};
      (t.blocks || []).filter((b) => b.type === 'table').forEach((b) => {
        if (Array.isArray(b.defaultProducts) && b.defaultProducts.length) {
          tables[b.id] = b.defaultProducts.map((key) => eggs.find((r) => String(r.tipo || '').toUpperCase() === String(key || '').toUpperCase()) || null);
        } else if (/color/i.test(b.id)) {
          tables[b.id] = color;
        } else {
          tables[b.id] = blancos.length ? blancos : eggs;
        }
      });
      return { tables, rows: eggs, branches, region: { nombre: region?.nombre_region || '' } };
    }

    return { tables: { 'huevos-blancos': state.rows.blancos, 'huevos-colorados': state.rows.color }, rows: state.rows.blancos, branches: state.branches, region: { nombre: 'Costa Atlántica' } };
  }

  function renderWarnings() {
    const el = $('tpl-warnings'); if (!el) return;
    const w = state.warnings || [];
    if (!w.length) { el.textContent = 'Sin warnings.'; el.className = 'tpl-muted tpl-pre'; return; }
    el.textContent = w.map((x) => `[${x.blockId || 'general'}${x.cell ? '/' + x.cell : ''}] ${x.reason}`).join('\n');
    el.className = 'tpl-err tpl-pre';
  }

  function blockHasWarning(id) { return (state.warnings || []).some((w) => w.blockId === id); }

  function blockNormRect(b) {
    if (b.type === 'text') {
      const x = b.x || 0, y = b.y || 0, bw = b.maxWidth || 0.2, bh = ((b.style && b.style.size) || 0.04) * 1.6;
      let left = x;
      if ((b.style && b.style.align) === 'center') left = x - bw / 2;
      else if ((b.style && b.style.align) === 'right') left = x - bw;
      return { x: left, y: y - bh / 2, w: bw, h: bh };
    }
    if (b.type === 'table') {
      const xs = b.colX && b.colX.length ? b.colX : [0.2];
      const ys = b.rowY && b.rowY.length ? b.rowY : [0.5];
      const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      const minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
      const padX = (b.maxWidth || 0.18) * 0.6;
      const padY = ((b.style && b.style.size) || 0.035) * 0.9;
      return { x: minX - padX, y: minY - padY, w: (maxX - minX) + padX * 2, h: (maxY - minY) + padY * 2 };
    }
    if ((b.type === 'branches' || b.type === 'image') && b.rect) {
      return { x: b.rect.x, y: b.rect.y, w: b.rect.w, h: b.rect.h };
    }
    return { x: 0.05, y: 0.05, w: 0.2, h: 0.08 };
  }

  function renderOverlay() {
    const ov = $('tpl-overlay'); const t = getTpl(); if (!ov || !t) return;
    ov.replaceChildren();
    (t.blocks || []).forEach((b) => {
      const box = document.createElement('div');
      box.className = 'tpl-box' + (state.selectedId === b.id ? ' selected' : '') + (blockHasWarning(b.id) ? ' overflow' : '');
      box.dataset.id = b.id;
      const r = blockNormRect(b);
      box.style.left = (r.x * 100) + '%';
      box.style.top = (r.y * 100) + '%';
      box.style.width = (r.w * 100) + '%';
      box.style.height = (r.h * 100) + '%';
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = b.id + ' (' + b.type + ')';
      box.appendChild(label);
      if (b.rect) {
        const handle = document.createElement('div');
        handle.className = 'handle';
        handle.dataset.handle = 'se';
        box.appendChild(handle);
        handle.addEventListener('pointerdown', onHandlePointerDown);
      }
      box.addEventListener('pointerdown', onBoxPointerDown);
      ov.appendChild(box);
    });
  }

  let drag = null;
  function onBoxPointerDown(e) {
    if (e.target && e.target.dataset && e.target.dataset.handle) return;
    e.preventDefault(); e.stopPropagation();
    const id = e.currentTarget.dataset.id; selectBlock(id);
    const b = selectedBlock(); if (!b) return;
    drag = { mode: 'move', id, startX: e.clientX, startY: e.clientY, orig: JSON.parse(JSON.stringify(b)) };
    e.currentTarget.setPointerCapture(e.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
  }
  function onHandlePointerDown(e) {
    e.preventDefault(); e.stopPropagation();
    const box = e.currentTarget.parentElement; const id = box.dataset.id; selectBlock(id);
    const b = selectedBlock(); if (!b || !b.rect) return;
    drag = { mode: 'resize', id, handle: e.currentTarget.dataset.handle, startX: e.clientX, startY: e.clientY, orig: JSON.parse(JSON.stringify(b)) };
    e.currentTarget.setPointerCapture(e.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
  }
  function collectGuides(excludeId) {
    const gx = [0.5];
    const gy = [0.5];
    const t = getTpl();
    (t.blocks || []).forEach((ob) => {
      if (ob.id === excludeId) return;
      const r = blockNormRect(ob);
      gx.push(r.x, r.x + r.w / 2, r.x + r.w);
      gy.push(r.y, r.y + r.h / 2, r.y + r.h);
    });
    return { gx, gy };
  }

  function onPointerMove(e) {
    if (!drag) return;
    const ov = $('tpl-overlay');
    const rect = ov ? ov.getBoundingClientRect() : null;
    const t = getTpl();
    const W = (rect && rect.width) || (t.background && t.background.w) || 940;
    const H = (rect && rect.height) || (t.background && t.background.h) || 788;
    const dx = (e.clientX - drag.startX) / W;
    const dy = (e.clientY - drag.startY) / H;
    const b = (t.blocks || []).find((x) => x.id === drag.id); if (!b) return;
    const snapOn = state.snapOn && !e.altKey;
    const step = 0.005;
    if (drag.mode === 'move') {
      const nb = Logic.moveBlock(drag.orig, dx, dy);
      if (snapOn) {
        const { gx, gy } = collectGuides(drag.id);
        if (nb.type === 'text') {
          nb.x = Logic.snapToGuides(nb.x, gx, step, true);
          nb.y = Logic.snapToGuides(nb.y, gy, step, true);
        } else if (nb.rect) {
          nb.rect.x = Logic.snapToGuides(nb.rect.x, gx, step, true);
          nb.rect.y = Logic.snapToGuides(nb.rect.y, gy, step, true);
        } else if (nb.type === 'table') {
          const sdx = Logic.snap(dx, step);
          const sdy = Logic.snap(dy, step);
          Object.assign(nb, Logic.moveBlock(drag.orig, sdx, sdy));
        }
      }
      Object.assign(b, nb);
    } else if (drag.mode === 'resize' && drag.orig.rect) {
      b.rect = Logic.resizeRect(drag.orig.rect, drag.handle, snapOn ? Logic.snap(dx, step) : dx, snapOn ? Logic.snap(dy, step) : dy, 0.02, 0.02);
    }
    renderOverlay(); renderInspector();
  }
  function onPointerUp() {
    window.removeEventListener('pointermove', onPointerMove);
    if (drag) { drag = null; commit(); }
  }

  function makeField(labelText, controlEl) {
    const wrap = document.createElement('div');
    wrap.className = 'tpl-field';
    const lbl = document.createElement('label');
    lbl.textContent = labelText;
    wrap.append(lbl, controlEl);
    return wrap;
  }
  function makeText(id, value) { const i = document.createElement('input'); i.id = id; i.type = 'text'; i.className = 'form-control form-control-sm'; i.value = value == null ? '' : String(value); return i; }
  function makeNum(id, value, step) { const i = document.createElement('input'); i.id = id; i.type = 'number'; i.className = 'form-control form-control-sm'; i.step = String(step || 0.001); i.value = String(Number(value) || 0); return i; }
  function makeColor(id, value) { const i = document.createElement('input'); i.id = id; i.type = 'color'; i.value = value || '#000000'; return i; }
  function makeSelect(id, value, opts) {
    const s = document.createElement('select'); s.id = id; s.className = 'form-select form-select-sm';
    opts.forEach((o) => { const opt = new Option(o, o); if (o === value) opt.selected = true; s.add(opt); });
    return s;
  }
  function makeTextarea(id, value) { const ta = document.createElement('textarea'); ta.id = id; ta.className = 'form-control form-control-sm'; ta.value = value == null ? '' : String(value); return ta; }

  function renderInspector() {
    const el = $('tpl-inspector'); if (!el) return;
    el.replaceChildren();
    const b = selectedBlock();
    if (!b) {
      const msg = document.createElement('div');
      msg.className = 'tpl-muted';
      msg.textContent = 'Seleccioná un bloque.';
      el.appendChild(msg);
      return;
    }
    el.appendChild(makeField('ID', makeText('ins-id', b.id)));
    const typeSpan = document.createElement('span'); typeSpan.textContent = b.type;
    el.appendChild(makeField('Tipo', typeSpan));

    if (b.type === 'text') {
      el.appendChild(makeField('Texto fijo', makeText('ins-text', b.text || '')));
      el.appendChild(makeField('Campo dinámico', makeText('ins-field', b.field || '')));
      el.appendChild(makeField('X (0–1)', makeNum('ins-x', b.x, 0.001)));
      el.appendChild(makeField('Y (0–1)', makeNum('ins-y', b.y, 0.001)));
      el.appendChild(makeField('Ancho máx (0–1)', makeNum('ins-maxw', b.maxWidth, 0.001)));
      el.appendChild(makeField('Alineación', makeSelect('ins-align', (b.style && b.style.align) || 'left', ['left', 'center', 'right'])));
      el.appendChild(makeField('Tamaño', makeNum('ins-size', (b.style && b.style.size) || 0.04, 0.001)));
      el.appendChild(makeField('Tamaño mín', makeNum('ins-minsize', (b.style && b.style.minSize) || 0.018, 0.001)));
      el.appendChild(makeField('Máx líneas', makeNum('ins-maxlines', (b.style && b.style.maxLines) || 1, 1)));
      el.appendChild(makeField('Color', makeColor('ins-color', (b.style && b.style.color) || '#24180e')));
    }
    if (b.type === 'table') {
      el.appendChild(makeField('Filas', makeNum('ins-rows', b.rows, 1)));
      el.appendChild(makeField('Productos por defecto (coma)', makeText('ins-defaults', (b.defaultProducts || []).join(', '))));
      el.appendChild(makeField('colX (coma)', makeText('ins-colx', (b.colX || []).join(', '))));
      el.appendChild(makeField('rowY (coma)', makeText('ins-rowy', (b.rowY || []).join(', '))));
      el.appendChild(makeField('Ancho máx col', makeNum('ins-maxw', b.maxWidth || 0.18, 0.001)));
      el.appendChild(makeField('Tamaño', makeNum('ins-size', (b.style && b.style.size) || 0.033, 0.001)));
      el.appendChild(makeField('Color', makeColor('ins-color', (b.style && b.style.color) || '#24180e')));
      el.appendChild(makeField('Columnas (field|format|align)', makeTextarea('ins-cols', (b.columns || []).map((c) => `${c.field}|${c.format || 'text'}|${c.align || 'center'}`).join('\n'))));
    }
    if (b.type === 'branches' || b.type === 'image') {
      const r = b.rect || { x: 0, y: 0, w: 0.1, h: 0.1 };
      el.appendChild(makeField('X (0–1)', makeNum('ins-rx', r.x, 0.001)));
      el.appendChild(makeField('Y (0–1)', makeNum('ins-ry', r.y, 0.001)));
      el.appendChild(makeField('Ancho (0–1)', makeNum('ins-rw', r.w, 0.001)));
      el.appendChild(makeField('Alto (0–1)', makeNum('ins-rh', r.h, 0.001)));
    }
    if (b.type === 'branches') {
      el.appendChild(makeField('Template', makeTextarea('ins-tpl', b.template || '')));
      el.appendChild(makeField('Compacto', makeTextarea('ins-ctpl', b.compactTemplate || '')));
      el.appendChild(makeField('Compactar > sedes', makeNum('ins-compactAbove', b.compactAbove || 3, 1)));
      el.appendChild(makeField('Tamaño', makeNum('ins-size', (b.style && b.style.size) || 0.024, 0.001)));
      el.appendChild(makeField('Color', makeColor('ins-color', (b.style && b.style.color) || '#6e3b20')));
    }
    if (b.type === 'image') {
      el.appendChild(makeField('Campo / src', makeText('ins-field', b.field || b.src || '')));
    }

    const actions = document.createElement('div');
    actions.className = 'd-flex gap-2 mt-2';
    const applyBtn = document.createElement('button'); applyBtn.id = 'ins-apply'; applyBtn.type = 'button'; applyBtn.className = 'btn btn-sm btn-primary'; applyBtn.textContent = 'Aplicar';
    const delBtn = document.createElement('button'); delBtn.id = 'ins-delete'; delBtn.type = 'button'; delBtn.className = 'btn btn-sm btn-outline-danger'; delBtn.textContent = 'Eliminar bloque';
    applyBtn.onclick = applyInspector;
    delBtn.onclick = deleteSelected;
    actions.append(applyBtn, delBtn);
    el.appendChild(actions);
  }

  function num(id) { const el = $(id); return el ? Number(el.value) : 0; }
  function val(id) { const el = $(id); return el ? el.value : ''; }

  function applyInspector() {
    const b = selectedBlock(); if (!b) return;
    const t = getTpl();
    const newId = val('ins-id').trim() || b.id;
    if (newId !== b.id && t.blocks.some((x) => x.id === newId)) { setStatus('Ya existe un bloque con ese ID.', true); return; }
    b.id = newId; state.selectedId = newId;
    if (b.type === 'text') {
      b.text = val('ins-text'); b.field = val('ins-field').trim(); b.x = num('ins-x'); b.y = num('ins-y'); b.maxWidth = num('ins-maxw');
      b.style = b.style || {}; b.style.align = val('ins-align'); b.style.size = num('ins-size'); b.style.minSize = num('ins-minsize'); b.style.maxLines = Math.max(1, Math.round(num('ins-maxlines') || 1)); b.style.color = val('ins-color');
    }
    if (b.type === 'table') {
      b.rows = Math.max(1, Math.round(num('ins-rows')));
      b.defaultProducts = val('ins-defaults').split(',').map((s) => s.trim()).filter(Boolean);
      b.maxWidth = num('ins-maxw');
      b.colX = val('ins-colx').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
      b.rowY = val('ins-rowy').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
      b.style = b.style || {}; b.style.size = num('ins-size'); b.style.color = val('ins-color');
      b.columns = val('ins-cols').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
        const parts = line.split('|').map((s) => (s || '').trim());
        return { field: parts[0] || 'egg.tipo', format: parts[1] || 'text', align: parts[2] || 'center' };
      });
    }
    if (b.type === 'branches' || b.type === 'image') {
      b.rect = b.rect || { x: 0, y: 0, w: 0.1, h: 0.1 };
      b.rect.x = num('ins-rx'); b.rect.y = num('ins-ry'); b.rect.w = num('ins-rw'); b.rect.h = num('ins-rh');
    }
    if (b.type === 'branches') {
      b.template = val('ins-tpl'); b.compactTemplate = val('ins-ctpl'); b.compactAbove = Math.max(0, Math.round(num('ins-compactAbove')));
      b.style = b.style || {}; b.style.size = num('ins-size'); b.style.color = val('ins-color');
    }
    if (b.type === 'image') {
      const v = val('ins-field').trim();
      if (v === 'logo' || v.startsWith('logo')) { b.field = v; delete b.src; }
      else { b.src = v; delete b.field; }
    }
    commit();
  }

  function renderJsonBox() {
    const box = $('tpl-json'); if (!box) return;
    if (document.activeElement === box) return;
    box.value = JSON.stringify(getTpl(), null, 2);
  }

  function loadFromJsonBox() {
    const box = $('tpl-json'); if (!box) return;
    try {
      const t = JSON.parse(box.value);
      const v = Schema.validate(t);
      if (!v.ok) { setStatus('JSON inválido: ' + v.errors.slice(0, 3).map((e) => e.field + ': ' + e.message).join(' | '), true); return; }
      state.pendingBgFile = null;
      setTemplate(v.template, true);
      loadBg();
      setStatus('Plantilla cargada desde JSON.');
    } catch (e) { setStatus('JSON inválido: ' + e.message, true); }
  }

  async function saveTemplate() {
    const t = getTpl();
    const isSaved = /^\d+$/.test(String(t.id || ''));
    if (!t.background) t.background = { url: '', w: 940, h: 788 };
    if (!t.background.url && state.pendingBgFile) t.background.url = 'local://pending';
    const v = Schema.validate(t);
    if (!v.ok) { setStatus('No se puede guardar: ' + v.errors.slice(0, 3).map((e) => e.field + ': ' + e.message).join(' | '), true); return; }
    try {
      const payload = { name: t.nombre || t.id, empresa: t.empresa, producto: t.producto, template: v.template };
      let res;
      if (isSaved) res = await api('/api/plantillas/' + t.id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(payload) });
      else res = await api('/api/plantillas', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(payload) });
      let saved = res.data || res;
      if (saved && state.pendingBgFile) {
        const buf = await state.pendingBgFile.arrayBuffer();
        const bgRes = await api('/api/plantillas/' + saved.id + '/fondo', { method: 'POST', headers: { 'Content-Type': state.pendingBgFile.type || 'application/octet-stream', 'Accept': 'application/json' }, body: buf });
        saved = bgRes.data || bgRes;
        state.pendingBgFile = null;
      }
      if (saved && saved.template) {
        saved.template.id = String(saved.id);
        setTemplate(saved.template, false);
        state.history.set(state.template);
        setStatus('Plantilla guardada (#' + saved.id + ').');
        await refreshList(String(saved.id));
        if (!state.bgImage) await loadBg();
      }
    } catch (e) { setStatus(e.message || 'No se pudo guardar.', true); }
  }

  async function deleteTemplate() {
    const t = getTpl();
    if (!/^\d+$/.test(String(t.id || ''))) return;
    if (!window.confirm('¿Eliminar la plantilla "' + (t.nombre || t.id) + '"?')) return;
    try {
      await api('/api/plantillas/' + t.id, { method: 'DELETE' });
      state.pendingBgFile = null;
      revokeBgUrl();
      state.bgImage = null;
      setTemplate(newTemplate(), true);
      setStatus('Plantilla eliminada.');
      await refreshList('');
    } catch (e) { setStatus(e.message || 'No se pudo eliminar.', true); }
  }

  async function handleBgFile(file) {
    const t = getTpl();
    if (!/^\d+$/.test(String(t.id || ''))) {
      state.pendingBgFile = file;
      revokeBgUrl();
      state.bgObjectUrl = URL.createObjectURL(file);
      t.background = t.background || {};
      t.background.url = 'local://pending';
      await loadBg();
      setStatus('Fondo cargado en local. Guardá la plantilla para subirlo al servidor.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const res = await api('/api/plantillas/' + t.id + '/fondo', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'Accept': 'application/json' }, body: buf });
      const saved = res.data || res;
      state.pendingBgFile = null;
      if (saved && saved.template) {
        saved.template.id = String(saved.id);
        setTemplate(saved.template, false);
        state.history.set(state.template);
      }
      setStatus('Fondo subido.');
      await loadBg();
    } catch (e) { setStatus(e.message || 'No se pudo subir el fondo.', true); }
  }

  async function refreshList(selectId) {
    try {
      const res = await api('/api/plantillas');
      const list = (res && res.data) || [];
      const sel = $('tpl-list'); if (!sel) return;
      sel.replaceChildren();
      sel.add(new Option('(nueva)', ''));
      list.forEach((p) => {
        sel.add(new Option(`${p.empresa} / ${p.producto} / ${p.name} (#${p.id})`, String(p.id)));
      });
      if (selectId !== undefined) sel.value = String(selectId);
    } catch { /* lista opcional si no hay sesión admin */ }
  }

  async function loadPreviewRegions() {
    try {
      const [prod, dir] = await Promise.all([
        api('/api/productos'),
        api('/api/productos/sucursales').catch(() => ({ data: [] }))
      ]);
      state.prodData = prod && (prod.data || prod);
      state.branchesDir = (dir && dir.data) || [];
      const sel = $('tpl-region');
      if (sel && state.prodData && Array.isArray(state.prodData.regiones)) {
        sel.replaceChildren();
        sel.add(new Option('Datos de ejemplo', ''));
        state.prodData.regiones
          .filter((r) => r.activa === 'Sí')
          .forEach((r) => sel.add(new Option(r.nombre_region || r.region_id, r.region_id)));
      }
    } catch { /* opcional */ }
  }

  async function loadSelected() {
    const sel = $('tpl-list');
    if (!sel || !sel.value) {
      state.pendingBgFile = null;
      revokeBgUrl();
      state.bgImage = null;
      setTemplate(newTemplate(), true);
      return;
    }
    try {
      const res = await api('/api/plantillas/' + sel.value);
      const row = res.data || res;
      if (row && row.template) {
        state.pendingBgFile = null;
        row.template.id = String(row.id);
        setTemplate(row.template, true);
        await loadBg();
        setStatus('Plantilla cargada.');
      }
    } catch (e) { setStatus(e.message, true); }
  }

  function populateEmpresasDatalist() {
    const dl = $('tpl-empresas-dl');
    if (!dl || !window.CompanyTemplates || typeof window.CompanyTemplates.list !== 'function') return;
    dl.replaceChildren();
    window.CompanyTemplates.list().forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.name;
      dl.appendChild(opt);
    });
  }

  async function duplicateToCompany() {
    const targetEmpresa = ($('tpl-dup-empresa')?.value || '').trim();
    if (!targetEmpresa) { setStatus('Indicá la empresa destino para duplicar.', true); return; }
    const t = getTpl();
    if (/^\d+$/.test(String(t.id || ''))) {
      try {
        const res = await api('/api/plantillas/' + t.id + '/duplicar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ empresa: targetEmpresa })
        });
        const row = res.data || res;
        if (row && row.template) {
          state.pendingBgFile = null;
          row.template.id = String(row.id);
          setTemplate(row.template, true);
          await refreshList(String(row.id));
          await loadBg();
          setStatus(`Plantilla duplicada a ${targetEmpresa} (#${row.id}).`);
        }
      } catch (e) { setStatus(e.message || 'No se pudo duplicar.', true); }
      return;
    }
    const clone = JSON.parse(JSON.stringify(t));
    clone.id = (t.id || 'plantilla') + '-' + targetEmpresa.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    clone.empresa = targetEmpresa;
    clone.nombre = (t.nombre || 'Plantilla') + ' (' + targetEmpresa + ')';
    setTemplate(clone, true);
    setStatus(`Borrador duplicado para ${targetEmpresa}. Guardá la plantilla para persistirlo.`);
  }

  function exportJsonFile() {
    const t = getTpl();
    const slug = String(t.nombre || t.id || 'plantilla').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = slug + '.plantilla.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus('JSON exportado.');
  }

  async function importJsonFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const v = Schema.validate(parsed);
      if (!v.ok) {
        setStatus('JSON importado inválido: ' + v.errors.slice(0, 3).map((e) => e.field + ': ' + e.message).join(' | '), true);
        return;
      }
      state.pendingBgFile = null;
      setTemplate(v.template, true);
      await loadBg();
      setStatus('Plantilla importada desde archivo JSON.');
    } catch (e) { setStatus('No se pudo importar JSON: ' + e.message, true); }
  }

  function bind() {
    const selTool = $('tpl-tool-select'); if (selTool) selTool.onclick = () => setTool('select');
    const addText = $('tpl-add-text'); if (addText) addText.onclick = () => addBlock('text');
    const addTable = $('tpl-add-table'); if (addTable) addTable.onclick = () => addBlock('table');
    const addBranches = $('tpl-add-branches'); if (addBranches) addBranches.onclick = () => addBlock('branches');
    const addImage = $('tpl-add-image'); if (addImage) addImage.onclick = () => addBlock('image');
    const del = $('tpl-delete'); if (del) del.onclick = deleteSelected;
    const undoBtn = $('tpl-undo'); if (undoBtn) undoBtn.onclick = undo;
    const redoBtn = $('tpl-redo'); if (redoBtn) redoBtn.onclick = redo;
    const save = $('tpl-save'); if (save) save.onclick = saveTemplate;
    const delTpl = $('tpl-delete-tpl'); if (delTpl) delTpl.onclick = deleteTemplate;
    const dupBtn = $('tpl-duplicate'); if (dupBtn) dupBtn.onclick = duplicateToCompany;
    const loadJson = $('tpl-load-json'); if (loadJson) loadJson.onclick = loadFromJsonBox;
    const exportJson = $('tpl-export-json'); if (exportJson) exportJson.onclick = exportJsonFile;
    const importJson = $('tpl-import-json'); if (importJson) importJson.onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) importJsonFile(f); e.target.value = ''; };
    const copyJson = $('tpl-copy-json'); if (copyJson) copyJson.onclick = async () => {
      try { await navigator.clipboard.writeText($('tpl-json').value); setStatus('JSON copiado.'); }
      catch { $('tpl-json').select(); document.execCommand('copy'); setStatus('JSON copiado.'); }
    };
    const bgFile = $('tpl-bg-file'); if (bgFile) bgFile.onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) handleBgFile(f); };
    const list = $('tpl-list'); if (list) list.onchange = loadSelected;
    const refresh = $('tpl-refresh'); if (refresh) refresh.onclick = () => refreshList();
    const newBtn = $('tpl-new'); if (newBtn) newBtn.onclick = () => {
      state.pendingBgFile = null; revokeBgUrl(); state.bgImage = null; setWarn('');
      setTemplate(newTemplate(), true); setStatus('Nueva plantilla.');
    };
    const regionSel = $('tpl-region'); if (regionSel) regionSel.onchange = (e) => { state.regionId = e.target.value; renderPreview(); };
    const extreme = $('tpl-extreme'); if (extreme) extreme.onchange = (e) => { state.extreme = !!e.target.checked; renderPreview(); };
    const snap = $('tpl-snap'); if (snap) snap.onchange = (e) => { state.snapOn = !!e.target.checked; };

    ['tpl-meta-nombre', 'tpl-meta-empresa', 'tpl-meta-producto', 'tpl-meta-outw', 'tpl-meta-outh', 'tpl-meta-minbranches', 'tpl-meta-maxbranches'].forEach((id) => {
      const el = $(id); if (el) el.onchange = applyMetaFromInputs;
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { if (state.selectedId) { e.preventDefault(); deleteSelected(); } }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key] && state.selectedId) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const t = getTpl();
        const W = (t.background && t.background.w) || 940;
        const H = (t.background && t.background.h) || 788;
        const b = selectedBlock(); if (!b) return;
        const dx = arrows[e.key][0] * step / W;
        const dy = arrows[e.key][1] * step / H;
        Object.assign(b, Logic.moveBlock(b, dx, dy));
        commit();
      }
    });
  }

  async function init() {
    ensure();
    populateEmpresasDatalist();
    bind();
    syncMetaInputs();
    renderAll();
    await Promise.all([refreshList(), loadPreviewRegions()]);
    setStatus('Listo. Cargá un fondo y editá los bloques.');
  }

  window.PlantillasEditor = { init };
})();
