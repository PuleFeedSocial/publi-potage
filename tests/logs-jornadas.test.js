const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = 'test-only-secret-not-for-production';
process.env.GOOGLE_SHEET_ID = 'test-sheet';

let users, calendarRows, logRows, consultas;

function fechaArgentina(desdeUtc) {
  const d = new Date(desdeUtc.endsWith('Z') ? desdeUtc : desdeUtc + 'Z');
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(d);
  const valor = tipo => partes.find(p => p.type === tipo).value;
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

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
      if (sql.includes("LOWER(COALESCE(c.estado")) {
        rows = rows.filter(r => ['realizada', 'completada'].includes(String(r.estado || '').toLowerCase()));
      }
      if (sql.includes('COALESCE(mr.id, ru.id, cu.id) IS NOT NULL')) {
        rows = rows.filter(r => r.usuario_id != null || r.usuario_email);
      }
      let i = 0;
      if (sql.includes('>= ?')) { const desde = params[i++]; rows = rows.filter(r => r.fecha >= desde); }
      if (sql.includes('<= ?')) { const hasta = params[i++]; rows = rows.filter(r => r.fecha <= hasta); }
      if (sql.includes('COALESCE(mr.id, ru.id, cu.id) = ?')) {
        const id = Number(params[i++]);
        rows = rows.filter(r => r.usuario_id === id);
      }
      return rows;
    }
    if (sql.includes('FROM logs')) {
      let rows = logRows;
      let i = 0;
      if (sql.includes('>= ?')) { const desde = params[i++]; rows = rows.filter(r => fechaArgentina(r.created_at) >= desde); }
      if (sql.includes('<= ?')) { const hasta = params[i++]; rows = rows.filter(r => fechaArgentina(r.created_at) <= hasta); }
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
      fecha: fechaArgentina('2026-11-30T12:05:00Z'), id: 1, titulo: 'Cargar camión', hora: '08:00', hora_fin: '10:30', tipo: 'tarea',
      estado: 'realizada', usuario_id: 7, usuario_nombre: 'Ana Pérez', usuario_email: 'ana@example.test',
      realizado_por: 7, realizado_por_nombre: 'Ana Pérez', realizado_en: '2026-11-30T09:05:00'
    },
    {
      fecha: fechaArgentina('2026-11-30T16:00:00Z'), id: 2, titulo: 'Preparar pedidos', hora: '13:00', hora_fin: '14:00', tipo: 'tarea',
      estado: 'realizada', usuario_id: 7, usuario_nombre: 'Ana Pérez', usuario_email: 'ana@example.test',
      realizado_por: 7, realizado_por_nombre: 'Ana Pérez', realizado_en: '2026-11-30T13:00:00'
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
      fecha: '2026-11-28', id: 5, titulo: 'Cerrar Sucursal', hora: '18:00', hora_fin: '', tipo: 'tarea',
      estado: 'completada', usuario_id: 8, usuario_nombre: 'Luis Gómez', usuario_email: 'luis@example.test',
      realizado_por: null, realizado_por_nombre: '', realizado_en: ''
    },
    {
      fecha: fechaArgentina('2026-11-30T01:00:00Z'), id: 6, titulo: 'Tarea asignada a Ana', hora: '20:00', hora_fin: '', tipo: 'tarea',
      estado: 'realizada', usuario_id: 1, usuario_nombre: 'Admin', usuario_email: 'admin@example.test',
      realizado_por: 1, realizado_por_nombre: 'Admin', realizado_en: '2026-11-29T22:00:00'
    }
  ];
  logRows = [
    { id: 1, user_id: 7, email: 'ana@example.test', accion: 'Inicio de sesión', detalle: 'Ingresó', created_at: '2026-11-30T12:05:00.000Z' },
    { id: 2, user_id: 7, email: 'ana@example.test', accion: 'Cambio de estado en calendario', detalle: 'Cargar camión -> Realizada', created_at: '2026-11-30T16:00:00.000Z' },
    { id: 3, user_id: 8, email: 'luis@example.test', accion: 'Inicio de sesión', detalle: 'Ingresó', created_at: '2026-11-30T09:00:00.000Z' },
    { id: 4, user_id: 7, email: 'ana@example.test', accion: 'Inicio de sesión', detalle: 'Noche anterior', created_at: '2026-11-30T02:00:00.000Z' },
    { id: 5, user_id: 1, email: 'admin@example.test', accion: 'Cambio de estado en calendario', detalle: 'Otra tarea -> Realizada', created_at: '2026-11-30T16:30:00.000Z' }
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

test('las jornadas agrupan por día de marcado y por quien marcó, no por la fecha ni el responsable de la tarea', async () => {
  const { status, body } = await request('/api/logs/jornadas?desde=2026-11-30&hasta=2026-11-30');
  assert.equal(status, 200);
  assert.equal(body.data.length, 1);
  const ana = body.data[0];
  assert.equal(ana.fecha, '2026-11-30');
  assert.equal(ana.usuario_id, 7);
  assert.equal(ana.nombre, 'Ana Pérez');
  assert.equal(ana.email, 'ana@example.test');
  assert.equal(ana.tareas_count, 2);
  assert.deepEqual(ana.tareas.map(t => t.titulo), ['Cargar camión', 'Preparar pedidos']);
  assert.equal(ana.hora_inicio, '08:00');
  assert.equal(ana.hora_fin, '14:00');
  assert.equal(ana.ultima_realizacion, '2026-11-30T13:00:00');
  assert.equal(ana.marcado_por, 'Ana Pérez');
  assert.ok(!body.data.some(j => j.usuario_id === 8), 'una tarea fechada en el pasado no genera jornada pasada');
});

test('el historial conserva jornadas legacy y separa al usuario que marcó del responsable asignado', async () => {
  const { status, body } = await request('/api/logs/jornadas?desde=2026-11-01&hasta=2026-11-30');
  assert.equal(status, 200);
  assert.equal(body.data.length, 3);
  const ana = body.data.find(j => j.usuario_id === 7);
  const admin = body.data.find(j => j.usuario_id === 1);
  const luis = body.data.find(j => j.usuario_id === 8);
  assert.equal(ana.tareas_count, 2);
  assert.equal(admin.nombre, 'Admin');
  assert.equal(admin.fecha, '2026-11-29');
  assert.equal(luis.tareas_count, 1);
  assert.equal(luis.fecha, '2026-11-28');
});

test('el filtro por usuario de jornadas devuelve solo las jornadas de quien marcó', async () => {
  const { status, body } = await request('/api/logs/jornadas?desde=2026-11-01&hasta=2026-11-30&user_id=8');
  assert.equal(status, 200);
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].usuario_id, 8);
  assert.equal(body.data[0].nombre, 'Luis Gómez');
  const query = consultas.find(c => c.sql.includes('FROM calendario c'));
  assert.match(query.sql, /COALESCE\(mr\.id, ru\.id, cu\.id\) = \?/);
  assert.ok(query.params.includes(8));
  assert.equal((await request('/api/logs/jornadas?user_id=abc')).status, 400);
});

test('el rango de jornadas rechaza fechas inválidas o invertidas', async () => {
  assert.equal((await request('/api/logs/jornadas?desde=2026-02-30')).status, 400);
  assert.equal((await request('/api/logs/jornadas?desde=2026-12-01&hasta=2026-11-30')).status, 400);
});

test('Ver logs consulta el día completo en Argentina del usuario, sin filas de otros usuarios ni otros días', async () => {
  const { status, body } = await request('/api/logs?desde=2026-11-30&hasta=2026-11-30&user_id=7&email=ana%40example.test&limit=50000');
  assert.equal(status, 200);
  assert.deepEqual(body.map(l => l.id), [2, 1]);
  assert.ok(body.every(l => l.user_id === 7));
  const query = consultas.find(c => c.sql.includes('FROM logs'));
  assert.match(query.sql, /DATE\(\(created_at AT TIME ZONE 'UTC'\) AT TIME ZONE 'America\/Argentina\/Buenos_Aires'\)/);
  assert.deepEqual(query.params, ['2026-11-30', '2026-11-30', 7, 'ana@example.test']);
});

test('un log de la madrugada en UTC pertenece al día anterior en Argentina', async () => {
  const { status, body } = await request('/api/logs?desde=2026-11-29&hasta=2026-11-29&user_id=7&limit=50000');
  assert.equal(status, 200);
  assert.deepEqual(body.map(l => l.id), [4]);
});

test('los filtros de usuario del historial siguen siendo administrados y validados', async () => {
  assert.equal((await request('/api/logs?email=ana%40example.test', token(7))).status, 403);
  assert.equal((await request('/api/logs?user_id=abc')).status, 400);
});
