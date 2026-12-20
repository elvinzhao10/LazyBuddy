import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMiniDom } from './fixtures/mini-dom.mjs';

/* T20a app-shell proof: the static retractable sidebar + single content
   surface frame mounted on the real pages. Covers the tab-less composition
   (no tablist anywhere; a destination switch replaces the content in
   place), item navigation with the in-place capped back stack, the grouped
   sidebar with aria-current and the persisted icon-rail retraction
   (collapse control + Cmd/Ctrl+B), the dock migration of the inspector and
   contributing-records regions (open on selection, Escape with focus
   return), the explicit unavailable state for destinations without data,
   the unchanged pre-init composition (IO-2), the extended keyboard map
   (Cmd/Ctrl+1..8 destinations incl. the V2-T4 health row, j/k), navigation
   persistence across a reload-shaped remount, and polling refreshes that
   never reset the user's place.
   V2-T1 adds the compact icon top bar proof: one shell-rendered bar (product
   badge + truncating destination/item title, theme icon-toggle cycling
   light->dark->system persisted under 'lazyseries-theme', dock trigger icon,
   relocated rail collapse control), no <select>, no density control —
   density follows the collapsed rail automatically.
   V2-T4 adds the floating overlay dock proof: out-of-flow geometry that
   never resizes the main surface, the 380–420px clamp with capped height and
   elevation-3, the narrow-only scrim (CSS-scoped AND dismissible), the
   per-session dock open persistence (restored without focus steal), rapid
   open/close churn consistency, and the health destination with its pulse
   glyph. */

const dom = createMiniDom();
globalThis.document = dom.document;

const { createProjectShell, PROJECT_DESTINATIONS } = await import('../ui/project-shell.mjs');
const { installFocusSystem } = await import('../ui/components.mjs');
const { overviewBundle } = await import('../ui/live-project-adapter.mjs');

// In-memory sessionStorage stand-in: the shell persists its navigation
// state under 'lazybuddy-shell-nav' and must degrade silently when storage
// is absent.
const storage = new Map();
globalThis.sessionStorage = {
  getItem: key => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};

const project = {
  schema_version: 1, project_id: 'project:shell', runtime: 'LazyBuddy', repository_key: 'repo:shell',
  revision: 3, baseline_revision: 1, observation_revision: 0,
  summary: { accepted_features: 1, accepted_principles: 0, accepted_requirements: 0, accepted_decisions: 0,
    plan_count: 1, unassigned_item_ids: [], pending_proposals: 0 },
  sources: [{ id: 'source:plan', path: '.omo/plans/shell.md', role: 'plan', revision: 1, accepted_sha256: 'a'.repeat(64),
    observation: { status: 'current', sha256: 'a'.repeat(64), path: '.omo/plans/shell.md', observed_at: '2026-10-10T12:00:00.000Z' } }],
  items: [{ id: 'feature:shell', kind: 'feature', state: 'accepted', title: 'App shell', revision: 1,
    source: { source_id: 'source:plan', sha256: 'a'.repeat(64), anchor_id: 'document' }, source_freshness: 'current', contributing_plan_ids: ['plan:shell'] }],
  plans: [{ id: 'plan:shell', title: 'Shell frame plan', revision: 1, declared_lifecycle: 'active', baseline_refs: [],
    baseline_reference_status: 'unassessed', stale_item_ids: [], source_freshness: 'current',
    source: { source_id: 'source:plan', sha256: 'a'.repeat(64), anchor_id: 'heading:Work' }, native_runs: [], native_observations: [] }],
  proposals: [], architecture: [], research: [], reconciliations: [], observations: [], invalidations: [],
  artifacts: [], requests: [], issues: [],
  worktrees: { status: 'observed', identity: { basis: 'registry', repository_key: 'repo:shell', shared: true },
    entries: [{ root: '/tmp/shell', branch: 'main', head: 'b'.repeat(40), current: true, kind: 'main' }] },
};

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const shellRoot = shell => shell.element;
const destinationButton = (shell, id) => shellRoot(shell).querySelector(`.lb-sidebar-destination[data-destination="${id}"]`);
const press = (target, key, extra = {}) => target.dispatchEvent({ type: 'keydown', key, bubbles: true, cancelable: true, ...extra });
const stored = () => { const raw = storage.get('lazybuddy-shell-nav'); return raw ? JSON.parse(raw) : null; };

// One document per process: every prior shell must tear its frame down
// before the next mounts, exactly like one shell per real page.
const mounted = [];
function mountShell({ views = {}, bundle: initial = overviewBundle(project), viewport = null } = {}) {
  for (const prev of mounted) { prev.state.bundle = null; prev.shell.update(); prev.shell.element.remove(); }
  mounted.length = 0;
  const state = { bundle: initial };
  const shell = createProjectShell({ projectionProvider: () => state.bundle, product: { name: 'LazyBuddy' }, views, viewport });
  dom.document.body.append(shell.element);
  mounted.push({ state, shell });
  return { shell, state };
}

// A matchMedia-shaped stub for the <=48rem auto-retract query (V2-T2).
function viewportQuery(initial = false) {
  const listeners = [];
  const query = { matches: initial, addEventListener: (type, listener) => listeners.push(listener) };
  return { query, set(matches) { query.matches = matches; for (const listener of [...listeners]) listener({ matches }); } };
}

function stubViews() {
  const opened = [];
  const plansView = { element: document.createElement('section'), update() {}, open: id => opened.push(id) };
  const evidenceView = { element: document.createElement('section'), update() {}, activate: () => opened.push('evidence:activate') };
  return { opened, views: { plans: plansView, evidence: evidenceView } };
}

// A surface with a shell-level leave guard (the T20 navigation guard): dirty
// state is synchronous, confirmation settles a promise through the FO-3
// dialog pattern. Drafts live outside the guard, exactly like editor drafts.
function stubGuardedView() {
  const element = document.createElement('section');
  element.dataset.testid = 'guarded-surface';
  let dirty = false;
  let asked = 0;
  const view = {
    element,
    update() {},
    draft() { dirty = true; },
    needsLeaveGuard: () => dirty,
    confirmLeave() {
      asked += 1;
      return new Promise(resolve => {
        view.__settle = proceed => { view.__settle = null; if (proceed) dirty = false; resolve(proceed); };
      });
    },
    asked: () => asked,
    settle: proceed => view.__settle?.(proceed),
    isDirty: () => dirty,
  };
  return view;
}

test('decision hash changes cannot bypass a pending dirty guard and Keep editing clears the rejected route', async t => {
  storage.clear();
  const savedGlobals = new Map(['location', 'history', 'addEventListener', 'removeEventListener']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const listeners = new Map();
  const address = new URL('http://localhost:4321/');
  const browserHistory = { state: null, replaceState(state, _title, next) {
    this.state = state;
    if (next !== undefined) address.href = new URL(next, address).href;
  } };
  for (const [name, value] of Object.entries({ location: address, history: browserHistory,
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener: (type, listener) => listeners.get(type)?.delete(listener),
  })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  let mountedShell;
  t.after(() => {
    if (mountedShell) {
      mountedShell.state.bundle = null;
      mountedShell.shell.update();
      mountedShell.shell.element.remove();
    }
    for (const [name, descriptor] of savedGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const linkedProject = { ...project, repository_key: `repo:${'a'.repeat(64)}` };
  const guarded = stubGuardedView();
  const { opened, views } = stubViews();
  const entered = [];
  const open = views.plans.open;
  views.plans.open = (planId, options) => {
    entered.push(options?.decision?.decisionId);
    open(planId);
  };
  mountedShell = mountShell({ bundle: overviewBundle(linkedProject), views: { ...views, project: guarded } });
  const { shell } = mountedShell;
  await settle();
  shell.selectDestination('project');
  guarded.draft();
  const visit = decisionId => {
    address.hash = '#decision?' + new URLSearchParams({ project: linkedProject.project_id,
      repository: linkedProject.repository_key, plan: 'plan:shell', item: decisionId, revision: '1' });
    for (const listener of listeners.get('hashchange') ?? []) listener();
  };
  visit('decision:first');
  assert.equal(guarded.asked(), 1);
  assert.equal(shell.getStats().activeDestination, 'project');
  visit('decision:second');
  assert.equal(guarded.asked(), 1, 'a second hash does not open another confirmation');
  assert.equal(shell.getStats().activeDestination, 'project', 'a second hash cannot bypass pending confirmation');
  assert.deepEqual(opened, [], 'neither decision route mounts before Discard');
  guarded.settle(false);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'project');
  assert.equal(guarded.isDirty(), true, 'Keep editing retains the draft');
  assert.equal(address.hash, '', 'the rejected decision fragment cannot reopen after reload');
  visit('decision:third');
  assert.equal(guarded.asked(), 2, 'a later request can ask again');
  visit('decision:fourth');
  guarded.settle(true);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'plans');
  assert.deepEqual(opened, ['plan:shell']);
  assert.deepEqual(entered, ['decision:third']);
  assert.equal(address.hash, '', 'discard cannot retain a newer ignored decision fragment');
  visit('decision:fifth');
  shell.selectDestination('overview');
  shell.goBack();
  assert.deepEqual(entered, ['decision:third', 'decision:fifth', 'decision:fifth']);
  assert.equal(new URLSearchParams(address.hash.slice('#decision?'.length)).get('item'), 'decision:fifth',
    'Back restores the exact decision fragment for reload');
});

test('pre-init setup survives unchanged polls and yields to the initialized frame', async () => {
  storage.clear();
  const { shell, state } = mountShell({ bundle: null });
  await settle();
  const root = shellRoot(shell);
  assert.equal(root.dataset.initialized, 'false');
  assert.equal(root.querySelectorAll('[data-destination]').length, 0, 'no destinations before init');
  assert.equal(root.querySelector('.lb-sidebar'), null, 'no sidebar rail before init');
  assert.equal(root.querySelector('[role="tablist"], .lb-tabs, .lb-tab'), null, 'no tab strip before init');
  assert.equal(root.querySelector('[data-testid="shell-page-head"]'), null, 'no page header before init');
  assert.equal(root.querySelector('[data-testid="dock-panel"]'), null, 'no dock before init');
  const notice = root.querySelector('[data-testid="shell-uninitialized"]');
  assert.ok(notice, 'the pre-init notice renders');
  assert.equal(notice.querySelectorAll('.status')[0].dataset.state, 'unavailable');
  assert.equal(notice.querySelectorAll('p')[0].textContent,
    'Initialize the project in your workspace. Plans and project activity will appear here when it is ready.');
  const toggle = root.querySelector('[data-testid="shell-theme-toggle"]');
  toggle.focus();
  shell.update();
  assert.equal(root.querySelector('[data-testid="shell-theme-toggle"]'), toggle);
  assert.equal(document.activeElement, toggle);
  state.bundle = overviewBundle(project);
  shell.update();
  assert.equal(root.dataset.initialized, 'true');
  assert.equal(root.querySelector('[data-testid="shell-uninitialized"]'), null);
});

test('the live connection status retains its identity in the compact shell bar', async () => {
  storage.clear();
  const status = document.createElement('p'); status.textContent = 'Connected';
  const holder = { bundle: overviewBundle(project) };
  const shell = createProjectShell({ projectionProvider: () => holder.bundle, statusElement: status });
  assert.equal(shell.element.querySelector('.lb-topbar .shell-connection-status') === status, true);
  status.textContent = 'Disconnected';
  assert.match(shell.element.querySelector('.lb-topbar').textContent, /Disconnected/);
  holder.bundle = null; shell.update(); shell.element.remove();
});

test('explicit destination navigation starts at the top while polling retains the reading position', async () => {
  storage.clear();
  const { shell, state } = mountShell(); await settle();
  const main = shell.element.querySelector('.lb-shell-main');
  main.scrollTop = 800;
  shell.selectDestination('plans');
  assert.equal(main.scrollTop, 0);
  main.scrollTop = 500;
  state.bundle = structuredClone(state.bundle); state.bundle.snapshot.revision += 1;
  shell.update(); await settle();
  assert.equal(main.scrollTop, 500);
});

test('the frame mounts after init: grouped static sidebar, one content surface, no tab strip, hidden dock', async () => {
  storage.clear();
  const { shell } = mountShell();
  await settle();
  const root = shellRoot(shell);
  assert.equal(root.dataset.initialized, 'true');
  const destinations = [...root.querySelectorAll('[data-destination]')];
  assert.equal(destinations.length, PROJECT_DESTINATIONS.length, 'all sidebar destinations render (incl. the V2-T4 health row)');
  assert.ok(destinations.every(control => !control.disabled), 'every destination is selectable; missing data never disables a control');
  assert.deepEqual(destinations.map(control => control.dataset.destination),
    ['overview', 'project', 'plans', 'execution', 'health', 'git', 'evidence', 'research']);
  const more = root.querySelector('.shell-more');
  assert.ok(!more.open, 'the four everyday routes are visible without expanding More');
  assert.deepEqual([...more.querySelectorAll('[data-destination]')].map(control => control.dataset.destination),
    ['health', 'git', 'evidence', 'research']);
  const groups = [...root.querySelectorAll('.lb-sidebar-group-label')];
  assert.deepEqual(groups.map(node => node.textContent), ['Workspace', 'More'], 'destinations group under section headers');
  assert.deepEqual([...root.querySelectorAll('.lb-sidebar-group')].map(node => node.querySelectorAll('[data-destination]').length),
    [4, 4], 'the workspace and secondary destinations each have four rows');
  assert.equal(destinationButton(shell, 'overview').getAttribute('aria-current'), 'page', 'the sidebar marks the current destination');
  assert.ok(destinationButton(shell, 'overview').querySelector('svg'), 'rows are icon+label');
  // T20-RF count badges: the projection feeds the plans count; the empty
  // attention queue renders NO badge (never fake, never stale).
  assert.equal(destinationButton(shell, 'plans').querySelector('.lb-sidebar-badge')?.textContent, '1',
    'the projection plan count badges the Plans row');
  assert.equal(destinationButton(shell, 'overview').querySelector('.lb-sidebar-badge'), null,
    'an empty attention queue renders no badge');
  assert.equal(destinationButton(shell, 'plans').getAttribute('aria-label'), 'Plans (1)',
    'the count rides the accessible name too');
  assert.equal(root.querySelector('[role="tablist"], .lb-tabs, .lb-tab'), null, 'the tab strip is gone: no tablist anywhere');
  assert.ok(root.querySelector('[data-testid="shell-page-head"]'), 'the single page header renders');
  assert.equal(root.querySelector('[data-testid="shell-page-title"]').textContent, 'Overview', 'the page header names the destination');
  assert.equal(root.querySelector('[data-testid="shell-back"]'), null, 'no back affordance at the base of the stack');
  assert.equal(root.querySelector('[data-testid="shell-title"]').textContent, 'project:shell', 'the project name leads the context meta');
  assert.match(root.querySelector('[data-testid="shell-context"]').textContent, /BranchmainCommitb{12}/, 'worktree context in the header');
  assert.ok(root.querySelector('[data-testid="shell-content"] [data-testid="overview-view"]'), 'the overview renders inside the single content region');
  assert.equal(root.querySelector('[data-testid="shell-content"]').children.length, 1, 'exactly one mounted surface');
  assert.equal(root.querySelectorAll('h1').length, 1, 'exactly one h1 (the page title)');
  const dock = root.querySelector('[data-testid="dock-panel"]');
  assert.ok(dock, 'the dock renders as part of the frame');
  assert.equal(dock.hidden, true, 'the dock starts closed');
  assert.ok(root.querySelector('[data-testid="dock-inspector-region"]'), 'the inspector region lives in the dock');
  assert.ok(root.querySelector('[data-testid="dock-records-region"]'), 'the contributing-records region lives in the dock');
  const records = root.querySelector('[data-testid="overview-records"]');
  assert.ok(records, 'the overview records panel exists');
  assert.equal(root.querySelector('[data-testid="dock-panel"] [data-testid="overview-records"]'), records,
    'the records region migrated into the dock, not inline');
  assert.equal(root.querySelector('[data-testid="overview-view"] [data-testid="overview-records"]'), null,
    'no inline contributing-records region remains in the overview');
  assert.equal(root.querySelector('.lb-sidebar-footer'), null, 'the redundant identity footer is removed');
  assert.ok(root.querySelector('.lb-topbar [data-testid="shell-collapse"]'), 'navigation control stays available when the narrow rail is hidden');
});

test('opaque host project IDs use an observed workspace name without losing identity', async () => {
  storage.clear();
  const id = `trae:${'a'.repeat(64)}`;
  const opaque = { ...project, project_id: id, worktrees: { ...project.worktrees, entries: [
    { ...project.worktrees.entries[0], root: '/tmp/Venue rollout' },
  ] } };
  const { shell } = mountShell({ bundle: overviewBundle(opaque) });
  await settle();
  const root = shellRoot(shell);
  assert.equal(root.querySelector('.lb-topbar-title').textContent, 'Venue rollout');
  assert.equal(root.querySelector('.lb-topbar-title').title, id);
  assert.match(root.querySelector('[data-testid="shell-context"]').textContent, new RegExp(id));
  assert.equal(overviewBundle({ ...opaque, worktrees: null }).project_name, 'Workspace · aaaaaa');
});

test('node details contain projected information and remain dismissed through polling', async () => {
  storage.clear();
  const { shell, state } = mountShell(); await settle();
  const root = shellRoot(shell);
  const node = root.querySelector('.spike-node[data-node-id="plan:shell"]');
  node.focus(); node.click();
  const panel = root.querySelector('[data-testid="dock-panel"]');
  assert.match(panel.textContent, /Registered source/);
  assert.equal(panel.querySelector('[data-testid="spike-rename"]'), null, 'prototype mutation controls do not belong to real project details');
  assert.equal(root.querySelector('[data-testid="dock-records-region"]').hidden, true);
  const feedback = root.querySelector('.shell-agent-context [role="status"]');
  feedback.textContent = 'Copied'; node.click();
  assert.equal(feedback.textContent, '', 'a new selection cannot retain stale clipboard success');
  assert.equal(root.querySelector('.lb-shell-main').inert, false, 'wide details leave the workspace interactive');
  node.getClientRects = () => [];
  root.querySelector('[data-testid="dock-panel-close"]').click();
  assert.equal(document.activeElement === root.querySelector('[data-testid="shell-dock-trigger"]'), true, 'a hidden opener returns focus to Details');
  state.bundle = structuredClone(state.bundle); state.bundle.snapshot.revision += 1; shell.update(); await settle();
  assert.equal(shell.getStats().dockOpen, false, 'polling cannot reopen dismissed details');
  assert.equal(shell.getStats().overview.selectedNodeId, 'plan:shell', 'the selected graph item survives');
});

test('record details retain their contributing records across polling and close on navigation', async () => {
  storage.clear();
  const { shell, state } = mountShell(); await settle();
  const root = shellRoot(shell);
  root.querySelector('[data-metric-id]').click();
  const before = root.querySelector('[data-testid="overview-records"]').textContent;
  assert.equal(root.querySelector('[data-testid="dock-inspector-region"]').hidden, true, 'no stale node inspector accompanies a metric');
  state.bundle = structuredClone(state.bundle); state.bundle.snapshot.revision += 1; shell.update(); await settle();
  assert.equal(root.querySelector('[data-testid="overview-records"]').textContent, before);
  assert.equal(shell.getStats().dockOpen, true);
  assert.match(root.querySelector('.shell-agent-context textarea').value, /Project revision: 4/);
  shell.selectDestination('plans');
  assert.equal(shell.getStats().dockOpen, false, 'unrelated destinations do not retain overview details');
});

test('narrow details contain focus and release the workspace on Escape', async () => {
  storage.clear();
  const viewport = viewportQuery(true);
  const { shell } = mountShell({ viewport: viewport.query }); await settle();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const root = shellRoot(shell); const trigger = root.querySelector('[data-testid="shell-dock-trigger"]');
    trigger.focus(); trigger.click();
    const panel = root.querySelector('[data-testid="dock-panel"]');
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(root.querySelector('.lb-shell-main').inert, true);
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(root.querySelector('.lb-shell-main').inert, false);
    assert.equal(document.activeElement === trigger, true);
  } finally { detach.detach(); }
});

// V2-T1: the stacked header collapses into ONE compact icon top bar rendered
// by the shell itself — product badge + the current destination/item title
// (single truncating line) on the left, theme icon-toggle / dock trigger /
// rail collapse control on the right. No <select>, no density control.
test('the V2-T1 compact icon top bar replaces the stacked header', async () => {
  storage.clear();
  const { views } = stubViews();
  const { shell } = mountShell({ views });
  await settle();
  const root = shellRoot(shell);
  const bar = root.querySelector('[data-testid="shell-topbar"]');
  assert.ok(bar, 'the top bar renders as part of the shell');
  assert.equal(root.dataset.product, 'LazyBuddy', 'the frame provides accent tokens to the bar and rail');
  assert.equal(root.querySelectorAll('.lb-topbar').length, 1, 'exactly one bar, rendered by the shell (not the host page)');
  assert.ok(bar.querySelector('.lb-topbar-badge'), 'the product badge leads the bar');
  assert.equal(bar.querySelector('.lb-topbar-title').textContent, 'Shell', 'the workspace identity stays in the bar');
  assert.equal(root.querySelector('[data-testid="shell-page-title"]').textContent, 'Overview');
  assert.equal(bar.querySelector('.shell-finder-trigger').getAttribute('aria-keyshortcuts'), 'Control+K Meta+K');
  const toggle = bar.querySelector('[data-testid="shell-theme-toggle"]');
  assert.ok(toggle, 'the theme icon-toggle renders in the bar');
  assert.equal(toggle.tagName, 'BUTTON', 'the toggle is a button, not a select');
  assert.equal(bar.querySelector('select'), null, 'no <select> anywhere in the bar');
  assert.ok(toggle.querySelector('svg'), 'the toggle carries its glyph');
  assert.equal(toggle.getAttribute('aria-pressed'), 'true', 'aria-pressed reflects the resolved dark default');
  const dockTriggerInBar = bar.querySelector('[data-testid="shell-dock-trigger"]');
  assert.equal(dockTriggerInBar.getAttribute('aria-label'), 'Inspector');
  assert.ok(dockTriggerInBar, 'the dock trigger icon renders in the bar');
  assert.equal(root.querySelector('.lb-shell [data-testid="shell-dock-trigger"]'), null, 'the page head no longer carries the dock trigger');
  const collapse = bar.querySelector('[data-testid="shell-collapse"]');
  assert.ok(collapse, 'the rail control stays with the workspace identity');
  assert.equal(collapse.getAttribute('aria-controls'), 'workspace-navigation');
  assert.equal(root.querySelector('.lb-sidebar [data-testid="shell-collapse"]'), null, 'there is only one navigation control');
  assert.equal(collapse.getAttribute('aria-expanded'), 'true');
  assert.equal(root.querySelectorAll('[aria-label="Density"]').length, 0, 'no density segmented control mounts anywhere in the shell');

  shell.selectDestination('plans');
  shell.openPlan('plan:shell');
  assert.equal(root.querySelector('[data-testid="shell-page-title"]').textContent, 'Plan · Shell frame plan');
  shell.selectDestination('evidence');
  assert.equal(root.querySelector('[data-testid="shell-page-title"]').textContent, 'Evidence');
});

test('the theme icon-toggle cycles light -> dark -> system and persists under lazyseries-theme (stale_state)', async () => {
  const themeStorage = new Map();
  globalThis.localStorage = {
    getItem: key => (themeStorage.has(key) ? themeStorage.get(key) : null),
    setItem: (key, value) => themeStorage.set(key, String(value)),
  };
  try {
    storage.clear();
    const { shell } = mountShell();
    await settle();
    const toggle = shellRoot(shell).querySelector('[data-testid="shell-theme-toggle"]');
    assert.equal(toggle.dataset.mode, 'dark', 'the stored-preference-free default is dark (dark-first)');
    assert.equal(dom.document.documentElement.dataset.theme, 'dark');
    toggle.click();
    assert.equal(toggle.dataset.mode, 'system', 'dark cycles to system');
    assert.equal(toggle.getAttribute('aria-pressed'), 'true', 'system resolves dark without a matchMedia (dark-first fallback)');
    assert.equal(dom.document.documentElement.dataset.theme, 'dark');
    toggle.click();
    assert.equal(toggle.dataset.mode, 'light', 'system cycles to light');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(dom.document.documentElement.dataset.theme, 'light');
    toggle.click();
    assert.equal(toggle.dataset.mode, 'dark');
    assert.deepEqual([...themeStorage.entries()].at(-1), ['lazyseries-theme', 'dark'], 'every change persists');

    // Reload-shaped remount (stale_state): the stored preference wins at creation.
    const { shell: reloaded } = mountShell();
    await settle();
    const reloadedToggle = shellRoot(reloaded).querySelector('[data-testid="shell-theme-toggle"]');
    assert.equal(reloadedToggle.dataset.mode, 'dark', 'the stored theme is honored on the next mount');
    assert.equal(reloadedToggle.getAttribute('aria-label'), 'Theme: dark');
  } finally {
    delete globalThis.localStorage;
  }
});

test('one theme home per shell state: a host #theme select hides while the shell is mounted (V2-T8)', async () => {
  storage.clear();
  // The served dashboard header carries a legacy #theme select; while the
  // shell is mounted — framed OR chrome-less pre-init — the top-bar
  // icon-toggle is the one visible home. Only a torn-down shell restores it
  // (and the next mount re-suppresses), so no state ever shows both.
  const hostLabel = document.createElement('label');
  const hostSelect = document.createElement('select'); hostSelect.id = 'theme';
  hostLabel.append(hostSelect); dom.document.body.append(hostLabel);
  // mini-dom implements no Element.closest, so the suppressor hides the
  // select itself there; a real DOM hides its wrapping label. Either way
  // exactly one control surface disappears.
  const hiddenHome = () => Boolean(hostSelect.closest ? hostLabel.hidden : hostSelect.hidden);
  try {
    const { shell, state } = mountShell({ bundle: null });
    await settle();
    assert.equal(hiddenHome(), true, 'pre-init: the chrome-less top bar owns theme; the select hides');
    assert.ok(shellRoot(shell).querySelector('[data-testid="shell-theme-toggle"]'), 'the pre-init bar carries the toggle');
    state.bundle = overviewBundle(project); shell.update();
    await settle();
    assert.equal(hiddenHome(), true, 'framed: the select stays hidden');
    state.bundle = null; shell.update();
    await settle();
    assert.equal(hiddenHome(), true, 'back to pre-init after teardown: still exactly one visible home');
  } finally {
    hostLabel.remove();
  }
});

test('density follows the collapsed rail automatically; no user density setting persists', async () => {
  storage.clear();
  const { shell } = mountShell();
  await settle();
  const root = dom.document.documentElement;
  assert.equal(root.dataset.density, 'regular', 'the expanded rail keeps regular density');
  dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
  assert.equal(shellRoot(shell).querySelector('.lb-sidebar').dataset.collapsed, 'true');
  assert.equal(root.dataset.density, 'compact', 'the retracted rail switches the internal density token state');
  assert.equal(JSON.parse(storage.get('lazybuddy-shell-nav')).collapsed, true,
    'the collapse persists with the navigation state');
  dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
  assert.equal(root.dataset.density, 'regular', 'expanding restores regular');
});

// V2-T2 collapse matrix — the diagnosed regression: the <=48rem retraction
// was CSS-only and invisible to the state model (the control and Cmd/Ctrl+B
// flipped hidden state at narrow widths, persistence recorded the effective
// flip). The fix splits the explicit user choice from the narrow fact; every
// path below must land the rail, the control state and persistence in the
// same place.
test('collapse matrix: button, Cmd+B, Ctrl+B, reload restore, <=48rem auto-retract, focus (V2-T2)', async () => {
  const narrow = viewportQuery(false);
  const key = (extra, keyName = 'b') => dom.document.dispatchEvent({ type: 'keydown', key: keyName, code: 'KeyB', bubbles: true, cancelable: true, ...extra });
  const railState = shell => ({
    rail: shellRoot(shell).querySelector('.lb-sidebar').dataset.collapsed,
    control: shellRoot(shell).querySelector('[data-testid="shell-collapse"]')?.getAttribute('aria-expanded'),
  });
  const manualMount = () => {
    const holder = { bundle: overviewBundle(project) };
    const shell = createProjectShell({ projectionProvider: () => holder.bundle, product: { name: 'LazyBuddy' }, viewport: narrow.query });
    dom.document.body.append(shell.element);
    mounted[0] = { state: holder, shell };
    return { shell, drop() { holder.bundle = null; shell.update(); shell.element.remove(); } };
  };
  const storedChoice = () => JSON.parse(storage.get('lazybuddy-shell-nav')).collapsed;

  // 1. the « control in the top bar
  storage.clear();
  const first = mountShell({ viewport: narrow.query });
  await settle();
  assert.deepEqual(railState(first.shell), { rail: 'false', control: 'true' }, 'the rail starts expanded with an honest control');
  shellRoot(first.shell).querySelector('[data-testid="shell-collapse"]').click();
  assert.deepEqual(railState(first.shell), { rail: 'true', control: 'false' }, 'the « button retracts the rail and flips the control');
  assert.equal(storedChoice(), true, 'the explicit choice persists');
  shellRoot(first.shell).querySelector('[data-testid="shell-collapse"]').click();
  assert.deepEqual(railState(first.shell), { rail: 'false', control: 'true' }, 'the « button expands it again');

  // 2. Cmd+B and 3. Ctrl+B
  key({ metaKey: true });
  assert.deepEqual(railState(first.shell), { rail: 'true', control: 'false' }, 'Cmd+B retracts the rail');
  key({ ctrlKey: true });
  assert.deepEqual(railState(first.shell), { rail: 'false', control: 'true' }, 'Ctrl+B expands it again');
  key({}); // plain B never toggles
  assert.equal(railState(first.shell).rail, 'false', 'plain B never touches the rail');

  // 4. persisted reload restore (both stored states)
  key({ metaKey: true }); // collapsed=true stored
  assert.equal(storedChoice(), true);
  first.state.bundle = null; first.shell.update(); first.shell.element.remove();
  const reloadedCollapsed = manualMount();
  await settle();
  assert.deepEqual(railState(reloadedCollapsed.shell), { rail: 'true', control: 'false' }, 'the persisted retraction restores with an honest control');
  reloadedCollapsed.drop();
  storage.set('lazybuddy-shell-nav', JSON.stringify({ v: 1, collapsed: false, location: null }));
  const current = manualMount();
  await settle();
  assert.deepEqual(railState(current.shell), { rail: 'false', control: 'true' }, 'the persisted expansion restores too');

  // 5. <=48rem auto-retract: the narrow fact retracts the rail without
  // touching the persisted user choice, and going wide restores it.
  assert.equal(storedChoice(), false, 'the stored choice is expanded before narrowing');
  narrow.set(true);
  assert.deepEqual(railState(current.shell), { rail: 'true', control: 'false' }, 'the <=48rem query retracts the rail');
  assert.equal(storedChoice(), false, 'the auto-retract never persists as a user choice');
  narrow.set(false);
  assert.deepEqual(railState(current.shell), { rail: 'false', control: 'true' }, 'going wide restores the user choice');
  // A user toggle while narrow records the choice for the wide return only:
  narrow.set(true);
  shellRoot(current.shell).querySelector('[data-testid="shell-collapse"]').click();
  assert.deepEqual(railState(current.shell), { rail: 'false', control: 'true' }, 'Expand visibly opens navigation even in a narrow panel');
  assert.equal(storedChoice(), false, 'the toggle while narrow records the explicit expand choice');
  narrow.set(false);
  assert.deepEqual(railState(current.shell), { rail: 'false', control: 'true' }, 'the recorded choice applies once wide');

  // Reload while narrow with an explicit collapse stored: user choice OR
  // narrow fact, one honest state.
  key({ metaKey: true });
  assert.equal(storedChoice(), true);
  current.drop();
  narrow.set(true);
  const narrowReload = manualMount();
  await settle();
  assert.deepEqual(railState(narrowReload.shell), { rail: 'true', control: 'false' }, 'narrow reload: user choice OR narrow fact, one honest state');

  // Focus: neither path strands focus — a focused destination row survives
  // the retraction, and the bar control keeps its own focus.
  narrow.set(false);
  await settle();
  assert.equal(railState(narrowReload.shell).rail, 'true', 'the stored user choice keeps the rail retracted once wide');
  key({ metaKey: true }); // expand, so the retraction below is observable
  assert.equal(railState(narrowReload.shell).rail, 'false');
  const row = destinationButton(narrowReload.shell, 'overview');
  row.focus();
  key({ metaKey: true });
  assert.equal(railState(narrowReload.shell).rail, 'true', 'Cmd+B retracts the rail from the focused row');
  assert.equal(dom.document.activeElement, row, 'the focused destination row keeps focus through the Cmd+B retraction');
  assert.ok(row.querySelector('svg'), 'the collapsed rail row keeps its icon');
  assert.equal(row.getAttribute('title'), 'Overview', 'the collapsed rail row carries its label as a tooltip');
  const control = shellRoot(narrowReload.shell).querySelector('[data-testid="shell-collapse"]');
  control.focus();
  control.click();
  assert.equal(dom.document.activeElement, control, 'the bar control keeps focus through its own toggle');
});

test('named navigation groups and destination icons work in both rail states', async () => {
  storage.clear();
  const { shell } = mountShell();
  await settle();
  const rail = shellRoot(shell).querySelector('.lb-sidebar');
  const labels = [...rail.querySelectorAll('.lb-sidebar-group-label')];
  assert.deepEqual(labels.map(node => node.textContent), ['Workspace', 'More'], 'the divider labels render');
  for (const label of labels) assert.match(label.className, /lb-sidebar-group-label/, 'the label carries the divider class');
  // Icons stay visible on every row in both rail states.
  assert.ok([...rail.querySelectorAll('.lb-sidebar-destination')].every(control => control.querySelector('svg')), 'every row carries its icon');
  shell.selectDestination('git');
  dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
  const shared = await readFile(new URL('../ui/style.css', import.meta.url), 'utf8');
  assert.match(shared, /\.lb-sidebar\[data-collapsed='true'\]\s*\.lb-sidebar-group-label/, 'the collapsed rail drops the divider label for icon-only rows');
  assert.ok([...rail.querySelectorAll('.lb-sidebar-destination')].every(control => control.querySelector('svg')), 'icons remain visible on the icon-only rail');
});

test('a destination switch replaces the content in place (unmount the previous surface)', async () => {
  storage.clear();
  const { shell } = mountShell();
  await settle();
  assert.ok(shellRoot(shell).querySelector('[data-testid="overview-view"]'), 'the overview mounts first');

  assert.equal(shell.selectDestination('project'), true, 'the destination is selectable without live views');
  const unavailable = shellRoot(shell).querySelector('[data-testid="shell-destination-unavailable"]');
  assert.ok(unavailable, 'the unavailable state renders');
  assert.equal(unavailable.dataset.destination, 'project');
  assert.equal(unavailable.querySelectorAll('.status')[0].dataset.state, 'unavailable');
  assert.match(unavailable.textContent, /static projection bundle/, 'the explanation names the actual reason');
  assert.equal(shellRoot(shell).querySelector('[data-testid="overview-view"]'), null, 'the overview surface unmounted');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-content"]').contains(unavailable), true, 'the replacement renders in the content region');
  assert.equal(shell.getStats().activeDestination, 'project');
  assert.equal(destinationButton(shell, 'project').getAttribute('aria-current'), 'page', 'the sidebar current state follows the selection');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-page-title"]').textContent, 'Project', 'the page header follows the destination');

  shell.selectDestination('overview');
  assert.ok(shellRoot(shell).querySelector('[data-testid="overview-view"]'), 'switching back remounts the overview');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-destination-unavailable"]'), null, 'the unavailable panel unmounted');
  const back = shellRoot(shell).querySelector('[data-testid="shell-back"]');
  assert.ok(back, 'a navigation history exists');
  assert.equal(back.getAttribute('aria-label'), 'Back to Project');
  back.click();
  assert.equal(shell.getStats().activeDestination, 'project', 'back returns to the previous destination');
  assert.ok(shellRoot(shell).querySelector('[data-testid="shell-destination-unavailable"]'), 're-entering re-renders the unavailable state');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-back"]').getAttribute('aria-label'), 'Back to Overview', 'one entry remains on the stack');
  shellRoot(shell).querySelector('[data-testid="shell-back"]').click();
  assert.equal(shell.getStats().activeDestination, 'overview');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-back"]'), null, 'the stack emptied: no back affordance');
});

test('item navigation opens in place with a back affordance over the capped history stack', async () => {
  storage.clear();
  const { opened, views } = stubViews();
  const { shell } = mountShell({ views });
  await settle();
  shell.selectDestination('plans');
  shell.openPlan('plan:shell');
  assert.deepEqual(opened, ['plan:shell'], 'opening focuses the plan in the plans surface');
  assert.equal(shell.getStats().location.destination, 'plans');
  assert.equal(shell.getStats().location.item, 'plan:plan:shell', 'the location names the open item');
  assert.equal(shell.getStats().activeDestination, 'plans', 'an open item keeps the destination truthful');
  assert.equal(destinationButton(shell, 'plans').getAttribute('aria-current'), 'page');
  assert.ok(views.plans.element.parentNode, 'the plans surface is mounted in the content region');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-page-title"]').textContent, 'Plan · Shell frame plan', 'the page header carries the item title');
  assert.equal(shellRoot(shell).querySelector('.shell-page-kicker').textContent, 'Plans', 'the destination stays visible as the kicker');
  assert.match(shellRoot(shell).querySelector('[data-testid="shell-page-meta"]').textContent, /active · source current · plan revision 1/);
  const back = shellRoot(shell).querySelector('[data-testid="shell-back"]');
  assert.ok(back, 'the item context exposes the back affordance');
  assert.equal(back.getAttribute('aria-label'), 'Back to Plans');

  shell.selectDestination('overview');
  assert.equal(views.plans.element.parentNode, null, 'the plans surface unmounts when another destination replaces the content');
  shell.openPlan('plan:shell');
  assert.deepEqual(opened, ['plan:shell', 'plan:shell'], 're-opening the item re-enters the plan');
  shell.openPlan('plan:shell');
  assert.deepEqual(opened, ['plan:shell', 'plan:shell', 'plan:shell'], 're-navigating to the open location only re-enters it');
  assert.equal(shell.getStats().historyDepth, 4, 'the stack holds overview -> plans -> item -> overview; the repeat added nothing');
  shell.goBack();
  assert.deepEqual(shell.getStats().location, { destination: 'overview', item: null }, 'back returns to the previous location');
  shell.goBack();
  assert.equal(shell.getStats().location.item, 'plan:plan:shell', 'back walks to the plan item');
  shell.goBack();
  assert.equal(shell.getStats().location.item, null, 'back walks to the bare plans destination');
  shell.goBack();
  assert.equal(shell.getStats().activeDestination, 'overview', 'back walks to the overview');
  assert.equal(dom.document.activeElement, destinationButton(shell, 'overview'), 'focus lands on the destination row when no back remains');

  // The stack is small and capped, never a tab set.
  for (let index = 0; index < 40; index += 1) shell.openItem({ id: `plan:p${index}`, title: `P ${index}`, destination: 'plans', content: views.plans.element, enter: () => views.plans.open(`p${index}`) });
  assert.equal(shell.getStats().historyDepth, 24, 'the history depth caps at 24');
  let guard = 100;
  while (shell.getStats().historyDepth > 0 && guard > 0) { shell.goBack(); guard -= 1; }
  assert.equal(shell.getStats().historyDepth, 0);
  assert.ok(views.plans.element.parentNode, 'walking the whole stack lands on a mounted surface');
});

test('evidence items navigate in place and restore their surface on reload', async () => {
  storage.clear();
  const { opened, views } = stubViews();
  const { shell } = mountShell({ views });
  await settle();
  shell.openItem({ id: 'evidence:research/live.md', title: 'Evidence · research/live.md', destination: 'evidence',
    content: views.evidence.element, enter: () => views.evidence.activate() });
  assert.deepEqual(opened, ['evidence:activate'], 'the item enter activates the evidence surface');
  assert.equal(shell.getStats().location.destination, 'evidence');
  assert.equal(destinationButton(shell, 'evidence').getAttribute('aria-current'), 'page');
  const persisted = stored();
  assert.deepEqual(persisted.location, { destination: 'evidence', item: { id: 'evidence:research/live.md', title: 'Evidence · research/live.md', meta: '' } },
    'the navigation state persists destination + item');
});

test('the dock opens on selection, Escape closes it, focus returns to the invoking control', async () => {
  storage.clear();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const { shell } = mountShell();
    await settle();
    const dockToggle = shellRoot(shell).querySelector('[data-testid="shell-dock-trigger"]');
    const dock = shellRoot(shell).querySelector('[data-testid="dock-panel"]');
    assert.equal(dockToggle.getAttribute('aria-pressed'), 'false');
    dockToggle.click();
    assert.equal(dock.hidden, false, 'the page header trigger opens the dock');
    assert.equal(dockToggle.getAttribute('aria-pressed'), 'true');
    assert.ok(shell.getStats().dockOpen);
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(dock.hidden, true, 'Escape collapses the dock through the T11 overlay stack');
    assert.equal(dockToggle.getAttribute('aria-pressed'), 'false');

    const metric = shellRoot(shell).querySelector('[data-testid="overview-metrics"] [data-metric-id]');
    metric.focus();
    metric.click();
    assert.equal(dock.hidden, false, 'opening contributing records opens the dock on selection');
    assert.ok(shellRoot(shell).querySelector('[data-testid="dock-records-region"] [data-testid="overview-records"] .overview-record-list'),
      'the docked records region lists the contributing records');
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(dom.document.activeElement, metric, 'focus returns to the invoking control');
  } finally {
    detach.detach();
  }
});

// V2-T4 — the dock is a FLOATING OVERLAY, never a layout column. Geometry is
// CSS-side (the mini-dom has no layout engine), so the proof pairs the sheet
// audit with DOM structure: the panel is out of flow (fixed), the frame grid
// keeps its static two-track columns, and the main content element is the
// SAME untouched node across open/close — opening the dock can never resize
// it. 380–420px width clamp, capped height, elevation-3, rounded, and the
// scrim exists ONLY inside the narrow media block.
test('details join the wide frame and use a bounded drawer in narrower layouts', async () => {
  storage.clear();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const { shell } = mountShell();
    await settle();
    const root = shellRoot(shell);
  const dock = root.querySelector('[data-testid="dock-panel"]');
  const main = root.querySelector('.lb-shell-main');
  const frame = root.querySelector('[data-testid="shell-frame"]');
  assert.ok(main && frame, 'the frame and the main surface render');
  assert.equal(dock.parentNode === frame, true, 'the panel belongs to the same workspace frame');
  assert.equal(frame.contains(dock), true, 'the panel can occupy its own grid track');
  assert.equal(main.contains(dock), false, 'the dock never lives inside the main content surface');

  const mainIdentity = () => ({ node: main, className: main.className, style: main.getAttribute('style'), parent: main.parentNode });
  const closed = mainIdentity();
  root.querySelector('[data-testid="shell-dock-trigger"]').click();
  assert.equal(dock.hidden, false);
  assert.equal(root.getAttribute('data-dock-open'), 'true', 'the open state drives the scrim attribute');
  const opened = mainIdentity();
  assert.equal(opened.node, closed.node, 'the main surface is the same node with the dock open');
  assert.deepEqual([opened.className, opened.style, opened.parent], [closed.className, closed.style, closed.parent],
    'open changes nothing about the main surface geometry inputs (class, inline style, grid position)');
  dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
  assert.equal(dock.hidden, true);
  assert.equal(root.hasAttribute('data-dock-open'), false, 'the scrim attribute retires with the close');
  const reclosed = mainIdentity();
  assert.deepEqual([reclosed.className, reclosed.style, reclosed.parent], [closed.className, closed.style, closed.parent],
    'close restores the exact closed geometry inputs');

  const shellCss = await readFile(new URL('../ui/project-shell.css', import.meta.url), 'utf8');
  const styleCss = await readFile(new URL('../ui/style.css', import.meta.url), 'utf8');
  // The base dock is out of flow (fixed overlay) and its body scrolls internally.
  const baseDock = /\.lb-dock\s*\{[^}]*\}/.exec(styleCss)?.[0] ?? '';
  assert.match(baseDock, /position:\s*fixed/, 'the dock is a fixed overlay, never an in-flow column');
  assert.match(/\.lb-dock-body\s*\{[^}]*\}/.exec(styleCss)?.[0] ?? '', /overflow-y:\s*auto/, 'the dock body scrolls internally');
  assert.match(/\.lb-dock-body\s*\{[^}]*\}/.exec(styleCss)?.[0] ?? '', /overscroll-behavior:\s*contain/, 'the dock body owns the internal scroll');
  // The floating treatment: 380–420px clamp, capped height, rounded, elevation-3.
  const overlayRule = /\.project-shell \.lb-dock\s*\{[^}]*\}/.exec(shellCss)?.[0] ?? '';
  assert.ok(overlayRule, 'the floating overlay rule exists');
  assert.match(overlayRule, /inline-size:\s*min\(var\(--inspector\),100%\)/, 'the drawer fits its host width');
  assert.match(overlayRule, /max-block-size:\s*calc\(100dvh/, 'the panel height is capped');
  assert.match(overlayRule, /border-radius:\s*0/, 'the drawer aligns to the workspace edge');
  assert.match(overlayRule, /box-shadow:\s*var\(--elevation-3\)/, 'the panel floats at elevation-3');
  // The frame grid is static: two tracks, never dock-dependent.
  const frameRule = /\.lb-shell\s*\{[^}]*\}/.exec(styleCss)?.[0] ?? '';
  assert.match(frameRule, /grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)/, 'the frame keeps its static sidebar+main tracks');
  assert.match(shellCss, /data-dock-open[^{]*\{[^}]*grid-template-columns/, 'wide details reserve space rather than obscuring the workspace');
  // The scrim is narrow-only: the ::after rule must live INSIDE the <=48rem
  // block — its nearest enclosing @media header is the narrow query, it
  // appears exactly once (no unscoped duplicate), and no wide carve-out
  // exists.
  const scrimAt = shellCss.indexOf("[data-dock-open='true']::after");
  assert.ok(scrimAt !== -1, 'the scrim rule exists');
  assert.equal((shellCss.match(/\[data-dock-open='true'\]::after/g) ?? []).length, 1, 'exactly one scrim rule');
  const enclosing = shellCss.slice(0, scrimAt).lastIndexOf('@media');
  assert.ok(enclosing !== -1, 'the scrim lives inside a media block');
  assert.ok(shellCss.slice(enclosing).startsWith('@media (max-width: 74.99rem)'),
    'the scrim rule exists only inside the narrow media block');
  assert.match(shellCss.slice(scrimAt, shellCss.indexOf('}', scrimAt)), /background:\s*var\(--backdrop\)/, 'the scrim rides the modal backdrop token');
  for (const block of shellCss.split('@media (min-width').slice(1)) {
    assert.doesNotMatch(block.split('@media')[0], /\[data-dock-open='true'\]::after/, 'wide layout rules never define a scrim');
  }
  } finally {
    detach.detach();
  }
});

// V2-T4 session persistence (stale_state): the open state survives a
// reload-shaped remount under its own storage key, and the restored dock
// never steals focus at mount.
test('a reload closes a persisted dock when its selected record was not restored (stale_state)', async () => {
  storage.clear();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const { shell, state } = mountShell();
    await settle();
    assert.equal(storage.get('lazybuddy-shell-dock-open'), undefined, 'a closed dock persists nothing');
    shellRoot(shell).querySelector('[data-testid="shell-dock-trigger"]').click();
    assert.equal(storage.get('lazybuddy-shell-dock-open'), 'true', 'the open state persists under its session key');
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(storage.get('lazybuddy-shell-dock-open'), 'false', 'the close persists too');

    // Reload-shaped remount with the dock left OPEN.
    shellRoot(shell).querySelector('[data-testid="shell-dock-trigger"]').click();
    state.bundle = null; shell.update(); shell.element.remove();
    const focusBeforeRemount = dom.document.activeElement;
    const reloadedState = { bundle: overviewBundle(project) };
    const reloaded = createProjectShell({ projectionProvider: () => reloadedState.bundle, product: { name: 'LazyBuddy' } });
    dom.document.body.append(reloaded.element); mounted[0] = { state: reloadedState, shell: reloaded };
    await settle();
    assert.equal(reloaded.getStats().dockOpen, false, 'no empty inspector obscures the dashboard after reload');
    assert.equal(reloaded.element.querySelector('[data-testid="dock-panel"]').hidden, true);
    assert.equal(reloaded.element.querySelector('[data-testid="shell-dock-trigger"]').getAttribute('aria-pressed'), 'false',
      'the trigger reflects the closed dock');
    assert.notEqual(reloaded.element.getAttribute('data-dock-open'), 'true', 'no scrim remains');
    assert.equal(dom.document.activeElement, focusBeforeRemount, 'the restored dock never moves focus at mount');
    assert.notEqual(dom.document.activeElement, reloaded.element.querySelector('[data-testid="dock-panel-close"]'),
      'the restore path does not focus the dock close control');
    reloaded.element.querySelector('[data-testid="shell-dock-trigger"]').click();
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(reloaded.getStats().dockOpen, false, 'Escape still closes the restored dock through the overlay stack');
    assert.equal(storage.get('lazybuddy-shell-dock-open'), 'false');
  } finally {
    detach.detach();
  }
});

// V2-T4 cancel_resume: rapid open/close churn — trigger clicks, Escape spam
// and navigation while the dock flips — must land the dock, the trigger and
// the scrim attribute in the same state at every step, with no overlay-stack
// leak (a stray Escape after close never throws and never moves focus).
test('rapid dock open/close churn stays consistent across navigation (cancel_resume)', async () => {
  storage.clear();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const { shell } = mountShell();
    await settle();
    const root = shellRoot(shell);
    const dock = () => root.querySelector('[data-testid="dock-panel"]');
    const trigger = () => root.querySelector('[data-testid="shell-dock-trigger"]');
    const escape = () => dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    for (let index = 0; index < 100; index += 1) {
      trigger().click();
      if (index % 3 === 0) escape(); // Escape racing the next open
      trigger().click();
      if (index % 2 === 0) shell.selectDestination(index % 4 ? 'git' : 'evidence'); // navigation mid-churn
      const open = dock().hidden === false;
      assert.equal(shell.getStats().dockOpen, open, `step ${index}: getStats and the panel agree`);
      assert.equal(trigger().getAttribute('aria-pressed'), String(open), `step ${index}: the trigger stays honest`);
      assert.equal(root.hasAttribute('data-dock-open'), open, `step ${index}: the scrim attribute follows`);
      escape();
      assert.equal(dock().hidden, true, `step ${index}: Escape settles every state closed`);
      escape(); // a stray Escape on a closed dock is a no-op
    }
    shell.selectDestination('overview');
    assert.ok(root.querySelector('[data-testid="overview-view"]'), 'navigation after the churn lands on a mounted surface');
    assert.equal(storage.get('lazybuddy-shell-dock-open'), 'false', 'the churn settles closed in the session store');
  } finally {
    detach.detach();
  }
});

// V2-T4: the health workspace destination renders with the pulse glyph. The
// icon vocabulary of the sidebar library is out of scope for this task, so
// the shell swaps the health row's fallback grid glyph for the pulse after
// the rail mounts — label, tooltip and hit area stay the library's own.
test('opening Health reveals its pulse glyph in More', async () => {
  storage.clear();
  const { shell } = mountShell();
  await settle();
  const row = destinationButton(shell, 'health');
  assert.ok(row, 'the health destination row renders');
  assert.equal(row.querySelector('.lb-sidebar-destination-label').textContent, 'Health');
  const glyph = row.querySelector('svg path');
  assert.equal(glyph?.getAttribute('d'), 'M22 12h-4l-3 9L9 3l-3 9H2', 'the health row carries the pulse glyph');
  assert.equal(row.disabled, false, 'the destination is selectable; missing data renders an unavailable view, never a disabled control');
  assert.equal(shell.selectDestination('health'), true);
  assert.equal(shellRoot(shell).querySelector('.shell-more').open, true);
  const unavailable = shellRoot(shell).querySelector('[data-testid="shell-destination-unavailable"]');
  assert.ok(unavailable, 'without a mounted health view the honest unavailable panel renders');
  assert.equal(unavailable.dataset.destination, 'health');
  assert.equal(unavailable.querySelectorAll('.status')[0].dataset.state, 'unavailable');
});

// V2-T4: at narrow widths the subtle scrim dismisses the open dock — the
// scrim is the root's ::after, so its pointer events land on the root itself
// (a click on the dock or any content bubbles past the guard). Wide shells
// ignore root clicks entirely: no scrim, no dismissal.
test('the narrow scrim dismisses the open dock; wide root clicks never do', async () => {
  storage.clear();
  const narrow = viewportQuery(true);
  const wide = viewportQuery(false);
  // Each mount tears down the previous one — a leaked shell keeps its
  // document keydown listener alive and steals later tests' shortcuts.
  const mountWith = query => {
    for (const prev of mounted) { prev.state.bundle = null; prev.shell.update(); prev.shell.element.remove(); }
    mounted.length = 0;
    const state = { bundle: overviewBundle(project) };
    const shell = createProjectShell({ projectionProvider: () => state.bundle, product: { name: 'LazyBuddy' }, viewport: query });
    dom.document.body.append(shell.element); mounted.push({ state, shell });
    return shell;
  };

  const narrowShell = mountWith(narrow.query);
  await settle();
  narrowShell.element.querySelector('[data-testid="shell-dock-trigger"]').click();
  assert.equal(narrowShell.getStats().dockOpen, true);
  narrowShell.element.dispatchEvent({ type: 'click', bubbles: true }); // the scrim hit: target is the root
  assert.equal(narrowShell.getStats().dockOpen, false, 'a scrim click at <=48rem closes the dock');
  // A content click (bubbling from a child) never dismisses.
  narrowShell.element.querySelector('[data-testid="shell-dock-trigger"]').click();
  narrowShell.element.querySelector('[data-testid="shell-page-title"]').dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(narrowShell.getStats().dockOpen, true, 'clicks on real content keep the dock open');
  narrowShell.element.dispatchEvent({ type: 'click', bubbles: true });

  const wideShell = mountWith(wide.query);
  await settle();
  wideShell.element.querySelector('[data-testid="shell-dock-trigger"]').click();
  wideShell.element.dispatchEvent({ type: 'click', bubbles: true });
  assert.equal(wideShell.getStats().dockOpen, true, 'a wide shell has no scrim: root clicks never close the dock');
});

test('keyboard map: Cmd/Ctrl+1..8 destinations, Cmd/Ctrl+B retracts the rail, j/k sidebar traversal', async () => {
  storage.clear();
  const detach = installFocusSystem({ root: dom.document });
  try {
    const { views } = stubViews();
    const { shell } = mountShell({ views });
    await settle();
    shell.openPlan('plan:shell');
    dom.document.dispatchEvent({ type: 'keydown', key: '6', code: 'Digit6', metaKey: true, bubbles: true, cancelable: true });
    assert.equal(shell.getStats().activeDestination, 'git', 'Cmd/Ctrl+6 selects the sixth destination (git — health shifted the map) from anywhere');
    assert.equal(dom.document.activeElement, destinationButton(shell, 'git'), 'the shortcut focuses the sidebar destination');
    assert.equal(destinationButton(shell, 'git').getAttribute('aria-current'), 'page');
    dom.document.dispatchEvent({ type: 'keydown', key: '9', code: 'Digit9', ctrlKey: true, bubbles: true, cancelable: true });
    assert.equal(shell.getStats().activeDestination, 'git', 'a digit past the destinations is ignored');

    const rail = shellRoot(shell).querySelector('.lb-sidebar');
    assert.equal(rail.dataset.collapsed, 'false');
    assert.equal(destinationButton(shell, 'git').hasAttribute('title'), false, 'expanded rows show the visible label, no tooltip');
    dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
    assert.equal(rail.dataset.collapsed, 'true', 'Cmd/Ctrl+B retracts the sidebar to the icon rail');
    assert.equal(destinationButton(shell, 'git').getAttribute('title'), 'Git', 'rail rows carry their label as a tooltip while collapsed');
    assert.equal(stored().collapsed, true, 'the retraction persists with the navigation state');
    dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
    assert.equal(rail.dataset.collapsed, 'false', 'Cmd/Ctrl+B expands it again');
    dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', bubbles: true, cancelable: true });
    assert.equal(rail.dataset.collapsed, 'false', 'plain B never toggles the rail');

    const first = destinationButton(shell, 'overview');
    first.focus();
    press(first, 'j');
    assert.equal(dom.document.activeElement, destinationButton(shell, 'project'), 'j walks down the sidebar destinations');
    press(dom.document.activeElement, 'k');
    assert.equal(dom.document.activeElement, first, 'k walks back up');
  } finally {
    detach.detach();
  }
});

test('navigation state survives a reload-shaped remount through session storage (stale_state)', async () => {
  storage.clear();
  const { views } = stubViews();
  const { shell: first, state: firstState } = mountShell({ views });
  await settle();
  first.selectDestination('plans');
  first.openPlan('plan:shell');
  dom.document.dispatchEvent({ type: 'keydown', key: 'b', code: 'KeyB', metaKey: true, bubbles: true, cancelable: true });
  const before = first.getStats();
  assert.deepEqual(before.location, { destination: 'plans', item: 'plan:plan:shell' });
  assert.equal(before.historyDepth, 2);

  // A reload keeps the same origin storage; the shell remounts cold. The
  // prior instance tears down first — one shell per document. The reloaded
  // provider reads the mutable state so the NEXT mount's teardown can drop
  // its frame (and its document keydown listener) like every other shell.
  firstState.bundle = null; first.update(); first.element.remove();
  const reloadedState = { bundle: overviewBundle(project) };
  const reloaded = createProjectShell({ projectionProvider: () => reloadedState.bundle, product: { name: 'LazyBuddy' }, views });
  dom.document.body.append(reloaded.element); mounted[0] = { state: reloadedState, shell: reloaded };
  await settle();
  const after = reloaded.getStats();
  assert.deepEqual(after.location, before.location, 'destination and item restore after the reload');
  assert.equal(after.activeDestination, 'plans', 'the sidebar current state restores with it');
  assert.equal(reloaded.element.querySelector('.lb-sidebar').dataset.collapsed, 'true', 'the rail retraction restores');
  assert.ok(views.plans.element.parentNode, 'the plans surface is mounted again');
  assert.equal(reloaded.element.querySelector('[data-testid="shell-page-title"]').textContent, 'Plan · Shell frame plan');
  assert.equal(reloaded.element.querySelector('[data-testid="shell-content"]').children.length, 1, 'one surface, no residue');
});

test('polling refresh updates the overview in place and never resets the location, the stack or the dock', async () => {
  storage.clear();
  const { views } = stubViews();
  const { shell, state } = mountShell({ views });
  await settle();
  const overviewBefore = shellRoot(shell).querySelector('[data-testid="overview-view"]');
  shell.openPlan('plan:shell');

  const disclosure = shellRoot(shell).querySelector('[data-testid="shell-context"]');
  disclosure.open = true;
  state.bundle = overviewBundle({ ...project, revision: 9 });
  shell.update();
  await settle();
  assert.equal(shell.getStats().location.item, 'plan:plan:shell', 'the open item survives the refresh');
  assert.equal(shell.getStats().activeDestination, 'plans', 'the destination survives the refresh');
  assert.ok(views.plans.element.parentNode, 'the plans surface remains the mounted content');
  assert.equal(shellRoot(shell).querySelector('[data-testid="overview-view"]'), null, 'the fresh overview stays parked until the destination is visited again');
  assert.ok(shellRoot(shell).querySelector('[data-testid="shell-context"]') === disclosure, 'polling preserves the project disclosure');
  assert.equal(disclosure.open, true);
  assert.match(disclosure.textContent, /Projection revision9/, 'the context reflects the new revision');
  assert.ok(shellRoot(shell).querySelector('[data-testid="dock-panel"] [data-testid="overview-records"]'),
    'the docked records region re-adopts the fresh overview');
  shell.selectDestination('overview');
  const overviewAfter = shellRoot(shell).querySelector('[data-testid="overview-view"]');
  assert.ok(overviewAfter, 'visiting the destination mounts the fresh projection');
  assert.equal(overviewAfter, overviewBefore, 'the overview retains its interactive map while applying fresh data');
  shell.openPlan('plan:shell'); // the persisted location for the rebuild below

  // Losing the record tears the frame down; regaining it rebuilds with the
  // persisted location (the stale_state adversarial: reload preserves it).
  state.bundle = null;
  shell.update();
  assert.equal(shell.getStats().initialized, false);
  state.bundle = overviewBundle(project);
  shell.update();
  await settle();
  assert.equal(shell.getStats().initialized, true);
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: 'plan:plan:shell' }, 'the frame rebuild restores the persisted location');
  assert.equal(shell.getStats().historyDepth, 0, 'a cold rebuild starts a fresh back stack');
});

test('rapid navigation loops stay consistent: one surface, bounded stack (cancel_resume)', async () => {
  storage.clear();
  const { views } = stubViews();
  const { shell } = mountShell({ views });
  await settle();
  const content = () => shellRoot(shell).querySelector('[data-testid="shell-content"]');
  for (let index = 0; index < 25; index += 1) {
    shell.openItem({ id: `plan:rapid-${index}`, title: `Rapid ${index}`, destination: 'plans', content: views.plans.element, enter: () => views.plans.open(`rapid-${index}`) });
    assert.equal(content().children.length, 1, 'exactly one mounted surface at every step');
    shell.goBack();
    shell.selectDestination(index % 2 ? 'git' : 'evidence');
    shell.selectDestination('overview');
    assert.ok(shell.getStats().historyDepth <= 24, 'the stack stays capped through the loop');
  }
  assert.deepEqual(shell.getStats().location, { destination: 'overview', item: null }, 'the loop lands on the overview base');
  assert.ok(content().querySelector('[data-testid="overview-view"]'), 'the overview surface is mounted');
  shell.openPlan('plan:shell');
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: 'plan:plan:shell' }, 'navigation after the loop is exact — no residue, no duplicates');
});

test('a dirty surface guards in-place navigation: keep editing aborts, discard completes (T20)', async () => {
  storage.clear();
  const guarded = stubGuardedView();
  const { shell } = mountShell({ views: { project: guarded } });
  await settle();

  // Clean surface: navigation stays synchronous — no promise, no deferral.
  assert.equal(guarded.needsLeaveGuard(), false);
  shell.selectDestination('project');
  assert.equal(shell.getStats().activeDestination, 'project', 'a clean guarded surface navigates synchronously');
  shell.selectDestination('overview');
  assert.equal(shell.getStats().activeDestination, 'overview');

  // Dirty surface: a real sidebar row click asks first; the row marks itself
  // current on its own click, so the aborted navigation must restore it.
  shell.selectDestination('project');
  const depthBeforeGuard = shell.getStats().historyDepth;
  guarded.draft();
  destinationButton(shell, 'overview').click();
  await settle();
  assert.equal(shell.getStats().activeDestination, 'project', 'keep-editing-pending navigation never moved the surface');
  assert.equal(shell.getStats().historyDepth, depthBeforeGuard, 'no history entry is pushed while the guard is pending');
  assert.equal(guarded.asked(), 1, 'the guard asked exactly once');
  guarded.settle(false); // Keep editing
  await settle();
  assert.equal(shell.getStats().activeDestination, 'project', 'keep editing aborts the navigation in place');
  assert.equal(shell.getStats().historyDepth, depthBeforeGuard, 'keep editing changes nothing');
  assert.equal(guarded.isDirty(), true, 'keep editing preserves the dirty drafts (cancel_resume)');
  assert.equal(destinationButton(shell, 'project').getAttribute('aria-current'), 'page',
    'the sidebar still marks the dirty surface — the row that marked itself current on click is restored');
  assert.ok([null, ''].includes(destinationButton(shell, 'overview').getAttribute('aria-current')),
    'the abandoned destination row loses its premature current state');

  // A second leave attempt while dirty asks again; Discard completes it.
  destinationButton(shell, 'overview').click();
  await settle();
  assert.equal(guarded.asked(), 2, 'each leave attempt asks again — the first dialog never leaks');
  guarded.settle(true); // Discard
  await settle();
  assert.equal(shell.getStats().activeDestination, 'overview', 'discard completes the navigation');
  assert.equal(guarded.isDirty(), false, 'discard clears the surface drafts');
  assert.equal(shell.getStats().historyDepth, depthBeforeGuard + 1, 'the discard path pushes the left location onto the stack');
  assert.equal(shellRoot(shell).querySelector('[data-testid="shell-back"]').getAttribute('aria-label'), 'Back to Project');
});

test('the back affordance and the destination shortcut respect the same leave guard (T20)', async () => {
  storage.clear();
  const guarded = stubGuardedView();
  const { shell } = mountShell({ views: { project: guarded } });
  await settle();
  shell.selectDestination('project');
  assert.equal(shell.getStats().historyDepth, 1, 'overview sits under the project destination');

  // Dirty surface: back asks the same guard; the stack is not popped while
  // the dialog is pending and Keep editing pops nothing (cancel_resume).
  guarded.draft();
  shell.goBack();
  await settle();
  assert.equal(shell.getStats().activeDestination, 'project', 'back from a dirty surface holds while the guard is pending');
  assert.equal(shell.getStats().historyDepth, 1, 'the stack is not popped while the guard is pending');
  guarded.settle(false);
  await settle();
  assert.equal(shell.getStats().historyDepth, 1, 'keep editing pops nothing');
  assert.equal(guarded.isDirty(), true);

  shell.goBack();
  await settle();
  guarded.settle(true);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'overview', 'discard lets the back navigation complete');
  assert.equal(shell.getStats().historyDepth, 0, 'the back pop happened exactly once');
  assert.equal(guarded.isDirty(), false);

  // The dirty leg again, now through the Cmd/Ctrl destination shortcut.
  shell.selectDestination('project');
  guarded.draft();
  dom.document.dispatchEvent({ type: 'keydown', key: '1', code: 'Digit1', metaKey: true, bubbles: true, cancelable: true });
  await settle();
  assert.equal(shell.getStats().activeDestination, 'project', 'the shortcut navigation holds while the guard is pending');
  assert.equal(shell.getStats().historyDepth, 1, 'nothing was pushed while the guard was pending');
  guarded.settle(true);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'overview', 'discard lets the shortcut navigation complete');
  assert.equal(shell.getStats().historyDepth, 2, 'the discard path pushed the left location exactly once');
  assert.equal(guarded.isDirty(), false);
});


function browserNavigation(t, href = 'http://localhost:4321/') {
  const names = ['location', 'history', 'addEventListener', 'removeEventListener'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const address = new URL(href);
  const listeners = new Map();
  const entries = [{ url: address.href, state: null }];
  let index = 0;
  const emit = type => { for (const listener of listeners.get(type) ?? []) listener({ state: entries[index].state }); };
  const browser = {
    get state() { return entries[index].state; },
    get length() { return entries.length; },
    pushState(state, _title, url) {
      address.href = new URL(url ?? address.href, address).href;
      entries.splice(++index, entries.length, { url: address.href, state });
    },
    replaceState(state, _title, url) {
      address.href = new URL(url ?? address.href, address).href;
      entries[index] = { url: address.href, state };
    },
    go(delta) {
      const next = index + delta;
      if (next < 0 || next >= entries.length) return;
      index = next;
      const oldHash = address.hash;
      address.href = entries[index].url;
      emit('popstate');
      if (oldHash !== address.hash) emit('hashchange');
    },
    back() { this.go(-1); },
    forward() { this.go(1); },
  };
  for (const [name, value] of Object.entries({ location: address, history: browser,
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener: (type, listener) => listeners.get(type)?.delete(listener),
  })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    for (const prev of mounted) { prev.state.bundle = null; prev.shell.update(); prev.shell.element.remove(); }
    mounted.length = 0;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return { browser, address };
}

test('destination URLs support browser Back/Forward and reload without session storage', t => {
  storage.clear();
  const { browser, address } = browserNavigation(t);
  const { views, opened } = stubViews();
  let { shell } = mountShell({ views });
  shell.selectDestination('plans');
  assert.equal(address.searchParams.get('view'), 'plans', 'Plans must have a shareable URL');
  shell.selectDestination('evidence');
  assert.equal(browser.length, 3, 'each destination creates a browser history entry');
  browser.back();
  assert.equal(shell.getStats().activeDestination, 'plans');
  browser.forward();
  assert.equal(shell.getStats().activeDestination, 'evidence');
  shell.openPlan('plan:shell');
  assert.equal(address.searchParams.get('plan'), 'plan:shell');
  storage.clear();
  ({ shell } = mountShell({ views }));
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: 'plan:plan:shell' });
  assert.equal(opened.at(-1), 'plan:shell');
  assert.equal(shell.goBack(), true);
  assert.equal(shell.getStats().activeDestination, 'evidence', 'shell Back follows the same browser stack after reload');
  browser.forward();
  assert.equal(shell.getStats().location.item, 'plan:plan:shell');
});

test('empty research archive stays out of navigation until visited or populated', t => {
  storage.clear();
  browserNavigation(t);
  const { shell, state } = mountShell({ views: stubViews().views });
  const legacy = destinationButton(shell, 'research').parentNode;
  assert.equal(legacy.hidden, true);
  shell.selectDestination('research');
  assert.equal(legacy.hidden, false);
  shell.selectDestination('overview');
  assert.equal(legacy.hidden, true);
  state.bundle = overviewBundle({ ...project, research: [{ id: 'research:archive' }] });
  shell.update();
  assert.equal(legacy.hidden, false);
});

test('Agents link opens the execution destination and keeps the existing route', t => {
  storage.clear();
  const { browser, address } = browserNavigation(t, 'http://localhost:4321/?view=agents');
  const { shell } = mountShell({ views: stubViews().views });
  assert.equal(shell.getStats().activeDestination, 'execution');
  assert.equal(address.searchParams.get('view'), 'execution');
  shell.selectDestination('overview');
  browser.back();
  assert.equal(shell.getStats().activeDestination, 'execution');
});

test('work canvas opens directly and survives reload and browser history', t => {
  storage.clear();
  const { browser, address } = browserNavigation(t, 'http://localhost:4321/?view=canvas&plan=plan%3Ashell');
  const { views } = stubViews();
  const opened = [];
  views.plans.open = (id, options) => opened.push({ id, canvas: options.canvas });
  let { shell } = mountShell({ views });
  assert.deepEqual(opened.at(-1), { id: 'plan:shell', canvas: true });
  assert.equal(address.searchParams.get('view'), 'canvas');
  assert.equal(shell.getStats().activeDestination, 'plans');
  shell.openPlan('plan:shell');
  assert.equal(address.searchParams.get('view'), 'plans');
  assert.deepEqual(opened.at(-1), { id: 'plan:shell', canvas: false });
  browser.back();
  assert.deepEqual(opened.at(-1), { id: 'plan:shell', canvas: true });
  storage.clear();
  ({ shell } = mountShell({ views }));
  assert.deepEqual(opened.at(-1), { id: 'plan:shell', canvas: true });
  browser.forward();
  assert.deepEqual(opened.at(-1), { id: 'plan:shell', canvas: false });
});

test('canvas link without an available plan opens the plans list', t => {
  storage.clear();
  const { address } = browserNavigation(t, 'http://localhost:4321/?view=canvas&plan=missing');
  const { views, opened } = stubViews();
  const { shell } = mountShell({ views });
  assert.deepEqual(shell.getStats().location, { destination: 'plans', item: null });
  assert.equal(address.searchParams.get('view'), 'plans');
  assert.equal(address.searchParams.has('plan'), false);
  assert.equal(opened.length, 0);
});

test('explicit destination URL wins over stale session selection', t => {
  storage.set('lazybuddy-shell-nav', JSON.stringify({ location: { destination: 'plans', item: null } }));
  browserNavigation(t, 'http://localhost:4321/?view=git');
  const { shell } = mountShell({ views: stubViews().views });
  assert.equal(shell.getStats().activeDestination, 'git');
});

test('registered Evidence opens by exact artifact ID across history and reload', t => {
  storage.clear();
  const { browser, address } = browserNavigation(t);
  const { views } = stubViews();
  const artifactId = 'artifact:reports/delivery.log';
  const opened = [];
  const element = dom.document.createElement('section');
  views.evidence = {
    element,
    locationForArtifact(id) {
      if (id !== artifactId) return null;
      return { id: `evidence:${id}`, artifactId: id, destination: 'evidence', title: 'Delivery evidence',
        content: element, enter: () => opened.push(id) };
    },
  };

  let { shell } = mountShell({ views });
  shell.openPlan('plan:shell');
  shell.openItem(views.evidence.locationForArtifact(artifactId));
  assert.equal(address.searchParams.get('artifact'), artifactId);
  assert.equal(address.searchParams.has('plan'), false);
  browser.back();
  assert.equal(shell.getStats().location.item, 'plan:plan:shell');
  browser.forward();
  assert.equal(shell.getStats().location.item, `evidence:${artifactId}`);

  storage.clear();
  ({ shell } = mountShell({ views }));
  assert.equal(shell.getStats().location.item, `evidence:${artifactId}`);
  assert.deepEqual(opened, [artifactId, artifactId, artifactId]);

  address.searchParams.set('artifact', 'reports/unregistered.log');
  ({ shell } = mountShell({ views }));
  assert.deepEqual(shell.getStats().location, { destination: 'evidence', item: null });
  assert.equal(address.searchParams.has('artifact'), false);
});

test('an Agents item restores the exact run, task, and attempt through browser history', t => {
  storage.clear();
  const { browser, address } = browserNavigation(t);
  const { views } = stubViews();
  const executionLink = { runId: 'run:coverage', nativeProjectId: 'project:native',
    taskId: 'task:check', attemptId: 'attempt:2', planId: 'plan:shell' };
  const runLink = { runId: executionLink.runId, nativeProjectId: executionLink.nativeProjectId, planId: executionLink.planId };
  const opened = [];
  const content = dom.document.createElement('section');
  const id = 'execution:coverage/check/2';
  views.execution = {
    element: content,
    locationForRun(link) {
      if (!Object.entries(runLink).every(([key, value]) => link[key] === value)) return null;
      return { id: 'execution:coverage', destination: 'execution', title: 'Run coverage', content, executionLink: runLink,
        enter: () => opened.push(runLink) };
    },
    locationForTask(link) {
      if (!Object.entries(executionLink).every(([key, value]) => link[key] === value)) return null;
      return { id, destination: 'execution', title: 'Check coverage', content, executionLink,
        enter: () => opened.push(link) };
    },
  };
  let { shell } = mountShell({ views });
  shell.openPlan('plan:shell');
  shell.openItem(views.execution.locationForRun(runLink));
  assert.equal(address.searchParams.get('run'), runLink.runId);
  assert.equal(address.searchParams.get('fromPlan'), runLink.planId);
  assert.equal(address.searchParams.has('task'), false);
  storage.clear();
  ({ shell } = mountShell({ views }));
  assert.equal(shell.getStats().location.item, 'execution:coverage');
  shell.openItem(views.execution.locationForTask(executionLink));
  assert.equal(address.searchParams.get('attempt'), 'attempt:2');
  assert.equal(address.searchParams.get('nativeProject'), 'project:native');
  assert.equal(address.searchParams.has('plan'), false);

  storage.clear();
  ({ shell } = mountShell({ views }));
  assert.equal(shell.getStats().location.item, id);
  browser.back();
  assert.equal(shell.getStats().location.item, 'execution:coverage');
  browser.back();
  assert.equal(shell.getStats().location.item, 'plan:plan:shell');
  browser.forward();
  assert.equal(shell.getStats().location.item, 'execution:coverage');
  browser.forward();
  assert.equal(shell.getStats().location.item, id);
  assert.deepEqual(opened, [runLink, runLink, executionLink, executionLink, runLink, runLink, executionLink]);

  address.searchParams.set('run', 'run:different');
  ({ shell } = mountShell({ views }));
  assert.deepEqual(shell.getStats().location, { destination: 'execution', item: null });
  assert.equal(address.searchParams.has('task'), false);
});

test('browser Back respects dirty editor Keep editing and Discard', async t => {
  storage.clear();
  const { browser, address } = browserNavigation(t);
  const guarded = stubGuardedView();
  const { shell } = mountShell({ views: { ...stubViews().views, project: guarded } });
  shell.selectDestination('plans');
  shell.selectDestination('project');
  guarded.draft();
  browser.back();
  assert.equal(guarded.asked(), 1);
  assert.equal(shell.getStats().activeDestination, 'project');
  guarded.settle(false);
  await settle();
  assert.equal(address.searchParams.get('view'), 'project');
  assert.equal(shell.getStats().activeDestination, 'project');
  assert.equal(guarded.isDirty(), true);
  browser.back();
  guarded.settle(true);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'plans');
  browser.forward();
  assert.equal(shell.getStats().activeDestination, 'project');
});


test('decision URLs retain browser Back/Forward and exact reload selection', t => {
  storage.clear();
  const linkedProject = { ...project, repository_key: `repo:${'a'.repeat(64)}` };
  const hash = '#decision?' + new URLSearchParams({ project: linkedProject.project_id,
    repository: linkedProject.repository_key, plan: 'plan:shell', item: 'decision:first', revision: '1' });
  const { browser, address } = browserNavigation(t, `http://localhost:4321/${hash}`);
  const { views } = stubViews();
  const selected = [];
  views.plans.open = (planId, options) => selected.push({ planId, decision: options?.decision });
  const { shell } = mountShell({ views, bundle: overviewBundle(linkedProject) });
  assert.equal(selected.at(-1).decision.decisionId, 'decision:first');
  shell.selectDestination('evidence');
  assert.equal(address.hash, '');
  browser.back();
  assert.equal(selected.at(-1).decision.decisionId, 'decision:first');
  assert.equal(address.hash, hash);
  browser.forward();
  assert.equal(shell.getStats().activeDestination, 'evidence');
  assert.equal(address.hash, '');
});

test('repeated browser Back while a dirty confirmation is pending preserves the first target', async t => {
  storage.clear();
  const { browser, address } = browserNavigation(t);
  const guarded = stubGuardedView();
  const { shell } = mountShell({ views: { ...stubViews().views, project: guarded } });
  shell.selectDestination('plans');
  shell.selectDestination('evidence');
  shell.selectDestination('project');
  guarded.draft();
  browser.back();
  browser.back();
  assert.equal(guarded.asked(), 1);
  guarded.settle(true);
  await settle();
  assert.equal(shell.getStats().activeDestination, 'evidence');
  assert.equal(address.searchParams.get('view'), 'evidence');
});


test('Keep editing does not erase a decision link from the browser Back entry', async t => {
  storage.clear();
  const linkedProject = { ...project, repository_key: `repo:${'a'.repeat(64)}` };
  const hash = '#decision?' + new URLSearchParams({ project: linkedProject.project_id,
    repository: linkedProject.repository_key, plan: 'plan:shell', item: 'decision:first', revision: '1' });
  const { browser, address } = browserNavigation(t, `http://localhost:4321/${hash}`);
  const guarded = stubGuardedView();
  const { shell } = mountShell({ views: { ...stubViews().views, project: guarded }, bundle: overviewBundle(linkedProject) });
  shell.selectDestination('project');
  guarded.draft();
  browser.back();
  guarded.settle(false);
  await settle();
  assert.equal(address.searchParams.get('view'), 'project');
  browser.back();
  guarded.settle(true);
  await settle();
  assert.equal(address.hash, hash, 'cancelled traversal must preserve the historical decision route');
  assert.equal(shell.getStats().location.item, 'plan:plan:shell');
});
