'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const plugin = path.resolve(__dirname, '..');
const product = 'lazybuddy';
const override = 'LAZYBUDDY_PYTHON';
const service = 'shared/dashboard/service.mjs';
const candidates = [process.env[override], 'python3', 'python3.14', 'python3.13', 'python3.12', 'python3.11', 'python3.10'].filter(Boolean);
const compatible = candidates.map(candidate => spawnSync(candidate, ['-c',
  'import sys; assert sys.version_info >= (3, 10); print(sys.executable)'], { encoding: 'utf8' }))
  .find(result => result.status === 0)?.stdout.trim();

test('dashboard Python fallback keeps PATH intact and rejects an incompatible override', t => {
  assert.ok(compatible, 'Python 3.10+ is required for the dashboard regression');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${product}-python-selection-`)));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'python3'), '#!/bin/sh\nexit 93\n', { mode: 0o755 });
  fs.symlinkSync(compatible, path.join(root, 'python3.12'));
  const env = { ...process.env, PATH: root };
  delete env[override];
  const source = 'die() { echo "$1" >&2; exit 2; }; source "$1"; printf "%s\\n" "$DASHBOARD_PYTHON" "$PATH"; python3 -c "import sys; assert sys.version_info >= (3, 10)"';
  const args = ['-c', source, 'python-runtime-test', path.join(plugin, 'mcp/status-dashboard/python-runtime.sh')];
  const fallback = spawnSync('/bin/bash', args, { env, encoding: 'utf8', timeout: 5000 });
  assert.equal(fallback.status, 0, fallback.stderr);
  const [selected, runtimePath] = fallback.stdout.trim().split('\n');
  assert.equal(fs.realpathSync(selected), fs.realpathSync(compatible));
  assert.equal(runtimePath, root);
  const incompatible = spawnSync('/bin/bash', args, { env: { ...env, [override]: path.join(root, 'python3') }, encoding: 'utf8', timeout: 5000 });
  assert.equal(incompatible.status, 2);
  assert.match(incompatible.stderr, /Python 3\.10\+ is required/);
  assert.equal(incompatible.stdout, '');
});

test('dashboard service keeps the selected Python when PATH python3 is incompatible', { timeout: 60000 }, async t => {
  assert.ok(compatible, 'Python 3.10+ is required for the dashboard regression');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${product}-python-`)));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const goodBin = path.join(root, 'compatible bin');
  const legacyBin = path.join(root, 'legacy bin');
  fs.mkdirSync(goodBin); fs.mkdirSync(legacyBin);
  fs.symlinkSync(compatible, path.join(goodBin, 'python3'));
  if (process.env.DASHBOARD_TEST_LEGACY_PYTHON) {
    fs.symlinkSync(process.env.DASHBOARD_TEST_LEGACY_PYTHON, path.join(legacyBin, 'python3'));
  } else {
    fs.symlinkSync(compatible, path.join(legacyBin, 'python-compatible'));
    fs.writeFileSync(path.join(legacyBin, 'python3'), '#!/bin/sh\ncase "$*" in *queue-bridge.py*) echo "incompatible queue interpreter" >&2; exit 93 ;; esac\nexec "$(dirname "$0")/python-compatible" "$@"\n', { mode: 0o755 });
  }
  const basePath = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`;
  const setupEnv = { ...process.env, CWD: root, PYTHONDONTWRITEBYTECODE: '1', PATH: `${goodBin}${path.delimiter}${basePath}` };
  const created = spawnSync('/bin/bash', [path.join(plugin, 'scripts/state/create-run.sh'), 'python-probe', 'Python selection regression'],
    { env: setupEnv, encoding: 'utf8', timeout: 15000 });
  assert.equal(created.status, 0, created.stderr);
  const env = { ...setupEnv, [override]: compatible, PATH: `${legacyBin}${path.delimiter}${basePath}` };
  const projectId = 'project:python-regression';
  const server = path.join(plugin, 'mcp/status-dashboard/server.sh');
  const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
  const lifecycle = action => request(3, 'tools/call', { name: 'dashboard_service',
    arguments: { action, project_id: projectId, run_id: 'python-probe' } });
  const call = messages => {
    const result = spawnSync('/bin/bash', [server], { env, cwd: root, encoding: 'utf8', timeout: 20000,
      input: messages.map(message => JSON.stringify(message)).join('\n') + '\n' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n').map(line => JSON.parse(line));
  };
  const value = response => {
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return JSON.parse(response.result.content[0].text);
  };
  try {
    const [initialized, listed, started] = call([request(1, 'initialize'), request(2, 'tools/list'), lifecycle('start')]);
    assert.deepEqual(initialized.result.capabilities, { tools: {} });
    assert.ok(listed.result.tools.some(tool => tool.name === 'dashboard_service'));
    assert.equal(listed.result.tools.some(tool => tool.name === 'open_dashboard'), false);
    const running = value(started);
    assert.equal(running.identity.projectRoot, root);
    assert.equal(running.identity.runId, 'python-probe');
    const origin = running.url;
    const fetchLocal = (route, options = {}) => fetch(new URL(route, origin), { ...options, signal: AbortSignal.timeout(10000) });
    assert.equal((await fetchLocal('/api/snapshot')).status, 401);
    const session = await fetchLocal('/api/session', { method: 'POST', headers: { origin, 'content-type': 'application/json',
      'x-dashboard-bootstrap': fs.readFileSync(running.credential_file, 'utf8').trim() }, body: '{}' });
    assert.equal(session.status, 200);
    const { token } = await session.json();
    const response = await fetchLocal('/api/snapshot', { headers: { authorization: `Bearer ${token}` } });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    assert.equal(JSON.parse(body).snapshot.run_id, 'python-probe');
    const stopped = value(call([lifecycle('stop')])[0]);
    assert.equal(stopped.cleanup, 'verified-absent');
    t.diagnostic(JSON.stringify({ product, legacy: process.env.DASHBOARD_TEST_LEGACY_PYTHON ?? 'rejecting queue shim',
      selected: compatible, authenticatedSnapshot: response.status, cleanup: stopped.cleanup }));
  } finally {
    const stopped = spawnSync(process.execPath, [path.join(plugin, service), 'stop', '--project-root', root,
      '--project-id', projectId, '--run-id', 'python-probe', '--python', compatible], { env: setupEnv, encoding: 'utf8', timeout: 55000 });
    assert.equal(stopped.status, 0, stopped.stderr);
  }
});

test('copy_task_context keeps the selected Python when PATH python3 is incompatible', { timeout: 30000 }, t => {
  // Given: a run with an approved command and an incompatible PATH interpreter.
  assert.ok(compatible, 'Python 3.10+ is required for the producer regression');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${product}-context-python-`)));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacyBin = path.join(root, 'legacy bin');
  fs.mkdirSync(legacyBin);
  if (process.env.DASHBOARD_TEST_LEGACY_PYTHON) {
    fs.symlinkSync(process.env.DASHBOARD_TEST_LEGACY_PYTHON, path.join(legacyBin, 'python3'));
  } else {
    fs.writeFileSync(path.join(legacyBin, 'python3'), '#!/bin/sh\necho "incompatible producer interpreter" >&2\nexit 93\n', { mode: 0o755 });
  }
  const goodBin = path.join(root, 'compatible bin');
  fs.mkdirSync(goodBin);
  fs.symlinkSync(compatible, path.join(goodBin, 'python3'));
  const basePath = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`;
  const env = { ...process.env, CWD: root, PYTHONDONTWRITEBYTECODE: '1', [override]: compatible,
    PATH: `${goodBin}${path.delimiter}${basePath}` };
  const created = spawnSync('/bin/bash', [path.join(plugin, 'scripts/state/create-run.sh'), 'context-probe', 'Producer Python regression'],
    { env, encoding: 'utf8', timeout: 15000 });
  assert.equal(created.status, 0, created.stderr);
  const relative = `.${product}/runs/context-probe`;
  const run = path.join(root, relative);
  const statePath = path.join(run, 'state.json');
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const plan = '# Plan\n- [ ] [C1] Read the approved command\n';
  const argv = [process.execPath, '--version'];
  const commands = `${JSON.stringify([argv])}\n`;
  const digest = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
  Object.assign(state, { status: 'active', plan_reference: `${relative}/plan.md`, plan_revision: 1,
    _approved_plan_sha256: digest(plan), dashboard_project_id: 'project:context-python',
    tasks: [{ id: 'P', status: 'running', execution_authority: { repo_head: null, criterion_ids: ['C1'],
      plan_reference: `${relative}/plan.md`, plan_sha256: digest(plan),
      plan_commands_path: `${relative}/commands.json`, plan_commands_sha256: digest(commands) } },
    { id: 'A', status: 'queued', criteria: [{ id: 'C1', task_id: 'A', version: 1 }] }] });
  fs.mkdirSync(path.join(run, 'checkpoints'), { recursive: true });
  fs.writeFileSync(path.join(run, 'plan.md'), plan);
  fs.writeFileSync(path.join(run, 'checkpoints/plan-revision.md'), plan);
  fs.writeFileSync(path.join(run, 'commands.json'), commands);
  fs.writeFileSync(statePath, JSON.stringify(state));
  const revisionBefore = fs.readFileSync(path.join(run, '.revision'), 'utf8');
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'copy_task_context', arguments: {
    project_id: 'project:context-python', run_id: 'context-probe', parent_task_id: 'P', task_id: 'A', criterion_id: 'C1',
    attempt_id: 'attempt:context', worker_id: 'worker:context', plan_commands_file: `${relative}/commands.json`, command_index: 0 } } };
  // When: the MCP server copies context through the real producer and Python bridge.
  const result = spawnSync('/bin/bash', [path.join(plugin, 'mcp/status-dashboard/server.sh')], {
    env: { ...env, PATH: `${legacyBin}${path.delimiter}${basePath}` }, cwd: root,
    input: `${JSON.stringify(request)}\n`, encoding: 'utf8', timeout: 15000 });
  // Then: the approved argv is returned without consuming the run revision.
  assert.equal(result.status, 0, result.stderr);
  const response = JSON.parse(result.stdout.trim());
  assert.equal(response.error, undefined, JSON.stringify(response.error));
  const context = JSON.parse(response.result.content[0].text);
  assert.deepEqual(context.argv, argv);
  assert.equal(context.schema_version, `${product}.producer-context.v1`);
  assert.equal(context.attempt_id, 'attempt:context');
  assert.equal(fs.readFileSync(path.join(run, '.revision'), 'utf8'), revisionBefore);
  t.diagnostic(JSON.stringify({ product, legacy: process.env.DASHBOARD_TEST_LEGACY_PYTHON ?? 'rejecting producer shim',
    selected: compatible, context, revisionUnchanged: true }));
});
