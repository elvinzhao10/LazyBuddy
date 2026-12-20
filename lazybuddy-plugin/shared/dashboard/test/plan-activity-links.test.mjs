import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createPlanActivity } from '../ui/plan-activity.mjs';

function fixture(count = 4) {
  const dom = createMiniDom();
  globalThis.document = dom.document;
  const items = Array.from({ length: count }, (_, index) => ({
    id: `decision-${index}`, kind: 'decision', revision: 3, title: `Choice ${index}`, chosen: 'Current', state: 'accepted',
  }));
  return { dom, project: { items }, plan: {
    id: 'plan-1', baseline_refs: items.map(item => ({ item_id: item.id, item_revision: 2 })),
  } };
}

test('decision focus validates exact considered revision and reveals a retained collapsed decision', () => {
  const { dom, project, plan } = fixture();
  const view = createPlanActivity(project, plan, { decisionLink: () => 'https://example.test/#decision' });
  document.body.append(view);
  assert.equal(view.querySelectorAll('[data-decision-id]').length, 3);
  assert.equal(view.focusDecision('decision-3', 3), false, 'current revision must not match considered revision');
  assert.equal(view.focusDecision('decision-3', '2'), false, 'revision is not coerced');
  assert.equal(view.focusDecision('unknown', 2), false);
  assert.equal(view.querySelectorAll('[data-decision-id]').length, 3, 'invalid targets do not reveal rows');
  assert.equal(view.focusDecision('decision-3', 2), true);
  const row = view.querySelector('[data-decision-id="decision-3"]');
  assert.equal(view.querySelector('.plan-activity-more').open, true);
  assert.equal(row.querySelector('.plan-decision-details').open, true);
  assert.equal(dom.document.activeElement, row.querySelector('.plan-decision-title'));
  assert.equal(row.querySelectorAll('[data-action="copy-decision-link"]').length, 1);
});

test('focus rejects decisions outside the retained limit and works without link controls', () => {
  const { project, plan } = fixture(101);
  const view = createPlanActivity(project, plan);
  assert.equal(view.focusDecision('decision-100', 2), false);
  assert.equal(view.focusDecision('decision-0', 2), true);
  assert.equal(view.querySelectorAll('[data-action="copy-decision-link"]').length, 0);
  assert.equal(createPlanActivity({ items: [] }, { baseline_refs: [] }).focusDecision('decision-0', 2), false);
});

test('copy uses considered identity and offers manual selection after clipboard denial', async t => {
  const { dom, project, plan } = fixture(1);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => original ? Object.defineProperty(globalThis, 'navigator', original) : delete globalThis.navigator);
  const copied = [];
  let denied = true;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: {
    writeText: async value => { if (denied) throw new Error('denied'); copied.push(value); },
  } } });
  const calls = [];
  const url = 'https://example.test/#plan=plan-1&decision=decision-0&revision=2';
  const view = createPlanActivity(project, plan, { decisionLink: target => { calls.push(target); return url; } });
  document.body.append(view);
  const copy = view.querySelector('[data-action="copy-decision-link"]');
  copy.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [{ decisionId: 'decision-0', revision: 2 }]);
  const fallback = view.querySelector('textarea');
  assert.equal(fallback.value, url);
  assert.equal(fallback.readOnly, true);
  assert.equal(fallback.getAttribute('aria-label'), 'Decision link');
  assert.equal(dom.document.activeElement, fallback);
  assert.match(view.querySelector('[role="status"]').textContent, /Select and copy/);
  let selected = false;
  fallback.select = () => { selected = true; };
  copy.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(selected, true);
  assert.equal(view.querySelectorAll('textarea').length, 1);
  denied = false;
  copy.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(copied, [url]);
  assert.equal(view.querySelector('textarea'), null);
  assert.equal(copy.disabled, false);
  assert.equal(view.querySelector('[role="status"]').textContent, 'Decision link copied.');
});

test('an unavailable link reports failure without copying empty content', async () => {
  const { project, plan } = fixture(1);
  const view = createPlanActivity(project, plan, { decisionLink: () => null });
  view.querySelector('[data-action="copy-decision-link"]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.querySelector('[role="status"]').textContent, 'Decision link unavailable.');
  assert.equal(view.querySelector('textarea'), null);
});
