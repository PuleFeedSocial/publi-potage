const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-plantillas-unit';
const svc = require('../services/plantillas');
const { requireAdmin, requirePermission } = require('../middleware/auth');

function validPayload() {
  return {
    name: 'Mi plantilla',
    empresa: 'Potage SRL',
    producto: 'huevos',
    template: {
      schemaVersion: 1,
      id: 'x',
      empresa: 'Potage SRL',
      producto: 'huevos',
      nombre: 'Mi plantilla',
      background: { url: '/api/plantillas/1/fondo', w: 940, h: 788 },
      output: { w: 2240, h: 1880 },
      fonts: [],
      blocks: [{ type: 'text', id: 't1', field: 'region.nombre', x: 0.5, y: 0.1, maxWidth: 0.8, style: { font: 'Inter', weight: 700, size: 0.04, color: '#000', align: 'center' } }]
    }
  };
}

function makeMockDb() {
  const rows = new Map();
  let seq = 0;
  return {
    async run(sql, params) {
      if (/^INSERT INTO plantillas/i.test(sql)) {
        const id = ++seq;
        rows.set(id, {
          id,
          name: params[0],
          empresa: params[1],
          producto: params[2],
          schema_version: params[3],
          template_json: JSON.parse(params[4]),
          background_bytes: params.length >= 8 ? params[5] : null,
          background_mime: params.length >= 8 ? params[6] : null,
          background_sha256: params.length >= 8 ? params[7] : null,
          background_size: params.length >= 8 && params[5] ? params[5].length : 0
        });
        return { rows: [{ id }], rowCount: 1 };
      }
      if (/^UPDATE plantillas SET template_json/i.test(sql)) {
        const id = params[1];
        const row = rows.get(id);
        if (!row) return { rows: [], rowCount: 0 };
        row.template_json = JSON.parse(params[0]);
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE plantillas SET background_bytes/i.test(sql)) {
        const id = params[params.length - 1];
        const row = rows.get(id);
        if (!row) return { rows: [], rowCount: 0 };
        row.background_bytes = params[0];
        row.background_mime = params[1];
        row.background_sha256 = params[2];
        row.background_size = params[0].length;
        if (params.length === 5) row.template_json = JSON.parse(params[3]);
        return { rows: [], rowCount: 1 };
      }
      if (/^DELETE FROM plantillas/i.test(sql)) {
        const ok = rows.delete(params[0]);
        return { rows: [], rowCount: ok ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    async get(sql, params) {
      const row = rows.get(params[0]);
      return row ? { ...row } : null;
    }
  };
}

test('detectImageMime detects png/jpg/webp and rejects svg', () => {
  assert.equal(svc.detectImageMime(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/png');
  assert.equal(svc.detectImageMime(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  assert.equal(svc.detectImageMime(webp), 'image/webp');
  assert.equal(svc.detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'image/svg+xml');
  assert.equal(svc.detectImageMime(Buffer.from('<?xml version="1.0"?><svg></svg>')), 'image/svg+xml');
  assert.equal(svc.detectImageMime(Buffer.from('not an image')), null);
});

test('normalizeTemplatePayload validates and normalizes', () => {
  const norm = svc.normalizeTemplatePayload(validPayload());
  assert.equal(norm.empresa, 'Potage SRL');
  assert.equal(norm.producto, 'huevos');
  assert.equal(norm.template.blocks[0].type, 'text');
});

test('normalizeTemplatePayload rejects invalid template', () => {
  assert.throws(() => svc.normalizeTemplatePayload({ empresa: 'Potage', producto: 'huevos', template: { id: 'x' } }), /no es v[aá]lida/i);
});

test('createTemplate, saveTemplateBackground and deleteTemplate work with pg rows/rowCount', async () => {
  const db = makeMockDb();
  const created = await svc.createTemplate(validPayload(), db);
  assert.equal(created.id, 1);
  assert.equal(created.empresa, 'Potage SRL');

  const pngBuf = Buffer.from([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]);
  const updated = await svc.saveTemplateBackground(1, pngBuf, db);
  assert.equal(updated.background_mime, 'image/png');
  assert.equal(updated.template.background.url, '/api/plantillas/1/fondo');
  assert.equal(updated.background_sha256.length, 64);

  await assert.rejects(() => svc.saveTemplateBackground(1, Buffer.from('<svg></svg>'), db), /SVG no est/);
  await assert.rejects(() => svc.saveTemplateBackground(1, Buffer.alloc(svc.MAX_BG_BYTES + 1), db), /10 MB/);
  await assert.rejects(() => svc.saveTemplateBackground(1, Buffer.from('plain text here 123'), db), /Formato no soportado/);

  assert.equal(await svc.deleteTemplate(1, db), true);
  assert.equal(await svc.deleteTemplate(1, db), false);
});

test('permisos: requireAdmin bloquea usuarios no admin y permite admin', () => {
  let status = 200;
  let body = null;
  let called = false;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };

  requireAdmin({ user: { role: 'user' } }, res, () => { called = true; });
  assert.equal(status, 403);
  assert.equal(called, false);
  assert.match(body.error, /administrador/i);

  requireAdmin({ user: { role: 'admin' } }, res, () => { called = true; });
  assert.equal(called, true);
});

test('permisos: requirePermission(view_productos) permite admin sin DB', async () => {
  let called = false;
  await requirePermission('view_productos')({ user: { role: 'admin' } }, {}, () => { called = true; });
  assert.equal(called, true);
});

test('duplicateTemplate clona plantilla y fondo entre empresas', async () => {
  const db = makeMockDb();
  await svc.createTemplate(validPayload(), db);
  const pngBuf = Buffer.from([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]);
  await svc.saveTemplateBackground(1, pngBuf, db);

  const dup = await svc.duplicateTemplate(1, { empresa: 'Pluma Blanca SRL' }, db);
  assert.equal(dup.id, 2);
  assert.equal(dup.empresa, 'Pluma Blanca SRL');
  assert.equal(dup.template.empresa, 'Pluma Blanca SRL');
  assert.equal(dup.template.background.url, '/api/plantillas/2/fondo');
  assert.equal(dup.background_mime, 'image/png');
});
