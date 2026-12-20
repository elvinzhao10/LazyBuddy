import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeProjectCommand, initProject } from '../../project/cli.mjs';
import { listen } from '../service-http.mjs';
import { http } from './service-fixture.mjs';

const route = '/api/project/evidence/preview';
const identity = 'artifact:other.txt';

async function previewFixture(t) {
  const projectRoot = await realpath(await mkdtemp(join(tmpdir(), 'registered-preview-')));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const options = { projectRoot, projectId: 'project:preview', actor: 'test:preview' };
  await initProject(options);
  const records = [[identity, 'selected.txt', 'selected'], ['artifact:other', 'other.txt', 'other']];
  for (const [revision, [id, path, content]] of records.entries()) {
    await writeFile(join(projectRoot, path), content);
    await executeProjectCommand(options, { schema_version: 1, command_id: 'register:' + revision,
      project_id: options.projectId, expected_revision: revision, operation: 'artifact.register',
      payload: { id, path, type: 'log', producer: options.actor,
        sha256: createHash('sha256').update(content).digest('hex') } });
  }
  const credential = 'b'.repeat(64);
  const live = await listen({ ...options, port: 0, runId: null }, { credential, identity: { port: 0 } });
  t.after(() => live.close());
  const session = await http(live.origin, '/api/session', { body: {}, headers: { 'x-dashboard-bootstrap': credential } });
  assert.equal(session.status, 200);
  return { projectRoot, preview: body => http(live.origin, route, {
    body, headers: { authorization: 'Bearer ' + session.value.token },
  }) };
}

test('registered preview resolves a registry ID even when it names another indexed file', async t => {
  const { preview } = await previewFixture(t);
  const response = await preview({ artifact_id: identity, registered: true });
  assert.equal(response.status, 200);
  assert.equal(response.value.artifact_id, identity);
  assert.equal(response.value.source_path, 'selected.txt');
  assert.equal(response.value.text.content, 'selected');
});

test('legacy preview keeps the indexed file when a registry ID collides', async t => {
  const { preview } = await previewFixture(t);
  const response = await preview({ artifact_id: identity });
  assert.equal(response.status, 200);
  assert.equal(response.value.text.content, 'other');
});

test('registered preview withholds changed bytes instead of serving the current file', async t => {
  const { projectRoot, preview } = await previewFixture(t);
  await writeFile(join(projectRoot, 'selected.txt'), 'replacement-private-content');
  const response = await preview({ artifact_id: identity, registered: true });
  assert.equal(response.status, 200);
  assert.equal(response.value.available, false);
  assert.equal(response.value.status, 'redacted');
  assert.equal(JSON.stringify(response.value).includes('replacement-private-content'), false);
});
