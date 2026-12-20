import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniDom } from './fixtures/mini-dom.mjs';

const dom = createMiniDom();
globalThis.document = dom.document;
globalThis.CSS = { escape: value => String(value).replace(/[^A-Za-z0-9_-]/g, '\\$&') };

const { createLiveProjectViews } = await import('../ui/project-live-views.mjs');
const { createProjectShell } = await import('../ui/project-shell.mjs');
const { overviewBundle } = await import('../ui/live-project-adapter.mjs');
const { createPlansView } = await import('../ui/plans-destination.mjs');

const project = {
  schema_version: 1, project_id: 'project:live', runtime: 'LazyBuddy', repository_key: 'repo:live',
  revision: 3, baseline_revision: 1, observation_revision: 0,
  summary: { accepted_features: 1, accepted_principles: 0, accepted_requirements: 0, accepted_decisions: 0,
    plan_count: 1, unassigned_item_ids: [], pending_proposals: 0 },
  sources: [{ id: 'source:plan', path: '.omo/plans/live.md', role: 'plan', revision: 1, accepted_sha256: 'a'.repeat(64),
    observation: { status: 'current', sha256: 'a'.repeat(64), path: '.omo/plans/live.md', observed_at: '2026-10-10T12:00:00.000Z' } },
  { id: 'source:research', path: 'research/live.md', role: 'research', revision: 1, accepted_sha256: 'c'.repeat(64),
    observation: { status: 'current', sha256: 'c'.repeat(64), path: 'research/live.md', observed_at: '2026-10-10T12:00:00.000Z' } }],
  items: [{ id: 'feature:live', kind: 'feature', state: 'accepted', title: 'Live shell', revision: 1,
    source: { source_id: 'source:plan', sha256: 'a'.repeat(64), anchor_id: 'document' }, source_freshness: 'current', contributing_plan_ids: ['plan:live'] }],
  plans: [{ id: 'plan:live', title: 'Live dashboard plan', revision: 1, declared_lifecycle: 'active', baseline_refs: [],
    baseline_reference_status: 'unassessed', stale_item_ids: [], source_freshness: 'current',
    source: { source_id: 'source:plan', sha256: 'a'.repeat(64), anchor_id: 'heading:Work' },
    native_runs: [{ runtime: 'LazyBuddy', native_project_id: 'project:live', run_id: 'run-live' }], native_observations: [] }],
  proposals: [], architecture: [], research: [{ id: 'research:live', question: 'Can the live shell keep native context?',
    sources: ['research/live.md'], captured_at: '2026-10-10T12:00:00.000Z',
    findings: 'The registered source remains readable from its native identity.', uncertainty: 'Run execution is outside this finding.',
    recommendation: 'Keep the source and evidence links adjacent.', promotion_proposal_id: null,
    recorded_by: 'test:live', recorded_at: '2026-10-10T12:00:00.000Z', revision: 1 }],
  reconciliations: [], observations: [], invalidations: [], artifacts: [{ id: 'artifact:research', type: 'research',
    producer: 'test:live', path: 'research/live.md', sha256: 'c'.repeat(64), registered_by: 'test:live',
    registered_at: '2026-10-10T12:00:00.000Z' }], requests: [], issues: [],
  worktrees: { status: 'observed', identity: { basis: 'registry', repository_key: 'repo:live', shared: true },
    entries: [{ root: '/tmp/live', branch: 'main', head: 'b'.repeat(40), current: true, kind: 'main' }] },
};

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('workflow uses only the exact linked run, updates in place and opens its selected task', async () => {
  const snapshot = structuredClone(project);
  const workflow = { type: 'workflow', title: 'Field handover',
    steps: [{ id: 'prepare', label: 'Prepare handover', task_id: 'task:handover' }] };
  snapshot.plans[0].text = '# Work\n\n```plan-widget\n' + JSON.stringify(workflow) + '\n```\n';
  const opened = [];
  const planView = createPlansView(snapshot, { adapter: {}, onOpenRun: next => opened.push(next) });
  document.body.append(planView.element);
  await planView.open('plan:live');
  const task = { id: 'task:handover', title: 'Prepare handover', execution: 'running', verification: 'unverified' };
  const run = { run_id: 'run-live', project_id: 'project:live', freshness: 'snapshot', tasks: [task] };
  const find = () => planView.element.querySelector('.workflow-inspect');
  planView.updateRun({ ...run, project_id: 'project:foreign' });
  assert.equal(find(), null);
  planView.updateRun({ ...run, run_id: 'run:foreign' });
  assert.equal(find(), null);
  planView.updateRun({ ...run, freshness: 'resync_required' });
  assert.equal(find(), null);

  planView.updateRun(run);
  const inspect = find();
  assert.ok(inspect);
  inspect.focus();
  planView.updateRun({ ...run, tasks: [{ ...task, execution: 'finished' }] });
  assert.equal(find(), inspect);
  assert.equal(document.activeElement, inspect);
  inspect.click();
  assert.deepEqual(opened, [{ planId: 'plan:live', runId: 'run-live', nativeProjectId: 'project:live', taskId: 'task:handover' }]);
  planView.updateRun(null);
  assert.equal(find(), null);
  planView.element.remove();
});

test('research search and capture drafts survive polls; revision-checked failure retains the draft and success preserves newer edits', async () => {
  let received; let accept;
  const live = createLiveProjectViews({ project, adapter: {
    source: async id => ({ path: id, content: '# Original' }), detail: async () => { throw new Error('unused'); },
    command: async value => { received = value; return new Promise(resolve => { accept = resolve; }); },
    assessTransition: async () => ({ allowed: false, reasons: [] })
  } });
  const root = live.views.research.element; document.body.append(root); await tick();
  const search = root.querySelector('input[type="search"]'); search.value = 'native context'; search.dispatchEvent({ type: 'input' });
  assert.equal(root.querySelectorAll('[data-research-id]').length, 1);
  const form = root.querySelector('form'); const inputs = [...form.querySelectorAll('input,textarea')];
  inputs[0].value = 'How to resume?'; inputs[1].value = 'research/live.md'; inputs[2].value = 'Retain exact artifacts.';
  live.update({ ...project, revision: 4 }); assert.equal(inputs[0].value, 'How to resume?'); assert.equal(search.value, 'native context');
  form.dispatchEvent({ type: 'submit', preventDefault() {} });
  assert.equal(received.expected_revision, 4); assert.equal(received.operation, 'record_research_findings');
  accept({ receipt: { status: 'conflict', reason: 'REVISION_CONFLICT' } }); await tick();
  assert.equal(inputs[2].value, 'Retain exact artifacts.'); assert.match(form.textContent, /REVISION_CONFLICT/);
  form.dispatchEvent({ type: 'submit', preventDefault() {} }); inputs[2].value = 'New draft while saving';
  accept({ receipt: { status: 'saved' } }); await tick();
  assert.equal(inputs[2].value, 'New draft while saving'); assert.equal(inputs[0].value, '');
  search.value = 'no-match'; search.dispatchEvent({ type: 'input' });
  assert.match(root.textContent, /No research matches/);
});

test('research can register a captured source hash and keeps web references inert until explicitly opened', async () => {
  let command;
  const snapshot = { ...project, artifacts: [], research: [{ ...project.research[0], sources: ['research/live.md', 'https://example.org/research'] }] };
  const live = createLiveProjectViews({ project: snapshot, adapter: {
    source: async id => ({ path: id, content: '# Source', sha256: 'c'.repeat(64) }),
    command: async value => { command = value; return { receipt: { status: 'saved' } }; },
    detail: async () => { throw new Error('unused'); }, assessTransition: async () => ({ allowed: false, reasons: [] })
  } });
  await tick(); const root = live.views.research.element;
  const register = [...root.querySelectorAll('button')].find(button => button.textContent === 'Register evidence reference');
  register.click(); await tick();
  assert.equal(command.operation, 'artifact.register'); assert.equal(command.expected_revision, 3);
  assert.equal(command.payload.path, 'research/live.md'); assert.equal(command.payload.sha256, 'c'.repeat(64));
  assert.match(root.textContent, /Evidence reference registered/);
  const link = [...root.querySelectorAll('a')].find(link => link.textContent === 'Open web source');
  assert.equal(link.href, 'https://example.org/research'); assert.equal(link.rel, 'noopener noreferrer');
});

function browsingFixture(source, extraPlans = [], routes = {}) {
  const second = { ...project.plans[0], id: 'plan:archive', title: 'Archived delivery', declared_lifecycle: 'completed',
    source: { source_id: 'source:research', sha256: 'c'.repeat(64), anchor_id: 'document' } };
  const snapshot = { ...project, plans: [...project.plans, second, ...extraPlans] };
  const live = createLiveProjectViews({ project: snapshot, ...routes, adapter: {
    source: source ?? (async id => ({ path: id, content: `# Original ${id}` })),
    command: async () => { throw new Error('not used'); },
    assessTransition: async () => ({ allowed: false, reasons: [] }),
    detail: async () => { throw new Error('not used'); },
  } });
  return { live, snapshot, plans: live.views.plans.element };
}

test('Plans opens the first document only when the destination is activated', async () => {
  const reads = [];
  const { live, plans, snapshot } = browsingFixture(async id => {
    reads.push(id);
    return { path: id, content: '# Original' };
  });
  live.update({ ...snapshot, revision: 4 });
  await tick();
  assert.deepEqual(reads, []);
  await live.views.plans.activate();
  assert.equal(reads.length, 1);
  assert.ok(plans.querySelector('[data-testid="document-view"]'));
  await live.views.plans.activate();
  assert.equal(reads.length, 1);
});

test('compact plan selection defers the first source read and returns to the same filtered index', async () => {
  const Observer = globalThis.ResizeObserver;
  let disconnected = false;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() { disconnected = true; }
  };
  try {
    const reads = [];
    let route = 'plans';
    const { live, plans } = browsingFixture(async id => {
      reads.push(id);
      return { path: id, content: '# Original' };
    }, [], {
      onOpenPlan(id) { route = id; live.views.plans.open(id); },
      onReturnToPlans(fromList) {
        assert.equal(fromList, true);
        route = 'plans';
        live.views.plans.activate();
      },
    });
    plans.querySelector('.plan-detail').getClientRects = () => plans.dataset.panel === 'index' ? [] : [{}];
    await live.views.plans.activate();
    assert.deepEqual(reads, []);
    const search = plans.querySelector('.plan-search');
    search.value = 'Archived';
    search.dispatchEvent({ type: 'input' });
    plans.querySelector('[data-plan-status="completed"]').click();
    plans.querySelector('[data-plan-id="plan:archive"]').click();
    await tick();
    assert.equal(route, 'plan:archive');
    assert.deepEqual(reads, ['source:research']);
    assert.equal(disconnected, true);
    assert.equal(plans.dataset.panel, 'detail');
    plans.querySelector('.plan-back').click();
    assert.equal(route, 'plans');
    assert.equal(plans.dataset.panel, 'index');
    assert.equal(search.value, 'Archived');
    assert.equal(plans.querySelector('[data-plan-status="completed"]').getAttribute('aria-pressed'), 'true');
    assert.equal(document.activeElement.dataset.planId, 'plan:archive');
  } finally {
    globalThis.ResizeObserver = Observer;
  }
});

test('plan filters search native title, id and source path while retaining the selected document and input focus through polling', async () => {
  const { live, snapshot, plans } = browsingFixture(); await live.views.plans.activate();
  const search = plans.querySelector('input[type="search"]');
  const active = plans.querySelector('[data-plan-status="active"]');
  const all = plans.querySelector('[data-plan-status="all"]');
  const count = plans.querySelector('[role="status"]');
  const original = plans.querySelector('[data-testid="document-view"]');
  const resultIds = () => [...plans.querySelectorAll('[data-plan-id]')].map(control => control.dataset.planId);
  for (const query of ['ARCHIVED DELIVERY', 'plan:archive', 'research/live.md']) {
    search.value = query; search.dispatchEvent({ type: 'input' });
    assert.deepEqual(resultIds(), ['plan:archive']); assert.equal(count.textContent, '1 of 2 plans');
    assert.equal(plans.querySelector('[data-testid="document-view"]'), original);
  }
  assert.equal(all.getAttribute('aria-label'), 'All, 1 plan');
  assert.equal(active.getAttribute('aria-label'), 'Active, 0 plans');
  assert.ok(plans.querySelector('.plan-row-path'), 'a source-only match tells the user why the plan surfaced');
  active.click();
  assert.equal(resultIds().length, 0); assert.match(plans.textContent, /No plans match/);
  search.focus(); live.update({ ...snapshot, revision: 4 }); await tick();
  assert.equal(plans.querySelector('input[type="search"]'), search);
  assert.equal(document.activeElement, search); assert.equal(search.value, 'research/live.md');
  assert.equal(active.getAttribute('aria-pressed'), 'true'); assert.equal(plans.querySelector('[data-testid="document-view"]'), original);
  const order = plans.querySelector('.plan-order');
  order.value = 'title'; order.dispatchEvent({ type: 'change' });
  all.click();
  assert.equal(all.getAttribute('aria-pressed'), 'true'); assert.equal(order.value, 'title');
  assert.deepEqual(resultIds(), ['plan:archive']);
  const clear = plans.querySelector('.plan-clear-filters'); clear.click();
  assert.deepEqual(resultIds(), ['plan:live', 'plan:archive']); assert.equal(document.activeElement, search);
  assert.equal(clear.hidden, true);
  assert.equal(plans.querySelector('.plan-row-path'), null, 'unfiltered rows keep file paths in the reader');
});

test('a plan opened outside the visible result batch is revealed while its search and lifecycle filter stay active', async () => {
  const extraPlans = Array.from({ length: 27 }, (_, index) => ({
    ...project.plans[0], id: `plan:extra-${index}`, title: `Delivery ${index}`,
  }));
  const { live, plans } = browsingFixture(undefined, extraPlans); await tick();
  const search = plans.querySelector('input[type="search"]');
  search.value = 'Delivery'; search.dispatchEvent({ type: 'input' });
  const active = plans.querySelector('[data-plan-status="active"]');
  active.click();
  assert.equal(plans.querySelectorAll('[data-plan-id]').length, 25);
  search.focus();
  await live.views.plans.open('plan:extra-26');
  const selected = plans.querySelector('[data-plan-id="plan:extra-26"]');
  assert.equal(selected.getAttribute('aria-pressed'), 'true');
  assert.equal(selected.dataset.revealed, 'true');
  assert.equal(plans.querySelectorAll('[data-plan-id]').length, 26);
  assert.equal(document.activeElement, search);
  assert.equal(search.value, 'Delivery'); assert.equal(active.getAttribute('aria-pressed'), 'true');
  await live.views.plans.open('plan:archive');
  assert.equal(plans.querySelector('[data-plan-id="plan:archive"]'), null);
  assert.match(plans.querySelector('.plan-detail').textContent, /Archived delivery/);
});

test('source responses never steal focus or replace a newer cached plan selection', async () => {
  let complete;
  const { plans } = browsingFixture(async id => id === 'source:research'
    ? new Promise(resolve => { complete = resolve; }) : { path: id, content: '# First source' });
  await tick();
  plans.querySelector('[data-plan-id="plan:archive"]').click();
  const selected = plans.querySelector('[data-plan-id="plan:archive"]');
  assert.equal(document.activeElement, selected, 'focus moves to the replacement index control immediately');
  const search = plans.querySelector('input'); search.focus();
  complete({ path: 'research/live.md', content: '# Second source' }); await tick();
  assert.equal(document.activeElement, search, 'the completed read does not move focus from search');
  plans.querySelector('[data-plan-id="plan:live"]').click(); await tick();
  plans.querySelector('[data-plan-id="plan:archive"]').click();
  plans.querySelector('[data-plan-id="plan:live"]').click(); await tick();
  complete({ path: 'research/live.md', content: '# Delayed obsolete source' }); await tick();
  assert.match(plans.querySelector('.plan-detail').textContent, /First source/);
  assert.doesNotMatch(plans.querySelector('.plan-detail').textContent, /Delayed obsolete/);
});

test('a failed registered source read can retry in place and clears busy feedback on success', async () => {
  let calls = 0;
  const { live, plans } = browsingFixture(async id => {
    calls += 1; if (calls === 1) throw new Error('Temporarily missing');
    return { path: id, content: '# Recovered original' };
  });
  await live.views.plans.activate();
  assert.match(plans.textContent, /Temporarily missing/);
  const retry = plans.querySelector('[data-action="retry-plan-source"]'); assert.ok(retry); retry.click();
  await tick();
  assert.match(plans.textContent, /Recovered original/);
  assert.equal(plans.querySelector('[data-action="retry-plan-source"]'), null);
  assert.equal(plans.querySelector('.plan-document-host').getAttribute('aria-busy'), 'false');
});

test('project summary figures refresh from the current native projection', async () => {
  const { live, snapshot } = browsingFixture(); await tick();
  const summary = live.views.project.element.querySelector('.project-summary');
  assert.equal(summary.querySelector('strong').textContent, '1');
  live.update({ ...snapshot, revision: 4, summary: { ...snapshot.summary, accepted_features: 7, plan_count: 2 } });
  assert.deepEqual([...summary.querySelectorAll('strong')].map(value => value.textContent), ['7', '0', '0', '0', '2']);
});

test('plan widgets use the accepted plan, keep authored text inert, and preserve the original document', async () => {
  let reads = 0;
  const text = [
    '## Validation', '- [x] Inspect the sample', '- [ ] Record findings', '',
    '```plan-widget', '{"type":"note","title":"Review","text":"<iframe src=example>"}', '```', '',
    '```plan-widget', '{"type":"milestones","title":"Impossible dates","items":[{"text":"Bad","date":"2026-02-31"}]}', '```',
  ].join('\n');
  const plan = { ...project.plans[0], text, registered_at: '2026-10-10T12:00:00.000Z' };
  const live = createLiveProjectViews({ project: { ...project, project_id: 'project:widgets', repository_key: 'repo:widgets', plans: [plan] }, adapter: {
    source: async () => { reads += 1; return { path: 'working.md', content: '# Current source\n\nWorking draft.' }; },
  } });
  const plans = live.views.plans;
  await plans.activate();
  const summary = plans.element.querySelector('.plan-summary');
  assert.equal(summary.hidden, false);
  assert.match(summary.textContent, /1 of 2 marked/);
  assert.match(summary.textContent, /<iframe src=example>/);
  assert.equal(summary.querySelector('iframe'), null);
  assert.doesNotMatch(summary.textContent, /Impossible dates/);
  assert.match(summary.textContent, /Some blocks are unavailable/);
  assert.equal(reads, 0, 'structured plans use the accepted projection without a source read');
  const toolbar = plans.element.querySelector('.plan-source-toolbar');
  toolbar.querySelector('[data-document-mode="source"]').click();
  toolbar.querySelector('[data-document-mode="rendered"]').click();
  toolbar.querySelector('[data-document-mode="source"]').click();
  await tick();
  assert.equal(reads, 1, 'mode changes share the in-flight source read');
  assert.equal(summary.hidden, true);
  assert.match(plans.element.querySelector('.document-source').textContent, /Working draft/);
});

test('trend data disclosure survives a fresh reader with the same stored plan', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const saved = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value),
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'sessionStorage', previous) : delete globalThis.sessionStorage);
  const snapshot = { ...structuredClone(project), project_id: 'project:trend-reload', repository_key: 'repo:trend-reload' };
  snapshot.plans[0].text = '# Review\n\n```plan-widget\n' + JSON.stringify({
    type: 'trend', title: 'Coverage', unit: 'hours', labels: ['Mon', 'Tue'], series: [{ label: 'Actual', values: [20, 22] }],
  }) + '\n```\n';
  const first = createPlansView(snapshot, { adapter: {} });
  document.body.append(first.element);
  await first.open(snapshot.plans[0].id, { canvas: true });
  const selector = first.element.querySelector('.plan-trend-period');
  assert.equal(selector.value, 'Tue');
  assert.equal(first.element.querySelector('.plan-trend-value').textContent, '22 hours');
  selector.value = 'Mon';
  selector.dispatchEvent({ type: 'change', bubbles: true });
  assert.equal(first.element.querySelector('.plan-trend-value').textContent, '20 hours');
  const data = first.element.querySelector('.plan-trend-data');
  data.open = true; data.dispatchEvent({ type: 'toggle', bubbles: true });
  assert.match(saved.get('lazyseries-plan-reader') ?? '', /dataOpen/);
  const second = createPlansView(snapshot, { adapter: {} });
  document.body.append(second.element);
  await second.open(snapshot.plans[0].id, { canvas: true });
  assert.equal(second.element.querySelector('.plan-trend-data').open, true, saved.get('lazyseries-plan-reader'));
  assert.equal(second.element.querySelector('.plan-trend-period').value, 'Mon');
  assert.equal(second.element.querySelector('.plan-trend-value').textContent, '20 hours');
  first.element.remove(); second.element.remove();
});

test('long canvases expose a widget jump control that opens and focuses the target', async () => {
  const snapshot = structuredClone(project);
  snapshot.plans[0].text = '# Review\n\n' + ['Progress', 'Research', 'Schedule', 'Alternatives'].map(title =>
    '```plan-widget\n' + JSON.stringify({ type: 'comparison', title, columns: ['Name', 'Value'], rows: [['A', 1]] }) + '\n```').join('\n\n');
  const view = createPlansView(snapshot, { adapter: {} });
  document.body.append(view.element);
  await view.open('plan:live', { canvas: true });
  const jump = view.element.querySelector('.plan-widget-jump');
  const target = view.element.querySelectorAll('details.plan-widget').at(-1);
  assert.equal(Boolean(target.open), false);
  jump.value = '3'; jump.dispatchEvent({ type: 'change', bubbles: true });
  assert.equal(target.open, true);
  assert.equal(document.activeElement, target.querySelector('summary'));
  assert.equal(jump.value, '');
  view.element.remove();
});

test('mixed canvases filter by category, restore the filter and reveal a hidden jump target', async t => {
  const saved = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, String(value)),
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'sessionStorage', previous) : delete globalThis.sessionStorage);
  const snapshot = structuredClone(project);
  const specs = [
    { type: 'metrics', title: 'Capacity', items: [{ label: 'Hours', value: 24 }] },
    { type: 'note', title: 'Constraints', text: 'Confirm the venue.' },
    { type: 'progress', title: 'Actions', items: [{ text: 'Book room', checked: false }] },
    { type: 'comparison', title: 'Options', columns: ['Name', 'Value'], rows: [['A', 1], ['B', 2]] },
  ];
  snapshot.plans[0].text = '# Review\n\n' + specs.map(spec => '```plan-widget\n' + JSON.stringify(spec) + '\n```').join('\n\n');
  const view = createPlansView(snapshot, { adapter: {} });
  document.body.append(view.element);
  await view.open('plan:live', { canvas: true });
  const insights = view.element.querySelector('[data-canvas-filter="insights"]');
  assert.ok(insights);
  insights.click();
  assert.equal(insights.getAttribute('aria-pressed'), 'true');
  assert.equal(view.element.querySelector('.plan-widget-note').hidden, true);
  assert.equal(view.element.querySelector('.plan-widget-metrics').hidden, false);
  const restored = createPlansView(snapshot, { adapter: {} });
  document.body.append(restored.element);
  await restored.open('plan:live', { canvas: true });
  assert.equal(restored.element.querySelector('.plan-widget-note').hidden, true);
  const jump = restored.element.querySelector('.plan-widget-jump');
  jump.value = '1'; jump.dispatchEvent({ type: 'change', bubbles: true });
  assert.equal(restored.element.querySelector('.plan-widget-note').hidden, false);
  assert.equal(restored.element.querySelector('button[data-canvas-filter="all"]').getAttribute('aria-pressed'), 'true');
  view.element.remove(); restored.element.remove();
});

test('direct Canvas focuses the reader, pairs only adjacent compact widgets and returns to plans', async () => {
  const snapshot = structuredClone(project);
  const specs = [
    { type: 'metrics', title: 'Summary', items: [{ label: 'Total', value: 36 }] },
    { type: 'trend', title: 'Progress', labels: ['A', 'B'], series: [{ label: 'Hours', values: [10, 16] }], unit: 'h' },
    { type: 'decision', title: 'Choice', choices: [{ label: 'Proceed' }, { label: 'Hold' }], selected: 0 },
    { type: 'comparison', title: 'Detailed costs', columns: ['Name', 'Value'], rows: [['A', 12], ['B', 24]] },
    { type: 'workflow', title: 'Steps', steps: [{ id: 'first', label: 'Start' }, { id: 'second', label: 'Finish', depends_on: ['first'] }] },
    { type: 'milestones', title: 'Dates', items: [{ text: 'Meet' }, { text: 'Deliver' }] },
  ];
  snapshot.plans[0].text = '# Review\n\n' + specs.map(spec => '```plan-widget\n' + JSON.stringify(spec) + '\n```').join('\n\n');
  const view = createPlansView(snapshot, { adapter: {} });
  document.body.append(view.element);
  await view.open('plan:live', { canvas: true });
  assert.equal(view.element.dataset.focusCanvas, 'true');
  const tiles = [...view.element.querySelectorAll('[data-plan-widget-key]')];
  assert.deepEqual(tiles.map(tile => Boolean(tile.dataset.paired)), [false, true, true, false, true, true]);
  const work = view.element.querySelector('button[data-canvas-filter="work"]');
  work.click();
  assert.deepEqual(tiles.map(tile => Boolean(tile.dataset.paired)), [false, false, false, false, true, true]);
  const refresh = structuredClone(snapshot);
  refresh.plans[0].text += '\nUpdated'; refresh.plans[0].revision += 1;
  view.update(refresh);
  assert.equal(view.element.dataset.focusCanvas, 'true');
  view.element.querySelector('.plan-back').click();
  assert.equal(view.element.hasAttribute('data-focus-canvas'), false);
  assert.equal(view.element.dataset.panel, 'index');
  await view.open('plan:live', { canvas: true });
  assert.equal(view.element.dataset.focusCanvas, 'true');
  await view.open('plan:live');
  assert.equal(view.element.hasAttribute('data-focus-canvas'), false);
  view.element.remove();
});

test('plan reader keeps widget state across unrelated project updates and renders linked activity', async () => {
  const initial = structuredClone(project);
  initial.plans[0].text = '## Handoff\n\n- [ ] Confirm the hours.\n\n## Operations\n\n- [ ] Share the roster.';
  let reads = 0;
  const live = createLiveProjectViews({ project: initial, adapter: {
    source: async () => { reads += 1; return { content: '# Handoff' }; },
  } });
  const plans = live.views.plans;
  await plans.activate();
  const original = plans.element.querySelector('.plan-summary');
  original.querySelectorAll('details.plan-widget')[0].open = false;
  const checklist = original.querySelectorAll('details.plan-widget')[1];
  checklist.open = true;
  const indexRow = plans.element.querySelector('[data-plan-id="plan:live"]');
  const next = structuredClone(initial);
  next.revision += 1;
  next.artifacts[0].path = 'research/updated.md';
  live.update(next);
  assert.equal(plans.element.querySelector('.plan-summary'), original);
  assert.equal(checklist.open, true);
  assert.equal(plans.element.querySelector('[data-plan-id="plan:live"]'), indexRow);
  const linked = structuredClone(next);
  linked.revision += 1;
  linked.observations.push({ id: 'observation:handoff', classification: 'progress', text: 'Operations reviewed the handoff.',
    subject: { kind: 'run', id: 'run-live' }, observed_at: '2026-10-11T12:00:00.000Z', artifact_ids: [next.artifacts[0].id] });
  live.update(linked);
  assert.notEqual(plans.element.querySelector('.plan-summary'), original);
  assert.deepEqual(plans.element.querySelectorAll('details.plan-widget').map(widget => widget.open), [false, true]);
  assert.equal(plans.element.querySelector('[data-plan-id="plan:live"]'), indexRow);
  assert.match(plans.element.querySelector('.plan-summary').textContent, /Operations reviewed the handoff/);
  assert.match(plans.element.querySelector('.plan-summary').textContent, /Inspect research\/updated\.md/);
  assert.equal(reads, 0);
});

test('plan boards retain separate presentation choices when source lines shift and the plan reopens', async () => {
  const initial = structuredClone(project);
  const widget = (text, status) => '```plan-widget\n'
    + JSON.stringify({ type: 'board', title: 'Delivery', items: [{ text, status }] }) + '\n```';
  initial.plans[0].text = '## Work\n\n' + widget('Check stock', 'planned') + '\n\n' + widget('Publish brief', 'planned');
  const live = createLiveProjectViews({ project: initial, adapter: { source: async () => assert.fail('the overview uses its projection') } });
  const plans = live.views.plans;
  await plans.open(initial.plans[0].id);
  const boards = () => plans.element.querySelectorAll('.plan-work-board');
  const [first, second] = boards();
  first.querySelector('[data-segment="list"]').click();
  first.open = false;
  second.open = true;

  const updated = structuredClone(initial);
  updated.revision += 1;
  updated.plans[0].text = '## Work\n\nCurrent shift scope.\n\n'
    + widget('Check stock', 'blocked') + '\n\n' + widget('Publish brief', 'planned');
  live.update(updated);
  const retained = () => boards().map(board => [board.open, board.dataset.boardMode]);
  assert.deepEqual(retained(), [[false, 'list'], [true, 'board']]);
  assert.ok(boards()[0].querySelector('[data-work-status="blocked"]'));
  await plans.open(initial.plans[0].id);
  assert.deepEqual(retained(), [[false, 'list'], [true, 'board']]);
});

test('live plan updates preserve the active board search and caret', async () => {
  const initial = structuredClone(project);
  initial.plans[0].text = '## Work\n\n```plan-widget\n'
    + JSON.stringify({ type: 'board', title: 'Delivery', items: [{ text: 'Check stock', status: 'planned' }] })
    + '\n```';
  const live = createLiveProjectViews({ project: initial, adapter: { source: async () => assert.fail('the overview uses its projection') } });
  const plans = live.views.plans;
  await plans.open(initial.plans[0].id);
  const search = () => plans.element.querySelector('.plan-work-search');
  search().value = 'stock';
  search().dispatchEvent({ type: 'input' });
  search().selectionStart = 1;
  search().selectionEnd = 4;
  search().selectionDirection = 'backward';
  search().focus();

  const next = structuredClone(initial);
  next.revision += 1;
  next.plans[0].text = next.plans[0].text.replace('planned', 'blocked');
  const before = search();
  live.update(next);
  const current = search();
  assert.notEqual(current, before);
  assert.equal(document.activeElement, current);
  assert.equal(current.value, 'stock');
  assert.deepEqual([current.selectionStart, current.selectionEnd, current.selectionDirection], [1, 4, 'backward']);
  assert.ok(plans.element.querySelector('[data-work-status="blocked"]'));
});

const runSnapshot = {
  schema_version: 1, project_id: 'project:live', run_id: 'run-live', revision: 7, plan_revision: 1,
  tasks: [{ id: 'T1', title: 'Run the live task', scope: 'Exercise the native task and attempt projection',
    priority: 1, depends_on: [], execution: 'running', verification: 'verifying', blocker: null,
    criteria: [{ id: 'C1' }], progress: {}, attempts: [{ id: 'attempt:live', task_id: 'T1',
      criterion_id: 'C1', criterion_version: 1, plan_revision: 1, consumed_plan_revision: 1,
      worker_id: 'worker:live', parent_task_id: null, source_revision: 'source:1', execution: 'running',
      verification: 'verifying', started_at: '2026-10-10T12:00:00.000Z', finished_at: null,
      evidence: [], provenance: { source_id: 'native', generation: 'g1', source_event_id: 'event:live',
        line: 1, kind: 'runtime', timestamp: '2026-10-10T12:00:00.000Z' } }] }],
};

test('live shell enables every layer, renders the registered long document, and drills plan to its bound run', async () => {
  // This scenario checks a fresh reader, independent of earlier board-filter tests.
  try { globalThis.sessionStorage?.removeItem('lazyseries-plan-reader'); } catch {}
  const runElement = document.createElement('section'); runElement.dataset.testid = 'bound-run';
  const adapter = { source: async id => id === 'source:research'
    ? { source_id: id, path: 'research/live.md', sha256: 'c'.repeat(64), content: '# Research source\n\nNative context stays linked.\n' }
    : { source_id: id, path: '.omo/plans/live.md', sha256: 'a'.repeat(64),
      content: '# Live dashboard plan\n\n## Work\n\n- [ ] Keep the authored checklist read-only\n' },
    command: async () => { throw new Error('not used'); },
    assessTransition: async (_snapshot, _planId, to) => ({ allowed: false, from: 'active', to,
      reasons: [{ code: 'FIXTURE_READ_ONLY', detail: 'UI composition test' }] }),
    detail: async () => { throw new Error('not loaded in this scenario'); } };
  let shell;
  const live = createLiveProjectViews({ project, adapter, runElement, runId: 'run-live', runSnapshot,
    onDestinationRequest: destination => shell.selectDestination(destination),
    onOpenItem: item => shell.openItem(item),
    onOpenPlan: planId => shell.openPlan(planId) });
  shell = createProjectShell({ projectionProvider: () => overviewBundle(project), views: live.views });
  await tick();
  const destinations = [...shell.element.querySelectorAll('[data-destination]')];
  assert.equal(destinations.length, 8); assert.equal(destinations.every(control => !control.disabled), true);
  const context = shell.element.querySelector('[data-testid="shell-context"]').textContent;
  assert.match(context, /BranchmainCommitb{12}/, 'the live project worktree supplies the compact header context');
  assert.doesNotMatch(context, /not projected|observed 2026/, 'source freshness is not mislabeled as Git observation time');

  shell.selectDestination('plans'); await tick();
  assert.ok(shell.element.querySelector('[data-testid="document-view"]'));
  assert.ok(shell.element.textContent.includes('Keep the authored checklist read-only'));
  assert.equal(shell.element.querySelector('.lb-tabs, [role="tablist"]'), null, 'no tab strip: the plans destination replaced the content in place');
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: null }, 'the location names the plans destination');
  assert.ok(shell.element.querySelector('[data-action="jump-to-plan-section"]'), 'the source anchor exposes an exact section jump');
  const documentElement = shell.element.querySelector('[data-testid="document-view"]');
  shell.element.querySelector('.plan-source-toolbar [data-document-mode="source"]').click();
  live.update({ ...project, revision: 4 }); await tick();
  assert.equal(shell.element.querySelector('[data-testid="document-view"]'), documentElement, 'polling retains the document view instance');
  assert.equal(documentElement.dataset.mode, 'source', 'polling retains the rendered/source selection');
  const run = shell.element.querySelector('[data-run-id="run-live"]'); assert.ok(run); run.click();
  assert.equal(shell.getStats().activeDestination, 'execution');
  const nested = shell.element.querySelector('[data-testid="execution-view"]');
  assert.ok(nested, 'the linked bound run opens the nested native task and attempt surface');
  assert.ok(shell.element.querySelector('[data-testid="bound-run"]'), 'the original authenticated run controls remain in a disclosure');
  shell.element.querySelector('[data-action="open-run-controls"]').click();
  assert.equal(shell.element.querySelector('.execution-run-controls').open, true, 'verification and evidence controls open explicitly');
  nested.querySelector('.execution-node[data-node-id="T1"]').click();
  nested.querySelector('[data-testid="execution-drill"]').click();
  const taskExecution = shell.element.querySelector('[data-testid="execution-view"]');
  assert.equal(taskExecution.dataset.level, 'task');
  taskExecution.querySelector('.execution-node[data-node-id="attempt:live"]').click();
  live.updateRun({ ...runSnapshot, revision: 8 });
  assert.equal(shell.element.querySelector('[data-testid="execution-view"]'), taskExecution, 'polling retains the nested execution instance');
  assert.equal(taskExecution.querySelector('.execution-node[data-node-id="attempt:live"]').getAttribute('aria-pressed'), 'true',
    'polling retains the selected attempt');
  assert.equal(shell.element.querySelector('.execution-run-controls').open, true, 'polling retains the original controls disclosure');
  taskExecution.querySelector('[data-crumb-level="batch"]').click();
  assert.equal(shell.element.querySelector('[data-testid="execution-view"]').dataset.level, 'batch');
  const back = shell.element.querySelector('[data-testid="shell-back"]'); assert.ok(back); back.click(); await tick();
  assert.equal(shell.getStats().activeDestination, 'plans', 'the page-header back affordance returns from the run to the plans location');
  shell.openPlan('plan:live'); await tick();
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: 'plan:plan:live' }, 'returning from a run reopens the plan as an in-place item');

  shell.selectDestination('research');
  assert.ok(shell.element.textContent.includes('The registered source remains readable from its native identity.'));
  assert.ok(shell.element.textContent.includes('Run execution is outside this finding.'));
  assert.ok(shell.element.textContent.includes('Keep the source and evidence links adjacent.'));
  shell.element.querySelector('.research-source button').click(); await tick();
  const researchDocument = shell.element.querySelector('[data-testid="document-view"]');
  assert.ok(researchDocument);
  assert.ok(shell.element.textContent.includes('Native context stays linked.'));
  live.update({ ...project, revision: 5 }); await tick();
  assert.equal(shell.element.querySelector('[data-testid="document-view"]'), researchDocument,
    'unchanged project polling retains the open research source document');
  assert.ok(shell.element.querySelector('[data-evidence-path="research/live.md"]'), 'retained source links to the Evidence destination');

  destinations[0].focus();
  document.dispatchEvent({ type: 'keydown', key: '2', code: 'Digit2', metaKey: true, cancelable: true });
  assert.equal(shell.getStats().activeDestination, 'project', 'Cmd/Ctrl+2 reaches the second destination from anywhere in the shell');
  assert.equal(shell.element.querySelector('.lb-sidebar-destination[aria-current="page"]').dataset.destination, 'project',
    'the sidebar current state follows the shortcut navigation');
});

// V2-T4 — the Health workspace destination composes from the sibling module
// ui/health-view.mjs through the exact contract (dynamic import,
// createHealthView({ adapter })). The module lands in parallel, so the proof
// accepts BOTH honest outcomes: the view mounting with its element, or the
// explicit unavailable panel while the module is absent — never a fabricated
// health surface either way.
test('the health destination mounts the sibling view or the honest unavailable panel (V2-T4)', async () => {
  const adapter = { source: async () => { throw new Error('not used'); },
    command: async () => { throw new Error('not used'); },
    assessTransition: async () => { throw new Error('not used'); },
    detail: async () => { throw new Error('not used'); } };
  let shell;
  const live = createLiveProjectViews({ project, adapter,
    onDestinationRequest: destination => shell.selectDestination(destination),
    onOpenItem: item => shell.openItem(item),
    onOpenPlan: planId => shell.openPlan(planId) });
  shell = createProjectShell({ projectionProvider: () => overviewBundle(project), views: live.views });
  await tick();

  const row = shell.element.querySelector('.lb-sidebar-destination[data-destination="health"]');
  assert.ok(row, 'the health destination row renders in the live shell');
  shell.selectDestination('health');
  await tick();
  await tick(); // the lazy dynamic import settles over a microtask
  assert.equal(shell.getStats().activeDestination, 'health');
  const surface = shell.element.querySelector('[data-testid="health-destination"]');
  assert.ok(surface, 'the health destination surface mounts in the content region');
  const view = surface.querySelector('[data-testid="health-view"]');
  if (view) {
    assert.ok(view.nodeType === 1, 'the sibling module mounted through createHealthView({ adapter })');
    assert.equal(surface.children[0], view, 'the mounted view owns the destination surface');
    // The base adapter exposes no health reader, so the narrowed adapter is
    // null and the view renders its OWN honest no-adapter state — never a
    // project record refused as a malformed health snapshot.
    assert.match(view.textContent, /no health adapter is connected/,
      'without a health reader the view states its honest unobserved case');
    // Project polling snapshots are NOT health snapshots — they must never
    // reach the schema-gated view (no malformed-refusal takeover).
    live.update({ ...project, revision: 9 });
    await tick();
    assert.match(live.views.health.getView().element.textContent, /no health adapter is connected/,
      'project polling never trips the health view refusal');
  } else {
    const unavailable = surface.querySelector('[data-testid="health-unavailable"]');
    assert.ok(unavailable, 'the honest unavailable panel renders while the module is absent');
    assert.ok(unavailable.textContent.includes('not available'), 'the panel names the actual reason');
    assert.ok(unavailable.textContent.includes('nothing is inferred'), 'no fabricated health state rides the panel');
  }
  // Updates keep flowing to whichever outcome owns the surface (no throw).
  live.update({ ...project, revision: 10 });
  await tick();
  assert.equal(shell.getStats().activeDestination, 'health', 'polling preserves the health destination');
});

test('leaving a dirty live editor asks through the shell guard; polls never spend the drafts (T20, stale_state)', async () => {
  const runElement = document.createElement('section');
  const adapter = { source: async id => ({ source_id: id, path: '.omo/plans/live.md', sha256: 'a'.repeat(64),
      content: '# Live dashboard plan\n\n## Work\n\n- [ ] Keep the authored checklist read-only\n' }),
    command: async () => { throw new Error('not used'); },
    assessTransition: async (_snapshot, _planId, to) => ({ allowed: false, from: 'active', to,
      reasons: [{ code: 'FIXTURE_READ_ONLY', detail: 'UI composition test' }] }),
    detail: async () => { throw new Error('not loaded in this scenario'); } };
  let shell;
  const live = createLiveProjectViews({ project, adapter, runElement, runId: 'run-live', runSnapshot,
    onDestinationRequest: destination => shell.selectDestination(destination),
    onOpenItem: item => shell.openItem(item),
    onOpenPlan: planId => shell.openPlan(planId) });
  shell = createProjectShell({ projectionProvider: () => overviewBundle(project), views: live.views });
  await tick();

  shell.selectDestination('project');
  await tick();
  const draftInput = shell.element.querySelector('[data-testid="edit-text"]');
  assert.ok(draftInput, 'the structured editor composes inside the project destination');
  const chip = shell.element.querySelector('[data-testid="editor-dirty-chip"]');
  assert.equal(chip.hidden, true, 'a clean editor shows no in-surface chip');
  draftInput.value = 'unsaved edit in the live shell';
  draftInput.dispatchEvent({ type: 'input' });
  assert.equal(chip.hidden, false, 'drafting lights the in-surface dirty chip');

  // A poll while dirty never spends the drafts (stale_state).
  live.update({ ...project, revision: 6 });
  await tick();
  assert.equal(chip.hidden, false, 'the chip survives the poll');
  assert.equal(draftInput.value, 'unsaved edit in the live shell', 'the draft survives the poll');

  // Sidebar leave while dirty: the guard asks; Keep editing aborts in place.
  shell.selectDestination('overview');
  await tick();
  const guard = shell.element.querySelector('[data-testid="editor-leave-guard"]');
  assert.ok(guard, 'the FO-3 leave guard renders inside the shell');
  assert.equal(guard.hidden, false, 'the leave guard opens');
  assert.equal(guard.textContent.includes('a composed source edit'), true, 'the guard names the pending change class');
  assert.equal(shell.getStats().activeDestination, 'project', 'the navigation holds while the guard is open');
  guard.querySelector('[data-testid="editor-leave-guard-cancel"]').click();
  await tick();
  assert.equal(guard.hidden, true, 'keep editing closes the guard');
  assert.equal(shell.getStats().activeDestination, 'project', 'keep editing aborts the navigation (cancel_resume)');
  assert.equal(draftInput.value, 'unsaved edit in the live shell', 'keep editing preserves the draft');

  // Discard completes the navigation and spends the drafts locally.
  shell.selectDestination('overview');
  await tick();
  guard.querySelector('[data-testid="editor-leave-guard-confirm"]').click();
  await tick();
  assert.equal(shell.getStats().activeDestination, 'overview', 'discard completes the navigation');
  assert.equal(draftInput.value, '', 'discard spends the drafts');
  shell.selectDestination('project');
  await tick();
  assert.equal(chip.hidden, true, 'returning to the destination shows a clean editor again');
});

test('ordinary plan checklist action opens the existing source editor separately from widget definition actions', async () => {
  const planText = '## Work\n\n- [ ] Same task\n\n```plan-widget\n{"type":"checklist","title":"Example","items":[{"text":"Example task","checked":false}]}\n```\n';
  const prefix = '# Original\n\n- [ ] Same task\n\n';
  const snapshot = structuredClone(project);
  snapshot.plans[0].text = planText;
  const commands = []; const destinations = [];
  const live = createLiveProjectViews({ project: snapshot, onDestinationRequest: destination => destinations.push(destination), adapter: {
    source: async () => ({ path: snapshot.sources[0].path, content: prefix + planText, sha256: 'a'.repeat(64) }),
    detail: async () => { throw new Error('unused'); }, assessTransition: async () => ({ allowed: false, reasons: [] }),
    command: async command => {
      commands.push(command);
      assert.equal(command.operation, 'source.map');
      return { result: { revision: snapshot.revision, source_id: 'source:plan', sha256: 'a'.repeat(64), observation: 'current',
        anchors: [{ anchor_id: 'sa:000001', title: 'Original', level: 1, line: 0, byte_start: 0, ambiguous: false },
          { anchor_id: 'sa:000002', title: 'Work', level: 2, line: 4, byte_start: prefix.length, ambiguous: false }] } };
    },
  } });
  await live.views.plans.open('plan:live');
  live.views.plans.element.querySelector('[data-document-mode="overview"]').click();
  const actions = live.views.plans.element.querySelectorAll('[data-action="edit-plan-task"]');
  assert.equal(actions.length, 1);
  assert.equal(live.views.plans.element.querySelectorAll('[data-action="edit-plan-widget"]').length, 1);
  assert.equal(actions[0].tagName, 'BUTTON');
  actions[0].click();
  await live.views.project.ready; await tick();
  assert.equal(destinations.at(-1), 'project');
  assert.equal(live.views.project.getState().mode, 'source');
  const root = live.views.project.element;
  assert.equal(root.querySelector('[data-testid="anchor-select"]').value, 'sa:000002');
  assert.equal(root.querySelector('[data-testid="edit-task-index"]').value, '0');
  assert.equal(root.querySelector('[data-testid="edit-state"]').value, 'checked');
  assert.equal(commands.every(command => command.operation === 'source.map'), true);
  const changed = structuredClone(snapshot);
  changed.plans[0].source_freshness = 'changed'; changed.sources[0].observation.status = 'changed';
  live.update(changed); await live.views.plans.open('plan:live');
  assert.equal(live.views.plans.element.querySelectorAll('[data-action="edit-plan-task"]').length, 0);
  assert.equal(live.views.plans.element.querySelectorAll('[data-action="edit-plan-widget"]').length, 0);
});

test('Add widget opens the shared composer without reading source to render its control', async () => {
  // Given an accepted heading plan displayed in Overview.
  const snapshot = structuredClone(project);
  const prefix = '# Original\n\n';
  snapshot.plans[0].text = '## Work\n\n```plan-widget\n{"type":"note","title":"Context","text":"Accepted"}\n```\n';
  const commands = []; const sources = []; const destinations = [];
  const live = createLiveProjectViews({ project: snapshot, onDestinationRequest: destination => destinations.push(destination), adapter: {
    source: async id => { sources.push(id); return { path: snapshot.sources[0].path,
      content: prefix + snapshot.plans[0].text, sha256: 'a'.repeat(64) }; },
    detail: async () => { throw new Error('unused'); }, assessTransition: async () => ({ allowed: false, reasons: [] }),
    command: async command => {
      commands.push(command);
      assert.equal(command.operation, 'source.map');
      return { result: { revision: snapshot.revision, source_id: 'source:plan', sha256: 'a'.repeat(64), observation: 'current',
        anchors: [{ anchor_id: 'sa:000001', title: 'Original', level: 1, line: 0, byte_start: 0, ambiguous: false },
          { anchor_id: 'sa:000002', title: 'Work', level: 2, line: 2, byte_start: prefix.length, ambiguous: false }] } };
    },
  } });
  await live.views.plans.open('plan:live');
  const actions = live.views.plans.element.querySelectorAll('[data-action="add-plan-widget"]');
  assert.equal(actions.length, 1);
  const planReader = live.views.plans.element;
  const toolbar = planReader.querySelector('.plan-source-toolbar');
  assert.ok(toolbar.contains(actions[0]), 'canvas action uses the same tool row as view selection');
  assert.ok(toolbar.contains(planReader.querySelector('.plan-edit')));
  assert.ok(toolbar.contains(planReader.querySelector('.plan-activity-jump')));
  assert.equal(toolbar.querySelector('.plan-activity-jump').textContent, 'Activity');
  assert.equal(planReader.querySelector('.plan-back').getAttribute('aria-label'), 'Back to plans');
  assert.equal(planReader.querySelector('.plan-detail-header .plan-actions'), null);
  assert.equal(sources.length, 0);
  assert.equal(commands.length, 0);
  // When the user requests creation.
  actions[0].click();
  assert.equal(live.views.project.element.querySelector('[data-field="edit-widget-type"]'), null);
  await live.views.project.ready; await tick();
  // Then the shared source editor owns the draft and only capture/map have run.
  assert.equal(destinations.at(-1), 'project');
  assert.equal(live.views.project.getState().mode, 'source');
  assert.equal(live.views.project.getState().drafts.kind, 'insert_plan_widget');
  assert.equal(live.views.project.element.querySelector('[data-testid="edit-widget-type"]').value, 'note');
  assert.deepEqual(sources, ['source:plan']);
  assert.deepEqual(commands.map(command => command.operation), ['source.map']);
  const changed = structuredClone(snapshot);
  changed.plans[0].source_freshness = 'changed'; changed.sources[0].observation.status = 'changed';
  live.update(changed); await live.views.plans.open('plan:live');
  assert.equal(live.views.plans.element.querySelectorAll('[data-action="add-plan-widget"]').length, 0);
});

test('plan activity names native saved widget changes with revision and actor', async () => {
  const snapshot = structuredClone(project);
  snapshot.plans[0].activity = { total: 3, entries: [
    { operation: 'source.edit', occurred_at: '2026-10-10T12:01:00.000Z', project_revision: 2, actor: 'agent:lead' },
    { operation: 'source.edit', occurred_at: '2026-10-10T12:02:00.000Z', project_revision: 3, actor: 'agent:lead', widget_action: 'added', widget_title: 'Budget' },
    { operation: 'source.edit', occurred_at: '2026-10-10T12:03:00.000Z', project_revision: 4, actor: 'agent:lead', widget_action: 'updated', widget_title: 'Budget' },
  ] };
  snapshot.plans[0].updated_at = '2026-10-10T12:03:00.000Z';
  const view = createPlansView(snapshot, { adapter: {} });
  document.body.append(view.element);
  await view.open('plan:live', { canvas: true });
  const history = view.element.querySelector('.plan-activity-history');
  assert.deepEqual(history.querySelectorAll('.plan-activity-title').map(title => title.textContent), [
    'Widget updated: Budget', 'Widget added: Budget', 'Source edited',
  ]);
  assert.match(history.textContent, /Project revision 4 · By agent:lead/);
  view.element.remove();
});

test('activity keeps the decision filter and its focus when the selected plan changes', async t => {
  const initial = structuredClone(project);
  const decision = initial.items[0];
  decision.kind = 'decision';
  decision.revision = 2;
  decision.chosen = 'Stagger delivery';
  initial.plans[0].baseline_refs = [{ item_id: decision.id, item_revision: 1 }];
  initial.plans[0].registered_at = '2026-10-10T12:00:00.000Z';
  const invalidation = {
    item_id: decision.id, from_revision: 1, to_revision: 2, occurred_at: '2026-10-11T12:00:00.000Z',
    affected: [{ plan_id: initial.plans[0].id, considered_revision: 1, carried_forward: false }],
  };
  initial.invalidations = [invalidation];
  const live = createLiveProjectViews({ project: initial, adapter: {} });
  const plans = live.views.plans;
  document.body.append(plans.element);
  t.after(() => plans.element.remove());
  await plans.open(initial.plans[0].id);
  const filter = () => plans.element.querySelector('.plan-activity-filters').querySelector('[data-segment="decisions"]');
  filter().click();
  filter().focus();
  const next = structuredClone(initial);
  next.items[0].revision = 3;
  next.invalidations.push({ ...invalidation, from_revision: 2, to_revision: 3, occurred_at: '2026-10-12T12:00:00.000Z' });
  live.update(next);
  assert.equal(filter().getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, filter());
  assert.deepEqual(plans.element.querySelectorAll('.plan-activity-row').map(row => row.dataset.activityKind),
    ['decision-change', 'decision-change']);
});
