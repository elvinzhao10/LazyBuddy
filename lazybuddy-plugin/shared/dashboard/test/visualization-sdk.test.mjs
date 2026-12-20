import test from 'node:test';
import assert from 'node:assert/strict';
import { assertProjectCommand } from '../../project/contract.mjs';
import { sha256Text } from '../../project/history.mjs';
import { performSourceEdit, sourceEditPreview } from '../../project/source-edit/editing.mjs';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createVisualization, visualizationEdit, visualizationFence, VisualizationError } from '../ui/visualization-sdk.mjs';
import { createPlanWidgets, parsePlanWidgetBlocks, readPlanWidgetState } from '../ui/plan-widgets.mjs';
import { createWidgetForm } from '../ui/widget-form.mjs';

const progress = { type: 'progress', title: 'Access', items: [{ text: 'Invite', checked: false }] };
const comparison = { type: 'comparison', title: 'Duration', columns: ['Route', 'Days', 'Cost', 'Notes'],
  rows: [['1', '4', '0', '12'], ['2', '2', '12.5', 'Variable']] };

function editPayload(content, edit) {
  return assertProjectCommand({ schema_version: 1, command_id: 'cmd:preview', project_id: 'project:one',
    expected_revision: 1, operation: 'source.edit.preview', payload: {
      source_id: 'source:plan', authority: 'user:review', expected_source_revision: 1,
      expected_sha256: sha256Text(content), edits: [edit],
    } }).payload;
}

test('agent output enters the actual source-edit contract for all declarative views without a DOM', () => {
  for (const spec of [
    progress, comparison,
    { type: 'metrics', title: 'Capacity', items: [{ label: 'Available', value: 42, unit: 'hours', context: 'This week' }] },
    { type: 'trend', title: 'Coverage', unit: 'hours', labels: ['Week 1', 'Week 2'], series: [{ label: 'Planned', values: [36, 42] }] },
    { type: 'timeline', title: 'Schedule', items: [{ text: 'Invite', date: '2028-02-29' }] },
    { type: 'decision', title: 'Route', choices: [{ label: 'Ferry' }, { label: 'Train' }], selected: 0 },
    { type: 'board', title: 'Queue', items: [{ text: 'Review', status: 'blocked', owner: 'Ada' }] },
    { type: 'workflow', title: 'Steps', steps: [{ id: 'b', label: 'Check', depends_on: ['a'] }, { id: 'a', label: 'Build' }] },
    { type: 'evidence', title: 'Checks', items: [{ label: 'Report', artifact_id: 'artifact:tests' }] },
    { type: 'note', title: 'Update', text: 'Waiting' },
  ]) {
    const edit = visualizationEdit(spec, { anchor_id: 'sa:000001' });
    assert.equal(editPayload('# Plan', edit).edits[0].kind, 'insert_plan_widget');
    assert.equal(edit.anchor_id, 'sa:000001');
  }
});

test('a named refresh changes only the unique live widget and leaves a fenced example untouched', () => {
  const fence = visualizationFence(progress);
  const prefix = '# Setup\n\n````markdown\n' + fence + '\n````\n\n';
  const content = prefix + fence + '\n';
  const updated = { ...progress, items: [{ text: 'Invite', checked: true }] };
  const payload = editPayload(content, visualizationEdit(updated, { source: content }));
  const state = { project_id: 'project:one', revision: 1, sources: [{ id: 'source:plan', path: 'plan.md', revision: 1 }],
    items: [], plans: [{ id: 'plan:one', text: content, revision: 1, baseline_refs: [],
      source: { source_id: 'source:plan', anchor_id: 'document' } }] };
  const context = { occurredAt: '2026-12-18T12:00:00Z', capturedSources: [
    { source_id: 'source:plan', path: 'plan.md', content, sha256: sha256Text(content) },
  ] };

  const preview = sourceEditPreview(state, payload, context);
  assert.equal(state.plans[0].text, content);
  assert.match(preview.patch_text, /"checked":true/);
  const result = performSourceEdit(state, payload, context);
  assert.equal(result.writes[0].content, prefix + visualizationFence(updated) + '\n');
  assert.equal(state.plans[0].revision, 2);
  assert.equal(state.plans[0].source.sha256, preview.next_sha256);
});

test('named replacement refuses a missing, unclosed or ambiguous title instead of inserting', () => {
  const block = visualizationFence(progress);
  for (const source of ['# Plan', block.slice(0, -3), block + '\n' + block]) {
    assert.throws(() => visualizationEdit(progress, { source }), VisualizationError);
  }
  assert.equal(visualizationEdit(progress, { line: 0 }).line, 0);
});

test('unsupported instructions, malformed inputs and unsafe graph dependencies never produce an edit', () => {
  for (const spec of [
    { ...progress, onload: 'alert(1)' }, { ...progress, items: [{ text: 'Invite', checked: 'yes' }] },
    { type: 'html', title: 'Bad', html: '<script>run()</script>' },
    { type: 'timeline', title: 'Bad', items: [{ text: 'Go', date: '2026-02-29' }] },
    { ...comparison, rows: [['short']] }, { ...comparison, rows: Array(51).fill(comparison.rows[0]) },
    { type: 'workflow', title: 'Cycle', steps: [{ id: 'a', label: 'A', depends_on: ['a'] }] },
    { type: 'evidence', title: 'Bad', items: [{ label: 'Report', artifact_id: 'tests', path: '/secret' }] },
    { type: 'decision', title: 'Bad', choices: [{ label: 'A' }, { label: 'B' }], selected: 2 },
    { type: 'board', title: 'Bad', items: [{ text: 'Task', status: 'verified' }] },
    { type: 'note', title: 'Bad', text: 'a\0b' },
    { ...progress, items: Array(50).fill({ text: 'x'.repeat(1800), checked: false }) },
  ]) assert.throws(() => visualizationEdit(spec), VisualizationError);
});

test('comparison bars preserve exact source cells and use separate numeric scales after the label column', () => {
  globalThis.document = createMiniDom().document;
  const root = createPlanWidgets(parsePlanWidgetBlocks(visualizationFence(comparison)));
  assert.deepEqual(root.querySelectorAll('td').map(cell => cell.textContent), comparison.rows.flat());
  assert.deepEqual(root.querySelectorAll('progress').map(bar => [Number(bar.value), bar.max]),
    [[4, 4], [0, 12.5], [2, 4], [12.5, 12.5]]);
});

test('numeric comparison cells normalize to the existing editable text representation', () => {
  const input = { type: 'comparison', title: 'Capacity', columns: ['Site', 'Hours'], rows: [['A', 42], ['B', 12.5]] };
  const normalized = createVisualization(input);
  assert.equal(normalized.type, 'table');
  assert.deepEqual(normalized.rows, [['A', '42'], ['B', '12.5']]);
  assert.equal(input.rows[0][1], 42);
  for (const bad of [NaN, Infinity, true, null, {}]) {
    assert.throws(() => createVisualization({ ...input, rows: [['A', bad]] }), VisualizationError);
  }
});

test('compact generated charts and milestones are visible on a fresh canvas, respecting saved disclosures', () => {
  globalThis.document = createMiniDom().document;
  const timeline = { type: 'timeline', title: 'Schedule', items: [{ text: 'Invite' }, { text: 'Review' }] };
  const longTable = { ...comparison, title: 'Detailed comparison', rows: Array.from({ length: 7 }, () => comparison.rows[0]) };
  const blocks = parsePlanWidgetBlocks([progress, comparison, timeline, longTable].map(visualizationFence).join('\n\n'));
  const root = createPlanWidgets(blocks);
  const details = root.querySelectorAll('details.plan-widget');
  assert.deepEqual(details.map(widget => Boolean(widget.open)), [true, true, true, false]);
  const state = new Map([[details[1].dataset.planWidgetKey, { open: false }]]);
  const restored = createPlanWidgets(blocks, { widgetState: state });
  assert.equal(restored.querySelectorAll('details.plan-widget')[1].open, false);
});

test('timeline labels stay inert and a line containing a fence cannot escape the generated widget', () => {
  globalThis.document = createMiniDom().document;
  const label = '<img src=x>\n```\n# Heading';
  const spec = { type: 'timeline', title: 'Plan', items: [{ text: label }, { text: 'Check', date: '2027-01-01' }] };
  const blocks = parsePlanWidgetBlocks(visualizationFence(spec));
  const root = createPlanWidgets(blocks);
  assert.equal(blocks.length, 1);
  assert.equal(root.querySelector('img'), null);
  assert.equal(root.querySelector('strong').textContent, label);
  assert.deepEqual(root.querySelectorAll('.plan-timeline-index').map(node => node.textContent), ['1', '2']);
  assert.equal(root.querySelector('time').dateTime, '2027-01-01');
});

test('editing a shorthand progress definition through the form produces a canonical source edit', () => {
  globalThis.document = createMiniDom().document;
  const input = document.createElement('textarea');
  input.value = JSON.stringify(progress);
  const form = createWidgetForm({ input, jsonField: document.createElement('label'), onChange() {} });
  form.refresh({ preferForm: true });
  const control = form.element.querySelector('[data-testid="widget-form-item-checked-0"]');
  control.checked = true;
  control.dispatchEvent({ type: 'change' });
  assert.deepEqual(JSON.parse(input.value), { type: 'checklist', title: 'Access', items: [{ text: 'Invite', checked: true }] });
  assert.equal(createVisualization(progress).items[0].checked, false);
});


test('rich measures and trends preserve exact numeric data and safe label rendering', () => {
  globalThis.document = createMiniDom().document;
  const metrics = { type: 'metrics', title: 'Coverage', items: [{ label: '<img src=x>', value: 166, unit: 'hours', context: 'Six sites' }] };
  const trend = { type: 'trend', title: 'Delivery', unit: 'hours', labels: ['Monday', 'Friday'], series: [
    { label: 'Plan', values: [-1, 4] }, { label: 'Actual', values: [0, 4.25] },
  ] };
  const blocks = parsePlanWidgetBlocks([metrics, trend].map(visualizationFence).join('\n\n'));
  const root = createPlanWidgets(blocks);
  assert.equal(root.querySelector('img'), null);
  assert.match(root.querySelector('.plan-metric').textContent, /<img src=x>166hoursSix sites/);
  assert.equal(root.querySelectorAll('polyline').length, 2);
  assert.deepEqual(root.querySelectorAll('td').map(cell => cell.textContent), ['-1', '0', '4', '4.25']);
  const data = root.querySelector('.plan-trend-data');
  data.open = true;
  const refreshed = createPlanWidgets(blocks, { widgetState: readPlanWidgetState(root) });
  assert.equal(refreshed.querySelector('.plan-trend-data').open, true);
  for (const bad of [
    { ...metrics, items: [{ label: 'bad', value: Infinity }] },
    { ...trend, labels: ['Monday', 'Monday'] },
    { ...trend, series: [{ label: 'Actual', values: [1] }] },
    { ...trend, series: [{ label: 'Actual', values: [1, 2], href: 'https://invalid.test' }] },
  ]) {
    assert.throws(() => createVisualization(bad), VisualizationError);
    const edit = { kind: 'insert_plan_widget', anchor_id: 'document', text: JSON.stringify(bad) };
    assert.throws(() => editPayload('# Plan', edit));
  }
});

test('human trend and metric forms produce editable contract-valid numeric values', () => {
  globalThis.document = createMiniDom().document;
  const input = document.createElement('textarea');
  const form = createWidgetForm({ input, jsonField: document.createElement('label'), onChange() {} });
  const change = (spec, testid, value) => {
    input.value = JSON.stringify(spec);
    form.refresh({ preferForm: true });
    const control = form.element.querySelector(`[data-testid="${testid}"]`);
    control.value = value;
    control.dispatchEvent({ type: 'input' });
    return JSON.parse(input.value);
  };
  const metric = change({ type: 'metrics', title: 'Count', items: [{ label: 'Open', value: 4 }] },
    'widget-form-metric-value-0', '6.5');
  assert.equal(metric.items[0].value, 6.5);
  const trend = change({ type: 'trend', title: 'Forecast', unit: 'hours', labels: ['A', 'B'], series: [{ label: 'Plan', values: [1, 2] }] },
    'widget-form-trend-value-1-0', '3.25');
  assert.equal(trend.series[0].values[1], 3.25);
  assert.equal(editPayload('# Plan', visualizationEdit(metric)).edits[0].kind, 'insert_plan_widget');
  assert.equal(editPayload('# Plan', visualizationEdit(trend)).edits[0].kind, 'insert_plan_widget');
});
