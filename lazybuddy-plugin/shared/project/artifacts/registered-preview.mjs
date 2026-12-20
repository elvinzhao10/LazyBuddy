import { createHash } from 'node:crypto';
import { assertRuntimeArtifactPath, NATIVE_STATE_ROOTS } from './index.mjs';
import {
  ARTIFACT_FILE_LIMIT, ARTIFACT_ID_PATTERN, PREVIEW_IMAGE_LIMIT, artifactFail, assertRegistrableArtifactPath,
} from './paths.mjs';
import { previewProfile, renderArtifactPreview } from './preview.mjs';

export function isArtifactPreviewRequest(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    && typeof body.artifact_id === 'string' && ARTIFACT_ID_PATTERN.test(body.artifact_id)
    && Object.keys(body).length === (body.registered === true ? 2 : 1);
}

// The registry and the index have independent ID namespaces. Only the index
// searches for moved files. A failed direct read cannot establish relocation.
export async function renderRegisteredPreview(root, snapshot, { artifactId, safeRead, protectedPath }) {
  const record = snapshot.artifacts?.find(candidate => candidate.id === artifactId);
  if (!record) artifactFail('UNKNOWN_ARTIFACT');
  const path = assertRegistrableArtifactPath(record.path);
  assertRuntimeArtifactPath(path, NATIVE_STATE_ROOTS[snapshot.runtime]);
  if (protectedPath(path)) artifactFail('PROTECTED_SERVICE_ARTIFACT');

  const entry = { id: record.id, path };
  const { kind } = previewProfile(path);
  if (!kind) return renderArtifactPreview(root, { ...entry, status: 'unsupported' });
  let bytes;
  try {
    bytes = await safeRead(root, path, kind === 'image' ? PREVIEW_IMAGE_LIMIT : ARTIFACT_FILE_LIMIT);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return renderArtifactPreview(root, { ...entry, status: 'inaccessible' });
  }
  const sha256 = record.sha256 ? createHash('sha256').update(bytes).digest('hex') : undefined;
  if (record.sha256 && record.sha256 !== sha256) return renderArtifactPreview(root, { ...entry, status: 'redacted' });
  return renderArtifactPreview(root, { ...entry, status: 'available', bytes: bytes.length },
    { readFile: () => ({ bytes, sha256 }) });
}
