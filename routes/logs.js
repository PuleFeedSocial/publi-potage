const express = require('express');
const getDb = require('../database');
const { authenticate, requireAdmin } = require('../middleware/auth');
const router = express.Router();

const ZONA_ARGENTINA = 'America/Argentina/Buenos_Aires';
// logs.created_at y calendario.realizado_en son TIMESTAMP sin zona: se guardan
// como UTC (el pool fuerza timezone=UTC). Hay que reinterpretarlos como UTC y
// recién entonces convertirlos a la fecha de Argentina.
const DIA_ARGENTINA_LOGS = `DATE((created_at AT TIME ZONE 'UTC') AT TIME ZONE '${ZONA_ARGENTINA}')`;
const DIA_ARGENTINA_JORNADA = `COALESCE(DATE((c.realizado_en AT TIME ZONE 'UTC') AT TIME ZONE '${ZONA_ARGENTINA}'), c.fecha)`;

function fechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return false;
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(anio, mes - 1, dia));
  return dt.getUTCFullYear() === anio && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === dia;
}

function agruparJornadas(rows) {
  const grupos = new Map();
  for (const row of rows) {
    const id = row.usuario_id != null ? String(row.usuario_id) : String(row.usuario_email || '').toLowerCase();
    const fecha = String(row.fecha || '');
    const key = `${fecha}|${id}`;
    if (!grupos.has(key)) {
      grupos.set(key, {
        fecha,
        usuario_id: row.usuario_id != null ? Number(row.usuario_id) : null,
        nombre: row.usuario_nombre || row.usuario_email || 'Usuario sin nombre',
        email: row.usuario_email || '',
        hora_inicio: '',
        hora_fin: '',
        ultima_realizacion: '',
        marcadores: [],
        tareas: []
      });
    }
    const jornada = grupos.get(key);
    const tarea = {
      id: row.id,
      titulo: row.titulo || 'Tarea sin título',
      tipo: row.tipo || 'tarea',
      hora: row.hora || '',
      hora_fin: row.hora_fin || '',
      realizado_en: row.realizado_en || '',
      realizado_por: row.realizado_por_nombre || ''
    };
    jornada.tareas.push(tarea);
    if (tarea.hora && (!jornada.hora_inicio || tarea.hora < jornada.hora_inicio)) jornada.hora_inicio = tarea.hora;
    if (tarea.hora_fin && (!jornada.hora_fin || tarea.hora_fin > jornada.hora_fin)) jornada.hora_fin = tarea.hora_fin;
    if (tarea.realizado_en && tarea.realizado_en > jornada.ultima_realizacion) jornada.ultima_realizacion = tarea.realizado_en;
    if (tarea.realizado_por && !jornada.marcadores.includes(tarea.realizado_por)) jornada.marcadores.push(tarea.realizado_por);
  }
  return [...grupos.values()].map(jornada => ({
    ...jornada,
    tareas_count: jornada.tareas.length,
    marcado_por: jornada.marcadores.join(', ')
  }));
}

async function logAction(userId, email, accion, detalle, ip) {
  try {
    const db = await getDb();
    await db.run(
      'INSERT INTO logs (user_id, email, accion, detalle, ip) VALUES (?, ?, ?, ?, ?)',
      [userId, email, accion, detalle || '', ip || '']
    );
  } catch (err) {
    console.error('Error al registrar log:', err.message);
  }
}

router.post('/visit', authenticate, async (req, res) => {
  await logAction(req.user.id, req.user.email, 'visita', 'Página cargada', req.ip);
  res.json({ success: true });
});

router.get('/jornadas', authenticate, requireAdmin, async (req, res) => {
  try {
    const { desde, hasta, limit, user_id: userId } = req.query;
    if (desde && !fechaValida(desde)) return res.status(400).json({ error: 'La fecha desde es inválida.' });
    if (hasta && !fechaValida(hasta)) return res.status(400).json({ error: 'La fecha hasta es inválida.' });
    if (desde && hasta && desde > hasta) return res.status(400).json({ error: 'El rango de fechas es inválido.' });
    if (userId !== undefined && !/^\d+$/.test(String(userId))) return res.status(400).json({ error: 'El usuario es inválido.' });

    const max = Math.min(Math.max(parseInt(limit, 10) || 10000, 1), 20000);
    const where = [];
    const params = [];
    if (desde) { where.push(`${DIA_ARGENTINA_JORNADA} >= ?`); params.push(desde); }
    if (hasta) { where.push(`${DIA_ARGENTINA_JORNADA} <= ?`); params.push(hasta); }
    if (userId !== undefined) {
      where.push('COALESCE(mr.id, ru.id, cu.id) = ?');
      params.push(Number(userId));
    }
    const filtro = where.length ? ' AND ' + where.join(' AND ') : '';

    const db = await getDb();
    const rows = await db.all(
      `SELECT to_char(${DIA_ARGENTINA_JORNADA}, 'YYYY-MM-DD') AS fecha,
              c.id, c.titulo, c.hora, c.hora_fin, c.tipo,
              COALESCE(mr.id, ru.id, cu.id) AS usuario_id,
              COALESCE(mr.name, ru.name, cu.name) AS usuario_nombre,
              COALESCE(mr.email, ru.email, cu.email) AS usuario_email,
              c.realizado_por,
              mr.name AS realizado_por_nombre,
              to_char((c.realizado_en AT TIME ZONE 'UTC') AT TIME ZONE '${ZONA_ARGENTINA}', 'YYYY-MM-DD"T"HH24:MI:SS') AS realizado_en
       FROM calendario c
       LEFT JOIN users mr ON mr.id = c.realizado_por
       LEFT JOIN users ru ON ru.id = c.responsable_id
       LEFT JOIN users cu ON cu.id = c.user_id
       WHERE LOWER(COALESCE(c.estado, '')) IN ('realizada', 'completada')
         AND COALESCE(mr.id, ru.id, cu.id) IS NOT NULL
         ${filtro}
       ORDER BY ${DIA_ARGENTINA_JORNADA} DESC, COALESCE(mr.name, ru.name, cu.name) ASC, c.hora ASC, c.id ASC
       LIMIT ${max}`,
      params
    );

    res.json({
      data: agruparJornadas(rows || []),
      desde: desde || '',
      hasta: hasta || '',
      limite: max,
      truncado: (rows || []).length >= max
    });
  } catch (err) {
    console.error('Error al consultar las jornadas:', err);
    res.status(500).json({ error: 'No se pudieron consultar las jornadas.' });
  }
});

router.get('/', authenticate, requireAdmin, async (req, res) => {
  try {
    const db = await getDb();
    const { desde, hasta, limit, email, user_id: userId } = req.query;
    if (desde && !fechaValida(desde)) return res.status(400).json({ error: 'La fecha desde es inválida.' });
    if (hasta && !fechaValida(hasta)) return res.status(400).json({ error: 'La fecha hasta es inválida.' });
    if (desde && hasta && desde > hasta) return res.status(400).json({ error: 'El rango de fechas es inválido.' });
    if (userId !== undefined && !/^\d+$/.test(String(userId))) return res.status(400).json({ error: 'El usuario es inválido.' });

    const conditions = [];
    const params = [];
    if (desde) {
      conditions.push(`${DIA_ARGENTINA_LOGS} >= ?`);
      params.push(desde);
    }
    if (hasta) {
      conditions.push(`${DIA_ARGENTINA_LOGS} <= ?`);
      params.push(hasta);
    }
    const identidad = [];
    if (userId !== undefined) {
      identidad.push('user_id = ?');
      params.push(Number(userId));
      if (email) {
        identidad.push('LOWER(email) = LOWER(?)');
        params.push(String(email).trim());
      }
    } else if (email) {
      identidad.push('LOWER(email) = LOWER(?)');
      params.push(String(email).trim());
    }
    if (identidad.length) conditions.push('(' + identidad.join(' OR ') + ')');

    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
    const max = Math.min(Math.max(parseInt(limit, 10) || 10000, 1), 50000);
    const logs = await db.all(
      `SELECT id, user_id, email, accion, detalle, ip, created_at FROM logs ${where} ORDER BY created_at DESC LIMIT ${max}`,
      params
    );
    res.json(logs);
  } catch (err) {
    console.error('Error al consultar los logs:', err);
    res.status(500).json({ error: 'No se pudieron consultar los logs.' });
  }
});

module.exports = { router, logAction };
