import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createPlanWidgets, parsePlanWidgetBlocks, readPlanWidgetState } from '../ui/plan-widgets.mjs';

function render(spec, options) {
  globalThis.document = createMiniDom().document;
  return createPlanWidgets(parsePlanWidgetBlocks(`\`\`\`plan-widget\n${JSON.stringify(spec)}\n\`\`\``), options);
}

test('List and Board project the same declared items, literal owners, counts and edit action', () => {
  const spec = { type: 'board', title: 'Delivery', items: [
    { text: 'Build', status: 'in_progress', owner: '<img src=x>' },
    { text: 'Scope', status: 'planned' }, { text: 'Ship', status: 'done' },
    { text: 'Review', status: 'blocked', owner: 'Ada' }, { text: 'Docs', status: 'planned' },
  ] };
  const before = JSON.stringify(spec);
  let edited = null;
  const root = render(spec, { onEditWidget: block => { edited = block; } });
  const itemTexts = () => root.querySelectorAll('.plan-work-text').map(item => item.textContent);
  assert.deepEqual(itemTexts(), ['Scope', 'Docs', 'Build', 'Review', 'Ship']);
  assert.equal(root.querySelectorAll('.plan-work-lane').length, 4);
  assert.deepEqual(root.querySelectorAll('.plan-work-counts li').map(item => item.textContent),
    ['Planned: 2', 'In progress: 1', 'Blocked: 1', 'Done: 1']);
  assert.match(root.textContent, /Planned status/);
  assert.match(root.textContent, /Owner: <img src=x>/);
  assert.equal(root.querySelector('.plan-work-item .plan-work-text').textContent, 'Scope');
  assert.equal(root.querySelectorAll('img').length, 0);
  const list = root.querySelector('[data-segment="list"]');
  list.focus(); list.click();
  assert.equal(document.activeElement, list);
  assert.equal(list.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(itemTexts(), spec.items.map(item => item.text));
  assert.match(root.querySelector('.plan-work-item').textContent, /In progress/);
  assert.equal(root.querySelectorAll('.plan-work-lane').length, 0);
  root.querySelector('[data-segment="board"]').click();
  assert.equal(root.querySelectorAll('.plan-work-lane').length, 4);
  assert.equal(JSON.stringify(spec), before);
  assert.equal(edited, null, 'view changes never request a write');
  root.querySelector('[data-action="edit-plan-board-status"]').click();
  assert.equal(edited.boardItemIndex, 1, 'the first Board card is the second source item');
  assert.equal(edited.text, before);
  root.querySelector('[data-segment="list"]').click();
  root.querySelector('[data-action="edit-plan-board-status"]').click();
  assert.equal(edited.boardItemIndex, 0, 'the first List row is the first source item');
  root.querySelector('[data-action="edit-plan-widget"]').click();
  assert.equal(edited.text, before);
  assert.equal(edited.boardItemIndex, undefined);
});

test('empty lanes stay explicit and invalid declarations fall back to the original document', () => {
  const valid = { type: 'board', title: 'Work', items: [{ text: 'Task', status: 'planned' }] };
  const root = render(valid);
  assert.equal(root.querySelector('[data-action="edit-plan-board-status"]'), null);
  assert.equal(root.querySelectorAll('.plan-work-lane').length, 4);
  assert.equal(root.querySelectorAll('.plan-work-lane p').filter(item => item.textContent === 'No items').length, 3);
  for (const items of [[], [{ text: 'Task' }], [{ text: 'Task', status: 'verified' }],
    [{ text: 'Task', status: 'planned', owner: null }], [{ text: 'Task', status: 'planned', extra: true }]]) {
    const fallback = render({ ...valid, items });
    assert.equal(fallback.querySelectorAll('.plan-work-board').length, 0);
    assert.match(fallback.textContent, /unavailable.*original/);
  }
});

test('task filters keep source indexes and survive a widget refresh', () => {
  const spec = { type: 'board', title: 'Handover', items: [
    { text: 'Review', status: 'planned', owner: 'Facilities' },
    { text: 'Review', status: 'blocked', owner: 'Operations' },
    { text: 'Publish', status: 'done', owner: 'Operations' },
  ] };
  let edited;
  const root = render(spec, { onEditWidget: block => { edited = block; } });
  const search = root.querySelector('.plan-work-search');
  const status = root.querySelector('.plan-work-status');
  search.focus();
  search.value = 'OPERATIONS';
  search.dispatchEvent({ type: 'input' });
  assert.equal(document.activeElement, search);
  assert.equal(root.querySelectorAll('.plan-work-item').length, 2);
  status.value = 'blocked';
  status.dispatchEvent({ type: 'change' });
  assert.equal(root.querySelectorAll('.plan-work-lane').length, 1);
  assert.equal(root.querySelector('.plan-work-results').textContent, 'Showing 1 of 3 tasks');
  root.querySelector('[data-segment="list"]').click();
  root.querySelector('[data-action="edit-plan-board-status"]').click();
  assert.equal(edited.boardItemIndex, 1);
  const refreshed = render(spec, { widgetState: readPlanWidgetState(root) });
  assert.equal(refreshed.querySelector('.plan-work-board').dataset.boardMode, 'list');
  assert.equal(refreshed.querySelector('.plan-work-search').value, 'OPERATIONS');
  const restoredStatus = refreshed.querySelector('.plan-work-status');
  assert.equal(restoredStatus.value, 'blocked');
  restoredStatus.value = 'planned';
  restoredStatus.dispatchEvent({ type: 'change' });
  assert.equal(refreshed.querySelectorAll('.plan-work-item').length, 0);
  assert.equal(refreshed.querySelector('.plan-work-results').textContent, 'No matching tasks');
  refreshed.querySelector('.plan-work-clear').click();
  assert.equal(refreshed.querySelectorAll('.plan-work-item').length, 3);
  assert.equal(document.activeElement, refreshed.querySelector('.plan-work-search'));
});
