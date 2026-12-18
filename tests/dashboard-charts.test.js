const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts', 'app.js'), 'utf8');
const MarketingAnalysis = require('../scripts/marketing-analysis');

function slice(from, to) {
  return source.slice(source.indexOf(from), source.indexOf(to));
}

function elements(ids) {
  return Object.fromEntries(ids.map(id => [id, {
    id, innerText: '', textContent: '', hidden: true,
    getAttribute() { return null; },
    getContext() { return {}; }
  }]));
}

test('applyFilters envía las filas filtradas a la tabla y a los gráficos con el mismo límite de período', () => {
  const nodes = elements(['dashboard-filter-summary', 'results-count']);
  const context = vm.createContext({
    MarketingAnalysis,
    console,
    pageActual: 5,
    filterPeriod: '30',
    marketingData: [
      { fecha: '01/12/2026', grupo: 'A', zona: 'Merlo', publicaciones: 2 },
      { fecha: '05/12/2026', grupo: 'B', zona: 'Costa', publicaciones: 3 },
      { fecha: '20/11/2026', grupo: 'A', zona: 'Merlo', publicaciones: 5 }
    ],
    periodPickers: { publicaciones: { desde: '2026-12-01', hasta: '2026-12-05' }, zonas: {} },
    filterPeriodZonas: 'all',
    dashboardFilters: () => ({ period: '30', desde: '2026-12-01', hasta: '2026-12-05' }),
    buildPeriodLimit: () => MarketingAnalysis.rangeLimit('2026-12-01', '2026-12-05'),
    periodPickerActive: () => true,
    periodRangeText: () => '1/12/2026 – 5/12/2026',
    saveDashboardFilters: () => {},
    renderDashboard: (data, chartData, limit) => { context.rendered = { data, chartData, limit }; },
    document: { getElementById: id => nodes[id] || null }
  });
  vm.runInContext(slice('function applyFilters(resetPage)', 'function fmtNum(n)'), context);
  vm.runInContext('applyFilters()', context);

  assert.equal(context.pageActual, 1);
  assert.deepEqual(context.rendered.data.map(r => r.publicaciones), [2, 3]);
  assert.deepEqual(context.rendered.chartData, context.rendered.data);
  assert.equal(MarketingAnalysis.within('05/12/2026', context.rendered.limit), true);
  assert.equal(MarketingAnalysis.within('20/11/2026', context.rendered.limit), false);
  assert.match(nodes['dashboard-filter-summary'].textContent, /^Período elegido: 1\/12\/2026 – 5\/12\/2026 · 2 registros/);
  assert.equal(nodes['results-count'].innerText, '2 de 3 resultados');
});

test('initCharts genera un gráfico por métrica con los meses filtrados y avisa cuando no hay datos', () => {
  const created = {};
  const nodes = elements(['chart-period-summary',
    'chartPublicaciones', 'chartPublicaciones-empty',
    'chartInteracciones', 'chartInteracciones-empty',
    'chartComparativo', 'chartComparativo-empty']);
  class FakeChart {
    constructor(canvas, config) { this.id = canvas.id; Object.assign(this, config); created[canvas.id] = this; }
    destroy() {}
  }
  const context = vm.createContext({
    MarketingAnalysis,
    console,
    Chart: FakeChart,
    chartsInstances: {},
    applyChartThemeDefaults: () => {},
    chartPalette: () => ({ vis: '#f59e0b', ints: '#10b981', msjs: '#6366f1', grid: 'rgba(0,0,0,.1)', tick: '#64748b' }),
    fmtNum: n => String(n),
    document: { getElementById: id => nodes[id] || null }
  });
  vm.runInContext(slice('function initCharts(chartData)', 'function loadUsers()'), context);

  const rows = [
    { fecha: '01/12/2026', visualizaciones: 20, interacciones: 3, mensajes: 1 },
    { fecha: '10/11/2026', visualizaciones: 50, interacciones: 6, mensajes: 2 }
  ];
  vm.runInContext('initCharts(' + JSON.stringify(rows) + ')', context);
  assert.deepEqual(Object.keys(created), ['chartPublicaciones', 'chartInteracciones', 'chartComparativo']);
  assert.deepEqual(created.chartPublicaciones.data.labels, ['Nov 2026', 'Dic 2026']);
  assert.deepEqual(created.chartPublicaciones.data.datasets[0].data, [50, 20]);
  assert.deepEqual(created.chartInteracciones.data.datasets[0].data, [6, 3]);
  assert.equal(nodes['chartPublicaciones-empty'].hidden, true);

  vm.runInContext('initCharts([])', context);
  assert.equal(nodes['chartPublicaciones-empty'].hidden, false);
  assert.deepEqual(created.chartPublicaciones.data.labels, []);
});

test('refreshChartTheme actualiza colores de gráficos de publicaciones y de sucursales en ambos temas', () => {
  const charts = {
    publicaciones: { data: { datasets: [{ backgroundColor: '#f59e0bc0' }] }, options: { scales: { y: { ticks: {}, grid: {} } } }, update() {} },
    zonas: { data: { datasets: [{ backgroundColor: '#0f172a' }] }, options: { scales: { y: { ticks: {}, grid: {} } } }, update() {} }
  };
  let dark = false;
  const context = vm.createContext({
    window: { Chart: { defaults: {}, instances: charts } },
    Chart: { defaults: {}, instances: charts },
    isDarkTheme: () => dark,
    document: {},
    matchMedia: () => ({ matches: false })
  });
  context.window.matchMedia = context.matchMedia;
  vm.runInContext(slice('function chartPalette()', 'function encArg(s)'), context);

  dark = true;
  vm.runInContext('refreshChartTheme()', context);
  assert.equal(charts.publicaciones.data.datasets[0].backgroundColor, '#fbbf24c0');
  assert.equal(charts.zonas.data.datasets[0].backgroundColor, '#e2e8f0');
  assert.equal(charts.publicaciones.options.scales.y.ticks.color, '#94a3b8');

  dark = false;
  vm.runInContext('refreshChartTheme()', context);
  assert.equal(charts.publicaciones.data.datasets[0].backgroundColor, '#f59e0bc0');
  assert.equal(charts.zonas.data.datasets[0].backgroundColor, '#0f172a');
  assert.equal(charts.publicaciones.options.scales.y.ticks.color, '#64748b');
});
