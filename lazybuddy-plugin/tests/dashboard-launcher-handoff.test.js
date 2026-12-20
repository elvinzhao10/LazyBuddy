'use strict';
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const vm = require('node:vm');
const test = require('node:test');
const plugin = path.resolve(__dirname, '..');
const product = 'lazybuddy';
const server = path.join(plugin, 'mcp/status-dashboard/server.sh');
const locator = `.${product}/dashboard/${'a'.repeat(64)}/credential`;

function card() {
  const nodes = new Map();
  const listeners = new Map();
  const sent = [];
  const host = { postMessage: message => sent.push(message) };
  const window = { parent: host, addEventListener: (name, callback) => listeners.set(name, callback) };
  const document = { documentElement: { dataset: {} }, querySelector: () => ({ offsetWidth: 390, offsetHeight: 300 }),
    getElementById: id => {
      if (!nodes.has(id)) nodes.set(id, { hidden: true, value: '', textContent: '', disabled: false,
        addEventListener(name, callback) { this[name] = callback; } });
      return nodes.get(id);
    } };
  const html = fs.readFileSync(process.env.DASHBOARD_TEST_CARD || path.join(plugin, 'mcp/status-dashboard/dashboard-launcher.html'), 'utf8');
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], { window, document,
    setTimeout: () => 1, clearTimeout() {}, ResizeObserver: class { observe() {} disconnect() {} } });
  const receive = message => listeners.get('message')({ data: { jsonrpc: '2.0', ...message }, source: host, origin: 'https://host.example' });
  receive({ id: 1, result: { protocolVersion: '2026-01-26', hostCapabilities: { openLinks: {} } } });
  return { nodes, sent, receive };
}

test('launcher preserves manual fallback when host denies ui/open-link', () => {
  const { nodes, sent, receive } = card();
  receive({ method: 'ui/notifications/tool-result', params: { structuredContent: { url: 'http://127.0.0.1:41321', scope: 'project', credential_file: locator } } });
  nodes.get('open').click({ isTrusted: true });
  receive({ id: sent.at(-1).id, result: { isError: true } });
  assert.match(nodes.get('status').textContent, /[Pp]aste this address/);
  assert.doesNotMatch(nodes.get('status').textContent, /accepted|sent/);
  assert.equal(nodes.get('address').value, 'http://127.0.0.1:41321');
  assert.equal(nodes.get('open').disabled, false);
});

test('launcher accepts scoped locators and legacy replay but rejects unsafe supplied locators', () => {
  const { nodes, receive } = card();
  const result = structuredContent => receive({ method: 'ui/notifications/tool-result', params: { structuredContent } });
  const data = { url: 'http://127.0.0.1:41321', scope: 'run' };
  result({ ...data, credential_file: locator });
  assert.equal(nodes.get('credential-file').textContent, locator);
  assert.equal(nodes.get('credential').hidden, false);
  result(data);
  assert.equal(nodes.get('entry').hidden, false);
  assert.equal(nodes.get('credential').hidden, true);
  assert.match(nodes.get('status').textContent, /again to find its key file/);
  for (const credential_file of [`/tmp/${locator}`, `../${locator}`, `${locator}\n`, `${locator}?key=secret`, null, locator.replace(product, 'foreign')]) {
    result({ ...data, credential_file });
    assert.equal(nodes.get('entry').hidden, true, String(credential_file));
    assert.equal(nodes.get('credential-file').textContent, '');
  }
});

test('stdio launcher returns only a protected relative locator from authenticated project startup', { timeout: 60000 }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${product}-launcher-`)));
  const env = { ...process.env, CWD: root, CODEBUDDY_PLUGIN_ROOT: plugin, CLAUDE_PLUGIN_ROOT: plugin,
    LAZYBUDDY_MCP_MODE: 'orchestrated', LAZYZCODE_MCP_MODE: 'orchestrated', LAZYZCODE_MCP_DASHBOARD_ONLY: '0' };
  const projectId = 'project:launcher-test';
  const init = spawnSync(process.execPath, [path.join(plugin, 'shared/project/cli.mjs'), 'init',
    '--project-root', root, '--project-id', projectId, '--actor', 'test:launcher'], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(init.status, 0, init.stderr);
  const child = spawn('bash', [server], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = readline.createInterface({ input: child.stdout });
  const replies = lines[Symbol.asyncIterator]();
  let nextId = 0;
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  async function request(method, params) {
    const id = ++nextId;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const line = await replies.next();
    assert.equal(line.done, false, stderr);
    const response = JSON.parse(line.value);
    assert.equal(response.id, id);
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return response.result;
  }
  try {
    await request('initialize', { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } });
    const listed = await request('tools/list', {});
    assert.equal(listed.tools.filter(tool => tool.name === 'open_dashboard').length, 1);
    const opened = await request('tools/call', { name: 'open_dashboard', arguments: { project_id: projectId } });
    assert.deepEqual(Object.keys(opened.structuredContent).sort(), ['credential_file', 'scope', 'url']);
    const data = opened.structuredContent;
    assert.equal(data.scope, 'project');
    assert.match(data.credential_file, new RegExp(`^\\.${product}/dashboard/[a-f0-9]{64}/credential$`));
    assert.match(data.url, /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/);
    const keyPath = path.join(root, data.credential_file);
    assert.equal(fs.statSync(keyPath).mode & 0o777, 0o600);
    const key = fs.readFileSync(keyPath, 'utf8').trim();
    assert.ok(key.length > 0);
    assert.equal(JSON.stringify(opened).includes(key), false);
    assert.equal(JSON.stringify(opened).includes(root), false);
    const status = await request('tools/call', { name: 'dashboard_service', arguments: { action: 'status', project_id: projectId } });
    const current = JSON.parse(status.content[0].text);
    assert.equal(current.url, data.url);
    assert.equal(current.credential_file, keyPath);
    assert.equal((await fetch(data.url + '/api/project')).status, 401);
    const stopped = await request('tools/call', { name: 'dashboard_service', arguments: { action: 'stop', project_id: projectId } });
    assert.equal(JSON.parse(stopped.content[0].text).status, 'stopped');
  } finally {
    child.stdin.end();
    lines.close();
    child.kill();
    const service = product === 'lazybuddy' ? 'shared/dashboard/service.mjs' : 'shared/dashboard-host/cli.mjs';
    spawnSync(process.execPath, [path.join(plugin, service), 'stop', '--project-root', root, '--project-id', projectId], { env, timeout: 55000 });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('launcher reply rejects credentials outside the authenticated workspace', () => {
  const source = fs.readFileSync(server, 'utf8');
  const reply = source.slice(source.indexOf('reply_dashboard_app()')).match(/<<'PYEOF'\n([\s\S]*?)\nPYEOF/)[1];
  const root = '/tmp/launcher-workspace';
  const value = { url: 'http://127.0.0.1:41321', identity: { projectRoot: root, runId: null }, credential_file: root + '/' + locator };
  function render(data) {
    const result = spawnSync('python3', ['-', '1', JSON.stringify(data), 'ui://' + product + '/dashboard-launcher', root], { input: reply, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.equal(render(value).result.structuredContent.credential_file, locator);
  for (const credential_file of [locator, '/outside/' + locator, root + '/../' + locator, value.credential_file + '\n', null]) {
    assert.equal(render({ ...value, credential_file }).error.code, -32603);
  }
  assert.equal(render({ ...value, identity: { projectRoot: '/outside', runId: null } }).error.code, -32603);
});
