const executionStates = Object.freeze({
  running: { state: 'active', label: 'Running' },
  finished: { state: 'neutral', label: 'Finished' },
  failed: { state: 'failed', label: 'Failed' },
  cancelled: { state: 'neutral', label: 'Cancelled' },
  not_started: { state: 'neutral', label: 'Not started' },
});

export function swarmModel(snapshot, { trace = [], trace_total = trace.length } = {}) {
  const tasks = snapshot?.tasks ?? [];
  const byTask = new Map(tasks.map(task => [task.id, task]));
  const workers = new Map();
  const counts = { recorded: 0, active: 0, attempts: 0, finished: 0, failed: 0, cancelled: 0, unreported: 0 };
  const distribution = { running: 0, finished: 0, failed: 0, cancelled: 0, other: 0 };
  for (const task of tasks) for (const attempt of task.attempts ?? []) {
    counts.attempts += 1;
    const state = Object.hasOwn(distribution, attempt.execution) ? attempt.execution : 'other';
    distribution[state] += 1;
    if (['finished', 'failed', 'cancelled'].includes(attempt.execution)) counts[attempt.execution] += 1;
    if (typeof attempt.worker_id !== 'string' || !attempt.worker_id.trim()) {
      counts.unreported += 1;
      continue;
    }
    if (!workers.has(attempt.worker_id)) workers.set(attempt.worker_id, { id: attempt.worker_id, active: false, attempts: [], activity: [] });
    const worker = workers.get(attempt.worker_id);
    worker.active ||= attempt.execution === 'running';
    const parentId = typeof attempt.parent_task_id === 'string' && attempt.parent_task_id ? attempt.parent_task_id : null;
    worker.attempts.push({
      id: attempt.id, taskId: task.id, taskTitle: task.title,
      execution: executionStates[attempt.execution] ?? { state: 'unavailable', label: 'Execution unreported' },
      parent: parentId ? { id: parentId, title: byTask.get(parentId)?.title ?? parentId, available: byTask.has(parentId) } : null,
    });
  }
  const ordered = [...workers.values()].sort((a, b) => Number(b.active) - Number(a.active));
  for (const worker of ordered) worker.attempts.sort((a, b) => Number(b.execution.state === 'active') - Number(a.execution.state === 'active'));
  counts.recorded = ordered.length;
  counts.active = ordered.filter(worker => worker.active).length;
  const activity = { tool: 0, mcp: 0, skill: 0, unlinked: 0, retained: trace.length, total: trace_total };
  for (const event of trace) {
    if (!['tool', 'mcp', 'skill'].includes(event.kind)) continue;
    const worker = workers.get(event.worker_id);
    const matches = worker?.attempts.some(attempt => (!event.task_id || event.task_id === attempt.taskId)
      && (!event.attempt_id || event.attempt_id === attempt.id));
    if (!matches) { activity.unlinked += 1; continue; }
    worker.activity.push({ kind: event.kind, name: event.name, server: event.server,
      status: event.status, at: event.at, duration_ms: event.duration_ms });
    activity[event.kind] += 1;
  }
  return { workers: ordered, counts, activity, distribution };
}
