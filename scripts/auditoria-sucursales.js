#!/usr/bin/env node
'use strict';

// Auditoría de solo lectura. No escribe en PostgreSQL ni en Google Sheets.
// Uso: node scripts/auditoria-sucursales.js
// Requiere DATABASE_URL, GOOGLE_SHEET_ID, GOOGLE_CREDENTIALS y, para regiones,
// PRODUCTS_SHEET_ID (o la planilla de productos por defecto del servicio).

const { Pool } = require('pg');
const branches = require('../services/product-branches');
const products = require('../services/products');
const { sheets } = require('../services/sheets');

const WILDCARDS = new Set([
  'todos', 'todas', 'sin zona', 'sin sucursal', 'sin sucursales',
  'ninguna', 'ninguno', 'general', '-'
]);

const norm = value => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u200b-\u200d\ufeff]/g, ' ')
  .trim()
  .replace(/\s+/g, ' ')
  .toLowerCase();

const isWildcard = nombre => WILDCARDS.has(norm(nombre));
const branchLabel = b => [b.empresa, b.ubicacion, b.direccion].filter(Boolean).join(' · ');

function createPool() {
  let connStr = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/publi_potage';
  connStr = connStr.replace(/&channel_binding=[^&]*/g, '').replace(/\?channel_binding=[^&]*&?/g, '?');
  const sslDisabled = /(\?|&)sslmode=disable/.test(connStr);
  return new Pool({
    connectionString: connStr,
    connectionTimeoutMillis: 10000,
    statement_timeout: 30000,
    ssl: sslDisabled ? false : (process.env.DATABASE_URL ? { rejectUnauthorized: false } : false)
  });
}

async function readZoneReferences(client, range) {
  const result = await client.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range,
    valueRenderOption: 'FORMATTED_VALUE'
  });
  const rows = result.data.values || [];
  const headerIdx = rows.findIndex(row => row.some(cell => norm(cell) === 'zona'));
  if (headerIdx < 0) return new Map();
  const zoneIdx = rows[headerIdx].findIndex(cell => norm(cell) === 'zona');
  const refs = new Map();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    if (!(row[0] || '').trim() || (row[0] || '').trim() === '__DELETED__') continue;
    const key = norm(row[zoneIdx]);
    if (!key) continue;
    const current = refs.get(key) || { name: String(row[zoneIdx] || '').trim(), count: 0 };
    current.count++;
    refs.set(key, current);
  }
  return refs;
}

function printSection(title, items) {
  console.log('\n' + title + ' (' + items.length + ')');
  if (!items.length) {
    console.log('  - sin registros');
    return;
  }
  for (const item of items) console.log('  - ' + item);
}

async function main() {
  if (!process.env.GOOGLE_CREDENTIALS || !process.env.GOOGLE_SHEET_ID) {
    throw new Error('Faltan GOOGLE_CREDENTIALS o GOOGLE_SHEET_ID en el entorno.');
  }
  const client = sheets();
  if (!client) throw new Error('Google Sheets no configurado.');

  const db = createPool();
  let zones, catalog, productData, pubRefs, groupRefs;
  try {
    [zones, catalog, productData, pubRefs, groupRefs] = await Promise.all([
      db.query('SELECT id, nombre, activo, sucursal_id, sucursal_nombre FROM zonas ORDER BY nombre ASC').then(r => r.rows),
      branches.read(),
      products.read(),
      readZoneReferences(client, 'Metricas!A:J'),
      readZoneReferences(client, 'Grupos!A:E')
    ]);
  } finally {
    await db.end();
  }

  const byId = new Map(catalog.map(b => [b.id, b]));
  const byName = new Map();
  for (const b of catalog) {
    const key = norm(b.ubicacion);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(b);
  }

  const occupied = new Map();
  for (const z of zones) if (z.sucursal_id) occupied.set(z.sucursal_id, z.nombre);

  const alreadyLinked = [];
  const autoLinkable = [];
  const ambiguous = [];
  const orphans = [];
  const wildcards = [];
  const badLinks = [];
  const rows = [];

  for (const z of zones) {
    const key = norm(z.nombre);
    const pubs = (pubRefs.get(key) || {}).count || 0;
    const groups = (groupRefs.get(key) || {}).count || 0;
    const row = { ...z, key, pubs, groups, branch: null };
    rows.push(row);

    if (isWildcard(z.nombre)) {
      wildcards.push(`${z.nombre} [publicaciones: ${pubs}, grupos: ${groups}]`);
      continue;
    }

    if (z.sucursal_id) {
      const branch = byId.get(z.sucursal_id);
      if (branch) {
        row.branch = branch;
        alreadyLinked.push(`${z.nombre} -> ${branch.ubicacion} (${z.sucursal_id}) [publicaciones: ${pubs}, grupos: ${groups}]`);
      } else {
        badLinks.push(`${z.nombre}: sucursal_id ${z.sucursal_id} ya no existe en el catálogo [publicaciones: ${pubs}, grupos: ${groups}]`);
      }
      continue;
    }

    const candidates = byName.get(key) || [];
    if (candidates.length === 1) {
      const branch = candidates[0];
      row.branch = branch;
      if (occupied.has(branch.id)) {
        ambiguous.push(`${z.nombre}: única coincidencia con ${branchLabel(branch)}, pero ya está vinculada a "${occupied.get(branch.id)}" [publicaciones: ${pubs}, grupos: ${groups}]`);
      } else {
        autoLinkable.push(`${z.nombre} -> ${branchLabel(branch)} (${branch.id}) [publicaciones: ${pubs}, grupos: ${groups}]`);
      }
    } else if (candidates.length > 1) {
      ambiguous.push(`${z.nombre}: ${candidates.length} candidatas -> ${candidates.map(branchLabel).join(' | ')} [publicaciones: ${pubs}, grupos: ${groups}]`);
    } else {
      orphans.push(`${z.nombre} [publicaciones: ${pubs}, grupos: ${groups}]`);
    }
  }

  const zoneNames = new Set(zones.map(z => norm(z.nombre)));
  const referenced = new Set();
  for (const z of zones) if (z.sucursal_id) referenced.add(z.sucursal_id);
  for (const b of catalog) if (zoneNames.has(norm(b.ubicacion))) referenced.add(b.id);
  const withoutZone = catalog
    .filter(b => !referenced.has(b.id))
    .map(b => `${branchLabel(b)} (${b.id})`);

  const priceRegions = new Set(
    [...(productData.huevos || []), ...(productData.carnes || [])].map(r => r.region_id)
  );
  const regionName = new Map((productData.regiones || []).map(r => [r.region_id, r.nombre_region || r.region_id]));
  const localesByBranch = new Map();
  for (const local of productData.locales || []) {
    if (!localesByBranch.has(local.local_id)) localesByBranch.set(local.local_id, []);
    localesByBranch.get(local.local_id).push(local.region_id);
  }

  const stateConflicts = [];
  for (const row of rows) {
    if (row.activo !== false || !row.branch) continue;
    for (const regionId of localesByBranch.get(row.branch.id) || []) {
      if (priceRegions.has(regionId)) {
        stateConflicts.push(`${row.nombre}: redes inactivo, pero ${row.branch.ubicacion} pertenece a la región ${regionName.get(regionId) || regionId} con precios`);
      }
    }
  }

  const configuredNames = new Set(zones.map(z => norm(z.nombre)));
  const unconfigured = [];
  const refNames = new Map();
  for (const refs of [pubRefs, groupRefs]) {
    for (const [key, ref] of refs) {
      if (configuredNames.has(key)) continue;
      const current = refNames.get(key) || { name: ref.name, pubs: 0, groups: 0 };
      refNames.set(key, current);
    }
  }
  for (const [key, current] of refNames) {
    current.pubs = (pubRefs.get(key) || {}).count || 0;
    current.groups = (groupRefs.get(key) || {}).count || 0;
    unconfigured.push(`${current.name} [publicaciones: ${current.pubs}, grupos: ${current.groups}]`);
  }

  console.log('=== AUDITORÍA DE SUCURSALES (SOLO LECTURA) ===');
  console.log(`Catálogo: ${catalog.length} sucursales | zonas: ${zones.length} | regiones: ${(productData.regiones || []).length} | locales: ${(productData.locales || []).length}`);

  printSection('(a1) Zonas ya vinculadas por sucursal_id', alreadyLinked);
  printSection('(a2) Zonas vinculables automáticamente (coincidencia única)', autoLinkable);
  printSection('(b) Zonas con 2 o más candidatas', ambiguous);
  printSection('(c) Zonas huérfanas (sin coincidencia en el catálogo)', orphans);
  printSection('(d) Comodines / nombres virtuales', wildcards);
  printSection('(e) Sucursales del catálogo sin zona', withoutZone);
  printSection('(f) Contradicciones de estado (redes inactivo y región con precios)', stateConflicts);
  printSection('(g) Referencias de publicaciones/grupos sin registro en zonas', unconfigured);
  if (badLinks.length) printSection('Vínculos sucursal_id inválidos', badLinks);
}

main().catch(err => {
  console.error('No se pudo completar la auditoría:', err.message);
  process.exitCode = 1;
});
