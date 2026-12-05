const getDb = require('../database');
const branches = require('./product-branches');
const products = require('./products');
const { sheets } = require('./sheets');
const { normalize } = require('./branch-utils');

const TTL = 60000;
let cache = null;
let cacheTime = 0;
let inflight = null;

function enabled() {
  return String(process.env.UNIFIED_BRANCHES || '').toLowerCase() === 'true';
}

function invalidate() {
  cache = null;
  cacheTime = 0;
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

function parseRefs(rows, kind) {
  const headerIdx = rows.findIndex(row => row.some(cell => normalize(cell) === 'zona'));
  if (headerIdx < 0) return new Map();
  const zoneIdx = rows[headerIdx].findIndex(cell => normalize(cell) === 'zona');
  const refs = new Map();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    if (!(row[0] || '').trim() || (row[0] || '').trim() === '__DELETED__') continue;
    const key = normalize(row[zoneIdx]);
    if (!key) continue;
    const current = refs.get(key) || { publicaciones: 0, grupos: 0 };
    current[kind]++;
    refs.set(key, current);
  }
  return refs;
}

async function readRefCounts() {
  const result = new Map();
  try {
    const client = sheets();
    if (!client) return result;
    const [metrics, groups] = await Promise.all([
      client.spreadsheets.values.get({
        spreadsheetId: process.env.GOOGLE_SHEET_ID, range: 'Metricas!A:J', valueRenderOption: 'FORMATTED_VALUE'
      }),
      client.spreadsheets.values.get({
        spreadsheetId: process.env.GOOGLE_SHEET_ID, range: 'Grupos!A:E', valueRenderOption: 'FORMATTED_VALUE'
      })
    ]);
    for (const source of [parseRefs(metrics.data.values || [], 'publicaciones'), parseRefs(groups.data.values || [], 'grupos')]) {
      for (const [key, ref] of source) {
        const current = result.get(key) || { publicaciones: 0, grupos: 0 };
        current.publicaciones += ref.publicaciones;
        current.grupos += ref.grupos;
        result.set(key, current);
      }
    }
  } catch (err) {
    console.error('No se pudieron leer publicaciones/grupos para la vista unificada:', err.message);
  }
  return result;
}

async function build() {
  const db = await getDb();
  const [zones, aliases, catalog] = await Promise.all([
    readZones(db), readAliases(db), branches.read()
  ]);

  let productData = { regiones: [], locales: [] };
  try {
    productData = await products.read();
  } catch (err) {
    console.error('No se pudo leer regiones para la vista unificada:', err.message);
  }
  const refCounts = await readRefCounts();

  const zoneById = new Map(zones.map(zone => [Number(zone.id), zone]));
  const aliasByZone = new Map();
  const aliasToZone = new Map();
  for (const alias of aliases) {
    if (!zoneById.has(Number(alias.zona_id))) continue;
    if (!aliasByZone.has(Number(alias.zona_id))) aliasByZone.set(Number(alias.zona_id), []);
    aliasByZone.get(Number(alias.zona_id)).push(alias.alias);
    if (!aliasToZone.has(alias.alias_normalizado)) aliasToZone.set(alias.alias_normalizado, Number(alias.zona_id));
  }
  for (const zone of zones) {
    const id = Number(zone.id);
    if (!aliasByZone.has(id)) aliasByZone.set(id, []);
    if (!aliasByZone.get(id).some(alias => normalize(alias) === normalize(zone.nombre))) aliasByZone.get(id).push(zone.nombre);
    if (!aliasToZone.has(normalize(zone.nombre))) aliasToZone.set(normalize(zone.nombre), id);
  }

  const zoneByBranch = new Map();
  for (const zone of zones) {
    if (zone.sucursal_id && !zoneByBranch.has(zone.sucursal_id)) zoneByBranch.set(zone.sucursal_id, zone);
  }

  const locationCounts = new Map();
  for (const branch of catalog) {
    const key = normalize(branch.ubicacion);
    locationCounts.set(key, (locationCounts.get(key) || 0) + 1);
  }

  const countForZone = zone => {
    const names = new Set((aliasByZone.get(Number(zone.id)) || [zone.nombre]).map(normalize));
    let publicaciones = 0;
    let grupos = 0;
    for (const key of names) {
      const counts = refCounts.get(key);
      if (!counts) continue;
      publicaciones += counts.publicaciones;
      grupos += counts.grupos;
    }
    return { publicaciones, grupos };
  };

  const regionNames = new Map((productData.regiones || []).map(row => [row.region_id, row.nombre_region || row.region_id]));
  const localesByBranch = new Map();
  for (const local of productData.locales || []) {
    if (!localesByBranch.has(local.local_id)) localesByBranch.set(local.local_id, local.region_id);
  }

  const claimed = new Set();
  const data = [];
  for (const branch of catalog) {
    let zone = zoneByBranch.get(branch.id) || null;
    if (!zone) {
      const key = normalize(branch.ubicacion);
      const zoneId = locationCounts.get(key) === 1 ? aliasToZone.get(key) : null;
      const candidate = zoneId ? zoneById.get(zoneId) : null;
      if (candidate && !candidate.es_virtual && (!candidate.sucursal_id || candidate.sucursal_id === branch.id) && !claimed.has(Number(candidate.id))) {
        zone = candidate;
      }
    }
    if (zone) claimed.add(Number(zone.id));
    const counts = zone ? countForZone(zone) : { publicaciones: 0, grupos: 0 };
    const aliasesFor = zone ? (aliasByZone.get(Number(zone.id)) || []) : [];
    const regionId = localesByBranch.get(branch.id) || null;
    data.push({
      id: branch.id,
      precio_id: branch.id,
      empresa: branch.empresa,
      ubicacion: branch.ubicacion,
      direccion: branch.direccion,
      contacto: branch.contacto,
      horario: branch.horario,
      zona: branch.zona,
      sucursal_activo: branch.activo !== false,
      activo: branch.activo !== false && (!zone || zone.activo !== false),
      es_virtual: false,
      zona_id: zone ? Number(zone.id) : null,
      nombre_redes: zone ? zone.nombre : null,
      alias: aliasesFor,
      sucursal_id: zone ? zone.sucursal_id : null,
      region_id: regionId,
      region_nombre: regionId ? (regionNames.get(regionId) || regionId) : null,
      publicaciones: counts.publicaciones,
      grupos: counts.grupos
    });
  }

  for (const zone of zones) {
    if (claimed.has(Number(zone.id))) continue;
    const counts = countForZone(zone);
    data.push({
      id: null,
      precio_id: null,
      empresa: null,
      ubicacion: null,
      direccion: null,
      contacto: null,
      horario: null,
      zona: null,
      sucursal_activo: null,
      activo: zone.activo !== false,
      es_virtual: zone.es_virtual === true,
      zona_id: Number(zone.id),
      nombre_redes: zone.nombre,
      alias: aliasByZone.get(Number(zone.id)) || [zone.nombre],
      sucursal_id: zone.sucursal_id || null,
      region_id: null,
      region_nombre: null,
      publicaciones: counts.publicaciones,
      grupos: counts.grupos
    });
  }

  data.sort((a, b) => String(a.nombre_redes || a.ubicacion || '').localeCompare(String(b.nombre_redes || b.ubicacion || ''), 'es'));
  return {
    data,
    regions: (productData.regiones || []).map(row => ({
      region_id: row.region_id,
      nombre_region: row.nombre_region || row.region_id,
      activa: row.activa
    })),
    unified: true,
    generatedAt: new Date().toISOString()
  };
}

async function list() {
  if (cache && Date.now() - cacheTime < TTL) return cache;
  if (!inflight) {
    inflight = build()
      .then(result => { cache = result; cacheTime = Date.now(); return result; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

function resolveByName(value) {
  if (!cache) return null;
  const key = normalize(value);
  return (cache.data || []).find(item =>
    (item.nombre_redes && normalize(item.nombre_redes) === key) ||
    (item.alias || []).some(alias => normalize(alias) === key) ||
    (item.ubicacion && normalize(item.ubicacion) === key)
  ) || null;
}

module.exports = { enabled, list, resolveByName, invalidate };
