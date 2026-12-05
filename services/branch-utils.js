const WILDCARDS = new Set([
  'todos', 'todas', 'sin zona', 'sin sucursal', 'sin sucursales',
  'ninguna', 'ninguno', 'general', '-'
]);

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200b-\u200d\ufeff]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function isWildcard(value) {
  return WILDCARDS.has(normalize(value));
}

function branchLabel(branch) {
  return [branch?.empresa, branch?.ubicacion, branch?.direccion].filter(Boolean).join(' · ');
}

module.exports = { normalize, isWildcard, branchLabel, WILDCARDS };
