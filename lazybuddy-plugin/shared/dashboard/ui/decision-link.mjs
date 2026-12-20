const PREFIX = '#decision?';
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const REPOSITORY = /^repo:[a-f0-9]{64}$/;

export function readDecisionLink(hash, project) {
  if (typeof hash !== 'string' || hash.length > 4096 || !hash.startsWith(PREFIX)) return null;
  const values = new URLSearchParams(hash.slice(PREFIX.length));
  const projectId = values.get('project');
  const repository = values.get('repository');
  const planId = values.get('plan');
  const decisionId = values.get('item');
  const revisionText = values.get('revision');
  const revision = Number(revisionText);
  if ([...values].length !== 5
    || !ID.test(projectId ?? '') || projectId !== project.project_id
    || !REPOSITORY.test(repository ?? '') || repository !== project.repository_key
    || !ID.test(planId ?? '') || !ID.test(decisionId ?? '')
    || !/^[1-9]\d*$/.test(revisionText ?? '') || !Number.isSafeInteger(revision)) return null;
  return { planId, decisionId, revision };
}

export function decisionLinkUrl(address, project, planId, { decisionId, revision }) {
  if (!address || !['http:', 'https:'].includes(address.protocol)) return null;
  const url = new URL(address.origin);
  url.pathname = address.pathname;
  url.hash = PREFIX + new URLSearchParams({
    project: project.project_id, repository: project.repository_key, plan: planId,
    item: decisionId, revision: String(revision),
  });
  return readDecisionLink(url.hash, project) ? url.href : null;
}
