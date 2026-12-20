import { button, element } from './components.mjs';
import { createExecutionView as createNestedExecutionView } from './execution-view.mjs';
import { liveAttemptTimeline, liveExecutionProjection } from './live-execution-model.mjs';
import { emptyState } from './project-view-primitives.mjs';
import { swarmModel } from './swarm-model.mjs';
import { createSwarmView } from './swarm-view.mjs';
import { recentRuntimeTrace } from './runtime-trace.mjs';

const READING_KEY = 'lazyseries-execution-reading-v1';
function readRunReading(scope) {
  let value;
  try { value = JSON.parse(globalThis.sessionStorage?.getItem(READING_KEY) ?? 'null'); } catch { /* Optional session storage. */ }
  if (value?.scope !== scope) {
    try { value = globalThis.history?.state?.[READING_KEY]; } catch { /* Optional tab history. */ }
  }
  return value?.scope === scope ? {
    scope,
    selectedId: typeof value.selectedId === 'string' ? value.selectedId : null,
    openGroups: ['attention', 'running', 'available'].filter(id => Array.isArray(value.openGroups) && value.openGroups.includes(id)),
    timelineDetailsOpen: value.timelineDetailsOpen === true,
  } : { scope, selectedId: null, openGroups: [], timelineDetailsOpen: false };
}

function writeRunReading(reading) {
  try {
    if (globalThis.sessionStorage) {
      globalThis.sessionStorage.setItem(READING_KEY, JSON.stringify(reading));
      return;
    }
  } catch { /* Fall back to the current tab history entry. */ }
  try {
    const tab = globalThis.history;
    tab?.replaceState({ ...tab.state, [READING_KEY]: reading }, '');
  } catch { /* The live view still works without persistence. */ }
}

export function createExecutionDestination({ runElement, runId, repositoryKey, runSnapshot: initialRunSnapshot,
  onRunUnavailable, onBackPlan, onOpenRunControls, onOpenItem, isLinkedPlan, onBackRun }) {
  const root = element('section', 'execution-live stack');
  const head = element('header', 'stack');
  const binding = element('p', 'meta');
  const content = element('div', 'stack');
  const nativeActivity = element('section', 'execution-native-activity stack');
  nativeActivity.hidden = true;
  head.append(binding);
  root.append(head, nativeActivity, content);
  let selection = null;
  let runSelection = null;
  let runSnapshot = initialRunSnapshot;
  let disconnected = false;
  let selectedTaskId = null;
  let nestedView = null;
  let nestedLevel = null;
  let projectionKey = null;
  let renderedClock = null;
  let clockTasks = null;
  let emptyKey = null;
  let controls;
  let openControls;
  let reading;
  let swarmView;
  let swarmSnapshot;
  let nativeActivityKey = null;

  function updateNativeWorkers(activity) {
    const workers = activity?.scope === 'project' && activity.state === 'observed' && Array.isArray(activity.workers)
      ? activity.workers.slice(0, 200) : [];
    const roles = activity?.scope === 'project' && activity.state === 'observed' && Array.isArray(activity.role_observations)
      ? activity.role_observations.slice(0, 200) : [];
    const key = JSON.stringify([workers, roles, activity?.total, activity?.role_total]);
    if (key === nativeActivityKey) return;
    nativeActivityKey = key;
    const wasOpen = nativeActivity.querySelector('details')?.open ?? true;
    const wasMoreOpen = nativeActivity.querySelector('.execution-native-more')?.open ?? false;
    const wasRoleMoreOpen = nativeActivity.querySelector('.execution-native-role-more')?.open ?? false;
    nativeActivity.hidden = workers.length === 0 && roles.length === 0;
    nativeActivity.replaceChildren();
    if (nativeActivity.hidden) return;
    nativeActivity.append(element('h3', '', 'Native agent activity'));
    const details = element('details', 'execution-native-details');
    details.open = wasOpen;
    const stopped = workers.filter(worker => worker.last_event === 'SubagentStop').length;
    const workerCount = activity.total ?? workers.length;
    const roleCount = activity.role_total ?? roles.length;
    const workerLabel = workers.length ? `${workerCount} recent worker${workerCount === 1 ? '' : 's'} · ${stopped} stopped` : '';
    const roleLabel = roles.length ? `${roleCount} recent session-role observation${roleCount === 1 ? '' : 's'}` : '';
    details.append(element('summary', '', [workerLabel, roleLabel].filter(Boolean).join(' · ')));
    details.append(element('p', 'meta', 'Recent project-wide observations. Start and stop events do not establish task ownership, current liveness, or completion.'));
    const counts = element('div', 'execution-native-counts');
    counts.append(element('span', 'execution-native-start-count', `${workers.length - stopped} start observed`),
      element('span', 'execution-native-stop-count', `${stopped} stop observed`));
    const bar = element('progress', 'execution-native-meter');
    bar.max = workers.length;
    bar.value = stopped;
    bar.setAttribute('aria-label', 'Recent native worker stop observations');
    if (workers.length) details.append(counts, bar);
    function workerGrid(entries) {
      const grid = element('div', 'execution-native-grid');
      for (const worker of entries) {
        const item = element('div', 'execution-native-worker');
        const label = element('strong', '', worker.agent_type);
        if (worker.agent_id) label.title = worker.agent_id;
        const status = element('span', 'execution-native-status', worker.last_event === 'SubagentStop' ? 'Stop observed' : 'Start observed');
        status.dataset.event = worker.last_event;
        const time = element('time', 'meta', new Date(worker.observed_at).toLocaleString());
        time.dateTime = worker.observed_at;
        item.append(label, status, time);
        grid.append(item);
      }
      return grid;
    }
    if (workers.length) details.append(workerGrid(workers.slice(0, 12)));
    if (workers.length > 12) {
      const more = element('details', 'execution-native-more');
      more.open = wasMoreOpen;
      more.append(element('summary', '', `Show ${workers.length - 12} more`), workerGrid(workers.slice(12)));
      details.append(more);
    }
    if (roles.length) {
      details.append(element('h4', '', 'Role activity'));
      details.append(element('p', 'meta', 'The host reports roles without individual child identities.'));
      details.append(workerGrid(roles.slice(0, 12)));
      if (roles.length > 12) {
        const more = element('details', 'execution-native-role-more');
        more.open = wasRoleMoreOpen;
        more.append(element('summary', '', `Show ${roles.length - 12} more role observations`), workerGrid(roles.slice(12)));
        details.append(more);
      }
    }
    nativeActivity.append(details);
  }

  function saveReading(update) {
    if (!reading) return;
    const next = { ...reading, ...update };
    if (next.selectedId === reading.selectedId && next.openGroups.join() === reading.openGroups.join()
      && next.timelineDetailsOpen === reading.timelineDetailsOpen) return;
    reading = next;
    writeRunReading(reading);
  }

  if (runElement && runId) {
    controls = element('details', 'panel stack execution-run-controls');
    controls.id = 'execution-run-controls-panel';
    const summary = element('summary', '', 'Run verification and plan editing controls');
    controls.append(summary, runElement);
    controls.addEventListener('toggle', () => {
      openControls.setAttribute('aria-expanded', String(controls.open));
      if (controls.open) onOpenRunControls?.();
    });
    openControls = button('Run controls', () => {
      controls.open = true; controls.scrollIntoView?.({ block: 'start' }); summary.focus?.();
    });
    openControls.className = 'execution-run-action';
    openControls.dataset.action = 'open-run-controls';
    openControls.setAttribute('aria-controls', controls.id);
    openControls.setAttribute('aria-expanded', 'false');
  }

  function matchesRun(link) {
    return !disconnected && runSnapshot?.freshness === 'snapshot' && Boolean(runId)
      && link?.runId === runId && runSnapshot.run_id === runId
      && Boolean(link.nativeProjectId) && link.nativeProjectId === runSnapshot.project_id;
  }

  function locationForRun(link) {
    if (!matchesRun(link) || link.taskId != null || link.attemptId != null) return null;
    const executionLink = { runId, nativeProjectId: link.nativeProjectId };
    if (link.planId && isLinkedPlan?.(link)) executionLink.planId = link.planId;
    return { id: `execution:${JSON.stringify([executionLink.nativeProjectId, runId, null, null, executionLink.planId ?? null])}`,
      title: `Run ${runId}`, destination: 'execution', content: root, executionLink,
      enter() {
        if (!matchesRun(executionLink)) { activate(); return false; }
        if (executionLink.planId && !isLinkedPlan(executionLink)) delete executionLink.planId;
        openRun(executionLink);
        return true;
      } };
  }

  function resolveTask(link) {
    if (!matchesRun(link) || !link.taskId) return null;
    const tasks = runSnapshot.tasks?.filter(task => task.id === link.taskId);
    if (tasks?.length !== 1) return null;
    if (link.attemptId != null) {
      const attempts = tasks[0].attempts?.filter(attempt => attempt.id === link.attemptId);
      if (attempts?.length !== 1 || (attempts[0].task_id != null && attempts[0].task_id !== link.taskId)) return null;
    }
    return tasks[0];
  }

  function inspect({ taskId, attemptId }) {
    selectedTaskId = attemptId ? taskId : null;
    render();
    nestedView.select(attemptId ?? taskId);
    const reader = nestedView.element.querySelector('.execution-item-inspector');
    if (reader) {
      reader.focus({ preventScroll: true });
      const scroll = root.closest?.('.lb-shell-main');
      if (scroll) scroll.scrollTop = 0;
    } else nestedView.focusNode(attemptId ?? taskId);
    return true;
  }

  function locationForTask(link) {
    const task = resolveTask(link);
    if (!task) return null;
    const { nativeProjectId, taskId, attemptId } = link;
    const executionLink = { runId, nativeProjectId, taskId };
    if (attemptId != null) executionLink.attemptId = attemptId;
    if (link.planId && isLinkedPlan?.(link)) executionLink.planId = link.planId;
    return { id: `execution:${JSON.stringify([nativeProjectId, runId, taskId, attemptId ?? null, executionLink.planId ?? null])}`,
      title: attemptId ? `${task.title} · ${attemptId}` : task.title, destination: 'execution', content: root, executionLink,
      enter() {
        if (!resolveTask(executionLink)) { activate(); return false; }
        selection = { ...executionLink };
        if (selection.planId && !isLinkedPlan(selection)) delete selection.planId;
        return inspect(selection);
      } };
  }

  function requestInspection({ taskId, attemptId }) {
    const item = onOpenItem && locationForTask({ runId, nativeProjectId: runSnapshot?.project_id,
      taskId, attemptId, planId: selection?.planId });
    if (item) { onOpenItem(item); return true; }
    const task = runSnapshot?.tasks?.find(entry => entry.id === taskId);
    if (runSnapshot?.run_id !== runId || !task || (attemptId != null && !task.attempts?.some(attempt => attempt.id === attemptId))) return false;
    return inspect({ taskId, attemptId });
  }

  function workerOverview() {
    if (runSnapshot !== swarmSnapshot) {
      const model = swarmModel(runSnapshot, recentRuntimeTrace(runSnapshot.observations));
      if (swarmView) swarmView.update(model);
      else swarmView = createSwarmView({ model, onAttemptSelect: requestInspection,
        onTaskSelect: taskId => requestInspection({ taskId }) });
      swarmSnapshot = runSnapshot;
    }
    return swarmView.element;
  }

  function updateClock(tasks, clock) {
    if (clock === renderedClock) return;
    nestedView.advanceTimelineClock(clock, () => liveAttemptTimeline(tasks, new Date(clock).toISOString()));
    renderedClock = clock;
  }

  function richExecution() {
    if (!runSnapshot || runSnapshot.run_id !== runId || !runSnapshot.tasks?.length) return null;
    if (repositoryKey && runSnapshot.project_id) {
      const scope = JSON.stringify([repositoryKey, runSnapshot.project_id, runId]);
      if (reading?.scope !== scope) {
        reading = readRunReading(scope);
        nestedView = null;
        selectedTaskId = null;
      }
    }
    if (selectedTaskId && !runSnapshot.tasks.some(task => task.id === selectedTaskId && task.attempts?.length)) selectedTaskId = null;
    const tasks = selectedTaskId ? runSnapshot.tasks.filter(task => task.id === selectedTaskId) : runSnapshot.tasks;
    const hasRunning = tasks.some(task => task.attempts?.some(attempt => attempt.execution === 'running'));
    // Keep the open-interval clock useful without rebuilding it on every poll.
    const clock = hasRunning ? Math.floor(Date.now() / 5000) * 5000 : null;
    const key = JSON.stringify([runSnapshot.project_id, runSnapshot.run_id, runSnapshot.revision, selection?.planId, selectedTaskId, tasks]);
    if (key === projectionKey && nestedView) {
      if (clock !== null) updateClock(tasks, clock);
      return nestedView.element;
    }
    const projection = liveExecutionProjection(runSnapshot, { taskId: selectedTaskId,
      ...(clock === null ? {} : { asOf: new Date(clock).toISOString() }) });
    const level = selectedTaskId ? 'task' : 'run';
    if (!nestedView || nestedLevel !== level) {
      nestedView = createNestedExecutionView({ document: projection.document, timeline: projection.timeline,
        headerAction: openControls,
        mode: typeof matchMedia === 'function' && matchMedia('(max-width: 48rem)').matches ? 'list' : 'graph',
        openTaskGroups: level === 'run' ? reading?.openGroups : undefined,
        openTimelineDetails: level === 'run' && reading?.timelineDetailsOpen,
        callbacks: {
          inspectedTask(nodeId) {
            if (selection === runSelection || nodeId !== (selection.attemptId ?? selection.taskId)) return null;
            return runSnapshot.tasks.find(task => task.id === selection.taskId);
          },
          onTaskGroupsChange(openGroups) { if (level === 'run') saveReading({ openGroups }); },
          onTimelineDetailsChange(timelineDetailsOpen) { if (level === 'run') saveReading({ timelineDetailsOpen }); },
          onNodeSelect({ nodeId }) {
            if (level === 'run' && onOpenItem && runSnapshot.tasks.some(task => task.id === nodeId)) {
              return requestInspection({ taskId: nodeId });
            }
            return false;
          },
          onSelect({ nodeId }) {
            if (level === 'run' && runSnapshot.tasks.some(task => task.id === nodeId)) saveReading({ selectedId: nodeId });
          },
          onDrill({ focusId }) { selectedTaskId = focusId; render(); },
          onAttemptSelect: requestInspection,
          canNavigate(crumb) { return crumb.level === 'batch' || (crumb.level === 'plan' && Boolean(selection?.planId && onBackPlan)); },
          onNavigate({ level: target }) {
            if (target === 'batch') {
              if (selection?.attemptId) {
                const run = onOpenItem && locationForRun({ runId, nativeProjectId: selection.nativeProjectId,
                  planId: selection.planId });
                if (run) onOpenItem(run);
                else if (onBackRun) onBackRun();
                else { selectedTaskId = null; render(); }
              } else { selectedTaskId = null; render(); }
            } else if (target === 'plan' && selection?.planId) onBackPlan?.(selection.planId);
          },
        } });
      nestedLevel = level;
      if (level === 'run' && runSnapshot.tasks.some(task => task.id === reading?.selectedId)) {
        nestedView.select(reading.selectedId);
      }
    } else {
      const focused = document.activeElement;
      const focusedId = nestedView.element.contains(focused)
        ? focused.dataset?.nodeId ?? focused.dataset?.attemptId : null;
      nestedView.applyUpdate(projection.document, projection.timeline);
      if (focusedId) nestedView.focusNode(focusedId);
    }
    projectionKey = key;
    renderedClock = clock;
    clockTasks = clock === null ? null : tasks;
    return nestedView.element;
  }

  function render() {
    const label = selection
      ? `Native run ${selection.runId}`
      : `Authenticated run dashboard · ${runId ?? 'no run binding'}`;
    if (binding.textContent !== label) binding.textContent = label;
    const mismatch = Boolean(selection && (selection.runId !== runId
      || (selection.nativeProjectId && selection.nativeProjectId !== runSnapshot?.project_id)));
    if (mismatch) {
      controls?.remove();
      openControls?.remove();
    } else if (controls && controls.parentNode !== root) {
      root.append(controls);
    }
    const rich = mismatch ? null : richExecution();
    if (!rich && !mismatch && openControls && openControls.parentNode !== head) head.append(openControls);
    head.hidden = Boolean(rich);
    if (rich) {
      const overview = workerOverview();
      const [first, last] = selection === runSelection ? [overview, rich] : [rich, overview];
      if (content.firstChild !== first || content.lastChild !== last) content.replaceChildren(first, last);
      emptyKey = null;
      return;
    }
    const key = mismatch ? JSON.stringify([selection.nativeProjectId, selection.runId]) : '';
    if (key === emptyKey) return;
    emptyKey = key;
    if (mismatch) {
      const project = selection.nativeProjectId ? ` in ${selection.nativeProjectId}` : '';
      content.replaceChildren(emptyState('Run not bound to this service', `Open the authenticated dashboard service for run ${selection.runId}${project} to inspect its tasks and verification records.`));
      onRunUnavailable?.(selection);
    } else content.replaceChildren(emptyState('No observed task execution', runId
      ? 'The bound native run has no task snapshot to project. Verification and plan controls remain available below.'
      : 'This service has no run projection. Project plans and documents remain available.'));
  }
  const openRun = next => {
    runSelection = next;
    selection = next;
    selectedTaskId = null;
    nestedView = null;
    nestedLevel = null;
    render();
    if (next?.taskId && runSnapshot?.run_id === next.runId && runSnapshot.project_id === next.nativeProjectId
      && runSnapshot.tasks.some(task => task.id === next.taskId)) nestedView?.select(next.taskId);
  };
  function activate() {
    if (selection !== runSelection) openRun(runSelection);
  }
  render(); return { element: root, locationForRun, locationForTask, activate,
    updateNativeWorkers,
    invalidateRunLinks() { disconnected = true; },
    updateRun(next) { disconnected = false; runSnapshot = next; render(); },
    refreshClock() {
      if (clockTasks && nestedView?.element.isConnected) updateClock(clockTasks, Math.floor(Date.now() / 5000) * 5000);
    },
    openRun };
}
