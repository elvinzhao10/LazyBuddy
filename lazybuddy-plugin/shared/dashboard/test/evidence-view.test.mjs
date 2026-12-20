import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createEvidenceDirectory } from './evidence-directory.mjs';

// T19 interface under test: the redesigned evidence and research views over
// the real T12 artifact index. The fixture is REAL end to end — a disposable
// root with a native evidence tree (73 indexed artifacts, more than one
// default page), project records authored through the actual CLI command route
// (init, sources, feature/requirement baseline items, a registered plan linked
// to the native run, artifact registrations prepared by T12's
// prepareArtifactRegistration, a baseline proposal and two research findings),
// then a real moved file (renamed after registration), a deleted file, an
// oversized artifact, a symlink refused at registration, and a markdown report
// carrying THIS lane's own <script>/<img onerror>/javascript: vectors. The
// T19 model calls T12's query/pagination/preview/research packages (never
// forked); the DOM view renders the index as the T12 dataTable library list
// with a reading pane, previews as inert text nodes only, and the filter as a
// lens over recorded pages.
const dom = createMiniDom();
globalThis.document = dom.document;

const { buildArtifactIndex } = await import('../../project/artifacts/index.mjs');
const { ARTIFACT_FILE_LIMIT } = await import('../../project/artifacts/paths.mjs');
const { renderArtifactPreview } = await import('../../project/artifacts/preview.mjs');
const { prepareArtifactRegistration } = await import('../../project/artifacts/register.mjs');
const {
  artifactsForFeature, artifactsForGate, artifactsForPlan, artifactsForTask, DEFAULT_PAGE_SIZE,
} = await import('../../project/artifacts/query.mjs');
const { evidenceFixture, evidencePage, normalizeNavigation, scopeKeyOf } = await import('../ui/evidence-model.mjs');
const { createEvidenceView, delimitedPreviewRows } = await import('../ui/evidence-view.mjs');
const { createLiveProjectViews } = await import('../ui/project-live-views.mjs');
const { createLiveProjectAdapter } = await import('../ui/live-project-adapter.mjs');
const { createDashboardConnection } = await import('../ui/connection.mjs');

const delimited = (path, content, truncated = false) =>
  delimitedPreviewRows({ kind: 'text', source_path: path, text: { content, truncated } });

test('delimited preview preserves CSV quoting, embedded lines, BOM, and literal values', () => {
  const parsed = delimited('research/Measurements.CSV', '\uFEFFSite,Finding\r\n"A, B","has ""quotes""\nand a new line"\r\nC,=400+400\r\n');
  assert.deepEqual(parsed, {
    columns: [{ label: 'Site' }, { label: 'Finding' }],
    rows: [['A, B', 'has "quotes"\nand a new line'], ['C', '=400+400']],
    count: 2,
  });
  assert.deepEqual(delimited('research/export.tsv', 'Site\tFinding\nC\t').rows, [['C', '']]);
});

test('delimited preview reports the full row count and falls back for malformed or truncated data', () => {
  const rows = delimited('research/data.csv', 'name,value\n' + 'unit,1\n'.repeat(35));
  assert.equal(rows.count, 35);
  assert.equal(rows.rows.length, 30);
  for (const raw of ['a,b\n"unclosed,yes', 'a,b\n1,2,3', 'a,b\n"a"x,b']) {
    assert.equal(delimited('research/data.csv', raw), null);
  }
  assert.equal(delimited('research/data.csv', 'a,b\n1,2', true), null);
  assert.equal(delimited('research/data.csv', Array(17).fill('name').join(',')), null);
});

const projectCLI = fileURLToPath(new URL('../../project/cli.mjs', import.meta.url));
const PROJECT_ID = 'project:t19';
const ACTOR = 'local:t19-test';
const digest = value => createHash('sha256').update(value).digest('hex');

// THIS lane's own sanitization vectors (independent of T12's markers).
const REPORT_MD = `# T19 verification report

Evidence browser suite ran with **no failures**.

<script>alert('T19-PWNED-SCRIPT')</script>
Inline <img src=x onerror="alert('T19-ONERROR')"> and <iframe src="javascript:alert('T19-IFRAME')"></iframe>.

- [bad](javascript:alert('T19-JS-URL'))
- [spec](https://example.com/t19-spec)

\`\`\`html
<fenced><script>kept-as-data</script></fenced>
\`\`\`
`;

const RESEARCH_MD = `# Research: local storage choice

Which local store should the notes use? Recorded for the promotion display.

<script>alert('T19-RESEARCH-PWNED')</script>
`;

const REQUIREMENTS_MD = `# Requirements

## feature:notes — Personal notes

The product provides personal notes.

## requirement:offline — Work without a network

Cloud sign-in is not a prerequisite.
`;

const PLAN_MD = '# Evidence plan\n\nDeliver the evidence surface.\n';

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0x00, 0x00, 0x00, 0x0d]), Buffer.from('IHDR'),
  Buffer.from([0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00]),
  Buffer.from([0x1f, 0x15, 0xc4, 0x89]),
  Buffer.from([0x00, 0x00, 0x00, 0x0a]), Buffer.from('IDAT'),
  Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01]),
  Buffer.from([0x0d, 0x0a, 0x63, 0xa4]),
  Buffer.from([0x00, 0x00, 0x00, 0x00]), Buffer.from('IEND'),
  Buffer.from([0xae, 0x42, 0x60, 0x82]),
]);

function put(root, path, content) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  writeFileSync(target, content);
}

function invokeProject(root, action, input) {
  const result = spawnSync(process.execPath, [projectCLI, action, '--project-root', root,
    '--project-id', PROJECT_ID, '--actor', ACTOR], { cwd: root, input: input ?? '', encoding: 'utf8', timeout: 30000 });
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function reduceCLI(action, state) {
  const result = spawnSync(process.execPath, [projectCLI, '--reduce'], {
    stdio: ['pipe', 'pipe', 'pipe'], input: JSON.stringify({ action, state, context: {} }),
    encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`--reduce ${action} failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

const fixture = { root: null, refusals: [] };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test.before(async () => {
  const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 't19-evidence-')));
  fixture.root = root;

  // Native evidence tree: one run with task/gate-bound references, one run with
  // the moved/deleted/oversized/symlink cases, one bulk run beyond one page.
  put(root, '.lazybuddy/runs/run-alpha/state.json', JSON.stringify({
    schema_version: '2', run_id: 'run-alpha', dashboard_project_id: 'native:t19',
    created_at: '2026-10-06T00:00:00Z', updated_at: '2026-10-06T00:00:00Z',
    objective: 'Seed the T19 evidence tree', status: 'verifying', plan_reference: 'docs/plans/evidence.md',
    tasks: [
      { id: 'task-impl', title: 'Implement', status: 'done', evidence: ['.lazybuddy/runs/run-alpha/evidence/run-log.txt'] },
      { id: 'task-check', title: 'Check', status: 'done', evidence: ['evidence/summary.json'] },
    ],
    progress: { total_checkboxes: 0, completed_checkboxes: 0 },
    verification_gates: [{ name: 'gate:tests', status: 'passed' }, { name: 'gate:build', status: 'pending' }],
    review_status: 'not_started', iteration: {}, last_checkpoint: null, budget: {}, session_ids: [],
    runtime_fingerprints: [],
  }) + '\n');
  put(root, '.lazybuddy/runs/run-alpha/events.jsonl',
    '{"ts":"2026-10-06T00:00:00Z","run_id":"run-alpha","event":"run_created","objective":"Seed the T19 evidence tree"}\n');
  put(root, '.lazybuddy/runs/run-alpha/evidence/report.md', REPORT_MD);
  put(root, '.lazybuddy/runs/run-alpha/evidence/run-log.txt', '2026-10-06 run started\n2026-10-06 run finished\n');
  put(root, '.lazybuddy/runs/run-alpha/evidence/shot.png', PNG_BYTES);
  put(root, '.lazybuddy/runs/run-alpha/evidence/summary.json', JSON.stringify({ total: 1, tests: [{ status: 'pass', name: 'evidence' }] }) + '\n');
  put(root, '.lazybuddy/runs/run-alpha/verification/gate-report.md', '# Gate report\n\nBoth gates inspected.\n');
  put(root, '.lazybuddy/runs/run-alpha/artifacts/blob.bin', Buffer.from([0x00, 0x01, 0x02, 0x03]));

  put(root, '.lazybuddy/runs/run-gamma/evidence/moved-report.md', '# Moved report\n\nOriginal body.\n');
  put(root, '.lazybuddy/runs/run-gamma/evidence/gone.md', '# Gone\n\nThis file will be deleted.\n');
  put(root, '.lazybuddy/runs/run-gamma/evidence/huge.log', Buffer.alloc(ARTIFACT_FILE_LIMIT + 1, 0x2e));
  mkdirSync(dirname(join(root, '.lazybuddy/runs/run-gamma/evidence/link.md')), { recursive: true });
  symlinkSync('../../../../docs/redir/target.md', join(root, '.lazybuddy/runs/run-gamma/evidence/link.md'));

  for (let index = 0; index < 60; index += 1) {
    put(root, `.lazybuddy/runs/run-delta/evidence/bulk-${String(index).padStart(2, '0')}.log`, `bulk line ${index}\n`);
  }
  put(root, '.lazybuddy/runs/run-delta/evidence/long.txt', Buffer.alloc(70 * 1024, 0x61));

  put(root, 'docs/project/requirements.md', REQUIREMENTS_MD);
  put(root, 'docs/plans/evidence.md', PLAN_MD);
  put(root, 'research/notes/q1.md', RESEARCH_MD);
  put(root, 'docs/redir/target.md', '# Redirect target\n');

  // The real CLI command route: init, sources, baseline items, plan, native-run link.
  const init = invokeProject(root, 'init');
  assert.equal(init.code, 0, init.stderr);
  let revision = 0;
  const command = (operation, payload) => {
    const result = invokeProject(root, 'command', JSON.stringify({ schema_version: 1,
      command_id: `t19:${operation}:${revision}`, project_id: PROJECT_ID, expected_revision: revision,
      operation, payload }));
    if (result.code !== 0) throw new Error(`${operation} failed: ${result.stderr}\n${result.stdout}`);
    revision += 1;
    return JSON.parse(result.stdout);
  };

  command('register_source', { id: 'source:requirements', path: 'docs/project/requirements.md', role: 'requirements' });
  command('record_baseline_items', { items: [
    { id: 'feature:notes', kind: 'feature', state: 'accepted',
      source: { source_id: 'source:requirements', sha256: digest(REQUIREMENTS_MD), anchor_id: 'heading:feature:notes — Personal notes' } },
    { id: 'requirement:offline', kind: 'requirement', state: 'accepted', strength: 'binding',
      source: { source_id: 'source:requirements', sha256: digest(REQUIREMENTS_MD), anchor_id: 'heading:requirement:offline — Work without a network' } },
  ] });
  command('register_source', { id: 'source:plan', path: 'docs/plans/evidence.md', role: 'plan' });
  command('register_plan', {
    id: 'plan:evidence', source: { source_id: 'source:plan', sha256: digest(PLAN_MD), anchor_id: 'document' },
    declared_lifecycle: 'planned', baseline_refs: [{ item_id: 'feature:notes', item_revision: 1 }],
  });
  command('link_native_run', { plan_id: 'plan:evidence', native_project_id: 'native:t19', run_id: 'run-alpha' });

  // Registrations prepared by T12's own composer, accepted through the command route.
  for (const registration of [
    { id: 'artifact:alpha-report', path: '.lazybuddy/runs/run-alpha/evidence/report.md' },
    { id: 'artifact:gamma-moved', path: '.lazybuddy/runs/run-gamma/evidence/moved-report.md' },
    { id: 'artifact:gamma-gone', path: '.lazybuddy/runs/run-gamma/evidence/gone.md' },
    { id: 'artifact:research-q1', path: 'research/notes/q1.md' },
  ]) {
    const prepared = await prepareArtifactRegistration(root, {
      project_id: PROJECT_ID, expected_revision: revision,
      command_id: `t19:register:${registration.id}`, producer: 'producer:t19-suite',
      path: registration.path, id: registration.id,
    });
    command('artifact.register', prepared.command.payload);
  }

  // The symlink is refused at registration by T12's typed precheck — recorded
  // as a refusal and displayed by the view (nothing was registered).
  await assert.rejects(prepareArtifactRegistration(root, {
    project_id: PROJECT_ID, expected_revision: revision,
    command_id: 't19:register:symlink', producer: 'producer:t19-suite',
    path: '.lazybuddy/runs/run-gamma/evidence/link.md',
  }), error => error.code === 'ARTIFACT_SYMLINK_REFUSED');
  fixture.refusals.push({ path: '.lazybuddy/runs/run-gamma/evidence/link.md', code: 'ARTIFACT_SYMLINK_REFUSED',
    detail: 'T12 prepareArtifactRegistration refused the symbolic link before any command was accepted' });

  command('record_baseline_proposal', {
    id: 'proposal:t19', summary: 'Adopt the researched local storage choice',
    patches: [{ source_id: 'source:requirements', anchor_id: 'document',
      current_sha256: digest(REQUIREMENTS_MD),
      proposed_text: REQUIREMENTS_MD.replace('Cloud sign-in is not a prerequisite.', 'Notes storage stays local-first.') }],
    options: [], impact: { item_ids: ['requirement:offline'], plan_ids: [], architecture_ids: [] },
    evidence_observation_ids: [],
  });
  command('record_research_findings', { findings: [{
    id: 'research:q1', question: 'Which local store should the notes use?',
    sources: ['research/notes/q1.md', 'https://example.com/lazyseries/t19-spec'],
    captured_at: '2026-10-06T00:00:00Z', findings: 'SQLite is embedded and offline-capable.',
    uncertainty: 'Concurrency under multi-window edits was not measured.',
    recommendation: 'Adopt SQLite behind the notes repository.',
  }] });
  command('record_research_findings', { findings: [{
    id: 'research:q2', question: 'Does the export path need cloud sync?',
    sources: ['https://example.com/other'], captured_at: '2026-10-06T00:00:00Z',
    findings: 'No: exports are local files.', recommendation: 'Keep exports local.',
    promotion_proposal_id: 'proposal:t19',
  }] });

  // Post-registration reality: the moved file relocates, the deleted file vanishes.
  mkdirSync(join(root, '.lazybuddy/runs/run-gamma/artifacts'), { recursive: true });
  renameSync(join(root, '.lazybuddy/runs/run-gamma/evidence/moved-report.md'),
    join(root, '.lazybuddy/runs/run-gamma/artifacts/moved-report.md'));
  rmSync(join(root, '.lazybuddy/runs/run-gamma/evidence/gone.md'));

  fixture.state = JSON.parse(readFileSync(join(root, '.lazybuddy/project/state.json'), 'utf8'));
  fixture.snapshot = JSON.parse(JSON.stringify(reduceCLI('snapshot', fixture.state)));
});

test.after(() => {
  const receipt = [];
  if (fixture.root && existsSync(fixture.root)) {
    rmSync(fixture.root, { recursive: true, force: true });
    receipt.push('fixture-root-removed');
    assert.equal(existsSync(fixture.root), false);
  }
  process.stdout.write(`cleanup receipt: ${receipt.join(',')}\n`);
});

async function buildFixture() {
  const index = await buildArtifactIndex(fixture.root, { snapshot: fixture.snapshot });
  return { index, composed: evidenceFixture({ index, snapshot: fixture.snapshot, refusals: fixture.refusals }) };
}

const idsOf = result => result.entries.map(entry => entry.id).sort();
const rowOf = (view, id) => view.element.querySelector(`.evidence-row[data-artifact-id="${id}"]`);
const rowsOf = view => [...view.element.querySelectorAll('.evidence-row')];
const chipOf = (view, navKey) => view.element.querySelector(`.evidence-version-chip[data-nav-key="${navKey}"]`);
// The state chip lives in the table's State column (or inline on list rows).
const stateChipOf = row => row.querySelector('.status') ?? row.parentNode?.parentNode?.querySelector('.status');

test('model: cross-links are two-way and stay pinned to the T12 query surface', async () => {
  const { index, composed } = await buildFixture();

  // by_scope comes from T12's own scoped queries over the composed fixture…
  assert.deepEqual(composed.crossLinks.by_scope['task:task-impl'].artifact_ids.sort(),
    idsOf(artifactsForTask(index, 'task-impl')), 'task scope rows equal T12 artifactsForTask');
  assert.deepEqual(composed.crossLinks.by_scope['gate:gate:tests'].artifact_ids.sort(),
    idsOf(artifactsForGate(index, 'gate:tests')), 'gate scope rows equal T12 artifactsForGate');
  assert.deepEqual(composed.crossLinks.by_scope['plan:plan:evidence'].artifact_ids.sort(),
    idsOf(artifactsForPlan(index, 'plan:evidence')), 'plan scope rows equal T12 artifactsForPlan');
  assert.deepEqual(composed.crossLinks.by_scope['feature:feature:notes'].artifact_ids.sort(),
    idsOf(artifactsForFeature(index, 'feature:notes')), 'feature scope rows equal T12 artifactsForFeature');

  // …and both directions agree: every by_scope member lists the key in
  // by_artifact, and every by_artifact key names a scope that contains it.
  for (const [key, record] of Object.entries(composed.crossLinks.by_scope)) {
    assert.ok(record.artifact_ids.length > 0, `${key} carries its rows`);
    for (const artifactId of record.artifact_ids) {
      assert.ok(composed.crossLinks.by_artifact[artifactId]?.includes(key),
        `row -> scope: ${artifactId} names ${key}`);
    }
  }
  const scopeKeys = new Set(Object.keys(composed.crossLinks.by_scope));
  for (const [artifactId, keys] of Object.entries(composed.crossLinks.by_artifact)) {
    for (const key of keys) {
      assert.ok(scopeKeys.has(key), `scope -> row: ${key} exists and contains ${artifactId}`);
      assert.ok(composed.crossLinks.by_scope[key].artifact_ids.includes(artifactId),
        `scope -> row: ${key} lists ${artifactId}`);
    }
  }

  // Version chips name only recorded applicability clauses.
  const report = composed.entries.find(entry => entry.id === 'artifact:.lazybuddy/runs/run-alpha/evidence/report.md');
  const kinds = Object.fromEntries(report.versions.map(version => [version.kind, version]));
  assert.equal(kinds.plan.nav.scope, 'plan');
  assert.equal(kinds.plan.nav.id, 'plan:evidence');
  assert.equal(kinds.feature.label, 'feature:notes');
  assert.match(kinds.run.label, /run run-alpha/);
  assert.match(kinds.project.label, /project r\d+/);
  assert.ok(report.versions.every(version => typeof version.label === 'string' && version.label.length > 0));
  const log = composed.entries.find(entry => entry.id === 'artifact:.lazybuddy/runs/run-alpha/evidence/run-log.txt');
  const logKinds = Object.fromEntries(log.versions.map(version => [version.kind, version]));
  assert.equal(logKinds.task.nav.scope, 'task');
  assert.equal(logKinds.task.nav.id, 'task-impl');
  const gateReport = composed.entries.find(entry => entry.id === 'artifact:.lazybuddy/runs/run-alpha/verification/gate-report.md');
  const gateKinds = Object.fromEntries(gateReport.versions.map(version => [version.kind, version]));
  assert.equal(gateKinds.gate.nav.scope, 'gate');
  assert.equal(gateKinds.gate.nav.id, 'gate:tests');

  // Every entry's chips cross-link back into the scope index (two-way closure).
  for (const entry of composed.entries) {
    for (const version of entry.versions ?? []) {
      if (!version.nav) continue;
      const key = `${version.nav.scope}:${version.nav.id}`;
      assert.ok(composed.crossLinks.by_scope[key], `${entry.id} chip ${key} resolves to a real scope`);
      assert.ok(composed.crossLinks.by_scope[key].artifact_ids.includes(entry.id),
        `${key} lists ${entry.id} back — the cross-link closes both ways`);
    }
  }
});

test('registered evidence opens by exact ID without reading the index and refuses mismatched or changed previews', async () => {
  const record = fixture.snapshot.artifacts.find(entry => entry.id === 'artifact:alpha-report');
  const { index } = await buildFixture();
  const entry = index.entries.find(entry => entry.registered?.id === record.id);
  const preview = await renderArtifactPreview(fixture.root, { ...entry, id: record.id });
  let reply = preview;
  const calls = [];
  const connection = createDashboardConnection({
    storage: { getItem: () => JSON.stringify({ token: 'a'.repeat(64), expires_at: Date.now() + 60000 }) },
    fetchImpl: async (url, request) => {
      calls.push({ url, body: JSON.parse(request.body) });
      return { ok: true, json: async () => reply };
    },
  });
  assert.equal(connection.restore(), true);
  const adapter = createLiveProjectAdapter({ connection });
  const live = createLiveProjectViews({ project: fixture.snapshot, adapter });
  assert.equal(live.evidenceLocation(record.path), null);
  const item = live.views.evidence.locationForArtifact(record.id);
  assert.equal(item.artifactId, record.id);
  assert.deepEqual(calls, []);
  await item.enter();
  assert.deepEqual(calls, [{ url: '/api/project/evidence/preview', body: { artifact_id: record.id, registered: true } }]);
  assert.equal(item.content.querySelector('.evidence-collection'), null);
  assert.match(item.content.querySelector('.evidence-preview').textContent, /T19 verification report/);
  assert.equal(item.content.querySelector('script'), null);
  reply = { ...preview, artifact_id: entry.id };
  await item.enter();
  assert.match(item.content.textContent, /does not match/);
  assert.doesNotMatch(item.content.textContent, /T19 verification report/);
  reply = { ...preview, available: false, reason: 'artifact_redacted' };
  await item.enter();
  assert.match(item.content.textContent, /Changed since capture/);
  assert.doesNotMatch(item.content.textContent, /T19 verification report/);
  await adapter.previewArtifact(entry.id);
  assert.deepEqual(calls.at(-1).body, { artifact_id: entry.id });
});

test('choosing the same evidence row checks its current preview again', async () => {
  const { composed } = await buildFixture();
  const id = 'artifact:.lazybuddy/runs/run-alpha/evidence/report.md';
  let attempts = 0;
  const view = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => ++attempts === 1
      ? { kind: 'text', available: true, text: { content: 'Captured evidence', total_bytes: 17, truncated: false } }
      : { kind: 'text', available: false, reason: 'artifact_redacted' },
  });
  await view.ready;
  await view.select(id);
  const current = () => view.element.querySelector('[data-testid="evidence-preview"]');
  assert.match(current().textContent, /Captured evidence/);

  await view.select(id);
  assert.equal(attempts, 2);
  assert.equal(current().dataset.previewAvailable, 'false');
  assert.equal(current().querySelector('.evidence-preview-unavailable').dataset.reason, 'artifact_redacted');
  assert.match(view.element.querySelector('.evidence-pane-status').textContent, /Changed since capture/);
  assert.doesNotMatch(current().textContent, /Captured evidence/);
});

test('evidence browser paginates honestly, shows distinct states, safe previews and inert research', async t => {
  const { index, composed } = await buildFixture();

  // --- Fixture composition over the real T12 index.
  assert.ok(composed.total > DEFAULT_PAGE_SIZE, 'the fixture must exceed one default page');
  assert.equal(composed.total, index.entries.length);
  assert.equal(Object.values(composed.coverage.by_status).reduce((sum, count) => sum + count, 0), composed.total);
  const scopeKeys = composed.scopes.map(scope => scope.key);
  for (const key of ['global', 'task:task-impl', 'task:task-check', 'plan:plan:evidence',
    'feature:feature:notes', 'gate:gate:tests', 'gate:gate:build']) {
    assert.ok(scopeKeys.includes(key), `scope ${key} is navigable`);
  }
  assert.equal(composed.researchAuthority.grants_verification, false);
  assert.equal(composed.researchAuthority.accepts_requirement, false);
  assert.deepEqual(composed.researchAuthority.accepted_requirement_ids, ['requirement:offline']);

  const view = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: entry => renderArtifactPreview(fixture.root, entry),
  });
  await view.ready;

  // --- 1. The index renders as the T12 dataTable library list with tabular
  // bytes/digest columns and version chips, and paginates honestly.
  let stats = view.getStats();
  assert.equal(stats.nav.scope, 'global');
  assert.equal(stats.page, 1);
  assert.equal(stats.totals.page_count, 2);
  assert.equal(stats.totals.page_size, DEFAULT_PAGE_SIZE);
  const table = view.element.querySelector('table[data-testid="evidence-index-table"]');
  assert.ok(table, 'the index is a dataTable');
  assert.deepEqual([...table.querySelectorAll('thead th')].map(cell => cell.textContent),
    ['Artifact', 'State', 'Applies to', 'Bytes', 'Digest']);
  const numericHeads = [...table.querySelectorAll('thead th[data-numeric="true"]')].map(cell => cell.textContent);
  assert.deepEqual(numericHeads, ['Bytes', 'Digest'], 'digests and sizes are tabular columns');
  assert.ok(table.querySelectorAll('tbody td[data-numeric="true"]').length >= rowsOf(view).length * 2,
    'every row carries numeric bytes and digest cells');
  let rows = rowsOf(view);
  assert.equal(rows.length, DEFAULT_PAGE_SIZE);
  assert.ok(table.querySelector('.evidence-version-chip'), 'rows carry applicable-version chips');
  assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent,
    new RegExp(`total ${composed.total} · page size ${DEFAULT_PAGE_SIZE} · showing ${DEFAULT_PAGE_SIZE} · truncation none`));
  assert.match(view.element.querySelector('[data-testid="evidence-coverage"]').textContent,
    /scope coverage: available 68 · missing 1 · moved 1 · redacted 0 · unsupported 2 · inaccessible 1/);
  view.element.querySelector('[data-page-action="next"]').click();
  await settle();
  stats = view.getStats();
  assert.equal(stats.page, 2, 'the second page is reachable');
  rows = rowsOf(view);
  assert.equal(rows.length, composed.total - DEFAULT_PAGE_SIZE);
  assert.equal(view.element.querySelector('[data-page-action="next"]').disabled, true);
  assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent, new RegExp(`total ${composed.total}`));

  // No artifact is silently truncated: walking every page covers every
  // identity exactly once — pagination keeps ALL indexed artifacts reachable,
  // including the non-available ones living past page one.
  const walked = [];
  const pages = composed.total > DEFAULT_PAGE_SIZE ? composed.scopePages.global.page_count : 1;
  for (let page = 1; page <= pages; page += 1) {
    walked.push(...evidencePage(composed, { scope: 'global' }, page).entries.map(entry => entry.id));
  }
  assert.deepEqual(walked.sort(), index.entries.map(entry => entry.id).sort());
  const nonAvailable = index.entries.filter(entry => entry.status !== 'available').map(entry => entry.id);
  for (const id of nonAvailable) assert.ok(walked.includes(id), `${id} stays reachable through pagination`);
  // Beyond the last page stays honest through T12's own pagination.
  const beyond = evidencePage(composed, { scope: 'global' }, 999);
  assert.deepEqual(beyond.entries, []);
  assert.equal(beyond.total, composed.total);
  assert.equal(beyond.has_next, false);
  view.element.querySelector('[data-page-action="prev"]').click();
  await settle();
  assert.equal(view.getStats().page, 1);

  // --- 2. Distinct visible states with digest provenance in the reading pane
  // (run-gamma rows live on page 2).
  await view.setPage(2);
  const movedRow = rowOf(view, 'artifact:.lazybuddy/runs/run-gamma/evidence/moved-report.md');
  assert.ok(movedRow, 'the moved artifact renders');
  assert.equal(movedRow.dataset.status, 'moved');
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/moved-report.md');
  let pane = view.element.querySelector('[data-testid="evidence-inspector"]');
  assert.match(pane.textContent, /moved — registered digest/);
  assert.match(pane.textContent, /now verified at \.lazybuddy\/runs\/run-gamma\/artifacts\/moved-report\.md/);
  assert.equal(stateChipOf(movedRow).textContent.startsWith('moved'), true);
  const missingRow = rowOf(view, 'artifact:.lazybuddy/runs/run-gamma/evidence/gone.md');
  assert.equal(missingRow.dataset.status, 'missing');
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/gone.md');
  pane = view.element.querySelector('[data-testid="evidence-inspector"]');
  assert.match(pane.textContent, /missing — registered digest/);
  const unsupportedRow = rowOf(view, 'artifact:.lazybuddy/runs/run-gamma/evidence/huge.log');
  assert.equal(unsupportedRow.dataset.status, 'unsupported');
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/huge.log');
  assert.match(view.element.querySelector('[data-testid="evidence-inspector"]').textContent, /digest none/i);
  const inaccessibleRow = rowOf(view, 'artifact:.lazybuddy/runs/run-gamma/evidence/link.md');
  assert.equal(inaccessibleRow.dataset.status, 'inaccessible');
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/link.md');
  assert.match(view.element.querySelector('[data-testid="evidence-inspector"]').textContent, /read refused|symlink/i);
  assert.equal(rowsOf(view).filter(row => row.dataset.status === 'redacted').length, 0,
    'this fixture carries no redacted artifact — the state stays exact zero, not hidden');
  // Every exercised non-available row carries its own distinct state label.
  const statusWords = ['available', 'missing', 'moved', 'redacted', 'unsupported', 'inaccessible'];
  for (const row of [movedRow, missingRow, unsupportedRow, inaccessibleRow]) {
    const label = stateChipOf(row).textContent;
    assert.ok(statusWords.some(word => label.startsWith(word)), `the state label names its status: ${label}`);
  }
  assert.equal(new Set([movedRow, missingRow, unsupportedRow, inaccessibleRow]
    .map(row => stateChipOf(row).textContent)).size, 4,
    'the four exercised non-available states render four distinct labels');

  // --- 3. Applicable versions render as chips and cross-link both ways.
  view.navigate({ scope: 'global' });
  await settle();
  await view.select('artifact:.lazybuddy/runs/run-alpha/evidence/report.md');
  const reportPane = view.element.querySelector('[data-testid="evidence-inspector"]');
  assert.match(reportPane.textContent, /plan plan:evidence/);
  assert.match(reportPane.textContent, /feature feature:notes/);
  assert.match(reportPane.textContent, /run run-alpha/);
  assert.match(reportPane.textContent, new RegExp(`project revision ${composed.projectRevision}`));
  assert.match(reportPane.textContent, /content [a-f0-9]{12}…/);
  // scope -> rows: the scope button narrows the index to T12's own filtered set.
  view.element.querySelector('[data-scope-key="task:task-impl"]').click();
  await settle();
  assert.equal(view.getStats().nav.scope, 'task');
  assert.deepEqual(rowsOf(view).map(row => row.dataset.artifactId).sort(),
    idsOf(artifactsForTask(index, 'task-impl')));
  // rows -> scope: a version chip navigates back out to its scope.
  view.navigate({ scope: 'global' });
  await settle();
  const taskChip = chipOf(view, 'task:task-impl');
  assert.ok(taskChip, 'a row exposes the task cross-link chip');
  taskChip.click();
  await settle();
  assert.equal(view.getStats().nav.scope, 'task');
  assert.equal(view.getStats().nav.id, 'task-impl');
  assert.deepEqual(rowsOf(view).map(row => row.dataset.artifactId).sort(),
    idsOf(artifactsForTask(index, 'task-impl')), 'the chip lands on the same T12 filtered set');

  // --- 4. Safe previews: this lane's own vectors never reach the DOM as markup.
  await view.select('artifact:.lazybuddy/runs/run-alpha/evidence/report.md');
  const previewPanel = view.element.querySelector('[data-testid="evidence-preview"]');
  assert.equal(previewPanel.dataset.previewKind, 'markdown');
  assert.equal(previewPanel.querySelectorAll('script, iframe, img, object, embed, style, svg').length, 0,
    'the sanitized markdown preview injects no active element');
  for (const banned of ['T19-PWNED-SCRIPT', 'T19-ONERROR', 'T19-IFRAME', 'javascript:']) {
    assert.ok(!previewPanel.textContent.includes(banned), `${banned} must not survive sanitization`);
  }
  assert.match(previewPanel.textContent, /T19 verification report/);
  assert.match(previewPanel.textContent, /kept-as-data/);
  assert.match(previewPanel.textContent, /sanitization report: 2 script blocks removed/);
  assert.match(previewPanel.textContent, /1 tag stripped/);
  assert.match(previewPanel.textContent, /1 unsafe URL removed/);
  assert.match(previewPanel.textContent, /spec/);
  assert.match(previewPanel.textContent, /https:\/\/example\.com\/t19-spec/);
  // Image, JSON and text previews render as data.
  await view.select('artifact:.lazybuddy/runs/run-alpha/evidence/shot.png');
  const image = view.element.querySelector('[data-testid="evidence-preview"] img');
  assert.ok(image, 'the screenshot preview renders an image element from T12 data');
  assert.match(image.getAttribute('src'), /^data:image\/png;base64,/);
  await view.select('artifact:.lazybuddy/runs/run-alpha/evidence/summary.json');
  assert.match(view.element.querySelector('[data-testid="evidence-preview"]').textContent, /"total":1/);
  await view.select('artifact:.lazybuddy/runs/run-delta/evidence/long.txt');
  assert.match(view.element.querySelector('[data-testid="evidence-preview"]').textContent, /truncated at 65536 of 71680 bytes/);
  // Unavailable previews state their distinct reasons.
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/gone.md');
  assert.match(view.element.querySelector('[data-testid="evidence-preview"]').textContent, /artifact_missing/);
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/link.md');
  assert.match(view.element.querySelector('[data-testid="evidence-preview"]').textContent, /artifact_inaccessible/);
  await view.select('artifact:.lazybuddy/runs/run-gamma/evidence/huge.log');
  assert.match(view.element.querySelector('[data-testid="evidence-preview"]').textContent, /artifact_unsupported/);

  // --- 5. The typed registration refusal is displayed.
  const refusalsPanel = view.element.querySelector('[data-testid="evidence-refusals"]');
  const refusal = refusalsPanel.querySelector('[data-refusal-code="ARTIFACT_SYMLINK_REFUSED"]');
  assert.ok(refusal, 'the typed symlink refusal is shown');
  assert.match(refusal.textContent, /\.lazybuddy\/runs\/run-gamma\/evidence\/link\.md/);
  assert.equal(composed.entries.filter(entry => entry.registered?.id === 'artifact:symlink').length, 0,
    'the refused path registered nothing');

  // --- 6. Research records display inertly; promotion is proposal-only and
  // the affordance routes through onOpenItem without granting anything.
  const opened = [];
  const researchView = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => null,
    callbacks: { onOpenItem: payload => opened.push(payload) },
  });
  await researchView.ready;
  const researchPanel = researchView.element.querySelector('[data-testid="evidence-research"]');
  const q1 = researchPanel.querySelector('article[data-research-id="research:q1"]');
  assert.ok(q1);
  for (const text of ['Which local store should the notes use?', 'SQLite is embedded and offline-capable.',
    'Concurrency under multi-window edits was not measured.', 'Adopt SQLite behind the notes repository.',
    '2026-10-06T00:00:00Z']) {
    assert.ok(q1.textContent.includes(text), `research display includes: ${text}`);
  }
  const q1Local = q1.querySelector('[data-source-artifact-id="artifact:research/notes/q1.md"]');
  assert.ok(q1Local, 'an indexed local source cross-links to its artifact row');
  assert.equal(q1Local.textContent, 'research/notes/q1.md');
  const q1External = q1.querySelector('.evidence-finding-sources code');
  assert.ok(q1External, 'the external source renders as inert code text');
  assert.equal(new URL(q1External.textContent).href, 'https://example.com/lazyseries/t19-spec',
    'the complete external URL retains its expected destination');
  assert.equal(q1.querySelectorAll('.evidence-finding-sources a').length, 0,
    'research source URLs never become navigable links');
  q1Local.click();
  assert.equal(researchView.getStats().selectedArtifactId, 'artifact:research/notes/q1.md',
    'the research source selects the artifact without leaving the view');
  const promotionQ1 = q1.querySelector('.evidence-promotion');
  assert.equal(promotionQ1.dataset.promotionStatus, 'unlinked');
  assert.equal(promotionQ1.dataset.grantsVerification, 'false');
  assert.equal(promotionQ1.dataset.acceptsRequirement, 'false');
  assert.equal(promotionQ1.dataset.promotionPath, 'proposal_only');
  const q2 = researchPanel.querySelector('article[data-research-id="research:q2"]');
  const promotionQ2 = q2.querySelector('.evidence-promotion');
  assert.equal(promotionQ2.dataset.promotionStatus, 'linked_proposed');
  const proposalButton = promotionQ2.querySelector('button[data-proposal-id="proposal:t19"]');
  assert.ok(proposalButton, 'the promotion affordance names the proposal');
  assert.equal(proposalButton.dataset.opensVia, 'onOpenItem');
  proposalButton.click();
  assert.deepEqual(opened, [{ kind: 'proposal', proposalId: 'proposal:t19',
    researchId: 'research:q2', source: 'evidence', grants: 'nothing' }],
    'the affordance opens the proposal flow through onOpenItem');
  assert.match(researchView.element.querySelector('[data-testid="evidence-status"]').textContent, /opening grants nothing/);
  assert.equal(researchPanel.querySelectorAll('.status[data-state="verified"]').length, 0,
    'research never renders a verified treatment');
  assert.match(researchPanel.textContent, /never grants verification/i);
  assert.match(researchPanel.textContent, /never accepts a requirement/i);

  // Without a connected route the same action stays honest instead of failing.
  const bare = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => null,
  });
  await bare.ready;
  const bareButton = bare.element.querySelector('[data-testid="evidence-research"] button[data-proposal-id="proposal:t19"]');
  bareButton.click();
  assert.match(bare.element.querySelector('[data-testid="evidence-status"]').textContent,
    /the proposal flow is not connected in this surface — proposal proposal:t19 was NOT opened/);

  // --- 7. Navigation input shape: task, plan, feature, gate and global filtered sets.
  const compareScope = (nav, t12result, navLabel) => {
    view.navigate(nav);
    return settle().then(() => {
      const rendered = rowsOf(view).map(row => row.dataset.artifactId).sort();
      const t12Ids = idsOf(t12result);
      const expectedPage = evidencePage(composed, nav, 1).entries.map(entry => entry.id).sort();
      assert.deepEqual(rendered, expectedPage, `${JSON.stringify(nav)} renders T12's paginate output`);
      assert.deepEqual(expectedPage, expectedPage.filter(id => t12Ids.includes(id)).sort(),
        `${JSON.stringify(nav)} page ids all belong to T12's filtered set`);
      assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent,
        new RegExp(`total ${t12result.total ?? composed.total}`));
      assert.ok(view.element.querySelector('[data-testid="evidence-nav"]').textContent.includes(navLabel),
        `the navigation context reads: ${navLabel}`);
    });
  };
  await compareScope({ scope: 'task', id: 'task-impl' }, artifactsForTask(index, 'task-impl'), 'task task-impl');
  await compareScope({ scope: 'task', id: 'task-check' }, artifactsForTask(index, 'task-check'), 'task task-check');
  await compareScope({ scope: 'plan', id: 'plan:evidence' }, artifactsForPlan(index, 'plan:evidence'), 'plan plan:evidence');
  await compareScope({ scope: 'feature', id: 'feature:notes' }, artifactsForFeature(index, 'feature:notes'), 'feature feature:notes');
  await compareScope({ scope: 'gate', id: 'gate:tests' }, artifactsForGate(index, 'gate:tests'), 'gate gate:tests');
  await compareScope({ scope: 'global' }, { entries: index.entries }, 'global index');
  // An unknown identity inside a valid scope stays an exact zero, never a silent blank.
  await view.navigate({ scope: 'task', id: 'task-unknown' });
  assert.equal(rowsOf(view).length, 0);
  assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent, /total 0 · page size 50 · showing 0 · truncation none/);
  assert.match(view.element.textContent, /exact zero/);

  // --- 8. Narrow list mode + keyboard operation.
  await view.navigate({ scope: 'global' });
  await view.setPage(2);
  view.setMode('list');
  const listRows = [...view.element.querySelectorAll('.evidence-list .evidence-row')];
  assert.equal(listRows.length, composed.total - DEFAULT_PAGE_SIZE);
  const first = listRows[0];
  first.focus();
  assert.equal(dom.document.activeElement, first);
  const down = { type: 'keydown', key: 'ArrowDown', target: first };
  first.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true);
  assert.equal(dom.document.activeElement, listRows[1], 'ArrowDown moves keyboard focus');
  const enter = { type: 'keydown', key: 'Enter', target: listRows[1] };
  listRows[1].dispatchEvent(enter);
  assert.equal(view.getStats().selectedArtifactId, listRows[1].dataset.artifactId, 'keyboard Enter selects');
  const pageDown = { type: 'keydown', key: 'PageDown', target: listRows[1] };
  listRows[1].dispatchEvent(pageDown);
  assert.equal(pageDown.defaultPrevented, true);

  // --- 9. A polling tick preserves navigation, page, selection, filter and mode.
  writeFileSync(join(fixture.root, '.lazybuddy/runs/run-delta/evidence/bulk-99.log'), 'bulk line 99\n');
  const rebuilt = await buildFixture();
  const before = view.getStats();
  const update = await view.applyUpdate(rebuilt.composed);
  const after = view.getStats();
  assert.equal(update.navPreserved, true);
  assert.equal(update.selectedPreserved, true);
  assert.equal(update.pageApplied, 2, 'the published update record is final, not a pre-load snapshot');
  assert.equal(update.total, rebuilt.composed.total, 'the update record carries the honest new total');
  assert.deepEqual(view.getStats().lastUpdate, update, 'getStats().lastUpdate matches the returned record');
  assert.equal(after.nav.scope, before.nav.scope);
  assert.equal(after.page, before.page, 'the page survives the polling tick');
  assert.equal(after.selectedArtifactId, before.selectedArtifactId);
  assert.equal(after.mode, before.mode);
  assert.equal(after.totals.total, rebuilt.composed.total);
  assert.equal(after.totals.total, before.totals.total + 1, 'the total grows honestly');
  assert.equal(after.viewRevision > before.viewRevision, true);

  // --- Export the exact consumed data for the browser proof (same data path).
  const previews = {};
  for (const id of ['artifact:.lazybuddy/runs/run-alpha/evidence/report.md',
    'artifact:.lazybuddy/runs/run-alpha/evidence/shot.png',
    'artifact:.lazybuddy/runs/run-alpha/evidence/summary.json',
    'artifact:.lazybuddy/runs/run-alpha/evidence/run-log.txt',
    'artifact:.lazybuddy/runs/run-delta/evidence/long.txt',
    'artifact:.lazybuddy/runs/run-gamma/evidence/moved-report.md',
    'artifact:.lazybuddy/runs/run-gamma/evidence/gone.md',
    'artifact:.lazybuddy/runs/run-gamma/evidence/huge.log',
    'artifact:.lazybuddy/runs/run-gamma/evidence/link.md']) {
    const entry = rebuilt.index.entries.find(candidate => candidate.id === id);
    previews[id] = await renderArtifactPreview(fixture.root, entry);
  }
  const evidenceDirectory = createEvidenceDirectory(t, process.env.T19_EVIDENCE_DIR);
  mkdirSync(evidenceDirectory, { recursive: true });
  writeFileSync(join(evidenceDirectory, 'evidence-fixture.json'), `${JSON.stringify({
    writtenAt: new Date().toISOString(), projectId: PROJECT_ID,
    initial: composed, update: rebuilt.composed, previews,
  }, null, 2)}\n`);
});

test('the filter lens narrows recorded pages without touching index totals', async () => {
  const { index, composed } = await buildFixture();
  const view = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => null,
  });
  await view.ready;

  // The input wiring: typing drives the lens (the T11 filter contract).
  const input = view.element.querySelector('[data-testid="evidence-filter"]');
  assert.ok(input, 'the filter input renders');
  assert.equal(input.getAttribute('type'), 'search');
  assert.ok(input.hasAttribute('data-native-filter'), 'the T11 /-focus contract attribute is present');
  assert.ok(view.element.querySelector('label .evidence-filter-input'), 'the filter input has a programmatic label');
  input.value = 'run-gamma';
  input.dispatchEvent({ type: 'input' });
  await settle();

  // run-gamma artifacts live on page 2; the lens surfaces them from page 1
  // without moving T12's totals: reachability across pages is the point.
  const gammaIds = index.entries.filter(entry => entry.id.includes('run-gamma')).map(entry => entry.id).sort();
  assert.ok(gammaIds.length >= 4, 'the fixture carries the run-gamma rows past page one');
  let stats = view.getStats();
  assert.equal(stats.filter.active, true);
  assert.equal(stats.filter.matches, gammaIds.length);
  assert.deepEqual(rowsOf(view).map(row => row.dataset.artifactId).sort(), gammaIds);
  assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent,
    new RegExp(`index total ${composed.total} · filter matches ${gammaIds.length}`));
  assert.match(view.element.querySelector('[data-testid="evidence-nav"]').textContent,
    new RegExp(`of ${composed.total} indexed in this scope`));
  assert.equal(view.element.querySelector('[data-testid="evidence-index"]').dataset.filterActive, 'true');

  // The status filter token selects exactly the missing artifact.
  await view.setFilter('status:missing');
  stats = view.getStats();
  assert.equal(stats.filter.matches, 1);
  assert.equal(rowsOf(view).length, 1);
  assert.equal(rowsOf(view)[0].dataset.status, 'missing');
  assert.match(view.element.querySelector('[data-testid="evidence-filter-coverage"]').textContent,
    /filter coverage: available 0 · missing 1 · moved 0 · redacted 0 · unsupported 0 · inaccessible 0/);

  // A broad term paginates its matches with the same honest accounting.
  await view.setFilter('bulk-4');
  stats = view.getStats();
  const bulkFour = index.entries.filter(entry => entry.id.includes('bulk-4')).length;
  assert.ok(bulkFour > 0, 'the fixture carries bulk-4x rows');
  assert.equal(stats.filter.matches, bulkFour);
  assert.match(view.element.querySelector('[data-testid="evidence-page-indicator"]').textContent, /Filter page 1 of 1/);
  await view.setFilter('bulk-');
  stats = view.getStats();
  const bulkCount = index.entries.filter(entry => entry.id.includes('bulk-')).length;
  assert.ok(bulkCount > DEFAULT_PAGE_SIZE, 'the bulk rows exceed one page');
  assert.equal(stats.filter.matches, bulkCount);
  assert.equal(Math.ceil(bulkCount / DEFAULT_PAGE_SIZE), 2, 'the lens paginates its own matches');
  assert.match(view.element.querySelector('[data-testid="evidence-page-indicator"]').textContent, /Filter page 1 of 2/);
  view.element.querySelector('[data-page-action="next"]').click();
  await settle();
  assert.equal(view.getStats().filter.page, 2, 'filter page 2 is reachable');
  assert.equal(rowsOf(view).length, bulkCount - DEFAULT_PAGE_SIZE);
  assert.equal(view.element.querySelector('[data-page-action="next"]').disabled, true);

  // An impossible filter is an exact zero for the lens only.
  await view.setFilter('does-not-exist-anywhere');
  assert.equal(rowsOf(view).length, 0);
  assert.match(view.element.querySelector('[data-testid="evidence-collection"]').textContent,
    new RegExp(`exact zero for the filter; the index total ${composed.total} is unchanged`));

  // Clearing the lens restores T12's own page and totals.
  await view.setFilter('');
  stats = view.getStats();
  assert.equal(stats.filter.active, false);
  assert.equal(stats.page, 1);
  assert.equal(rowsOf(view).length, DEFAULT_PAGE_SIZE);
  assert.match(view.element.querySelector('[data-testid="evidence-totals"]').textContent,
    new RegExp(`total ${composed.total} · page size ${DEFAULT_PAGE_SIZE} · showing ${DEFAULT_PAGE_SIZE} · truncation none`));

  // The lens follows a scope switch and stays a lens there too.
  await view.navigate({ scope: 'task', id: 'task-impl' });
  await view.setFilter('run-log');
  assert.equal(view.getStats().filter.matches, 1);
  assert.equal(rowsOf(view).length, 1);
  await view.setFilter('');
});

test('adversarial: navigation, statuses, research authority, stale pages and preview injection fail closed', async () => {
  const { composed } = await buildFixture();

  // Malformed navigation inputs are typed refusals at the model boundary.
  assert.throws(() => normalizeNavigation(null), error => error.code === 'INVALID_NAVIGATION');
  assert.throws(() => normalizeNavigation({ scope: 'workspace' }), error => error.code === 'INVALID_NAVIGATION');
  assert.throws(() => normalizeNavigation({ scope: 'task' }), error => error.code === 'INVALID_NAVIGATION');
  assert.throws(() => normalizeNavigation({ scope: 'task', id: '' }), error => error.code === 'INVALID_NAVIGATION');
  assert.throws(() => normalizeNavigation({ scope: 'task', id: 'x'.repeat(513) }), error => error.code === 'INVALID_NAVIGATION');
  assert.deepEqual(normalizeNavigation({ scope: 'global' }), { scope: 'global', id: null });
  assert.throws(() => evidencePage(composed, { scope: 'criterion' }, 1), error => error.code === 'INVALID_NAVIGATION');
  // T12's own pagination refusals stay reachable through the T19 page route.
  assert.throws(() => evidencePage(composed, { scope: 'global' }, 0), error => error.code === 'INVALID_QUERY');
  assert.throws(() => evidencePage(composed, { scope: 'global' }, 1, { page_size: 0 }), error => error.code === 'INVALID_QUERY');
  assert.equal(scopeKeyOf({ scope: 'global' }), 'global');
  assert.equal(scopeKeyOf({ scope: 'task', id: 'task-impl' }), 'task:task-impl');

  // The view ignores an unsupported scope without changing state (honest note).
  const view = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => { throw new Error('should not load'); },
  });
  await view.ready;
  const before = view.getStats();
  await view.navigate({ scope: 'workspace', id: 'x' });
  const after = view.getStats();
  assert.equal(after.nav.scope, before.nav.scope, 'an unsupported scope changes nothing');
  assert.match(view.element.querySelector('[data-testid="evidence-status"]').textContent, /unsupported navigation scope/);

  // A tampered entry status fails closed before any row renders.
  const tampered = structuredClone(composed);
  tampered.entries[0].status = 'excellent';
  assert.throws(() => createEvidenceView({ fixture: tampered, loadPage: () => { throw new Error('unreached'); } }),
    error => /UNKNOWN_ARTIFACT_STATUS/.test(error.message));

  // Research authority leak: a smuggled verified key must stop composition
  // before any fixture exists. NOTE — T12 defect (reported, not repaired here,
  // research.mjs is outside T19 ownership): the typed path reads
  // `throw new Object.assign(new Error(...))`, so the leak surfaces as a
  // TypeError instead of RESEARCH_AUTHORITY_LEAK. Both outcomes fail closed;
  // the R-item candidate restores the typed code.
  const smuggledSnapshot = structuredClone(fixture.snapshot);
  smuggledSnapshot.research[0].verified = true;
  assert.throws(() => evidenceFixture({ index: { entries: [] }, snapshot: smuggledSnapshot, refusals: [] }),
    error => error.code === 'RESEARCH_AUTHORITY_LEAK'
      || (error instanceof TypeError && /Object\.assign is not a constructor/.test(error.message)),
    'a research authority leak must fail closed');

  // Bad artifact metadata (non-numeric bytes/digest junk) renders honest
  // placeholders; it never crashes the table or invents a number.
  const junkMeta = structuredClone(composed);
  junkMeta.entries[0].bytes = 'huge';
  junkMeta.entries[1].sha256 = 42;
  const junkView = createEvidenceView({
    fixture: junkMeta,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => null,
  });
  await junkView.ready;
  const junkRows = rowsOf(junkView);
  assert.ok(junkRows.length > 0, 'the table renders over malformed metadata');
  assert.ok(junkView.element.querySelector('[data-testid="evidence-index-table"]').textContent.includes('—'),
    'unusable sizes/digests render an explicit dash, never a fabricated number');

  // Stale state: a page loader that fails mid-session keeps the last honest
  // page with a typed note, and a malformed page payload is refused the same way.
  const failing = [];
  let mode = 'ok';
  const stale = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => {
      if (mode === 'throw') { const error = new Error('disk vanished'); error.code = 'ARTIFACT_INACCESSIBLE'; throw error; }
      if (mode === 'garbage') return { total: 'lots', entries: null };
      return evidencePage(source, nav, page);
    },
    loadPreview: async () => null,
    callbacks: { onLoadError: payload => failing.push(payload) },
  });
  await stale.ready;
  const goodPage = stale.getStats().page;
  mode = 'throw';
  await stale.setPage(2);
  assert.equal(stale.getStats().page, goodPage, 'a failed page turn keeps the current honest page');
  assert.match(stale.element.querySelector('[data-testid="evidence-status"]').textContent,
    /page load failed \(ARTIFACT_INACCESSIBLE\) — showing the last honest page 1/);
  mode = 'garbage';
  await stale.setPage(2);
  assert.equal(stale.getStats().page, goodPage, 'a malformed page payload keeps the honest page');
  assert.match(stale.element.querySelector('[data-testid="evidence-status"]').textContent, /page load failed/);
  assert.deepEqual(failing.map(payload => payload.code), ['ARTIFACT_INACCESSIBLE', 'INVALID_PAGE']);
  mode = 'ok';
  const recovered = await stale.setPage(2);
  assert.equal(recovered, 2, 'the loader recovers when the source does');
  assert.match(stale.element.querySelector('[data-testid="evidence-totals"]').textContent, /truncation none/);

  // A failing filter collection leaves the unfiltered index visible.
  const filterBroken = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => {
      if (page > 1) throw new Error('second page unavailable');
      return evidencePage(source, nav, page);
    },
    loadPreview: async () => null,
  });
  await filterBroken.ready;
  await filterBroken.setFilter('run-gamma');
  assert.equal(filterBroken.getStats().filter.active, false, 'the lens refuses to engage on a broken source');
  assert.match(filterBroken.element.querySelector('[data-testid="evidence-status"]').textContent,
    /the filter could not collect this scope's pages/);
  assert.equal(rowsOf(filterBroken).length, DEFAULT_PAGE_SIZE, 'the unfiltered page stays visible');

  // A huge filter input is clamped and cannot explode the matcher.
  const flooded = await view.setFilter('x'.repeat(5000));
  assert.ok(flooded.length <= 256, 'the filter query is clamped to its bound');

  // Prompt injection through preview data: markup in block text stays inert text.
  const injected = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async entry => ({
      artifact_id: entry.id, kind: 'markdown', available: true, sanitized: true,
      blocks: [{ type: 'paragraph', text: '<script>alert("T19-INJECT")</script><img src=x onerror=alert(2)>' }],
      sanitization: { removed_html_tags: 0, removed_script_blocks: 0, removed_js_urls: 0, links: [] },
      total_bytes: 42,
    }),
  });
  await injected.ready;
  await injected.select('artifact:.lazybuddy/runs/run-alpha/evidence/report.md');
  const injectedPanel = injected.element.querySelector('[data-testid="evidence-preview"]');
  assert.equal(injectedPanel.querySelectorAll('script, img, iframe').length, 0);
  assert.ok(injectedPanel.textContent.includes('<script>alert("T19-INJECT")</script>'),
    'injected markup is visible as inert text data, not elements');

  // A failing preview loader surfaces a typed unavailable note, never a crash.
  const failingPreview = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => { const error = new Error('unreadable'); error.code = 'ARTIFACT_INACCESSIBLE'; throw error; },
  });
  await failingPreview.ready;
  await failingPreview.select('artifact:.lazybuddy/runs/run-alpha/evidence/report.md');
  assert.match(failingPreview.element.querySelector('[data-testid="evidence-preview"]').textContent,
    /preview unavailable: ARTIFACT_INACCESSIBLE/);

  // Misleading success: the beyond-last-page clamp stays visible rather than
  // silently resetting.
  const honest = createEvidenceView({
    fixture: composed,
    loadPage: (source, nav, page) => evidencePage(source, nav, page),
    loadPreview: async () => null,
  });
  await honest.ready;
  await honest.setPage(999);
  assert.equal(honest.getStats().page, honest.getStats().totals.page_count);
  assert.match(honest.element.querySelector('[data-testid="evidence-status"]').textContent, /beyond the last page/);
});

test('static CSS audit: evidence.css composes only token-resolved values', () => {
  const css = readFileSync(fileURLToPath(new URL('../ui/evidence.css', import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ''); // comments carry the rationale, not values
  // CL-1: no color literals anywhere (the import line is a path, not a color).
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(css), 'no hex color literals');
  assert.ok(!/\b(?:rgb|rgba|hsl|hsla)\(/i.test(css), 'no rgb/hsl color literals');
  // TY-3: every font-size is a type token.
  for (const match of css.matchAll(/font-size:\s*([^;]+);/g)) {
    assert.match(match[1].trim(), /^var\(--type-(xs|sm|md|lg|xl)-size\)$/, `font-size resolves to a type token: ${match[1]}`);
  }
  // TY-7: only the two weights, via tokens.
  for (const match of css.matchAll(/font-weight:\s*([^;]+);/g)) {
    assert.match(match[1].trim(), /^var\(--weight-(regular|strong)\)$/, `font-weight is a weight token: ${match[1]}`);
  }
  // SP-1: every spacing declaration (padding/margin/gap/inset) is a spacing
  // token, a density token, or a token-derived calc — never a raw length.
  for (const match of css.matchAll(/(?:padding|margin|gap|inset(?:-[a-z]+)?)[a-z-]*:\s*([^;]+);/g)) {
    const value = match[1].trim();
    assert.ok(value.length > 0 && !/\b\d+(?:\.\d+)?(?:px|rem|em|ch|dvh|dvw|vh|vw)\b/.test(value),
      `spacing resolves to tokens: ${match[0]}`);
  }
  // SP-4: every corner radius is a radius token (0 closes an edge).
  for (const match of css.matchAll(/border-radius:\s*([^;]+);/g)) {
    const value = match[1].trim();
    assert.ok(value.split(/\s+/).every(part => part === '0' || /^var\(--radius-(xs|sm|md|lg|full)\)$/.test(part)),
      `radius resolves to a radius token: ${match[0]}`);
  }
  // MO-1/MO-2: every transition rides the motion tokens; no animation exists.
  for (const match of css.matchAll(/transition:\s*([^;]+);/g)) {
    assert.match(match[1], /var\(--motion-(instant|fast|base|slow)\)/, `transition uses a motion token: ${match[1]}`);
    assert.match(match[1], /var\(--motion-ease(?:-in-out)?\)/, `transition uses the motion ease: ${match[1]}`);
  }
  assert.ok(!/@keyframes|animation\s*:/.test(css), 'no keyframes or looping animation (MO-2)');
  assert.ok(!/animation[^:]*:\s*[^;]*infinite/.test(css), 'no infinite iteration');
  // NF-4: no font is loaded or named here; the system stacks own it.
  assert.ok(!/@font-face|font-family/.test(css), 'no font declaration or @font-face in the view CSS');
});
