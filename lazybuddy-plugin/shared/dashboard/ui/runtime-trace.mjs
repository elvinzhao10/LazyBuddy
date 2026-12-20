export const traceIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,159}$/.test(value)
  && !/^sk-[A-Za-z0-9_-]{20,}$/.test(value) ? value : null;
const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const time = value => {
  const at = timestamp(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

export function recentRuntimeTrace(observations = []) {
  const trace = [];
  let traceTotal = 0;
  for (let index = observations.length - 1; index >= 0; index--) {
    const observation = observations[index];
    const payload = observation.payload ?? {};
    const eventName = String(observation.event ?? '').replaceAll('_', '-');
    const explicit = payload.runtime_trace;
    const value = explicit && typeof explicit === 'object' ? explicit : payload;
    let kind = explicit?.kind;
    if (!kind && /tool-use/.test(eventName)) kind = value.server_name || /^mcp__/.test(value.tool_name ?? value.tool ?? '') ? 'mcp' : 'tool';
    if (!kind && /subagent-(start|stop)/.test(eventName)) kind = 'agent';
    if (!kind && /config-change|instructions-loaded/.test(eventName)) kind = 'settings';
    if (!kind && /^(stop-failure|context-compacted|pre-compact|session-start)$/.test(eventName)) kind = 'hook';
    if (!kind && observation.provenance?.kind === 'hook') kind = 'hook';
    if (!['tool', 'mcp', 'agent', 'skill', 'hook', 'settings'].includes(kind)) continue;
    traceTotal++;
    if (trace.length === 200) continue;
    trace.push({ kind, name: traceIdentifier(value.name ?? value.tool_name ?? value.tool ?? value.agent_type ?? value.agent_id ?? value.source) ?? traceIdentifier(observation.event) ?? 'unreported',
      task_id: traceIdentifier(value.task_id), attempt_id: traceIdentifier(value.attempt_id), worker_id: traceIdentifier(value.worker_id ?? value.agent_id),
      server: traceIdentifier(value.server_name), model: traceIdentifier(value.model), settings_profile: traceIdentifier(value.settings_profile),
      status: ['completed', 'failed', 'cancelled', 'started'].includes(value.status) ? value.status : /failure|denied/.test(observation.event) ? 'failed' : 'recorded',
      duration_ms: Number.isSafeInteger(value.duration_ms) && value.duration_ms >= 0 ? value.duration_ms : null,
      at: time(observation.provenance?.timestamp), event: traceIdentifier(observation.event),
      source_id: traceIdentifier(observation.provenance?.source_id), source_event_id: traceIdentifier(observation.provenance?.source_event_id),
      line: Number.isSafeInteger(observation.provenance?.line) ? observation.provenance.line : null });
  }
  return { trace, trace_total: traceTotal };
}
