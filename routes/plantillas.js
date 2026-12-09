const express = require('express');
const router = express.Router();
const { authenticate, requireAdmin, requirePermission } = require('../middleware/auth');
const { integerId, isPlainObject } = require('../services/validation');
const svc = require('../services/plantillas');

router.use(authenticate);

function handle(res, e) {
  if (e && e.status) return res.status(e.status).json({ error: e.message });
  console.error(e);
  return res.status(500).json({ error: 'Error interno del servidor.' });
}

router.get('/', requirePermission('view_productos'), async (req, res) => {
  try {
    const { empresa, producto } = req.query || {};
    const data = await svc.listTemplates({ empresa, producto });
    return res.json({ data });
  } catch (e) { return handle(res, e); }
});

router.get('/:id', requirePermission('view_productos'), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    const row = await svc.getTemplate(id);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.get('/:id/fondo', requirePermission('view_productos'), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    const bg = await svc.getTemplateBackground(id);
    if (!bg) return res.status(404).json({ error: 'La plantilla no tiene fondo.' });
    const etag = '"' + (bg.sha256 || String(id)) + '"';
    res.set('Content-Type', bg.mime);
    res.set('Cache-Control', 'private, max-age=0, must-revalidate');
    res.set('ETag', etag);
    const inm = String(req.headers['if-none-match'] || '').split(',').map(s => s.trim().replace(/^W\//, ''));
    if (inm.includes(etag)) return res.status(304).end();
    return res.send(Buffer.from(bg.bytes));
  } catch (e) { return handle(res, e); }
});

router.post('/', requireAdmin, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Datos inválidos.' });
    const row = await svc.createTemplate(req.body);
    return res.status(201).json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.put('/:id', requireAdmin, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Datos inválidos.' });
    const row = await svc.updateTemplate(id, req.body);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    const ok = await svc.deleteTemplate(id);
    if (!ok) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ ok: true });
  } catch (e) { return handle(res, e); }
});

router.post('/:id/duplicar', requireAdmin, express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Datos inválidos.' });
    const row = await svc.duplicateTemplate(id, req.body);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.status(201).json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.post('/:id/fondo', requireAdmin, express.raw({ type: () => true, limit: '10mb' }), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inválido.' });
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const row = await svc.saveTemplateBackground(id, buf);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'La imagen supera el máximo de 10 MB.' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
  return next(err);
});

module.exports = router;
