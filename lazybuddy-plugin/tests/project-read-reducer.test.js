'use strict';
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const plugin = path.resolve(__dirname, '..');
const cli = path.join(plugin, 'shared/project/cli.mjs');
const bridge = path.join(plugin, 'scripts/state/project-dashboard-bridge.py');
const python = process.env.LAZYSERIES_PROJECT_PYTHON || 'python3';
const projectId = 'project:read-worker';
const binding = root => ['--project-root', root, '--project-id', projectId, '--actor', 'test:worker'];
const digest = value => createHash('sha256').update(value).digest('hex');

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lazybuddy-read-worker-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [cli, 'init', ...binding(root)], { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return root;
}

function invoke(root, action, input, env = {}) {
  const result = spawnSync(process.execPath, [cli, action, ...binding(root)], {
    encoding: 'utf8', input: input && JSON.stringify(input), timeout: 15000,
    env: { ...process.env, ...env },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function gone(pid) {
  assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
}

function fakeNode(root, behavior) {
  const file = path.join(root, 'fake-node');
  fs.writeFileSync(file, `#!${process.execPath}\n` +
    `const fs=require('node:fs');const path=require('node:path');const root=__dirname;` +
    `fs.writeFileSync(path.join(root,'pid.tmp'),String(process.pid));fs.renameSync(path.join(root,'pid.tmp'),path.join(root,'pid'));` +
    `process.stdin.once('data',()=>{${behavior}});process.stdin.resume();\n`, { mode: 0o700 });
  return file;
}

test('read reuses one isolated worker while observing external content', t => {
  // Given: an initialized project with a registered external source.
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'source.md'), '# Source\n');
  invoke(root, 'command', { schema_version: 1, project_id: projectId, command_id: 'source:register',
    expected_revision: 0, operation: 'register_source', payload: { id: 'source:one', path: 'source.md', role: 'requirements' } });
  const trace = path.join(root, 'trace.jsonl');
  const preload = path.join(root, 'trace.cjs');
  fs.writeFileSync(preload, `require('node:fs').appendFileSync(${JSON.stringify(trace)},JSON.stringify({pid:process.pid,argv:process.argv})+'\\n');`);
  const fresh = '# Source\nExternal edit.\n';
  fs.writeFileSync(path.join(root, 'source.md'), fresh);
  // When: the real CLI reads after the external edit.
  const snapshot = invoke(root, 'read', undefined, { NODE_OPTIONS: `--require=${preload}` });
  // Then: its fresh digest is reported, and its only reducer worker has been reaped.
  assert.equal(snapshot.sources[0].observation.sha256, digest(fresh));
  const records = fs.readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse);
  const workers = records.filter(record => record.argv[1].endsWith('/project-read-reducer.mjs'));
  assert.equal(workers.length, 1);
  assert.equal(records.length, 2);
  gone(workers[0].pid);
  t.diagnostic(JSON.stringify({ freshDigest: digest(fresh), workers: workers.length, workerReaped: true }));
});

test('read preserves the canonical invalid-state error before source observations', t => {
  // Given: corrupt accepted state containing an unvalidated source pointer.
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'source.md'), '# Source\n');
  invoke(root, 'command', { schema_version: 1, project_id: projectId, command_id: 'source:register',
    expected_revision: 0, operation: 'register_source', payload: { id: 'source:one', path: 'source.md', role: 'requirements' } });
  const file = path.join(root, '.lazybuddy/project/state.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  state.extra_invalid_field = true;
  fs.writeFileSync(file, JSON.stringify(state));
  // When: an importlib caller reads, recording any attempted source capture.
  const script = `import importlib.util,json,sys\nspec=importlib.util.spec_from_file_location('bridge',sys.argv[1])\nmodule=importlib.util.module_from_spec(spec)\nspec.loader.exec_module(module)\nreads=[]\nmodule.capture_source=lambda *args: reads.append(1)\ntry:\n module.main(sys.argv[2:])\nexcept (module.ProjectError,module._reducer.ReducerError) as error:\n print(json.dumps({'error':str(error),'sourceReads':len(reads)}))\n`;
  const result = spawnSync(python, ['-c', script, bridge, 'read', ...binding(root), '--node', process.execPath], { encoding: 'utf8', timeout: 15000 });
  // Then: canonical validation rejects before source access, without relying on sys.path.
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { error: 'UNKNOWN_FIELD', sourceReads: 0 });
});

test('an unresponsive read reducer times out and is reaped', { timeout: 15000 }, t => {
  // Given: a reducer that accepts input but never answers.
  const root = fixture(t);
  const node = fakeNode(root, 'setInterval(()=>{},1000);');
  // When: the real Python read waits for that reducer.
  const start = performance.now();
  const result = spawnSync(python, [bridge, 'read', ...binding(root), '--node', node], { encoding: 'utf8', timeout: 12000 });
  // Then: the bounded model deadline produces the existing error and no orphan.
  const elapsedMs = performance.now() - start;
  assert.equal(result.status, 65, result.stderr);
  assert.equal(result.stderr.trim(), 'MODEL_TIMEOUT');
  assert.ok(elapsedMs < 11000, String(elapsedMs));
  gone(Number(fs.readFileSync(path.join(root, 'pid'), 'utf8')));
  t.diagnostic(JSON.stringify({ error: result.stderr.trim(), elapsedMs, workerReaped: true }));
});

test('interrupting a read reaps its reducer before preserving the termination signal', { timeout: 15000 }, async t => {
  // Given: a read whose child announces startup before waiting indefinitely.
  const root = fixture(t);
  const node = fakeNode(root, 'setInterval(()=>{},1000);');
  let watcher;
  const ready = new Promise(resolve => {
    watcher = fs.watch(root, (event, file) => { if (file === 'pid') resolve(); });
  });
  t.after(() => watcher.close());
  const child = spawn(python, [bridge, 'read', ...binding(root), '--node', node], { stdio: 'ignore' });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const closed = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', (code, signal) => resolve({ code, signal })); });
  await ready;
  // When: the same SIGTERM used by the CLI's outer timeout interrupts Python.
  child.kill('SIGTERM');
  const result = await closed;
  // Then: Python preserves the signal and reaps the reducer first.
  assert.equal(result.signal, 'SIGTERM');
  gone(Number(fs.readFileSync(path.join(root, 'pid'), 'utf8')));
  t.diagnostic(JSON.stringify({ signal: result.signal, workerReaped: true }));
});

test('an oversized reducer frame is refused before allocation and its child is reaped', t => {
  // Given: a reducer announcing a response beyond the existing 8 MiB limit.
  const root = fixture(t);
  const node = fakeNode(root, 'const header=Buffer.alloc(5);header.writeUInt32BE(8*1024*1024+1,1);process.stdout.write(header);');
  // When: the Python read receives its frame header.
  const result = spawnSync(python, [bridge, 'read', ...binding(root), '--node', node], { encoding: 'utf8', timeout: 5000 });
  // Then: the typed limit error is immediate and the child is reaped.
  assert.equal(result.status, 65, result.stderr);
  assert.equal(result.stderr.trim(), 'OUTPUT_TOO_LARGE');
  gone(Number(fs.readFileSync(path.join(root, 'pid'), 'utf8')));
});
