(function (root) {
  const Schema = (typeof module !== 'undefined' && module.exports) ? require('./template-schema') : root.TemplateSchema;
  const RegionData = (typeof module !== 'undefined' && module.exports) ? require('./region-data') : root.RegionData;

  function money(v) {
    if (RegionData && typeof RegionData.moneyARS === 'function') return RegionData.moneyARS(v);
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e10) throw Error('Hay precios inválidos. Revisalos antes de publicar.');
    return '$' + v.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  }
  function getPath(obj, path) {
    if (!path) return undefined;
    return path.split('.').reduce(function (acc, k) { return acc == null ? undefined : acc[k]; }, obj);
  }
  function resolveField(field, data, rowItem) {
    if (!field) return undefined;
    if (field === 'date.hoy') return new Date().toLocaleDateString('es-AR');
    if (rowItem && field.indexOf('egg.') === 0) return rowItem[field.slice(4)];
    if (rowItem && field.indexOf('chicken.') === 0) return rowItem[field.slice(8)];
    if (rowItem && field.indexOf('row.') === 0) return rowItem[field.slice(4)];
    if (rowItem && field.indexOf('branch.') === 0) return rowItem[field.slice(7)];
    return getPath(data, field);
  }
  function fmt(value, format) {
    if (value === null || value === undefined || value === '') return '';
    if (format === 'money') return money(Number(value));
    return String(value);
  }
  function setFont(ctx, style, sizePx) {
    const family = style.font || 'Inter';
    ctx.font = (style.weight || 700) + ' ' + sizePx + 'px "' + family + '", Inter, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = style.align || 'center';
    ctx.fillStyle = style.color || '#24180e';
  }
  function wrapLines(ctx, text, maxWidth, maxLines) {
    const raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!raw) return { lines: [''], truncated: false };
    const words = raw.split(' ');
    const lines = [];
    let line = '';
    let truncated = false;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const test = line ? (line + ' ' + word) : word;
      if (ctx.measureText(test).width <= maxWidth) {
        line = test;
      } else if (!line) {
        let chunk = '';
        for (let j = 0; j < word.length; j++) {
          const ch = word[j];
          const t2 = chunk + ch;
          if (ctx.measureText(t2).width <= maxWidth || !chunk) chunk = t2;
          else { lines.push(chunk); chunk = ch; if (lines.length >= maxLines) { truncated = true; return { lines: lines.slice(0, maxLines), truncated: true }; } }
        }
        line = chunk;
      } else {
        lines.push(line);
        line = word;
        if (lines.length === maxLines - 1) {
          const rest = [line].concat(words.slice(i + 1)).join(' ');
          lines.push(rest);
          // detect truncation: rest may not fit but we also mark truncated when words remain beyond maxLines
          const joined = lines.slice(0, maxLines).join(' ');
          truncated = joined.replace(/\s+/g,' ').trim() !== raw;
          return { lines: lines.slice(0, maxLines), truncated: truncated };
        }
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) { truncated = true; return { lines: lines.slice(0, maxLines), truncated: true }; }
    const joined = lines.join(' ').replace(/\s+/g,' ').trim();
    truncated = joined !== raw;
    return { lines: lines.slice(0, Math.max(1, maxLines)), truncated: truncated };
  }
  function fitText(ctx, text, style, maxWidthPx, maxHeightPx, outH) {
    const base = (style.size || 0.035) * outH;
    const min = (style.minSize || 0.018) * outH;
    const maxLines = Math.max(1, Math.round(style.maxLines || 1));
    const lineHFactor = style.lineHeight || 1.18;
    for (let size = base; size >= min; size -= Math.max(0.5, base * 0.03)) {
      setFont(ctx, style, size);
      const wrapped = wrapLines(ctx, text, maxWidthPx, maxLines);
      const lines = wrapped.lines;
      const lineH = size * lineHFactor;
      let widthOk = !wrapped.truncated;
      for (let i = 0; i < lines.length; i++) { if (ctx.measureText(lines[i]).width > maxWidthPx + 0.75) { widthOk = false; break; } }
      const heightOk = (lines.length * lineH) <= maxHeightPx + 0.75;
      if (widthOk && heightOk) return { ok: true, size: size, lines: lines, lineH: lineH };
    }
    setFont(ctx, style, min);
    const wrapped = wrapLines(ctx, text, maxWidthPx, maxLines);
    const lines = wrapped.lines;
    const lineH = min * lineHFactor;
    let widthOk = !wrapped.truncated;
    for (let i = 0; i < lines.length; i++) { if (ctx.measureText(lines[i]).width > maxWidthPx + 0.75) { widthOk = false; break; } }
    const heightOk = (lines.length * lineH) <= maxHeightPx + 0.75;
    return { ok: widthOk && heightOk, size: min, lines: lines, lineH: lineH };
  }

  function drawTextBlock(ctx, text, box, style, outH, warnings, meta) {
    const align = style.align || 'center';
    let chosen;
    if (style.fit === false) {
      const size = (style.size || 0.035) * outH;
      setFont(ctx, style, size);
      const maxLines = Math.max(1, Math.round(style.maxLines || 1));
      const wrapped = wrapLines(ctx, text, box.w, maxLines);
      const lines = wrapped.lines;
      const lineH = size * (style.lineHeight || 1.18);
      let widthOk = !wrapped.truncated;
      for (let i = 0; i < lines.length; i++) { if (ctx.measureText(lines[i]).width > box.w + 0.75) { widthOk = false; break; } }
      chosen = { size: size, lines: lines, lineH: lineH, ok: widthOk && (lines.length * lineH) <= box.h + 0.75 };
    } else {
      chosen = fitText(ctx, text, style, box.w, box.h, outH);
    }
    if (!chosen.ok) warnings.push({ blockId: meta.blockId, cell: meta.cell || null, reason: 'El texto no entra: "' + String(text) + '"' });
    setFont(ctx, style, chosen.size);
    ctx.textAlign = align;
    const totalH = chosen.lines.length * chosen.lineH;
    let y = box.y + (box.h - totalH) / 2 + chosen.lineH / 2;
    for (let i = 0; i < chosen.lines.length; i++) {
      let x = box.x;
      if (align === 'center') x = box.x + box.w / 2;
      else if (align === 'right') x = box.x + box.w;
      ctx.fillText(chosen.lines[i], x, y);
      y += chosen.lineH;
    }
  }

  function rowsForBlock(block, data) {
    if (data && data.tables && Array.isArray(data.tables[block.id])) return data.tables[block.id];
    if (data && data[block.id] && Array.isArray(data[block.id].rows)) return data[block.id].rows;
    return Array.isArray(data && data.rows) ? data.rows : [];
  }
  function renderTable(ctx, block, data, warnings, outW, outH) {
    const rowsData = rowsForBlock(block, data);
    for (let r = 0; r < block.rows; r++) {
      const rowItem = rowsData[r] || null;
      for (let c = 0; c < block.columns.length; c++) {
        const col = block.columns[c];
        const key = 'r' + (r + 1) + 'c' + (c + 1);
        const ov = block.overrides[key] || {};
        const style = Object.assign({}, block.style);
        if (ov.align) style.align = ov.align;
        if (typeof ov.size === 'number') style.size = ov.size;
        if (ov.color) style.color = ov.color;

        const rawVal = rowItem ? resolveField(col.field, data, rowItem) : undefined;
        let text;
        if (!rowItem) text = block.emptyRow === 'dash' ? '—' : '';
        else if (rawVal === undefined || rawVal === null || rawVal === '') text = '—';
        else text = (col.prefix || '') + fmt(rawVal, col.format) + (col.suffix || '');

        const cx = (block.colX[c] + (ov.dx || 0)) * outW;
        const cy = (block.rowY[r] + (ov.dy || 0)) * outH;
        const maxW = (block.maxWidth || 0.18) * outW;
        const maxH = ((style.size || block.style.size || 0.035) * 1.8) * outH;
        let boxX = cx - maxW / 2;
        if ((style.align || 'center') === 'left') boxX = cx;
        if ((style.align || 'center') === 'right') boxX = cx - maxW;
        drawTextBlock(ctx, text, { x: boxX, y: cy - maxH / 2, w: maxW, h: maxH }, style, outH, warnings, { blockId: block.id, cell: key });
      }
    }
  }

  function renderText(ctx, block, data, warnings, outW, outH) {
    let value = block.text;
    if (block.field) value = resolveField(block.field, data, null);
    if (value === undefined || value === null) value = '';
    const text = (block.prefix || '') + (block.format === 'money' && value !== '' ? money(Number(value)) : String(value)) + (block.suffix || '');
    const maxW = block.maxWidth * outW;
    const lineH = (block.style.size || 0.04) * (block.style.lineHeight || 1.18) * outH;
    const maxH = Math.max(lineH * 1.4, lineH * Math.max(1, block.style.maxLines || 1) * 1.2);
    const x = block.x * outW;
    const y = block.y * outH;
    const align = block.style.align || 'left';
    let boxX = x;
    if (align === 'center') boxX = x - maxW / 2;
    else if (align === 'right') boxX = x - maxW;
    drawTextBlock(ctx, text, { x: boxX, y: y - maxH / 2, w: maxW, h: maxH }, block.style, outH, warnings, { blockId: block.id, cell: null });
  }

  function renderBranches(ctx, block, data, warnings, outW, outH) {
    const branches = Array.isArray(data.branches) ? data.branches : [];
    const compact = branches.length > (block.compactAbove || 3);
    const rect = { x: block.rect.x * outW, y: block.rect.y * outH, w: block.rect.w * outW, h: block.rect.h * outH };
    const items = [];
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      const tpl = compact ? block.compactTemplate : block.template;
      const line = tpl.replace(/\{(\w+)\}/g, function (_, k) { return String(b[k] == null ? '' : b[k]); }).replace(/\s+·\s*$/g, '').replace(/\s+·\s*·\s*/g, ' · ').trim();
      if (line) items.push(line);
    }
    if (!items.length) return;

    const gap = (block.gap || 0.012) * outH;
    const base = (block.style.size || 0.028) * outH;
    const min = (block.style.minSize || 0.014) * outH;
    let chosen = null;
    for (let size = base; size >= min; size -= Math.max(0.5, base * 0.03)) {
      const style = Object.assign({}, block.style, { size: size / outH });
      const lineH = size * (block.style.lineHeight || 1.18);
      let total = 0;
      let ok = true;
      const laid = [];
      for (let i = 0; i < items.length; i++) {
        setFont(ctx, style, size);
        const wrapped = wrapLines(ctx, items[i], rect.w, Math.max(1, Math.round(block.style.maxLines || 3)));
        const lines = wrapped.lines;
        if (wrapped.truncated) ok = false;
        for (let j = 0; j < lines.length; j++) { setFont(ctx, style, size); if (ctx.measureText(lines[j]).width > rect.w + 0.75) ok = false; }
        const bh = lines.length * lineH;
        laid.push({ lines: lines, bh: bh, lineH: lineH, size: size });
        total += bh + gap;
      }
      total = Math.max(0, total - gap);
      if (!chosen) chosen = { laid: laid, total: total, size: size };
      if (ok && total <= rect.h + 0.75) { chosen = { laid: laid, total: total, size: size }; break; }
    }
    if (!chosen) return;
    if (chosen.total > rect.h + 0.75) warnings.push({ blockId: block.id, cell: null, reason: 'Las sucursales no entran en el bloque asignado.' });
    let y = rect.y + Math.max(0, (rect.h - chosen.total) / 2);
    for (let i = 0; i < chosen.laid.length; i++) {
      const item = chosen.laid[i];
      const style = Object.assign({}, block.style, { size: item.size / outH });
      setFont(ctx, style, item.size);
      ctx.textAlign = block.style.align || 'center';
      let ly = y + item.lineH / 2;
      for (let j = 0; j < item.lines.length; j++) {
        let x = rect.x;
        if ((block.style.align || 'center') === 'center') x = rect.x + rect.w / 2;
        else if ((block.style.align || 'center') === 'right') x = rect.x + rect.w;
        ctx.fillText(item.lines[j], x, ly);
        ly += item.lineH;
      }
      y += item.bh + gap;
      if (y > rect.y + rect.h + 1) break;
    }
  }

  function drawImageBlock(ctx, block, assets, warnings, outW, outH) {
    const img = (block.field && assets ? assets[block.field] : null) || (assets ? assets[block.id] : null) || (block.src && assets ? assets[block.src] : null);
    if (!img) { warnings.push({ blockId: block.id, cell: null, reason: 'No se encontró la imagen del bloque.' }); return; }
    const rect = { x: block.rect.x * outW, y: block.rect.y * outH, w: block.rect.w * outW, h: block.rect.h * outH };
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) { warnings.push({ blockId: block.id, cell: null, reason: 'La imagen del bloque no tiene dimensiones válidas.' }); return; }
    const scale = Math.min(rect.w / iw, rect.h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, rect.x + (rect.w - dw) / 2, rect.y + (rect.h - dh) / 2, dw, dh);
  }

  async function loadFonts(template, doc) {
    const documentRef = doc || (typeof document !== 'undefined' ? document : null);
    const fonts = (template && Array.isArray(template.fonts)) ? template.fonts : [];
    if (!fonts.length) {
      if (documentRef && documentRef.fonts && documentRef.fonts.load) {
        const results = await Promise.allSettled([
          documentRef.fonts.load('700 16px "Inter"'),
          documentRef.fonts.load('400 16px "Inter"'),
          documentRef.fonts.load('800 16px "Inter"')
        ]);
        const anyOk = results.some(function (r) { return r.status === 'fulfilled' && r.value && r.value.length > 0; });
        const hasInter = documentRef.fonts.check ? (documentRef.fonts.check('16px "Inter"') || documentRef.fonts.check('700 16px "Inter"')) : anyOk;
        // Don't fail hard if browser already has it; fail if clearly unavailable and load failed
        if (!anyOk && !hasInter) {
          // Try one more generic load; if fonts API exists but can't confirm, allow (canvas will fallback visually but we warned by behavior)
          // We fail clearly per spec when font cannot be loaded.
          throw new Error('No se pudo cargar la fuente "Inter". Verificá la carga de fuentes de la página.');
        }
      }
      return;
    }
    if (typeof FontFace === 'undefined' || !documentRef || !documentRef.fonts) {
      throw new Error('No se pueden cargar fuentes personalizadas en este entorno.');
    }
    for (let i = 0; i < fonts.length; i++) {
      const f = fonts[i];
      if (!f.url) continue;
      try {
        const face = new FontFace(f.family, 'url(' + f.url + ')', { weight: String(f.weight || 400), style: f.style || 'normal' });
        const loaded = await face.load();
        documentRef.fonts.add(loaded);
      } catch (e) {
        throw new Error('No se pudo cargar la fuente "' + f.family + '".');
      }
    }
  }

  async function render(input) {
    const opts = input || {};
    const validation = Schema ? Schema.validate(opts.template) : { ok: true, errors: [], template: opts.template };
    if (!validation.ok) {
      const msg = validation.errors.map(function (e) { return (e.blockId ? '[' + e.blockId + '] ' : '') + e.field + ': ' + e.message; }).join(' | ');
      throw new Error('Plantilla inválida: ' + msg);
    }
    const template = validation.template;
    const outW = template.output.w;
    const outH = template.output.h;
    const canvas = opts.canvasFactory ? opts.canvasFactory(outW, outH) : null;
    if (!canvas) throw new Error('No se pudo crear el lienzo de renderizado.');
    if (typeof canvas.width === 'number') canvas.width = outW;
    if (typeof canvas.height === 'number') canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo obtener el contexto 2D del lienzo.');
    ctx.clearRect(0, 0, outW, outH);

    const bg = opts.assets && opts.assets.background;
    if (!bg) throw new Error('Falta la imagen de fondo de la plantilla.');
    ctx.drawImage(bg, 0, 0, outW, outH);

    const warnings = [];
    const data = opts.data || {};
    for (let i = 0; i < template.blocks.length; i++) {
      const block = template.blocks[i];
      if (block.type === 'table') renderTable(ctx, block, data, warnings, outW, outH);
      else if (block.type === 'text') renderText(ctx, block, data, warnings, outW, outH);
      else if (block.type === 'branches') renderBranches(ctx, block, data, warnings, outW, outH);
      else if (block.type === 'image') drawImageBlock(ctx, block, opts.assets || {}, warnings, outW, outH);
    }
    return { canvas: canvas, warnings: warnings };
  }

  const api = { render: render, loadFonts: loadFonts, _internals: { fitText: fitText, wrapLines: wrapLines, money: money, fmt: fmt, resolveField: resolveField } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TemplateRenderer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
