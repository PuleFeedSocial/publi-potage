(function () {
  const gate = document.getElementById('tpl-gate');
  const root = document.getElementById('tpl-root');
  const killed = typeof localStorage !== 'undefined' && localStorage.getItem('PLANTILLAS_EDITOR') === '0';
  const session = typeof getCurrentSession === 'function' ? getCurrentSession() : null;
  const isAdmin = typeof sessionRole === 'function' && sessionRole() === 'admin';

  if (!session || !isAdmin) {
    if (root) root.hidden = true;
    if (gate) {
      gate.textContent = 'Acceso solo para administradores.';
      gate.hidden = false;
    }
    if (typeof window !== 'undefined' && window.location && typeof window.location.replace === 'function') {
      window.location.replace(session ? '/pages/productos.html' : '/pages/index.html');
    }
    return;
  }

  if (killed) {
    if (root) root.hidden = true;
    if (gate) {
      gate.textContent = 'Editor de plantillas desactivado en este navegador (PLANTILLAS_EDITOR=0).';
      gate.hidden = false;
    }
    return;
  }

  if (gate) gate.hidden = true;
  if (root) root.hidden = false;
  if (window.PlantillasEditor && typeof window.PlantillasEditor.init === 'function') {
    window.PlantillasEditor.init().catch((e) => {
      const s = document.getElementById('tpl-status');
      if (s) { s.textContent = e.message || 'Error al iniciar editor.'; s.className = 'tpl-muted tpl-err'; }
      console.error(e);
    });
  }
})();
