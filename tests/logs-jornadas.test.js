const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = 'test-only-secret-not-for-production';
process.env.GOOGLE_SHEET_ID = 'test-sheet';

let users, calendarRows, logRows, consultas;

const db = {
  async get(sql, params = []) {
    if (sql.includes('FROM users')) {
      return sql.includes('LOWER(email)')
        ? [...users.values()].find(u => u.email === params[0]) || null
        : users.get(Number(params[0])) || null;
    }
    return null;
  },
  async all(sql, params = []) {
    consultas.push({ sql, params });
    if (sql.includes('FROM calendario c')) {
      let rows = calendarRows;
      if (sql.includes('LOWER(COALESCE(c.estado')) {
        rows = rows.filter(r => ['realizada', 'completada'].includes(String(r.estado || '').toLowerCase()));
      }
      if (sql.includes('COALESCE(ru.id, c.realizado_por, c.user_id) IS NOT NULL')) {
        rows = rows.filter(r => r.usuario_id != null || r.usuario_email);
      }
      let i = 0;
      if (sql.includes('c.fecha >=')) { const desde = params[i++]; rows = rows.filter(r => r.fecha >= desde); }
      if (sql.includes('c.fecha <=')) { const hasta = params[i++]; rows = rows.filter(r => r.fecha <= hasta); }
      return rows;
    }
    if (sql.includes('FROM logs')) {
      let rows = logRows;
      let i = 0;
      if (sql.includes("') >= ?")) { const desde = params[i++]; rows = rows.filter(r => r.created_at.slice(0, 10) >= desde); }
      if (sql.includes("') <= ?")) { const hasta = params[i++]; rows = rows.filter(r => r.created_at.slice(0, 10) <= hasta); }
      const igualdad = [];
      if (sql.includes('user_id = ?')) { const id = Number(params[i++]); igualdad.push(r => r.user_id === id); }
      if (sql.includes('LOWER(email) = LOWER(?)')) { const email = String(params[i++]).toLowerCase(); igualdad.push(r => String(r.email).toLowerCase() === email); }
      if (igualdad.length) rows = rows.filter(r => igualdad.some(fn => fn(r)));
      return [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    return [];
  },
  async run() { return { rows: [], rowCount: 1 }; },
  async transaction(fn) { return fn(db); }
};
require.cache[require.resolve('../database')] = { exports: async () => db };

const { app } = require('../server');
const { signAccessToken } = require('../tokens');
let server, base;

before(async () => {
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => {
  users = new Map([
    [1, { id: 1, name: 'Admin', email: 'admin@example.test', role: 'admin', token_version: 0 }],
    [7, { id: 7, name: 'Ana Pérez', email: 'ana@example.test', role: 'colaborador', token_version: 0 }],
    [8, { id: 8, name: 'Luis Gómez', email: 'luis@example.test', role: 'colaborador', token_version: 0 }]
  ]);
  calendarRows = [
    {
      fecha: '2026-11-30', id: 1, titulo: 'Cargar camión', hora: '08:00', hora_fin: '12:00', tipo: 'tarea',
      estado: 'realizada', usuario_id: 7, usuario_nombre: 'Ana Pérez', usuario_email: 'ana@example.test',
      realizado_por: 7, realizado_por_nombre: 'Ana Pérez', realizado_en: '2026-11-30T12:05:00'
    },
    {
      fecha: '2026-11-30', id: 2, titulo: 'Preparar pedidos', hora: '13:00', hora_fin: '', tipo: 'tarea',
      estado: 'realizada', usuario_id: 7, usuario_nombre: 'Ana Pérez', usuario_email: 'ana@example.test',
      realizado_por: 1, realizado_por_nombre: 'Admin', realizado_en: '2026-11-30T13:30:00'
    },
    {
      fecha: '2026-11-30', id: 3, titulo: 'Revisar stock', hora: '09:00', hora_fin: '', tipo: 'tarea',
      estado: 'pendiente', usuario_id: 8, usuario_nombre: 'Luis Gómez', usuario_email: 'luis@example.test',
      realizado_por: null, realizado_por_nombre: '', realizado_en: ''
    },
    {
      fecha: '2026-11-30', id: 4, titulo: 'Tarea huérfana', hora: '', hora_fin: '', tipo: 'tarea',
      estado: 'realizada', usuario_id: null, usuario_nombre: '', usuario_email: '',
      realizado_por: null, realizado_por_nombre: '', realizado_en: ''
    },
    {
      fecha: '2026-11-30', id: 5, titulo: 'Cerrar Sucursal', hora: '18:00', hora_fin: '', tipo: 'tarea',
      estado: 'completada', usuario_id: 8, usuario_nombre: 'Luis Gómez', usuario_email: 'luis@example.test',
      realizado_por: 8, realizado_por_nombre: 'Luis Gómez', realizado_en: '2026-11-30T18:15:00'
    }
  ];
  logRows = [
    { id: 1, user_id: 7, email: 'ana@example.test', accion: 'Inicio de sesión', detalle: 'Ingresó', created_at: '2026-11-30T08:00:00.000Z' },
    { id: 2, user_id: 7, email: 'ana@example.test', accion: 'Cambio de estado en calendario', detalle: 'Cargar camión -> Realizada', created_at: '2026-11-30T12:05:00.000Z' },
    { id: 3, user_id: 8, email: 'luis@example.test', accion: 'Inicio de sesión', detalle: 'Ingresó', created_at: '2026-11-30T09:00:00.000Z' },
    { id: 4, user_id: 7, email: 'ana@example.test', accion: 'Inicio de sesión', detalle: 'Día anterior', created_at: '2026-11-29T08:00:00.000Z' }
  ];
  consultas = [];
});

function token(id = 1) {
  return signAccessToken(users.get(id));
}
async function request(path, accessToken = token()) {
  const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + accessToken } });
  return { status: res.status, body: await res.json() };
}

test('solo un administrador puede consultar las jornadas', async () => {
  assert.equal((await request('/api/logs/jornadas')).status, 200);
  assert.equal((await request('/api/logs/jornadas', token(7))).status, 403);
  const res = await fetch(base + '/api/logs/jornadas');
  assert.equal(res.status, 401);
});

test('las jornadas agrupan por usuario y día solo las tareas realizadas', async () => {
  const { status, body } = await request('/api/logs/jornadas?desde=2026-11-30&hasta=2026-11-30');
  assert.equal(status, 200);
  assert.equal(body.data.length, 2);
  const ana = body.data.find(j => j.usuario_id === 7);
  assert.equal(ana.nombre, 'Ana Pérez');
  assert.equal(ana.email, 'ana@example.test');
  assert.equal(ana.tareas_count, 2);
  assert.deepEqual(ana.tareas.map(t => t.titulo), ['Cargar camión', 'Preparar pedidos']);
  assert.equal(ana.hora_inicio, '08:00');
  assert.equal(ana.hora_fin, '12:00');
  assert.equal(ana.ultima_realizacion, '2026-11-30T13:30:00');
  assert.equal(ana.marcado_por, 'Ana Pérez, Admin');
  assert.ok(body.data.some(j => j.usuario_id === 8 && j.tareas_count === 1));
  assert.ok(!body.data.some(j => !j.email && !j.nombre));
});

test('el rango de jornadas rechaza fechas inválidas o invertidas', async () => {
  assert.equal((await request('/api/logs/jornadas?desde=2026-02-30')).status, 400);
  assert.equal((await request('/api/logs/jornadas?desde=2026-12-01&hasta=2026-11-30')).status, 400);
});

test('Ver logs consulta el día completo del usuario, sin filas de otros usuarios ni otros días', async () => {
  const { status, body } = await request('/api/logs?desde=2026-11-30&hasta=2026-11-30&user_id=7&email=ana%40example.test&limit=50000');
  assert.equal(status, 200);
  assert.deepEqual(body.map(l => l.id), [2, 1]);
  assert.ok(body.every(l => l.user_id === 7));
  const query = consultas.find(c => c.sql.includes('FROM logs'));
  assert.match(query.sql, /LOWER\(email\) = LOWER\(\?\)/);
  assert.deepEqual(query.params, ['2026-11-30', '2026-11-30', 7, 'ana@example.test']);
});

test('los filtros de usuario del historial siguen siendo administrados y validados', async () => {
  assert.equal((await request('/api/logs?email=ana%40example.test', token(7))).status, 403);
  assert.equal((await request('/api/logs?user_id=abc')).status, 400);
});
