export class LiveProjectError extends Error {
  constructor(code, status = 0) { super(code); this.name = 'LiveProjectError'; this.code = code; this.status = status; }
}

const currentWorktree = project => project.worktrees?.entries?.find(entry => entry.current) ?? null;

function workspaceLabel(project, worktree) {
  const identity = project.project_id;
  const opaque = typeof identity === 'string' && /^(?:project|trae|repo):(?:sha256:)?[0-9a-f]{32,}$/i.test(identity);
  if (!opaque) return identity;
  const location = typeof worktree?.root === 'string' ? worktree.root.split(/[\\/]+/).filter(Boolean).at(-1) : null;
  return location || `Workspace · ${identity.slice(-6)}`;
}


export function overviewBundle(project, telemetry = null) {
  if (!project || typeof project !== 'object' || !Array.isArray(project.plans)) throw new LiveProjectError('INVALID_PROJECT');
  const worktree = currentWorktree(project);
  return {
    snapshot: project,
    telemetry,
    usage: telemetry?.usage ?? null,
    project_name: workspaceLabel(project, worktree),
    readiness: {},
    planEdges: [],
    external_prerequisites: [],
    context: worktree ? { branch: worktree.branch ?? null, head: worktree.head ?? null } : null,
  };
}

export function createLiveProjectAdapter({ connection }) {
  if (!connection || typeof connection.project !== 'function' || typeof connection.projectSource !== 'function') {
    throw new TypeError('A dashboard connection with project reads is required');
  }
  let project = null;
  let telemetry = null;
  return {
    get current() { return project; },
    async read({ includeTelemetry = true } = {}) {
      try {
        const { project: next, telemetry: bundledTelemetry } = await connection.project({ includeTelemetry });
        if (includeTelemetry || project?.project_id !== next.project_id || project?.revision !== next.revision) telemetry = null;
        project = next;
        if (!includeTelemetry) return project;
        if (bundledTelemetry !== undefined) {
          telemetry = bundledTelemetry;
          return project;
        }
        if (typeof connection.projectDetail === 'function') {
          try { telemetry = await connection.projectDetail('telemetry'); }
          catch (error) { telemetry = { unavailable: true, code: error.body?.code ?? 'TELEMETRY_READ_FAILED' }; }
          if (telemetry && !telemetry.unavailable && telemetry.project_revision !== undefined && telemetry.project_revision !== project.revision) {
            project = (await connection.project()).project;
            if (telemetry.project_revision !== project.revision) telemetry = { unavailable: true, code: 'TELEMETRY_REVISION_CHANGED' };
          }
        }
        return project;
      }
      catch (error) {
        if (error?.body?.code === 'PROJECT_NOT_INITIALIZED') { project = null; telemetry = null; return null; }
        throw new LiveProjectError(error?.body?.code ?? error?.message ?? 'PROJECT_READ_FAILED', error?.status ?? 0);
      }
    },
    source(sourceId) { return connection.projectSource(sourceId); },
    detail(kind) { return connection.projectDetail(kind); },
    health() { return connection.projectDetail('health'); },
    async command(command) {
      try { return await connection.projectCommand(command); }
      catch (error) { throw new LiveProjectError(error?.body?.reason ?? error?.body?.code ?? error?.message ?? 'PROJECT_COMMAND_FAILED', error?.status ?? 0); }
    },
    assessTransition(_snapshot, planId, toLifecycle, payload = {}) {
      return connection.assessProjectTransition({ plan_id: planId, to_lifecycle: toLifecycle, payload });
    },
    previewArtifact(artifactId, options) { return connection.projectEvidencePreview(artifactId, options); },
    bundle() { return project ? overviewBundle(project, telemetry) : null; },
  };
}
