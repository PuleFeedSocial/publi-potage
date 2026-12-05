const getDb = require('../database');
const products = require('./products');
const { normalize, branchLabel, isWildcard } = require('./branch-utils');

function enabled() {
  return String(process.env.UNIFIED_BRANCHES || '').toLowerCase() === 'true';
}

function invalidate() {
  try { require('./branches-unified').invalidate(); } catch {}
}

function warning(warnings, step, err) {
  const message = err && err.message ? err.message : String(err);
  console.error(`Unificación de sucursales (${step}):`, message);
  warnings.push(`${step}: ${message}`);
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

async function findZone(db, nombre) {
  try {
    return await db.get(
      `SELECT z.id, z.nombre, z.sucursal_id, z.es_virtual
       FROM zonas z LEFT JOIN zona_alias a ON a.zona_id = z.id
       WHERE z.nombre = ? OR a.alias_normalizado = ? LIMIT 1`,
      [nombre, normalize(nombre)]
    );
  } catch {
    return await db.get('SELECT id, nombre, sucursal_id FROM zonas WHERE nombre = ? LIMIT 1', [nombre]);
  }
}

async function setZoneActive(db, branchId, activo) {
  await db.run('UPDATE zonas SET activo = ? WHERE sucursal_id = ?', [activo !== false, branchId]);
}

async function ensureZoneForBranch(db, { nombre, branchId, branchName, activo }) {
  const linked = await db.get('SELECT id, nombre FROM zonas WHERE sucursal_id = ?', [branchId]);
  if (linked) {
    if (!nombre || isWildcard(nombre) || normalize(nombre) === normalize(linked.nombre)) {
      await db.run('UPDATE zonas SET sucursal_nombre = ?, activo = ? WHERE id = ?', [branchName, activo !== false, linked.id]);
      if (nombre && !isWildcard(nombre)) await insertAlias(db, linked.id, nombre);
      return linked;
    }
    const target = await findZone(db, nombre);
    if (target && Number(target.id) !== Number(linked.id)) {
      if (target.sucursal_id && target.sucursal_id !== branchId) {
        throw new Error(`El registro de redes "${target.nombre}" ya está vinculado a otra sucursal.`);
      }
      if (target.es_virtual === true) throw new Error(`"${target.nombre}" es un comodín y no puede vincularse.`);
      await db.run('UPDATE zonas SET sucursal_id = NULL, sucursal_nombre = NULL WHERE id = ?', [linked.id]);
      await db.run(
        'UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ?, activo = ? WHERE id = ?',
        [branchId, branchName, activo !== false, target.id]
      );
      return target;
    }
    if (target) {
      await db.run('UPDATE zonas SET sucursal_nombre = ?, activo = ? WHERE id = ?', [branchName, activo !== false, linked.id]);
      await insertAlias(db, linked.id, nombre);
      return linked;
    }
    // La zona elegida no existe: se crea y se mueve el vínculo desde la anterior.
    await db.run('UPDATE zonas SET sucursal_id = NULL, sucursal_nombre = NULL WHERE id = ?', [linked.id]);
    try {
      const inserted = await db.get(
        'INSERT INTO zonas (nombre, sucursal_id, sucursal_nombre, activo) VALUES (?, ?, ?, ?) RETURNING id, nombre',
        [nombre, branchId, branchName, activo !== false]
      );
      if (inserted) await insertAlias(db, inserted.id, nombre);
      return inserted;
    } catch (err) {
      await db.run('UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ? WHERE id = ?', [branchId, branchName, linked.id]);
      throw err;
    }
  }
  if (!nombre || isWildcard(nombre)) {
    await setZoneActive(db, branchId, activo);
    return null;
  }

  const existing = await findZone(db, nombre);
  if (existing) {
    if (existing.sucursal_id && existing.sucursal_id !== branchId) {
      throw new Error(`El registro de redes "${existing.nombre}" ya está vinculado a otra sucursal.`);
    }
    if (existing.es_virtual === true) throw new Error(`"${existing.nombre}" es un comodín y no puede vincularse.`);
    await db.run(
      'UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ?, activo = ? WHERE id = ?',
      [branchId, branchName, activo !== false, existing.id]
    );
    await insertAlias(db, existing.id, existing.nombre);
    return existing;
  }

  const inserted = await db.get(
    'INSERT INTO zonas (nombre, sucursal_id, sucursal_nombre, activo) VALUES (?, ?, ?, ?) RETURNING id, nombre',
    [nombre, branchId, branchName, activo !== false]
  );
  if (inserted) await insertAlias(db, inserted.id, nombre);
  return inserted;
}

async function remapZones(db, before, after) {
  const occupied = await db.get('SELECT nombre FROM zonas WHERE sucursal_id = ? AND sucursal_id <> ?', [after.id, before.id]);
  if (occupied) throw new Error(`La nueva identidad ya está vinculada a "${occupied.nombre}".`);
  const result = await db.run(
    'UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ? WHERE sucursal_id = ?',
    [after.id, branchLabel(after), before.id]
  );
  return result.rowCount;
}

async function syncBranchCreate({ branch, zona, regionId }) {
  const warnings = [];
  if (!enabled()) return warnings;
  try {
    const db = await getDb();
    await ensureZoneForBranch(db, {
      nombre: zona, branchId: branch.id, branchName: branchLabel(branch), activo: branch.activo
    });
  } catch (err) {
    warning(warnings, 'perfil de redes', err);
  }
  try {
    if (regionId) await products.moveLocalToRegion(branch.id, branch.ubicacion, regionId);
  } catch (err) {
    warning(warnings, 'región', err);
  }
  invalidate();
  return warnings;
}

async function syncBranchUpdate({ before, after, zona, regionId }) {
  const warnings = [];
  if (!enabled()) return warnings;
  let db;
  try {
    db = await getDb();
  } catch (err) {
    warning(warnings, 'base de datos', err);
    return warnings;
  }
  if (before.id !== after.id) {
    try {
      await remapZones(db, before, after);
    } catch (err) {
      warning(warnings, 'vínculo de redes', err);
    }
    try {
      await products.remapLocalBranch(before.id, after.id, after.ubicacion);
    } catch (err) {
      warning(warnings, 'vínculo de región', err);
    }
  }
  try {
    await ensureZoneForBranch(db, {
      nombre: zona, branchId: after.id, branchName: branchLabel(after), activo: after.activo
    });
  } catch (err) {
    warning(warnings, 'perfil de redes', err);
  }
  try {
    if (regionId) await products.moveLocalToRegion(after.id, after.ubicacion, regionId);
  } catch (err) {
    warning(warnings, 'región', err);
  }
  invalidate();
  return warnings;
}

async function syncBranchDelete({ branch }) {
  const warnings = [];
  if (!enabled()) return warnings;
  try {
    const db = await getDb();
    await db.run('UPDATE zonas SET sucursal_id = NULL, sucursal_nombre = NULL, activo = FALSE WHERE sucursal_id = ?', [branch.id]);
  } catch (err) {
    warning(warnings, 'desvincular redes', err);
  }
  invalidate();
  return warnings;
}

module.exports = { enabled, syncBranchCreate, syncBranchUpdate, syncBranchDelete };
