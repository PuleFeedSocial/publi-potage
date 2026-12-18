const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'scripts', 'app.js'), 'utf8');
const block = app.slice(app.indexOf('const periodPickers ='), app.indexOf('function setPeriod(days)')).replace('const periodPickers =', 'periodPickers =');

function pickerWithDom() {
  const base = picker();
  const { context, root, panel } = base;
  const listeners = { root: {}, document: {} };
  const daysEl = {
    buttons: [],
    set innerHTML(html) {
      this.buttons = [...html.matchAll(/data-period-day="([^"]+)"/g)].map(([, iso]) => ({
        dataset: { periodDay: iso },
        closest(selector) { return selector === '[data-period-day]' ? this : null; }
      }));
    }
  };
  const monthEl = { textContent: '' }, hintEl = { textContent: '' };
  const rootQuerySelector = root.querySelector;
  root.querySelector = selector => {
    if (selector === '.period-picker-days') return daysEl;
    if (selector === '.period-picker-month') return monthEl;
    if (selector === '.period-picker-hint') return hintEl;
    return rootQuerySelector(selector);
  };
  panel.querySelector = selector => root.querySelector(selector);
  root.dataset.periodPicker = 'publicaciones';
  root.addEventListener = (type, fn) => { listeners.root[type] = fn; };
  root.contains = () => true;
  context.document.addEventListener = (type, fn) => { listeners.document[type] = fn; };
  context.document.querySelectorAll = () => [root];
  context.setupPeriodPickers();
  return { ...base, daysEl, listeners };
}

function picker() {
  const store = new Map(), refresh = [];
  const value = { textContent: '' };
  const trigger = { attributes: {}, classList: { toggle() {} }, setAttribute(key, value) { this.attributes[key] = value; } };
  const panel = {
    hidden: true,
    querySelector(selector) {
      if (selector === '.period-picker-month') return { textContent: '' };
      if (selector === '.period-picker-days') return { innerHTML: '' };
      if (selector === '.period-picker-hint') return { textContent: '' };
      return null;
    }
  };
  const root = {
    hidden: false,
    dataset: {},
    classList: { add() {}, remove() {} },
    querySelector(selector) {
      if (selector === '.period-picker-value') return value;
      if (selector === '.period-picker-trigger') return trigger;
      if (selector === '.period-picker-panel') return panel;
      return null;
    }
  };
  const context = vm.createContext({
    MarketingAnalysis: require('../scripts/marketing-analysis'),
    console,
    localStorage: {
      getItem: key => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    },
    document: {
      getElementById: id => id.startsWith('periodo-') ? root : null,
      querySelectorAll: () => []
    },
    applyFilters: () => refresh.push('publicaciones'),
    renderZonasDashboard: () => refresh.push('zonas')
  });
  vm.runInContext('var filterPeriod = "all"; var filterPeriodZonas = "all";', context);
  vm.runInContext(block, context);
  return { context, store, refresh, value, root, panel, trigger };
}

test('el rango elegido se guarda, actualiza la etiqueta y recarga la tabla', () => {
  const ui = picker();
  assert.equal(ui.context.periodRangeText('', ''), 'Todo el período');
  assert.equal(ui.context.periodRangeText('2026-10-14', '2026-10-14'), '14/10/2026');
  vm.runInContext("periodPickerSelectDay('publicaciones','2026-10-14');periodPickerSelectDay('publicaciones','2026-10-20');periodPickerApply('publicaciones');", ui.context);
  assert.equal(ui.store.get('dashRange'), JSON.stringify({ desde: '2026-10-14', hasta: '2026-10-20' }));
  assert.equal(ui.value.textContent, '14/10/2026 – 20/10/2026');
  assert.equal(vm.runInContext('filterPeriod', ui.context), 'all');
  assert.deepEqual(ui.refresh, ['publicaciones']);
});

test('un solo día y un rango invertido se normalizan; limpiar quita el filtro', () => {
  const ui = picker();
  vm.runInContext("periodPickerSelectDay('publicaciones','2026-10-20');periodPickerApply('publicaciones');", ui.context);
  assert.equal(ui.store.get('dashRange'), JSON.stringify({ desde: '2026-10-20', hasta: '2026-10-20' }));
  vm.runInContext("periodPickerSelectDay('publicaciones','2026-10-20');periodPickerSelectDay('publicaciones','2026-10-14');periodPickerApply('publicaciones');", ui.context);
  assert.equal(ui.store.get('dashRange'), JSON.stringify({ desde: '2026-10-14', hasta: '2026-10-20' }));
  vm.runInContext("clearPeriodPickerRange('publicaciones');", ui.context);
  assert.equal(ui.store.has('dashRange'), false);
  assert.equal(ui.value.textContent, 'Todo el período');
});

test('un rango guardado inválido o invertido no se restaura', () => {
  const ui = picker();
  ui.store.set('dashRange', JSON.stringify({ desde: '2026-10-20', hasta: '2026-10-01' }));
  vm.runInContext("periodPickerRestore('publicaciones');", ui.context);
  assert.equal(ui.context.periodPickerActive('publicaciones'), false);
  ui.store.set('dashRangeZonas', JSON.stringify({ desde: '2026-10-03', hasta: '2026-10-08' }));
  vm.runInContext("periodPickerRestore('zonas');", ui.context);
  assert.equal(ui.context.periodPickerActive('zonas'), true);
  assert.equal(ui.context.periodRangeText('2026-10-03', '2026-10-08'), '3/10/2026 – 8/10/2026');
});

test('abrir el filtro no oculta el botón: solo alterna el panel del calendario', () => {
  const ui = picker();
  const event = { preventDefault() {}, stopPropagation() {} };
  ui.context.togglePeriodPicker('publicaciones', event);
  assert.equal(ui.root.hidden, false);
  assert.equal(ui.panel.hidden, false);
  assert.equal(ui.trigger.attributes['aria-expanded'], 'true');
  ui.context.togglePeriodPicker('publicaciones', event);
  assert.equal(ui.root.hidden, false);
  assert.equal(ui.panel.hidden, true);
  assert.equal(ui.trigger.attributes['aria-expanded'], 'false');
});

test('elegir un día no cierra el calendario aunque el botón se redibuje', () => {
  const ui = pickerWithDom();
  ui.context.togglePeriodPicker('publicaciones');
  const oldButton = ui.daysEl.buttons.find(b => b.dataset.periodDay === '2026-12-01');
  assert.ok(oldButton, 'el calendario debe generar botones de día');
  let stopped = false;
  const event = {
    target: oldButton,
    stopPropagation() { stopped = true; },
    composedPath() { return [oldButton, ui.root]; }
  };
  ui.listeners.root.click(event);
  assert.equal(stopped, true, 'el clic dentro del picker no debe bubbles al documento');
  assert.equal(ui.panel.hidden, false, 'el panel sigue abierto tras redibujar el día');
  assert.equal(ui.panel.querySelector('.period-picker-hint').textContent, 'Inicio: 1/12/2026. Elegí la fecha final.');
  ui.listeners.document.click(event);
  assert.equal(ui.panel.hidden, false, 'un clic del día viejo tampoco cierra el panel');
  const freshButton = ui.daysEl.buttons.find(b => b.dataset.periodDay === '2026-12-05');
  ui.listeners.root.click({ target: freshButton, stopPropagation() {}, composedPath() { return [freshButton, ui.root]; } });
  assert.equal(ui.panel.hidden, false, 'se puede elegir el día final');
  assert.equal(ui.panel.querySelector('.period-picker-hint').textContent, '1/12/2026 – 5/12/2026. Podés aplicar el período.');
});

test('la tarjeta de filtros se apila por encima de la tabla para que el calendario no quede tapado', () => {
  const styles = fs.readFileSync(path.join(root, 'styles', 'style.css'), 'utf8');
  assert.match(styles, /\.filter-card\s*\{[\s\S]*?position:\s*relative;[\s\S]*?z-index:\s*20;/);
});

test('el dashboard ofrece Elegir período en Publicaciones y Sucursales, sin Fecha exacta', () => {
  const html = fs.readFileSync(path.join(root, 'pages', 'dashboard.html'), 'utf8');
  assert.match(html, /id="periodo-publicaciones"/);
  assert.match(html, /id="periodo-zonas"/);
  assert.doesNotMatch(html, /Fecha exacta|filter-fecha/);
  assert.match(html, /data-page-event="dashboard-45"[^>]*period-picker-trigger/);
  assert.match(html, /data-page-event="dashboard-46"[^>]*period-picker-trigger/);
});
