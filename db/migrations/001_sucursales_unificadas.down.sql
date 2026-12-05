-- Reversión de la Fase 1. El respaldo zonas_backup_pre_unificacion se conserva
-- a propósito: es la última copia de seguridad de los vínculos originales.
DROP TABLE IF EXISTS zona_alias;
ALTER TABLE zonas DROP COLUMN IF EXISTS es_virtual;
