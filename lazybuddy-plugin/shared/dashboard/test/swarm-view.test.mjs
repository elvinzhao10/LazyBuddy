import assert from 'node:assert/strict';
import test from 'node:test';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { swarmModel } from '../ui/swarm-model.mjs';
import { createSwarmView } from '../ui/swarm-view.mjs';
import { createExecutionDestination } from '../ui/execution-destination.mjs';

const snapshot = () => ({ run_id: 'run:workers', project_id: 'project:workers', revision: 1,
  tasks: [
    { id: 'task:parent', title: 'Review the draft', scope: 'Draft', priority: 1, depends_on: [], execution: 'finished', verification: 'unverified', criteria: [],
      attempts: [{ id: 'attempt:first', worker_id: 'worker:a', execution: 'finished', verification: 'unverified', started_at: '2026-12-12T12:00:00Z', finished_at: '2026-12-12T12:01:00Z' }] },
    { id: 'task:child', title: 'Prepare the handoff', scope: 'Draft', priority: 2, depends_on: ['task:parent'], execution: 'running', verification: 'unverified', criteria: [],
      attempts: [
        { id: 'attempt:failed', worker_id: 'worker:b', execution: 'failed', verification: 'unverified', started_at: '2026-12-12T12:01:00Z', finished_at: '2026-12-12T12:02:00Z' },
        { id: 'attempt:active', worker_id: 'worker:a', execution: 'running', parent_task_id: 'task:parent', verification: 'unverified', started_at: '2026-12-12T12:02:00Z', finished_at: null },
        { id: 'attempt:unknown', worker_id: null, execution: 'cancelled', verification: 'unverified' },
      ] },
  ],
});

test('worker model reports native identities and explicit ancestry without deriving communication or capacity', () => {
  const input = snapshot();
  const model = swarmModel(input);
  assert.deepEqual(model.counts, { recorded: 2, active: 1, attempts: 4, finished: 1, failed: 1, cancelled: 1, unreported: 1 });
  assert.equal(model.workers[0].id, 'worker:a');
  assert.equal(model.workers[0].attempts[0].taskTitle, 'Prepare the handoff');
  assert.deepEqual(model.workers[0].attempts[0].parent, { id: 'task:parent', title: 'Review the draft', available: true });
  assert.equal(model.workers[1].attempts[0].parent, null, 'dependency alone never becomes ancestry');
  assert.equal(model.workers[0].attempts[1].execution.label, 'Finished', 'finished is not verified');
  input.tasks[1].attempts[1].parent_task_id = 'task:outside';
  assert.deepEqual(swarmModel(input).workers[0].attempts[0].parent, { id: 'task:outside', title: 'task:outside', available: false });
  assert.deepEqual(swarmModel(snapshot()), model, 'projection has no wall-clock input');
});

const traceEvent = (overrides = {}) => ({ kind: 'tool', name: 'read_file', worker_id: 'worker:a',
  task_id: 'task:child', attempt_id: 'attempt:active', status: 'completed',
  at: '2026-12-12T12:03:00.000Z', duration_ms: 18, server: null, ...overrides });

test('worker tool activity requires explicit identity and consistent task and attempt links', () => {
  const trace = [
    traceEvent(),
    traceEvent({ kind: 'mcp', name: 'search', server: 'docs', worker_id: 'worker:b', attempt_id: 'attempt:failed', status: 'failed' }),
    traceEvent({ kind: 'skill', name: 'review', task_id: null, attempt_id: null, status: 'started' }),
    traceEvent({ worker_id: null }),
    traceEvent({ worker_id: 'worker:missing' }),
    traceEvent({ task_id: 'task:missing' }),
    traceEvent({ attempt_id: 'attempt:failed' }),
    traceEvent({ task_id: 'task:parent', attempt_id: 'attempt:active' }),
    traceEvent({ kind: 'agent', name: 'handoff' }),
    traceEvent({ kind: 'hook' }),
    traceEvent({ kind: 'settings' }),
  ];
  const model = swarmModel(snapshot(), { trace, trace_total: 211 });
  assert.deepEqual(model.activity, { tool: 1, mcp: 1, skill: 1, unlinked: 5, retained: 11, total: 211 });
  assert.deepEqual(model.workers[0].activity.map(event => event.name), ['read_file', 'review']);
  assert.deepEqual(model.workers[1].activity.map(event => event.name), ['search']);
  assert.deepEqual(Object.keys(model.workers[0].activity[0]), ['kind', 'name', 'server', 'status', 'at', 'duration_ms']);
  assert.equal(swarmModel(snapshot()).workers[0].activity.length, 0);
});

test('worker activity mounts on expansion, preserves focus and disclosure, and renders only display fields', () => {
  globalThis.document = createMiniDom().document;
  const trace = [traceEvent({ name: '<read_file>', tool_input: 'private-input', result: 'private-result' }),
    traceEvent({ kind: 'mcp', name: 'search', server: 'docs', status: 'failed' }),
    traceEvent({ kind: 'skill', name: 'review', status: 'started' })];
  const view = createSwarmView({ model: swarmModel(snapshot(), { trace, trace_total: 205 }) });
  document.body.append(view.element);
  assert.match(view.element.querySelector('.execution-swarm-activity').textContent, /1 tool · 1 MCP · 1 skill/);
  assert.match(view.element.textContent, /Latest 3 of 205 runtime records/);
  assert.equal(view.element.querySelector('.execution-worker-activity-list'), null);
  const disclosure = view.element.querySelector('.execution-worker-activity');
  disclosure.open = true;
  disclosure.dispatchEvent({ type: 'toggle' });
  assert.equal(view.element.querySelectorAll('.execution-worker-activity-row').length, 3);
  assert.match(disclosure.textContent, /Tool · <read_file>/);
  assert.match(disclosure.textContent, /MCP · docs \/ search/);
  assert.match(disclosure.textContent, /Completed/);
  assert.match(disclosure.textContent, /Failed/);
  assert.match(disclosure.textContent, /Started/);
  assert.doesNotMatch(disclosure.textContent, /private-input|private-result/);
  assert.equal(disclosure.querySelector('read_file'), null, 'tool names render as text');
  disclosure.firstChild.focus();
  view.update(swarmModel(snapshot(), { trace: [traceEvent({ name: 'new_tool' }), ...trace], trace_total: 206 }));
  const updated = view.element.querySelector('.execution-worker-activity');
  assert.equal(updated.open, true);
  assert.equal(document.activeElement, updated.firstChild);
  assert.equal(view.element.querySelectorAll('.execution-worker-activity-row').length, 4);
  assert.match(updated.querySelector('.execution-worker-activity-row').textContent, /new_tool/);
  const stable = updated;
  view.update(swarmModel(snapshot(), { trace: [traceEvent({ name: 'new_tool' }), ...trace], trace_total: 206 }));
  assert.equal(view.element.querySelector('.execution-worker-activity'), stable);
  view.update(swarmModel(snapshot(), { trace: [traceEvent({ worker_id: null })] }));
  assert.equal(view.element.querySelector('.execution-worker-activity'), null);
  assert.match(view.element.textContent, /No tool activity linked to reported workers/);
  assert.match(view.element.textContent, /1 observation without matching worker links/);
});

test('worker controls select exact attempts and parent tasks, preserve disclosure and focus on updates', () => {
  globalThis.document = createMiniDom().document;
  const selected = [];
  const parents = [];
  const view = createSwarmView({ model: swarmModel(snapshot()), onAttemptSelect: value => selected.push(value), onTaskSelect: value => parents.push(value) });
  document.body.append(view.element);
  const control = view.element.querySelector('[data-swarm-attempt="attempt:active"]');
  assert.equal(control.tagName, 'BUTTON');
  assert.equal(control.type, 'button');
  control.click();
  assert.deepEqual(selected, [{ taskId: 'task:child', attemptId: 'attempt:active' }]);
  view.element.querySelector('[data-swarm-parent="task:parent"]').click();
  assert.deepEqual(parents, ['task:parent']);
  const disclosure = view.element.querySelector('.execution-worker-more');
  assert.equal(view.element.querySelector('[data-swarm-attempt="attempt:first"]'), null, 'closed attempts mount lazily');
  disclosure.open = true;
  disclosure.dispatchEvent({ type: 'toggle' });
  assert.ok(view.element.querySelector('[data-swarm-attempt="attempt:first"]'));
  control.focus();
  view.update(swarmModel(snapshot()));
  assert.equal(view.element.querySelector('[data-swarm-attempt="attempt:active"]'), control);
  assert.equal(document.activeElement, control);
  const changed = snapshot();
  changed.tasks[1].attempts[1].execution = 'finished';
  view.update(swarmModel(changed));
  assert.equal(view.element.querySelector('.execution-worker-more').open, true);
  assert.equal(document.activeElement.dataset.swarmAttempt, 'attempt:active');
});

test('large and absent worker sets retain full records with honest coverage', () => {
  globalThis.document = createMiniDom().document;
  const input = snapshot();
  input.tasks[0].attempts = Array.from({ length: 8 }, (_, index) => ({ id: `attempt:${index}`, worker_id: `worker:${index}`, execution: 'finished' }));
  input.tasks[1].attempts = [];
  const view = createSwarmView({ model: swarmModel(input) });
  assert.equal(view.element.querySelector('.execution-worker-grid').children.length, 6);
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 6, 'closed worker overflow mounts lazily');
  const more = view.element.querySelector('.execution-swarm-more');
  assert.match(more.firstChild.textContent, /2 more workers/);
  more.open = true;
  more.dispatchEvent({ type: 'toggle' });
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 8);
  view.update(swarmModel({ tasks: [{ attempts: [{ id: 'unknown', worker_id: null }] }] }));
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 0);
  assert.match(view.element.textContent, /Worker identities have not been reported/);
  assert.match(view.element.textContent, /1 attempt without a reported worker/);
  assert.equal(view.element.querySelector('.execution-swarm-count dd').textContent, '—');
});

test('bound Execution keeps worker overview stable on clocks and supports repeated exact-attempt selection', () => {
  globalThis.document = createMiniDom().document;
  const input = snapshot();
  const destination = createExecutionDestination({ runId: input.run_id, runSnapshot: input });
  document.body.append(destination.element);
  const query = selector => destination.element.querySelector(selector);
  const control = query('[data-swarm-attempt="attempt:active"]');
  destination.refreshClock();
  destination.updateRun(structuredClone(input));
  assert.equal(query('[data-swarm-attempt="attempt:active"]'), control);
  control.click();
  assert.equal(query('.execution-view').dataset.level, 'task');
  assert.equal(document.activeElement.dataset.nodeId, 'attempt:active');
  query('[data-swarm-attempt="attempt:failed"]').click();
  assert.equal(document.activeElement.dataset.nodeId, 'attempt:failed');
  assert.match(query('[data-testid="execution-inspector"]').textContent, /Attempt attempt:failed/);
  query('[data-swarm-parent="task:parent"]').click();
  assert.equal(query('.execution-view').dataset.level, 'batch');
  assert.equal(document.activeElement.dataset.nodeId, 'task:parent');
  assert.ok(query('.execution-graph-wrap'));
  assert.ok(query('.execution-timeline-panel'));
  destination.openRun({ runId: 'run:other' });
  assert.equal(query('.execution-swarm'), null);
});


test('outcome chart represents all recorded attempts and worker filters preserve precise scope', () => {
  globalThis.document = createMiniDom().document;
  const input = snapshot();
  const view = createSwarmView({ model: swarmModel(input) });
  document.body.append(view.element);
  const chart = view.element.querySelector('.execution-attempt-distribution');
  assert.match(chart.textContent, /Attempt outcomes · 4/);
  assert.match(chart.textContent, /1 Running/);
  assert.match(chart.textContent, /1 Cancelled/);
  const running = view.element.querySelector('[data-swarm-filter="running"]');
  running.focus(); running.click();
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 1);
  assert.equal(document.activeElement.dataset.swarmFilter, 'running');
  assert.ok(view.element.querySelector('[data-swarm-attempt="attempt:active"]'));
  view.element.querySelector('[data-swarm-filter="failed"]').click();
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 1);
  assert.ok(view.element.querySelector('[data-swarm-attempt="attempt:failed"]'));
  input.tasks[1].attempts = input.tasks[1].attempts.filter(attempt => attempt.execution !== 'failed');
  view.update(swarmModel(input));
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 0);
  assert.match(view.element.textContent, /No matching workers/);
  view.element.querySelector('[data-swarm-filter="all"]').click();
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 1);
});


test('worker filter controls omit redundant empty subsets without hiding a selected filter', () => {
  globalThis.document = createMiniDom().document;
  const input = snapshot();
  input.tasks[1].attempts = input.tasks[1].attempts.filter(attempt => attempt.execution !== 'failed');
  const view = createSwarmView({ model: swarmModel(input, { trace: [traceEvent()] }) });
  document.body.append(view.element);
  assert.equal(view.element.querySelector('.execution-worker-filters'), null, 'one running worker needs no redundant filter');
  assert.match(view.element.querySelector('.execution-swarm-activity').textContent, /1 tool/);
  assert.doesNotMatch(view.element.querySelector('.execution-swarm-activity').textContent, /0 MCP|0 skill/);
  view.update(swarmModel(snapshot()));
  const failure = view.element.querySelector('[data-swarm-filter="failed"]');
  failure.click();
  view.update(swarmModel(input));
  assert.equal(view.element.querySelector('[data-swarm-filter="failed"]').getAttribute('aria-pressed'), 'true');
  assert.match(view.element.textContent, /No matching workers/);
  view.element.querySelector('[data-swarm-filter="all"]').click();
  assert.equal(view.element.querySelectorAll('.execution-worker').length, 1);
  view.element.remove();
});
