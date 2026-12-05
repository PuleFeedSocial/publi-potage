#!/usr/bin/env node
'use strict';

// Auditoría de solo lectura. No escribe en PostgreSQL ni en Google Sheets.
// Uso: node scripts/auditoria-sucursales.js
// El resultado completo queda en auditoria-resultado.json (raíz, ignorado por git).

const fs = require('fs');
const path = require('path');
const { connect } = require('../services/branch-db');
const { runAudit } = require('../services/branches-audit');

function line(label, items) {
  console.log(`${label}: ${items.length}`);
  for (const item of items.slice(0, 4)) console.log('  - ' + (item.zona || item.nombre || item.ubicacion || item));
  if (items.length > 4) console.log(`  ... y ${items.length - 4} más`);
}

async function main() {
  const db = await connect();
  try {
    const result = await runAudit({ db });
    const output = path.join(__dirname, '..', 'auditoria-resultado.json');
    fs.writeFileSync(output, JSON.stringify(result, null, 2));
    console.log('=== AUDITORÍA DE SUCURSALES (SOLO LECTURA) ===');
    console.log(`Catálogo: ${result.totals.catalog} | zonas: ${result.totals.zones} | regiones: ${result.totals.regions} | locales: ${result.totals.locales}`);
    line('(a1) Ya vinculadas por sucursal_id', result.alreadyLinked);
    line('(a2) Vinculables automáticamente (únicas)', result.autoLinkable);
    line('(b) Ambiguas (2+ candidatas)', result.ambiguous);
    line('(c) Huérfanas', result.orphans);
    line('(d) Comodines / virtuales', result.wildcards);
    line('(e) Catálogo sin zona', result.catalogWithoutZone);
    line('(f) Contradicciones de estado', result.stateConflicts);
    line('(g) Referencias sin registro en zonas', result.unconfiguredReferences);
    line('Vínculos inválidos', result.invalidLinks);
    line('Nombres normalizados repetidos', result.normalizedNameCollisions);
    console.log(`Resultado completo: ${output}`);
  } finally {
    await db.end();
  }
}

main().catch(err => {
  console.error('No se pudo completar la auditoría:', err.message);
  process.exitCode = 1;
});
