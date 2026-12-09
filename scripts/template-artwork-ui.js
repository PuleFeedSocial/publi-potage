(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    version: 0,
    abortController: null,
    legacyHandlers: null,
    regionId: '',
    productType: 'huevos',
    templates: [],
    prodData: null,
    directory: [],
    companies: [],
    currentTemplate: null,
    currentCanvas: null,
    bgCache: new Map()
  };

  function normal(v) {
    return String(v || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function companyNorm(v) {
    if (window.CompanyTemplates && typeof window.CompanyTemplates.normalize === 'function') {
      return window.CompanyTemplates.normalize(v);
    }
    return normal(v);
  }

  async function requestRaw(path, opts) {
    if (typeof authFetch === 'function') return authFetch(path, opts);
    return fetch(path, Object.assign({ credentials: 'same-origin' }, opts));
  }

  async function api(path, signal) {
    const r = await requestRaw(path, { headers: { 'Accept': 'application/json' }, signal });
    const t = await r.text();
    let b = null;
    try { b = t ? JSON.parse(t) : null; } catch { b = t; }
    if (!r.ok) throw new Error((b && b.error) || ('Error ' + r.status));
    return b;
  }

  async function loadImageFromApi(url, signal) {
    const r = await requestRaw(url, { signal });
    if (!r.ok) throw new Error('No se pudo cargar el fondo de la plantilla (' + r.status + ').');
    const blob = await r.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('No se pudo decodificar la imagen de fondo.'));
        i.src = objUrl;
      });
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function loadOptionalLogo(companyName, signal) {
    if (!window.CompanyTemplates || typeof window.CompanyTemplates.forCompany !== 'function') return null;
    const c = window.CompanyTemplates.forCompany(companyName);
    const paths = (c && c.assets && c.assets.logo) || [];
    for (let i = 0; i < paths.length; i++) {
      if (signal && signal.aborted) return null;
      try {
        const img = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error('logo missing'));
          im.src = paths[i];
        });
        return img;
      } catch { /* try next extension */ }
    }
    return null;
  }

  function captureLegacyHandlers() {
    if (state.legacyHandlers) return;
    state.legacyHandlers = {
      companyOnChange: $('artwork-company') ? $('artwork-company').onchange : null,
      templateOnChange: $('artwork-template') ? $('artwork-template').onchange : null,
      refreshOnClick: $('artwork-refresh') ? $('artwork-refresh').onclick : null,
      downloadOnClick: $('artwork-download') ? $('artwork-download').onclick : null
    };
  }

  function restoreLegacyHandlers() {
    if (!state.legacyHandlers) return;
    if ($('artwork-company')) $('artwork-company').onchange = state.legacyHandlers.companyOnChange;
    if ($('artwork-template')) $('artwork-template').onchange = state.legacyHandlers.templateOnChange;
    if ($('artwork-refresh')) $('artwork-refresh').onclick = state.legacyHandlers.refreshOnClick;
    if ($('artwork-download')) $('artwork-download').onclick = state.legacyHandlers.downloadOnClick;
    const wrap = $('tpl-ui-template-wrap');
    if (wrap) wrap.remove();
    const warn = $('tpl-ui-warnings');
    if (warn) warn.remove();
  }

  function ensureTemplateSelector() {
    let wrap = $('tpl-ui-template-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'tpl-ui-template-wrap';
      wrap.className = 'mt-2';
      const lbl = document.createElement('label');
      lbl.htmlFor = 'tpl-ui-template';
      lbl.className = 'form-label';
      lbl.textContent = 'Plantilla visual';
      const sel = document.createElement('select');
      sel.id = 'tpl-ui-template';
      sel.className = 'form-select custom-input';
      wrap.append(lbl, sel);
      const prodSel = $('artwork-template');
      if (prodSel && prodSel.parentNode) prodSel.parentNode.insertBefore(wrap, prodSel.nextSibling);
    }
    return $('tpl-ui-template');
  }

  function ensureWarningsEl() {
    let el = $('tpl-ui-warnings');
    if (!el) {
      el = document.createElement('pre');
      el.id = 'tpl-ui-warnings';
      el.className = 'small text-warning mt-2';
      el.hidden = true;
      const status = $('artwork-status');
      if (status && status.parentNode) status.parentNode.insertBefore(el, status.nextSibling);
    }
    return el;
  }

  function setStatus(msg, isError) {
    const el = $('artwork-status');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isError ? '#b00020' : '';
  }

  function setWarnings(warnings) {
    const el = ensureWarningsEl();
    if (!warnings || !warnings.length) {
      el.textContent = '';
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = warnings.map((w) => `[${w.blockId || 'general'}${w.cell ? '/' + w.cell : ''}] ${w.reason}`).join('\n');
  }

  function cancelInFlight() {
    state.version++;
    if (state.abortController) {
      state.abortController.abort();
      state.abortController = null;
    }
  }

  function matchingTemplates(empresa, producto) {
    const target = companyNorm(empresa);
    return (state.templates || []).filter((t) => companyNorm(t.empresa) === target && t.producto === producto);
  }

  function buildCandidateRows(producto) {
    if (!state.prodData) return [];
    if (producto === 'pollos') {
      if (window.ChickenCatalog && typeof window.ChickenCatalog.rows === 'function') {
        return window.ChickenCatalog.rows(state.prodData, state.regionId).filter((r) => !r._missing);
      }
      return (state.prodData.pollos || [])
        .filter((r) => r.region_id === state.regionId)
        .map((r) => ({ producto: r.producto, presentacion: r.presentacion, precio: r.precio }));
    }
    if (window.PriceArtwork && typeof window.PriceArtwork.candidates === 'function') {
      return window.PriceArtwork.candidates(state.prodData, state.regionId).map((r) => ({
        key: r.tipo_huevo,
        label: r.tipo_huevo,
        tipo: r.tipo_huevo,
        docena: r.precio_docena,
        maple: r.precio_maple,
        cajon: r.precio_cajon,
        pallet: r.precio_pallet
      }));
    }
    return (state.prodData.huevos || [])
      .filter((r) => r.region_id === state.regionId && normal(r.lista_id) === 'GENERAL')
      .map((r) => ({
        key: r.tipo_huevo,
        label: r.tipo_huevo,
        tipo: r.tipo_huevo,
        docena: r.precio_docena,
        maple: r.precio_maple,
        cajon: r.precio_cajon,
        pallet: r.precio_pallet
      }));
  }

  function candidateKey(item, producto) {
    if (producto === 'pollos') return normal((item.producto || '') + '|' + (item.presentacion || ''));
    return normal(item.tipo || item.key || '');
  }

  function candidateLabel(item, producto) {
    if (producto === 'pollos') return (item.producto || '') + (item.presentacion ? ' · ' + item.presentacion : '');
    return item.label || item.tipo || '';
  }

  function buildRowSelections(template, producto) {
    const root = $('artwork-selections');
    if (!root) return;
    root.replaceChildren();
    const candidates = buildCandidateRows(producto);
    const tables = (template.blocks || []).filter((b) => b.type === 'table');

    tables.forEach((block) => {
      const group = document.createElement('div');
      group.className = 'mb-2';
      if (tables.length > 1) {
        const heading = document.createElement('div');
        heading.className = 'small fw-semibold text-muted mb-1';
        heading.textContent = block.id;
        group.appendChild(heading);
      }
      const defaults = Array.isArray(block.defaultProducts) ? block.defaultProducts : [];
      for (let r = 0; r < block.rows; r++) {
        const box = document.createElement('div');
        box.className = 'mb-1';
        const label = document.createElement('label');
        label.htmlFor = 'tpl-ui-row-' + block.id + '-' + r;
        label.className = 'form-label mb-1';
        label.textContent = (tables.length > 1 ? block.id + ' · ' : '') + 'fila ' + (r + 1);
        const sel = document.createElement('select');
        sel.id = label.htmlFor;
        sel.className = 'form-select custom-input';
        sel.dataset.blockId = block.id;
        sel.dataset.rowIndex = String(r);
        sel.add(new Option('No mostrar producto', ''));
        candidates.forEach((c) => {
          sel.add(new Option(candidateLabel(c, producto), candidateKey(c, producto)));
        });

        const defKey = defaults[r] ? normal(defaults[r]) : '';
        if (defKey) {
          const match = candidates.find((c) => candidateKey(c, producto) === defKey || normal(c.tipo || c.producto) === defKey);
          if (match) sel.value = candidateKey(match, producto);
        } else if (producto === 'pollos' && candidates[r]) {
          sel.value = candidateKey(candidates[r], producto);
        }

        sel.onchange = () => renderCurrentTemplate();
        box.append(label, sel);
        group.appendChild(box);
      }
      root.appendChild(group);
    });
  }

  function collectTableData(template, producto) {
    const candidates = buildCandidateRows(producto);
    const byKey = new Map(candidates.map((c) => [candidateKey(c, producto), c]));
    const tablesData = {};
    const tableBlocks = (template.blocks || []).filter((b) => b.type === 'table');

    for (const block of tableBlocks) {
      const selects = Array.from(document.querySelectorAll(`#artwork-selections select[data-block-id="${CSS.escape(block.id)}"]`))
        .sort((a, b) => Number(a.dataset.rowIndex) - Number(b.dataset.rowIndex));
      const chosenKeys = selects.map((s) => s.value).filter(Boolean);
      if (new Set(chosenKeys).size !== chosenKeys.length) {
        throw Object.assign(new Error('No repitas un producto en varias filas de "' + block.id + '".'), { isUserSelectionError: true });
      }
      tablesData[block.id] = selects.map((s) => (s.value ? (byKey.get(s.value) || null) : null));
    }

    const firstTable = tableBlocks[0];
    const flatRows = firstTable ? (tablesData[firstTable.id] || []) : candidates;
    return { tables: tablesData, rows: flatRows };
  }

  function resolveBranches(empresa) {
    if (window.PriceArtwork && typeof window.PriceArtwork.branches === 'function') {
      return window.PriceArtwork.branches(state.prodData, state.regionId, state.directory, empresa || undefined);
    }
    return [];
  }

  async function renderCurrentTemplate() {
    const tplSel = $('tpl-ui-template');
    const id = tplSel ? tplSel.value : '';
    if (!id) return;

    cancelInFlight();
    const myVersion = state.version;
    const ac = new AbortController();
    state.abortController = ac;
    const signal = ac.signal;

    const dlBtn = $('artwork-download');
    const preview = $('artwork-preview');
    if (dlBtn) dlBtn.disabled = true;
    setWarnings([]);

    try {
      setStatus('Cargando plantilla y tipografías…');
      const detailRes = await api('/api/plantillas/' + encodeURIComponent(id), signal);
      if (myVersion !== state.version || signal.aborted) return;

      const row = detailRes.data || detailRes;
      const template = row.template;
      template.id = String(row.id);
      state.currentTemplate = template;

      const empresa = $('artwork-company') ? $('artwork-company').value : template.empresa;
      const producto = $('artwork-template') && $('artwork-template').value === 'pollos' ? 'pollos' : 'huevos';
      const branches = resolveBranches(empresa);
      const tablePayload = collectTableData(template, producto);
      const region = (state.prodData.regiones || []).find((r) => r.region_id === state.regionId);

      await TemplateRenderer.loadFonts(template, document);
      if (myVersion !== state.version || signal.aborted) return;

      const bgImg = await loadImageFromApi('/api/plantillas/' + encodeURIComponent(id) + '/fondo', signal);
      if (myVersion !== state.version || signal.aborted) return;

      const assets = { background: bgImg };
      if ((template.blocks || []).some((b) => b.type === 'image' && b.field === 'logo')) {
        const logoImg = await loadOptionalLogo(empresa, signal);
        if (myVersion !== state.version || signal.aborted) return;
        if (logoImg) assets.logo = logoImg;
      }

      const data = {
        tables: tablePayload.tables,
        rows: tablePayload.rows,
        branches,
        region: { nombre: region?.nombre_region || '' }
      };

      const rendered = await TemplateRenderer.render({
        template,
        data,
        assets,
        canvasFactory: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
      });
      if (myVersion !== state.version || signal.aborted) return;

      preview.width = rendered.canvas.width;
      preview.height = rendered.canvas.height;
      preview.getContext('2d').drawImage(rendered.canvas, 0, 0);
      preview.hidden = false;
      state.currentCanvas = preview;
      setWarnings(rendered.warnings || []);

      if (dlBtn) dlBtn.disabled = false;
      setStatus(`${template.nombre || row.name} · ${rendered.canvas.width} × ${rendered.canvas.height} px · ${(rendered.warnings || []).length ? 'Revisá los avisos.' : 'Listo para descargar.'}`);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (myVersion !== state.version) return;
      if (err && err.isUserSelectionError) {
        if (preview) preview.hidden = true;
        if (dlBtn) dlBtn.disabled = true;
        setStatus(err.message, true);
        return;
      }
      const empresa = $('artwork-company') ? $('artwork-company').value : '';
      const producto = $('artwork-template') && $('artwork-template').value === 'pollos' ? 'pollos' : 'huevos';
      await fallbackToLegacy(empresa, producto);
    }
  }

  async function downloadPng() {
    const preview = state.currentCanvas || $('artwork-preview');
    const template = state.currentTemplate;
    if (!preview || !template || preview.hidden) return;
    const dlBtn = $('artwork-download');
    if (dlBtn) dlBtn.disabled = true;
    try {
      const blob = await new Promise((resolve, reject) => {
        preview.toBlob((val) => (val ? resolve(val) : reject(new Error('No se pudo generar el PNG.'))), 'image/png');
      });
      if (window.SocialArtwork && typeof window.SocialArtwork.verifyPngBlob === 'function') {
        const size = await window.SocialArtwork.verifyPngBlob(blob);
        setStatus(`PNG verificado: ${size.width} × ${size.height} px.`);
      }
      const region = (state.prodData && state.prodData.regiones || []).find((r) => r.region_id === state.regionId);
      const slug = companyNorm(template.empresa).toLowerCase() || 'plantilla';
      const rName = String(region?.nombre_region || state.regionId).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '-');
      const filename = `precios-${slug}-${template.producto}-${rName}-${new Date().toISOString().slice(0, 10)}-${preview.width}x${preview.height}.png`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      setStatus(err.message || 'No se pudo descargar el PNG.', true);
    } finally {
      if (dlBtn) dlBtn.disabled = false;
    }
  }

  async function fallbackToLegacy(empresa, producto) {
    cancelInFlight();
    restoreLegacyHandlers();
    const s = $('tpl-ui-status'); if (s) { s.textContent=''; s.style.color=''; }
    if (typeof artworkRegion !== 'undefined') artworkRegion = state.regionId;
    if (typeof artworkCompany !== 'undefined') artworkCompany = empresa || '';
    if ($('artwork-template')) $('artwork-template').value = producto === 'pollos' ? 'pollos' : 'costa';
    if (typeof window.refreshPriceArtwork === 'function') {
      await window.refreshPriceArtwork();
    }
  }

  async function onCompanyOrProductChange() {
    const empresa = $('artwork-company') ? $('artwork-company').value : '';
    const producto = $('artwork-template') && $('artwork-template').value === 'pollos' ? 'pollos' : 'huevos';
    const branches = resolveBranches(empresa);
    let matches = matchingTemplates(empresa, producto);
    if (window.TemplateEditorLogic && typeof window.TemplateEditorLogic.filterTemplatesForBranches === 'function') {
      const ranged = window.TemplateEditorLogic.filterTemplatesForBranches(matches, branches.length);
      if (ranged.length) matches = ranged;
    }
    if (!matches.length) {
      await fallbackToLegacy(empresa, producto);
      return;
    }

    const tplSel = ensureTemplateSelector();
    const prev = tplSel.value;
    tplSel.replaceChildren();
    matches.forEach((t) => tplSel.add(new Option(t.name + ' (#' + t.id + ')', String(t.id))));
    if (prev && matches.some((t) => String(t.id) === prev)) tplSel.value = prev;

    const desc = $('artwork-description');
    if (desc) desc.textContent = `${empresa || 'Empresa'} · Plantillas calibradas (${producto}). Podés asignar cada fila o elegir "No mostrar producto".`;

    const myVersion = ++state.version;
    const ac = new AbortController();
    state.abortController = ac;
    try {
      const detail = await api('/api/plantillas/' + encodeURIComponent(tplSel.value), ac.signal);
      if (myVersion !== state.version || ac.signal.aborted) return;
      const row = detail.data || detail;
      buildRowSelections(row.template, producto);
      tplSel.onchange = async () => {
        const v2 = ++state.version;
        const ac2 = new AbortController();
        state.abortController = ac2;
        try {
          const d2 = await api('/api/plantillas/' + encodeURIComponent(tplSel.value), ac2.signal);
          if (v2 !== state.version || ac2.signal.aborted) return;
          buildRowSelections((d2.data || d2).template, producto);
          await renderCurrentTemplate();
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          if (v2 === state.version) await fallbackToLegacy(empresa, producto);
        }
      };
      await renderCurrentTemplate();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (myVersion === state.version) {
        await fallbackToLegacy(empresa, producto);
      }
    }
  }

  async function loadAllData() {
    cancelInFlight();
    const myVersion = state.version;
    const ac = new AbortController();
    state.abortController = ac;
    const signal = ac.signal;

    const dlBtn = $('artwork-download');
    const refreshBtn = $('artwork-refresh');
    const preview = $('artwork-preview');
    if (dlBtn) dlBtn.disabled = true;
    if (refreshBtn) refreshBtn.disabled = true;
    if (preview) preview.hidden = true;
    if ($('artwork-page-picker')) $('artwork-page-picker').hidden = true;
    if ($('artwork-selections')) $('artwork-selections').replaceChildren();
    setWarnings([]);
    setStatus('Cargando precios y plantillas…');

    try {
      const [tplRes, prodRes, dirRes] = await Promise.all([
        api('/api/plantillas', signal).catch((e) => { if (e && e.name === 'AbortError') throw e; return { data: [] }; }),
        api('/api/productos', signal),
        api('/api/productos/sucursales', signal)
      ]);
      if (myVersion !== state.version || signal.aborted) return;

      state.templates = (tplRes && tplRes.data) || [];
      state.prodData = prodRes;
      state.directory = (dirRes && dirRes.data) || [];

      const region = (state.prodData.regiones || []).find((r) => r.region_id === state.regionId);
      if ($('artwork-region-name')) $('artwork-region-name').textContent = region?.nombre_region || 'Región no disponible';

      if (region && region.plantilla_imagen === 'No') {
        setStatus('Esta región está configurada como tabla personalizada. Podés generar el texto para publicar, pero no una imagen.', true);
        return;
      }

      state.companies = window.PriceArtwork && typeof window.PriceArtwork.companies === 'function'
        ? window.PriceArtwork.companies(state.prodData, state.regionId, state.directory)
        : [];

      const compSel = $('artwork-company');
      if (compSel) {
        const prevComp = compSel.value;
        compSel.replaceChildren();
        if (state.companies.length) state.companies.forEach((c) => compSel.add(new Option(c.name, c.empresa)));
        else compSel.add(new Option('Sin sucursales activas', ''));
        if (prevComp && state.companies.some((c) => c.empresa === prevComp)) compSel.value = prevComp;
        compSel.onchange = () => onCompanyOrProductChange().catch((e) => setStatus(e.message, true));
      }

      const prodSel = $('artwork-template');
      if (prodSel) {
        prodSel.replaceChildren();
        prodSel.add(new Option('Huevos', 'costa'));
        prodSel.add(new Option('Pollos', 'pollos'));
        prodSel.disabled = false;
        prodSel.value = state.productType === 'pollos' ? 'pollos' : 'costa';
        prodSel.onchange = () => onCompanyOrProductChange().catch((e) => setStatus(e.message, true));
      }

      if ($('artwork-refresh')) $('artwork-refresh').onclick = () => loadAllData();
      if ($('artwork-download')) $('artwork-download').onclick = () => downloadPng();

      await onCompanyOrProductChange();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (myVersion !== state.version) return;
      await fallbackToLegacy('', state.productType);
    } finally {
      if (refreshBtn && myVersion === state.version) refreshBtn.disabled = false;
    }
  }

  async function open(ctx) {
    const regionId = ctx && ctx.regionId;
    if (!regionId) {
      if (typeof productStatus === 'function') {
        productStatus('Seleccioná una región para generar su imagen.', true);
      } else {
        const s = $(ctx && ctx.statusEl) || $('products-status');
        if (s) { s.textContent = 'Seleccioná una región para generar su imagen.'; s.className = 'products-status is-error'; }
      }
      return;
    }
    const dlg = $('artwork-dialog');
    if (!dlg) return;

    captureLegacyHandlers();
    state.regionId = regionId;
    state.productType = ctx.productType === 'pollos' ? 'pollos' : 'huevos';

    if (!dlg.dataset.tplCloseBound) {
      dlg.dataset.tplCloseBound = '1';
      dlg.addEventListener('close', () => {
        cancelInFlight();
        restoreLegacyHandlers();
      });
    }

    dlg.showModal();
    await loadAllData();
  }

  window.TemplateArtworkUI = { open };
})();
