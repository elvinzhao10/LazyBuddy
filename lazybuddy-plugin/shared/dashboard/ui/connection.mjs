export class DashboardRequestError extends Error {
  constructor(status, body) {
    super(body?.reason ?? body?.code ?? `HTTP_${status}`);
    this.name = 'DashboardRequestError';
    this.status = status;
    this.body = body;
  }
}

async function decode(response) {
  let body;
  try { body = await response.json(); } catch { body = { code: 'INVALID_RESPONSE' }; }
  if (!response.ok) throw new DashboardRequestError(response.status, body);
  return body;
}

const SESSION_KEY = 'lazyseries-dashboard-session-v1';

function currentSession(session) {
  return typeof session?.token === 'string' && /^[a-f0-9]{64}$/.test(session.token)
    && Number.isSafeInteger(session.expires_at) && session.expires_at > Date.now();
}

export function createDashboardConnection({ fetchImpl = globalThis.fetch, storage } = {}) {
  let token = null;
  let cursor = null;
  let runTag = null;
  const projectCache = new Map();
  const headers = extra => ({ authorization: `Bearer ${token}`, ...extra });
  function clearStoredSession() {
    try { storage?.removeItem(SESSION_KEY); } catch { /* storage unavailable */ }
  }
  return {
    get connected() { return Boolean(token); },
    restore() {
      try {
        const session = JSON.parse(storage?.getItem(SESSION_KEY) ?? 'null');
        if (currentSession(session)) {
          token = session.token;
          cursor = null;
          runTag = null;
          projectCache.clear();
          return true;
        }
      } catch { /* storage unavailable or invalid */ }
      clearStoredSession();
      return false;
    },
    async connect(accessKey) {
      if (typeof accessKey !== 'string' || !/^[a-f0-9]{64}$/.test(accessKey)) throw new DashboardRequestError(0, { code: 'INVALID_ACCESS_KEY' });
      const response = await fetchImpl('/api/session', { method: 'POST', headers: { 'content-type': 'application/json', 'x-dashboard-bootstrap': accessKey }, body: '{}' });
      const session = await decode(response); token = session.token; cursor = null; runTag = null; projectCache.clear();
      if (currentSession(session)) {
        try {
          storage?.setItem(SESSION_KEY, JSON.stringify({ token, expires_at: session.expires_at }));
        } catch { /* the in-memory session remains usable */ }
      }
      return session;
    },
    async snapshot() {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      const response = await fetchImpl('/api/snapshot', { headers: headers() });
      const value = await decode(response);
      cursor = value.cursor;
      runTag = response.headers?.get('etag') ?? null;
      return value;
    },
    async updates() {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      const response = await fetchImpl('/api/updates', { cache: 'no-store', headers: headers({
        ...(cursor ? { 'x-dashboard-cursor': cursor } : {}),
        ...(runTag ? { 'if-none-match': runTag } : {}),
      }) });
      if (response.status === 304 && runTag) return null;
      const value = await decode(response);
      cursor = value.cursor;
      runTag = response.headers?.get('etag') ?? null;
      return value;
    },
    async command(command) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      const response = await fetchImpl('/api/commands', { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(command) });
      return decode(response);
    },
    async project({ includeTelemetry = false } = {}) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      const view = includeTelemetry ? 'overview' : 'poll';
      const cached = projectCache.get(view);
      const requestedToken = token;
      const response = await fetchImpl('/api/project', { cache: 'no-store', headers: headers(
        { 'x-dashboard-project-view': view, ...(cached ? { 'if-none-match': cached.etag } : {}) },
      ) });
      if (response.status === 304 && cached) return cached.value;
      const value = await decode(response);
      const etag = response.headers?.get('etag');
      if (token === requestedToken && projectCache.get(view) === cached) {
        if (etag) projectCache.set(view, { etag, value });
        else projectCache.delete(view);
      }
      return value;
    },
    async historyQuery(request) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      return decode(await fetchImpl('/api/history/query', { method: 'POST', headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(request) }));
    },
    async projectDetail(kind) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      if (!['architecture', 'git', 'evidence', 'health', 'telemetry'].includes(kind)) throw new DashboardRequestError(0, { code: 'INVALID_PROJECT_DETAIL' });
      return decode(await fetchImpl(`/api/project/${kind}`, { headers: headers() }));
    },
    async projectSource(sourceId) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      if (typeof sourceId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(sourceId)) {
        throw new DashboardRequestError(0, { code: 'INVALID_SOURCE_ID' });
      }
      return decode(await fetchImpl(`/api/project/sources/${encodeURIComponent(sourceId)}`, { headers: headers() }));
    },
    async projectCommand(command) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      return decode(await fetchImpl('/api/project/commands', { method: 'POST',
        headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(command) }));
    },
    async assessProjectTransition(request) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      return decode(await fetchImpl('/api/project/plan-transition-assessment', { method: 'POST',
        headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(request) }));
    },
    async projectEvidencePreview(artifactId, { registered = false } = {}) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      if (typeof artifactId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(artifactId)) {
        throw new DashboardRequestError(0, { code: 'INVALID_ARTIFACT_ID' });
      }
      const request = { artifact_id: artifactId };
      if (registered === true) request.registered = true;
      return decode(await fetchImpl('/api/project/evidence/preview', { method: 'POST',
        headers: headers({ 'content-type': 'application/json' }), body: JSON.stringify(request) }));
    },
    async evidence(path) {
      if (!token) throw new DashboardRequestError(0, { code: 'NOT_CONNECTED' });
      if (typeof path !== 'string' || !/^\/api\/evidence\/[a-f0-9]{64}$/.test(path)) throw new DashboardRequestError(0, { code: 'INVALID_EVIDENCE_PATH' });
      const response = await fetchImpl(path, { headers: headers() });
      if (!response.ok) throw new DashboardRequestError(response.status, await response.json().catch(() => ({ code: 'INVALID_RESPONSE' })));
      return response.blob();
    },
    disconnect() { token = null; cursor = null; runTag = null; projectCache.clear(); clearStoredSession(); },
  };
}
