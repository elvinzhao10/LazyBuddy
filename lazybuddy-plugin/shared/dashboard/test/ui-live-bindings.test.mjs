import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDashboardConnection, DashboardRequestError } from '../ui/connection.mjs';
import { createPlanningEditor, dependencyImpact, planningCommand, queueAmendmentCommand } from '../ui/editing.mjs';
import { createMiniDom } from './fixtures/mini-dom.mjs';

test('planning polls preserve mounted queue inputs and restore editing after reconnect', async () => {
  const previous = globalThis.document;
  globalThis.document = createMiniDom().document;
  try {
    const record = { project_id: 'project:plan', run_id: 'run:plan', revision: 1, queue_revision: 1,
      tasks: [{ id: 'A', title: 'Review brief', priority: 1, criteria: [], depends_on: [] }],
      queue: [{ id: 'plan:review', title: 'Review handoff', priority: 1, readiness: 'draft', prerequisites: [], decision_id: null }] };
    let settle;
    const editor = createPlanningEditor({ snapshot: record, onCommand: () => new Promise(resolve => { settle = resolve; }) });
    const root = editor.element;
    document.body.append(root);
    const title = root.querySelector('[data-field="queue-title"]');
    const label = title.parentNode;
    const row = root.querySelector('[data-plan-id="plan:review"]');
    const option = root.querySelector('select[aria-label="Task"] option');
    title.value = 'Handoff draft';
    title.dispatchEvent({ type: 'input' });
    editor.update(structuredClone(record));
    assert.equal(title.parentNode, label);
    assert.equal(root.querySelector('[data-plan-id="plan:review"]'), row);
    assert.equal(root.querySelector('select[aria-label="Task"] option'), option);
    editor.update({ ...record, queue: [{ ...record.queue[0], title: 'Published handoff' }] }, { readOnlyReason: 'DISCONNECTED' });
    assert.equal(title.parentNode, label);
    assert.equal(title.value, 'Handoff draft');
    assert.equal(title.disabled, true);
    assert.match(root.textContent, /Published handoff/);
    editor.update({ ...record, queue: [{ ...record.queue[0], title: 'Published handoff' }] });
    assert.equal(title.disabled, false);
    assert.doesNotMatch(editor.getState().status, /DISCONNECTED/);

    const submit = root.querySelector('[data-testid="edit-submit"]');
    const priority = root.querySelector('[data-field="priority"]');
    priority.value = '2';
    priority.dispatchEvent({ type: 'input' });
    submit.click();
    editor.update(record);
    assert.equal(submit.disabled, true, 'a poll cannot unlock an in-flight edit');
    editor.update(record, { readOnlyReason: 'DISCONNECTED' });
    settle({ status: 'saved' });
    await Promise.resolve();
    assert.equal(submit.disabled, true, 'settlement cannot unlock a read-only editor');
    assert.match(editor.getState().status, /DISCONNECTED/);
    editor.update(record);
    assert.equal(submit.disabled, false);
    assert.match(editor.getState().status, /Priority saved/);
  } finally { globalThis.document = previous; }
});

const snapshot = { project_id: 'project:live', run_id: 'run-live', revision: 7, queue_revision: 3, tasks: [
  { id: 'A', depends_on: [] }, { id: 'B', depends_on: ['A'] }, { id: 'C', depends_on: ['B'] }, { id: 'D', depends_on: ['A'] },
] };

test('connection sends bootstrap only as a header and bearer only after session creation', async () => {
  const calls = [];
  const fetchImpl = async (path, options = {}) => {
    calls.push({ path, options });
    if (path === '/api/session') return new Response(JSON.stringify({ token: 'b'.repeat(64), expires_at: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path.startsWith('/api/evidence/')) return new Response('proof bytes', { status: 200 });
    return new Response(JSON.stringify({ snapshot, cursor: 'cursor', evidence: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const connection = createDashboardConnection({ fetchImpl }); const key = 'a'.repeat(64);
  await connection.connect(key); await connection.snapshot(); const blob = await connection.evidence(`/api/evidence/${'c'.repeat(64)}`); assert.equal(await blob.text(), 'proof bytes');
  assert.equal(calls[0].path, '/api/session'); assert.equal(calls[0].options.headers['x-dashboard-bootstrap'], key);
  assert.equal(calls[0].options.body, '{}'); assert.equal(JSON.stringify(calls).includes(`?${key}`), false);
  assert.equal(calls[1].options.headers.authorization, `Bearer ${'b'.repeat(64)}`);
  assert.equal(calls[1].options.headers['x-dashboard-bootstrap'], undefined);
  assert.equal(calls[2].options.headers.authorization, `Bearer ${'b'.repeat(64)}`);
  connection.disconnect(); await assert.rejects(connection.snapshot(), error => error instanceof DashboardRequestError && error.message === 'NOT_CONNECTED');
});

test('reload restores the expiring bearer without storing or resending the access key', async () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const bootstrap = 'a'.repeat(64);
  const token = 'b'.repeat(64);
  const calls = [];
  const fetchImpl = async (route, options) => {
    calls.push([route, options.headers]);
    return Response.json(route === '/api/session' ? { token, expires_at: Date.now() + 60000 } : { snapshot });
  };
  await createDashboardConnection({ fetchImpl, storage }).connect(bootstrap);
  const connection = createDashboardConnection({ fetchImpl, storage });
  assert.equal(connection.restore(), true);
  await connection.snapshot();
  assert.deepEqual(calls.map(([route]) => route), ['/api/session', '/api/snapshot']);
  assert.deepEqual(calls[1][1], { authorization: `Bearer ${token}` });
  assert.equal([...data.values()].some(value => value.includes(bootstrap)), false);
  connection.disconnect();
  assert.equal(data.size, 0);
});

test('run polling validates retained snapshots and accepts old servers without tags', async () => {
  const responses = [
    Response.json({ token: 'b'.repeat(64) }),
    Response.json({ snapshot, cursor: 'first' }, { headers: { etag: '"first"' } }),
    new Response(null, { status: 304, headers: { etag: '"first"' } }),
    Response.json({ snapshot: { ...snapshot, revision: 8 }, cursor: 'second' }),
    Response.json({ snapshot: { ...snapshot, revision: 8 }, cursor: 'second' }),
  ];
  const requests = [];
  const connection = createDashboardConnection({ fetchImpl(route, options) {
    requests.push(options);
    return responses.shift();
  } });
  await connection.connect('a'.repeat(64));
  await connection.snapshot();
  assert.equal(await connection.updates(), null);
  assert.equal(requests[2].headers['if-none-match'], '"first"');
  assert.equal(requests[2].headers['x-dashboard-cursor'], 'first');
  assert.equal(requests[2].cache, 'no-store');
  assert.equal((await connection.updates()).snapshot.revision, 8);
  assert.equal(requests[3].headers['if-none-match'], '"first"');
  assert.equal((await connection.updates()).snapshot.revision, 8);
  assert.equal(requests[4].headers['if-none-match'], undefined);
  assert.equal(requests[4].headers['x-dashboard-cursor'], 'second');
});

test('expired storage is cleared before any request and unavailable storage falls back to manual connect', async () => {
  let cleared = false;
  const expired = createDashboardConnection({
    storage: {
      getItem: () => JSON.stringify({ token: 'b'.repeat(64), expires_at: Date.now() - 1 }),
      removeItem: () => { cleared = true; },
    },
    fetchImpl: () => assert.fail('an expired session should not reach the server'),
  });
  assert.equal(expired.restore(), false);
  assert.equal(cleared, true);
  await assert.rejects(expired.snapshot(), { message: 'NOT_CONNECTED' });
  const unavailable = createDashboardConnection({
    storage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } },
    fetchImpl: async () => Response.json({ token: 'b'.repeat(64), expires_at: Date.now() + 60000 }),
  });
  assert.equal(unavailable.restore(), false);
  await unavailable.connect('a'.repeat(64));
  assert.equal(unavailable.connected, true);
});

test('dependency preview rejects unknown IDs and cycles and reports affected descendants', () => {
  assert.deepEqual(dependencyImpact(snapshot, 'B', 'missing'), { valid: false, reason: 'Unknown task ID.', affected: [] });
  assert.deepEqual(dependencyImpact(snapshot, 'A', 'C'), { valid: false, reason: 'Dependency would create a cycle.', affected: [] });
  assert.deepEqual(dependencyImpact(snapshot, 'D', 'B'), { valid: true, reason: 'Dependency is valid.', affected: ['D'] });
  assert.deepEqual(dependencyImpact(snapshot, 'B', 'A', 'remove'), { valid: true, reason: 'Dependency can be removed.', affected: ['B', 'C'] });
});

test('planning commands bind run and queue revisions without execution operations', () => {
  const priority = planningCommand(snapshot, 'B', 'amend_task', { priority: 4 }, 'edit-priority');
  assert.deepEqual(priority.target, { project_id: 'project:live', run_id: 'run-live', id: 'B' }); assert.equal(priority.expected_revision, 7);
  const queue = planningCommand(snapshot, 'queue', 'reorder_queued_plan', { plan_ids: [] }, 'edit-queue');
  assert.deepEqual(queue.target, { project_id: 'project:live', run_id: null, id: 'queue' }); assert.equal(queue.expected_revision, 3);
  assert.ok(!['execute', 'verify', 'dispatch', 'shell'].includes(priority.operation));
});

test('queue amendment keeps identity and metadata at the edit base revision', () => {
  const plan = { id: 'plan:one', title: 'Original', priority: 1, readiness: 'draft', prerequisites: ['plan:zero'], decision_id: 'decision:keep' };
  const command = queueAmendmentCommand(snapshot, plan, { title: 'Chosen title', priority: 7, readiness: 'held' }, 2, 'edit-plan-one');
  assert.deepEqual(command, { schema_version: 1, command_id: 'edit-plan-one', target: { project_id: 'project:live', run_id: null, id: 'plan:one' },
    expected_revision: 2, operation: 'amend_queued_plan', payload: { title: 'Chosen title', priority: 7, readiness: 'held', prerequisites: ['plan:zero'], decision_id: 'decision:keep' } });
  assert.notEqual(command.payload.prerequisites, plan.prerequisites);
});

test('committed asset manifest is the explicit service allowlist', async () => {
  const manifest = JSON.parse(await readFile(new URL('../ui/asset-manifest.json', import.meta.url)));
  const routes = manifest.assets.map(item => item.route);
  assert.equal(new Set(routes).size, routes.length);
  for (const route of ['/', '/index.mjs', '/connection.mjs', '/editing.mjs', '/live.css', '/work-view.mjs']) assert.ok(routes.includes(route));
  for (const item of manifest.assets) {
    assert.match(item.route, /^\/[A-Za-z0-9./-]*$/); assert.match(item.file, /^[A-Za-z0-9.-]+$/);
    assert.ok(['text/html', 'text/css', 'text/javascript'].includes(item.type));
  }
});
