const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const MarketingAnalysis = require('../scripts/marketing-analysis');

const source = fs.readFileSync(require.resolve('../scripts/app.js'), 'utf8');
const informeSource = source.slice(source.indexOf('function fmtNum'), source.indexOf('function copiarInforme'));

const pad = n => String(n).padStart(2, '0');
const label = date => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
const daysAgo = n => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - n);
  return date;
};

function buildContext(rows) {
  const elements = {
    'filter-grupo': { selectedOptions: [{ value: '', dataset: {} }] },
    'filter-zona': { value: '' },
    'filter-fecha': { value: '' },
    'filter-search': { value: '' }
  };
  const context = vm.createContext({
    MarketingAnalysis,
    parseDate: value => MarketingAnalysis.date(value),
    document: { getElementById: id => elements[id] || { value: '' } },
    filterPeriod: 'all',
    marketingData: rows,
    zonasData: []
  });
  vm.runInContext(informeSource, context);
  return context;
}

function row(date, publicaciones) {
  return {
    fecha: label(date),
    grupo: 'Grupo A',
    zona: 'Merlo',
    estatus: 'PUBLICADA',
    publicaciones,
    visualizaciones: publicaciones * 10,
    interacciones: 0,
    comentarios: 0,
    mensajes: 0
  };
}

test('el informe redactado ignora "Todo" y resume solo los últimos 30 días', () => {
  const context = buildContext([row(new Date(2026, 5, 1), 900), row(daysAgo(0), 5)]);
  const text = vm.runInContext('buildInformeTexto()', context);
  const from = MarketingAnalysis.start('30');

  assert.match(text, new RegExp('^Informe de publicaciones · ' + label(from).replace(/\//g, '\\/') + ' al '));
  assert.doesNotMatch(text, /Historial completo/);
  assert.match(text, /TOTAL: 5 publicaciones/);
  assert.doesNotMatch(text, /TOTAL: 905 publicaciones/);
});

test('el informe sigue usando 30 días aunque la tabla tenga seleccionados 7 días', () => {
  const context = buildContext([row(daysAgo(0), 5), row(daysAgo(20), 2), row(daysAgo(60), 100)]);
  vm.runInContext("filterPeriod = '7'", context);

  const text = vm.runInContext('buildInformeTexto()', context);

  assert.match(text, /TOTAL: 7 publicaciones/);
  assert.doesNotMatch(text, /TOTAL: 107 publicaciones/);
});
