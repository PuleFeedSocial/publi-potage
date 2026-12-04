const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'pages', 'logs.html'), 'utf8');
const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'logs.js'), 'utf8');
const instrumented = source + `
;globalThis.__jornadas = {
  loadJornadas,
  loadUsuariosJornadas,
  renderJornadas,
  abrirLogsJornada,
  get data() { return _jornadasData; },
  set data(v) { _jornadasData = v; }
};`;

function makeElement() {
  const el = {
    children: [], className: '', style: {}, hidden: false, innerText: '', textContent: '', value: '',
    _html: '', listeners: {},
    appendChild(child) {
      if (child && child.__fragment) this.children.push(...child.children);
      else this.children.push(child);
      return child;
    },
    addEventListener(type, fn) { this.listeners[type] = fn; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(value) { el._html = String(value); el.children = []; }
  });
  return el;
}

function contexto(respuestas = {}, mostradas = []) {
  const elements = {};
  const byId = id => elements[id] || (elements[id] = makeElement());
  const sandbox = {
    document: {
      getElementById: byId,
      createElement: makeElement,
      createDocumentFragment: () => ({ __fragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
      addEventListener: () => {}
    },
    escHtml: value => value == null ? '' : String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    apiFetch: url => {
      const key = url.includes('/api/auth/users') ? 'usuarios'
        : url.includes('/api/logs/jornadas') ? 'jornadas' : 'logs';
      const found = respuestas[key] || { status: 200, body: [] };
      mostradas.push({ url, key });
      return Promise.resolve(found);
    },
    bootstrap: { Modal: { getOrCreateInstance: () => ({ show() { mostradas.push({ modal: 'show' }); } }) } },
    URLSearchParams,
    Map,
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(instrumented, sandbox);
  return { sandbox, byId, api: sandbox.__jornadas, mostradas };
}

const jornada = {
  fecha: '2026-11-30',
  usuario_id: 7,
  nombre: 'Ana Pérez',
  email: 'ana@example.test',
  tareas_count: 2,
  hora_inicio: '08:00',
  hora_fin: '12:00',
  ultima_realizacion: '2026-11-30T12:05:00',
  marcado_por: 'Ana Pérez',
  tareas: [
    { titulo: 'Cargar camión', hora: '08:00', hora_fin: '12:00', realizado_por: 'Ana Pérez' },
    { titulo: '<script>alert(1)</script>', hora: '13:00', hora_fin: '', realizado_por: 'Admin' }
  ]
};

test('Jornadas laborales arranca cerrada y se abre con una flecha', () => {
  assert.match(html, /class="jornadas-toggle"[^>]*data-bs-toggle="collapse"[^>]*data-bs-target="#jornadas-content"/);
  assert.match(html, /class="jornadas-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="jornadas-content"/);
  assert.match(html, /id="jornadas-content" class="collapse"/);
  assert.doesNotMatch(html, /id="jornadas-content" class="collapse show"/);
  assert.match(html, /bi-chevron-right jornadas-toggle-icon/);
});

test('la lista de jornadas muestra usuario, realización, tareas y botón Ver logs sin HTML inyectado', async () => {
  const { byId, api, mostradas } = contexto({ jornadas: { status: 200, body: { data: [jornada] } } });
  byId('jornadas-periodo').value = '30';
  await api.loadJornadas();

  const lista = byId('jornadas-list').children[0]._html;
  assert.match(lista, /Usuario <strong>Ana Pérez<\/strong>/);
  assert.match(lista, /Trabajó y marcó como realizada/);
  assert.match(lista, /Cargar camión/);
  assert.match(lista, /Ver logs/);
  assert.match(lista, /data-jornada-index="0"/);
  assert.doesNotMatch(lista, /<script>/);
  assert.match(lista, /&lt;script&gt;/);
  assert.equal(byId('jornadas-count').textContent, '1 jornada');
  assert.match(mostradas[0].url, /\/api\/logs\/jornadas\?desde=\d{4}-\d{2}-\d{2}&hasta=\d{4}-\d{2}-\d{2}/);
});

test('Ver logs trae el día completo del usuario y pagina los registros', async () => {
  const logs = Array.from({ length: 250 }, (_, i) => ({
    id: i + 1,
    email: 'ana@example.test',
    accion: 'Inicio de sesión',
    detalle: 'Ingreso ' + (i + 1),
    created_at: '2026-11-30T08:00:00.000Z'
  }));
  const { byId, api, mostradas } = contexto({ logs: { status: 200, body: logs } });
  await api.abrirLogsJornada(jornada);

  assert.ok(mostradas.some(item => item.modal === 'show'));
  const peticion = mostradas.find(item => item.key === 'logs').url;
  assert.match(peticion, /desde=2026-11-30/);
  assert.match(peticion, /hasta=2026-11-30/);
  assert.match(peticion, /email=ana%40example\.test/);
  assert.match(peticion, /user_id=7/);
  assert.match(peticion, /limit=50000/);
  assert.match(byId('jornada-logs-subtitle').textContent, /Ana Pérez/);
  assert.equal(byId('jornada-logs-tbody').children.length, 20);
  assert.equal(byId('jornada-logs-total').textContent, '250');
  assert.equal(byId('jornada-logs-loading').hidden, true);
  assert.equal(byId('jornada-logs-table-wrapper').hidden, false);
});

test('un día sin logs muestra un estado vacío dentro del modal', async () => {
  const { byId, api } = contexto({ logs: { status: 200, body: [] } });
  await api.abrirLogsJornada(jornada);
  assert.match(byId('jornada-logs-tbody')._html, /No hay logs de este usuario para ese día/);
  assert.equal(byId('jornada-logs-total').textContent, '0');
});

test('el filtro por usuario se envía al backend y conserva la selección', async () => {
  const { byId, api, mostradas } = contexto({ jornadas: { status: 200, body: { data: [jornada] } } });
  byId('jornadas-periodo').value = '30';
  byId('jornadas-usuario').value = '7';
  await api.loadJornadas();
  assert.match(mostradas[0].url, /usuario_id=7/);
  assert.equal(byId('jornadas-usuario').value, '7');
  assert.equal(byId('jornadas-usuario').children.length, 1);
});

test('el selector muestra todos los usuarios, incluso quienes no tienen jornadas', async () => {
  const { byId, api } = contexto({
    usuarios: { status: 200, body: [
      { id: 7, name: 'Ana Pérez' },
      { id: 8, name: 'Luis Gómez' },
      { id: 9, name: 'Sin Jornadas' }
    ] },
    jornadas: { status: 200, body: { data: [jornada] } }
  });
  byId('jornadas-periodo').value = '30';
  await api.loadUsuariosJornadas();
  await api.loadJornadas();
  assert.deepEqual(byId('jornadas-usuario').children.map(option => option.value), ['7', '8', '9']);
  assert.equal(byId('jornadas-count').textContent, '1 jornada');
});

test('el resumen de jornadas se carga aunque la sección esté cerrada', () => {
  assert.match(source, /loadUsuariosJornadas\(\);\s*loadJornadas\(\);/);
  assert.doesNotMatch(source, /show\.bs\.collapse/);
});

test('Jornadas y logs del día usan el paginador de 10 y 20 filas', () => {
  const original = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'app.js'), 'utf8');
  assert.match(original, /function createTablePaginator/);
  assert.match(source, /createTablePaginator\('jornadas-list', \{\s*pageSize: 10/);
  assert.match(source, /createTablePaginator\('jornada-logs-tbody', \{ pageSize: JORNADA_LOG_PAGE_SIZE \}/);
  assert.match(source, /const JORNADA_LOG_PAGE_SIZE = 20/);
  assert.match(html, /id="jornadas-list-pagination"/);
  assert.match(html, /id="jornada-logs-tbody-pagination"/);
});
