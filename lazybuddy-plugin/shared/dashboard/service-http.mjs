import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isArtifactPreviewRequest } from '../project/artifacts/registered-preview.mjs';
import { authorityFor } from './service-adapter.mjs';
import { parseContract } from './contracts/parse.mjs';
import { authentication, checkRequest, readBody } from './service-auth.mjs';
import { capture, decodeCursor, evidence } from './service-snapshot.mjs';
import { hash, safeRead, ServiceError } from './service-files.mjs';

const assetManifest = JSON.parse(readFileSync(new URL('./ui/asset-manifest.json', import.meta.url), 'utf8'));
const assets = new Map(assetManifest.assets.map(asset => [asset.route, [asset.file, asset.type]]));
const security = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'", connection: 'close' };
async function sendProject(response, request, value, readTelemetry) {
  const view = request.headers['x-dashboard-project-view'];
  if (view !== 'overview' && view !== 'poll') return send(response, value);
  const { project } = value;
  const sources = project.sources.map(source => ({
    ...source, observation: { ...source.observation, observed_at: undefined },
  }));
  const stable = { ...value, project: { ...project, sources } };
  const validator = request.headers['if-none-match'] ?? '';
  if (view === 'poll') return send(response, stable, 200, validator);
  let telemetry;
  try { telemetry = await readTelemetry(); }
  catch (error) { telemetry = { unavailable: true, code: projectFailure(error)?.code ?? 'TELEMETRY_READ_FAILED' }; }
  try { return send(response, { ...stable, telemetry: telemetry ? { ...telemetry, observed_at: undefined } : telemetry }, 200, validator); }
  catch (error) {
    if (error?.code !== 'RESPONSE_LIMIT') throw error;
    return send(response, value);
  }
}
function send(response, value, status = 200, ifNoneMatch) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
  if (bytes.length > 8 * 1024 * 1024) throw new ServiceError('RESPONSE_LIMIT', 503);
  const etag = ifNoneMatch === undefined ? null : '"' + hash(bytes) + '"';
  if (etag && (ifNoneMatch === '*' || ifNoneMatch.split(',').some(candidate => candidate.trim().replace(/^W\//, '') === etag))) {
    response.writeHead(304, { ...security, etag });
    response.end();
    return;
  }
  response.writeHead(status, { ...security, ...(etag ? { etag } : {}),
    'content-type': 'application/json', 'content-length': bytes.length });
  response.end(bytes);
}
function projectFailure(error) {
  if (error instanceof ServiceError && Number.isInteger(error.status) && error.status >= 400 && error.status <= 599) return error;
  if (error?.code === 'PROJECT_NOT_INITIALIZED') return new ServiceError(error.code, 404);
  if (error?.code === 'UNKNOWN_SOURCE' || error?.code === 'UNKNOWN_ARTIFACT') return new ServiceError(error.code, 404);
  if (typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,127}$/.test(error.code)) {
    return new ServiceError(error.code, 422);
  }
  return error;
}
export async function listen(options, control) {
  const auth = authentication(control.credential); const sockets = new Set(); let active = 0; let closing = false;
  let origin;
  const server = createServer({ maxHeaderSize: 8192 }, async (request, response) => {
    const deadline = setTimeout(() => response.destroy(), 48000);
    response.on('close', () => clearTimeout(deadline));
    response.setTimeout(5000, () => response.destroy());
    try {
      checkRequest(request, origin);
      if (closing || active >= 8) throw new ServiceError('SERVICE_BUSY', 503);
      active += 1;
      try {
        const asset = request.url?.startsWith('/?') ? '/' : request.url;
        if (request.method === 'GET' && assets.has(asset)) {
          if (!options.assetRoot) throw new ServiceError('UI_UNAVAILABLE', 503);
          const [name, type] = assets.get(asset); const bytes = await safeRead(options.assetRoot, name, 1024 * 1024);
          response.writeHead(200, { ...security, 'content-type': type, 'content-length': bytes.length }); response.end(bytes); return;
        }
        if (request.method === 'POST' && request.url === '/api/session') {
          auth.bootstrap(request); const body = await readBody(request);
          if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) throw new ServiceError('EMPTY_OBJECT_REQUIRED');
          send(response, auth.create()); return;
        }
        if (request.method === 'POST' && ['/internal/challenge', '/internal/stop'].includes(request.url)) {
          auth.bootstrap(request); const body = await readBody(request);
          if (body.instance !== control.identity.instance || typeof body.challenge !== 'string' || !/^[a-f0-9]{64}$/.test(body.challenge) || Object.keys(body).sort().join(',') !== 'challenge,instance') throw new ServiceError('IDENTITY_MISMATCH', 409);
          send(response, { identity: control.identity, challenge: body.challenge });
          if (request.url === '/internal/stop') { closing = true; setImmediate(() => close()); }
          return;
        }
        const actor = auth.session(request);
        if (request.method === 'POST' && request.url === '/api/history/query') {
          if (options.runId === null) throw new ServiceError('RUN_NOT_BOUND', 409);
          try { send(response, await authorityFor(options).readHistory(options, await readBody(request))); }
          catch (error) { throw new ServiceError(/^[A-Z_]+$/.test(error.message) ? error.message : 'HISTORY_UNAVAILABLE', 422); }
          return;
        }
        if (request.method === 'GET' && request.url === '/api/project') {
          try {
            const authority = authorityFor(options);
            const project = await authority.readProject(options, actor);
            await sendProject(response, request, { project }, () => authority.readProjectTelemetry(options, actor, project));
          }
          catch (error) { throw projectFailure(error); }
          return;
        }
        const detailRoute = { '/api/project/architecture': 'readProjectArchitecture',
          '/api/project/git': 'readProjectGit', '/api/project/evidence': 'readProjectEvidence',
          '/api/project/health': 'readProjectHealth', '/api/project/telemetry': 'readProjectTelemetry' }[request.url];
        if (request.method === 'GET' && detailRoute) {
          try { send(response, await authorityFor(options)[detailRoute](options, actor)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        const sourceRoute = /^\/api\/project\/sources\/((?:[A-Za-z0-9._:@-]|%[0-9A-Fa-f]{2}){1,768})$/.exec(request.url);
        if (request.method === 'GET' && sourceRoute) {
          let sourceId;
          try { sourceId = decodeURIComponent(sourceRoute[1]); } catch { throw new ServiceError('INVALID_SOURCE_ID'); }
          if (!/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(sourceId)) throw new ServiceError('INVALID_SOURCE_ID');
          try { send(response, await authorityFor(options).readProjectSource(options, actor, sourceId)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'POST' && request.url === '/api/project/commands') {
          const command = await readBody(request);
          if (!command || typeof command !== 'object' || Array.isArray(command)
            || command.project_id !== options.projectId) throw new ServiceError('COMMAND_BINDING_MISMATCH', 409);
          try {
            const result = await authorityFor(options).commandProject(options, actor, command);
            send(response, result, result.receipt?.status === 'conflict' ? 409 : 200);
          } catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'POST' && request.url === '/api/project/plan-transition-assessment') {
          const requestBody = await readBody(request);
          if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)
            || typeof requestBody.plan_id !== 'string' || typeof requestBody.to_lifecycle !== 'string'
            || (requestBody.payload !== undefined && (typeof requestBody.payload !== 'object' || Array.isArray(requestBody.payload)))) {
            throw new ServiceError('INVALID_TRANSITION_ASSESSMENT');
          }
          try { send(response, await authorityFor(options).assessProjectTransition(options, actor, requestBody)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'POST' && request.url === '/api/project/admission-recheck') {
          const requestBody = await readBody(request);
          if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)
            || Object.keys(requestBody).sort().join(',') !== 'facts,graphs,plan_id,task_id') {
            throw new ServiceError('INVALID_ADMISSION_RECHECK');
          }
          try { send(response, await authorityFor(options).recheckProjectAdmission(options, actor, requestBody)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'GET' && request.url === '/api/project/observations') {
          try { send(response, await authorityFor(options).readProjectObservations(options, actor)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'POST' && request.url === '/api/project/observations') {
          const requestBody = await readBody(request);
          if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)
            || Object.keys(requestBody).length !== 1 || !Array.isArray(requestBody.observations)) {
            throw new ServiceError('INVALID_OBSERVATION_BATCH');
          }
          try {
            send(response, await authorityFor(options).recordProjectObservations(options, actor, requestBody.observations));
          } catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'POST' && request.url === '/api/project/evidence/preview') {
          const requestBody = await readBody(request);
          if (!isArtifactPreviewRequest(requestBody)) throw new ServiceError('INVALID_ARTIFACT_ID');
          try { send(response, await authorityFor(options).readProjectEvidencePreview(options, actor, requestBody)); }
          catch (error) { throw projectFailure(error); }
          return;
        }
        if (request.method === 'GET' && ['/api/snapshot', '/api/updates'].includes(request.url)) {
          if (options.runId === null) throw new ServiceError('RUN_NOT_BOUND', 409);
          send(response, await capture(options, decodeCursor(request.headers['x-dashboard-cursor'])), 200,
            request.headers['if-none-match'] ?? ''); return;
        }
        if (request.method === 'GET' && /^\/api\/evidence\/[a-f0-9]{64}$/.test(request.url)) {
          if (options.runId === null) throw new ServiceError('RUN_NOT_BOUND', 409);
          const bytes = await evidence(options, request.url.slice('/api/evidence/'.length));
          response.writeHead(200, { ...security, 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="evidence.txt"', 'content-length': bytes.length }); response.end(bytes); return;
        }
        if (request.method === 'POST' && request.url === '/api/commands') {
          if (options.runId === null) throw new ServiceError('RUN_NOT_BOUND', 409);
          const command = parseContract('command', await readBody(request));
          const queued = command.operation.endsWith('_queued_plan');
          const runId = queued ? null : options.runId;
          if (command.target.project_id !== options.projectId || command.target.run_id !== runId) throw new ServiceError('COMMAND_BINDING_MISMATCH', 409);
          try {
            const result = await authorityFor(options).execute({ ...options, runId, actor, command });
            send(response, result, result.status === 'conflict' ? 409 : 200);
          } catch (error) {
            const current = await authorityFor(options).read(options);
            const reason = !queued && current.editability?.supported === false ? current.editability.reason :
              /^(?:(?:dashboard|queue): )?([A-Z_]+)(?: at \$.*)?$/.exec(error.code ?? '')?.[1] ?? 'AUTHORITY_REJECTED';
            send(response, { status: 'rejected', reason, revision: queued ? current.queue_revision : current.revision,
              plan_revision: queued ? 0 : current.plan_revision }, 422);
          }
          return;
        }
        throw new ServiceError('UNKNOWN_ROUTE', 404);
      } finally { active -= 1; }
    } catch (error) {
      const code = error instanceof ServiceError ? error.code : (typeof error.code === 'string' && /^[A-Z_]+$/.test(error.code) ? error.code : 'AUTHORITY_REJECTED');
      if (!response.headersSent && !response.destroyed) send(response, { status: 'rejected', code }, error instanceof ServiceError ? error.status : 422);
    }
  });
  server.maxConnections = 32; server.headersTimeout = 3000; server.requestTimeout = 3000; server.keepAliveTimeout = 1;
  server.on('connection', socket => { sockets.add(socket); socket.setTimeout(5000, () => socket.destroy()); socket.on('close', () => sockets.delete(socket)); });
  server.on('clientError', (_error, socket) => { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); });
  const bind = port => new Promise((resolve, reject) => {
    const onError = error => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
  try {
    await bind(options.recoveryPort ?? options.port);
  } catch (error) {
    if (options.recoveryPort === undefined || error.code !== 'EADDRINUSE') throw error;
    await bind(options.port);
  }
  origin = `http://127.0.0.1:${server.address().port}`;
  control.identity.port = server.address().port;
  async function close() {
    closing = true;
    const forced = setTimeout(() => { for (const socket of sockets) socket.destroy(); }, 2000);
    await new Promise(resolve => server.close(resolve)); clearTimeout(forced);
    while (active) await new Promise(resolve => setTimeout(resolve, 50));
    control.closed?.();
  }
  return { origin, close };
}
