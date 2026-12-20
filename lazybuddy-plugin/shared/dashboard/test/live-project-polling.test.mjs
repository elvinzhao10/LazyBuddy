import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveProjectAdapter } from '../ui/live-project-adapter.mjs';

test('background project reads keep telemetry only for the same project revision', async () => {
  let project = { project_id: 'project:polling', revision: 1, plans: [] };
  let telemetryReads = 0;
  const adapter = createLiveProjectAdapter({ connection: {
    project: async () => ({ project }),
    projectSource: async () => null,
    projectDetail: async () => {
      telemetryReads++;
      return { project_revision: project.revision };
    },
  } });

  await adapter.read();
  assert.equal(telemetryReads, 1);
  await adapter.read({ includeTelemetry: false });
  assert.equal(telemetryReads, 1);
  assert.equal(adapter.bundle().telemetry.project_revision, 1);

  project = { ...project, revision: 2 };
  const updated = await adapter.read({ includeTelemetry: false });
  assert.equal(updated.revision, 2);
  assert.equal(telemetryReads, 1);
  assert.equal(adapter.bundle().telemetry, null);

  await adapter.read();
  assert.equal(telemetryReads, 2);
  assert.equal(adapter.bundle().telemetry.project_revision, 2);
});
