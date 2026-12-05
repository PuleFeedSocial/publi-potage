const branches = require('./product-branches');
const products = require('./products');
const { sheets } = require('./sheets');
const { normalize, isWildcard, branchLabel } = require('./branch-utils');

const PRICE_KINDS = ['huevos', 'carnes'];

function parseZoneRows(rows) {
  const headerIdx = rows.findIndex(row => row.some(cell => normalize(cell) === 'zona'));
  if (headerIdx < 0) return new Map();
  const zoneIdx = rows[headerIdx].findIndex(cell => normalize(cell) === 'zona');
  const refs = new Map();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    if (!(row[0] || '').trim() || (row[0] || '').trim() === '__DELETED__') continue;
    const key = normalize(row[zoneIdx]);
    if (!key) continue;
    const current = refs.get(key) || { nombre: String(row[zoneIdx] || '').trim(), publicaciones: 0, grupos: 0 };
    current.publicaciones++;
    refs.set(key, current);
  }
  return refs;
}

async function readZoneReferences(client, range, kind) {
  const result = await client.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range,
    valueRenderOption: 'FORMATTED_VALUE'
  });
  const refs = parseZoneRows(result.data.values || []);
  for (const ref of refs.values()) {
    const count = ref.publicaciones;
    ref.publicaciones = kind === 'publicaciones' ? count : 0;
    ref.grupos = kind === 'grupos' ? count : 0;
  }
  return refs;
}

async function readZones(db) {
  try {
    return await db.all('SELECT id, nombre, activo, sucursal_id, sucursal_nombre, es_virtual FROM zonas ORDER BY nombre ASC');
  } catch {
    return await db.all('SELECT id, nombre, activo, sucursal_id, sucursal_nombre FROM zonas ORDER BY nombre ASC');
  }
}

async function readAliases(db) {
  try {
    return await db.all('SELECT zona_id, alias, alias_normalizado FROM zona_alias ORDER BY id ASC');
  } catch {
    return [];
  }
}

async function runAudit({ db }) {
  if (!process.env.GOOGLE_CREDENTIALS || !process.env.GOOGLE_SHEET_ID) {
    throw new Error('Faltan GOOGLE_CREDENTIALS o GOOGLE_SHEET_ID en el entorno.');
  }
  const client = sheets();
  if (!client) throw new Error('Google Sheets no configurado.');

  const [zones, aliases, catalog, productData, pubRefs, groupRefs] = await Promise.all([
    readZones(db),
    readAliases(db),
    branches.read(),
    products.read(),
    readZoneReferences(client, 'Metricas!A:J', 'publicaciones'),
    readZoneReferences(client, 'Grupos!A:E', 'grupos')
  ]);

  const byId = new Map(catalog.map(b => [b.id, b]));
  const byLocation = new Map();
  for (const branch of catalog) {
    const key = normalize(branch.ubicacion);
    if (!byLocation.has(key)) byLocation.set(key, []);
    byLocation.get(key).push(branch);
  }

  const aliasNames = new Map();
  const aliasByZone = new Map();
  const aliasToZone = new Map();
  for (const alias of aliases) {
    if (!aliasByZone.has(alias.zona_id)) aliasByZone.set(alias.zona_id, []);
    aliasByZone.get(alias.zona_id).push(alias.alias);
    aliasNames.set(alias.alias_normalizado, alias.zona_id);
    if (!aliasToZone.has(alias.alias_normalizado)) aliasToZone.set(alias.alias_normalizado, alias.zona_id);
  }
  for (const zone of zones) {
    const key = normalize(zone.nombre);
    if (!aliasNames.has(key)) {
      aliasNames.set(key, zone.id);
      if (!aliasByZone.has(zone.id)) aliasByZone.set(zone.id, []);
      aliasByZone.get(zone.id).push(zone.nombre);
    }
    if (!aliasToZone.has(key)) aliasToZone.set(key, zone.id);
  }

  const occupied = new Map();
  for (const zone of zones) {
    if (zone.sucursal_id) occupied.set(zone.sucursal_id, zone.nombre);
  }

  const countsFor = zone => {
    const names = [zone.nombre, ...(aliasByZone.get(zone.id) || [])];
    let publicaciones = 0;
    let grupos = 0;
    for (const name of new Set(names.map(normalize))) {
      publicaciones += (pubRefs.get(name) || {}).publicaciones || 0;
      grupos += (groupRefs.get(name) || {}).grupos || 0;
    }
    return { publicaciones, grupos };
  };

  const alreadyLinked = [];
  const autoLinkable = [];
  const ambiguous = [];
  const orphans = [];
  const wildcards = [];
  const invalidLinks = [];
  const rows = [];
  const usedZoneIds = new Set();

  for (const zone of zones) {
    const counts = countsFor(zone);
    const row = { ...zone, ...counts, branch: null };
    rows.push(row);

    if (zone.es_virtual === true || isWildcard(zone.nombre)) {
      wildcards.push({ zona_id: zone.id, zona: zone.nombre, ...counts });
      continue;
    }

    if (zone.sucursal_id) {
      const branch = byId.get(zone.sucursal_id);
      if (branch) {
        row.branch = branch;
        usedZoneIds.add(zone.id);
        alreadyLinked.push({
          zona_id: zone.id, zona: zone.nombre, sucursal_id: zone.sucursal_id,
          sucursal_nombre: zone.sucursal_nombre || branchLabel(branch), ...counts
        });
      } else {
        invalidLinks.push({
          zona_id: zone.id, zona: zone.nombre, sucursal_id: zone.sucursal_id, ...counts
        });
      }
      continue;
    }

    const key = normalize(zone.nombre);
    let candidates = byLocation.get(key) || [];
    if (!candidates.length && aliasToZone.get(key) === zone.id) {
      const aliasesForZone = aliasByZone.get(zone.id) || [];
      for (const alias of aliasesForZone) {
        const matches = byLocation.get(normalize(alias)) || [];
        if (matches.length) candidates = matches;
      }
    }

    if (candidates.length === 1) {
      const branch = candidates[0];
      row.branch = branch;
      if (occupied.has(branch.id)) {
        ambiguous.push({
          zona_id: zone.id, zona: zone.nombre, candidatas: [branchLabel(branch)],
          motivo: `Ya está vinculada a "${occupied.get(branch.id)}"`, ...counts
        });
      } else {
        usedZoneIds.add(zone.id);
        autoLinkable.push({
          zona_id: zone.id, zona: zone.nombre, sucursal_id: branch.id,
          sucursal_nombre: branchLabel(branch), ...counts
        });
      }
    } else if (candidates.length > 1) {
      ambiguous.push({
        zona_id: zone.id, zona: zone.nombre,
        candidatas: candidates.map(branchLabel), ...counts
      });
    } else {
      orphans.push({ zona_id: zone.id, zona: zone.nombre, ...counts });
    }
  }

  const referenced = new Set();
  for (const zone of zones) {
    if (zone.sucursal_id) referenced.add(zone.sucursal_id);
  }
  for (const zone of zones) {
    if (zone.sucursal_id) continue;
    const candidates = byLocation.get(normalize(zone.nombre)) || [];
    if (candidates.length === 1) referenced.add(candidates[0].id);
  }

  const catalogWithoutZone = catalog
    .filter(branch => !referenced.has(branch.id))
    .map(branch => ({
      id: branch.id, empresa: branch.empresa, ubicacion: branch.ubicacion,
      direccion: branch.direccion
    }));

  const priceRegions = new Set(
    PRICE_KINDS.flatMap(kind => (productData[kind] || []).map(row => row.region_id))
  );
  const regionName = new Map((productData.regiones || []).map(row => [row.region_id, row.nombre_region || row.region_id]));
  const localesByBranch = new Map();
  for (const local of productData.locales || []) {
    if (!localesByBranch.has(local.local_id)) localesByBranch.set(local.local_id, []);
    localesByBranch.get(local.local_id).push(local.region_id);
  }

  const stateConflicts = [];
  for (const row of rows) {
    if (row.activo !== false || !row.branch) continue;
    for (const regionId of localesByBranch.get(row.branch.id) || []) {
      if (!priceRegions.has(regionId)) continue;
      stateConflicts.push({
        zona_id: row.id, zona: row.nombre, sucursal_id: row.branch.id,
        region_id: regionId, region_nombre: regionName.get(regionId) || regionId,
        publicaciones: row.publicaciones, grupos: row.grupos
      });
    }
  }

  const configured = new Set([...aliasNames.keys(), ...zones.map(z => normalize(z.nombre))]);
  const unconfigured = new Map();
  for (const refs of [pubRefs, groupRefs]) {
    for (const [key, ref] of refs) {
      if (configured.has(key)) continue;
      if (!unconfigured.has(key)) unconfigured.set(key, { nombre: ref.nombre, publicaciones: 0, grupos: 0 });
    }
  }
  for (const [key, item] of unconfigured) {
    item.publicaciones = (pubRefs.get(key) || {}).publicaciones || 0;
    item.grupos = (groupRefs.get(key) || {}).grupos || 0;
  }

  const namesByNormalized = new Map();
  for (const zone of zones) {
    const key = normalize(zone.nombre);
    if (!namesByNormalized.has(key)) namesByNormalized.set(key, []);
    namesByNormalized.get(key).push(zone.nombre);
  }
  const normalizedNameCollisions = [...namesByNormalized.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([normalized, names]) => ({ normalized, nombres: names }));

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      catalog: catalog.length, zones: zones.length,
      regions: (productData.regiones || []).length,
      locales: (productData.locales || []).length
    },
    alreadyLinked,
    autoLinkable,
    ambiguous,
    orphans,
    wildcards,
    catalogWithoutZone,
    stateConflicts,
    unconfiguredReferences: [...unconfigured.values()],
    invalidLinks,
    normalizedNameCollisions
  };
}

module.exports = { runAudit, readZoneReferences, parseZoneRows };
