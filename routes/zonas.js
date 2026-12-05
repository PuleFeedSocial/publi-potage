const express = require('express');
const router = express.Router();
const getDb = require('../database');
const { authenticate, requirePermission } = require('../middleware/auth');
const branches = require('../services/product-branches');
const { normalize } = require('../services/branch-utils');

function unifiedEnabled() {
  return String(process.env.UNIFIED_BRANCHES || '').toLowerCase() === 'true';
}

function invalidateUnified() {
  try { require('../services/branches-unified').invalidate(); } catch {}
}

async function insertAlias(db, zonaId, alias) {
  try {
    await db.run(
      'INSERT INTO zona_alias (zona_id, alias, alias_normalizado) VALUES (?, ?, ?) ON CONFLICT (alias_normalizado) DO NOTHING',
      [zonaId, alias, normalize(alias)]
    );
  } catch (err) {
    if (!/zona_alias/.test(err.message)) throw err;
  }
}

function linkError(status, message) {
  return Object.assign(new Error(message), { status, publicMessage: true });
}

// Links are explicit: marketing names remain the historical keys in Sheets.
async function resolveLink(body, current = {}) {
  if (!Object.hasOwn(body, 'sucursal_id')) return [current.sucursal_id || null, current.sucursal_nombre || null];
  const id = body.sucursal_id;
  if (id === null || id === '') return [null, null];
  if (typeof id !== 'string' || !/^SUC-[a-f0-9]{24}$/.test(id)) throw linkError(400, 'Sucursal inválida.');
  if (id === current.sucursal_id) return [id, current.sucursal_nombre];
  let directory;
  try { directory = await branches.read(); }
  catch { throw linkError(503, 'No se pudo verificar el catálogo de sucursales. Reintentá antes de vincular.'); }
  const matches = directory.filter(b => b.id === id);
  if (matches.length !== 1) throw linkError(409, 'La sucursal no existe o está duplicada en el catálogo.');
  const b = matches[0];
  return [id, [b.empresa,b.ubicacion,b.direccion].filter(Boolean).join(' · ')];
}

router.get('/sucursales', authenticate, requirePermission('edit_zonas'), async (req,res) => {
  try { res.json({data:await branches.read()}); }
  catch { res.status(503).json({error:'No se pudo cargar el catálogo. Las asociaciones existentes se conservan.'}); }
});

router.get('/', authenticate, requirePermission(['view_zonas', 'view_dashboard', 'view_grupos', 'view_sucursales']), async (req, res) => {
  try {
    const db = await getDb();
    let rows;
    try {
      rows = await db.all('SELECT id, nombre, activo, created_at, sucursal_id, sucursal_nombre, es_virtual FROM zonas ORDER BY nombre ASC');
    } catch {
      rows = await db.all('SELECT id, nombre, activo, created_at, sucursal_id, sucursal_nombre FROM zonas ORDER BY nombre ASC');
    }
    res.json({ data: rows, unified: unifiedEnabled() });
  } catch (err) {
    console.error('Error al consultar sucursales de redes:', err);
    res.status(500).json({ error: 'No se pudieron consultar las sucursales de redes.' });
  }
});

router.post('/', authenticate, requirePermission('edit_zonas'), async (req, res) => {
  try {
    const db = await getDb();
    const { nombre } = req.body;
    if (typeof nombre !== 'string' || !nombre.trim() || nombre.length > 120) return res.status(400).json({ error: 'El nombre de la sucursal de redes es obligatorio.' });
    const [branchId,branchName] = await resolveLink(req.body);
    await db.run('INSERT INTO zonas (nombre, sucursal_id, sucursal_nombre) VALUES (?, ?, ?)', [nombre.trim(),branchId,branchName]);
    if (unifiedEnabled()) {
      try {
        const inserted = await db.get('SELECT id FROM zonas WHERE nombre = ? LIMIT 1', [nombre.trim()]);
        if (inserted) await insertAlias(db, inserted.id, nombre.trim());
      } catch (err) {
        console.error('No se pudo registrar el alias de la sucursal de redes:', err.message);
      }
    }
    invalidateUnified();
    res.status(201).json({ message: 'Sucursal de redes agregada correctamente.' });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Ese nombre o sucursal ya está registrado en redes.' });
    if (err.publicMessage) return res.status(err.status).json({ error: err.message });
    console.error('Error al crear una sucursal de redes:', err);
    res.status(500).json({ error: 'No se pudo crear la sucursal de redes.' });
  }
});

router.delete('/:id', authenticate, requirePermission('edit_zonas'), async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'ID inválido.' });
    await db.run('DELETE FROM zonas WHERE id = ?', [id]);
    invalidateUnified();
    res.json({ message: 'Sucursal de redes eliminada.' });
  } catch (err) {
    console.error('Error al eliminar una sucursal de redes:', err);
    res.status(500).json({ error: 'No se pudo eliminar la sucursal de redes.' });
  }
});

router.put('/:id', authenticate, requirePermission('edit_zonas'), async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'ID inválido.' });
    const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
    if (!nombre || nombre.length > 120) return res.status(400).json({ error: 'El nombre debe tener entre 1 y 120 caracteres.' });
    const current = await db.get('SELECT nombre, sucursal_id, sucursal_nombre FROM zonas WHERE id = ?', [id]);
    if (!current) return res.status(404).json({error:'Registro no encontrado.'});
    if (nombre !== current.nombre) return res.status(409).json({error:'El nombre histórico no puede cambiarse: vincular una sucursal conserva las publicaciones y grupos existentes.'});
    const [branchId,branchName] = await resolveLink(req.body,current);
    const activo = req.body.activo === false || req.body.activo === 'false' ? false : true;
    try {
      await db.run('UPDATE zonas SET activo = ?, sucursal_id = ?, sucursal_nombre = ? WHERE id = ?', [activo, branchId, branchName, id]);
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Esa sucursal ya está vinculada a otro registro de redes.' });
      throw err;
    }
    invalidateUnified();
    res.json({ message: 'Sucursal de redes actualizada correctamente.' });
  } catch (err) {
    if (err.publicMessage) return res.status(err.status).json({ error: err.message });
    console.error('Error al guardar una asociación de redes:', err);
    res.status(500).json({ error: 'No se pudo guardar la asociación.' });
  }
});

module.exports = router;
