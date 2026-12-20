import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, write, sha256, suiteRoot } from '../qa/helpers.mjs';
import { canonicalJSON } from '../history.mjs';
import { projectSnapshot } from '../projection.mjs';
import { fenceSpans } from '../source-edit/markdown.mjs';

// T05 interface under test: transactional AST editing of registered original
// Markdown through the shared command route and the native bridge seam. The
// hard regression case is fenced-example safety — an edit to one checklist
// item leaves fenced examples and unrelated prose byte-identical.
const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const PROJECT_ID = 'project:source-edit';
const ACTOR = 'local:source-edit-test';
const PLAN_RELATIVE = '.omo/plans/release.md';

const PLAN = `# Release plan

Intro prose that must survive edits untouched.

## Requirements coverage — offline

The plan keeps working without a network; this section backs one baseline item.

## Tasks

- [ ] First task
- [ ] Second task owner=z status=open
- [ ] Third task

## Verification gates

- [x] Existing check

\`\`\`bash
# Fenced example: must stay byte-identical through every edit
- [ ] fake checklist item inside the fence
## Not a real heading
lazybuddy verify --strict
\`\`\`

\`\`\`python
print("second fenced example")
\`\`\`

Closing prose.
`;

const CRLF_PLAN = ['# Windows plan', '', 'Keeps CRLF line endings everywhere.', '', '## Tasks', '',
  '- [ ] Alpha task', '- [x] Beta task', '', '## Notes', '', '```yaml',
  'key: value', '- [ ] fake fenced item', '```', '', 'End.', ''].join('\r\n');

const MATERIAL_EXTERNAL = PLAN.replace('Closing prose.', 'Closing prose, externally rewritten with new meaning.');

function invoke(root, action, payload, options = {}) {
  const arguments_ = [CLI, action, '--project-root', root, '--project-id', options.projectId ?? PROJECT_ID, '--actor', ACTOR];
  const result = spawnSync(process.execPath, arguments_, {
    encoding: 'utf8', input: payload === undefined ? undefined : JSON.stringify(payload),
    timeout: 25000, maxBuffer: 12 * 1024 * 1024, env: { ...process.env, ...(options.env ?? {}) },
  });
  assert.equal(result.error, undefined, result.error?.message);
  return { ...result, json: (() => { try { return JSON.parse(result.stdout); } catch { return null; } })() };
}

function command(root, id, operation, payload, expectedRevision = stateOf(root).revision) {
  return { schema_version: 1, command_id: id, project_id: PROJECT_ID,
    expected_revision: expectedRevision, operation, payload };
}

function stateOf(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.lazybuddy/project/state.json'), 'utf8'));
}

function stateBytes(root) {
  return fs.readFileSync(path.join(root, '.lazybuddy/project/state.json'));
}

function sourceMap(root) {
  const result = invoke(root, 'command', command(root, 'map:probe', 'source.map', { source_id: 'source:plan' }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.result.status, 'ok');
  return result.json.result;
}

function anchorFor(root, title) {
  const entry = sourceMap(root).anchors.find(candidate => candidate.title === title);
  assert.ok(entry, `expected a mapped anchor for ${title}`);
  return entry.anchor_id;
}

function setupProject(name, planText = PLAN, planRelative = PLAN_RELATIVE) {
  const root = fixture(name);
  const planPath = write(root, planRelative, planText);
  const init = invoke(root, 'init');
  assert.equal(init.status, 0, init.stderr);
  const digest = sha256(fs.readFileSync(planPath));
  const registered = invoke(root, 'command', command(root, 'cmd:register-source', 'register_source',
    { id: 'source:plan', path: planRelative, role: 'plan' }, 0));
  assert.equal(registered.json.receipt.status, 'saved', registered.stdout);
  const planned = invoke(root, 'command', command(root, 'cmd:register-plan', 'register_plan', {
    id: 'plan:release', source: { source_id: 'source:plan', sha256: digest, anchor_id: 'document' },
    declared_lifecycle: 'planned', baseline_refs: [] }));
  assert.equal(planned.json.receipt.status, 'saved', planned.stdout);
  return { root, planPath, digest };
}

const faultEnvironment = (root, fault) => ({
  PYTHONPATH: fileURLToPath(new URL('../qa/fault-hooks/', import.meta.url)),
  PROJECT_REVIEW_SUITE_ROOT: suiteRoot,
  PROJECT_REVIEW_ROOT: root,
  PROJECT_REVIEW_FAULT: fault,
});

const fencesOf = text => JSON.stringify(fenceSpans(text).map(span => span.text));

const WIDGET_BODY = '{"type":"note","title":"Review","text":"Original"}';
const WIDGET_PLAN = ['# Release plan\n', '\n', '## Widgets\r\n', '  ~~~~plan-widget \r\n',
  `${WIDGET_BODY}\r\n`, '  ~~~~~\n', '\n', '## Examples\r\n', '```json\r\n',
  `${WIDGET_BODY}\r\n`, '```\r\n', 'Unrelated bytes without final newline'].join('');
const widgetPayload = (content, edit) => ({ authority: 'ui:plan-editor', source_id: 'source:plan',
  expected_sha256: sha256(content), expected_source_revision: 1,
  edits: [{ kind: 'set_plan_widget', anchor_id: 'document', line: 3,
    text: JSON.stringify({ type: 'note', title: 'Review', text: 'Updated' }), ...edit }] });

const insertWidgetPayload = (content, anchor_id = 'document') => ({
  authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(content),
  expected_source_revision: 1,
  edits: [{ kind: 'insert_plan_widget', anchor_id, text: WIDGET_BODY }],
});

test('widget insertion preview and apply append inside the mapped section without changing existing bytes', () => {
  const source = '# Plan\r\n\r\n## Target\r\nBody\r\n### Child\r\n```js\r\nconst x = 1;\r\n```\r\n## Peer\r\nKeep final bytes';
  const { root, planPath } = setupProject('widget-insert-section', source);
  const stateBefore = stateBytes(root);
  const payload = insertWidgetPayload(source, anchorFor(root, 'Target'));
  payload.edits[0].text = JSON.stringify(JSON.parse(WIDGET_BODY), null, 2);
  const block = `\r\n\`\`\`plan-widget\r\n${payload.edits[0].text.replaceAll('\n', '\r\n')}\r\n\`\`\`\r\n\r\n`;
  const expected = source.replace('## Peer', `${block}## Peer`);
  const preview = invoke(root, 'command', command(root, 'preview:insert-widget', 'source.edit.preview', payload));
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.json.result.status, 'valid');
  assert.equal(preview.json.result.next_sha256, sha256(expected));
  assert.match(preview.json.result.patch_text, /\+```plan-widget/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), source);
  assert.deepEqual(stateBytes(root), stateBefore);
  const applied = invoke(root, 'command', command(root, 'edit:insert-widget', 'source.edit', payload));
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(applied.json.receipt.status, 'saved');
  assert.equal(fs.readFileSync(planPath, 'utf8'), expected);
  assert.equal(stateOf(root).sources[0].accepted_sha256, sha256(expected));
  assert.equal(stateOf(root).plans[0].text, expected);
  assert.equal(sourceMap(root).anchors.find(entry => entry.title === 'Target').anchor_id, payload.edits[0].anchor_id);
  assert.equal(fs.readdirSync(path.join(root, '.lazybuddy/project/edit-journal')).length, 0);
});

test('structured widget objects preview and save without JSON escaping', () => {
  const { root, planPath } = setupProject('structured-widget', WIDGET_PLAN);
  const widget = { type: 'trend', title: 'Weekly coverage', unit: 'h', labels: ['A', 'B'],
    series: [{ label: 'Actual', values: [40, 42] }] };
  const payload = widgetPayload(WIDGET_PLAN);
  delete payload.edits[0].text;
  payload.edits[0].widget = widget;
  const before = stateBytes(root);
  const invalid = [
    { ...payload.edits[0], text: WIDGET_BODY },
    { ...payload.edits[0], widget: { ...widget, series: [{ label: 'Actual', data: [40, 42] }] } },
    { kind: 'rename_heading', anchor_id: 'document', title: 'Other', widget },
  ];
  for (const [index, edit] of invalid.entries()) {
    const result = invoke(root, 'command', command(root, `edit:invalid-structured-${index}`, 'source.edit', { ...payload, edits: [edit] }));
    assert.notEqual(result.status, 0);
    assert.deepEqual(stateBytes(root), before);
    assert.equal(fs.readFileSync(planPath, 'utf8'), WIDGET_PLAN);
  }
  const preview = invoke(root, 'command', command(root, 'preview:structured-widget', 'source.edit.preview', payload));
  assert.equal(preview.json.result.status, 'valid');
  assert.deepEqual(stateBytes(root), before);
  const result = invoke(root, 'command', command(root, 'edit:structured-widget', 'source.edit', payload));
  assert.equal(result.json.receipt.status, 'saved');
  const expected = WIDGET_PLAN.replace(WIDGET_BODY, canonicalJSON(widget));
  assert.equal(fs.readFileSync(planPath, 'utf8'), expected);
  const insert = insertWidgetPayload(expected);
  delete insert.edits[0].text;
  insert.edits[0].widget = { type: 'metrics', title: 'Total', items: [{ label: 'Hours', value: 82 }] };
  insert.expected_source_revision = 2;
  const receipt = invoke(root, 'command', command(root, 'edit:structured-insert', 'source.edit', insert));
  assert.equal(receipt.json.receipt.status, 'saved');
  assert.ok(fs.readFileSync(planPath, 'utf8').includes(canonicalJSON(insert.edits[0].widget)));
  assert.equal(stateOf(root).sources[0].revision, 3);
  const current = fs.readFileSync(planPath, 'utf8');
  const updated = { ...widget, series: [{ label: 'Actual', values: [40, 46] }] };
  const byTitle = { ...payload, expected_sha256: sha256(current), expected_source_revision: 3,
    edits: [{ kind: 'set_plan_widget', widget: updated }] };
  const missing = { ...byTitle, edits: [{ kind: 'set_plan_widget', widget: { ...updated, title: 'Missing' } }] };
  const refused = invoke(root, 'command', command(root, 'edit:missing-title', 'source.edit', missing));
  assert.notEqual(refused.status, 0);
  assert.equal(refused.stderr, 'INVALID_WIDGET_TARGET\n');
  const updatedResult = invoke(root, 'command', command(root, 'edit:by-title', 'source.edit', byTitle));
  assert.equal(updatedResult.json.receipt.status, 'saved');
  assert.equal(fs.readFileSync(planPath, 'utf8'), current.replace(canonicalJSON(widget), canonicalJSON(updated)));
  const finalSource = fs.readFileSync(planPath, 'utf8');
  const duplicate = { ...byTitle, expected_sha256: sha256(finalSource), expected_source_revision: 4,
    edits: [{ kind: 'insert_plan_widget', widget: updated }] };
  assert.equal(invoke(root, 'command', command(root, 'edit:duplicate', 'source.edit', duplicate)).json.receipt.status, 'saved');
  const ambiguous = fs.readFileSync(planPath, 'utf8');
  const refusedDuplicate = invoke(root, 'command', command(root, 'edit:ambiguous', 'source.edit', {
    ...byTitle, expected_sha256: sha256(ambiguous), expected_source_revision: 5 }));
  assert.equal(refusedDuplicate.stderr, 'INVALID_WIDGET_TARGET\n');
  assert.equal(fs.readFileSync(planPath, 'utf8'), ambiguous);
});

test('saved widget edits project bounded titles for every changed plan without leaking bodies', () => {
  const source = '# Release plan\n';
  const { root, planPath } = setupProject('widget-activity', source);
  const second = invoke(root, 'command', command(root, 'activity:register-second', 'register_plan', {
    id: 'plan:second', source: { source_id: 'source:plan', sha256: sha256(source), anchor_id: 'document' },
    declared_lifecycle: 'planned', baseline_refs: [],
  }));
  assert.equal(second.json.receipt.status, 'saved');
  const foreign = '# Other plan\n';
  write(root, 'other.md', foreign);
  assert.equal(invoke(root, 'command', command(root, 'activity:other-source', 'register_source', {
    id: 'source:other', path: 'other.md', role: 'plan',
  })).json.receipt.status, 'saved');
  assert.equal(invoke(root, 'command', command(root, 'activity:other-plan', 'register_plan', {
    id: 'plan:other', source: { source_id: 'source:other', sha256: sha256(foreign), anchor_id: 'document' },
    declared_lifecycle: 'planned', baseline_refs: [],
  })).json.receipt.status, 'saved');
  const insert = insertWidgetPayload(source);
  insert.edits[0].text = JSON.stringify({ type: 'note', title: 'Review', text: 'private fixture body' });
  const added = invoke(root, 'command', command(root, 'activity:add', 'source.edit', insert));
  assert.equal(added.json.receipt.status, 'saved');
  const update = { ...insert, expected_sha256: sha256(fs.readFileSync(planPath)), expected_source_revision: 2,
    edits: [{ kind: 'set_plan_widget', widget: { type: 'note', title: 'Review', text: 'replacement fixture body' } }] };
  const updated = invoke(root, 'command', command(root, 'activity:update', 'source.edit', update));
  assert.equal(updated.json.receipt.status, 'saved');
  const noop = { ...update, expected_sha256: sha256(fs.readFileSync(planPath)), expected_source_revision: 3 };
  invoke(root, 'command', command(root, 'activity:noop', 'source.edit', noop));
  const plans = projectSnapshot(stateOf(root)).plans;
  for (const id of ['plan:release', 'plan:second']) {
    const events = plans.find(plan => plan.id === id).activity.entries.filter(event => event.operation === 'source.edit');
    assert.deepEqual(events.map(event => [event.widget_action, event.widget_title, event.project_revision]), [
      ['added', 'Review', added.json.receipt.revision], ['updated', 'Review', updated.json.receipt.revision],
    ]);
    assert.ok(events.every(event => event.actor === ACTOR));
    assert.doesNotMatch(JSON.stringify(events), /fixture body|payload|edits/);
  }
  assert.equal(plans.find(plan => plan.id === 'plan:other').activity.entries.some(event => event.operation === 'source.edit'), false);
});

test('widget insertion at EOF preserves existing bytes and final newline convention', () => {
  for (const [index, source] of ['# Plan\nTail', '# Plan\nTail\n', '# Plan\r\nTail\r\n\r\n', '# Plan\n```js\nx\n```'].entries()) {
    const { root, planPath } = setupProject(`widget-insert-eof-${index}`, source);
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const separator = source.endsWith(eol + eol) ? '' : source.endsWith(eol) ? eol : eol + eol;
    const expected = `${source}${separator}\`\`\`plan-widget${eol}${WIDGET_BODY}${eol}\`\`\`${source.endsWith('\n') ? eol : ''}`;
    const applied = invoke(root, 'command', command(root, 'edit:insert-eof', 'source.edit', insertWidgetPayload(source)));
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(applied.json.receipt.status, 'saved');
    assert.equal(fs.readFileSync(planPath, 'utf8'), expected);
  }
});

test('widget insertion refuses unclosed fences and invalid anchors without writes', () => {
  const attempts = [
    { source: '# Plan\n## Target\n```js\nnever closed', anchor: 'Target', code: 'INVALID_WIDGET_TARGET' },
    { source: '# Plan\n~~~', code: 'INVALID_WIDGET_TARGET' },
    { source: '# Plan\n## Target\nText', anchorId: 'sa:999999', code: 'ANCHOR_NOT_FOUND' },
  ];
  for (const [index, attempt] of attempts.entries()) {
    const { root, planPath } = setupProject(`widget-insert-boundary-${index}`, attempt.source);
    const stateBefore = stateBytes(root);
    const payload = insertWidgetPayload(attempt.source, attempt.anchor ? anchorFor(root, attempt.anchor) : attempt.anchorId);
    for (const operation of ['source.edit.preview', 'source.edit']) {
      const refused = invoke(root, 'command', command(root, `edit:refuse-${operation}`, operation, payload));
      if (operation === 'source.edit.preview') {
        assert.equal(refused.status, 0, refused.stderr);
        assert.equal(refused.json.result.status, 'invalid');
        assert.equal(refused.json.result.reason, attempt.code);
      } else {
        assert.notEqual(refused.status, 0);
        assert.equal(refused.stderr, `${attempt.code}\n`);
      }
      assert.equal(fs.readFileSync(planPath, 'utf8'), attempt.source);
      assert.deepEqual(stateBytes(root), stateBefore);
    }
  }
});

test('widget insertion requires valid JSON, exact live hash, singleton edits and source.edit authority', () => {
  const { root, planPath } = setupProject('widget-insert-contract');
  const stateBefore = stateBytes(root);
  const payload = insertWidgetPayload(PLAN);
  const invalidEdits = [
    [{ ...payload.edits[0], line: 1 }],
    [{ ...payload.edits[0], text: '{"type":"script"}' }],
    [payload.edits[0], payload.edits[0]],
    [payload.edits[0], { kind: 'rename_heading', anchor_id: anchorFor(root, 'Tasks'), title: 'Renamed' }],
  ];
  for (const [index, edits] of invalidEdits.entries()) {
    const refused = invoke(root, 'command', command(root, `edit:invalid-insert-${index}`, 'source.edit', { ...payload, edits }));
    assert.notEqual(refused.status, 0);
    assert.equal(refused.stderr, 'INVALID_VALUE\n');
  }
  const amend = invoke(root, 'command', command(root, 'edit:insert-amend', 'amend_baseline', {
    authority: payload.authority, source: { source_id: payload.source_id, expected_sha256: payload.expected_sha256,
      expected_source_revision: 1 }, edits: payload.edits, items: [], plan_updates: [],
  }));
  assert.notEqual(amend.status, 0);
  assert.equal(amend.stderr, 'INVALID_VALUE\n');
  assert.equal(fs.readFileSync(planPath, 'utf8'), PLAN);
  fs.writeFileSync(planPath, `${PLAN}\n`);
  const stale = invoke(root, 'command', command(root, 'edit:insert-stale', 'source.edit', payload));
  assert.notEqual(stale.status, 0);
  assert.equal(stale.stderr, 'SOURCE_CHANGED\n');
  assert.equal(fs.readFileSync(planPath, 'utf8'), `${PLAN}\n`);
  assert.deepEqual(stateBytes(root), stateBefore);
});

test('widget preview is inert and apply replaces only its body through the CLI transaction', () => {
  const { root, planPath } = setupProject('widget-preview', WIDGET_PLAN);
  const stateBefore = stateBytes(root);
  const text = JSON.stringify({ type: 'note', title: 'Review', text: '<iframe src=example> stays text' }, null, 2);
  const payload = widgetPayload(WIDGET_PLAN, { text, anchor_id: anchorFor(root, 'Widgets') });
  const preview = invoke(root, 'command', command(root, 'preview:widget', 'source.edit.preview', payload));
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.json.result.status, 'valid');
  assert.match(preview.json.result.patch_text, /-\{"type":"note"/);
  assert.match(preview.json.result.patch_text, /\+  "text": "<iframe/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), WIDGET_PLAN);
  assert.deepEqual(stateBytes(root), stateBefore);

  const applied = invoke(root, 'command', command(root, 'edit:widget', 'source.edit', payload));
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(applied.json.receipt.status, 'saved');
  const expected = WIDGET_PLAN.replace(WIDGET_BODY, text.replaceAll('\n', '\r\n'));
  assert.equal(fs.readFileSync(planPath, 'utf8'), expected);
  const state = stateOf(root);
  assert.equal(state.sources[0].accepted_sha256, sha256(expected));
  assert.equal(state.sources[0].revision, 2);
  assert.equal(state.plans[0].text, expected);
  assert.equal(state.plans[0].revision, 2);
  assert.equal(preview.json.result.next_sha256, sha256(expected));
  assert.equal(fs.readdirSync(path.join(root, '.lazybuddy/project/edit-journal')).length, 0);
});

test('all displayed widget shapes can replace a closed widget body', () => {
  const shapes = [
    { type: 'note', title: 'Note', text: 'Saved note' },
    { type: 'checklist', title: 'Tasks', items: [{ text: 'Task', checked: true }] },
    { type: 'table', title: 'Values', columns: ['Name', 'Value'], rows: [['A', '']] },
    { type: 'milestones', title: 'Dates', items: [{ text: 'Leap day', date: '2028-02-29' }, { text: 'Later' }] },
    { type: 'decision', title: 'Coverage', choices: [{ label: 'Weekday' }, { label: 'Weekend', tradeoff: 'More coverage' }],
      selected: 1, rationale: 'Match the arrival window.' },
    { type: 'workflow', title: 'Handover', steps: [
      { id: 'publish', label: 'Publish', task_id: 'native:publish', depends_on: ['qa', 'docs'] },
      { id: 'qa', label: 'Check access', note: 'Include visitors' }, { id: 'docs', label: 'Review guide' },
    ] },
    { type: 'board', title: 'Work board', items: [
      { text: 'Scope', status: 'planned' }, { text: 'Build', status: 'in_progress', owner: 'Ada' },
      { text: 'Review', status: 'blocked' }, { text: 'Document', status: 'done' },
    ] },
  ];
  for (const spec of shapes) {
    const source = WIDGET_PLAN.replace('  ~~~~plan-widget ', '```plan-widget').replace('  ~~~~~', '```');
    const { root, planPath } = setupProject(`widget-${spec.type}`, source);
    const text = JSON.stringify(spec);
    const applied = invoke(root, 'command', command(root, `edit:${spec.type}`, 'source.edit', widgetPayload(source, { text })));
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(applied.json.receipt.status, 'saved');
    assert.equal(fs.readFileSync(planPath, 'utf8'), source.replace(WIDGET_BODY, text));
  }
});

test('widget targets reject example fences, body lines, wrong scopes and unclosed fences without writes', () => {
  const attempts = [
    { name: 'normal-code', edit: { line: 8 } },
    { name: 'body-line', edit: { line: 4 } },
    { name: 'missing-line', edit: { line: 999 } },
    { name: 'wrong-scope', edit: {}, scope: 'Examples' },
    { name: 'unclosed', content: WIDGET_PLAN.replace('  ~~~~~', '  ~~~') },
    { name: 'language-suffix', content: WIDGET_PLAN.replace('plan-widget ', 'plan-widget extra ') },
    { name: 'nested-example', content: `\`\`\`markdown\n${WIDGET_PLAN}\n\`\`\``, edit: { line: 4 } },
  ];
  for (const attempt of attempts) {
    const content = attempt.content ?? WIDGET_PLAN;
    const { root, planPath } = setupProject(`widget-refuse-${attempt.name}`, content);
    const stateBefore = stateBytes(root);
    const payload = widgetPayload(content, attempt.edit);
    if (attempt.scope) payload.edits[0].anchor_id = anchorFor(root, attempt.scope);
    const refused = invoke(root, 'command', command(root, `edit:${attempt.name}`, 'source.edit', payload));
    assert.notEqual(refused.status, 0, attempt.name);
    assert.equal(refused.stderr, 'INVALID_WIDGET_TARGET\n');
    assert.equal(fs.readFileSync(planPath, 'utf8'), content);
    assert.deepEqual(stateBytes(root), stateBefore);
  }
});

test('widget schemas and mixed edit lists reject invalid data without writes', () => {
  const { root, planPath } = setupProject('widget-schema', WIDGET_PLAN);
  const stateBefore = stateBytes(root);
  const texts = ['{', 'null', '[]',
    JSON.stringify({ type: 'script', title: 'Unsupported' }),
    JSON.stringify({ type: 'note', title: ' ', text: 'Text' }),
    JSON.stringify({ type: 'note', title: 'Title', text: 'x'.repeat(2001) }),
    JSON.stringify({ type: 'note', title: 'Title', text: 'Text', html: '<script>run()</script>' }),
    JSON.stringify({ type: 'checklist', title: 'Title', items: [{ text: 'Task', checked: 'true' }] }),
    JSON.stringify({ type: 'checklist', title: 'Title', items: [] }),
    JSON.stringify({ type: 'checklist', title: 'Title', items: Array(51).fill({ text: 'Task', checked: true }) }),
    JSON.stringify({ type: 'table', title: 'Title', columns: ['A'], rows: [['A', 'B']] }),
    JSON.stringify({ type: 'table', title: 'Title', columns: Array(9).fill('A'), rows: [] }),
    JSON.stringify({ type: 'milestones', title: 'Title', items: [{ text: 'Date', date: '2026-02-31' }] }),
    JSON.stringify({ type: 'decision', title: 'Title', choices: [{ label: 'One' }, { label: 'Two' }], selected: 2 }),
    JSON.stringify({ type: 'decision', title: 'Title', choices: [{ label: 'One', action: 'run' }, { label: 'Two' }] }),
    ...[
      [], Array(13).fill({ label: 'Log', artifact_id: 'artifact:log' }),
      [{ label: 'Log', artifact_id: '../report.log' }], [{ label: 'Log', artifact_id: 'artifact:log', url: 'https://example.org' }],
      [{ label: 'Log', artifact_id: 'artifact:log', path: 'report.log' }],
      [{ label: 'Log', artifact_id: 'artifact:log', verified: true }],
    ].map(items => JSON.stringify({ type: 'evidence', title: 'Evidence', items })),
    JSON.stringify({ type: 'workflow', title: 'Work', steps: [{ id: 'a', label: 'A' }], items: [] }),
    ...[
      [], Array.from({ length: 13 }, (_, index) => ({ id: String(index), label: 'Step' })),
      [{ id: 'a', label: 'A', status: 'done' }], [{ id: 'a', label: 'A', note: ' ' }],
      [{ id: 'a', label: 'A', task_id: 'bad id' }], [{ id: 'a', label: 'A', task_id: null }],
      [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }],
      [{ id: 'a', label: 'A', depends_on: ['missing'] }], [{ id: 'a', label: 'A', depends_on: ['a'] }],
      [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', depends_on: ['a', 'a'] }],
      [{ id: 'a', label: 'A', depends_on: ['b'] }, { id: 'b', label: 'B', depends_on: ['a'] }],
    ].map(steps => JSON.stringify({ type: 'workflow', title: 'Work', steps })),
    ...[
      [], [{ text: 'Task' }], [{ text: 'Task', status: 'verified' }],
      [{ text: 'Task', status: 'planned', owner: '' }], [{ text: 'Task', status: 'planned', owner: null }],
      [{ text: 'Task', status: 'planned', observed: true }], Array(51).fill({ text: 'Task', status: 'done' }),
    ].map(items => JSON.stringify({ type: 'board', title: 'Work board', items })),
  ];
  const payloads = texts.map(text => widgetPayload(WIDGET_PLAN, { text }));
  const mixed = widgetPayload(WIDGET_PLAN);
  mixed.edits.push({ kind: 'rename_heading', anchor_id: anchorFor(root, 'Widgets'), title: 'Renamed' });
  payloads.push(mixed, { ...mixed, edits: [mixed.edits[0], mixed.edits[0]] });
  for (const [index, payload] of payloads.entries()) {
    const refused = invoke(root, 'command', command(root, `edit:invalid-${index}`, 'source.edit', payload));
    assert.notEqual(refused.status, 0, `Invalid widget ${index} must refuse`);
    assert.equal(fs.readFileSync(planPath, 'utf8'), WIDGET_PLAN);
    assert.deepEqual(stateBytes(root), stateBefore);
  }
});

test('widget line authority requires the exact live SHA even after formatting-only drift', () => {
  const { root, planPath } = setupProject('widget-strict-sha', WIDGET_PLAN);
  const stateBefore = stateBytes(root);
  const drifted = `\n${WIDGET_PLAN}`;
  fs.writeFileSync(planPath, drifted);
  for (const operation of ['source.edit.preview', 'source.edit']) {
    const refused = invoke(root, 'command', command(root, `stale:${operation}`, operation,
      widgetPayload(WIDGET_PLAN, { line: 4 })));
    if (operation === 'source.edit.preview') {
      assert.equal(refused.status, 0, refused.stderr);
      assert.equal(refused.json.result.status, 'invalid');
      assert.equal(refused.json.result.reason, 'SOURCE_CHANGED');
    } else {
      assert.notEqual(refused.status, 0);
      assert.equal(refused.stderr, 'SOURCE_CHANGED\n');
    }
    assert.equal(fs.readFileSync(planPath, 'utf8'), drifted);
    assert.deepEqual(stateBytes(root), stateBefore);
  }
});

test('baseline amendments cannot accept the source-only widget edit operation', () => {
  const { root, planPath } = setupProject('widget-baseline-boundary', WIDGET_PLAN);
  const stateBefore = stateBytes(root);
  const payload = widgetPayload(WIDGET_PLAN);
  const refused = invoke(root, 'command', command(root, 'amend:widget', 'amend_baseline', {
    authority: payload.authority,
    source: { source_id: payload.source_id, expected_sha256: payload.expected_sha256,
      expected_source_revision: payload.expected_source_revision },
    edits: payload.edits, items: [], plan_updates: [],
  }));
  assert.notEqual(refused.status, 0);
  assert.equal(refused.stderr, 'INVALID_VALUE\n');
  assert.equal(fs.readFileSync(planPath, 'utf8'), WIDGET_PLAN);
  assert.deepEqual(stateBytes(root), stateBefore);
});

test('a registered plan edited through the CLI command route updates the real file', () => {
  const { root, planPath } = setupProject('end-to-end');
  const before = fs.readFileSync(planPath, 'utf8');
  const tasks = anchorFor(root, 'Tasks');
  const edit = command(root, 'edit:check-second', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(before),
    expected_source_revision: 1,
    edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] });

  const applied = invoke(root, 'command', edit);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(applied.json.receipt.status, 'saved');
  assert.deepEqual(applied.json.receipt.changed_ids, ['source:plan', 'plan:release']);

  // The native bridge seam updated the actual registered original plan file.
  const after = fs.readFileSync(planPath, 'utf8');
  const restored = after.replace('- [x] Second task owner=z status=open', '- [ ] Second task owner=z status=open');
  assert.equal(restored, before, 'Only the targeted checklist line may change');
  assert.equal(fencesOf(before), fencesOf(after), 'Fenced examples must stay byte-identical');

  const stored = stateOf(root);
  assert.equal(stored.sources[0].accepted_sha256, sha256(fs.readFileSync(planPath)));
  assert.equal(stored.sources[0].revision, 2);
  const plan = stored.plans.find(entry => entry.id === 'plan:release');
  assert.equal(plan.revision, 2, 'An edited plan source bumps the plan semantic revision');
  assert.equal(plan.source.sha256, stored.sources[0].accepted_sha256);
  const read = invoke(root, 'read');
  assert.equal(read.json.sources[0].observation.status, 'current');
  assert.deepEqual(fs.readdirSync(path.join(root, '.omo/plans')), ['release.md'],
    'No temporary write artifacts remain next to the original document');
  assert.equal(fs.readdirSync(path.join(root, '.lazybuddy/project/edit-journal')).length, 0,
    'A completed transaction leaves no journal entry');

  // Idempotent replay: same command id and body returns the original receipt,
  // rewrites nothing, and does not advance the revision.
  const replay = invoke(root, 'command', edit);
  assert.equal(replay.status, 0, replay.stderr);
  assert.deepEqual(replay.json.receipt, applied.json.receipt);
  assert.equal(stateOf(root).revision, stored.revision);
  assert.equal(fs.readFileSync(planPath, 'utf8'), after);
  const replayedState = stateOf(root);
  assert.equal(replayedState.receipts.length, replayedState.revision);
});

test('preview is inert and reports the actual patch and affected records', () => {
  const { root, planPath } = setupProject('preview');
  const item = invoke(root, 'command', command(root, 'cmd:baseline', 'record_baseline_items', {
    items: [{ id: 'requirement:offline-plan', kind: 'requirement', state: 'accepted',
      source: { source_id: 'source:plan', sha256: sha256(fs.readFileSync(planPath)),
        anchor_id: 'heading:Requirements coverage — offline' } }] }));
  assert.equal(item.json.receipt.status, 'saved', item.stdout);
  const other = invoke(root, 'command', command(root, 'cmd:other-plan', 'register_plan', {
    id: 'plan:other', source: { source_id: 'source:plan', sha256: sha256(fs.readFileSync(planPath)), anchor_id: 'document' },
    declared_lifecycle: 'planned',
    baseline_refs: [{ item_id: 'requirement:offline-plan', item_revision: 1 }] }));
  assert.equal(other.json.receipt.status, 'saved', other.stdout);

  const fileBefore = fs.readFileSync(planPath);
  const stateBefore = stateBytes(root);
  const tasks = anchorFor(root, 'Tasks');
  const preview = invoke(root, 'command', command(root, 'preview:check-second', 'source.edit.preview', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(fileBefore.toString('utf8')),
    expected_source_revision: 1,
    edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] }));
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.json.result.status, 'valid');
  assert.match(preview.json.result.patch_text, /- \[ \] Second task owner=z status=open/);
  assert.match(preview.json.result.patch_text, /\+- \[x\] Second task owner=z status=open/);
  const affected = preview.json.result.affected;
  assert.deepEqual(affected.plans.map(plan => plan.plan_id).sort(), ['plan:other', 'plan:release']);
  assert.deepEqual(affected.criteria.map(entry => entry.item_id), ['requirement:offline-plan']);
  assert.deepEqual(affected.dependencies, [{ plan_id: 'plan:other', item_ids: ['requirement:offline-plan'] }]);
  assert.deepEqual(affected.evidence, { artifact_ids: [], observation_ids: [] });
  assert.deepEqual(affected.sources, ['source:plan']);
  assert.equal(preview.json.result.authority, 'ui:plan-editor');
  assert.deepEqual(fs.readFileSync(planPath).compare(fileBefore), 0, 'A preview never writes the document');
  assert.deepEqual(stateBytes(root).compare(stateBefore), 0, 'A preview never mutates accepted state');

  const stale = invoke(root, 'command', command(root, 'preview:stale', 'source.edit.preview',
    { authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(fileBefore.toString('utf8')),
      expected_source_revision: 1, edits: [] }, stateOf(root).revision - 1));
  assert.equal(stale.json.result.status, 'conflict');
  assert.equal(stale.json.result.reason, 'REVISION_CONFLICT');
});

test('stale expected revisions conflict without touching the file', () => {
  const { root, planPath } = setupProject('stale-revision');
  const tasks = anchorFor(root, 'Tasks');
  const first = invoke(root, 'command', command(root, 'edit:one', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(fs.readFileSync(planPath, 'utf8')),
    expected_source_revision: 1, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 0, state: 'checked' }] }));
  assert.equal(first.json.receipt.status, 'saved', first.stdout);
  const afterFirst = fs.readFileSync(planPath, 'utf8');
  const stateAfterFirst = stateBytes(root);

  // A stale aggregate revision returns a conflict receipt, never a write.
  const staleProject = invoke(root, 'command', command(root, 'edit:stale-project', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(afterFirst),
    expected_source_revision: 2, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] },
    stateOf(root).revision - 1));
  assert.equal(staleProject.status, 0, staleProject.stderr);
  assert.equal(staleProject.json.receipt.status, 'conflict');
  assert.equal(staleProject.json.receipt.reason, 'REVISION_CONFLICT');
  assert.equal(fs.readFileSync(planPath, 'utf8'), afterFirst);
  assert.deepEqual(stateBytes(root).compare(stateAfterFirst), 0);

  // A stale source semantic revision is a typed refusal.
  const staleSource = invoke(root, 'command', command(root, 'edit:stale-source', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(afterFirst),
    expected_source_revision: 1, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] }));
  assert.notEqual(staleSource.status, 0);
  assert.match(staleSource.stderr, /^SOURCE_REVISION_CONFLICT\n$/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), afterFirst);
  assert.deepEqual(stateBytes(root).compare(stateAfterFirst), 0);
});

test('a material external edit is a typed conflict and stays a visible working change', () => {
  const { root, planPath } = setupProject('external-material');
  const stateBefore = stateBytes(root);
  fs.writeFileSync(planPath, MATERIAL_EXTERNAL);
  const tasks = anchorFor(root, 'Tasks');
  const refused = invoke(root, 'command', command(root, 'edit:over-old-revision', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(PLAN),
    expected_source_revision: 1, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] }));
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /^SOURCE_CHANGED\n$/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), MATERIAL_EXTERNAL, 'The external edit is never overwritten');
  assert.deepEqual(stateBytes(root).compare(stateBefore), 0);
  const observed = invoke(root, 'read');
  assert.equal(observed.json.sources[0].observation.status, 'changed',
    'A material external edit stays a visible working change');
});

test('a fabricated expected digest refuses typed; the tolerance names the accepted revision (F-11)', () => {
  const { root, planPath } = setupProject('fabricated-sha');
  const before = fs.readFileSync(planPath, 'utf8');
  const stateBefore = stateBytes(root);
  const tasks = anchorFor(root, 'Tasks');
  // A 64-hex digest naming neither the live bytes nor the accepted revision is
  // a typed refusal even though the file itself never moved.
  const fabricated = invoke(root, 'command', command(root, 'edit:fabricated', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: 'a'.repeat(64),
    expected_source_revision: 1, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 0, state: 'checked' }] }));
  assert.notEqual(fabricated.status, 0);
  assert.match(fabricated.stderr, /^SOURCE_CHANGED\n$/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), before);
  assert.deepEqual(stateBytes(root).compare(stateBefore), 0);
  // The documented tolerance survives: the client composed against the
  // accepted revision and the live file drifted formatting-only since.
  fs.writeFileSync(planPath, `${before}\n`);
  const tolerated = invoke(root, 'command', command(root, 'edit:tolerated', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(before),
    expected_source_revision: 1, edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 0, state: 'checked' }] }));
  assert.equal(tolerated.status, 0, tolerated.stderr);
  assert.equal(tolerated.json.receipt.status, 'saved');
});

test('formatting-only external changes are adoptable; material adoption is refused', () => {
  const { root, planPath } = setupProject('adopt-formatting');
  const reformatted = PLAN.replace('Intro prose that must survive edits untouched.',
    'Intro prose that must\nsurvive edits untouched.');
  fs.writeFileSync(planPath, reformatted);
  const adopt = invoke(root, 'command', command(root, 'adopt:formatting', 'source.adopt',
    { authority: 'ui:plan-editor', source_id: 'source:plan' }));
  assert.equal(adopt.status, 0, adopt.stderr);
  assert.equal(adopt.json.receipt.status, 'saved');
  assert.equal(stateOf(root).sources[0].accepted_sha256, sha256(fs.readFileSync(planPath)));
  const after = invoke(root, 'read');
  assert.equal(after.json.sources[0].observation.status, 'current');
  assert.deepEqual(after.json.plans.find(plan => plan.id === 'plan:release').baseline_reference_status, 'unassessed');

  fs.writeFileSync(planPath, MATERIAL_EXTERNAL);
  const refused = invoke(root, 'command', command(root, 'adopt:material', 'source.adopt',
    { authority: 'ui:plan-editor', source_id: 'source:plan' }));
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /^MATERIAL_EXTERNAL_EDIT\n$/);
  assert.equal(fs.readFileSync(planPath, 'utf8'), MATERIAL_EXTERNAL);
  const observed = invoke(root, 'read');
  assert.equal(observed.json.sources[0].observation.status, 'changed');
});

test('crash mid-transaction never overwrites a newer external edit', () => {
  const scenarios = [
    { phase: 'before_state_publish', external: true },
    { phase: 'after_state_publish', external: true },
    { phase: 'before_state_publish', external: false },
  ];
  for (const { phase, external } of scenarios) {
    const { root, planPath } = setupProject(`crash-${phase}-${external ? 'foreign' : 'rollforward'}`);
    const before = fs.readFileSync(planPath, 'utf8');
    const revisionBefore = stateOf(root).revision;
    const tasks = anchorFor(root, 'Tasks');
    const edit = command(root, 'edit:crash', 'source.edit', {
      authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(before),
      expected_source_revision: 1,
      edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 1, state: 'checked' }] });

    const crashed = invoke(root, 'command', edit, { env: faultEnvironment(root, phase) });
    assert.notEqual(crashed.status, 0, 'The injected fault must interrupt the command');
    const journal = path.join(root, '.lazybuddy/project/edit-journal');
    assert.ok(fs.existsSync(journal), 'The interrupted transaction leaves its journal intent');

    if (external) fs.writeFileSync(planPath, MATERIAL_EXTERNAL);
    const recovered = invoke(root, 'read');
    assert.equal(recovered.status, 0, recovered.stderr);

    if (external) {
      assert.equal(fs.readFileSync(planPath, 'utf8'), MATERIAL_EXTERNAL,
        'Recovery must preserve the newer external edit byte-for-byte');
      const exposed = recovered.json.sources[0].observation.status;
      const revision = stateOf(root).revision;
      if (phase === 'before_state_publish') {
        assert.equal(revision, revisionBefore, 'Aborted recovery keeps the previous accepted revision');
        assert.equal(exposed, 'changed');
      } else {
        assert.equal(revision, revisionBefore + 1, 'A published state revision stays complete');
        assert.equal(exposed, 'changed', 'The external edit remains a visible working change');
      }
    } else {
      // No external edit: recovery completes the journaled transaction.
      const expected = before.replace('- [ ] Second task owner=z status=open', '- [x] Second task owner=z status=open');
      assert.equal(fs.readFileSync(planPath, 'utf8'), expected);
      assert.equal(stateOf(root).revision, revisionBefore + 1);
      assert.equal(recovered.json.sources[0].observation.status, 'current');
    }
    assert.equal(fs.readdirSync(journal).length, 0, 'Recovery resolves the pending journal entry');
  }
});

test('moved and renamed headings keep their anchor identities; copies get new ids', () => {
  const { root, planPath } = setupProject('stable-anchors');
  const before = sourceMap(root);
  const identities = new Map(before.anchors.map(entry => [entry.title, entry.anchor_id]));
  const gates = identities.get('Verification gates');
  const tasks = identities.get('Tasks');

  const edited = invoke(root, 'command', command(root, 'edit:restructure', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(fs.readFileSync(planPath, 'utf8')),
    expected_source_revision: 1,
    edits: [{ kind: 'move_section', anchor_id: gates, before_anchor_id: tasks },
      { kind: 'rename_heading', anchor_id: gates, title: 'Verification gates v2' }] }));
  assert.equal(edited.status, 0, edited.stderr);
  assert.equal(edited.json.receipt.status, 'saved');

  const after = sourceMap(root);
  const moved = after.anchors.find(entry => entry.title === 'Verification gates v2');
  assert.ok(moved, 'The renamed heading is still mapped');
  assert.equal(moved.anchor_id, gates, 'A moved and renamed heading keeps its stable anchor id');
  assert.deepEqual(moved.linked_plan_ids, ['plan:release']);
  assert.equal(after.anchors.find(entry => entry.title === 'Tasks').anchor_id, tasks);
  assert.equal(after.anchors.find(entry => entry.title === 'Release plan').anchor_id, identities.get('Release plan'));
  assert.ok(moved.line < after.anchors.find(entry => entry.title === 'Tasks').line,
    'The section actually moved above Tasks');
  assert.equal(after.observation, 'current');

  // A copy of the document under a new source identity receives fresh anchors.
  write(root, '.omo/plans/release-copy.md', fs.readFileSync(planPath, 'utf8'));
  const copied = invoke(root, 'command', command(root, 'cmd:register-copy', 'register_source',
    { id: 'source:copy', path: '.omo/plans/release-copy.md', role: 'plan' }));
  assert.equal(copied.json.receipt.status, 'saved', copied.stdout);
  const copyMap = invoke(root, 'command', command(root, 'map:copy', 'source.map', { source_id: 'source:copy' }));
  assert.equal(copyMap.json.result.status, 'ok');
  const originalIds = new Set(after.anchors.map(entry => entry.anchor_id));
  for (const entry of copyMap.json.result.anchors) {
    assert.equal(originalIds.has(entry.anchor_id), false, `A copy must not inherit the original anchor ${entry.anchor_id}`);
  }
  assert.equal(new Set(copyMap.json.result.anchors.map(entry => entry.anchor_id)).size,
    copyMap.json.result.anchors.length, 'Copy anchors stay unambiguous');
});

test('CRLF line endings survive edits byte-for-byte', () => {
  const { root, planPath } = setupProject('crlf', CRLF_PLAN);
  const before = fs.readFileSync(planPath, 'utf8');
  const tasks = anchorFor(root, 'Tasks');
  const edited = invoke(root, 'command', command(root, 'edit:crlf', 'source.edit', {
    authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(before),
    expected_source_revision: 1,
    edits: [{ kind: 'set_task_state', anchor_id: tasks, item: 0, state: 'checked' }] }));
  assert.equal(edited.status, 0, edited.stderr);
  assert.equal(edited.json.receipt.status, 'saved');
  const after = fs.readFileSync(planPath, 'utf8');
  assert.equal(after, before.replace('- [ ] Alpha task', '- [x] Alpha task'));
  assert.doesNotMatch(after, /[^\r]\n/, 'No bare LF may appear in a CRLF document');
  assert.equal(fencesOf(before), fencesOf(after));
});

test('malformed or hostile edit requests fail closed without side effects', () => {
  const { root, planPath } = setupProject('adversarial');
  const before = fs.readFileSync(planPath, 'utf8');
  const stateBefore = stateBytes(root);
  const tasks = anchorFor(root, 'Tasks');
  const documentHeading = anchorFor(root, 'Release plan');
  const attempts = [
    { kind: 'set_task_state', anchor_id: 'sa:999999', item: 0, state: 'checked' },
    { kind: 'set_task_state', anchor_id: tasks, item: 99, state: 'checked' },
    { kind: 'set_task_text', anchor_id: tasks, item: 0, text: 'injected\n- [x] forged line' },
    { kind: 'rename_heading', anchor_id: 'document', title: 'Nope' },
    { kind: 'move_section', anchor_id: documentHeading, before_anchor_id: tasks },
    { kind: 'set_task_state', anchor_id: 'document', item: 99, state: 'checked' },
  ];
  for (const [index, edits] of attempts.entries()) {
    const rejected = invoke(root, 'command', command(root, `edit:adversarial-${index}`, 'source.edit', {
      authority: 'ui:plan-editor', source_id: 'source:plan', expected_sha256: sha256(before),
      expected_source_revision: 1, edits: [edits] }));
    assert.notEqual(rejected.status, 0, `Attempt ${index} must be refused: ${edits.kind}`);
    assert.equal(rejected.stdout, '', 'A refused edit must not emit an accepted snapshot');
    assert.equal(fs.readFileSync(planPath, 'utf8'), before);
    assert.deepEqual(stateBytes(root).compare(stateBefore), 0);
  }
  // The fenced decoys never became addressable AST nodes.
  const map = sourceMap(root);
  assert.equal(map.anchors.some(entry => entry.title.includes('Not a real heading')), false);
  assert.equal(fencesOf(before), fencesOf(fs.readFileSync(planPath, 'utf8')));
});
