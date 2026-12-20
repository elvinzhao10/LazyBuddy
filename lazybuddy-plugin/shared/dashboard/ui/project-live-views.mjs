import { button, element, statusChip } from './components.mjs';
import { createLazyDetail, scopePage } from './project-view-primitives.mjs';
import { createProjectView } from './project-destination.mjs';
import { createPlansView } from './plans-destination.mjs';
import { createExecutionDestination } from './execution-destination.mjs';
import { createResearchView } from './research-destination.mjs';

// Health loads on first visit. Only a health reader is passed to its schema gate;
// project polling snapshots are not health observations.
function healthAdapterOf(adapter) {
  if (!adapter || typeof adapter !== 'object') return null;
  const reader = typeof adapter.health === 'function' ? () => adapter.health()
    : typeof adapter.readHealth === 'function' ? () => adapter.readHealth() : null;
  return reader ? { read: reader } : null;
}

function createHealthDestination({ adapter }) {
  const root = element('section', 'stack health-destination');
  root.dataset.testid = 'health-destination';
  let view = null;
  let settled = false;
  let pending = null;

  const unavailable = detail => {
    const panel = element('section', 'panel notice stack');
    panel.dataset.testid = 'health-unavailable';
    panel.append(statusChip({ state: 'unavailable', label: 'Health view unavailable' }),
      element('p', 'meta', detail));
    return panel;
  };

  const mount = () => {
    if (settled || pending) return pending;
    const status = element('p', 'meta', 'Composing the health view from its module…');
    status.setAttribute('role', 'status');
    root.replaceChildren(status);
    pending = (async () => {
      try {
        const { createHealthView } = await import('./health-view.mjs');
        const next = createHealthView({ adapter: healthAdapterOf(adapter) });
        if (!next?.element) throw new Error('createHealthView returned no element');
        view = next;
        root.replaceChildren(next.element);
      } catch (error) {
        root.replaceChildren(unavailable(
          `The health view module is not available in this build (${error instanceof Error ? error.message : String(error)}). `
          + 'No health data is projected here; nothing is inferred in its place.'));
      } finally {
        settled = true;
        pending = null;
      }
      return view;
    })();
    return pending;
  };

  return {
    element: root,
    activate: mount,
    getView: () => view,
    update(snapshot) {
      // The view is schema-gated: only health-shaped payloads ({ schema,
      // sections }) re-render it. The shell's project polling snapshots are
      // not health snapshots — forwarding them would trip the view's own
      // malformed-input refusal — so they never reach it.
      if (view && snapshot && typeof snapshot === 'object'
        && typeof snapshot.schema === 'string' && Array.isArray(snapshot.sections)) view.update(snapshot);
    },
  };
}

export function createLiveProjectViews({ project, adapter, runElement = null, runId = null, runSnapshot = null,
  onDestinationRequest = null, onOpenItem = null, onOpenPlan = null, onReturnToPlans = null, onOpenRunControls = null }) {
  const projectView = createProjectView(project, { adapter });
  let plans;
  // A plan opens as an in-place item location when the shell provides the
  // item route; without one (unit composition) the plans destination selects.
  const openPlanLocation = planId => {
    if (onOpenPlan) { onOpenPlan(planId); return; }
    plans?.open(planId); onDestinationRequest?.('plans');
  };
  const execution = createExecutionDestination({ runElement, runId, runSnapshot, repositoryKey: project.repository_key,
    onOpenRunControls, onOpenItem, onBackPlan: openPlanLocation,
    onBackRun: onDestinationRequest && (() => onDestinationRequest('execution')),
    isLinkedPlan(link) {
      const plan = project.plans.find(entry => entry.id === link.planId);
      return plan?.native_runs?.some(run => run.runtime === project.runtime
        && run.run_id === link.runId && run.native_project_id === link.nativeProjectId);
    } });
  plans = createPlansView(project, { adapter, runSnapshot,
    onOpenPlan, onReturnToPlans,
    onEditProject(plan, task) { onDestinationRequest?.('project'); void projectView.openEditor(plan, task); },
    onOpenEvidence: openEvidencePath,
    onOpenRun(selection) {
      const item = onOpenItem && (selection.taskId
        ? execution.locationForTask(selection) : execution.locationForRun(selection));
      if (item) { onOpenItem(item); return; }
      execution.openRun(selection); onDestinationRequest?.('execution');
    } });
  const git = createLazyDetail({ label: 'Git and metrics',
    load: () => Promise.all([adapter.detail('git'), import('./git-metrics-view.mjs')]),
    compose: ([payload, { createGitMetricsView }]) => createGitMetricsView(payload) });
  const evidence = createLazyDetail({ label: 'Evidence',
    load: () => Promise.all([adapter.detail('evidence'), import('./evidence-view.mjs')]),
    compose: ([fixture, { createEvidenceView }]) => createEvidenceView({ fixture,
    loadPage: scopePage, loadPreview: entry => adapter.previewArtifact(entry.id) }) });
  git.update(project); evidence.update(project);
  const evidenceItem = element('article', 'evidence-item stack');
  evidenceItem.tabIndex = -1;
  evidenceItem.setAttribute('aria-label', 'Evidence preview');
  const registered = id => project.artifacts?.find(record => record.id === id);
  function evidenceLocation(artifactId) {
    const record = registered(artifactId);
    if (!record) return null;
    async function enter() {
      const loading = element('p', 'meta', 'Loading evidence…');
      loading.setAttribute('role', 'status');
      const actions = element('div', 'cluster');
      if (onDestinationRequest) actions.append(button('All evidence', () => onDestinationRequest('evidence')));
      evidenceItem.replaceChildren(loading, actions);
      evidenceItem.focus({ preventScroll: true });
      const current = () => registered(artifactId)?.path === record.path;
      if (!current()) { loading.textContent = 'This artifact is no longer registered.'; return; }
      try {
        const [preview, { registeredEvidenceReader }] = await Promise.all([
          adapter.previewArtifact(artifactId, { registered: true }), import('./evidence-view.mjs'),
        ]);
        if (!evidenceItem.contains(loading)) return;
        if (!current() || preview?.artifact_id !== artifactId || preview.source_path !== record.path) {
          loading.textContent = 'The preview does not match this registration.';
          return;
        }
        evidenceItem.prepend(registeredEvidenceReader(record, preview));
        loading.remove();
      } catch (error) {
        loading.textContent = `Evidence unavailable · ${error?.body?.code ?? error?.code ?? 'Could not load preview'}`;
      }
      actions.prepend(button('Refresh preview', enter));
    }
    return { id: `evidence:${artifactId}`, artifactId, title: record.path.split('/').at(-1),
      destination: 'evidence', content: evidenceItem, enter };
  }
  evidence.locationForArtifact = evidenceLocation;
  async function openEvidencePath(path) {
    const record = project.artifacts?.find(artifact => artifact.path === path);
    const enter = async () => (await evidence.activate())?.openPath(path);
    if (onOpenItem) {
      onOpenItem(record ? evidenceLocation(record.id) : { id: `evidence-path:${path}`, title: path.split('/').at(-1),
        destination: 'evidence', content: evidence.element, enter });
      return;
    }
    onDestinationRequest?.('evidence');
    await enter();
  }
  const research = createResearchView(project, { adapter, onOpenEvidence: openEvidencePath });
  const health = createHealthDestination({ adapter });
  const views = { project: projectView, plans, execution, git, evidence, research, health };
  return { views, evidenceLocation, openPlan(planId) { openPlanLocation(planId); }, refreshExecutionClock: execution.refreshClock, updateRun(next) {
    execution.updateRun(next);
    plans.updateRun(next);
  }, updateNativeWorkers(activity) {
    execution.updateNativeWorkers(activity);
  }, clearWorkflowRun() {
    execution.invalidateRunLinks();
    plans.updateRun(null);
  }, update(next) {
    project = next;
    for (const view of Object.values(views)) view?.update?.(next);
  } };
}
