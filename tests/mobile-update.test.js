const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'app.js'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '..', 'styles', 'style.css'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'sw.js'), 'utf8');

test('el aviso de nueva versión es solo móvil y espera el botón Actualizar', () => {
  assert.match(app, /function showMobileUpdateBanner\(\) \{\s*if \(!isMobileAppViewport\(\) \|\| mobileUpdateApplying\) return;/);
  assert.match(app, /title\.textContent = 'Nueva versión disponible';/);
  assert.match(app, /button\.textContent = 'Actualizar';/);
  assert.match(styles, /@media \(max-width: 1024px\) \{\s*\.mobile-update-banner\s*\{\s*display:\s*flex;?\s*\}/);
});

test('la actualización en móvil muestra el loader, limpia caché y recarga', () => {
  assert.match(app, /PageLoader\.show\('Actualizando la aplicación/);
  assert.match(app, /await clearAppCachesAndWorkers\(\);/);
  assert.match(app, /window\.location\.reload\(\);/);

  const start = app.indexOf('async function clearAppCachesAndWorkers()');
  const end = app.indexOf('async function applyMobileUpdate()');
  assert.ok(start > -1 && end > start);

  const deleted = [];
  let unregistered = 0;
  const context = vm.createContext({
    console,
    caches: {
      keys: async () => ['potage-v108', 'potage-v109'],
      delete: async key => { deleted.push(key); return true; }
    },
    navigator: {
      serviceWorker: {
        getRegistrations: async () => [
          { unregister: async () => { unregistered += 1; return true; } },
          { unregister: async () => { unregistered += 1; return true; } }
        ]
      }
    }
  });

  vm.runInContext(app.slice(start, end), context);
  return context.clearAppCachesAndWorkers().then(() => {
    assert.deepEqual(deleted, ['potage-v108', 'potage-v109']);
    assert.equal(unregistered, 2);
  });
});

test('el botón Actualizar limpia primero y después recarga una sola vez', async () => {
  const start = app.indexOf('async function applyMobileUpdate()');
  const end = app.indexOf('function setupMobileAppUpdates()');
  assert.ok(start > -1 && end > start);

  const calls = [];
  const context = vm.createContext({
    console,
    hideMobileUpdateBanner: () => calls.push('hide'),
    PageLoader: { show: message => calls.push('loader:' + message) },
    clearAppCachesAndWorkers: async () => calls.push('clear'),
    setTimeout: resolve => { calls.push('wait'); resolve(); },
    window: { location: { reload: () => calls.push('reload') } }
  });

  vm.runInContext('let mobileUpdateApplying = false;' + app.slice(start, end), context);
  await context.applyMobileUpdate();
  await context.applyMobileUpdate();

  assert.deepEqual(calls.map(call => call.split(':')[0]), ['hide', 'loader', 'clear', 'wait', 'reload']);
  assert.match(calls[1], /Actualizando la aplicación/);
});

test('el detector de versión se engancha antes de registrar el service worker', () => {
  const listener = app.indexOf("navigator.serviceWorker.addEventListener('controllerchange', notifyUpdate)");
  const register = app.indexOf("navigator.serviceWorker.register('/scripts/sw.js'");
  assert.ok(listener > -1);
  assert.ok(register > listener);
  assert.match(app, /window\.addEventListener\('pageshow', event => \{\s*if \(event\.persisted\) checkForUpdate\(\);/);

  const version = Number(sw.match(/const CACHE = 'potage-v(\d+)'/)[1]);
  assert.ok(version >= 109, 'cache version: ' + version);
});
