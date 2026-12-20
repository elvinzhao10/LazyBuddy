import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createExecutionView } from '../ui/execution-view.mjs';
import { liveExecutionProjection } from '../ui/live-execution-model.mjs';

function fixture(callbacks = {}, taskId = null) {
  globalThis.document = createMiniDom().document;
  const snapshot = {
    run_id: 'run:bound', project_id: 'project:one', revision: 1,
    tasks: ['task:first', 'task:second'].map((id, index) => ({
      id, title: id, scope: 'Recorded task', priority: index, depends_on: [],
      execution: 'finished', verification: 'unverified', criteria: [],
      attempts: [{ id: `attempt:${index}`, worker_id: 'worker:one', execution: 'finished',
        verification: 'unverified', plan_revision: 1, evidence: [],
        started_at: `2026-10-10T12:00:0${index * 2}.000Z`,
        finished_at: `2026-10-10T12:00:0${index * 2 + 1}.000Z` }],
    })),
  };
  const projection = liveExecutionProjection(snapshot, { taskId, asOf: '2026-10-10T12:00:05.000Z' });
  const view = createExecutionView({ ...projection, callbacks });
  document.body.append(view.element);
  return view;
}

test('run interval clicks and keyboard activation hand off the exact task and attempt pair', () => {
  const calls = [];
  const legacy = [];
  const view = fixture({ onAttemptSelect: pair => { calls.push(pair); }, onSelect: value => legacy.push(value) });
  const bars = view.element.querySelectorAll('.execution-interval');
  bars[1].click();
  const enter = { type: 'keydown', key: 'Enter' };
  bars[0].dispatchEvent(enter);
  const space = { type: 'keydown', key: ' ' };
  bars[1].dispatchEvent(space);
  assert.deepEqual(calls, [
    { taskId: 'task:second', attemptId: 'attempt:1' },
    { taskId: 'task:first', attemptId: 'attempt:0' },
    { taskId: 'task:second', attemptId: 'attempt:1' },
  ]);
  assert.equal(enter.defaultPrevented, true);
  assert.equal(space.defaultPrevented, true);
  assert.deepEqual(legacy, []);
  assert.equal(view.getStats().selectedId, null, 'a handled handoff does not select an absent run-graph node');
  bars[0].dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(calls.length, 3, 'unrelated keys do not activate attempts');
});

test('task interval selection remains available without a handler or when the handoff declines', () => {
  for (const callbacks of [{}, { onAttemptSelect: () => false }]) {
    const view = fixture(callbacks, 'task:first');
    const bar = view.element.querySelector('.execution-interval');
    for (const event of [{ type: 'click' }, { type: 'keydown', key: 'Enter' }, { type: 'keydown', key: ' ' }]) {
      view.select(null);
      bar.dispatchEvent(event);
      assert.equal(view.getStats().selectedId, 'attempt:0');
      assert.ok(view.element.querySelector('[data-testid="execution-dock-open"]'));
    }
  }
});

test('keyboard handoff does not combine an attempt with a different task', () => {
  const calls = [];
  const view = fixture({ onAttemptSelect: pair => calls.push(pair) });
  const bar = view.element.querySelector('.execution-interval');
  bar.dataset.taskId = 'task:second';
  bar.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.deepEqual(calls, []);
  assert.equal(view.getStats().selectedId, null);
});
