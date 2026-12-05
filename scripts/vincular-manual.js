#!/usr/bin/env node
'use strict';

// Resuelve manualmente una zona ambigua:
//   node scripts/vincular-manual.js --zonaId=12 --sucursalId=SUC-...

const { connect } = require('../services/branch-db');
const branches = require('../services/product-branches');
const { branchLabel } = require('../services/branch-utils');

function option(name) {
  const arg = process.argv.find(value => value.startsWith(`--${name}=`));
  return arg ? arg.split('=').slice(1).join('=') : '';
}

async function ensureBackup(db) {
  await db.run('CREATE TABLE IF NOT EXISTS zonas_backup_pre_unificacion (LIKE zonas INCLUDING ALL)');
  await db.run(`INSERT INTO zonas_backup_pre_unificacion
    SELECT * FROM zonas
    WHERE NOT EXISTS (SELECT 1 FROM zonas_backup_pre_unificacion)`);
}

async function main() {
  const zonaId = Number(option('zonaId'));
  const sucursalId = option('sucursalId');
  if (!Number.isSafeInteger(zonaId) || zonaId < 1) throw new Error('Indicá --zonaId con un ID válido.');
  if (!/^SUC-[a-f0-9]{24}$/.test(sucursalId)) throw new Error('Indicá --sucursalId con formato SUC-...');

  const db = await connect();
  try {
    const zone = await db.get('SELECT id, nombre, sucursal_id FROM zonas WHERE id = ?', [zonaId]);
    if (!zone) throw new Error('La zona no existe.');
    const occupied = await db.get('SELECT nombre FROM zonas WHERE sucursal_id = ? AND id <> ?', [sucursalId, zonaId]);
    if (occupied) throw new Error(`La sucursal ya está vinculada a "${occupied.nombre}".`);
    const catalog = await branches.read();
    const matches = catalog.filter(branch => branch.id === sucursalId);
    if (matches.length !== 1) throw new Error('La sucursal no existe o está duplicada en el catálogo.');

    await ensureBackup(db);
    await db.run('UPDATE zonas SET sucursal_id = ?, sucursal_nombre = ? WHERE id = ?', [sucursalId, branchLabel(matches[0]), zonaId]);
    console.log(`Vinculada "${zone.nombre}" con ${branchLabel(matches[0])} (${sucursalId}).`);
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error('No se pudo vincular manualmente:', err.message);
  process.exitCode = 1;
});
