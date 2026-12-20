import { createProject } from '../../shared/project/model.mjs';
import { assertProjectRegistry, assertProjectState } from '../../shared/project/contract.mjs';
import { projectSnapshot } from '../../shared/project/projection.mjs';

const LIMIT = 8 * 1024 * 1024;
const input = process.stdin[Symbol.asyncIterator]();
let remaining = Buffer.alloc(0);
let readState;

class ReducerError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function readBytes(size, allowEnd = false) {
  const chunks = []; let received = 0;
  while (received < size) {
    if (!remaining.length) {
      const next = await input.next();
      if (next.done) {
        if (allowEnd && received === 0) return null;
        throw new ReducerError('INVALID_JSON');
      }
      remaining = next.value;
    }
    const count = Math.min(size - received, remaining.length);
    chunks.push(remaining.subarray(0, count));
    remaining = remaining.subarray(count);
    received += count;
  }
  return Buffer.concat(chunks, size);
}

function reduce(request) {
  if (request.action === 'registry') return assertProjectRegistry(request.registry);
  if (request.action === 'create') return createProject(request.options);
  if (request.action === 'validate-read-state') {
    readState = undefined;
    readState = assertProjectState(request.state);
    return true;
  }
  if (request.action === 'snapshot') {
    if (readState === undefined) throw new ReducerError('READ_STATE_REQUIRED');
    const state = readState;
    readState = undefined;
    return projectSnapshot(state, request.context);
  }
  throw new ReducerError('INVALID_REDUCER_ACTION');
}

async function main() {
  for (;;) {
    const header = await readBytes(4, true);
    if (header === null) return;
    const size = header.readUInt32BE(0);
    if (size > LIMIT) throw new ReducerError('INPUT_TOO_LARGE');
    const bytes = await readBytes(size);
    let payload; let status = 0;
    try {
      let request;
      try { request = JSON.parse(bytes.toString('utf8')); }
      catch { throw new ReducerError('INVALID_JSON'); }
      payload = Buffer.from(JSON.stringify(reduce(request)), 'utf8');
      if (payload.length > LIMIT) throw new ReducerError('OUTPUT_TOO_LARGE');
    } catch (error) {
      status = 1;
      const code = typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{0,127}$/.test(error.code)
        ? error.code : 'PROJECT_COMMAND_FAILED';
      payload = Buffer.from(code, 'ascii');
    }
    const response = Buffer.alloc(5);
    response[0] = status;
    response.writeUInt32BE(payload.length, 1);
    await new Promise((resolve, reject) => {
      process.stdout.write(Buffer.concat([response, payload]), error => error ? reject(error) : resolve());
    });
  }
}

main().catch(() => { process.exitCode = 65; });
