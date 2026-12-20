import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createProject, applyProjectCommand } from '../model.mjs';
import { projectSnapshot } from '../projection.mjs';

const recordedAt = '2026-12-12T12:00:00.000Z';
function fixture() {
  let state = createProject({ projectId: 'project:choices', runtime: 'LazyBuddy', repositoryKey: 'repo:choices', createdAt: recordedAt });
  const capturedSources = ['requirements', 'plan'].map(role => {
    const content = `# ${role}\n\nRecorded content.\n`;
    return { source_id: `source:${role}`, path: `docs/${role}.md`, content,
      sha256: createHash('sha256').update(content).digest('hex') };
  });
  const apply = (operation, payload) => {
    const command = { schema_version: 1, command_id: `command:${state.revision + 1}`,
      project_id: state.project_id, expected_revision: state.revision, operation, payload };
    const result = applyProjectCommand(state, command, { actor: 'user:test', occurredAt: recordedAt, capturedSources });
    assert.equal(result.receipt.status, 'saved');
    state = result.state;
    return command.command_id;
  };
  for (const source of capturedSources) apply('register_source', {
    id: source.source_id, path: source.path, role: source.source_id.slice(7),
  });
  const source = index => ({ source_id: capturedSources[index].source_id, sha256: capturedSources[index].sha256, anchor_id: 'document' });
  const item = chosen => ({ id: 'decision:storage', kind: 'decision', state: 'accepted',
    authority: 'user:approval', source: source(0), ...(chosen === undefined ? {} : { chosen }) });
  const record = chosen => apply('project.change.apply', { change: { operation: 'record_baseline_items', payload: { items: [item(chosen)] } } });
  const plan = revision => apply('register_plan', { id: 'plan:storage', source: source(1), declared_lifecycle: 'planned',
    baseline_refs: [{ item_id: 'decision:storage', item_revision: revision }] });
  const amend = chosen => apply('amend_baseline', { authority: 'user:approval',
    source: { source_id: capturedSources[0].source_id, expected_sha256: capturedSources[0].sha256, expected_source_revision: 1 },
    edits: [], items: [item(chosen)], plan_updates: [] });
  return { get state() { return state; }, record, plan, amend };
}

test('projects the earlier recorded choice for an exact stale revision and bounds its preview', () => {
  const f = fixture();
  const original = 'Local storage. '.repeat(400);
  const commandId = f.record(original);
  f.plan(1);
  f.amend('Cloud storage');
  f.record('Hybrid storage');

  const snapshot = projectSnapshot(f.state);

  assert.deepEqual(snapshot.considered_decision_choices, [{ item_id: 'decision:storage', item_revision: 1,
    chosen: original.slice(0, 4000), recorded_at: recordedAt, command_id: commandId, truncated: true }]);
});

test('omits unavailable history instead of assigning a later choice to an older affected revision', () => {
  const f = fixture();
  f.record('Local storage');
  f.record('Cloud storage');
  f.plan(1);
  f.amend('Hybrid storage');

  const snapshot = projectSnapshot(f.state);

  assert.equal(snapshot.considered_decision_choices, undefined);
});

test('omits history when the earlier revision had no explicitly recorded choice', () => {
  const f = fixture();
  f.record(undefined);
  f.plan(1);
  f.amend('Cloud storage');

  const snapshot = projectSnapshot(f.state);

  assert.equal(snapshot.considered_decision_choices, undefined);
});

test('does not carry an explicitly removed choice into a later revision', () => {
  const f = fixture();
  f.record('Local storage');
  f.record(undefined);
  f.plan(2);
  f.amend('Cloud storage');

  const snapshot = projectSnapshot(f.state);

  assert.equal(snapshot.considered_decision_choices, undefined);
});

test('activity projects only the choice recorded by each exact accepted change', () => {
  const f = fixture();
  f.record('Local storage');
  f.plan(1);
  const longChoice = 'Cloud storage. '.repeat(20);
  const amended = f.amend(longChoice);
  const removed = f.record(undefined);
  const recorded = f.record('Hybrid storage');

  const facts = projectSnapshot(f.state).invalidations;

  assert.deepEqual(facts.map(fact => [fact.command_id, fact.to_revision, fact.decision_choice]), [
    [amended, 2, { text: longChoice.slice(0, 240), truncated: true }],
    [removed, 3, undefined],
    [recorded, 4, { text: 'Hybrid storage', truncated: false }],
  ]);
});
