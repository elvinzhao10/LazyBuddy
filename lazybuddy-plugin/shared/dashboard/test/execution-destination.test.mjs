import assert from 'node:assert/strict';
import test from 'node:test';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createExecutionDestination } from '../ui/execution-destination.mjs';
import { createExecutionView } from '../ui/execution-view.mjs';
import { liveExecutionProjection } from '../ui/live-execution-model.mjs';
import { createPlanActivity } from '../ui/plan-activity.mjs';
import { createLiveProjectViews } from '../ui/project-live-views.mjs';

const runId = 'run:bound';
const snapshot = {
  run_id: runId, project_id: 'project:field', revision: 3,
  tasks: ['Intake', 'Verify'].map((title, index) => ({
    id: `task:${index}`, title, scope: 'Delivery', priority: index, depends_on: [],
    execution: 'finished', verification: 'unverified', criteria: [],
    attempts: [{ id: `attempt:${index}`, worker_id: `worker:${index}`, execution: 'finished',
      verification: 'unverified', plan_revision: 1, evidence: [],
      started_at: '2026-12-12T12:00:00Z', finished_at: '2026-12-12T12:00:02Z' }],
  })),
};

test('unbound project worker events are visible without changing tracked run state', () => {
  globalThis.document = createMiniDom().document;
  const execution = createExecutionDestination({ runId: null });
  const panel = execution.element.querySelector('.execution-native-activity');
  assert.equal(panel.hidden, true);
  const entry = { agent_id: 'child:one', agent_type: 'explorer', last_event: 'SubagentStart', observed_at: '2026-12-18T16:54:22Z' };
  const activity = { scope: 'project', state: 'observed', total: 1, workers: [entry] };
  execution.updateNativeWorkers(activity);
  assert.equal(panel.hidden, false);
  assert.match(panel.textContent, /Start observed/);
  assert.match(panel.textContent, /do not establish task ownership/);
  assert.match(execution.element.textContent, /No observed task execution/);
  const details = panel.querySelector('details');
  details.open = false;
  execution.updateNativeWorkers({ ...activity, workers: [{ ...entry, last_event: 'SubagentStop' }] });
  assert.equal(panel.querySelector('details').open, false);
  assert.match(panel.textContent, /Stop observed/);
  execution.updateNativeWorkers({ scope: 'project', state: 'observed', total: 0, workers: [],
    role_total: 1, role_observations: [{ agent_type: 'explorer', last_event: 'SubagentStop', observed_at: entry.observed_at }] });
  assert.equal(panel.hidden, false);
  assert.match(panel.textContent, /1 recent session-role observation/);
  assert.match(panel.textContent, /reports roles without individual child identities/);
  assert.doesNotMatch(panel.textContent, /recent worker/);
  execution.updateNativeWorkers({ scope: 'project', state: 'unavailable', workers: [] });
  assert.equal(panel.hidden, true);
});

test('workflow, worker and timeline locations reopen only exact tasks and attempts in the fresh bound run', async () => {
  globalThis.document = createMiniDom().document;
  const run = structuredClone(snapshot);
  run.freshness = 'snapshot';
  run.tasks[1].execution = 'not_started';
  run.tasks[1].blocker = 'Awaiting the staffing roster';
  run.tasks[1].attempts[0].parent_task_id = 'task:0';
  const project = { project_id: 'project:board', repository_key: 'repo:board', runtime: 'fixture', revision: 1,
    sources: [], items: [], summary: {}, plans: [{ id: 'plan:site', title: 'Site review', declared_lifecycle: 'active',
      baseline_refs: [], source_freshness: 'current', source: { source_id: 'source:site', anchor_id: 'document' },
      native_runs: [{ runtime: 'fixture', native_project_id: run.project_id, run_id: runId }],
      text: '```plan-widget\n{"type":"workflow","title":"Review","steps":[{"id":"check","label":"Check","task_id":"task:1"}]}\n```' }] };
  const items = [];
  const destinations = [];
  const live = createLiveProjectViews({ project, adapter: {}, runId, runSnapshot: run,
    onOpenItem(item) { items.push(item); item.enter(); }, onDestinationRequest: id => destinations.push(id) });
  const { plans, execution } = live.views;
  document.body.append(plans.element, execution.element);
  await plans.open('plan:site');
  const link = { runId, nativeProjectId: run.project_id, taskId: 'task:1', planId: 'plan:site' };
  const query = selector => execution.element.querySelector(selector);
  const reader = () => query('[data-testid="execution-inspector"]');
  assert.equal(query('.execution-swarm').parentNode.firstChild, query('.execution-swarm'));
  plans.element.querySelector('.workflow-inspect').click();
  assert.deepEqual(items.map(item => item.executionLink), [link]);
  assert.equal(query('.execution-view').parentNode.firstChild, query('.execution-view'));
  assert.equal(query('.execution-view').firstChild, reader());
  assert.equal(document.activeElement, reader());
  assert.equal(query('.execution-item-blocker').textContent, run.tasks[1].blocker);
  assert.deepEqual(reader().querySelectorAll('.status').map(chip => chip.textContent), ['Blocked', 'Unverified']);
  const disclosure = reader().querySelector('details');
  disclosure.open = true;
  disclosure.querySelector('summary').focus();
  const update = structuredClone(run);
  update.revision += 1;
  update.tasks[1].blocker = 'Awaiting the final review';
  live.updateRun(update);
  assert.equal(query('.execution-item-blocker').textContent, update.tasks[1].blocker);
  assert.equal(reader().querySelector('details').open, true);
  assert.equal(document.activeElement, reader().querySelector('summary'));
  query('[data-swarm-attempt="attempt:1"]').click();
  const attempt = { ...link, attemptId: 'attempt:1' };
  assert.deepEqual(items[1].executionLink, attempt);
  assert.equal(document.activeElement, reader());
  assert.equal(reader().querySelector('details').open, false);
  assert.match(reader().textContent, /Worker worker:1/);
  query('[data-swarm-parent="task:0"]').click();
  assert.deepEqual(items[2].executionLink, { ...link, taskId: 'task:0' });
  query('.execution-interval[data-attempt-id="attempt:1"]').click();
  assert.equal(items[3].id, items[1].id);
  assert.equal(items.length, 4);
  assert.equal(items[0].enter(), true);
  assert.equal(document.activeElement, reader());
  assert.equal(reader().querySelector('code').textContent, link.taskId);
  assert.equal(execution.locationForTask(attempt).enter(), true);
  assert.match(query('[data-testid="execution-inspector"]').textContent, /Attempt attempt:1/);
  assert.equal(items.length, 4, 're-entry must not trigger another navigation');
  execution.activate();
  assert.equal(query('.execution-view').dataset.level, 'batch');
  assert.equal(query('.execution-swarm').parentNode.firstChild, query('.execution-swarm'));
  assert.equal(query('.execution-view').lastChild, reader());
  assert.equal(query('[data-crumb-level="plan"]').tagName, 'SPAN');
  assert.equal(items[1].enter(), true);
  assert.equal(query('[data-crumb-level="plan"]').tagName, 'BUTTON');

  for (const patch of [{ runId: 'other' }, { nativeProjectId: 'foreign' }, { taskId: 'missing' }, { attemptId: 'attempt:0' }]) {
    assert.equal(execution.locationForTask({ ...link, ...patch }), null);
  }
  assert.equal(execution.locationForTask({ ...link, planId: 'unlinked' }).executionLink.planId, undefined);
  live.clearWorkflowRun();
  assert.equal(execution.locationForTask(attempt), null);
  assert.equal(items[1].enter(), false);
  live.updateRun({ ...run, freshness: 'resync_required' });
  assert.equal(execution.locationForTask(link), null);
  live.updateRun(run);
  plans.element.querySelector('[data-run-id="run:bound"]').click();
  const runLink = { runId, nativeProjectId: run.project_id, planId: 'plan:site' };
  assert.deepEqual(destinations, []);
  assert.equal(query('.execution-view').dataset.level, 'batch');
  assert.deepEqual(items[4].executionLink, runLink);
  assert.equal(execution.locationForRun({ ...runLink, runId: 'wrong' }), null);
  assert.equal(query('.execution-board-lane[data-task-group="attention"] .execution-row[data-node-id="task:1"]').dataset.state, 'attention');
  assert.ok(query('.execution-board-lane[data-task-group="finished"] .execution-row[data-node-id="task:0"]'));
  query('.execution-row-control[data-node-id="task:1"]').click();
  assert.deepEqual(items[5].executionLink, link);
  assert.equal(query('.execution-view').firstChild, reader());
  assert.equal(document.activeElement, reader());
});

test('clock-only refreshes retain timeline controls after the last recorded boundary', () => {
  globalThis.document = createMiniDom().document;
  const active = structuredClone(snapshot);
  active.tasks[0].attempts[0].execution = 'running';
  active.tasks[0].attempts[0].finished_at = null;
  const { document: run, timeline } = liveExecutionProjection(active, { asOf: '2026-12-12T12:00:03.000Z' });
  const view = createExecutionView({ document: run, timeline });
  document.body.append(view.element);
  const selector = '.execution-interval[data-attempt-id="attempt:1"]';
  const initial = view.element.querySelector(selector);
  const width = initial.getAttribute('width');
  initial.focus();

  view.advanceTimelineClock(Date.parse('2026-12-12T12:00:10.000Z'), () => assert.fail('Clock should reuse the timeline model'));
  assert.equal(view.element.querySelector(selector), initial);
  assert.equal(document.activeElement, initial);
  assert.notEqual(initial.getAttribute('width'), width);

  const pane = view.element.querySelector('.execution-timeline-panel');
  pane.replaceWith = next => {
    const parent = pane.parentNode;
    pane.remove();
    parent.append(next);
  };
  view.advanceTimelineClock(Date.parse('2026-12-12T12:00:01.000Z'),
    () => liveExecutionProjection(active, { asOf: '2026-12-12T12:00:01.000Z' }).timeline);
  assert.notEqual(view.element.querySelector(selector), initial);
});

test('timeline opens and focuses the exact attempt while repeated polls retain the same controls', () => {
  globalThis.document = createMiniDom().document;
  const controls = document.createElement('section');
  const destination = createExecutionDestination({ runId, runElement: controls, runSnapshot: snapshot });
  document.body.append(destination.element);
  const query = selector => destination.element.querySelector(selector);
  const verification = query('[data-action="open-run-controls"]');
  assert.equal(verification.parentNode.className, 'cluster spread execution-title-row');
  assert.equal(query('.execution-crumbs [aria-current="page"]').tagName, 'SPAN');
  assert.equal(query('.execution-crumbs button'), null);
  verification.click();
  const disclosure = query('.execution-run-controls');
  assert.equal(disclosure.open, true);

  query('.execution-interval[data-attempt-id="attempt:1"]').dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(query('.execution-view').dataset.level, 'task');
  assert.equal(query('.execution-crumbs button').dataset.crumbLevel, 'batch');
  assert.match(query('[data-testid="execution-inspector"]').textContent, /Attempt attempt:1/);
  const focused = document.activeElement;
  assert.equal(focused.dataset.nodeId, 'attempt:1');

  destination.updateRun(structuredClone(snapshot));
  destination.updateRun(structuredClone(snapshot));
  assert.equal(query('[data-action="open-run-controls"]'), verification);
  assert.equal(query('.execution-run-controls'), disclosure);
  assert.equal(disclosure.open, true);
  assert.equal(document.activeElement, focused);

  const changed = structuredClone(snapshot);
  changed.tasks[1].attempts[0].verification = 'verified';
  destination.updateRun(changed);
  assert.match(query('.execution-node[data-node-id="attempt:1"]').textContent, /Verified/);
  assert.equal(document.activeElement.dataset.nodeId, 'attempt:1');
  verification.focus();
  destination.updateRun({ ...changed, revision: changed.revision + 1 });
  assert.equal(document.activeElement, verification);
  destination.openRun({ planId: 'plan:field', runId, nativeProjectId: 'project:other' });
  assert.equal(query('.execution-view'), null);
  assert.match(destination.element.textContent, /project:other/);
  destination.openRun({ planId: 'plan:field', runId, nativeProjectId: snapshot.project_id });
  assert.equal(query('.execution-view').dataset.level, 'batch');
  destination.openRun({ planId: 'plan:field', runId: 'run:other' });
  assert.equal(query('.execution-run-controls'), null);
  assert.equal(query('.execution-view'), null);
  assert.match(destination.element.textContent, /Run not bound to this service/);
});

test('plan activity offers only bound plan references on recorded run-link events', () => {
  globalThis.document = createMiniDom().document;
  const linked = [];
  const run = { run_id: runId, native_project_id: snapshot.project_id };
  const plan = {
    id: 'plan:field', native_runs: [run],
    activity: { entries: [runId, 'run:other'].map(run_id => ({
      operation: 'link_native_run', run_id, occurred_at: '2026-12-12T12:00:03Z', project_revision: 1,
    })) },
  };
  const view = createPlanActivity({ items: [] }, plan, { onOpenRun: id => linked.push(id) });
  const buttons = view.querySelectorAll('button');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, 'Open run run:bound');
  buttons[0].click();
  assert.deepEqual(linked, [run]);
  const ambiguous = createPlanActivity({ items: [] },
    { ...plan, native_runs: [run, { ...run, native_project_id: 'project:other' }] },
    { onOpenRun: id => linked.push(id) });
  assert.equal(ambiguous.querySelectorAll('button').length, 0);
});
