(function (root) {
  const FIELD_CATALOG = new Set([
    'egg.tipo', 'egg.docena', 'egg.maple', 'egg.cajon', 'egg.pallet',
    'chicken.producto', 'chicken.presentacion', 'chicken.precio',
    'region.nombre', 'date.hoy',
    'branch.ubicacion', 'branch.direccion', 'branch.contacto', 'branch.horario', 'branch.nombre', 'branch.empresa', 'branch.zona'
  ]);
  const BLOCK_TYPES = new Set(['table', 'text', 'branches', 'image']);
  const ALIGNS = new Set(['left', 'center', 'right']);
  const FORMATS = new Set(['money', 'text']);

  function err(errors, blockId, field, message) { errors.push({ blockId: blockId || null, field, message }); }
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
  function in01(v) { return isNum(v) && v >= 0 && v <= 1; }
  function asStr(v, d) { return typeof v === 'string' ? v : (d || ''); }
  function asNum(v, d) { return isNum(v) ? v : d; }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function normalizeStyle(style, defaults) {
    const s = isObj(style) ? style : {};
    const out = {
      font: asStr(s.font, defaults.font || 'Inter'),
      weight: asNum(s.weight, defaults.weight || 700),
      size: asNum(s.size, defaults.size || 0.035),
      color: asStr(s.color, defaults.color || '#24180e'),
      align: ALIGNS.has(s.align) ? s.align : (defaults.align || 'center'),
      lineHeight: asNum(s.lineHeight, defaults.lineHeight || 1.18)
    };
    if (defaults.fit !== undefined || s.fit !== undefined) out.fit = s.fit !== false;
    if (defaults.minSize !== undefined || s.minSize !== undefined) out.minSize = asNum(s.minSize, defaults.minSize || 0.018);
    if (defaults.maxLines !== undefined || s.maxLines !== undefined) out.maxLines = Math.max(1, Math.round(asNum(s.maxLines, defaults.maxLines || 1)));
    return out;
  }

  function validateBlock(raw, index, errors) {
    if (!isObj(raw)) { err(errors, null, 'blocks[' + index + ']', 'El bloque debe ser un objeto.'); return null; }
    const type = asStr(raw.type, '');
    const id = asStr(raw.id, 'block-' + (index + 1));
    if (!BLOCK_TYPES.has(type)) { err(errors, id, 'type', 'Tipo de bloque inválido: "' + type + '".'); return null; }
    const b = { id: id, type: type };

    if (type === 'table') {
      b.rows = Math.max(1, Math.round(asNum(raw.rows, 0)));
      if (!isNum(raw.rows) || raw.rows < 1) err(errors, id, 'rows', 'La tabla debe indicar una cantidad de filas mayor a 0.');
      b.defaultProducts = Array.isArray(raw.defaultProducts) ? raw.defaultProducts.map(function (v) { return asStr(v, ''); }) : [];
      b.colX = Array.isArray(raw.colX) ? raw.colX.map(Number) : [];
      b.rowY = Array.isArray(raw.rowY) ? raw.rowY.map(Number) : [];
      if (!b.colX.length || b.colX.some(function (v) { return !in01(v); })) err(errors, id, 'colX', 'colX debe ser una lista de coordenadas entre 0 y 1.');
      if (!b.rowY.length || b.rowY.some(function (v) { return !in01(v); })) err(errors, id, 'rowY', 'rowY debe ser una lista de coordenadas entre 0 y 1.');
      if (b.rowY.length !== b.rows) err(errors, id, 'rowY', 'rowY debe tener una posición por cada fila.');
      b.columns = Array.isArray(raw.columns) ? raw.columns.map(function (c, ci) {
        const col = isObj(c) ? c : {};
        const field = asStr(col.field, '');
        if (!FIELD_CATALOG.has(field)) err(errors, id, 'columns[' + ci + '].field', 'Campo no permitido: "' + field + '".');
        return { field: field, align: ALIGNS.has(col.align) ? col.align : 'center', format: FORMATS.has(col.format) ? col.format : 'text', prefix: asStr(col.prefix, ''), suffix: asStr(col.suffix, '') };
      }) : [];
      if (!b.columns.length) err(errors, id, 'columns', 'La tabla debe tener al menos una columna.');
      if (b.colX.length !== b.columns.length) err(errors, id, 'colX', 'colX debe tener una posición por cada columna.');
      b.style = normalizeStyle(raw.style, { font: 'Inter', weight: 700, size: 0.035, color: '#24180e', align: 'center', fit: true, minSize: 0.018 });
      b.overrides = isObj(raw.overrides) ? clone(raw.overrides) : {};
      for (const key of Object.keys(b.overrides)) {
        const ov = b.overrides[key];
        if (!/^r\d+c\d+$/.test(key) || !isObj(ov)) { err(errors, id, 'overrides.' + key, 'El override debe usar clave r{fila}c{columna} y un objeto.'); continue; }
        const rr = Number(key.match(/^r(\d+)c/)[1]);
        const cc = Number(key.match(/c(\d+)$/)[1]);
        if (rr < 1 || rr > b.rows) err(errors, id, 'overrides.' + key, 'La fila del override no existe.');
        if (cc < 1 || cc > b.columns.length) err(errors, id, 'overrides.' + key, 'La columna del override no existe.');
        b.overrides[key] = { dx: asNum(ov.dx, 0), dy: asNum(ov.dy, 0) };
        if (ALIGNS.has(ov.align)) b.overrides[key].align = ov.align;
        if (isNum(ov.size)) b.overrides[key].size = ov.size;
        if (typeof ov.color === 'string') b.overrides[key].color = ov.color;
      }
      b.emptyRow = asStr(raw.emptyRow, 'dash');
      b.maxWidth = isNum(raw.maxWidth) ? raw.maxWidth : 0.18;
    }

    if (type === 'text') {
      b.field = asStr(raw.field, '');
      b.text = asStr(raw.text, '');
      if (!b.field && !b.text) err(errors, id, 'field', 'El bloque de texto debe tener "field" o "text".');
      if (b.field && !FIELD_CATALOG.has(b.field)) err(errors, id, 'field', 'Campo no permitido: "' + b.field + '".');
      b.x = asNum(raw.x, NaN); b.y = asNum(raw.y, NaN);
      if (!in01(b.x) || !in01(b.y)) err(errors, id, 'x/y', 'Las coordenadas x/y deben estar entre 0 y 1.');
      b.maxWidth = asNum(raw.maxWidth, 0.8);
      if (!isNum(raw.maxWidth) || raw.maxWidth <= 0 || raw.maxWidth > 1) err(errors, id, 'maxWidth', 'maxWidth debe ser un número entre 0 y 1.');
      b.style = normalizeStyle(raw.style, { font: 'Inter', weight: 700, size: 0.04, color: '#24180e', align: 'left', fit: true, minSize: 0.018, maxLines: 1 });
      b.format = FORMATS.has(raw.format) ? raw.format : 'text';
      b.prefix = asStr(raw.prefix, '');
      b.suffix = asStr(raw.suffix, '');
    }

    if (type === 'branches') {
      const r = isObj(raw.rect) ? raw.rect : {};
      b.rect = { x: asNum(r.x, NaN), y: asNum(r.y, NaN), w: asNum(r.w, NaN), h: asNum(r.h, NaN) };
      for (const k of ['x', 'y', 'w', 'h']) if (!in01(b.rect[k])) err(errors, id, 'rect.' + k, 'rect.' + k + ' debe estar entre 0 y 1.');
      if (in01(b.rect.x) && in01(b.rect.w) && b.rect.x + b.rect.w > 1.001) err(errors, id, 'rect', 'El rectángulo de sucursales se sale del ancho.');
      if (in01(b.rect.y) && in01(b.rect.h) && b.rect.y + b.rect.h > 1.001) err(errors, id, 'rect', 'El rectángulo de sucursales se sale del alto.');
      b.template = asStr(raw.template, '{ubicacion}\n{direccion} · {contacto}');
      b.compactTemplate = asStr(raw.compactTemplate, '{ubicacion} · {contacto}');
      b.compactAbove = Math.max(0, Math.round(asNum(raw.compactAbove, 3)));
      b.style = normalizeStyle(raw.style, { font: 'Inter', weight: 600, size: 0.028, color: '#6e3b20', align: 'center', fit: true, minSize: 0.014, maxLines: 20 });
      b.gap = asNum(raw.gap, 0.012);
    }

    if (type === 'image') {
      b.field = asStr(raw.field, '');
      b.src = asStr(raw.src, '');
      if (!b.field && !b.src) err(errors, id, 'field', 'El bloque de imagen debe tener "field" o "src".');
      const r = isObj(raw.rect) ? raw.rect : {};
      b.rect = { x: asNum(r.x, NaN), y: asNum(r.y, NaN), w: asNum(r.w, NaN), h: asNum(r.h, NaN) };
      for (const k of ['x', 'y', 'w', 'h']) if (!in01(b.rect[k])) err(errors, id, 'rect.' + k, 'rect.' + k + ' debe estar entre 0 y 1.');
      b.fit = asStr(raw.fit, 'contain');
    }
    return b;
  }

  function validate(input) {
    const errors = [];
    if (!isObj(input)) return { ok: false, errors: [{ blockId: null, field: 'template', message: 'La plantilla debe ser un objeto JSON.' }], template: null };
    const t = clone(input);
    const out = {
      schemaVersion: Math.max(1, Math.round(asNum(t.schemaVersion, 1))),
      id: asStr(t.id, ''),
      empresa: asStr(t.empresa, ''),
      producto: asStr(t.producto, ''),
      nombre: asStr(t.nombre, ''),
      background: isObj(t.background) ? { url: asStr(t.background.url, ''), w: asNum(t.background.w, 0), h: asNum(t.background.h, 0) } : { url: '', w: 0, h: 0 },
      output: isObj(t.output) ? { w: Math.round(asNum(t.output.w, 2240)), h: Math.round(asNum(t.output.h, 1880)) } : { w: 2240, h: 1880 },
      fonts: Array.isArray(t.fonts) ? t.fonts.map(function (f) { return { family: asStr(f && f.family, 'Inter'), weight: asNum(f && f.weight, 700), style: asStr(f && f.style, 'normal'), url: asStr(f && f.url, '') }; }).filter(function (f) { return !!f.family; }) : [],
      blocks: []
    };

    if (!out.id) err(errors, null, 'id', 'La plantilla debe tener un id.');
    if (!out.empresa) err(errors, null, 'empresa', 'La plantilla debe indicar la empresa.');
    if (!['huevos', 'pollos'].includes(out.producto)) err(errors, null, 'producto', 'El producto debe ser "huevos" o "pollos".');
    if (!out.background.url) err(errors, null, 'background.url', 'La plantilla debe tener una imagen de fondo.');
    if (!(out.background.w > 0) || !(out.background.h > 0)) err(errors, null, 'background', 'El fondo debe indicar ancho y alto reales en píxeles.');
    if (!(out.output.w > 0) || !(out.output.h > 0)) err(errors, null, 'output', 'La salida debe indicar ancho y alto en píxeles.');
    if (t.branchRange !== undefined && t.branchRange !== null) {
      if (!isObj(t.branchRange)) {
        err(errors, null, 'branchRange', 'branchRange debe ser un objeto con min/max.');
      } else {
        const min = t.branchRange.min === null || t.branchRange.min === undefined || t.branchRange.min === '' ? null : Math.round(Number(t.branchRange.min));
        const max = t.branchRange.max === null || t.branchRange.max === undefined || t.branchRange.max === '' ? null : Math.round(Number(t.branchRange.max));
        if (min !== null && (!Number.isFinite(min) || min < 0)) err(errors, null, 'branchRange.min', 'El mínimo de sedes debe ser >= 0.');
        if (max !== null && (!Number.isFinite(max) || max < 0)) err(errors, null, 'branchRange.max', 'El máximo de sedes debe ser >= 0.');
        if (min !== null && max !== null && min > max) err(errors, null, 'branchRange', 'El mínimo de sedes no puede superar al máximo.');
        if (min !== null || max !== null) out.branchRange = { min: min, max: max };
      }
    }
    if (!Array.isArray(t.blocks) || !t.blocks.length) err(errors, null, 'blocks', 'La plantilla debe tener al menos un bloque.');
    else out.blocks = t.blocks.map(function (b, i) { return validateBlock(b, i, errors); }).filter(Boolean);

    return { ok: errors.length === 0, errors: errors, template: out };
  }

  const api = { FIELD_CATALOG: Array.from(FIELD_CATALOG), validate: validate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TemplateSchema = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
