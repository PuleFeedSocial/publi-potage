(function(){
  // Bandera apagada por defecto. No toca el flujo existente.
  const enabled = window.PLANTILLAS_EDITOR === true;
  const gate = document.getElementById('tpl-gate');
  const root = document.getElementById('tpl-root');
  if (!enabled) { if(gate) gate.hidden=false; if(root) root.hidden=true; return; }
  if (gate) gate.hidden=true;
  if (root) root.hidden=false;
  if (window.PlantillasEditor && typeof window.PlantillasEditor.init === 'function') {
    window.PlantillasEditor.init().catch((e)=>{
      const s = document.getElementById('tpl-status');
      if (s) { s.textContent = e.message || 'Error al iniciar editor.'; s.className='tpl-muted tpl-err'; }
      console.error(e);
    });
  }
})();
