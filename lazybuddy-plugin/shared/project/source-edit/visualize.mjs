import { randomUUID } from 'node:crypto';
import { assertProjectCommand, fail } from '../contract.mjs';
import { sha256Text } from '../history.mjs';
import { parseDocument } from './markdown.mjs';
import { matchingWidgetFences } from './editing.mjs';

// Intent-level wrapper over the same checked source.edit command. The host
// supplies already project-bound adapters; nothing here accesses disk or
// native permissions directly. Never retry revisions or adopt changed bytes.
export async function visualizeProject({ projectId, request, discover, readSource, execute }) {
  if (typeof projectId !== 'string' || !projectId || request === null || typeof request !== 'object' ||
      Array.isArray(request) || Object.keys(request).sort().join(',') !== 'authority,source_id,widget') {
    fail('INVALID_VALUE', 'A project ID, source_id, widget and authority are required');
  }
  const { source_id, widget, authority } = request;
  const discovery = await discover();
  if (discovery.project_id !== projectId) fail('PROJECT_IDENTITY_MISMATCH', 'Use the exact bound project ID');
  const source = discovery.sources.find(entry => entry.id === source_id);
  if (!source) fail('UNKNOWN_SOURCE', 'Select a registered source');
  if (source.role !== 'plan' || !discovery.plans.some(plan => plan.source_id === source_id)) {
    fail('INVALID_SOURCE_ROLE', 'Visualization requires a source linked to a registered plan');
  }
  if (typeof widget?.title !== 'string') fail('INVALID_VALUE', 'Widget title is required');
  const capture = await readSource(source_id);
  if (capture.source_id !== source_id || capture.path !== source.path) fail('SOURCE_PATH_MISMATCH', 'Source capture differs from discovery');
  if (capture.sha256 !== source.accepted_sha256 || sha256Text(capture.content) !== source.accepted_sha256) {
    fail('SOURCE_CHANGED', 'Registered source changed; reconcile it before visualizing');
  }
  const matches = matchingWidgetFences(parseDocument(capture.content), widget.title);
  if (matches.length > 1) fail('INVALID_WIDGET_TARGET', 'Multiple widgets have the same title');
  const edit_kind = matches.length ? 'set_plan_widget' : 'insert_plan_widget';
  const command = { schema_version: 1, command_id: `visualize:${randomUUID()}`, project_id: projectId,
    expected_revision: discovery.revision, operation: 'source.edit', payload: { authority, source_id,
      expected_sha256: source.accepted_sha256, expected_source_revision: source.revision,
      edits: [{ kind: edit_kind, widget }] } };
  assertProjectCommand(command);
  const outcome = await execute(command);
  if (outcome.receipt?.status !== 'saved') fail(outcome.receipt?.reason ?? outcome.result?.reason ?? 'INVALID_TOOL_REQUEST', 'Visualization was not saved');
  const updated = outcome.snapshot?.sources?.find(entry => entry.id === source_id);
  if (!updated || outcome.snapshot.project_id !== projectId) fail('PROJECT_IDENTITY_MISMATCH', 'Saved result does not match the bound source');
  return { receipt: outcome.receipt, source_id, title: widget.title, edit_kind,
    source_revision: updated.revision, project_revision: outcome.snapshot.revision, accepted_sha256: updated.accepted_sha256 };
}
