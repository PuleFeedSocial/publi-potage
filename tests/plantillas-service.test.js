const test = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../services/plantillas');

test('detectImageMime detects png/jpg/webp and rejects svg', () => {
  assert.equal(svc.detectImageMime(Buffer.from([0x89,0x50,0x4E,0x47,0,0,0,0,0,0,0,0])), 'image/png');
  assert.equal(svc.detectImageMime(Buffer.from([0xFF,0xD8,0xFF,0xE0,0,0,0,0,0,0,0,0])), 'image/jpeg');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  assert.equal(svc.detectImageMime(webp), 'image/webp');
  assert.equal(svc.detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'image/svg+xml');
  assert.equal(svc.detectImageMime(Buffer.from('not an image')), null);
});

test('normalizeTemplatePayload validates and normalizes', () => {
  const payload = {
    name: 'Mi plantilla',
    empresa: 'Potage',
    producto: 'huevos',
    template: {
      schemaVersion: 1, id: 'x', empresa: 'Potage', producto: 'huevos', nombre: 'x',
      background: { url: '/api/plantillas/1/fondo', w: 940, h: 788 },
      output: { w: 2240, h: 1880 },
      fonts: [],
      blocks: [{ type:'text', id:'t1', field:'region.nombre', x:0.5, y:0.1, maxWidth:0.8, style:{ font:'Inter', weight:700, size:0.04, color:'#000', align:'center' } }]
    }
  };
  const norm = svc.normalizeTemplatePayload(payload);
  assert.equal(norm.empresa, 'Potage');
  assert.equal(norm.producto, 'huevos');
  assert.equal(norm.template.blocks[0].type, 'text');
});

test('normalizeTemplatePayload rejects invalid template', () => {
  assert.throws(() => svc.normalizeTemplatePayload({ empresa:'Potage', producto:'huevos', template: { id:'x' } }), /no es v/);
});
