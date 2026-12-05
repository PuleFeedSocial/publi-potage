#!/usr/bin/env node
'use strict';

// Restaura solo sucursal_id, sucursal_nombre y es_virtual desde el respaldo.
// Uso: node scripts/deshacer-vinculos.js

const { connect } = require('../services/branch-db');

async function hasColumn(db, table, column) {
  const row = await db.get(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?',
    [table, column]
  );
  return !!row;
}

async function main() {
  const db = await connect();
  try {
    const backup = await db.get("SELECT to_regclass('zonas_backup_pre_unificacion') AS name");
    if (!backup || !backup.name) throw new Error('No existe zonas_backup_pre_unificacion.');
    const virtual = await hasColumn(db, 'zonas_backup_pre_unificacion', 'es_virtual');
    const zoneVirtual = await hasColumn(db, 'zonas', 'es_virtual');
    const setVirtual = virtual && zoneVirtual
      ? ', es_virtual = COALESCE(b.es_virtual, FALSE)'
      : (zoneVirtual ? ', es_virtual = FALSE' : '');
    const result = await db.run(`UPDATE zonas z
      SET sucursal_id = b.sucursal_id, sucursal_nombre = b.sucursal_nombre${setVirtual}
      FROM zonas_backup_pre_unificacion b
      WHERE z.id = b.id`);
    console.log(`Restaurados ${result.rowCount} registros desde zonas_backup_pre_unificacion.`);
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error('No se pudieron deshacer los vínculos:', err.message);
  process.exitCode = 1;
});
