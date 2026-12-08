(function(root){
  function clamp(v,min,max){ return Math.min(max, Math.max(min, v)); }
  function snap(v, step){ return Math.round(v/step)*step; }
  function normRect(r){ return { x:r.x, y:r.y, w:r.w, h:r.h }; }
  function pxToNorm(px, total){ return total ? px/total : 0; }
  function normToPx(n, total){ return n * total; }
  function snapNorm(v, stepNorm, enabled){ return enabled ? clamp(snap(v, stepNorm), 0, 1) : clamp(v,0,1); }
  function moveBlock(block, dxNorm, dyNorm){
    const b = JSON.parse(JSON.stringify(block));
    if (b.type === 'text') { b.x = clamp((b.x||0)+dxNorm,0,1); b.y = clamp((b.y||0)+dyNorm,0,1); }
    else if (b.type === 'table') { b.colX = (b.colX||[]).map(v=>clamp(v+dxNorm,0,1)); b.rowY = (b.rowY||[]).map(v=>clamp(v+dyNorm,0,1)); }
    else if ((b.type === 'branches' || b.type === 'image') && b.rect) { b.rect.x = clamp((b.rect.x||0)+dxNorm,0,1); b.rect.y = clamp((b.rect.y||0)+dyNorm,0,1); }
    return b;
  }
  function resizeRect(rect, handle, dx, dy, minW, minH){
    const r = Object.assign({x:0,y:0,w:0.1,h:0.1}, rect);
    const minw = minW||0.02, minh=minH||0.02;
    if (handle.includes('e')) r.w = clamp(r.w + dx, minw, 1-r.x);
    if (handle.includes('s')) r.h = clamp(r.h + dy, minh, 1-r.y);
    if (handle.includes('w')) { const nx = clamp(r.x + dx, 0, r.x + r.w - minw); r.w = r.w + (r.x - nx); r.x = nx; }
    if (handle.includes('n')) { const ny = clamp(r.y + dy, 0, r.y + r.h - minh); r.h = r.h + (r.y - ny); r.y = ny; }
    return r;
  }
  function createHistory(initial){
    const state = { past: [], present: JSON.parse(JSON.stringify(initial)), future: [] };
    return {
      get(){ return JSON.parse(JSON.stringify(state.present)); },
      set(next){ state.past.push(JSON.parse(JSON.stringify(state.present))); state.present = JSON.parse(JSON.stringify(next)); state.future = []; },
      undo(){ if(!state.past.length) return this.get(); state.future.unshift(JSON.parse(JSON.stringify(state.present))); state.present = state.past.pop(); return this.get(); },
      redo(){ if(!state.future.length) return this.get(); state.past.push(JSON.parse(JSON.stringify(state.present))); state.present = state.future.shift(); return this.get(); },
      canUndo(){ return state.past.length>0; },
      canRedo(){ return state.future.length>0; }
    };
  }
  const api = { clamp, snap, snapNorm, pxToNorm, normToPx, moveBlock, resizeRect, createHistory };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TemplateEditorLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
