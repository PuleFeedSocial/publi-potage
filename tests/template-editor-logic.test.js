const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('../scripts/template-editor-logic');

test('px/norm conversion roundtrip', () => {
  assert.equal(logic.normToPx(0.5, 940), 470);
  assert.equal(logic.pxToNorm(235, 940), 0.25);
});

test('snapNorm snaps and clamps', () => {
  assert.equal(logic.snapNorm(0.113, 0.01, true), 0.11);
  assert.equal(logic.snapNorm(1.2, 0.01, true), 1);
  assert.equal(logic.snapNorm(0.113, 0.01, false), 0.113);
});

test('moveBlock moves text/table/rect blocks', () => {
  assert.deepEqual(logic.moveBlock({type:'text',x:0.1,y:0.2}, 0.05, -0.1), {type:'text',x:0.15000000000000002,y:0.1});
  const t = logic.moveBlock({type:'table',colX:[0.1,0.2],rowY:[0.3]}, 0.01, 0.02);
  assert.deepEqual(t.colX, [0.11,0.21000000000000002]);
  assert.deepEqual(t.rowY, [0.32]);
  const b = logic.moveBlock({type:'branches',rect:{x:0.1,y:0.2,w:0.5,h:0.1}}, 0.1, 0);
  assert.equal(b.rect.x, 0.2);
  assert.equal(b.rect.w, 0.5);
});

test('resizeRect clamps to bounds and min size', () => {
  const r = logic.resizeRect({x:0.1,y:0.1,w:0.2,h:0.2}, 'se', 0.5, 0.5, 0.05, 0.05);
  assert.equal(r.w, 0.7);
  assert.equal(r.h, 0.7);
  const r2 = logic.resizeRect({x:0.1,y:0.1,w:0.2,h:0.2}, 'nw', 0.5, 0.5, 0.05, 0.05);
  assert.ok(Math.abs(r2.w - 0.05) < 1e-9);
  assert.ok(Math.abs(r2.h - 0.05) < 1e-9);
});

test('history undo/redo', () => {
  const h = logic.createHistory({a:1});
  h.set({a:2});
  h.set({a:3});
  assert.deepEqual(h.get(), {a:3});
  assert.deepEqual(h.undo(), {a:2});
  assert.deepEqual(h.undo(), {a:1});
  assert.deepEqual(h.redo(), {a:2});
  h.set({a:9});
  assert.equal(h.canRedo(), false);
  assert.deepEqual(h.get(), {a:9});
});

test('snapToGuides snaps to nearby guides and Alt disables snap', () => {
  assert.equal(logic.snapToGuides(0.496, [0.5], 0.005, true, 0.008), 0.5);
  assert.equal(logic.snapToGuides(0.496, [0.5], 0.005, false, 0.008), 0.496);
  assert.equal(logic.snapToGuides(0.213, [0.5], 0.005, true, 0.008), 0.215);
});

test('branch count variant filtering prioritizes matching range over generic', () => {
  const templates = [
    { id: 1, name: 'General', branch_range: null },
    { id: 2, name: 'Chica', branch_range: { min: 1, max: 3 } },
    { id: 3, name: 'Grande', branch_range: { min: 4, max: null } }
  ];
  assert.deepEqual(logic.filterTemplatesForBranches(templates, 2).map(t => t.id), [2]);
  assert.deepEqual(logic.filterTemplatesForBranches(templates, 5).map(t => t.id), [3]);
  assert.deepEqual(logic.filterTemplatesForBranches([templates[0]], 5).map(t => t.id), [1]);
  assert.deepEqual(logic.filterTemplatesForBranches(templates, 0).map(t => t.id), [1]);
});
