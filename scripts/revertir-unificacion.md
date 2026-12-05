# Revertir la unificación de sucursales

## Reversión rápida (sin tocar código)
1. En Render, poné `UNIFIED_BRANCHES=false` (o borrá la variable).
2. Reiniciá el servicio. La app vuelve al comportamiento anterior de inmediato.

## Reversión por fase
Cada fase está commiteada en `main` y etiquetada como `unificacion-fase1`, `unificacion-fase2` y `unificacion-fase3`.
1. `git revert <commit de la fase>` y push a `main`.
2. Si la fase agregó estructura, ejecutá su `.down.sql` en PostgreSQL (en orden inverso).
3. Reiniciá el servicio.

## Reversión total
1. `git revert --no-commit pre-unificacion..HEAD && git commit -m "revertir unificacion"` y push a `main`.
   No reescribas historia ni uses `git push --force`.
2. Ejecutá `db/migrations/001_sucursales_unificadas.down.sql`.
3. Si hace falta restaurar los vínculos originales de `zonas`:
   ```sql
   UPDATE zonas z
   SET sucursal_id = b.sucursal_id,
       sucursal_nombre = b.sucursal_nombre,
       es_virtual = COALESCE(b.es_virtual, FALSE)
   FROM zonas_backup_pre_unificacion b
   WHERE z.id = b.id;
   ```
4. Reiniciá el servicio.

El respaldo `zonas_backup_pre_unificacion` no se borra automáticamente: es la última copia de los vínculos originales.
