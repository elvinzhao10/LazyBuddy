import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, write, sha256 } from '../../project/qa/helpers.mjs';
import { prepareArtifactRegistration } from '../../project/artifacts/register.mjs';
import { buildArtifactIndex } from '../../project/artifacts/index.mjs';
import { assertProjectState } from '../../project/contract.mjs';
import { fenceSpans } from '../../project/source-edit/markdown.mjs';
import { assessPlanTransition } from '../../project/plans/lifecycle.mjs';
import { createMiniDom } from './fixtures/mini-dom.mjs';

// T15 define-then-run UI test: the project and plan editors over registered
// original documents, driven through the REAL shared command route (cli.mjs
// command action with the typed command JSON on stdin — the same seam the
// native bridge exposes). The view never writes files; every mutation below is
// a source.edit/amend_baseline/plan.transition command the route journal accepts.
const CLI = fileURLToPath(new URL('../../project/cli.mjs', import.meta.url));
const PROJECT_ID = 'project:editor-ui';
const ACTOR = 'local:editor-ui-test';
const PLAN_RELATIVE = '.omo/plans/delivery.md';
const HISTORY_RELATIVE = '.omo/plans/history.md';

const PLAN = `# Delivery plan

Intro prose that must survive edits untouched.

**Owner:** \`dashboard\`

| Surface | State |
| --- | --- |
| Project | connected |

## Requirement — Offline operation

- [ ] Work without a network

## Unassigned — Telemetry opt-in

- [ ] Telemetry stays opt-in

## Tasks

- [ ] Unrelated task

\`\`\`bash
# Fenced example: must stay byte-identical through every edit
- [ ] fake checklist item inside the fence
lazybuddy verify --strict
\`\`\`

Closing prose.
`;

const HISTORY = `# Historical delivery

An old completed plan whose execution stays closed.

## Scope

- [x] Delivered long ago
`;

const BEHAVIORAL_TEXT = 'Work without a network and queue syncs for reconnect';

// The spike view modules address `document` at call time; install the shim before import.
const dom = createMiniDom();
globalThis.document = dom.document;

const { createProjectEditor, parseMarkdownView, predictedInvalidations, sectionTasks, commandResultState,
  EDITOR_MODES, applyUnifiedPatch, diffRows, parseUnifiedPatch } = await import('../ui/editor-views.mjs');
const { parsePlanWidgetBlocks, createPlanWidgets } = await import('../ui/plan-widgets.mjs');
const { createPlansView } = await import('../ui/plans-destination.mjs');

function invoke(root, action, payload) {
  const arguments_ = [CLI, action, '--project-root', root, '--project-id', PROJECT_ID, '--actor', ACTOR];
  const result = spawnSync(process.execPath, arguments_, {
    encoding: 'utf8', input: payload === undefined ? undefined : JSON.stringify(payload),
    timeout: 25000, maxBuffer: 12 * 1024 * 1024,
  });
  assert.equal(result.error, undefined, result.error?.message);
  return { ...result, json: (() => { try { return JSON.parse(result.stdout); } catch { return null; } })() };
}

function stateOf(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.lazybuddy/project/state.json'), 'utf8'));
}

function commandOf(root, id, operation, payload) {
  return { schema_version: 1, command_id: id, project_id: PROJECT_ID,
    expected_revision: stateOf(root).revision, operation, payload };
}

function run(root, id, operation, payload) {
  return invoke(root, 'command', commandOf(root, id, operation, payload));
}

function setupProject(name, content = PLAN) {
  const root = fixture(name);
  const planPath = write(root, PLAN_RELATIVE, content);
  const historyPath = write(root, HISTORY_RELATIVE, HISTORY);
  const init = invoke(root, 'init');
  assert.equal(init.status, 0, init.stderr);
  const digest = sha256(content);
  const historyDigest = sha256(HISTORY);
  const registered = run(root, 'cmd:register-source', 'register_source', { id: 'source:plan', path: PLAN_RELATIVE, role: 'plan' });
  assert.equal(registered.json.receipt.status, 'saved', registered.stdout);
  const historyRegistered = run(root, 'cmd:register-history-source', 'register_source', { id: 'source:history', path: HISTORY_RELATIVE, role: 'plan' });
  assert.equal(historyRegistered.json.receipt.status, 'saved', historyRegistered.stdout);
  const items = run(root, 'cmd:baseline', 'record_baseline_items', {
    items: [
      { id: 'requirement:offline', kind: 'requirement', state: 'accepted', strength: 'binding',
        source: { source_id: 'source:plan', sha256: digest, anchor_id: 'heading:Requirement — Offline operation' } },
      { id: 'requirement:telemetry', kind: 'requirement', state: 'accepted',
        source: { source_id: 'source:plan', sha256: digest, anchor_id: 'heading:Unassigned — Telemetry opt-in' } }] });
  assert.equal(items.json.receipt.status, 'saved', items.stdout);
  const planned = run(root, 'cmd:register-plan', 'register_plan', {
    id: 'plan:delivery', source: { source_id: 'source:plan', sha256: digest, anchor_id: 'document' },
    declared_lifecycle: 'planned', baseline_refs: [{ item_id: 'requirement:offline', item_revision: 1 }] });
  assert.equal(planned.json.receipt.status, 'saved', planned.stdout);
  const completed = run(root, 'cmd:register-history-plan', 'register_plan', {
    id: 'plan:history', source: { source_id: 'source:history', sha256: historyDigest, anchor_id: 'document' },
    declared_lifecycle: 'completed', baseline_refs: [{ item_id: 'requirement:offline', item_revision: 1 }] });
  assert.equal(completed.json.receipt.status, 'saved', completed.stdout);
  return { root, planPath, historyPath };
}

// Mounts the editor against the real CLI route; every command the view sends is
// recorded so tests can prove no execution operation was ever composed.
async function mountEditor(root, mapOutcome = outcome => outcome) {
  const sentCommands = [];
  const assessments = [];
  const snapshot = invoke(root, 'read').json;
  const editor = createProjectEditor({
    snapshot,
    assessTransition: (...args) => {
      assessments.push(args[2]);
      return assessPlanTransition(...args);
    },
    sendCommand: async command => {
      sentCommands.push(command);
      const result = invoke(root, 'command', command);
      if (result.status !== 0) throw { code: result.stderr.trim().split('\n').pop() };
      return command.operation === 'source.map' ? mapOutcome(result.json) : result.json;
    },
    captureSource: async sourceId => {
      const source = stateOf(root).sources.find(entry => entry.id === sourceId);
      const content = fs.readFileSync(path.join(root, source.path), 'utf8');
      return { path: source.path, sha256: sha256(content), content };
    },
  });
  await editor.ready;
  return { editor, sentCommands, assessments, snapshot };
}

const byTestid = (view, id) => view.element.querySelector(`[data-testid="${id}"]`);
// mini-DOM hosts expose no Element.closest: walk manually.
const closestField = control => { let node = control; while (node && !(node.classList?.contains?.('lb-field'))) node = node.parentNode; return node; };
const allTestid = (view, id) => view.element.querySelectorAll(`[data-testid="${id}"]`);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
async function settled(view) { await view.settled(); await settle(); }

function anchorOptionValue(view, labelPart) {
  for (const option of view.element.querySelectorAll('[data-testid="anchor-select"] option')) {
    if (option.textContent.includes(labelPart)) return option.value;
  }
  assert.fail(`no anchor option contains ${labelPart}`);
}
function setSelect(view, testid, value) {
  const control = byTestid(view, testid);
  control.value = value;
  control.dispatchEvent({ type: 'change' });
}
function setInput(view, testid, value) {
  const control = byTestid(view, testid);
  control.value = value;
  control.dispatchEvent({ type: 'input' });
}
async function draftCriterionEdit(view, text = BEHAVIORAL_TEXT, authority = 'user:ui-instruction') {
  setSelect(view, 'anchor-select', anchorOptionValue(view, 'Requirement — Offline operation'));
  setInput(view, 'edit-task-index', '0');
  setSelect(view, 'edit-kind', 'set_task_text');
  setInput(view, 'edit-text', text);
  setInput(view, 'edit-authority', authority);
  await settled(view);
}

test('the rendered view uses semantic Markdown for emphasis, tables, fences and read-only tasks', async () => {
  const project = setupProject('rendered-original');
  const { editor } = await mountEditor(project.root);
  assert.equal(byTestid(editor, 'source-meta').textContent.includes(PLAN_RELATIVE), true);
  const rendered = byTestid(editor, 'editor-rendered');
  const document = rendered.querySelector('.markdown-document');
  const heading = document.querySelector('[data-source-line="1"]');
  assert.equal(heading.textContent, 'Delivery plan');
  const fence = rendered.querySelector('pre');
  assert.equal(fence.textContent.includes('lazybuddy verify --strict'), true);
  assert.equal(fence.textContent.includes('fake checklist item inside the fence'), true);
  const tasks = rendered.querySelectorAll('.markdown-task');
  assert.equal(tasks.length, 3, 'the three real checklist items render; the fenced one does not');
  const offline = [...tasks].find(row => row.textContent.includes('Work without a network'));
  assert.equal(offline.querySelector('input').hasAttribute('checked'), false);
  assert.equal(offline.querySelector('input').disabled, true);
  assert.equal(rendered.querySelectorAll('table').length, 1, 'a Markdown table stays a table');
  assert.equal(rendered.querySelector('strong').textContent, 'Owner:');
  assert.equal(document.querySelector('code').textContent, 'dashboard');
  assert.equal(rendered.textContent.includes('**Owner:**'), false, 'raw emphasis syntax is not shown');
});

test('source.map through the command route lists anchors with their linked plans and criteria', async () => {
  const project = setupProject('anchor-map');
  const { editor, sentCommands } = await mountEditor(project.root);
  assert.ok(sentCommands.some(command => command.operation === 'source.map' && command.payload.source_id === 'source:plan'));
  const anchorValue = anchorOptionValue(editor, 'Requirement — Offline operation');
  setSelect(editor, 'anchor-select', anchorValue);
  await settled(editor);
  const tasks = allTestid(editor, 'anchor-task');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].textContent.includes('Work without a network'), true);
  const meta = byTestid(editor, 'anchor-meta');
  assert.equal(meta.textContent.includes('requirement:offline'), true, 'the anchor names its linked criterion');
  assert.equal(meta.textContent.includes('current'), true, 'the capture observation is surfaced');
});

test('source.edit.preview shows the actual unified patch, affected records and explicit authority and revision fields', async () => {
  const project = setupProject('preview-patch');
  const { editor } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  const preview = byTestid(editor, 'edit-preview');
  assert.equal(preview.dataset.state, 'valid');
  const patch = byTestid(editor, 'edit-patch').textContent;
  assert.ok(patch.startsWith('--- '), 'the preview shows the real unified patch header');
  assert.equal(patch.includes('@@'), true);
  assert.equal(patch.includes('-- [ ] Work without a network'), true);
  assert.equal(patch.includes(`+- [ ] ${BEHAVIORAL_TEXT}`), true);
  const affected = byTestid(editor, 'edit-affected').textContent;
  assert.equal(affected.includes('plan:delivery'), true, 'affected plans are listed');
  assert.equal(affected.includes('requirement:offline'), true, 'affected criteria are listed');
  const expected = byTestid(editor, 'edit-expected').textContent;
  assert.equal(expected.includes('source revision 1'), true, 'the expected source revision is explicit');
  assert.equal(preview.textContent.includes('authority user:ui-instruction'), true, 'the authority reference is explicit');
});

test('source.edit through the route changes the real file, fenced bytes stay identical and the rendered view updates', async () => {
  const project = setupProject('apply-edit');
  const before = fs.readFileSync(project.planPath, 'utf8');
  const { editor, sentCommands } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  byTestid(editor, 'edit-apply-button').click();
  await settled(editor);
  const status = byTestid(editor, 'editor-status');
  assert.equal(status.dataset.state, 'saved');
  assert.equal(status.textContent.includes('source.edit'), true);
  const after = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(after, before.replace('- [ ] Work without a network', `- [ ] ${BEHAVIORAL_TEXT}`),
    'exactly the targeted checklist line changed, per T05 semantics');
  assert.equal(fenceSpans(before).map(span => span.text).join('\u0000'),
    fenceSpans(after).map(span => span.text).join('\u0000'), 'fenced examples stay byte-identical');
  assert.equal(byTestid(editor, 'editor-rendered').textContent.includes(BEHAVIORAL_TEXT), true,
    'the rendered original refreshes from the post-edit capture');
  const stored = stateOf(project.root);
  assert.equal(stored.revision, sentCommands.filter(command => command.operation === 'source.edit').length + 5,
    'five setup commands plus exactly one accepted edit');
});

test('a revision conflict surfaces the typed conflict receipt and never a saved state', async () => {
  const project = setupProject('conflict-receipt');
  const { editor } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  // An accepted command lands between preview and apply: the composed
  // expected_revision is now stale and the route must say so honestly.
  const external = run(project.root, 'cmd:external-artifact', 'artifact.register',
    { id: 'artifact:external', type: 'design_note', producer: 'external', path: '.omo/plans/delivery.md', sha256: sha256(PLAN) });
  assert.equal(external.json.receipt.status, 'saved');
  const before = fs.readFileSync(project.planPath, 'utf8');
  byTestid(editor, 'edit-apply-button').click();
  await settled(editor);
  const status = byTestid(editor, 'editor-status');
  assert.equal(status.dataset.state, 'conflict');
  assert.equal(status.textContent.includes('REVISION_CONFLICT'), true);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), before, 'a conflicting apply changes nothing');
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'stale', 'the preview is marked stale, not silently reused');
});

test('a typed route refusal surfaces the route code instead of a generic success', async () => {
  const project = setupProject('typed-refusal');
  const { editor } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  fs.writeFileSync(project.planPath, PLAN.replace('Closing prose.', 'Closing prose, externally rewritten with new meaning.'));
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  const status = byTestid(editor, 'editor-status');
  assert.equal(status.dataset.state, 'invalid', 'the route answers a materially changed source with a typed invalid result');
  assert.equal(status.textContent.includes('SOURCE_CHANGED'), true);
  const stored = stateOf(project.root);
  assert.equal(stored.revision, 5, 'a refused preview never mutated accepted state');
});

test('the transition editor lists legality reasons including NATIVE_RUN_REQUIRED and enables only legal transitions', async () => {
  const project = setupProject('transition-legality');
  const { editor, assessments, snapshot } = await mountEditor(project.root);
  assert.equal(assessments.length, 0, 'reading the registered source skips assessments');
  editor.setMode('source');
  await settled(editor);
  assert.equal(assessments.length, 0, 'source editing skips assessments');
  editor.setMode('structured');
  await settled(editor);
  assert.equal(assessments.length, 6, 'Structured loads one result for each alternative lifecycle');
  editor.update(structuredClone(snapshot));
  await settled(editor);
  assert.equal(assessments.length, 6, 'polling the same project revision does not request the same assessments again');
  assert.equal(allTestid(editor, 'transition-option').length, 6, 'every other lifecycle is offered with its legality');
  const byTo = to => editor.element.querySelector(`[data-testid="transition-option"][data-to="${to}"]`);
  assert.equal(byTo('active').querySelector('button').disabled, true);
  assert.equal([...byTo('active').querySelectorAll('[data-code]')].map(node => node.dataset.code).includes('NATIVE_RUN_REQUIRED'), true,
    'the missing native run is the displayed reason');
  assert.equal(byTo('completed').querySelector('button').disabled, true);
  assert.equal(byTo('completed').querySelector('[data-code]').dataset.code, 'INVALID_TRANSITION');
  assert.equal(byTo('superseded').querySelector('button').disabled, true);
  assert.equal(byTo('superseded').querySelector('[data-code]').dataset.code, 'MISSING_FIELD');
  assert.equal(byTo('abandoned').querySelector('button').disabled, true, 'retiring still needs its reason');
  setInput(editor, 'transition-reason', 'Roadmap changed');
  await settled(editor);
  assert.equal(byTo('abandoned').querySelector('button').disabled, false, 'with the reason recorded the transition becomes legal');
});

test('a legal plan transition through the route is saved and the lifecycle display updates', async () => {
  const project = setupProject('transition-apply');
  const { editor, sentCommands } = await mountEditor(project.root);
  editor.setMode('structured');
  await settled(editor);
  setInput(editor, 'transition-reason', 'Roadmap changed');
  await settled(editor);
  const retire = editor.element.querySelector('[data-testid="transition-option"][data-to="abandoned"] button');
  assert.equal(retire.classList.contains('lb-destructive'), true, 'retiring carries the danger treatment (FO-3)');
  retire.click();
  await settle();
  const guard = byTestid(editor, 'transition-confirm');
  assert.equal(guard.hidden, false, 'a retiring transition asks for an explicit confirm first');
  assert.equal(guard.textContent.includes('plan:delivery'), true, 'the confirm names the plan it retires');
  // Cancel first: nothing is sent, nothing changes.
  byTestid(editor, 'transition-confirm-cancel').click();
  await settle();
  assert.equal(guard.hidden, true);
  assert.equal(sentCommands.some(command => command.operation === 'plan.transition'), false, 'a cancelled confirm sends nothing');
  retire.click();
  await settle();
  byTestid(editor, 'transition-confirm-confirm').click();
  await settled(editor);
  assert.equal(byTestid(editor, 'editor-status').dataset.state, 'saved');
  const transition = sentCommands.find(command => command.operation === 'plan.transition');
  assert.equal(transition.payload.plan_id, 'plan:delivery');
  assert.equal(byTestid(editor, 'plan-detail').textContent.includes('abandoned'), true);
  assert.equal(stateOf(project.root).plans.find(plan => plan.id === 'plan:delivery').declared_lifecycle, 'abandoned');
});

test('supersession legality requires the successor link and the route refuses illegal transitions with typed codes', async () => {
  const project = setupProject('transition-refusal');
  const { editor } = await mountEditor(project.root);
  editor.setMode('structured');
  await settled(editor);
  setInput(editor, 'transition-reason', 'Replaced');
  await settled(editor);
  const superseded = editor.element.querySelector('[data-testid="transition-option"][data-to="superseded"]');
  assert.equal(superseded.querySelector('button').disabled, true, 'superseding without a successor stays illegal');
  assert.equal(superseded.querySelector('[data-code]').dataset.code, 'MISSING_FIELD');
    setSelect(editor, 'transition-successor', 'plan:history');
    await settled(editor);
    const reQueried = editor.element.querySelector('[data-testid="transition-option"][data-to="superseded"]');
    assert.equal(reQueried.querySelector('button').disabled, false);
    reQueried.querySelector('button').click();
    await settle();
    byTestid(editor, 'transition-confirm-confirm').click();
    await settled(editor);
  assert.equal(byTestid(editor, 'editor-status').dataset.state, 'saved');
  const stored = stateOf(project.root);
  assert.equal(stored.plans.find(plan => plan.id === 'plan:delivery').supersession.successor_plan_id, 'plan:history');
  const refused = run(project.root, 'cmd:illegal-active', 'plan.transition', { plan_id: 'plan:history', to_lifecycle: 'active' });
  assert.notEqual(refused.status, 0, 'the route itself refuses the illegal transition');
  assert.equal(refused.stderr.trim(), 'INVALID_TRANSITION');
});

test('the baseline preview shows the exact patch, affected linked plans and predicted invalidation facts', async () => {
  const project = setupProject('baseline-preview');
  const { editor } = await mountEditor(project.root);
  setSelect(editor, 'item-select', 'requirement:offline');
  await settled(editor);
  setInput(editor, 'amend-text', BEHAVIORAL_TEXT);
  setInput(editor, 'amend-authority', 'user:baseline-owner');
  byTestid(editor, 'amend-preview-button').click();
  await settled(editor);
  const preview = byTestid(editor, 'amend-preview');
  assert.equal(preview.dataset.state, 'valid');
  assert.equal(byTestid(editor, 'amend-patch').textContent.includes(`+- [ ] ${BEHAVIORAL_TEXT}`), true);
  const invalidations = byTestid(editor, 'amend-invalidations').textContent;
  assert.equal(invalidations.includes('plan:delivery'), true, 'linked plans citing revision 1 are named');
  assert.equal(invalidations.includes('plan:history'), true, 'historical linked plans are named too');
  assert.equal(invalidations.includes('BEHAVIORAL_REQUIREMENT_CHANGE'), true);
  assert.equal(invalidations.includes('preview'), true, 'predicted facts are labeled as preview, not authoritative');
});

test('acceptance with recorded authority routes through amend authority, shows authoritative invalidations and never runs a plan', async () => {
  const project = setupProject('baseline-accept');
  const { editor, sentCommands } = await mountEditor(project.root);
  const baselineBefore = stateOf(project.root).baseline_revision;
  setSelect(editor, 'item-select', 'requirement:offline');
  setInput(editor, 'amend-text', BEHAVIORAL_TEXT);
  setInput(editor, 'amend-authority', 'user:instruction-2026-10-06');
  byTestid(editor, 'amend-preview-button').click();
  await settled(editor);
  byTestid(editor, 'amend-accept-button').click();
  await settled(editor);
  assert.equal(byTestid(editor, 'editor-status').dataset.state, 'saved');
  const amendment = sentCommands.find(command => command.operation === 'amend_baseline');
  assert.equal(amendment.payload.authority, 'user:instruction-2026-10-06');
  const invalidations = byTestid(editor, 'amend-invalidations').textContent;
  assert.equal(invalidations.includes('carried_forward: false'), true, 'authoritative invalidation facts come from the receipt');
  const stored = stateOf(project.root);
  assert.equal(stored.baseline_revision, baselineBefore + 1);
  assert.equal(stored.items.find(item => item.id === 'requirement:offline').revision, 2);
  assert.equal(fs.readFileSync(project.planPath, 'utf8').includes(BEHAVIORAL_TEXT), true, 'the amendment edited the real document');
  assert.deepEqual(stored.requests ?? [], [], 'baseline acceptance never records a run request');
  assert.equal(fs.existsSync(path.join(project.root, '.lazybuddy/runs')), false, 'no native run exists');
  assert.equal(sentCommands.every(command => !/^run\./.test(command.operation)), true, 'the view never composes execution operations');
});

test('acceptance without authority is refused with a typed code and zero baseline effect', async () => {
  const project = setupProject('baseline-no-authority');
  const { editor, sentCommands } = await mountEditor(project.root);
  setSelect(editor, 'item-select', 'requirement:offline');
  setInput(editor, 'amend-text', BEHAVIORAL_TEXT);
  setInput(editor, 'amend-authority', '');
  await settled(editor);
  assert.equal(byTestid(editor, 'amend-accept-button').disabled, true, 'acceptance stays locked without authority');
  byTestid(editor, 'amend-preview-button').click();
  await settled(editor);
  assert.equal(byTestid(editor, 'editor-status').dataset.state, 'refused');
  assert.equal(byTestid(editor, 'editor-status').textContent.includes('AUTHORITY_REQUIRED'), true);
  assert.equal(sentCommands.filter(command => command.operation === 'amend_baseline').length, 0,
    'the view refused locally and sent nothing');
  const before = fs.readFileSync(project.planPath, 'utf8');
  const baselineBefore = stateOf(project.root).baseline_revision;
  const mapProbe = invoke(project.root, 'command', commandOf(project.root, 'map:refusal-anchor', 'source.map', { source_id: 'source:plan' }));
  const anchor = mapProbe.json.result.anchors.find(entry => (entry.linked_item_ids ?? []).includes('requirement:offline'));
  assert.ok(anchor, 'the criterion has a section anchor');
  const refusal = run(project.root, 'cmd:no-authority-amend', 'amend_baseline', {
    authority: '',
    source: { source_id: 'source:plan', expected_sha256: stateOf(project.root).sources.find(source => source.id === 'source:plan').accepted_sha256,
      expected_source_revision: 1 },
    edits: [{ kind: 'set_task_text', anchor_id: anchor.anchor_id, item: 0, text: BEHAVIORAL_TEXT }],
    items: [{ id: 'requirement:offline', kind: 'requirement', state: 'accepted',
      source: { source_id: 'source:plan', sha256: mapProbe.json.result.sha256, anchor_id: 'heading:Requirement — Offline operation' } }],
    plan_updates: [] });
  assert.notEqual(refusal.status, 0, 'the route refuses an authority-less acceptance');
  assert.equal(stateOf(project.root).baseline_revision, baselineBefore, 'the refused acceptance left the baseline untouched');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), before);
});

test('carried-forward plan references move inside the same acceptance transaction', async () => {
  const project = setupProject('baseline-carry');
  const { editor, sentCommands } = await mountEditor(project.root);
  setSelect(editor, 'item-select', 'requirement:offline');
  setInput(editor, 'amend-text', BEHAVIORAL_TEXT);
  setInput(editor, 'amend-authority', 'user:instruction-carry');
  byTestid(editor, 'amend-preview-button').click();
  await settled(editor);
  const carry = editor.element.querySelector('[data-testid="amend-carry"] button[data-plan-id="plan:delivery"]');
  assert.equal(carry.getAttribute('aria-pressed'), 'false');
  carry.click();
  await settled(editor);
  byTestid(editor, 'amend-accept-button').click();
  await settled(editor);
  assert.equal(byTestid(editor, 'editor-status').dataset.state, 'saved');
  const payload = sentCommands.find(command => command.operation === 'amend_baseline').payload;
  assert.deepEqual(payload.plan_updates, [{ plan_id: 'plan:delivery',
    baseline_refs: [{ item_id: 'requirement:offline', item_revision: 2 }] }]);
  const invalidations = byTestid(editor, 'amend-invalidations').textContent;
  assert.equal(invalidations.includes('plan:delivery · considered 1 · carried_forward: true'), true);
  assert.equal(invalidations.includes('plan:history · considered 1 · carried_forward: false'), true);
  const stored = stateOf(project.root);
  assert.deepEqual(stored.plans.find(plan => plan.id === 'plan:delivery').baseline_refs,
    [{ item_id: 'requirement:offline', item_revision: 2 }]);
  assert.deepEqual(stored.plans.find(plan => plan.id === 'plan:history').baseline_refs,
    [{ item_id: 'requirement:offline', item_revision: 1 }], 'the historical plan keeps the revisions it considered');
});

test('polling update preserves the selected source, plan, mode, anchor and draft text', async () => {
  const project = setupProject('polling-context');
  const { editor } = await mountEditor(project.root);
  setSelect(editor, 'source-select', 'source:history');
  await settled(editor);
  setSelect(editor, 'plan-select', 'plan:history');
  setSelect(editor, 'anchor-select', anchorOptionValue(editor, 'Scope'));
  setInput(editor, 'edit-kind', 'set_task_text');
  setInput(editor, 'edit-text', 'Delivered long ago, verified twice');
  setInput(editor, 'edit-authority', 'user:ui-instruction');
  editor.setMode('source');
  await settled(editor);
  run(project.root, 'cmd:poll-bump', 'artifact.register',
    { id: 'artifact:poll', type: 'design_note', producer: 'external', path: '.omo/plans/delivery.md', sha256: sha256(PLAN) });
  editor.update(invoke(project.root, 'read').json);
  await settled(editor);
  const state = editor.getState();
  assert.equal(state.sourceId, 'source:history');
  assert.equal(state.planId, 'plan:history');
  assert.equal(state.mode, 'source');
  assert.equal(byTestid(editor, 'edit-text').value, 'Delivered long ago, verified twice');
  assert.equal(byTestid(editor, 'edit-authority').value, 'user:ui-instruction');
  assert.equal(allTestid(editor, 'anchor-task')[0].textContent.includes('Delivered long ago'), true, 'the anchor task listing survived the poll');
});

test('polling update keeps focus inside the field being edited and refreshes displayed facts', async () => {
  const project = setupProject('polling-focus');
  const { editor } = await mountEditor(project.root);
  const text = byTestid(editor, 'edit-text');
  text.focus();
  setInput(editor, 'edit-text', 'Work without a network and tolerate polling');
  const revisionBefore = byTestid(editor, 'edit-expected').textContent;
  run(project.root, 'cmd:poll-bump-2', 'artifact.register',
    { id: 'artifact:poll-2', type: 'design_note', producer: 'external', path: '.omo/plans/delivery.md', sha256: sha256(PLAN) });
  editor.update(invoke(project.root, 'read').json);
  await settled(editor);
  assert.equal(document.activeElement, text, 'focus is not stolen by a polling refresh');
  assert.equal(text.value, 'Work without a network and tolerate polling');
  assert.notEqual(byTestid(editor, 'edit-expected').textContent, revisionBefore, 'displayed revisions refresh from the new snapshot');
});

test('narrow mode renders the equivalent hierarchical list with full labels', async () => {
  const project = setupProject('narrow-list');
  const { editor } = await mountEditor(project.root);
  editor.setNarrow(true);
  const rows = allTestid(editor, 'editor-row');
  assert.ok(rows.length >= 4, 'sources, plans and criteria become list rows');
  const planRow = [...rows].find(row => row.dataset.nodeId === 'plan:delivery');
  assert.equal(planRow.textContent.includes('Delivery plan'), true, 'full labels are preserved, not miniature graph text');
  const itemRow = [...rows].find(row => row.dataset.nodeId === 'requirement:offline');
  assert.equal(itemRow.textContent.includes('Work without a network'), true, 'criteria rows show their original text');
});

test('keyboard traversal moves focus and Enter selects in the narrow list', async () => {
  const project = setupProject('narrow-keyboard');
  const { editor } = await mountEditor(project.root);
  editor.setNarrow(true);
  const rows = [...allTestid(editor, 'editor-row')];
  rows[0].focus();
  const first = document.activeElement;
  first.dispatchEvent({ type: 'keydown', key: 'ArrowDown', bubbles: true, cancelable: true });
  const second = document.activeElement;
  assert.notEqual(second, first, 'ArrowDown moved focus to the next row');
  second.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true, cancelable: true });
  await settled(editor);
  const state = editor.getState();
  assert.equal(state.mode === 'structured' || state.mode === 'baseline', true, 'Enter opened the focused row');
  assert.equal(second.dataset.nodeId === 'plan:delivery' || second.dataset.nodeId === 'source:history'
    || second.dataset.nodeId.startsWith('requirement:') || state.sourceId === second.dataset.nodeId, true,
    'the selection follows the focused row');
});

test('Enter on the task text input runs the preview flow without any pointer interaction', async () => {
  const project = setupProject('keyboard-edit');
  const { editor } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  const text = byTestid(editor, 'edit-text');
  text.focus();
  text.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true, cancelable: true });
  await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(byTestid(editor, 'edit-patch').textContent.includes(BEHAVIORAL_TEXT), true);
});

test('command results map onto the typed state vocabulary', () => {
  assert.equal(commandResultState({ receipt: { status: 'saved' } }), 'saved');
  assert.equal(commandResultState({ receipt: { status: 'conflict', reason: 'REVISION_CONFLICT' } }), 'conflict');
  assert.equal(commandResultState({ result: { status: 'valid' } }), 'valid');
  assert.equal(commandResultState({ result: { status: 'ok' } }), 'valid');
  assert.equal(commandResultState({ result: { status: 'invalid', reason: 'SOURCE_CHANGED' } }), 'invalid');
  assert.equal(commandResultState({ result: { status: 'conflict' } }), 'conflict');
  assert.deepEqual([...EDITOR_MODES], ['rendered', 'structured', 'source']);
});

// ---- T15 redesign: native chrome, docks, dirty state, close guard, validation ----

test('the surface switch is a T11 segmented control in the toolbar and digits 1-3 switch surfaces', async () => {
  const project = setupProject('segmented-modes');
  const { editor } = await mountEditor(project.root);
  const toolbar = byTestid(editor, 'editor-toolbar');
  const group = toolbar.querySelector('[data-native-segmented]');
  assert.ok(group, 'the mode switch renders as a segmented control (NF-1)');
  assert.equal(group.getAttribute('role'), 'group');
  assert.equal(group.getAttribute('aria-label'), 'Editor surface');
  const segments = [...group.querySelectorAll('button')];
  assert.deepEqual(segments.map(control => control.dataset.segment), ['rendered', 'structured', 'source']);
  assert.equal(segments[0].getAttribute('aria-pressed'), 'true');
  segments[2].click();
  assert.equal(editor.getState().mode, 'source');
  assert.equal(byTestid(editor, 'editor-source').hidden, false);
  assert.equal(segments[2].getAttribute('aria-pressed'), 'true', 'the segmented control reflects the current surface');
  editor.element.dispatchEvent({ type: 'keydown', key: '1', bubbles: true, cancelable: true });
  assert.equal(editor.getState().mode, 'rendered', 'keyboard digit shortcuts still switch surfaces');
});

test('the rendered surface reads through the document reading layout with one h1 and ordered headings', async () => {
  const project = setupProject('reading-hierarchy');
  const { editor } = await mountEditor(project.root);
  const rendered = byTestid(editor, 'editor-rendered');
  assert.ok(rendered.querySelector('.document-outline-desktop'), 'the reading outline is present');
  const headings = [...rendered.querySelectorAll('h1, h2, h3, h4, h5, h6')];
  assert.equal(rendered.querySelectorAll('h1').length, 1, 'exactly one h1: the document title (TY-1)');
  let previous = null;
  for (const heading of headings) {
    const level = Number(heading.tagName.slice(1));
    if (previous != null) assert.ok(level - previous <= 1, `headings never skip a level (TY-2): ${heading.tagName} after h${previous}`);
    previous = level;
  }
  assert.equal(rendered.querySelector('.markdown-document').textContent.includes('Delivery plan'), true);
});

test('the staged edit renders a split view and a paired diff table from the route patch', async () => {
  const project = setupProject('split-diff');
  const { editor } = await mountEditor(project.root);
  editor.setMode('source');
  await settled(editor);
  assert.equal(byTestid(editor, 'edit-split-original').textContent.includes('Work without a network'), true,
    'the registered original shows verbatim');
  assert.equal(byTestid(editor, 'edit-split-edited').textContent.includes(BEHAVIORAL_TEXT), false,
    'before a preview the staged side never guesses content');
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  const edited = byTestid(editor, 'edit-split-edited');
  assert.equal(edited.textContent.includes(BEHAVIORAL_TEXT), true, 'the staged side shows the edited text');
  assert.equal(edited.textContent.includes('- [ ] Work without a network\n'), false, 'the addressed line was replaced');
  const originalSide = byTestid(editor, 'edit-split-original');
  assert.equal(originalSide.textContent.includes('Work without a network'), true, 'the original side stays the capture');
  const diff = byTestid(editor, 'edit-diff');
  assert.equal(diff.querySelectorAll('th').length >= 2, true, 'the diff table carries the two column headers');
  const removed = diff.querySelector('.editor-diff-line[data-change="removed"]');
  const added = diff.querySelector('.editor-diff-line[data-change="added"]');
  // Diff rows carry the whole document line — checklist syntax included, never
  // a stripped guess of what the route changed.
  assert.equal(removed?.textContent, '- [ ] Work without a network');
  assert.equal(added?.textContent, `- [ ] ${BEHAVIORAL_TEXT}`);
  const fenced = 'fake checklist item inside the fence';
  assert.equal(originalSide.textContent.includes(fenced), true);
  assert.equal(edited.textContent.includes(fenced), true, 'fenced bytes stay identical through the reconstruction');
});

test('unified patch parsing, reconstruction and diff pairing are pure', () => {
  const original = '# Title\n\n- [ ] old text\n\nclosing\n';
  const patch = '--- a/plan.md\n+++ b/plan.md\n@@ -1,5 +1,5 @@\n # Title\n \n-- [ ] old text\n+- [ ] new text\n \n closing\n';
  assert.deepEqual(parseUnifiedPatch(patch).map(row => row.kind),
    ['context', 'context', 'remove', 'add', 'context', 'context']);
  assert.equal(applyUnifiedPatch(original, patch), '# Title\n\n- [ ] new text\n\nclosing\n');
  assert.deepEqual(diffRows(patch).map(row => row.change), ['context', 'context', 'changed', 'context', 'context']);
  assert.deepEqual(diffRows(patch)[2], { original: '- [ ] old text', edited: '- [ ] new text', change: 'changed' });
  assert.equal(applyUnifiedPatch(original, '@@ -99,2 +1,2 @@\n-nonsense\n+text\n'), null,
    'an unmappable hunk reconstructs nothing rather than guessing');
});

test('drafts mark the editor and its hosting tab dirty; applying clears the dot', async () => {
  const project = setupProject('dirty-tab');
  const { editor } = await mountEditor(project.root);
  const { createTabs } = await import('../ui/components.mjs');
  const workspace = createTabs({ tabs: [{ id: 'overview', title: 'Overview', pinned: true, content: document.createElement('div') }] });
  document.body.append(workspace.element);
  workspace.openTab({ id: 'editor', title: 'Editors', content: editor.element });
  await settled(editor);
  const tab = workspace.tablist.querySelector('.lb-tab[data-tab-id="editor"]');
  const dot = tab.querySelector('[data-testid="tab-dirty"]');
  assert.ok(dot, 'the hosting tab carries the dirty dot node');
  assert.equal(dot.hidden, true, 'a clean editor shows no dot');
  assert.equal(editor.getState().dirty, false);
  setInput(editor, 'edit-text', 'a drafted edit');
  await settle();
  assert.equal(editor.getState().dirty, true);
  assert.equal(dot.hidden, false, 'drafting text lights the tab dot');
  assert.equal(tab.dataset.dirty, 'true');
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  assert.equal(editor.getState().dirty, true, 'a pending preview keeps the tab dirty');
  byTestid(editor, 'edit-apply-button').click();
  await settled(editor);
  assert.equal(editor.getState().dirty, false, 'a saved apply spends the drafts');
  assert.equal(dot.hidden, true);
  workspace.element.remove();
});

test('closing the dirty tab opens the native guard; keep editing cancels, discard clears and proceeds', async () => {
  const project = setupProject('close-guard');
  const { editor } = await mountEditor(project.root);
  // A minimal shell-tab host: panel labelled by its tab, tab inside a tablist.
  const tablist = document.createElement('div');
  tablist.setAttribute('role', 'tablist');
  const tab = document.createElement('div');
  tab.className = 'lb-tab';
  tab.id = 'guard-tab';
  tab.setAttribute('role', 'tab');
  const label = document.createElement('span');
  label.className = 'lb-tab-label';
  label.textContent = 'Editors';
  const close = document.createElement('button');
  close.className = 'lb-tab-close';
  close.setAttribute('aria-label', 'Close Editors');
  close.textContent = '×';
  tab.append(label, close);
  tablist.append(tab);
  const panel = document.createElement('section');
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', 'guard-tab');
  panel.append(editor.element);
  document.body.append(tablist, panel);
  await settled(editor);
  setInput(editor, 'edit-text', 'unsaved work in progress');
  await settle();
  assert.equal(editor.getState().dirty, true);
  // Delete-path intent while dirty: intercepted, dialog open, tab intact.
  tab.dispatchEvent({ type: 'keydown', key: 'Delete', bubbles: true, cancelable: true });
  const guard = byTestid(editor, 'editor-close-guard');
  assert.equal(guard.hidden, false, 'the close guard dialog opens');
  assert.equal(guard.textContent.includes('a composed source edit'), true, 'the guard names the pending change class');
  byTestid(editor, 'editor-close-guard-cancel').click();
  await settle();
  assert.equal(guard.hidden, true, 'keep editing closes the guard');
  assert.equal(editor.getState().dirty, true, 'cancel keeps the drafts (cancel_resume)');
  assert.equal(byTestid(editor, 'edit-text').value, 'unsaved work in progress');
  // Click-path intent while dirty: also intercepted.
  tab.dispatchEvent({ type: 'click', bubbles: true, cancelable: true });
  assert.equal(guard.hidden, false, 'the close click is guarded too');
  byTestid(editor, 'editor-close-guard-confirm').click();
  await settle();
  assert.equal(guard.hidden, true);
  assert.equal(editor.getState().dirty, false, 'discard spends the drafts locally');
  assert.equal(byTestid(editor, 'edit-text').value, '');
  // After discard the same close intent passes through un-guarded.
  let reached = false;
  close.addEventListener('click', () => { reached = true; });
  close.dispatchEvent({ type: 'click', bubbles: true, cancelable: true });
  assert.equal(reached, true, 'a clean editor never blocks tab close');
  tablist.remove(); panel.remove();
});

test('the editor header carries an in-surface dirty chip that follows the drafts (T20)', async () => {
  const project = setupProject('dirty-chip');
  const { editor } = await mountEditor(project.root);
  const chip = byTestid(editor, 'editor-dirty-chip');
  assert.ok(chip, 'the editor page header carries the dirty chip');
  assert.equal(chip.hidden, true, 'a clean editor shows no chip');
  assert.equal(chip.getAttribute('aria-label'), 'Unsaved changes');
  setInput(editor, 'edit-text', 'a drafted edit');
  await settle();
  assert.equal(chip.hidden, false, 'drafting lights the in-surface chip');
  assert.equal(chip.textContent.includes('Unsaved changes'), true);
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  assert.equal(chip.hidden, false, 'a pending preview keeps the chip lit');
  byTestid(editor, 'edit-apply-button').click();
  await settled(editor);
  assert.equal(chip.hidden, true, 'a saved apply spends the drafts and the chip');
});

test('confirmLeave guards surface replacement: clean resolves true, keep preserves drafts, discard clears (T20)', async () => {
  const project = setupProject('leave-guard');
  const { editor } = await mountEditor(project.root);
  // Clean editor: the guard resolves immediately, nothing defers.
  assert.equal(editor.needsLeaveGuard(), false);
  assert.equal(await editor.confirmLeave(), true);
  assert.equal(byTestid(editor, 'editor-leave-guard').hidden, true, 'a clean editor never opens the leave dialog');

  setInput(editor, 'edit-text', 'unsaved work in progress');
  await settle();
  assert.equal(editor.needsLeaveGuard(), true, 'the shell can ask synchronously whether a guard is needed');
  const first = editor.confirmLeave();
  const dialog = byTestid(editor, 'editor-leave-guard');
  assert.equal(dialog.hidden, false, 'leaving a dirty editor opens the FO-3 confirm');
  assert.equal(dialog.textContent.includes('a composed source edit'), true, 'the guard names the pending change class');
  byTestid(editor, 'editor-leave-guard-cancel').click();
  assert.equal(await first, false, 'Keep editing resolves false');
  assert.equal(dialog.hidden, true, 'keep editing closes the guard');
  assert.equal(editor.getState().dirty, true, 'keep editing preserves every draft (cancel_resume)');
  assert.equal(byTestid(editor, 'edit-text').value, 'unsaved work in progress');

  const second = editor.confirmLeave();
  assert.equal(dialog.hidden, false, 'the guard asks again on the next leave attempt');
  byTestid(editor, 'editor-leave-guard-confirm').click();
  assert.equal(await second, true, 'Discard resolves true for the navigation');
  assert.equal(editor.getState().dirty, false, 'discard spends the drafts locally');
  assert.equal(byTestid(editor, 'edit-text').value, '');
  assert.equal(await editor.confirmLeave(), true, 'a clean editor resolves immediately again');
});

test('baseline comparison and amendment impact open as dock panels from toolbar actions and Escape closes them', async () => {
  const project = setupProject('docks');
  const detach = (await import('../ui/components.mjs')).installFocusSystem({ root: document });
  try {
    const { editor } = await mountEditor(project.root);
    const baselineDock = byTestid(editor, 'baseline-dock');
    const impactDock = byTestid(editor, 'impact-dock');
    assert.equal(baselineDock.hidden, true, 'docks start closed');
    const baselineTrigger = byTestid(editor, 'baseline-dock-trigger');
    baselineTrigger.click();
    assert.equal(baselineDock.hidden, false, 'the toolbar action opens the comparison dock');
    assert.equal(baselineTrigger.getAttribute('aria-pressed'), 'true');
    assert.equal(byTestid(editor, 'baseline-comparison').textContent.includes('Recorded in the baseline'), true,
      'the comparison table opposes the record and the original');
    byTestid(editor, 'impact-dock-trigger').click();
    assert.equal(impactDock.hidden, false, 'the impact dock opens independently');
    assert.equal(impactDock.contains(byTestid(editor, 'amend-text')), true, 'the amendment composer lives in the impact dock');
    assert.equal(baselineDock.contains(byTestid(editor, 'item-select')), true, 'the comparison owns the item selector');
    document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(impactDock.hidden, true, 'Escape closes the topmost dock through the T11 overlay stack');
    assert.equal(byTestid(editor, 'impact-dock-trigger').getAttribute('aria-pressed'), 'false');
    document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(baselineDock.hidden, true);
  } finally {
    detach.detach();
  }
});

test('validation errors render inline next to their field with the required wiring', async () => {
  const project = setupProject('inline-validation');
  const { editor, sentCommands } = await mountEditor(project.root);
  setSelect(editor, 'edit-kind', 'set_task_text');
  setInput(editor, 'edit-task-index', 'x');
  setInput(editor, 'edit-text', 'an edit without its authority');
  setInput(editor, 'edit-authority', '');
  await settled(editor);
  byTestid(editor, 'edit-preview-button').click();
  await settled(editor);
  const authorityField = closestField(byTestid(editor, 'edit-authority'));
  const authorityError = authorityField.querySelector('[data-testid="field-error"]');
  assert.ok(authorityError, 'the authority field carries an inline error (FO-2)');
  assert.equal(authorityError.textContent.includes('Authority reference is required'), true);
  assert.equal(authorityField.getAttribute('data-invalid'), 'true');
  assert.equal(byTestid(editor, 'edit-authority').getAttribute('aria-invalid'), 'true');
  assert.ok(byTestid(editor, 'edit-authority').getAttribute('aria-describedby').includes(authorityError.id));
  const indexField = closestField(byTestid(editor, 'edit-task-index'));
  assert.equal(indexField.querySelector('[data-testid="field-error"]').textContent.includes('whole number'), true,
    'the index error names the field problem');
  assert.equal(sentCommands.filter(command => command.operation !== 'source.map').length, 0, 'nothing was sent');
  // Typing clears the stale error; a valid preview composes.
  setInput(editor, 'edit-task-index', '0');
  await settle();
  assert.equal(indexField.querySelector('[data-testid="field-error"]'), null, 'the error clears on input');
});

test('polling update keeps the tab dirty marker alive with the drafts (stale_state)', async () => {
  const project = setupProject('polling-dirty');
  const { editor } = await mountEditor(project.root);
  setInput(editor, 'edit-text', 'draft surviving a poll');
  setInput(editor, 'edit-authority', 'user:ui-instruction');
  await settle();
  assert.equal(editor.getState().dirty, true);
  run(project.root, 'cmd:poll-dirty', 'artifact.register',
    { id: 'artifact:poll-dirty', type: 'design_note', producer: 'external', path: '.omo/plans/delivery.md', sha256: sha256(PLAN) });
  editor.update(invoke(project.root, 'read').json);
  await settled(editor);
  const state = editor.getState();
  assert.equal(state.dirty, true, 'the dirty flag survives the poll with the drafts');
  assert.equal(byTestid(editor, 'edit-text').value, 'draft surviving a poll');
  assert.equal(byTestid(editor, 'edit-authority').value, 'user:ui-instruction');
  assert.equal(editor.element.dataset.dirty, 'true');
});

test('the compose form labels every field programmatically and hides irrelevant value fields per kind', async () => {
  const project = setupProject('form-labels');
  const { editor } = await mountEditor(project.root);
  const fields = [...editor.element.querySelectorAll('.editor-pane[data-mode="source"] .lb-field')];
  assert.ok(fields.length >= 8, 'the compose form renders its fields through formField');
  for (const field of fields) {
    const control = field.querySelector('input, select, textarea');
    assert.ok(control, 'every field wraps a platform control (FO-4)');
    assert.ok(field.querySelector('.lb-field-label'), `the field for ${control.dataset.testid ?? control.name} carries a label (FO-1)`);
  }
  assert.equal(byTestid(editor, 'edit-authority').required, true, 'authority is marked required');
  setSelect(editor, 'edit-kind', 'rename_heading');
  await settle();
  assert.equal(closestField(byTestid(editor, 'edit-text')).hidden, true, 'irrelevant value fields recede');
  assert.equal(closestField(byTestid(editor, 'edit-title')).hidden, false);
});

test('editor CSS holds the token discipline: type, spacing, radius, color, motion, numerals', () => {
  const css = fs.readFileSync(new URL('../ui/editor.css', import.meta.url), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(rule => rule.slice(rule.indexOf('{') + 1)).join('\n');
  // TY-3 / TY-7: every font-size and font-weight resolves to a type/weight token.
  for (const match of rules.matchAll(/font-size:\s*([^;]+);/g)) assert.match(match[1], /^var\(--type-/, `font-size ${match[1]}`);
  for (const match of rules.matchAll(/font-weight:\s*([^;]+);/g)) assert.match(match[1], /^var\(--weight-/, `font-weight ${match[1]}`);
  // SP-1: no raw spacing literals survive except the zero resets.
  for (const match of rules.matchAll(/(?:^|;)\s*(?:padding|margin|gap|row-gap|column-gap)[^:]*:\s*([^;]+);/g)) {
    assert.match(match[1], /^(0|calc\(|min\(|var\(--(?:space|density|control|measure|inspector|card-min|icon|lb-card-pad))/, `spacing ${match[1]}`);
  }
  // SP-4 / CL-1 / NF-4: radii and colors resolve to tokens; the only font stack is --mono.
  for (const match of rules.matchAll(/border-radius:\s*([^;]+);/g)) assert.match(match[1], /^var\(--radius-/, `radius ${match[1]}`);
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/.test(rules), false, 'no color literals (CL-1)');
  for (const match of rules.matchAll(/font-family:\s*([^;]+);/g)) assert.equal(match[1].trim(), 'var(--mono)', 'mono for identifiers/code only (NF-4)');
  assert.equal(css.includes('--product-accent'), false, 'the editors chrome consumes no product accent (CL-5)');
  // TY-4: revisions, counts and digest fragments render with the numeric variant.
  assert.match(css, /\.editor-facts dd, \.editor-patch, \.editor-diff-line[^}]*font-variant-numeric:\s*var\(--numeric\)/s);
  // MO-1..3: no animation of its own; motion collapses under reduced motion.
  assert.equal(/@keyframes|animation:|infinite/.test(rules), false, 'no decorative or looping motion (MO-2)');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^@]*transition: none/s);
});

test('markdown parsing and invalidation prediction are pure and match the editing grammar', () => {
  const view = parseMarkdownView(PLAN);
  const headings = view.blocks.filter(block => block.kind === 'heading').map(block => block.title);
  assert.deepEqual(headings, ['Delivery plan', 'Requirement — Offline operation', 'Unassigned — Telemetry opt-in', 'Tasks']);
  assert.equal(view.blocks.filter(block => block.kind === 'fence').length, 1, 'fenced examples are recognized, not parsed as tasks');
  assert.equal(sectionTasks(PLAN, 'Requirement — Offline operation').length, 1);
  assert.equal(sectionTasks(PLAN, null).length, 3, 'a document anchor addresses every real task, never a fenced one');
  const snapshot = { plans: [
    { id: 'plan:a', baseline_refs: [{ item_id: 'requirement:offline', item_revision: 1 }] },
    { id: 'plan:b', baseline_refs: [{ item_id: 'requirement:offline', item_revision: 2 }] },
    { id: 'plan:c', baseline_refs: [] }] };
  assert.deepEqual(predictedInvalidations(snapshot, 'requirement:offline', 2), [{
    item_id: 'requirement:offline', from_revision: 1, to_revision: 2,
    reason: 'BEHAVIORAL_REQUIREMENT_CHANGE',
    affected: [{ plan_id: 'plan:a', considered_revision: 1, carried_forward: false }] }]);
  assert.deepEqual(predictedInvalidations(snapshot, 'requirement:offline', 1), [],
    'no reference moves when the revision does not advance');
});

function selectedTask(root, planId = 'plan:delivery', text = 'Unrelated task') {
  const snapshot = invoke(root, 'read').json;
  const plan = snapshot.plans.find(entry => entry.id === planId);
  const task = parseMarkdownView(plan.text).blocks.find(entry => entry.kind === 'task' && entry.text === text);
  return { plan, row: { ...task, projectRevision: snapshot.revision,
    sourceRevision: snapshot.sources.find(entry => entry.id === plan.source.source_id).revision } };
}

for (const anchored of [false, true]) test(`checklist prefill targets exact ${anchored ? 'heading' : 'document'} source row and writes only after explicit preview and apply`, async () => {
  const content = PLAN.replace('Unrelated task', 'Work without a network');
  const project = setupProject(`prefill-${anchored}`, content);
  const planId = anchored ? 'plan:tasks' : 'plan:delivery';
  if (anchored) {
    const result = run(project.root, 'cmd:tasks-plan', 'register_plan', { id: planId,
      source: { source_id: 'source:plan', sha256: sha256(content), anchor_id: 'heading:Tasks' },
      declared_lifecycle: 'planned', baseline_refs: [] });
    assert.equal(result.json.receipt.status, 'saved');
  }
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedTask(project.root, planId, 'Work without a network');
  // For the document plan, select the second identical task by its actual line offset.
  if (!anchored) selection.row.line = content.split('\n').findIndex(line => line === '## Tasks') + 2;
  assert.equal(await editor.prefillPlanTask(selection.plan, selection.row), true);
  assert.equal(editor.getState().mode, 'source');
  assert.equal(byTestid(editor, 'anchor-select').value, anchorOptionValue(editor, 'Tasks'));
  assert.equal(byTestid(editor, 'edit-task-index').value, '0');
  assert.equal(byTestid(editor, 'edit-state').value, 'checked');
  assert.equal(document.activeElement, byTestid(editor, 'edit-authority'));
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), content);
  assert.equal(sentCommands.some(command => command.operation === 'source.edit.preview' || command.operation === 'source.edit'), false);
  setInput(editor, 'edit-authority', 'user:checklist-test');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), content);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'saved');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), content.replace('## Tasks\n\n- [ ]', '## Tasks\n\n- [x]'));
});

test('checklist prefill refuses a changed source and leaves the structured editor available', async () => {
  const project = setupProject('prefill-stale');
  const selection = selectedTask(project.root);
  fs.appendFileSync(project.planPath, '\nExternal change\n');
  const { editor, sentCommands } = await mountEditor(project.root);
  const before = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(await editor.prefillPlanTask(selection.plan, selection.row), false);
  assert.equal(editor.getState().mode, 'structured');
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(sentCommands.some(command => command.operation.startsWith('source.edit')), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), before);
});

test('checklist prefill refuses duplicate heading anchors', async () => {
  const content = PLAN + '\n## Tasks\n\n- [ ] Duplicate heading task\n';
  const project = setupProject('prefill-ambiguous', content);
  const { editor } = await mountEditor(project.root);
  const selection = selectedTask(project.root);
  assert.equal(await editor.prefillPlanTask(selection.plan, selection.row), false);
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), content);
});

for (const change of ['target', 'state', 'revision']) test(`checklist apply refuses ${change} drift after a valid preview`, async () => {
  const project = setupProject(`prefill-preview-${change}`);
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedTask(project.root);
  assert.equal(await editor.prefillPlanTask(selection.plan, selection.row), true);
  setInput(editor, 'edit-authority', 'user:checklist-test');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  if (change === 'target') setSelect(editor, 'anchor-select', anchorOptionValue(editor, 'Requirement — Offline operation'));
  if (change === 'state') setSelect(editor, 'edit-state', 'unchecked');
  if (change === 'revision') {
    const snapshot = invoke(project.root, 'read').json;
    editor.update({ ...snapshot, revision: snapshot.revision + 1 });
  }
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(sentCommands.some(command => command.operation === 'source.edit'), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
});

for (const mapping of ['digest', 'revision', 'duplicate-id']) test(`checklist prefill refuses ${mapping} mapping mismatch`, async () => {
  const project = setupProject(`prefill-map-${mapping}`);
  const { editor, sentCommands } = await mountEditor(project.root, outcome => {
    if (mapping === 'digest') outcome.result.sha256 = 'f'.repeat(64);
    if (mapping === 'revision') outcome.result.revision -= 1;
    if (mapping === 'duplicate-id') outcome.result.anchors.push({ ...outcome.result.anchors.find(anchor => anchor.title === 'Tasks') });
    return outcome;
  });
  const selection = selectedTask(project.root);
  assert.equal(await editor.prefillPlanTask(selection.plan, selection.row), false);
  assert.equal(editor.getState().mode, 'structured');
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(sentCommands.some(command => command.operation.startsWith('source.edit')), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
});

test('ordinary source editor requires a new preview when an edit changes after preview', async () => {
  const project = setupProject('ordinary-preview-drift');
  const { editor, sentCommands } = await mountEditor(project.root);
  await draftCriterionEdit(editor);
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  setInput(editor, 'edit-text', 'Different unpreviewed text');
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'refused');
  assert.match(editor.getState().status.text, /PREVIEW_STALE/);
  assert.equal(sentCommands.some(command => command.operation === 'source.edit'), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
});

const WIDGET_SPEC = { type: 'note', title: 'Review', text: '<script>inert original</script>' };
const WIDGET_BODY = JSON.stringify(WIDGET_SPEC);
const WIDGET_BLOCK = `\`\`\`plan-widget\n${WIDGET_BODY}\n\`\`\`\n`;
const WIDGET_PLAN = `${PLAN}\n## Earlier widget\n${WIDGET_BLOCK}\n## Widget work\n${WIDGET_BLOCK}\n\`\`\`\`markdown\n${WIDGET_BLOCK}\`\`\`\`\n`;

function recordWidgetEvidence(name, evidence) {
  const directory = process.env.DASHBOARD_WIDGET_EVIDENCE_DIR;
  if (!directory) return;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `${name}.json`), JSON.stringify(evidence, null, 2));
}

function selectedWidget(root, planId = 'plan:delivery') {
  const snapshot = invoke(root, 'read').json;
  const plan = snapshot.plans.find(entry => entry.id === planId);
  const blocks = parsePlanWidgetBlocks(plan.text).filter(block => block.kind === 'code' && block.language === 'plan-widget');
  return { plan, row: { ...blocks.at(-1), projectRevision: snapshot.revision,
    sourceRevision: snapshot.sources.find(entry => entry.id === plan.source.source_id).revision } };
}

for (const anchored of [false, true]) for (const board of [false, true]) test(`add ${board ? 'board' : 'widget'} previews and applies within the selected ${anchored ? 'heading' : 'document'}`, async () => {
  // Given a current accepted plan and its original document.
  const project = setupProject(`widget-insert-${anchored}-${board}`);
  const planId = anchored ? 'plan:section' : 'plan:delivery';
  if (anchored) {
    const result = run(project.root, 'cmd:section-plan', 'register_plan', { id: planId,
      source: { source_id: 'source:plan', sha256: sha256(PLAN), anchor_id: 'heading:Requirement — Offline operation' },
      declared_lifecycle: 'planned', baseline_refs: [] });
    assert.equal(result.json.receipt.status, 'saved');
  }
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root, planId);
  selection.row.kind = 'insert_plan_widget';
  assert.equal(await editor.prefillPlanWidget(selection.plan, selection.row), true);
  assert.equal(document.activeElement, byTestid(editor, 'edit-widget-type'));
  assert.equal(closestField(byTestid(editor, 'edit-kind')).hidden, true);
  assert.equal(closestField(byTestid(editor, 'edit-task-index')).hidden, true);
  const note = JSON.stringify({ type: 'note', title: 'Review', text: '<script>literal</script>' });
  setInput(editor, 'edit-widget-text', note);
  setSelect(editor, 'edit-widget-type', board ? 'board' : anchored ? 'checklist' : 'table');
  const definition = byTestid(editor, 'edit-widget-text').value;
  setSelect(editor, 'edit-widget-type', 'note');
  assert.equal(byTestid(editor, 'edit-widget-text').value, note);
  setSelect(editor, 'edit-widget-type', board ? 'board' : anchored ? 'checklist' : 'table');
  setInput(editor, 'edit-authority', 'user:add-widget');
  // When previewing then explicitly applying the composed widget.
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
  const preview = sentCommands.find(command => command.operation === 'source.edit.preview');
  const anchorId = anchored ? anchorOptionValue(editor, 'Requirement — Offline operation') : 'document';
  assert.deepEqual(preview.payload.edits, [{ kind: 'insert_plan_widget', anchor_id: anchorId, text: definition }]);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  // Then the original survives, with exactly one widget inside the selected scope.
  assert.equal(editor.getState().status.state, 'saved');
  const after = fs.readFileSync(project.planPath, 'utf8');
  const widget = `\`\`\`plan-widget\n${definition}\n\`\`\``;
  assert.equal(after.split(widget).length, 2);
  assert.equal(after, anchored ? PLAN.replace('## Unassigned', `${widget}\n\n## Unassigned`) : `${PLAN}\n${widget}\n`);
  recordWidgetEvidence(`insert-${board ? 'board-' : ''}${anchored ? 'heading' : 'document'}`, { before: PLAN, after,
    commands: sentCommands, editor: editor.getState() });
});

test('evidence widget saves only labels and IDs and opens only registered evidence scoped to the plan', async () => {
  const project = setupProject('widget-evidence');
  write(project.root, 'reports/delivery.log', 'Access survey');
  const prepared = await prepareArtifactRegistration(project.root, {
    project_id: PROJECT_ID, command_id: 'cmd:delivery', expected_revision: stateOf(project.root).revision,
    path: 'reports/delivery.log', producer: 'test', plan_id: 'plan:delivery',
  });
  const id = 'artifact:reports/delivery.log';
  assert.equal(prepared.artifact.id, id);
  const invalid = run(project.root, 'cmd:unknown', 'artifact.register', { ...prepared.command.payload, plan_id: 'plan:missing' });
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stderr, 'UNKNOWN_PLAN\n');
  const registered = invoke(project.root, 'command', prepared.command);
  assert.equal(registered.json?.receipt.status, 'saved', registered.stderr);
  const legacy = run(project.root, 'cmd:unbound', 'artifact.register',
    { id: 'artifact:unbound', path: 'reports/unbound.log', type: 'log', producer: 'test' });
  assert.equal(legacy.json?.receipt.status, 'saved', legacy.stderr);
  const broken = stateOf(project.root);
  broken.artifacts[0].plan_id = 'plan:missing';
  assert.throws(() => assertProjectState(broken), { code: 'UNKNOWN_PLAN' });
  const { editor, sentCommands } = await mountEditor(project.root);
  const { plan, row } = selectedWidget(project.root);
  assert.equal(await editor.prefillPlanWidget(plan, { ...row, kind: 'insert_plan_widget' }), true);
  setSelect(editor, 'edit-widget-type', 'evidence');
  const picker = byTestid(editor, 'widget-form-artifact-0');
  assert.deepEqual(picker.children.map(option => option.value), ['', id]);
  setSelect(editor, 'widget-form-artifact-0', id);
  setInput(editor, 'widget-form-label-0', '<b>Access survey</b>');
  const definition = JSON.parse(byTestid(editor, 'edit-widget-text').value);
  assert.deepEqual(definition, { type: 'evidence', title: 'Evidence',
    items: [{ label: '<b>Access survey</b>', artifact_id: id }] });
  setInput(editor, 'edit-authority', 'user:add-evidence');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  const preview = byTestid(editor, 'edit-widget-preview').querySelector('.plan-widget-evidence');
  assert.match(preview.textContent, /Registered/);
  assert.equal(preview.querySelector('button'), null);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  const after = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(after, PLAN + '\n```plan-widget\n' + JSON.stringify(definition, null, 2) + '\n```\n');
  const snapshot = invoke(project.root, 'read').json;
  const index = await buildArtifactIndex(project.root, { snapshot });
  assert.deepEqual(index.entries.find(entry => entry.registered?.id === id).applicability.plan_ids, [plan.id]);
  const opened = [];
  const view = createPlansView(snapshot, { adapter: {}, onOpenEvidence: path => opened.push(path) });
  await view.open(plan.id);
  const widget = () => view.element.querySelector('.plan-widget-evidence');
  assert.equal(widget().querySelector('strong').textContent, '<b>Access survey</b>');
  assert.equal(widget().querySelector('b'), null);
  assert.deepEqual(opened, []);
  const inspect = widget().querySelector('button');
  inspect.click();
  assert.deepEqual(opened, ['reports/delivery.log']);
  const foreign = { ...snapshot.artifacts.find(artifact => artifact.id === id), plan_id: 'plan:history', path: 'reports/shared.log' };
  view.update({ ...snapshot, artifacts: [foreign] });
  assert.match(widget().textContent, /Unavailable in this plan/);
  assert.equal(widget().querySelector('button'), null);
  inspect.click();
  assert.deepEqual(opened, ['reports/delivery.log']);
  view.update({ ...snapshot, artifacts: [foreign], observations: [{ subject: { kind: 'plan', id: plan.id }, artifact_ids: [id] }] });
  widget().querySelector('button').click();
  assert.deepEqual(opened, ['reports/delivery.log', 'reports/shared.log']);
  view.update({ ...snapshot, artifacts: [] });
  assert.equal(widget().querySelector('button'), null);
  recordWidgetEvidence('insert-evidence', { before: PLAN, after, registration: prepared.command,
    invalidPlan: invalid.stderr.trim(), artifacts: snapshot.artifacts, commands: sentCommands, opened });
});

test('workflow starter previews the edited stages and applies only the authored widget', async () => {
  const project = setupProject('widget-workflow');
  const { editor, sentCommands } = await mountEditor(project.root);
  const { plan, row } = selectedWidget(project.root);
  assert.equal(await editor.prefillPlanWidget(plan, { ...row, kind: 'insert_plan_widget' }), true);
  setSelect(editor, 'edit-widget-type', 'workflow');
  setInput(editor, 'widget-form-step-label-0', 'Gather feedback');
  setInput(editor, 'edit-authority', 'user:add-workflow');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  const preview = byTestid(editor, 'edit-widget-preview');
  assert.equal(preview.hidden, false);
  assert.equal(preview.querySelector('.workflow-prerequisite').textContent, 'Gather feedback');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
  const definition = byTestid(editor, 'edit-widget-text').value;
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'saved');
  const after = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(after, `${PLAN}\n\`\`\`plan-widget\n${definition}\n\`\`\`\n`);
  recordWidgetEvidence('insert-workflow', { before: PLAN, after, commands: sentCommands, editor: editor.getState() });
});

for (const change of ['definition', 'revision']) test(`add widget refuses ${change} drift after preview`, async () => {
  // Given a valid insertion preview.
  const project = setupProject(`widget-insert-drift-${change}`);
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root);
  selection.row.kind = 'insert_plan_widget';
  assert.equal(await editor.prefillPlanWidget(selection.plan, selection.row), true);
  setInput(editor, 'edit-authority', 'user:add-widget');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  // When an unpreviewed definition or project revision reaches Apply.
  if (change === 'definition') setInput(editor, 'edit-widget-text', JSON.stringify({ ...WIDGET_SPEC, text: 'Unpreviewed' }));
  else { const snapshot = invoke(project.root, 'read').json; editor.update({ ...snapshot, revision: snapshot.revision + 1 }); }
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  // Then the retained draft cannot write stale content.
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(sentCommands.some(command => command.operation === 'source.edit'), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
  assert.ok(byTestid(editor, 'edit-widget-text').value);
  recordWidgetEvidence(`insert-drift-${change}`, { before: PLAN, after: fs.readFileSync(project.planPath, 'utf8'),
    commands: sentCommands, editor: editor.getState() });
});

for (const anchored of [false, true]) test(`widget prefill edits the exact ${anchored ? 'heading' : 'document'} block only after preview and apply`, async () => {
  // Given duplicate real bodies and a fenced example, select the later real widget.
  const project = setupProject(`widget-prefill-${anchored}`, WIDGET_PLAN);
  const planId = anchored ? 'plan:widget' : 'plan:delivery';
  if (anchored) {
    const result = run(project.root, 'cmd:widget-plan', 'register_plan', { id: planId,
      source: { source_id: 'source:plan', sha256: sha256(WIDGET_PLAN), anchor_id: 'heading:Widget work' },
      declared_lifecycle: 'planned', baseline_refs: [] });
    assert.equal(result.json.receipt.status, 'saved');
  }
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root, planId);
  const mapCount = sentCommands.filter(command => command.operation === 'source.map').length;
  // When opening and submitting the selected definition through the existing route.
  assert.equal(await editor.prefillPlanWidget(selection.plan, selection.row), true);
  assert.equal(sentCommands.filter(command => command.operation === 'source.map').length, mapCount);
  assert.equal(byTestid(editor, 'edit-widget-text').value, WIDGET_BODY);
  assert.equal(closestField(byTestid(editor, 'edit-task-index')).hidden, true);
  assert.equal(document.activeElement, byTestid(editor, 'widget-form-title'));
  const replacement = JSON.stringify({ ...WIDGET_SPEC, text: 'Revised review' }, null, 2);
  setInput(editor, 'edit-widget-text', replacement);
  setInput(editor, 'edit-authority', 'user:widget-test');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), WIDGET_PLAN);
  const preview = sentCommands.find(command => command.operation === 'source.edit.preview');
  assert.deepEqual(preview.payload.edits, [{ kind: 'set_plan_widget', anchor_id: 'document',
    line: WIDGET_PLAN.split('\n').indexOf('## Widget work') + 1, text: replacement }]);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  // Then only the selected body changes; the earlier body and example survive byte-for-byte.
  assert.equal(editor.getState().status.state, 'saved');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), WIDGET_PLAN.replace(`## Widget work\n${WIDGET_BLOCK}`,
    `## Widget work\n\`\`\`plan-widget\n${replacement}\n\`\`\`\n`));
  recordWidgetEvidence(`apply-${anchored ? 'heading' : 'document'}`, { before: WIDGET_PLAN,
    after: fs.readFileSync(project.planPath, 'utf8'), commands: sentCommands, editor: editor.getState() });
});

test('HTML widget creation and form edits require preview and apply through the source authority', async () => {
  const project = setupProject('html-widget-authority');
  let { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root);
  selection.row.kind = 'insert_plan_widget';
  assert.equal(await editor.prefillPlanWidget(selection.plan, selection.row), true);
  setSelect(editor, 'edit-widget-type', 'html');
  const html = '<p>Planned work: 2 of 5</p><progress value="2" max="5"></progress><details><summary>Steps</summary><p>Review</p></details>';
  setInput(editor, 'widget-form-html', html);
  setInput(editor, 'edit-authority', 'user:html-widget-test');
  const definition = byTestid(editor, 'edit-widget-text').value;
  assert.equal(JSON.parse(definition).html, html);
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), PLAN);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'saved');
  const inserted = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(inserted, `${PLAN}\n\`\`\`plan-widget\n${definition}\n\`\`\`\n`);
  const insertCommands = sentCommands;
  ({ editor, sentCommands } = await mountEditor(project.root));
  const target = selectedWidget(project.root);
  assert.equal(await editor.prefillPlanWidget(target.plan, target.row), true);
  assert.equal(byTestid(editor, 'widget-form-html').value, html);
  setInput(editor, 'widget-form-html', '<p>Revised planned work</p>');
  setInput(editor, 'edit-authority', 'user:html-widget-test');
  const replacement = byTestid(editor, 'edit-widget-text').value;
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), inserted);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'saved');
  const after = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(after, inserted.replace(definition, replacement));
  recordWidgetEvidence('html-authority', { before: PLAN, inserted, after,
    insertCommands, editCommands: sentCommands, editor: editor.getState() });
});

test('board status and owner edits require preview and apply, preserving other blocks', async () => {
  const spec = { type: 'board', title: 'Work board', items: [
    { text: 'Build', status: 'in_progress' }, { text: 'Build', status: 'planned' }, { text: 'Publish', status: 'done' },
  ] };
  const body = JSON.stringify(spec);
  const original = WIDGET_PLAN.replaceAll(WIDGET_BODY, body);
  const project = setupProject('board-status-owner', original);
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root, 'plan:delivery');
  let opened;
  const widgets = createPlanWidgets(parsePlanWidgetBlocks(selection.plan.text), { onEditWidget: row => {
    opened = editor.prefillPlanWidget(selection.plan, { ...selection.row, ...row });
  } });
  const board = widgets.querySelectorAll('.plan-work-board').at(-1);
  board.querySelector('[data-action="edit-plan-board-status"]').click();
  assert.equal(await opened, true);
  assert.equal(document.activeElement, byTestid(editor, 'widget-form-item-status-1'));
  assert.equal(document.activeElement.value, 'planned');
  setSelect(editor, 'widget-form-item-status-1', 'blocked');
  setInput(editor, 'widget-form-item-owner-1', 'Ada');
  setInput(editor, 'edit-authority', 'user:board-test');
  const replacement = byTestid(editor, 'edit-widget-text').value;
  assert.deepEqual(JSON.parse(replacement).items,
    [spec.items[0], { text: 'Build', status: 'blocked', owner: 'Ada' }, spec.items[2]]);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), original);
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), original);
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  assert.equal(editor.getState().status.state, 'saved');
  const after = fs.readFileSync(project.planPath, 'utf8');
  assert.equal(after, original.replace(`## Widget work\n\`\`\`plan-widget\n${body}\n`,
    `## Widget work\n\`\`\`plan-widget\n${replacement}\n`));
  recordWidgetEvidence('board-status-owner', { before: original, after, commands: sentCommands, editor: editor.getState() });
});

for (const change of ['definition', 'revision']) test(`widget apply refuses ${change} drift after preview`, async () => {
  // Given a valid preview of a bound widget.
  const project = setupProject(`widget-drift-${change}`, WIDGET_PLAN);
  const { editor, sentCommands } = await mountEditor(project.root);
  const selection = selectedWidget(project.root);
  assert.equal(await editor.prefillPlanWidget(selection.plan, selection.row), true);
  setInput(editor, 'edit-widget-text', JSON.stringify({ ...WIDGET_SPEC, text: 'Reviewed' }));
  setInput(editor, 'edit-authority', 'user:widget-test');
  byTestid(editor, 'edit-preview-button').click(); await settled(editor);
  assert.equal(byTestid(editor, 'edit-preview').dataset.state, 'valid');
  // When the draft or project revision changes before Apply.
  if (change === 'definition') setInput(editor, 'edit-widget-text', JSON.stringify({ ...WIDGET_SPEC, text: 'Unpreviewed' }));
  else { const snapshot = invoke(project.root, 'read').json; editor.update({ ...snapshot, revision: snapshot.revision + 1 }); }
  byTestid(editor, 'edit-apply-button').click(); await settled(editor);
  // Then the route receives no write and the document is unchanged.
  assert.equal(editor.getState().status.state, 'refused');
  assert.equal(sentCommands.some(command => command.operation === 'source.edit'), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), WIDGET_PLAN);
  recordWidgetEvidence(`drift-${change}`, { before: WIDGET_PLAN, after: fs.readFileSync(project.planPath, 'utf8'),
    commands: sentCommands, editor: editor.getState() });
});

for (const change of ['source', 'mapping', 'example', 'unclosed', 'slice']) test(`widget prefill refuses ${change} mismatch`, async () => {
  // Given an accepted selection with an unavailable or unsafe source binding.
  const content = change === 'unclosed' ? `${PLAN}\n\`\`\`plan-widget\n${WIDGET_BODY}\n` : WIDGET_PLAN;
  const project = setupProject(`widget-refuse-${change}`, content);
  const selection = selectedWidget(project.root);
  if (change === 'source') fs.appendFileSync(project.planPath, '\nExternal change\n');
  if (change === 'slice') selection.plan.text += '\n';
  if (change === 'example') selection.row.line = content.split('\n').lastIndexOf('```plan-widget');
  const { editor, sentCommands } = await mountEditor(project.root, outcome => {
    if (change === 'mapping') outcome.result.sha256 = 'f'.repeat(64);
    return outcome;
  });
  const before = fs.readFileSync(project.planPath, 'utf8');
  // When opening the selection.
  const accepted = await editor.prefillPlanWidget(selection.plan, selection.row);
  // Then Structured remains available and no edit command or file write occurs.
  assert.equal(accepted, false);
  assert.equal(editor.getState().mode, 'structured');
  assert.equal(sentCommands.some(command => command.operation.startsWith('source.edit')), false);
  assert.equal(fs.readFileSync(project.planPath, 'utf8'), before);
  recordWidgetEvidence(`refuse-${change}`, { before, after: fs.readFileSync(project.planPath, 'utf8'),
    accepted, commands: sentCommands, editor: editor.getState() });
});

for (const spec of [WIDGET_SPEC,
  { type: 'board', title: 'Work board', items: [{ text: 'Task', status: 'planned', owner: 'Ada' }] },
  { type: 'table', title: 'Table', columns: ['Name'], rows: [['<img src=x>']] },
  { type: 'checklist', title: 'Checklist', items: [{ text: 'Task', checked: false }] },
  { type: 'milestones', title: 'Milestones', items: [{ text: 'Release', date: '2026-12-12' }] }]) {
  test(`plan ${spec.type} widget has a separate edit-definition action`, () => {
    // Given a supported closed widget and an ordinary checklist row.
    const selected = [];
    const body = JSON.stringify(spec);
    const blocks = parsePlanWidgetBlocks(`- [ ] Ordinary task\n\n\`\`\`plan-widget\n${body}\n\`\`\`\n`);
    const rendered = createPlanWidgets(blocks, { onEditWidget: block => selected.push(block), onEditTask: () => {} });
    // When editing the widget definition.
    const controls = rendered.querySelectorAll('[data-action="edit-plan-widget"]');
    assert.equal(controls.length, 1);
    controls[0].click();
    // Then the whole definition and opening line are selected, independently from the ordinary task.
    assert.equal(selected[0].text, body);
    assert.equal(selected[0].line, 2);
    assert.equal(rendered.querySelectorAll('[data-action="edit-plan-task"]').length, 1);
    assert.equal(rendered.querySelectorAll('script,img,iframe').length, 0);
  });
}
