import { createDashboardConnection } from './connection.mjs';
import { installNativeExperience } from './components.mjs';
import { createLiveProjectAdapter } from './live-project-adapter.mjs';
import { displayProjectName } from './project-view-primitives.mjs';

function sessionStorageIfAvailable() {
  try { return window.sessionStorage; } catch { return undefined; }
}
const connection = createDashboardConnection({ storage: sessionStorageIfAvailable() });
const connectionStatus = document.querySelector('[data-testid="connection-status"]');
const connectForm = document.querySelector('#connect-form');
const accessKey = document.querySelector('[data-testid="access-key"]');
const tabs = document.querySelector('#view-tabs');
const runDashboard = document.querySelector('#run-dashboard');
const runLoading = document.querySelector('#run-loading');
const projectRoot = document.querySelector('#project-root');
const evidencePreview = document.querySelector('#evidence-preview'); let evidenceObjectUrl = null;
const roots = { work: document.querySelector('#work-root'), verification: document.querySelector('#verification-root'), editing: document.querySelector('#editing-root') };
const RUN_REFRESH_MS = 700;
const PROJECT_REFRESH_MS = 5000;
const IDLE_PROJECT_REFRESH_MS = 10000;
let envelope; let work; let verification; let inspector; let editor; let pollTimer; let pollPending = false;
let runControlsPending;
let unchangedRunPolls = 0;
let pageActive = true;
let bootstrapPending = false;
let bootstrapped = false;
let projectShell; let projectViews; let projectReadPending = null; let projectReadAt = 0;
let projectRefreshMs = PROJECT_REFRESH_MS;
let projectDestination = 'overview';
let renderedProject;
let renderedTelemetry;
let runBound = true;
const projectAdapter = createLiveProjectAdapter({ connection });
let resumeField = null;
let lastFocusedField = null; // V2-T8: the focused editor field remembered before the disconnect read-only pass blurs it
const viewContext = { connection: 'disconnected' };
function storedValue(storage, key, value) {
  try {
    if (value === undefined) return window[storage].getItem(key);
    window[storage].setItem(key, value);
  } catch { return null; }
}
let savedDraft = null;
try { savedDraft = JSON.parse(storedValue('sessionStorage', 'lazybuddy-draft')); } catch { /* ignore invalid drafts */ }
const evidenceHref = evidence => {
  const reference = envelope?.evidence.find(item => item.path === evidence.path && (!evidence.sha256 || item.sha256 === evidence.sha256));
  return reference && !reference.unavailable_reason ? `/api/evidence/${reference.id}` : '#';
};
async function openEvidence(evidence, href) {
  try {
    const blob = await connection.evidence(new URL(href, location.href).pathname); if (evidenceObjectUrl) URL.revokeObjectURL(evidenceObjectUrl); evidenceObjectUrl = URL.createObjectURL(blob);
    evidencePreview.querySelector('[data-evidence-name]').textContent = evidence.path; evidencePreview.querySelector('pre').textContent = await blob.text();
    evidencePreview.querySelector('[data-action="download-evidence"]').href = evidenceObjectUrl; evidencePreview.showModal();
  } catch (error) { state(`Evidence unavailable · ${error.message}`, 'failed'); }
}
evidencePreview.querySelector('[data-action="close-evidence"]').addEventListener('click', () => evidencePreview.close());
function state(label, value = 'neutral') {
  if (connectionStatus.textContent !== label) connectionStatus.textContent = label;
  connectionStatus.dataset.state = value;
  connectionStatus.title = label;
}
function showConnectForm(visible) {
  connectForm.hidden = !visible;
  if (visible) connectForm.before(connectionStatus);
  else projectShell?.element.querySelector('.lb-topbar-lead')?.append(connectionStatus);
}

function showView(name) {
  for (const [key, root] of Object.entries(roots)) root.hidden = key !== name;
  for (const key of Object.keys(roots)) document.querySelector(`#${key}-tab`).setAttribute('aria-pressed', String(key === name));
}
for (const name of Object.keys(roots)) document.querySelector(`#${name}-tab`).addEventListener('click', () => showView(name));
function openRunControls() {
  if (!envelope || work || runControlsPending) return runControlsPending;
  runDashboard.hidden = false;
  runLoading.hidden = false;
  runLoading.textContent = 'Loading run controls…';
  runControlsPending = (async () => {
    const [{ createPlanningEditor }, { createTaskInspector }, { createVerificationView }, { createWorkView }] =
      await Promise.all([import('./editing.mjs'), import('./inspector-view.mjs'),
        import('./verification-view.mjs'), import('./work-view.mjs')]);
    const snapshot = envelope.snapshot;
    const saved = storedValue('localStorage', 'lazybuddy-work-mode'); const mode = matchMedia('(max-width: 44rem)').matches ? 'list' : (saved === 'list' ? 'list' : 'graph');
    inspector = createTaskInspector({ snapshot, context: { evidenceHref, openEvidence } }); document.body.append(inspector.element);
    editor = createPlanningEditor({ snapshot, initialDraft: savedDraft, onDraftChange: draft => storedValue('sessionStorage', 'lazybuddy-draft', JSON.stringify(draft)),
      onCommand: async command => { const result = await connection.command(command); refreshSoon(80); return result; } });
    const callbacks = { onSelect({ taskId, trigger }) { editor.select(taskId); inspector.open(taskId, trigger); }, onLayoutChange() { state('Layout changed locally. No authority command sent.', 'neutral'); }, onModeChange({ mode: nextMode }) { storedValue('localStorage', 'lazybuddy-work-mode', nextMode); } };
    work = createWorkView({ snapshot, callbacks, context: { ...viewContext, mode } });
    verification = createVerificationView({ snapshot, callbacks, context: { evidenceHref, openEvidence },
      onHistoryQuery: request => connection.historyQuery(request),
      onCommand: async command => { const result = await connection.command(command); refreshSoon(80); return result; } });
    roots.work.append(work.element); roots.verification.append(verification.element); roots.editing.append(editor.element);
    updateRunControls();
    tabs.hidden = false;
    runLoading.hidden = true;
  })().catch(() => {
    runLoading.textContent = 'Run controls could not load. Reload the dashboard to retry.';
  }).finally(() => { runControlsPending = null; });
  return runControlsPending;
}
function updateRunControls() {
  if (!work) return;
  const { snapshot, editability } = envelope;
  const readOnlyReason = viewContext.connection !== 'connected' ? 'DISCONNECTED'
    : editability?.supported === false ? editability.reason : null;
  work.update(snapshot, viewContext);
  inspector.update(snapshot);
  editor.update(snapshot, { readOnlyReason });
  verification.update(snapshot, { readOnlyReason });
}
function apply(next) {
  envelope = next; viewContext.connection = 'connected'; state(`Connected · revision ${next.snapshot.revision}`, 'verified');
  updateRunControls();
  projectViews?.updateRun(next.snapshot);
}
async function refreshProject({ force = false } = {}) {
  if (projectReadPending) return projectReadPending;
  if (!force && Date.now() - projectReadAt < PROJECT_REFRESH_MS) return projectAdapter.current;
  projectReadPending = (async () => {
    const telemetryDestination = () => projectDestination === 'overview' || projectDestination === 'execution';
    const includeTelemetry = telemetryDestination();
    const project = await projectAdapter.read({ includeTelemetry });
    projectReadAt = !includeTelemetry && telemetryDestination() ? 0 : Date.now();
    const telemetry = projectAdapter.bundle()?.telemetry;
    const unchanged = project && projectShell && project === renderedProject && telemetry === renderedTelemetry;
    projectRefreshMs = !runBound && unchanged ? IDLE_PROJECT_REFRESH_MS : PROJECT_REFRESH_MS;
    if (unchanged) return project;
    if (project) document.title = `${project.runtime} · ${displayProjectName(projectAdapter.bundle().project_name, project.project_id)}`.slice(0, 160);
    if (!projectShell || (project && !projectViews)) {
      const [shellModule, liveViews] = await Promise.all([
        projectShell ? null : import('./project-shell.mjs'),
        project ? import('./project-live-views.mjs') : null,
      ]);
      if (liveViews) {
        const { createLiveProjectViews } = liveViews;
        projectViews = createLiveProjectViews({ project, adapter: projectAdapter, runElement: runDashboard,
          runId: envelope?.snapshot?.run_id ?? null, runSnapshot: envelope?.snapshot ?? null,
          onOpenRunControls: openRunControls,
          onDestinationRequest: destination => projectShell?.selectDestination(destination),
          onOpenItem: item => projectShell?.openItem(item),
          onOpenPlan: (planId, options) => projectShell?.openPlan(planId, options),
          onReturnToPlans: fromList => {
            if (fromList && projectShell?.goBack()) return;
            projectShell?.selectDestination('plans', { push: false });
          } });
        projectViews.updateNativeWorkers(telemetry?.native_workers);
      }
      if (projectShell) {
        projectShell.setViews(projectViews.views, { name: project.runtime });
        renderedProject = project;
        renderedTelemetry = telemetry;
        return project;
      }
      projectShell = shellModule.createProjectShell({ projectionProvider: () => projectAdapter.bundle(), product: { name: project?.runtime ?? 'LazySeries' },
        statusElement: connectionStatus,
        views: projectViews?.views ?? {}, callbacks: { onDestinationChange({ destination }) {
          if (destination === projectDestination) return;
          projectDestination = destination;
          if (destination === 'overview' || destination === 'execution') {
            projectReadAt = 0;
            refreshSoon();
          }
        }, onPlanDrill({ nodeId, drill }) {
          const planId = projectAdapter.current?.plans.some(plan => plan.id === nodeId) ? nodeId : drill;
          if (planId) projectShell.openPlan(planId);
        } } });
      projectRoot.replaceChildren(projectShell.element);
      // V2-T1: the shell renders its own compact icon top bar (theme
      // icon-toggle, dock trigger, rail collapse); the legacy header #theme
      // select is suppressed by the shell while the frame exists, and no
      // density control re-homes anywhere — density follows the rail.
    } else {
      projectViews?.updateNativeWorkers(telemetry?.native_workers);
      projectShell.update();
    }
    renderedProject = project;
    renderedTelemetry = telemetry;
    if (!project && runBound) {
      if (!runDashboard.isConnected) projectRoot.after(runDashboard);
      await openRunControls();
    }
    return project;
  })().finally(() => { projectReadPending = null; });
  return projectReadPending;
}
function schedule(delay) {
  clearTimeout(pollTimer);
  if (pageActive && !document.hidden && connection.connected) {
    pollTimer = setTimeout(() => bootstrapped ? poll() : connectDashboard(), delay);
  }
}
function refreshSoon(delay = 0) {
  unchangedRunPolls = 0;
  projectRefreshMs = PROJECT_REFRESH_MS;
  schedule(delay);
}
function showRetry(message) {
  unchangedRunPolls = 0;
  projectRefreshMs = PROJECT_REFRESH_MS;
  viewContext.connection = 'disconnected';
  projectViews?.clearWorkflowRun();
  state(message, 'attention');
  const focusedField = document.activeElement?.dataset?.field ?? null;
  if (focusedField) lastFocusedField = focusedField;
  updateRunControls();
}
async function poll() {
  if (pollPending || !pageActive || document.hidden || !connection.connected) return;
  pollPending = true;
  try {
    if (runBound) {
      const update = await connection.updates();
      const next = update ?? envelope;
      const unchanged = Boolean(next.cursor) && next.cursor === envelope?.cursor && next.snapshot.freshness === 'snapshot';
      unchangedRunPolls = unchanged ? Math.min(unchangedRunPolls + 1, 6) : 0;
      if (update || viewContext.connection !== 'connected') apply(next);
      else projectViews?.refreshExecutionClock();
    }
    await refreshProject({ force: !runBound });
    if (!runBound) { viewContext.connection = 'connected'; state('Connected', 'verified'); }
    const runDelay = RUN_REFRESH_MS * (2 ** Math.floor(unchangedRunPolls / 3));
    const projectDelay = Math.max(0, projectReadAt + projectRefreshMs - Date.now());
    schedule(runBound ? Math.min(runDelay, projectDelay) : projectDelay);
  }
  catch (error) {
    showRetry(`Disconnected · last observation retained · ${error.message}`);
    if (error.status === 401) {
      bootstrapped = false;
      resumeField = lastFocusedField ?? resumeField;
      connection.disconnect();
      showConnectForm(true);
      state('Session expired · reconnect with your access key', 'failed');
      accessKey.focus();
    }
    schedule(1200);
  } finally { pollPending = false; }
}
async function connectDashboard(key) {
  if (bootstrapPending) return;
  bootstrapPending = true;
  clearTimeout(pollTimer);
  const restoring = key === undefined;
  state(restoring ? 'Restoring session…' : 'Connecting…', 'active');
  try {
    if (!restoring) await connection.connect(key);
    showConnectForm(false);
    try { apply(await connection.snapshot()); runBound = true; }
    catch (error) {
      if (error.body?.code !== 'RUN_NOT_BOUND') throw error;
      runBound = false; viewContext.connection = 'connected'; runDashboard.hidden = true;
      state('Connected', 'verified');
    }
    await refreshProject({ force: true });
    bootstrapped = true;
    if (resumeField) document.querySelector(`[data-field="${CSS.escape(resumeField)}"]`)?.focus();
    resumeField = null; lastFocusedField = null; refreshSoon(runBound ? RUN_REFRESH_MS : PROJECT_REFRESH_MS);
  }
  catch (error) {
    if (connection.connected && error.status !== 401) {
      showRetry(`Reconnecting… · ${error.message}`);
      schedule(1200);
      return;
    }
    bootstrapped = false;
    resumeField = lastFocusedField ?? resumeField;
    showRetry('Disconnected');
    connection.disconnect();
    showConnectForm(true);
    state(error.status === 401 && restoring ? 'Session expired · reconnect with your access key' : `Connection rejected · ${error.message}`, 'failed');
    accessKey.focus();
  } finally { bootstrapPending = false; }
}
connectForm.addEventListener('submit', event => {
  event.preventDefault();
  if (bootstrapPending || connection.connected) return;
  const key = accessKey.value;
  accessKey.value = '';
  void connectDashboard(key);
});
const systemTheme = matchMedia('(prefers-color-scheme: dark)'); const theme = document.querySelector('#theme');
function applyTheme() { document.documentElement.dataset.theme = theme.value === 'system' ? (systemTheme.matches ? 'dark' : 'light') : theme.value; }
theme.addEventListener('change', applyTheme); systemTheme.addEventListener('change', applyTheme);
document.addEventListener('visibilitychange', () => refreshSoon());
window.addEventListener('focus', () => {
  if (!runBound && projectRefreshMs === IDLE_PROJECT_REFRESH_MS) refreshSoon();
});
window.addEventListener('pageshow', event => {
  pageActive = true;
  if (event.persisted) refreshSoon();
});
window.addEventListener('pagehide', event => {
  pageActive = false;
  clearTimeout(pollTimer);
  if (!event.persisted && evidenceObjectUrl) URL.revokeObjectURL(evidenceObjectUrl);
  if (editor?.getState().dirty) storedValue('sessionStorage', 'lazybuddy-draft', JSON.stringify(editor.getState()));
});
installNativeExperience(); // T11 native layer: focus system, tooltips (idempotent with theme-init; V2-T1: no density control)
if (connection.restore()) void connectDashboard();
document.documentElement.dataset.dashboardReady = 'true';
