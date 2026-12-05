#!/usr/bin/env node
'use strict';

// Vincula automáticamente solo las zonas con UNA única sucursal candidata.
// Por defecto simula. Para aplicar:
//   node scripts/vincular-sucursales.js --aplicar --confirmar=SI

const { connect } = require('../services/branch-db');
const { runAudit } = require('../services/branches-audit');
const { normalize } = require('../services/branch-utils');

function hasFlag(name) {
  return process.argv.includes(name);
}

function confirmation() {
  const arg = process.argv.find(value => value.startsWith('--confirmar='));
  return arg ? arg.split('=').slice(1).join('=') : '';
}

async function ensureBackup(db) {
  await db.run('CREATE TABLE IF NOT EXISTS zonas_backup_pre_unificacion (LIKE zonas INCLUDING ALL)');
  await db.run(`INSERT INTO zonas_backup_pre_unificacion
    SELECT * FROM zonas
    WHERE NOT EXISTS (SELECT 1 FROM zonas_backup_pre_unificacion)`);
}

async function ensureAlias(db, zonaId, alias) {
  try {
    await db.run(
      'INSERT INTO zona_alias (zona_id, alias, alias_normalizado) VALUES (?, ?, ?) ON CONFLICT (alias_normalizado) DO NOTHING',
      [zonaId, alias, normalize(alias)]
    );
  } catch (err) {
    if (!/zona_alias/.test(err.message)) throw err;
  }
}

async function main() {
  const apply = hasFlag('--aplicar');
  if (apply && confirmation() !== 'SI') {
    throw new Error('Para aplicar los cambios agregá --confirmar=SI');
  }

  const db = await connect();
  try {
    const audit = await runAudit({ db });
    console.log(`Vinculables automáticamente: ${audit.autoLinkable.length}`);
    for (const item of audit.autoLinkable) {
      console.log(`  - ${item.zona} -> ${item.sucursal_nombre} (${item.sucursal_id})`);
    }
    console.log(`Comodines a marcar es_virtual: ${audit.wildcards.length}`);
    for (const item of audit.wildcards) console.log(`  - ${item.zona}`);

    if (!apply) {
      console.log('Simulación: no se escribió nada. Usá --aplicar --confirmar=SI para aplicar.');
      return;
    }

    await ensureBackup(db);
    let linked = 0;
    let virtuals = 0;
    for (const item of audit.autoLinkable) {
      await db.run(
        'UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ? WHERE id = ? AND sucursal_id IS NULL',
        [item.sucursal_id, item.sucursal_nombre, item.zona_id]
      );
      await ensureAlias(db, item.zona_id, item.zona);
      linked++;
    }
    for (const item of audit.wildcards) {
      try {
        await db.run('UPDATE zonas SET es_virtual = TRUE WHERE id = ?', [item.zona_id]);
        virtuals++;
      } catch (err) {
        if (!/es_virtual/.test(err.message)) throw err;
      }
    }
    console.log(`Aplicado: ${linked} vínculos y ${virtuals} comodines. Respaldo en zonas_backup_pre_unificacion.`);
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error('No se pudo vincular:', err.message);
  process.exitCode = 1;
});
