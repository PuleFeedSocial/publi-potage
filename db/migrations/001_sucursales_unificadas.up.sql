-- Fase 1: estructura aditiva para unificar sucursales. No modifica datos existentes.
ALTER TABLE zonas ADD COLUMN IF NOT EXISTS es_virtual BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS zona_alias (
  id SERIAL PRIMARY KEY,
  zona_id INTEGER NOT NULL REFERENCES zonas(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  alias_normalizado TEXT NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_zona_alias_zona ON zona_alias (zona_id);

-- Respaldo completo, creado una sola vez y nunca sobrescrito por la aplicación.
CREATE TABLE IF NOT EXISTS zonas_backup_pre_unificacion (LIKE zonas INCLUDING ALL);
INSERT INTO zonas_backup_pre_unificacion
SELECT * FROM zonas
WHERE NOT EXISTS (SELECT 1 FROM zonas_backup_pre_unificacion);

-- Cada nombre histórico queda como alias. El nombre original no se sustituye.
INSERT INTO zona_alias (zona_id, alias, alias_normalizado)
SELECT id, nombre,
  lower(regexp_replace(translate(trim(nombre), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN'), '\s+', ' ', 'g'))
FROM zonas
ON CONFLICT (alias_normalizado) DO NOTHING;
