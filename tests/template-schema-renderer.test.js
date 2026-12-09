const test = require('node:test');
const assert = require('node:assert/strict');
const schema = require('../scripts/template-schema');
const renderer = require('../scripts/template-renderer');

function baseTemplate() {
  return {
    schemaVersion: 1,
    id: 'potage-huevos-costa',
    empresa: 'Potage',
    producto: 'huevos',
    nombre: 'Potage huevos',
    background: { url: 'dev/fixtures/potage-huevos-fondo.png', w: 940, h: 788 },
    output: { w: 2240, h: 1880 },
    fonts: [],
    blocks: [
      {
        id: 'huevos-blancos', type: 'table', rows: 3, defaultProducts: ['B1', 'B2', 'B3'],
        colX: [0.11, 0.26, 0.42], rowY: [0.56, 0.65, 0.74],
        columns: [
          { field: 'egg.tipo', align: 'center', format: 'text' },
          { field: 'egg.maple', align: 'center', format: 'money' },
          { field: 'egg.cajon', align: 'center', format: 'money' }
        ],
        style: { font: 'Inter', weight: 700, size: 0.033, color: '#24180e', align: 'center', fit: true, minSize: 0.018 },
        maxWidth: 0.12, overrides: {}, emptyRow: 'dash'
      },
      {
        id: 'sucursales', type: 'branches', rect: { x: 0.04, y: 0.84, w: 0.92, h: 0.11 },
        template: '{ubicacion} - {direccion} · {contacto}', compactTemplate: '{ubicacion} · {contacto}', compactAbove: 3,
        gap: 0.008, style: { font: 'Inter', weight: 600, size: 0.024, color: '#6e3b20', align: 'center', fit: true, minSize: 0.013, lineHeight: 1.2, maxLines: 2 }
      }
    ]
  };
}

function makeCanvasFactory(opts) {
  const charW = (opts && opts.charW) || 0.6;
  return function (w, h) {
    const calls = [];
    const ctx = {
      font: '',
      textBaseline: 'middle',
      textAlign: 'center',
      fillStyle: '#000',
      clearRect() {},
      drawImage() { calls.push({ type: 'drawImage' }); },
      fillText(text) { calls.push({ type: 'text', text: String(text), font: ctx.font, fillStyle: ctx.fillStyle, textAlign: ctx.textAlign }); },
      measureText(text) {
        const m = String(ctx.font).match(/(\d+(?:\.\d+)?)px/);
        const size = m ? Number(m[1]) : 16;
        return { width: String(text).length * size * charW };
      }
    };
    return { width: w, height: h, getContext() { return ctx; }, __calls: calls, __ctx: ctx };
  };
}

test('template-schema: plantilla válida pasa y aplica defaults', () => {
  const res = schema.validate(baseTemplate());
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.template.output.w, 2240);
  assert.equal(res.template.output.h, 1880);
  assert.equal(res.template.blocks[0].columns[1].format, 'money');
  assert.equal(res.template.blocks[0].style.fit, true);
  assert.equal(res.template.blocks[1].compactAbove, 3);
});

test('template-schema: rechaza coordenadas fuera de rango y campo inválido', () => {
  const bad = baseTemplate();
  bad.blocks[0].colX = [1.2, 0.2, 0.3];
  bad.blocks[0].columns[0].field = 'egg.inventado';
  bad.producto = 'verduras';
  delete bad.background.url;
  const res = schema.validate(bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.field === 'colX'));
  assert.ok(res.errors.some(e => String(e.field).includes('field')));
  assert.ok(res.errors.some(e => e.field === 'producto'));
  assert.ok(res.errors.some(e => e.field === 'background.url'));
});

test('template-schema: defaults para bloque texto/imagen/branches', () => {
  const t = baseTemplate();
  t.blocks.push({ type: 'text', field: 'region.nombre', x: 0.5, y: 0.1, maxWidth: 0.8 });
  t.blocks.push({ type: 'image', field: 'logo', rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } });
  const res = schema.validate(t);
  assert.equal(res.ok, true);
  const text = res.template.blocks.find(b => b.type === 'text');
  const img = res.template.blocks.find(b => b.type === 'image');
  assert.equal(text.style.font, 'Inter');
  assert.equal(text.style.maxLines, 1);
  assert.equal(img.fit, 'contain');
});

test('renderer: fila sin producto dibuja em dash y no lanza', async () => {
  const tpl = baseTemplate();
  const canvas = makeCanvasFactory();
  const bg = { width: 940, height: 788 };
  const { warnings, canvas: out } = await renderer.render({
    template: tpl,
    data: { rows: [{ tipo: 'B1', maple: 4700, cajon: 56400 }], branches: [] },
    assets: { background: bg },
    canvasFactory: canvas
  });
  const texts = out.__calls.filter(c => c && c.type === 'text').map(c => c.text);
  assert.ok(texts.includes('—'));
  assert.ok(texts.includes('B1'));
  assert.equal(warnings.length, 0);
});

test('renderer: ajusta texto y emite warning si no entra', async () => {
  const tpl = baseTemplate();
  tpl.blocks = [{
    id: 't1', type: 'text', text: 'ESTE TEXTO ES DEMASIADO LARGO PARA ENTRAR', x: 0.5, y: 0.5, maxWidth: 0.05,
    style: { font: 'Inter', weight: 700, size: 0.05, color: '#000', align: 'center', fit: true, minSize: 0.04, maxLines: 1, lineHeight: 1.1 }
  }];
  const { warnings } = await renderer.render({
    template: tpl,
    data: {},
    assets: { background: { width: 100, height: 100 } },
    canvasFactory: makeCanvasFactory({ charW: 1 })
  });
  assert.ok(warnings.some(w => w.blockId === 't1' && /no entra/i.test(w.reason)));
});

test('renderer: falta fondo lanza error claro y sin fallback', async () => {
  await assert.rejects(
    () => renderer.render({ template: baseTemplate(), data: {}, assets: {}, canvasFactory: makeCanvasFactory() }),
    /Falta la imagen de fondo/
  );
});

test('renderer: branches usa formato compacto cuando supera compactAbove', async () => {
  const tpl = baseTemplate();
  tpl.blocks = [tpl.blocks[1]];
  const canvas = makeCanvasFactory();
  const { canvas: out } = await renderer.render({
    template: tpl,
    data: {
      branches: [
        { ubicacion: 'A', direccion: 'Dir A', contacto: '1' },
        { ubicacion: 'B', direccion: 'Dir B', contacto: '2' },
        { ubicacion: 'C', direccion: 'Dir C', contacto: '3' },
        { ubicacion: 'D', direccion: 'Dir D', contacto: '4' }
      ]
    },
    assets: { background: { width: 100, height: 100 } },
    canvasFactory: canvas
  });
  const texts = out.__calls.filter(c => c && c.type === 'text').map(c => c.text).join('\n');
  assert.match(texts, /A · 1/);
  assert.doesNotMatch(texts, /Dir A/);
});

test('renderer: formatea dinero AR y valida datos inválidos', () => {
  assert.equal(renderer._internals.money(4700), '$4.700');
  assert.throws(() => renderer._internals.money(NaN), /inválidos/);
});

test('template-schema: valida branchRange min/max y rechaza rango invertido', () => {
  const t = baseTemplate();
  t.branchRange = { min: 1, max: 3 };
  const ok = schema.validate(t);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.template.branchRange, { min: 1, max: 3 });

  const bad = baseTemplate();
  bad.branchRange = { min: 5, max: 2 };
  const errRes = schema.validate(bad);
  assert.equal(errRes.ok, false);
  assert.ok(errRes.errors.some(e => e.field === 'branchRange'));
});
