// The destination registry also defines the stable Cmd/Ctrl+1…8 shortcuts.
// Grouping changes the visual order only. Selection, deep links and history
// all enter through the same guarded navigation path.
import { button, element, statusChip, sidebarNav, createDockPanel, createThemeToggle, sidebarActionIcon } from './components.mjs';
import { createOverviewView } from './overview.mjs';
import { displayProjectName } from './project-view-primitives.mjs';
import { decisionLinkUrl, readDecisionLink } from './decision-link.mjs';

export const PROJECT_DESTINATIONS = Object.freeze([
  { id: 'overview', label: 'Overview', group: 'Workspace' },
  { id: 'project', label: 'Project', group: 'Workspace' },
  { id: 'plans', label: 'Plans', group: 'Workspace' },
  { id: 'health', label: 'Health', group: 'More' },
  { id: 'execution', label: 'Agents', group: 'Workspace' },
  { id: 'git', label: 'Git', group: 'More' },
  { id: 'evidence', label: 'Evidence', group: 'More' },
  { id: 'research', label: 'Research', group: 'More' },
]);

// Item locations name their surface so the sidebar current state and
// getStats().activeDestination stay truthful while an item is open.
const ITEM_SURFACE = { plan: 'plans', evidence: 'evidence', research: 'research' };
const NAV_STORAGE_KEY = 'lazybuddy-shell-nav';
const BROWSER_NAV_KEY = 'lazyseries-shell-route';
const EXECUTION_ROUTE = [['run', 'runId'], ['nativeProject', 'nativeProjectId'], ['task', 'taskId'],
  ['attempt', 'attemptId'], ['fromPlan', 'planId']];
const DOCK_STORAGE_KEY = 'lazybuddy-shell-dock-open'; // V2-T4: dock open state, persisted per session
const FINDER_LIMIT = 12;
const HISTORY_LIMIT = 24; // the in-place back stack is small by design — not tabs
const DESTINATION_OF = id => (PROJECT_DESTINATIONS.some(destination => destination.id === id) ? id : ITEM_SURFACE[String(id).split(':')[0]]);
const DESTINATION_LABEL = id => PROJECT_DESTINATIONS.find(destination => destination.id === id)?.label ?? id;

// V2-T4 health destination glyph (Lucide activity/pulse geometry, ISC). The
// sidebar library's destination vocabulary lives in components.mjs (outside
// this task's owned changes), so the shell swaps the health row's fallback
// grid glyph for the pulse AFTER the rail mounts — the row keeps its label,
// tooltip and hit area exactly as the library builds them.
function pulseGlyph() {
  const trace = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  trace.setAttribute('d', 'M22 12h-4l-3 9L9 3l-3 9H2');
  return trace;
}

// V2-T4 dock content refinement: the adopted inspector sections (Summary /
// Source / Changes / Evidence / Edges) become compact stacked blocks with
// icon headers. Pure re-markup of the adopted nodes at adopt time — the
// spike module keeps building its own structure; the dock chrome only
// decorates it.
const DOCK_BLOCK_ICONS = {
  summary: ['M4 6h16', 'M4 12h16', 'M4 18h10'],
  source: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'],
  changes: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  evidence: ['m9 12 2 2 4-4', 'M21 12a9 9 0 1 1-9-9'],
  edges: ['M6 3v12', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 9a9 9 0 0 1-9 9'],
};
function dockBlockIcon(name) {
  const geometry = DOCK_BLOCK_ICONS[name];
  if (!geometry) return null;
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  for (const spec of geometry) {
    const shape = document.createElementNS(icon.namespaceURI, 'path');
    shape.setAttribute('d', spec);
    icon.append(shape);
  }
  return icon;
}

function refineDockInspector(node) {
  if (!node || node.dataset.dockRefined === 'true') return;
  node.dataset.dockRefined = 'true';
  for (const section of [...node.querySelectorAll('section')]) {
    section.classList.add('shell-dock-block');
    const heading = section.querySelector('h4') ?? section.querySelector('h3') ?? section.querySelector('h2');
    const key = String(heading?.textContent ?? '').trim().toLowerCase();
    const icon = dockBlockIcon(key);
    if (heading && icon) heading.prepend(icon);
  }
}

function readStored(key) {
  try {
    const raw = globalThis.sessionStorage?.getItem?.(key);
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value === 'object' ? value : null;
  } catch { return null; } // blocked or unavailable storage degrades to no persistence
}

function writeStored(key, value) {
  try {
    const storage = globalThis.sessionStorage;
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

export function createProjectShell({ projectionProvider, product = { name: 'LazySeries' }, callbacks = {}, views = {}, viewport = null, statusElement = null }) {
  if (typeof projectionProvider !== 'function') throw new TypeError('projectionProvider is required');
  // V2-T2 collapse state model. The reported regression: the <=48rem rail
  // retraction was CSS-only, invisible to the state model — at narrow widths
  // the control and Cmd/Ctrl+B flipped hidden state with no visual change
  // and persistence recorded the effective flip, desyncing reloads. The fix
  // separates the two inputs: `userCollapsed` is the explicit, persisted
  // choice; `narrowRetract` mirrors the <=48rem query. The rail shows the
  // OR of both, every state change re-syncs the top-bar control, and only
  // the user choice ever persists.
  const narrowQuery = viewport ?? (() => { try { return globalThis.matchMedia?.('(max-width: 48rem)') ?? null; } catch { return null; } })();
  const menuQuery = globalThis.matchMedia?.('(max-width: 34rem)');
  const detailQuery = (() => { try { return globalThis.matchMedia?.('(max-width: 74.99rem)') ?? narrowQuery; } catch { return narrowQuery; } })();
  let userCollapsed = false;
  let narrowRetract = Boolean(narrowQuery?.matches);
  let narrowExpanded = false;
  const root = element('section', 'project-shell stack');
  root.dataset.testid = 'project-shell';
  root.dataset.product = product.name;
  root.dataset.live = String(Object.keys(views).length > 0);
  let activeDestination = 'overview'; // remembered while no frame exists; the frame selects it on init
  let location = null; // { destination, item: { id, title, meta, content, enter } | null }
  const history = []; // fallback for hosts without browser history
  let browserIndex = 0;
  let browserReady = false;
  let overview = null;
  let bundle = null;
  let frame = null;
  let sidebar = null;
  let moreNavigation = null;
  let dock = null;
  let dockTrigger = null;
  let collapseControl = null; // the V2-T1 top-bar home of the rail collapse control
  let dockInspectorRegion = null;
  let dockRecordsRegion = null;
  let dockHelpRegion = null;
  let agentContext = null;
  let detailContext = null;
  let restoringOverview = false;
  let topBar = null;
  let workspaceName = null;
  let finder = null;
  let finderTrigger = null;
  let pageHead = null;
  let contentRegion = null;
  let frameRestored = false;
  let suppressedThemeControl = null; // the host page #theme select hidden while the bar toggle owns theme

  const viewFor = id => id === 'overview' ? overview : views[id] ?? null;
  const plansOfBundle = () => (Array.isArray(bundle?.snapshot?.plans) ? bundle.snapshot.plans : []);

  // The effective rail state (user choice OR narrow auto-retract), applied
  // without a notify so it never masquerades as a user action; sidebarNav
  // re-syncs the top-bar control, the row tooltips and the root density.
  function applyRailState() {
    if (!sidebar) return;
    const collapsed = narrowRetract ? !narrowExpanded : userCollapsed;
    sidebar.setCollapsed(collapsed, { notify: false });
    if (menuQuery?.matches) {
      collapseControl.setAttribute('aria-label', collapsed ? 'Show all navigation' : 'Show compact navigation');
      collapseControl.replaceChildren(sidebarActionIcon(collapsed ? 'menu' : 'close'));
    } else {
      collapseControl.replaceChildren(sidebarActionIcon('rail'));
    }
    collapseControl.title = collapseControl.getAttribute('aria-label');
  }

  function closeNavigation() {
    if (!menuQuery?.matches || !narrowExpanded) return;
    narrowExpanded = false;
    applyRailState();
    collapseControl.focus();
  }

  function renderUninitialized() {
    root.replaceChildren(buildTopBar(false));
    root.dataset.initialized = 'false';
    // V2-T8: the chrome-less pre-init bar carries the theme icon-toggle too,
    // so the legacy #theme select is suppressed from the moment the shell
    // mounts — exactly one visible theme home in every shell state. The
    // select stays the home only before the shell mounts (the pre-connect
    // login header), and releaseThemeControl on teardown restores it there.
    suppressThemeControl();
    const notice = element('div', 'panel notice stack');
    notice.dataset.testid = 'shell-uninitialized';
    notice.append(statusChip({ state: 'unavailable', label: 'Project setup needed' }),
      element('p', '', 'Initialize the project in your workspace. Plans and project activity will appear here when it is ready.'),
      );
    root.append(notice);
    callbacks.onStateChange?.({ initialized: false, destinations: [] });
  }

  function renderContextLine(fixture) {
    const context = element('details', 'meta shell-context');
    context.dataset.testid = 'shell-context';
    const summary = element('summary', 'shell-context-summary');
    summary.textContent = 'Workspace info';
    context.append(summary, element('dl', 'shell-context-body'));
    updateContextLine(context, fixture);
    return context;
  }

  function updateContextLine(context, fixture) {
    if (!context) return;
    const name = bundle.project_name ?? bundle.snapshot.project_id;
    const facts = [
      ['Project', name],
      ['Project ID', name === bundle.snapshot.project_id ? null : bundle.snapshot.project_id],
      ['Repository', fixture.projection.repository_key],
      ['Runtime', fixture.projection.runtime],
      ['Branch', fixture.context?.branch],
      ['Commit', fixture.context?.head?.slice(0, 12)],
      ['Observed', fixture.context?.observed_at],
      ['Projection revision', fixture.projection.revision],
      ['Baseline revision', fixture.projection.baseline_revision],
    ];
    const contents = context.querySelector('.shell-context-body');
    contents.replaceChildren();
    for (const [label, value] of facts) {
      if (value == null || value === '') continue;
      const detail = element('dd', '', String(value));
      if (label === 'Project') detail.dataset.testid = 'shell-title';
      contents.append(element('dt', '', label), detail);
    }
    if (workspaceName) {
      workspaceName.textContent = displayProjectName(name, bundle.snapshot.project_id);
      workspaceName.title = bundle.snapshot.project_id;
    }
  }

  function unavailablePanel(id) {
    const detail = Object.keys(views).length
      ? 'This view is unavailable in the current workspace.'
      : 'This static projection bundle contains only the overview. Open the connected dashboard for this view.';
    const panel = element('section', 'panel notice stack');
    panel.dataset.testid = 'shell-destination-unavailable';
    panel.dataset.destination = id;
    panel.append(statusChip({ state: 'unavailable', label: `${DESTINATION_LABEL(id)} unavailable` }),
      element('p', 'meta', detail));
    return panel;
  }

  // -- Navigation: one location, replaced in place, with a capped back stack --

  function surfaceFor(current) {
    if (current.item) return current.item.content ?? viewFor(current.destination)?.element ?? unavailablePanel(current.destination);
    return viewFor(current.destination)?.element ?? unavailablePanel(current.destination);
  }

  function renderPageHead() {
    if (!pageHead) return;
    const label = DESTINATION_LABEL(location.destination);
    const inItem = Boolean(location.item) && !views[location.destination]?.ownsItemHeading;
    pageHead.dataset.view = location.destination;
    pageHead.replaceChildren();
    const lead = element('div', 'cluster shell-page-lead');
    if (history.length > 0 || (browserReady && browserIndex > 0)) {
      const previous = history[history.length - 1];
      const previousLabel = previous ? (previous.item ? previous.item.title : DESTINATION_LABEL(previous.destination)) : null;
      const back = button('', () => goBack());
      back.className = 'lb-topbar-icon shell-back';
      back.append(sidebarActionIcon('collapse-left'));
      back.dataset.testid = 'shell-back';
      back.setAttribute('aria-label', previousLabel ? `Back to ${previousLabel}` : 'Back');
      back.title = back.getAttribute('aria-label');
      lead.append(back);
    }
    const titles = element('div', 'stack shell-page-titles');
    if (inItem) titles.append(element('p', 'shell-page-kicker meta', label));
    const title = element('h1', 'shell-page-title', inItem ? location.item.title : label);
    title.dataset.testid = 'shell-page-title';
    title.tabIndex = -1;
    titles.append(title);
    if (inItem && location.item.meta) {
      const meta = element('p', 'meta shell-page-meta', location.item.meta);
      meta.dataset.testid = 'shell-page-meta';
      titles.append(meta);
    }
    lead.append(titles);
    const bar = element('div', 'cluster spread shell-page-bar');
    bar.append(lead);
    pageHead.append(bar, renderContextLine(overview.getFixture()));
  }

  function browserEntry() {
    const entry = globalThis.history?.state?.[BROWSER_NAV_KEY];
    return entry?.project === bundle.snapshot.project_id && entry.repository === bundle.snapshot.repository_key
      && Number.isSafeInteger(entry.index) && entry.index >= 0 ? entry : null;
  }

  function writeBrowserLocation(next, push = false) {
    if (typeof globalThis.history?.pushState !== 'function') return;
    try {
      const url = new URL(globalThis.location.href);
      url.searchParams.set('view', next.destination === 'plans' && next.item?.canvas ? 'canvas' : next.destination);
      url.searchParams.delete('plan');
      url.searchParams.delete('artifact');
      if (next.destination === 'plans' && next.item?.id.startsWith('plan:')) {
        url.searchParams.set('plan', next.item.id.slice('plan:'.length));
      }
      if (next.destination === 'evidence' && next.item?.artifactId) {
        url.searchParams.set('artifact', next.item.artifactId);
      }
      for (const [parameter, key] of EXECUTION_ROUTE) {
        const value = next.destination === 'execution' ? next.item?.executionLink?.[key] : null;
        if (value) url.searchParams.set(parameter, value);
        else url.searchParams.delete(parameter);
      }
      if (next.item?.decision) {
        const link = decisionLinkUrl(url, bundle.snapshot, next.item.decision.planId, next.item.decision);
        if (link) url.hash = new URL(link).hash;
      } else if (url.hash.startsWith('#decision?')) url.hash = '';
      const index = browserIndex + (push ? 1 : 0);
      const state = { ...globalThis.history.state, [BROWSER_NAV_KEY]: {
        project: bundle.snapshot.project_id, repository: bundle.snapshot.repository_key, index,
      } };
      globalThis.history[push ? 'pushState' : 'replaceState'](state, '', url.href);
      browserIndex = index;
      browserReady = true;
    } catch { /* Hosts without URL history retain the in-place navigation stack. */ }
  }

  function linkedLocation() {
    const decision = readDecisionLink(globalThis.location?.hash, bundle.snapshot);
    if (decision && views.plans) return planLocation(decision.planId, decision);
    try {
      const url = new URL(globalThis.location.href);
      const view = url.searchParams.get('view');
      const destination = view === 'agents' ? 'execution' : view === 'canvas' ? 'plans' : view;
      if (!PROJECT_DESTINATIONS.some(entry => entry.id === destination)) return null;
      const planId = url.searchParams.get('plan');
      if (destination === 'plans' && planId && views.plans
        && (view !== 'canvas' || plansOfBundle().some(plan => plan.id === planId))) {
        return planLocation(planId, null, view === 'canvas');
      }
      if (destination === 'evidence') {
        const artifactId = url.searchParams.get('artifact');
        if (artifactId) return evidenceLocation(artifactId) ?? { destination, item: null };
      }
      if (destination === 'execution' && (url.searchParams.has('run') || url.searchParams.has('task'))) {
        const link = Object.fromEntries(EXECUTION_ROUTE.map(([parameter, key]) => [key, url.searchParams.get(parameter)]));
        return executionLocation(link) ?? { destination, item: null };
      }
      return { destination, item: null };
    } catch { return null; }
  }

  function onBrowserNavigation() {
    if (!frame || !browserReady) return;
    const next = linkedLocation() ?? { destination: 'overview', item: null };
    const entry = browserEntry();
    const targetIndex = entry?.index ?? browserIndex;
    const restore = () => {
      const current = browserEntry();
      if (current && current.index !== browserIndex) globalThis.history.go(browserIndex - current.index);
      else writeBrowserLocation(location);
    };
    if (pendingLeave) {
      if (!sameLocation(pendingLeave, next)) restore();
      return;
    }
    navigate(next, { push: false, browser: false, onCancel: restore, onPerform: () => {
      const current = browserEntry();
      browserIndex = targetIndex;
      history.length = 0;
      if (current && current.index !== targetIndex) globalThis.history.go(targetIndex - current.index);
    } });
  }

  function clearDecisionLinkOutside(next) {
    const address = globalThis.location;
    const decision = readDecisionLink(address?.hash, bundle.snapshot);
    const target = next.item?.decision;
    if (decision && (next.destination !== 'plans' || next.item?.id !== `plan:${decision.planId}`
      || target?.decisionId !== decision.decisionId || target?.revision !== decision.revision)) {
      try {
        const url = new URL(address.href);
        url.hash = '';
        const tab = globalThis.history;
        tab?.replaceState(tab.state, '', url.href);
      } catch { /* Embedded browsers can decline history updates. */ }
    }
  }

  function renderLocation(next) {
    dock?.close('navigation');
    detailContext = null;
    syncDetailContent();
    location = next;
    clearDecisionLinkOutside(next);
    activeDestination = next.destination;
    contentRegion.dataset.view = activeDestination;
    renderPageHead();
    contentRegion.replaceChildren(surfaceFor(next));
    const main = frame?.querySelector('.lb-shell-main');
    if (main) main.scrollTop = 0;
    sidebar?.navigate(next.destination);
    syncLegacyNavigation();
    if (moreNavigation?.querySelector('[aria-current="page"]')) moreNavigation.open = true;
    closeNavigation();
    if (next.item) next.item.enter?.();
    else viewFor(next.destination)?.activate?.();
    callbacks.onDestinationChange?.({ destination: next.destination, item: next.item?.id ?? null });
  }

  function sameLocation(left, right) {
    return left.destination === right.destination && (left.item?.id ?? null) === (right.item?.id ?? null)
      && Boolean(left.item?.canvas) === Boolean(right.item?.canvas)
      && (left.item?.decision?.decisionId ?? null) === (right.item?.decision?.decisionId ?? null)
      && (left.item?.decision?.revision ?? null) === (right.item?.decision?.revision ?? null);
  }

  // T20 navigation guard: a mounted surface that reports unsaved work (the
  // project editor through needsLeaveGuard/confirmLeave) must confirm before
  // the single surface replaces it. Clean surfaces keep the synchronous fast
  // path, so navigation stays immediate unless a guard actually intervenes;
  // only one guarded navigation is ever pending (the dialog is modal).
  let pendingLeave = null;

  function leaveGuardOf() {
    if (!frame || !location || pendingLeave) return null;
    const view = viewFor(location.destination);
    if (view && typeof view.needsLeaveGuard === 'function' && view.needsLeaveGuard()
      && typeof view.confirmLeave === 'function') return view;
    return null;
  }

  function navigate(next, { push = true, browser = true, onCancel = null, onPerform = null } = {}) {
    if (!frame) { activeDestination = next.destination; return; } // remembered; the frame selects it when the record initializes
    if (pendingLeave) {
      sidebar?.navigate(location?.destination ?? activeDestination);
      return;
    }
    if (location && sameLocation(location, next)) {
      onPerform?.();
      location = next;
      clearDecisionLinkOutside(next);
      next.item?.enter?.(); // re-entering the open location refreshes it without history noise
      if (browser) writeBrowserLocation(next);
      renderPageHead();
      return;
    }
    const perform = () => {
      onPerform?.();
      if (push && location) {
        history.push(location);
        if (history.length > HISTORY_LIMIT) history.shift();
      }
      if (browser) writeBrowserLocation(next, push && Boolean(location));
      renderLocation(next);
      persistNav();
    };
    const guard = leaveGuardOf();
    if (!guard) { perform(); return; }
    // The dirty surface asks first (Keep editing preserves every draft); the
    // navigation completes only on the explicit Discard.
    pendingLeave = next;
    void guard.confirmLeave({ trigger: globalThis.document?.activeElement ?? null })
      .then(proceed => {
        pendingLeave = null;
        if (proceed && frame) perform();
        // The sidebar row already marked itself current on its own click; an
        // aborted navigation restores the still-displayed destination.
        else if (frame) {
          if (!onCancel) clearDecisionLinkOutside(location);
          sidebar?.navigate(location.destination);
          onCancel?.();
        }
      });
  }

  function selectDestination(id, { push = true } = {}) {
    if (!PROJECT_DESTINATIONS.some(destination => destination.id === id)) return false;
    if (id !== 'overview') overview?.closeExpandedMap?.();
    navigate({ destination: id, item: null }, { push });
    return true;
  }

  function openItem({ id, title, meta = '', destination = null, content = null, enter = null, push = true,
    decision = null, artifactId = null, executionLink = null }) {
    if (!frame || id == null) return null;
    const surface = destination ?? DESTINATION_OF(String(id));
    if (!PROJECT_DESTINATIONS.some(entry => entry.id === surface)) return null;
    navigate({ destination: surface, item: { id: String(id), title: String(title ?? id), meta: String(meta ?? ''),
      content, enter, decision, artifactId, executionLink } }, { push });
    return String(id);
  }

  function evidenceLocation(artifactId) {
    if (!artifactId || artifactId.length > 256) return null;
    const item = views.evidence?.locationForArtifact?.(artifactId);
    return item ? { destination: 'evidence', item } : null;
  }

  function executionLocation(link) {
    if (!link?.runId || !link.nativeProjectId || (link.attemptId && !link.taskId)
      || EXECUTION_ROUTE.some(([, key]) => link[key] != null
        && (typeof link[key] !== 'string' || link[key].length > 256))) return null;
    const item = link.taskId ? views.execution?.locationForTask?.(link) : views.execution?.locationForRun?.(link);
    return item ? { destination: 'execution', item } : null;
  }

  function planLocation(planId, decision = null, canvas = false) {
    const view = views.plans;
    const plan = plansOfBundle().find(entry => entry.id === planId);
    return { destination: 'plans', item: {
      id: `plan:${planId}`, title: `Plan · ${plan?.title ?? planId}`,
      meta: plan ? `${plan.declared_lifecycle} · source ${plan.source_freshness} · plan revision ${plan.revision}` : '',
      content: view.element, enter: () => view.open(planId, { decision, canvas }), decision, canvas,
    } };
  }

  function openPlan(planId, { push = true, decision = null, canvas = false } = {}) {
    if (!views.plans) return push ? selectDestination('plans') : null;
    navigate(planLocation(planId, decision, canvas), { push });
    return `plan:${planId}`;
  }

  function openLinkedDecision(push = false) {
    if (!frame || !views.plans) return false;
    const decision = readDecisionLink(globalThis.location?.hash, bundle.snapshot);
    return Boolean(decision && openPlan(decision.planId, { push, decision }));
  }

  const onDecisionHashChange = () => {
    if (browserReady) onBrowserNavigation();
    else openLinkedDecision(true);
  };

  function goBack() {
    if (frame && browserReady && browserIndex > 0) {
      if (!pendingLeave) globalThis.history.back();
      return true;
    }
    if (!frame || history.length === 0) return false;
    if (pendingLeave) return true;
    const perform = () => {
      renderLocation(history.pop());
      const decision = location.item?.decision;
      if (decision) {
        try {
          const address = new URL(globalThis.location.href);
          const url = decisionLinkUrl(address, bundle.snapshot, decision.planId, decision);
          if (url) {
            address.hash = new URL(url).hash;
            const tab = globalThis.history;
            tab?.replaceState(tab.state, '', address.href);
          }
        } catch { /* The decision remains open if the embedded browser denies history updates. */ }
      }
      persistNav();
      // The affordance itself (or the destination row) keeps the focus after
      // the in-place swap; nothing else moves focus.
      const back = pageHead?.querySelector?.('[data-testid="shell-back"]');
      if (back) back.focus?.();
      else sidebar?.element?.querySelector?.(`[data-destination="${location.destination}"]`)?.focus?.();
    };
    const guard = leaveGuardOf();
    if (!guard) { perform(); return true; }
    // Back away from a dirty surface asks the same guard; the pop happens
    // only on the explicit Discard.
    pendingLeave = true;
    void guard.confirmLeave({ trigger: globalThis.document?.activeElement ?? null })
      .then(proceed => {
        pendingLeave = null;
        if (proceed && frame && history.length > 0) perform();
      });
    return true;
  }

  function persistNav() {
    // The bootstrap render must not clobber the saved session: persistence
    // starts only after the frame restored its state. V2-T2: only the USER's
    // explicit choice persists — the narrow auto-retract is a viewport fact,
    // never a stored preference (the restore/auto-retract desync).
    if (!frame || !frameRestored) return;
    const item = location?.item ? { id: location.item.id, title: location.item.title, meta: location.item.meta ?? '',
      executionLink: location.item.executionLink ?? undefined, ...(location.item.canvas ? { canvas: true } : {}) } : null;
    const stored = writeStored(NAV_STORAGE_KEY, { v: 1, collapsed: userCollapsed,
      location: location ? { destination: location.destination, item } : null });
    if (!stored && root.dataset.live === 'true' && location) {
      // Embedded browsers can deny storage but keep state on the current
      // history entry. Record only navigation, scoped to the bound project.
      const project = bundle.snapshot;
      const routeItem = item && (location.destination === 'plans' || location.item.artifactId || item.executionLink)
        ? { id: item.id, executionLink: item.executionLink, ...(item.canvas ? { canvas: true } : {}) } : null;
      try {
        const tab = globalThis.history;
        tab?.replaceState({ ...tab.state, [NAV_STORAGE_KEY]: {
          projectId: project.project_id, repository: project.repository_key,
          collapsed: userCollapsed, location: { destination: location.destination, item: routeItem },
        } }, '');
      } catch { /* Some embedded browsers also deny history state. */ }
    }
  }

  function restoreNav() {
    let saved = readStored(NAV_STORAGE_KEY);
    if (!saved && root.dataset.live === 'true') {
      try {
        const previous = globalThis.history?.state?.[NAV_STORAGE_KEY];
        const project = bundle.snapshot;
        if (previous?.projectId === project.project_id && previous.repository === project.repository_key) saved = previous;
      } catch { /* Restore the default destination if history is unavailable. */ }
    }
    frameRestored = true;
    if (typeof saved?.collapsed === 'boolean') userCollapsed = saved.collapsed;
    applyRailState();
    browserIndex = browserEntry()?.index ?? 0;
    const linked = linkedLocation();
    if (linked) { navigate(linked, { push: false }); return; }
    if (openLinkedDecision()) return;
    let restored = false;
    if (saved) {
      const destination = saved.location?.destination;
      const item = saved.location?.item;
      if (PROJECT_DESTINATIONS.some(entry => entry.id === destination)) {
        if (item && typeof item.id === 'string') {
          if (item.id.startsWith('plan:')) {
            const planId = item.id.slice('plan:'.length);
            if (destination === 'plans' && plansOfBundle().some(plan => plan.id === planId)) restored = openPlan(planId, { push: false, canvas: item.canvas === true }) != null;
          }
          else if (destination === 'evidence' && item.id.startsWith('evidence:')) {
            const linkedEvidence = evidenceLocation(item.id.slice('evidence:'.length));
            if (linkedEvidence) { navigate(linkedEvidence, { push: false }); restored = true; }
          }
          else if (destination === 'execution' && item.executionLink) {
            const linkedTask = executionLocation(item.executionLink);
            if (linkedTask) { navigate(linkedTask, { push: false }); restored = true; }
          }
          else if (views[destination]) {
            // Older item types can restore their surface without item focus.
            openItem({ id: item.id, title: String(item.title ?? item.id), meta: item.meta ?? '',
              destination, content: views[destination].element,
              enter: () => views[destination].activate?.(), push: false });
            restored = true;
          }
        }
        if (!restored) { navigate({ destination, item: null }, { push: false }); restored = true; }
      }
    }
    if (!restored) navigate({ destination: 'overview', item: null }, { push: false });
    persistNav();
  }

  // Cmd/Ctrl+1..8 selects the destination anywhere in the shell; Cmd/Ctrl+B
  // retracts the sidebar to its icon rail (the T20a map extension). Both
  // defer to any handler that consumed the event first.
  function handleDestinationShortcut(event) {
    if (event.defaultPrevented || !frame || frame.isConnected === false || event.altKey) return;
    if (event.key === 'Escape' && menuQuery?.matches && narrowExpanded && !dock?.isOpen?.() && !finder?.element.open) {
      event.preventDefault();
      closeNavigation();
      return;
    }
    if (!(event.metaKey || event.ctrlKey)) return;
    if (event.code === 'KeyK' && !event.shiftKey) {
      if (finder?.open(globalThis.document?.activeElement ?? finderTrigger)) event.preventDefault?.();
      return;
    }
    if (finder?.element.open) return;
    if (event.code === 'KeyB') {
      if (event.target?.isContentEditable) return; // never hijack a text editor's shortcut space
      event.preventDefault?.();
      sidebar.toggle();
      return;
    }
    const match = /^Digit([1-9])$/.exec(event.code ?? '');
    if (!match) return;
    const destination = PROJECT_DESTINATIONS[Number(match[1]) - 1];
    if (!destination) return;
    event.preventDefault?.();
    selectDestination(destination.id);
    for (const control of sidebar.element.querySelectorAll('[data-destination]')) {
      if (control.dataset.destination === destination.id) {
        if (menuQuery?.matches && !narrowExpanded && moreNavigation.contains(control)) pageHead.querySelector('h1')?.focus();
        else if (activeDestination === destination.id) {
          if (moreNavigation.contains(control)) moreNavigation.open = true;
          control.focus?.();
        }
      }
    }
  }

  function adoptDockRegions(view) {
    const inspectorNode = view.element.querySelector('[data-testid="spike-inspector"]');
    if (inspectorNode) { refineDockInspector(inspectorNode); dockInspectorRegion.replaceChildren(inspectorNode); }
    const recordsNode = view.element.querySelector('[data-testid="overview-records"]');
    if (recordsNode) dockRecordsRegion.replaceChildren(recordsNode);
  }

  // V2-T4: every dock open/close path (trigger click, Escape, selection
  // callbacks, session restore) lands here — the root data-dock-open drives
  // the narrow-only scrim and the trigger keeps its honest aria-pressed.
  function syncDockChrome() {
    const open = Boolean(dock?.isOpen?.());
    if (open) root.setAttribute('data-dock-open', 'true');
    else root.removeAttribute('data-dock-open');
    dockTrigger?.setAttribute('aria-pressed', String(open));
    dockTrigger?.setAttribute('aria-expanded', String(open));
    const modal = open && Boolean(detailQuery?.matches);
    dock?.setModal(modal);
    if (sidebar) sidebar.element.inert = modal;
    const main = frame?.querySelector('.lb-shell-main');
    if (main) main.inert = modal;
    if (topBar) topBar.inert = modal;
  }

  function syncDetailContent() {
    if (!dock) return;
    dockInspectorRegion.hidden = detailContext?.kind !== 'node';
    dockRecordsRegion.hidden = detailContext?.kind !== 'records';
    dockHelpRegion.hidden = Boolean(detailContext);
    dock.setTitle(detailContext?.title ? `Inspector · ${detailContext.title}` : 'Inspector');
    if (agentContext) agentContext.value = detailContext
      ? `Project: ${bundle.snapshot.project_id}\nRuntime: ${bundle.snapshot.runtime}\nProject revision: ${bundle.snapshot.revision}\nSelected: ${detailContext.id}\nTitle: ${detailContext.title}\nPlease inspect this item, its blockers and applicable evidence before proposing a change.` : '';
    const contextSection = agentContext?.parentNode?.parentNode;
    if (contextSection) contextSection.hidden = !detailContext;
    const copyFeedback = contextSection?.querySelector('[role="status"]');
    if (copyFeedback) copyFeedback.textContent = '';
  }

  function showDetails(context) {
    detailContext = context;
    syncDetailContent();
    if (restoringOverview) return;
    const trigger = overview?.element?.contains?.(globalThis.document?.activeElement) ? globalThis.document.activeElement : null;
    dock.open(trigger, { focus: Boolean(detailQuery?.matches) });
    if (context.kind === 'node' && !detailQuery?.matches) overview.focusNode(context.id);
  }

  // T20-RF sidebar count badges: the projection feeds the attention queue
  // length onto Overview and the declared plan count onto Plans. Missing or
  // zero counts render NO badge (setCount removes it) — never fabricated.
  function syncLegacyNavigation() {
    const researchRow = sidebar?.element.querySelector('[data-destination="research"]')?.parentNode;
    const findings = bundle?.snapshot?.research;
    if (researchRow) researchRow.hidden = Array.isArray(findings) && !findings.length && activeDestination !== 'research';
  }

  function syncSidebarCounts() {
    if (!sidebar) return;
    const attention = overview.getFixture().attentionQueue.length + (bundle.telemetry?.problems?.length ?? 0);
    sidebar.setCount('overview', attention);
    const plans = Number(bundle?.snapshot?.summary?.plan_count);
    sidebar.setCount?.('plans', Number.isFinite(plans) ? plans : 0);
    syncLegacyNavigation();
  }

  // V2-T1: while the frame exists, the top-bar theme icon-toggle is the one
  // appearance control. A host page that still carries a legacy #theme
  // select (the served dashboard header) has it hidden for the frame's
  // lifetime and restored when the record is lost — one home, either way.
  function suppressThemeControl() {
    // The attribute form (not '#theme') keeps the lookup testable under the
    // mini-dom harness; in a browser it selects the same node.
    const select = globalThis.document?.querySelector?.('[id="theme"]');
    if (!select) return;
    const control = typeof select.closest === 'function' ? select.closest('label') : null;
    const target = control ?? select;
    if (!target || target.hidden) return;
    target.hidden = true;
    suppressedThemeControl = target;
  }

  function releaseThemeControl() {
    if (suppressedThemeControl) suppressedThemeControl.hidden = false;
    suppressedThemeControl = null;
  }

  function createFinder() {
    const dialog = element('dialog', 'shell-finder');
    dialog.setAttribute('aria-labelledby', 'shell-finder-title');
    const title = element('h2', '', 'Search workspace');
    title.id = 'shell-finder-title';
    const header = element('header', 'cluster spread');
    const close = button('Close', () => dialog.close());
    header.append(title, close);
    const search = element('input', 'shell-finder-input');
    search.type = 'search';
    search.placeholder = 'Find a view or plan';
    search.setAttribute('aria-label', 'Find a view or plan');
    const results = element('ul', 'shell-finder-results');
    const status = element('p', 'meta shell-finder-status');
    status.setAttribute('role', 'status');
    dialog.append(header, search, results, status);
    let returnFocus = null;

    function render() {
      const query = search.value.trim().toLocaleLowerCase();
      const matches = value => value.toLocaleLowerCase().includes(query);
      const destinations = PROJECT_DESTINATIONS.filter(entry => matches(`${entry.label} ${entry.id}`))
        .map(entry => ({ label: entry.label, detail: entry.group, open: () => selectDestination(entry.id) }));
      const plans = query && views.plans ? plansOfBundle()
        .filter(plan => matches(`${plan.title ?? ''} ${plan.id}`))
        .slice(0, FINDER_LIMIT)
        .map(plan => ({ label: plan.title ?? plan.id, detail: 'Plan', open: () => openPlan(plan.id) })) : [];
      const visible = [...destinations, ...plans].slice(0, FINDER_LIMIT);
      results.replaceChildren(...visible.map(entry => {
        const item = element('li', '');
        const action = button(entry.label, () => {
          dialog.close();
          entry.open();
        });
        action.append(element('span', 'meta', entry.detail));
        item.append(action);
        return item;
      }));
      status.textContent = visible.length ? '' : 'No matching views or plans.';
      status.hidden = visible.length > 0;
    }
    search.addEventListener('input', render);
    dialog.addEventListener('keydown', event => {
      const options = [...results.querySelectorAll('button')];
      if (event.target === search && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        options[0]?.click();
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const current = options.indexOf(event.target);
      if (event.target !== search && current < 0) return;
      if (!options.length) return;
      event.preventDefault();
      const next = current + (event.key === 'ArrowDown' ? 1 : -1);
      (options[next] ?? search).focus();
    });
    dialog.addEventListener('close', () => {
      if (returnFocus?.isConnected) returnFocus.focus();
      else finderTrigger?.focus();
    });
    return { element: dialog, open(invoker) {
      if (typeof dialog.showModal !== 'function') return false;
      if (!dialog.open) {
        returnFocus = invoker;
        search.value = '';
        render();
        dialog.showModal();
      }
      search.focus();
      return true;
    } };
  }

  function buildTopBar(withChrome) {
    const bar = element('header', 'lb-topbar');
    bar.dataset.testid = 'shell-topbar';
    const lead = element('div', 'cluster lb-topbar-lead');
    const badge = element('span', 'lb-topbar-badge', product.family ?? 'LazySeries');
    const identity = element('div', 'shell-workspace-identity');
    if (withChrome) {
      workspaceName = element('span', 'lb-topbar-title');
      badge.textContent = product.name;
      identity.append(workspaceName, badge);
    } else {
      identity.append(badge, element('span', 'lb-topbar-title', 'No initialized project'));
    }
    lead.append(identity);
    if (statusElement) {
      statusElement.classList.add('shell-connection-status');
      lead.append(statusElement);
    }
    const actions = element('div', 'cluster lb-topbar-actions');
    actions.append(createThemeToggle().element);
    if (withChrome) {
      finderTrigger = button('', () => finder.open(finderTrigger));
      finderTrigger.append(sidebarActionIcon('search'), element('span', 'shell-finder-label', 'Search'));
      finderTrigger.className = 'shell-finder-trigger';
      finderTrigger.setAttribute('aria-label', 'Search workspace');
      finderTrigger.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
      finderTrigger.append(element('kbd', 'shell-finder-key', /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '') ? '⌘ K' : 'Ctrl K'));
      actions.prepend(finderTrigger);
      dockTrigger = button('', () => { syncDetailContent(); dock.toggle(dockTrigger); });
      dockTrigger.className = 'lb-topbar-details';
      dockTrigger.dataset.testid = 'shell-dock-trigger';
      dockTrigger.setAttribute('aria-pressed', String(dock?.isOpen?.() ?? false));
      dockTrigger.setAttribute('aria-label', 'Inspector');
      dockTrigger.title = 'Show or hide details for the selected item';
      dockTrigger.append(sidebarActionIcon('dock'), element('span', 'shell-dock-label', 'Inspector'));
      collapseControl = button('', null); // sidebarNav wires the click to its toggle
      collapseControl.className = 'lb-topbar-icon lb-topbar-collapse';
      collapseControl.dataset.testid = 'shell-collapse';
      collapseControl.setAttribute('aria-label', 'Collapse sidebar');
      collapseControl.setAttribute('aria-expanded', 'true');
      collapseControl.setAttribute('aria-controls', 'workspace-navigation');
      collapseControl.append(sidebarActionIcon('rail'));
      lead.prepend(collapseControl);
      actions.append(dockTrigger);
    }
    bar.append(lead, actions);
    topBar = bar;
    return bar;
  }

  function createOverview(next) {
    const nextOverview = createOverviewView({ bundle: next, showProjectIdentity: root.dataset.live !== 'true', callbacks: {
      onOpenCanvas: views.plans ? planId => openPlan(planId, { canvas: true }) : null,
      onNavigateDestination: destination => {
        selectDestination(destination);
        if (activeDestination === 'project') views.project?.openEditor?.();
      },
      onNodeSelect: event => {
        callbacks.onNodeSelect?.(event);
        if (restoringOverview && detailContext?.kind !== 'node') return;
        const fixture = nextOverview.getFixture();
        const node = fixture.nodes.flatMap(node => [node, ...(node.children ?? [])]).find(node => node.id === event.nodeId);
        showDetails({ kind: 'node', id: event.nodeId, title: node?.title ?? event.nodeId });
      },
      onNodeDrill: event => {
        if (callbacks.onPlanDrill) callbacks.onPlanDrill(event);
        else if (plansOfBundle().some(plan => plan.id === event.nodeId)) openPlan(event.nodeId);
      },
      onMapViewportChange: event => callbacks.onMapViewportChange?.(event),
      onRecordsOpened: event => {
        callbacks.onRecordsOpened?.(event);
        showDetails({ kind: 'records', id: event.id, title: event.title ?? event.id });
      },
    } });
    return nextOverview;
  }

  function buildFrame() {
    dockInspectorRegion = element('div', 'stack shell-dock-section');
    dockInspectorRegion.dataset.testid = 'dock-inspector-region';
    dockRecordsRegion = element('div', 'stack shell-dock-section');
    dockRecordsRegion.dataset.testid = 'dock-records-region';
    const dockBody = element('div', 'stack');
    dockHelpRegion = element('section', 'stack');
    dockHelpRegion.append(element('h3', '', 'Inspect without losing your place'),
      element('p', '', 'Select a graph item to see its status, source and dependencies. Select a metric or blocker to see the records behind it.'),
      element('p', 'meta', 'Use Open plan for requirements and linked runs. Copy agent context to discuss the selection in your existing chat. Changes and execution stay with your connected runtime.'));
    const contextSection = element('details', 'stack shell-agent-context');
    contextSection.append(element('summary', '', 'Discuss with your agent'));
    const label = element('label', 'stack', 'Context for your agent');
    agentContext = element('textarea'); agentContext.readOnly = true; agentContext.rows = 6;
    label.append(agentContext);
    const copyStatus = element('p', 'meta'); copyStatus.setAttribute('role', 'status');
    const copy = button('Copy agent context', async () => {
      try {
        if (!globalThis.navigator?.clipboard?.writeText) throw new Error('unavailable');
        await globalThis.navigator.clipboard.writeText(agentContext.value);
        copyStatus.textContent = 'Copied. Paste into your existing agent chat; nothing was sent.';
      } catch { copyStatus.textContent = 'Select and copy the context above, then paste it into your agent chat.'; agentContext.focus(); agentContext.select?.(); }
    });
    contextSection.append(label, copy, copyStatus);
    dockBody.append(dockHelpRegion, dockInspectorRegion, dockRecordsRegion, contextSection);
    dock = createDockPanel({ title: 'Inspector', content: dockBody, closeLabel: 'Close inspector', trapFocus: false,
      fallbackFocus: () => dockTrigger,
      description: 'Details for the selected item. Escape closes the panel and returns focus to its opener.',
      footer: element('p', 'meta', 'Select another item to compare. Esc closes details.'),
      persistKey: DOCK_STORAGE_KEY,
      onOpen: () => syncDockChrome(),
      onClose: () => syncDockChrome() });

    const groups = [];
    for (const destination of PROJECT_DESTINATIONS) {
      const group = groups.find(entry => entry.label === destination.group);
      if (group) group.destinations.push({ id: destination.id, label: destination.label });
      else groups.push({ label: destination.group, destinations: [{ id: destination.id, label: destination.label }] });
    }
    const bar = buildTopBar(true); // creates the collapse control the rail adopts
    sidebar = sidebarNav({ product: product.family ?? 'LazySeries', runtime: product.name,
      groups, identityPosition: 'footer',
      current: activeDestination,
      collapseControl,
      onNavigate: id => {
        if (location?.destination === id && !location.item) closeNavigation();
        selectDestination(id);
      },
      // A notify is a user-driven toggle (control click or Cmd/Ctrl+B): it
      // records the explicit choice and persists it; restore and auto-retract
      // go through applyRailState (notify: false) and persist nothing extra.
      onCollapse: value => {
        if (narrowRetract) narrowExpanded = !value;
        else userCollapsed = value;
        applyRailState();
        persistNav();
      } });
    // V2-T4: the health row carries the pulse glyph (the library's fallback
    // icon vocabulary is out of scope for this task; the swap is presentational).
    const healthGlyph = sidebar.element.querySelector('.lb-sidebar-destination[data-destination="health"] svg');
    healthGlyph?.replaceChildren(pulseGlyph());
    const secondary = sidebar.element.querySelector('.lb-sidebar-group-items[aria-label="More"]');
    const group = secondary.parentElement;
    moreNavigation = element('details', 'shell-more');
    const summary = element('summary', 'shell-more-trigger');
    summary.title = 'More destinations';
    summary.setAttribute('aria-label', 'More destinations');
    summary.append(group.querySelector('.lb-sidebar-group-label'), sidebarActionIcon('collapse-right'));
    moreNavigation.append(summary, secondary);
    group.append(moreNavigation);
    sidebar.element.id = 'workspace-navigation';
    sidebar.element.querySelector('.lb-sidebar-footer')?.remove();

    pageHead = element('header', 'shell-page-head stack');
    pageHead.dataset.testid = 'shell-page-head';
    contentRegion = element('div', 'shell-content stack');
    contentRegion.dataset.testid = 'shell-content';
    const main = element('div', 'lb-shell-main');
    main.append(pageHead, contentRegion);
    frame = element('div', 'lb-shell');
    frame.dataset.testid = 'shell-frame';
    frame.append(sidebar.element, main, dock.element);
    finder = createFinder();
    root.replaceChildren(bar, frame, finder.element);
    root.dataset.initialized = 'true';
    dock.close();
    syncDetailContent();
    syncDockChrome(); // a session-restored open dock announces itself to the chrome
    adoptDockRegions(overview);
    suppressThemeControl();
    syncSidebarCounts();
    applyRailState(); // the narrow fact applies even before any saved state exists
    restoreNav();
    globalThis.addEventListener?.('hashchange', onDecisionHashChange);
    globalThis.addEventListener?.('popstate', onBrowserNavigation);
    globalThis.document?.addEventListener?.('keydown', handleDestinationShortcut);
    callbacks.onStateChange?.({ initialized: true, destinations: PROJECT_DESTINATIONS.map(destination => destination.id) });
  }

  function teardownFrame() {
    moreNavigation = null;
    dock?.close('teardown');
    detailContext = null;
    globalThis.document?.removeEventListener?.('keydown', handleDestinationShortcut);
    globalThis.removeEventListener?.('hashchange', onDecisionHashChange);
    globalThis.removeEventListener?.('popstate', onBrowserNavigation);
    releaseThemeControl();
    frame = null; sidebar = null; dock = null; dockTrigger = null; collapseControl = null;
    if (finder?.element.open) finder.element.close();
    topBar = null; workspaceName = null; finder = null; finderTrigger = null;
    pageHead = null; contentRegion = null; frameRestored = false;
    location = null; history.length = 0; pendingLeave = null; browserReady = false; browserIndex = 0;
  }

  function refreshOverview() {
    // Polling-style refresh: preserve the focused object and view mode when a
    // new projection arrives; only the data changes, never the user's place —
    // and never the location, the back stack or the dock.
    const previous = overview?.getStats() ?? null;
    const previousRecords = overview?.getOpenRecords?.();
    overview.applyBundleUpdate(bundle);
    overview.pruneNotes();
    updateContextLine(pageHead?.querySelector('.shell-context'), overview.getFixture());
    syncSidebarCounts(); // count badges follow the fresh projection, never stale
    restoringOverview = true;
    try {
      const nodes = overview.getFixture().nodes.flatMap(node => [node, ...(node.children ?? [])]);
      if (previous?.selectedNodeId && nodes.some(node => node.id === previous.selectedNodeId)) overview.select(previous.selectedNodeId, { inspect: false });
      else if (detailContext?.kind === 'node') { detailContext = null; dock.close('selection-removed'); }
      if (previousRecords && detailContext?.kind === 'records') {
        const current = overview.restoreRecords(previousRecords);
        if (current) detailContext.title = current.title;
        else { detailContext = null; dock.close('record-removed'); }
      }
      syncDetailContent();
    } finally { restoringOverview = false; }
  }

  function update() {
    const next = projectionProvider();
    if (next == null) {
      if (root.dataset.initialized === 'false') return;
      bundle = null;
      overview?.dispose?.(); // T22: the dropped overview retires its clipped notes
      overview = null;
      teardownFrame();
      renderUninitialized();
      return;
    }
    const changed = bundle !== next;
    bundle = next;
    if (!overview) {
      overview = createOverview(bundle);
      buildFrame();
    } else if (changed) refreshOverview();
    for (const view of Object.values(views)) view?.update?.(bundle.snapshot ?? bundle);
  }

  update();
  // The <=48rem auto-retract tracks the live query for the shell's lifetime;
  // applyRailState no-ops while no frame exists, so teardown/rebuild cycles
  // never lose the narrow fact.
  narrowQuery?.addEventListener?.('change', () => {
    narrowRetract = Boolean(narrowQuery.matches);
    narrowExpanded = false;
    applyRailState();
  });
  // V2-T4: the narrow-only scrim dismisses the floating dock. The scrim is
  // the root's ::after, so its pointer events land on the root itself; clicks
  // on the dock or any real content bubble past this guard. Registered once
  // per shell (not per frame), so teardown/rebuild cycles never stack it.
  root.addEventListener('click', event => {
    if (event.target !== root || !dock?.isOpen?.() || !detailQuery?.matches) return;
    dock.close('scrim');
  });
  menuQuery?.addEventListener?.('change', applyRailState);
  detailQuery?.addEventListener?.('change', syncDockChrome);
  return {
    element: root,
    update,
    setViews(nextViews, nextProduct) {
      views = nextViews;
      product = nextProduct;
      root.dataset.product = product.name;
      root.dataset.live = String(Object.keys(views).length > 0);
      update();
    },
    selectDestination,
    openItem,
    openPlan,
    goBack,
    getStats() {
      const initialized = root.dataset.initialized === 'true';
      return {
        initialized,
        destinations: [...root.querySelectorAll('[data-destination]')].map(control => control.dataset.destination),
        activeDestination: initialized ? location?.destination ?? activeDestination : null,
        location: initialized && location ? { destination: location.destination, item: location.item?.id ?? null } : null,
        historyDepth: initialized ? (browserReady ? browserIndex : history.length) : 0,
        // Legacy tab-shaped fields kept for the frozen T14 proof
        // (test/overview.test.mjs reads them): the single surface reports
        // its location as the one-entry set.
        tabs: initialized && location ? [location.destination] : [],
        activeTab: initialized && location ? location.destination : null,
        dockOpen: initialized && dock ? dock.isOpen() : false,
        overview: overview?.getStats() ?? null,
      };
    },
  };
}
