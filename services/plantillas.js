const getDb = require('../database');
const { validate } = require('../scripts/template-schema');

const MAX_BG_BYTES = 10 * 1024 * 1024;
const MIME_TO_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const EXT_TO_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

function detectImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.length >= 12 && buf.slice(0,4).toString('ascii') === 'RIFF' && buf.slice(8,12).toString('ascii') === 'WEBP') return 'image/webp';
  // SVG sniff (text/xml) => reject
  const head = buf.slice(0, 256).toString('utf8').trim().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

function sha256(buf) {
  return require('crypto').createHash('sha256').update(buf).digest('hex');
}

function sanitizeName(name) {
  return String(name || '').trim().slice(0, 120) || 'plantilla';
}

function normalizeTemplatePayload(payload) {
  const body = payload && typeof payload === 'object' ? payload : {};
  const template = body.template && typeof body.template === 'object' ? body.template : body;
  const v = validate(template);
  if (!v.ok) {
    const msg = v.errors.slice(0, 6).map(e => (e.blockId ? `[${e.blockId}] ` : '') + e.field + ': ' + e.message).join(' | ');
    const err = new Error('La plantilla no es válida: ' + msg);
    err.status = 400;
    throw err;
  }
  const name = sanitizeName(body.name || template.nombre || template.id);
  const empresa = String(body.empresa || template.empresa || '').trim();
  const producto = String(body.producto || template.producto || '').trim();
  if (!empresa) { const err = new Error('La empresa es obligatoria.'); err.status = 400; throw err; }
  if (!['huevos','pollos'].includes(producto)) { const err = new Error('El producto debe ser huevos o pollos.'); err.status = 400; throw err; }
  const outTemplate = v.template;
  outTemplate.empresa = empresa;
  outTemplate.producto = producto;
  outTemplate.nombre = name;
  return { name, empresa, producto, template: outTemplate };
}

async function listTemplates({ empresa, producto } = {}) {
  const db = await getDb();
  const where = []; const params = [];
  if (empresa) { where.push('LOWER(empresa)=LOWER(?)'); params.push(String(empresa).trim()); }
  if (producto) { where.push('LOWER(producto)=LOWER(?)'); params.push(String(producto).trim()); }
  const sql = `SELECT id, name, empresa, producto, schema_version, template_json->'branchRange' AS branch_range, background_mime, background_sha256, octet_length(background_bytes) AS background_size, created_at, updated_at
    FROM plantillas ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY empresa ASC, producto ASC, updated_at DESC, id DESC`;
  return await db.all(sql, params);
}

async function getTemplate(id, dbOverride) {
  const db = dbOverride || await getDb();
  const row = await db.get(`SELECT id, name, empresa, producto, schema_version, template_json, background_mime, background_sha256, octet_length(background_bytes) AS background_size, created_at, updated_at
    FROM plantillas WHERE id=?`, [id]);
  if (!row) return null;
  return { ...row, template: row.template_json, template_json: undefined };
}

async function createTemplate(payload, dbOverride) {
  const db = dbOverride || await getDb();
  const norm = normalizeTemplatePayload(payload);
  const res = await db.run(`INSERT INTO plantillas (name, empresa, producto, schema_version, template_json, created_at, updated_at)
    VALUES (?,?,?,?,?::jsonb, NOW(), NOW()) RETURNING id`,
    [norm.name, norm.empresa, norm.producto, Number(norm.template.schemaVersion||1), JSON.stringify(norm.template)]);
  const newId = res && res.rows && res.rows[0] ? res.rows[0].id : res.lastInsertRowid;
  return getTemplate(newId, db);
}

async function updateTemplate(id, payload, dbOverride) {
  const db = dbOverride || await getDb();
  const existing = await db.get('SELECT id FROM plantillas WHERE id=?', [id]);
  if (!existing) return null;
  const norm = normalizeTemplatePayload(payload);
  await db.run(`UPDATE plantillas SET name=?, empresa=?, producto=?, schema_version=?, template_json=?::jsonb, updated_at=NOW() WHERE id=?`,
    [norm.name, norm.empresa, norm.producto, Number(norm.template.schemaVersion||1), JSON.stringify(norm.template), id]);
  return getTemplate(id, db);
}

async function deleteTemplate(id, dbOverride) {
  const db = dbOverride || await getDb();
  const res = await db.run('DELETE FROM plantillas WHERE id=?', [id]);
  return Number(res && (res.rowCount !== undefined ? res.rowCount : res.changes)) > 0;
}

async function saveTemplateBackground(id, buf, dbOverride) {
  if (!Buffer.isBuffer(buf) || !buf.length) { const e=new Error('No se recibió ningún archivo.'); e.status=400; throw e; }
  if (buf.length > MAX_BG_BYTES) { const e=new Error('La imagen supera el máximo de 10 MB.'); e.status=413; throw e; }
  const mime = detectImageMime(buf);
  if (mime === 'image/svg+xml') { const e=new Error('SVG no está permitido. Usá PNG, JPG o WEBP.'); e.status=400; throw e; }
  if (!MIME_TO_EXT[mime]) { const e=new Error('Formato no soportado. Usá PNG, JPG o WEBP.'); e.status=400; throw e; }
  const db = dbOverride || await getDb();
  const existing = await db.get('SELECT id, template_json FROM plantillas WHERE id=?', [id]);
  if (!existing) return null;
  const hash = sha256(buf);
  const tpl = existing.template_json && typeof existing.template_json === 'object' ? { ...existing.template_json } : null;
  if (tpl) {
    tpl.background = { ...(tpl.background || {}), url: `/api/plantillas/${id}/fondo` };
    await db.run(`UPDATE plantillas SET background_bytes=?, background_mime=?, background_sha256=?, template_json=?::jsonb, updated_at=NOW() WHERE id=?`, [buf, mime, hash, JSON.stringify(tpl), id]);
  } else {
    await db.run(`UPDATE plantillas SET background_bytes=?, background_mime=?, background_sha256=?, updated_at=NOW() WHERE id=?`, [buf, mime, hash, id]);
  }
  return getTemplate(id, db);
}

async function getTemplateBackground(id) {
  const db = await getDb();
  const row = await db.get('SELECT id, background_bytes, background_mime, background_sha256, updated_at FROM plantillas WHERE id=?', [id]);
  if (!row || !row.background_bytes) return null;
  return { id: row.id, bytes: row.background_bytes, mime: row.background_mime || 'application/octet-stream', sha256: row.background_sha256 || '', updated_at: row.updated_at };
}

async function duplicateTemplate(id, { empresa, nombre } = {}, dbOverride) {
  const targetEmpresa = String(empresa || '').trim();
  if (!targetEmpresa) { const e = new Error('La empresa destino es obligatoria.'); e.status = 400; throw e; }
  const db = dbOverride || await getDb();
  const orig = await db.get(`SELECT id, name, empresa, producto, schema_version, template_json, background_bytes, background_mime, background_sha256
    FROM plantillas WHERE id=?`, [id]);
  if (!orig) return null;
  const tpl = orig.template_json && typeof orig.template_json === 'object' ? JSON.parse(JSON.stringify(orig.template_json)) : {};
  const newName = sanitizeName(nombre || `${orig.name} (${targetEmpresa})`);
  tpl.empresa = targetEmpresa;
  tpl.nombre = newName;
  const res = await db.run(`INSERT INTO plantillas (name, empresa, producto, schema_version, template_json, background_bytes, background_mime, background_sha256, created_at, updated_at)
    VALUES (?,?,?,?,?::jsonb,?,?,?, NOW(), NOW()) RETURNING id`,
    [newName, targetEmpresa, orig.producto, Number(orig.schema_version || 1), JSON.stringify(tpl), orig.background_bytes || null, orig.background_mime || null, orig.background_sha256 || null]);
  const newId = res && res.rows && res.rows[0] ? res.rows[0].id : res.lastInsertRowid;
  if (orig.background_bytes) {
    tpl.id = String(newId);
    tpl.background = { ...(tpl.background || {}), url: `/api/plantillas/${newId}/fondo` };
    await db.run('UPDATE plantillas SET template_json=?::jsonb, updated_at=NOW() WHERE id=?', [JSON.stringify(tpl), newId]);
  }
  return getTemplate(newId, db);
}

module.exports = {
  MAX_BG_BYTES, MIME_TO_EXT, EXT_TO_MIME,
  detectImageMime, sha256, sanitizeName, normalizeTemplatePayload,
  listTemplates, getTemplate, createTemplate, updateTemplate, deleteTemplate, duplicateTemplate,
  saveTemplateBackground, getTemplateBackground,
};
