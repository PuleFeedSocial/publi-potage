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
    if (id === null) return res.status(400).json({ error: 'Identificador inv?lido.' });
    const row = await svc.getTemplate(id);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.get('/:id/fondo', requirePermission('view_productos'), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inv?lido.' });
    const bg = await svc.getTemplateBackground(id);
    if (!bg) return res.status(404).json({ error: 'La plantilla no tiene fondo.' });
    const etag = '"' + (bg.sha256 || String(id)) + '"';
    res.set('Content-Type', bg.mime);
    res.set('Cache-Control', 'private, max-age=0, must-revalidate');
    res.set('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    return res.send(Buffer.from(bg.bytes));
  } catch (e) { return handle(res, e); }
});

router.post('/', requireAdmin, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Datos inv?lidos.' });
    const row = await svc.createTemplate(req.body);
    return res.status(201).json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.put('/:id', requireAdmin, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inv?lido.' });
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Datos inv?lidos.' });
    const row = await svc.updateTemplate(id, req.body);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inv?lido.' });
    const ok = await svc.deleteTemplate(id);
    if (!ok) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ ok: true });
  } catch (e) { return handle(res, e); }
});

router.post('/:id/fondo', requireAdmin, express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'], limit: '10mb' }), async (req, res) => {
  try {
    const id = integerId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Identificador inv?lido.' });
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const row = await svc.saveTemplateBackground(id, buf);
    if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    return res.json({ data: row });
  } catch (e) { return handle(res, e); }
});

module.exports = router;
