import { traceIdentifier } from '../ui/runtime-trace.mjs';

export async function readNativeWorkers(projectRoot, source, safeRead) {
  const unavailable = { state: 'unavailable', scope: 'project', source, workers: [], total: 0 };
  let bytes;
  try { bytes = await safeRead(projectRoot, source, 1024 * 1024, true); }
  catch { return unavailable; }
  const latest = new Map();
  const roles = new Map();
  for (const line of bytes.toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (record?.completion_authority !== false || !['SubagentStart', 'SubagentStop'].includes(record.event)
      || !traceIdentifier(record.session_id) || !traceIdentifier(record.agent_type)) continue;
    const at = record.occurred_at;
    if (typeof at !== 'string' || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) continue;
    if (record.identity_scope === 'role' && record.agent_id === null) {
      const roleKey = `${record.session_id}\0${record.agent_type}`;
      if (roles.get(roleKey)?.observed_at > at) continue;
      roles.set(roleKey, { agent_type: record.agent_type, last_event: record.event, observed_at: at });
      continue;
    }
    if (!traceIdentifier(record.agent_id)) continue;
    const key = `${record.session_id}\0${record.agent_id}`;
    if (latest.get(key)?.observed_at > at) continue;
    latest.set(key, { agent_id: record.agent_id, agent_type: record.agent_type, last_event: record.event, observed_at: at });
  }
  if (!latest.size && !roles.size) return unavailable;
  const workers = [...latest.values()].sort((a, b) => b.observed_at.localeCompare(a.observed_at)).slice(0, 200);
  const roleObservations = [...roles.values()].sort((a, b) => b.observed_at.localeCompare(a.observed_at)).slice(0, 200);
  return { state: 'observed', scope: 'project', source, workers, total: latest.size,
    ...(roles.size ? { role_observations: roleObservations, role_total: roles.size } : {}) };
}
