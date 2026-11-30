const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'pages', 'logs.html'), 'utf8');
const logsSource = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'logs.js'), 'utf8');
const instrumented = logsSource + `
;globalThis.__logs = {
  set data(v) { logsData = v; },
  renderLogs,
  get filtered() { return _logsFiltered; }
};
`;

function makeEl() {
  const el = {
    children: [], className: '', style: {}, _html: '', hidden: false, innerText: '', value: '', textContent: '',
    appendChild(child) {
      if (child && child.__fragment) { for (const c of child.children) this.children.push(c); }
      else this.children.push(child);
      return child;
    }
  };
  Object.defineProperty(el, 'innerHTML', { get() { return el._html; }, set(v) { el._html = v; el.children = []; } });
  return el;
}
function makeFragment() { return { __fragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }; }

function makePaginator(byId) {
  const state = { calls: [], config: null, rows: [] };
  const fn = (tbodyId, config) => {
    state.calls.push(tbodyId);
    state.config = config;
    return {
      render(rows, renderRow, empty) {
        state.rows = rows;
        const tbody = byId(tbodyId);
        tbody.innerHTML = '';
        if (!rows.length) { tbody.innerHTML = empty; return; }
        rows.slice(0, config.pageSize).forEach((row, i) => tbody.appendChild(renderRow(row, i)));
      },
      reset() {}
    };
  };
  return { fn, state };
}

function context(usePaginator = true) {
  const elements = {};
  const byId = id => elements[id] || (elements[id] = makeEl());
  const paginator = makePaginator(byId);
  const sandbox = {
    document: { getElementById: byId, createElement: () => makeEl(), createDocumentFragment: makeFragment, addEventListener: () => {} },
    escHtml: s => s == null ? '' : String(s),
    createTablePaginator: usePaginator ? paginator.fn : undefined,
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(instrumented, sandbox);
  return { sandbox, byId, api: sandbox.__logs, paginator };
}

const makeLogs = n => Array.from({ length: n }, (_, i) => ({
  id: i + 1,
  email: 'u' + (i % 3) + '@test.com',
  accion: 'Edición de grupo',
  detalle: 'Fila #' + (i + 1),
  created_at: new Date(Date.UTC(2025, 0, 1, 0, 0, i)).toISOString()
}));

test('la tabla de logs muestra 20 filas por página con el paginador de publicaciones', () => {
  const { byId, api, paginator } = context();
  api.data = makeLogs(500);
  api.renderLogs();
  assert.deepEqual(paginator.state.calls, ['logs-tbody']);
  assert.equal(paginator.state.config.pageSize, 20);
  assert.equal(byId('logs-tbody').children.length, 20);
  assert.ok(byId('logs-tbody').children[0].style.animation);
  assert.ok(byId('logs-tbody').children[19].style.animation);
});

test('los filtros reducen las filas y el paginador vuelve a la primera página', () => {
  const { byId, api, paginator } = context();
  api.data = makeLogs(500);
  api.renderLogs();
  byId('logs-buscar').value = 'u1@test.com';
  api.renderLogs();
  assert.equal(paginator.state.rows.length, 167);
  assert.equal(byId('logs-tbody').children.length, 20);
  assert.match(byId('logs-count').innerText, /167/);
  assert.equal(
    Array.from(paginator.state.config.filterIds).join(','),
    'logs-filter-usuario,logs-filter-tipo,logs-desde,logs-hasta,logs-buscar'
  );
});

test('sin paginador disponible se muestran 20 filas como máximo', () => {
  const { byId, api } = context(false);
  api.data = makeLogs(500);
  api.renderLogs();
  assert.equal(byId('logs-tbody').children.length, 20);
});

test('el HTML de logs trae los controles de paginación', () => {
  assert.match(html, /id="logs-tbody-pagination"/);
  assert.match(html, /id="logs-tbody-pag-info"/);
  assert.doesNotMatch(html, /id="logs-load-more"/);
});
