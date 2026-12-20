import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buddyAuthority } from '../service-adapter.mjs';

const hooks = fileURLToPath(new URL('../../../scripts/hooks/', import.meta.url));

test('native child hooks report project activity without persisting private output or accepting blocked stops', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lazybuddy-workers-')));
  t.after(() => rm(root, { recursive: true }));
  const state = join(root, '.lazybuddy');
  await mkdir(state);
  const invoke = (event, fields = {}) => execFileSync('bash', [
    join(hooks, event === 'SubagentStart' ? 'subagent-start.sh' : 'subagent-stop.sh'),
  ], { cwd: root, encoding: 'utf8', input: JSON.stringify({
    hook_event_name: event, cwd: root, session_id: 'abc-123', agent_id: 'a1b2c3d4', agent_type: 'task',
    last_assistant_message: 'private-record', ...fields,
  }) });
  const read = async () => (await buddyAuthority.readProjectTelemetry({ projectRoot: root }, 'test:workers',
    { project_id: 'project:workers', revision: 1, sources: [], observations: [] })).native_workers;
  assert.equal(invoke('SubagentStart'), '');
  assert.equal((await read()).workers[0].last_event, 'SubagentStart');
  assert.equal(invoke('SubagentStop'), '');
  const second = { agent_id: 'child-2', agent_type: 'implementer' };
  invoke('SubagentStart', second);
  assert.equal(JSON.parse(invoke('SubagentStop', second)).continue, false);
  const blocked = await read();
  assert.equal(blocked.scope, 'project');
  assert.equal(blocked.total, 2);
  assert.equal(blocked.workers.find(worker => worker.agent_id === 'child-2').last_event, 'SubagentStart');
  await writeFile(join(state, 'receipt.txt'), 'done');
  invoke('SubagentStop', { ...second, last_assistant_message: 'EVIDENCE_RECORDED: .lazybuddy/receipt.txt' });
  const result = await read();
  assert.ok(result.workers.every(worker => worker.last_event === 'SubagentStop'));
  const ledger = await readFile(join(state, 'native-subagent-events.jsonl'), 'utf8');
  assert.equal(ledger.trim().split('\n').length, 4);
  assert.doesNotMatch(ledger, /private-record|receipt.txt|task_id|run_id/);
  assert.ok(ledger.trim().split('\n').every(line => JSON.parse(line).completion_authority === false));
});

test('native child event output rejects linked files', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lazybuddy-workers-')));
  t.after(() => rm(root, { recursive: true }));
  await mkdir(join(root, '.lazybuddy'));
  const other = join(root, 'other');
  await writeFile(other, 'untouched');
  await symlink(other, join(root, '.lazybuddy/native-subagent-events.jsonl'));
  execFileSync('bash', [join(hooks, 'subagent-start.sh')], { cwd: root,
    input: JSON.stringify({ cwd: root, session_id: 'abc-123', agent_id: 'a1b2c3d4', agent_type: 'task' }) });
  assert.equal(await readFile(other, 'utf8'), 'untouched');
});


test('recent activity remains available after the log exceeds its read window', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lazybuddy-long-workers-')));
  t.after(() => rm(root, { recursive: true }));
  const state = join(root, '.lazybuddy');
  await mkdir(state);
  await writeFile(join(state, 'native-subagent-events.jsonl'), 'x'.repeat(1024 * 1024 + 16) + '\n');
  execFileSync('bash', [join(hooks, 'subagent-start.sh')], { cwd: root,
    input: JSON.stringify({ cwd: root, session_id: 'long-session', agent_id: 'recent-1', agent_type: 'task' }) });
  const activity = (await buddyAuthority.readProjectTelemetry({ projectRoot: root }, 'test:workers',
    { project_id: 'project:workers', revision: 1, sources: [], observations: [] })).native_workers;
  assert.equal(activity.total, 1);
  assert.equal(activity.workers[0].agent_id, 'recent-1');
});
