import { button, element, segmentedControl, sidebarActionIcon } from './components.mjs';
import { createDocumentView } from './document-view.mjs';
import { createPlanActivity, readPlanActivityDisclosures, scopePlanActivity } from './plan-activity.mjs';
import { decisionLinkUrl } from './decision-link.mjs';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';
import { capturePlanTableFocus, createPlanWidgets, hasPlanWidgets, parsePlanWidgetBlocks, readPlanWidgetState } from './plan-widgets.mjs';
import { emptyState, list } from './project-view-primitives.mjs';
const PAGE_SIZE = 25;
const MAX_WIDGET_READERS = 24;
const MAX_READER_DISCLOSURES = 64;
const MAX_WIDGET_VIEW_LENGTH = 12_000;
const LIFECYCLES = ['draft', 'planned', 'active', 'paused', 'completed', 'superseded', 'abandoned'];
const lifecycleName = state => state ? state[0].toUpperCase() + state.slice(1) : 'Unknown';
const needsReview = plan => plan.source_freshness !== 'current' || plan.baseline_reference_status === 'stale';
const READER_STORAGE_KEY = 'lazyseries-plan-reader';
const PRESENTATIONS = [
  { value: 'overview', label: 'Canvas' }, { value: 'rendered', label: 'Document' }, { value: 'source', label: 'Source' },
];

function captureBoardFilterFocus(reader) {
  const active = document.activeElement;
  const selector = active?.matches('.plan-work-search') ? '.plan-work-search' : '.plan-work-status';
  if (!active?.matches(selector) || !reader.contains(active)) return null;
  const boards = () => Array.from(reader.querySelectorAll('.plan-work-board'));
  const key = boards().find(board => board.contains(active))?.dataset.planWidgetKey;
  if (!key) return null;
  const { selectionStart, selectionEnd, selectionDirection } = active;
  return () => {
    const board = boards().find(widget => widget.dataset.planWidgetKey === key);
    if (!board?.open) return;
    const control = board.querySelector(selector);
    control?.focus({ preventScroll: true });
    if (typeof selectionStart === 'number') {
      control?.setSelectionRange?.(selectionStart, selectionEnd, selectionDirection);
    }
  };
}

function readReader(project) {
  let saved;
  try { saved = JSON.parse(globalThis.sessionStorage?.getItem(READER_STORAGE_KEY) ?? 'null'); } catch { /* Storage can be blocked. */ }
  if (!saved) {
    try { saved = globalThis.history?.state?.[READER_STORAGE_KEY]; } catch { /* History can also be blocked. */ }
  }
  return saved && saved.projectId === project.project_id && saved.repository === project.repository_key
    && project.plans.some(plan => plan.id === saved.planId) && PRESENTATIONS.some(mode => mode.value === saved.mode)
    ? saved : null;
}

function savedWidgetState(reader, key) {
  const view = reader?.widgetView;
  if (view?.key !== key || typeof view.state !== 'string' || view.state.length > MAX_WIDGET_VIEW_LENGTH) return undefined;
  try {
    const entries = JSON.parse(view.state);
    if (!Array.isArray(entries) || entries.length > MAX_WIDGET_READERS + 1) return undefined;
    return new Map(entries.filter(entry => {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') return false;
      const state = entry[1];
      return state && typeof state === 'object' && !Array.isArray(state)
        && (state.canvasFilter === undefined || ['all', 'insights', 'work', 'context'].includes(state.canvasFilter))
        && (state.open === undefined || typeof state.open === 'boolean')
        && (state.boardMode === undefined || ['board', 'list'].includes(state.boardMode))
        && (state.boardQuery === undefined || (typeof state.boardQuery === 'string' && state.boardQuery.length <= 2000))
        && (state.boardStatus === undefined || ['', 'planned', 'in_progress', 'blocked', 'done'].includes(state.boardStatus))
        && (state.dataOpen === undefined || typeof state.dataOpen === 'boolean')
        && (state.trendPeriod === undefined || (typeof state.trendPeriod === 'string' && state.trendPeriod.length <= 2000))
        && (state.tableSorts === undefined || (Array.isArray(state.tableSorts) && state.tableSorts.every(sort =>
          sort === null || (typeof sort?.key === 'string' && Number.isInteger(sort.column) && sort.column >= 0
            && ['ascending', 'descending'].includes(sort.direction)))))
        && (state.disclosures === undefined || (Array.isArray(state.disclosures) && state.disclosures.every(item =>
          item && (item.label === undefined || typeof item.label === 'string') && typeof item.open === 'boolean')));
    }).map(([id, { open, boardMode, boardQuery, boardStatus, dataOpen, trendPeriod, tableSorts, disclosures, canvasFilter }]) => [id, { open, boardMode, boardQuery, boardStatus, dataOpen, trendPeriod, tableSorts, disclosures, canvasFilter }]));
  } catch { return undefined; }
}

function planBrief(text, blocks) {
  const prefix = (text ?? '').slice(0, 8192);
  const opening = blocks.length ? blocks : parseMarkdown(prefix).blocks;
  const first = opening.find(block => block.kind !== 'heading' || block.level > 2);
  if (first?.kind !== 'paragraph') return null;
  const brief = element('section', 'plan-brief');
  const excerpt = first.text.length > 520 ? first.text.slice(0, 520).replace(/\s+\S*$/, '') + '…' : first.text;
  brief.setAttribute('aria-label', 'Plan brief');
  brief.append(renderMarkdown(excerpt).element);
  return brief;
}

function writeReader(saved) {
  try {
    if (globalThis.sessionStorage) {
      globalThis.sessionStorage.setItem(READER_STORAGE_KEY, JSON.stringify(saved));
      return;
    }
  } catch { /* Use the current history entry when storage is blocked. */ }
  try {
    const tab = globalThis.history;
    tab?.replaceState({ ...tab.state, [READER_STORAGE_KEY]: saved }, '');
  } catch { /* Keep the reader usable without persistence. */ }
}

export function createPlansView(project, { adapter, onOpenRun, onEditProject, onOpenEvidence, onOpenPlan, onReturnToPlans,
  runSnapshot: initialRunSnapshot = null }) {
  const root = element('section', 'plan-browser plans-workspace');
  root.dataset.panel = 'index';
  const sidebar = element('aside', 'stack plan-index');
  sidebar.setAttribute('aria-label', 'Browse plans');
  const detail = element('section', 'stack plan-detail');
  detail.setAttribute('aria-label', 'Selected plan');
  let sourcesById = indexSources(project);
  let visibleCount = PAGE_SIZE;
  let savedReader = readReader(project);
  const widgetReaders = new Map();
  let captureWidgets;
  let runSnapshot = initialRunSnapshot;
  let selectedPlanId = savedReader?.planId ?? project.plans[0]?.id ?? null;
  let activated = false;
  let renderedReaderKey;
  let renderedIndexKey;
  let initialReaderObserver = null;
  let request = 0;
  let documentView = null;
  let loadedSourceId = null;
  let loadedSourceKey = null;
  let presentation = null;
  let status = 'all';
  let listScrollTop = null;
  let indexRoutePlan = null;
  const toolbar = element('div', 'plan-toolbar');
  const searchField = element('label', 'plan-search-field');
  const search = element('input', 'plan-search');
  search.type = 'search'; search.placeholder = 'Search plans…';
  search.setAttribute('aria-label', 'Find a plan by title, ID or source path');
  search.dataset.nativeSearch = 'true';
  searchField.append(sidebarActionIcon('search'), search);
  const quickFilters = element('div', 'plan-quick-filters');
  quickFilters.setAttribute('role', 'group');
  quickFilters.setAttribute('aria-label', 'Quick filters');
  const facets = element('div', 'plan-facets');
  facets.setAttribute('role', 'group');
  facets.setAttribute('aria-label', 'Plan status');
  const facetButtons = new Map();
  for (const state of ['all', 'review', ...LIFECYCLES]) {
    const name = state === 'all' ? 'All' : state === 'review' ? 'Needs review' : lifecycleName(state);
    const facet = button(name, () => { status = state; resetResults(); });
    facet.classList.add('plan-facet');
    facet.dataset.planStatus = state;
    const total = element('span', 'plan-facet-count');
    facet.append(total);
    (state === 'all' || state === 'review' ? quickFilters : facets).append(facet);
    facetButtons.set(state, { facet, name, total });
  }
  const order = element('select', 'plan-order');
  order.setAttribute('aria-label', 'Sort plans');
  for (const [value, label] of [['registered', 'Registered'], ['attention', 'Needs attention'], ['title', 'Title A–Z']]) {
    const option = element('option', '', label); option.value = value; order.append(option);
  }
  order.value = 'registered'; order.addEventListener('change', resetResults);
  toolbar.append(searchField, quickFilters);
  function clearFilters() {
    search.value = ''; status = 'all'; order.value = 'registered'; resetResults(); search.focus();
  }
  const clear = button('Reset', clearFilters);
  clear.setAttribute('aria-label', 'Clear filters and sorting');
  clear.classList.add('plan-clear-filters');
  const count = element('p', 'meta plan-count'); count.setAttribute('role', 'status');
  const listHeading = element('div', 'plan-index-heading');
  const filterPanel = element('details', 'plan-filter-panel');
  const filterLabel = element('summary', 'plan-filter-summary', 'Filter & sort');
  const filterTitle = element('span', '', 'Filter & sort');
  filterLabel.replaceChildren(filterTitle, sidebarActionIcon('collapse-right'));
  const filterControls = element('div', 'plan-filter-controls');
  const sortField = element('label', 'plan-sort-field');
  sortField.append(element('span', '', 'Sort by'), order);
  filterControls.append(facets, sortField, clear);
  filterPanel.append(filterLabel, filterControls);
  listHeading.append(count, filterPanel);
  const results = element('div', 'plan-result-scroll');
  const rows = element('div', 'plan-results');
  const showMore = button('Show more plans', () => {
    const firstNew = visibleCount;
    visibleCount += PAGE_SIZE;
    renderIndex();
    results.querySelectorAll('[data-plan-id]')[firstNew]?.focus();
  });
  const back = button('Plans', () => {
    const scrollTop = listScrollTop;
    onReturnToPlans?.(indexRoutePlan === selectedPlanId);
    showIndex();
    const scrollPort = root.closest?.('.lb-shell-main');
    const control = planControl(selectedPlanId);
    if (scrollPort && scrollTop !== null) scrollPort.scrollTop = scrollTop;
    if (control) control.focus({ preventScroll: scrollTop !== null });
    else search.focus();
  });
  back.classList.add('plan-back');
  back.setAttribute('aria-label', 'Back to plans');
  back.title = 'Back to plans';
  showMore.classList.add('plan-more');
  results.append(rows, showMore);
  sidebar.append(toolbar, listHeading, results);
  search.addEventListener('input', resetResults);
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const first = results.querySelector('[data-plan-id]');
    if (!first) return;
    if (event.key === 'Enter') first.click();
    if (event.key === 'ArrowDown') { event.preventDefault(); first.focus(); }
  });
  results.addEventListener('keydown', event => {
    if (!event.target?.dataset?.planId || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const rows = [...results.querySelectorAll('[data-plan-id]')];
    const next = rows[rows.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    (next ?? (event.key === 'ArrowUp' ? search : event.target)).focus();
  });

  function resetResults() {
    visibleCount = PAGE_SIZE;
    results.scrollTop = 0;
    renderIndex();
  }

  function renderFilters(matches, statusInventory) {
    const counts = new Map();
    let reviewCount = 0;
    for (const plan of matches) {
      counts.set(plan.declared_lifecycle, (counts.get(plan.declared_lifecycle) ?? 0) + 1);
      if (needsReview(plan)) reviewCount += 1;
    }
    const refined = status !== 'all' || order.value !== 'registered';
    const lifecycleFiltered = status !== 'all' && status !== 'review';
    filterTitle.textContent = lifecycleFiltered ? facetButtons.get(status).name : 'Filter & sort';
    filterLabel.dataset.active = String(lifecycleFiltered || order.value !== 'registered');
    clear.hidden = !search.value && !refined;
    for (const [state, { facet, name, total }] of facetButtons) {
      const amount = state === 'all' ? matches.length : state === 'review' ? reviewCount : (counts.get(state) ?? 0);
      facet.hidden = state !== 'all' && state !== 'review' && status !== state && !statusInventory.has(state);
      facet.setAttribute('aria-pressed', String(status === state));
      facet.setAttribute('aria-label', `${name}, ${amount} plan${amount === 1 ? '' : 's'}`);
      total.textContent = String(amount);
    }
  }

  function showIndex() {
    root.removeAttribute('data-focus-canvas');
    root.dataset.panel = 'index';
    indexRoutePlan = null;
    listScrollTop = null;
  }

  function selectPlan(planId, trigger) {
    if (onOpenPlan) {
      const fromIndex = detail.getClientRects && !detail.getClientRects().length;
      if (fromIndex) {
        listScrollTop = root.closest?.('.lb-shell-main')?.scrollTop ?? null;
        indexRoutePlan = planId;
      }
      onOpenPlan(planId, { push: Boolean(fromIndex) });
      if (fromIndex) detail.querySelector('.plan-detail-title')?.focus();
      else planControl(planId)?.focus({ preventScroll: true });
    } else {
      open(planId, trigger);
    }
    if (selectedPlanId === planId && presentation) rememberReader(planId, presentation);
  }

  function rememberReader(planId, mode, { openDisclosures, widgetView } = {}) {
    const previous = savedReader?.planId === planId ? savedReader : null;
    savedReader = { projectId: project.project_id, repository: project.repository_key, planId, mode,
      openDisclosures: openDisclosures ?? previous?.openDisclosures,
      widgetView: widgetView === undefined ? previous?.widgetView : widgetView };
    writeReader(savedReader);
  }

  function planControl(planId) {
    return [...results.querySelectorAll('[data-plan-id]')].find(control => control.dataset.planId === planId);
  }

  function lifecycleBadge(state) {
    const indicator = element('span', 'plan-lifecycle', lifecycleName(state));
    indicator.dataset.lifecycle = state;
    return indicator;
  }

  function indexSources(record) {
    return new Map(record.sources.map(source => [source.id, source]));
  }

  function sourceKey(plan) {
    const source = sourcesById.get(plan.source.source_id);
    return `${plan.source.source_id}\n${source?.accepted_sha256 ?? plan.source.sha256}\n${source?.observation?.sha256 ?? ''}\n${plan.title ?? plan.id}`;
  }

  function successorPlan(plan) {
    return plan.declared_lifecycle === 'superseded'
      ? project.plans.find(entry => entry.id === plan.supersession?.successor_plan_id && entry.id !== plan.id)
      : null;
  }

  function readerKey(plan, scoped) {
    const { native_observations, ...readerPlan } = plan;
    const source = sourcesById.get(plan.source.source_id);
    return JSON.stringify([project.project_id, project.repository_key, readerPlan, scoped, successorPlan(plan)?.id, successorPlan(plan)?.title,
      source?.revision, source?.path, source?.accepted_sha256, source?.observation?.sha256, source?.observation?.status]);
  }

  function indexKey() {
    return JSON.stringify([selectedPlanId, project.plans.map(plan => [plan.id, plan.title, plan.declared_lifecycle, plan.source_freshness,
      plan.baseline_reference_status, sourcesById.get(plan.source.source_id)?.path,
      (plan.native_observations ?? []).some(run => run.execution === 'failed')])]);
  }

  function appendJump(plan, runBar, showRendered) {
    if (!documentView || !plan.source.anchor_id?.startsWith('heading:')) return;
    const title = plan.source.anchor_id.slice('heading:'.length);
    const findOutline = () => [...documentView.element.querySelectorAll('.document-outline-list a')]
      .find(link => link.textContent === title);
    const jump = button('Jump to plan section', () => {
      showRendered();
      const outline = findOutline();
      if (!outline) return;
      const target = documentView.element.querySelector(outline.getAttribute('href'));
      if (!target) return;
      target.tabIndex = -1; target.scrollIntoView?.({ block: 'start' }); target.focus?.();
    });
    jump.dataset.action = 'jump-to-plan-section'; runBar.prepend(jump);
  }

  function updateWorkflowStatuses(scope = detail, plan = project.plans.find(entry => entry.id === selectedPlanId)) {
    const widgets = scope.querySelectorAll('.plan-widget-workflow');
    if (!widgets.length) return;
    const reference = runSnapshot?.freshness === 'snapshot' && plan?.native_runs?.find(run =>
      run.runtime === project.runtime && run.native_project_id === runSnapshot.project_id && run.run_id === runSnapshot.run_id);
    const context = reference ? {
      taskById: new Map(runSnapshot.tasks.map(task => [task.id, task])),
      onOpenTask: onOpenRun ? taskId => onOpenRun({ planId: plan.id, runId: reference.run_id,
        nativeProjectId: reference.native_project_id, taskId }) : undefined,
    } : undefined;
    for (const widget of widgets) widget.updateWorkflowContext?.(context);
  }

  async function open(planId, trigger = null, { refresh = false, decision = null, scopedActivity = null, canvas = false } = {}) {
    captureWidgets?.();
    captureWidgets = undefined;
    activated = true;
    initialReaderObserver?.disconnect();
    initialReaderObserver = null;
    const own = ++request;
    const changedPlan = selectedPlanId !== planId;
    selectedPlanId = planId;
    if (indexKey() !== renderedIndexKey) renderIndex();
    const plan = project.plans.find(entry => entry.id === planId);
    const retainedDocument = documentView?.element ?? null;
    const previousActivity = detail.dataset.planReaderId === planId ? detail.querySelector('.plan-activity') : null;
    const disclosures = previousActivity ? readPlanActivityDisclosures(previousActivity) : null;
    const savedDisclosures = savedReader?.planId === planId && Array.isArray(savedReader.openDisclosures)
      ? new Set(savedReader.openDisclosures.slice(0, MAX_READER_DISCLOSURES)
        .filter(key => typeof key === 'string' && key.length <= 256)) : undefined;
    const filters = previousActivity?.querySelector('.plan-activity-filters');
    const activityFilter = filters?.querySelector('[aria-pressed="true"]')?.dataset.segment;
    const filterHadFocus = filters?.contains(document.activeElement);
    const successorHadFocus = detail.dataset.planReaderId === planId
      && detail.querySelector('.plan-successor') === document.activeElement;
    detail.replaceChildren();
    if (plan) detail.dataset.planReaderId = planId;
    else delete detail.dataset.planReaderId;
    if (!plan) {
      renderedReaderKey = undefined;
      const unavailable = emptyState('Plan unavailable', 'This plan is no longer in the project.');
      unavailable.append(back);
      detail.append(unavailable);
      return;
    }
    const scoped = scopedActivity ?? scopePlanActivity(project, plan);
    renderedReaderKey = readerKey(plan, scoped);
    const head = element('header', 'plan-detail-header');
    const identity = element('div', 'plan-detail-identity');
    const heading = element('h2', 'plan-detail-title', plan.title ?? plan.id);
    heading.tabIndex = -1;
    const metadata = element('div', 'cluster plan-detail-meta');
    metadata.append(lifecycleBadge(plan.declared_lifecycle), element('span', 'meta', `Revision ${plan.revision}`));
    if (plan.source_freshness !== 'current') metadata.append(element('span', 'plan-warning', `Source ${plan.source_freshness}`));
    const staleItems = new Set(plan.stale_item_ids ?? []);
    const scopedItems = new Map(scoped.items.map(item => [item.id, item]));
    const reviewDecision = plan.baseline_refs.find(({ item_id }) => {
      const item = scopedItems.get(item_id);
      return item?.kind === 'decision' && (staleItems.has(item_id) || item.superseded_by);
    });
    if (reviewDecision) {
      const review = button('Review decisions', () => {
        showOverview();
        activity.focusDecision(reviewDecision.item_id, reviewDecision.item_revision);
      });
      review.classList.add('plan-review-jump');
      metadata.append(review);
    } else if (plan.baseline_reference_status === 'stale') {
      metadata.append(element('span', 'plan-warning', 'Baseline needs review'));
    }
    identity.append(heading, metadata);
    if (plan.declared_lifecycle === 'superseded' && plan.supersession) {
      const replacement = element('div', 'plan-supersession');
      const successor = successorPlan(plan);
      replacement.append(element('span', 'meta', 'Superseded by'));
      if (successor) {
        const link = button(successor.title ?? successor.id, event => {
          selectPlan(successor.id, event.currentTarget);
          detail.querySelector('.plan-detail-title')?.focus();
        });
        link.classList.add('plan-successor');
        replacement.append(link);
      } else {
        replacement.append(element('span', 'meta', 'Successor unavailable'));
      }
      if (plan.supersession.reason) replacement.append(element('p', 'meta plan-supersession-reason', plan.supersession.reason));
      identity.append(replacement);
    }
    head.append(back, identity);
    const runBar = element('div', 'cluster plan-actions');
    const source = sourcesById.get(plan.source.source_id);
    const editable = onEditProject && plan.source_freshness === 'current'
      && source?.observation?.status === 'current' && source.accepted_sha256 === plan.source.sha256;
    if (onEditProject) {
      const edit = button('Edit plan', () => onEditProject(plan));
      edit.classList.add('plan-edit');
      runBar.append(edit);
    }
    if (editable) {
      const add = button('Add widget', () => onEditProject(plan, { kind: 'insert_plan_widget',
        projectRevision: project.revision, sourceRevision: source.revision }));
      add.dataset.action = 'add-plan-widget';
      runBar.append(add);
    }
    const openRun = run => onOpenRun?.({ planId: plan.id, runId: run.run_id, nativeProjectId: run.native_project_id });
    for (const run of plan.native_runs ?? []) {
      const control = button(`Open run ${run.run_id}`, () => openRun(run));
      control.dataset.runId = run.run_id; runBar.append(control);
    }
    const loading = element('p', 'meta', 'Loading plan document…');
    loading.setAttribute('role', 'status');
    const host = element('div', 'plan-document-host');
    const sourceToolbar = element('div', 'plan-source-toolbar');
    const sourcePath = element('span', 'plan-source-path', sourcesById.get(plan.source.source_id)?.path ?? 'Plan document');
    const activityJump = button('Activity', () => {
      showOverview();
      const heading = activity?.querySelector('.plan-activity-history h3');
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    });
    activityJump.classList.add('plan-activity-jump');
    const summary = element('div', 'plan-presentation plan-summary');
    const documentPanel = element('div', 'plan-presentation');
    let widgetBlocks;
    let activity;
    const readWidgetBlocks = () => widgetBlocks ??= parsePlanWidgetBlocks(plan.text);
    if (changedPlan || !presentation) {
      const structured = () => plan.baseline_refs.some(({ item_id }) => scopedItems.get(item_id)?.kind === 'decision')
        || hasPlanWidgets(readWidgetBlocks());
      presentation = savedReader?.planId === planId ? savedReader.mode : structured() ? 'overview' : 'rendered';
    }
    if (decision || canvas) presentation = 'overview';
    const nextKey = sourceKey(plan);
    const contextTitle = plan.title ?? plan.id;
    let loaded = !changedPlan && !refresh && documentView && loadedSourceKey === nextKey;
    let pending = null;
    let failure = null;
    const switcher = segmentedControl({ label: 'Workspace presentation', current: presentation,
      options: PRESENTATIONS,
      onChange: mode => {
        renderMode(mode);
        rememberReader(planId, mode);
        if (mode !== 'overview') void loadDocument();
      } });
    for (const control of switcher.element.querySelectorAll('button')) {
      control.dataset.documentMode = control.dataset.segment;
    }
    sourceToolbar.append(switcher.element, activityJump, runBar, sourcePath);
    host.append(sourceToolbar, summary, documentPanel);
    function showOverview() {
      switcher.setCurrent('overview');
      renderMode('overview');
    }
    const showRendered = () => {
      switcher.setCurrent('rendered');
      renderMode('rendered');
      rememberReader(planId, 'rendered');
      void loadDocument();
    };
    function renderMode(mode) {
      presentation = mode;
      sourceToolbar.dataset.mode = mode;
      sourcePath.hidden = mode === 'overview';
      summary.hidden = mode !== 'overview';
      documentPanel.hidden = mode === 'overview';
      if (mode !== 'overview' && documentPanel.contains(documentView?.element)) documentView.setMode(mode);
      if (mode !== 'overview' || summary.firstChild) return;
      const openDocument = () => {
        showRendered();
        switcher.element.querySelector('[data-document-mode="rendered"]')?.focus();
      };
      const blocks = readWidgetBlocks();
      activity = createPlanActivity(scoped, plan, { onOpenEvidence, activityFilter, openDisclosures: disclosures?.open ?? savedDisclosures,
        onOpenRun: onOpenRun ? openRun : undefined,
        decisionLink: onOpenPlan ? target => decisionLinkUrl(globalThis.location, project, planId, target) : undefined });
      const widgetKey = JSON.stringify([project.project_id, project.repository_key, planId, plan.source.source_id, plan.source.anchor_id]);
      const widgets = createPlanWidgets(blocks, { heading: '', onOpenDocument: openDocument,
        artifacts: scoped.artifacts,
        onOpenEvidence: onOpenEvidence && (path => { if (own === request && selectedPlanId === planId) onOpenEvidence(path); }),
        widgetState: widgetReaders.get(widgetKey) ?? savedWidgetState(savedReader, widgetKey),
        onEditWidget: editable ? block => onEditProject(plan, { ...block, kind: 'set_plan_widget', projectRevision: project.revision,
          sourceRevision: source.revision }) : undefined,
        onEditTask: editable ? row => onEditProject(plan, { ...row, projectRevision: project.revision,
          sourceRevision: source.revision }) : undefined });
      updateWorkflowStatuses(widgets, plan);
      captureWidgets = () => {
        widgetReaders.delete(widgetKey);
        widgetReaders.set(widgetKey, readPlanWidgetState(widgets));
        if (widgetReaders.size > MAX_WIDGET_READERS) widgetReaders.delete(widgetReaders.keys().next().value);
      };
      const rememberWidgetView = () => {
        if (own !== request || presentation !== 'overview') return;
        const state = JSON.stringify([...readPlanWidgetState(widgets)].map(([key, { open, boardMode, boardQuery, boardStatus, dataOpen, trendPeriod, tableSorts, disclosures, canvasFilter }]) =>
          [key, { open, boardMode, boardQuery, boardStatus, dataOpen, trendPeriod, tableSorts, disclosures, canvasFilter }]));
        const view = state.length <= MAX_WIDGET_VIEW_LENGTH ? { key: widgetKey, state } : null;
        if (savedReader?.widgetView?.key === view?.key && savedReader?.widgetView?.state === view?.state) return;
        rememberReader(planId, presentation, { widgetView: view });
      };
      widgets.addEventListener('toggle', rememberWidgetView, true);
      widgets.addEventListener('click', event => {
        if (event.target?.matches?.('.plan-widget-filters button') || event.target?.closest?.('.plan-widget-sort, .plan-work-board [data-segment], .plan-widget-filters button')) rememberWidgetView();
      });
      widgets.addEventListener('input', event => { if (event.target?.matches('.plan-work-search')) rememberWidgetView(); });
      widgets.addEventListener('change', event => { if (event.target?.matches('.plan-work-status, .plan-trend-period, .plan-widget-jump')) rememberWidgetView(); });
      const main = element('div', 'plan-summary-main');
      const brief = planBrief(plan.text, blocks);
      if (brief) main.append(brief);
      const decisions = activity.querySelector('.plan-decisions');
      if (decisions?.dataset.needsReview === 'true') main.append(decisions);
      main.append(widgets);
      if (decisions && decisions.dataset.needsReview !== 'true') main.append(decisions);
      activity.setAttribute('aria-label', 'Work canvas and activity');
      activity.prepend(main);
      activity.addEventListener('toggle', event => {
        if (own !== request || !event.target.dataset?.planDisclosure) return;
        const open = Array.from(readPlanActivityDisclosures(activity).open).slice(0, MAX_READER_DISCLOSURES);
        const previous = savedReader?.planId === planId ? savedReader.openDisclosures : undefined;
        if (open.length === previous?.length && open.every((key, i) => key === previous[i])) return;
        rememberReader(planId, presentation, { openDisclosures: open });
      }, true);
      summary.append(activity);
      const otherRefs = plan.baseline_refs.filter(reference => scopedItems.get(reference.item_id)?.kind !== 'decision');
      if (otherRefs.length) {
        const context = element('details', 'stack plan-checkpoints');
        context.append(element('summary', '', `Baseline references · ${otherRefs.length}`));
        for (const reference of otherRefs) {
          const item = scopedItems.get(reference.item_id);
          context.append(element('p', 'meta', `${item?.title ?? reference.item_id} · considered revision ${reference.item_revision} · current ${item?.revision ?? 'unavailable'}`));
        }
        summary.append(context);
      }
    }
    const showDocument = () => {
      documentPanel.append(documentView.element);
      if (presentation !== 'overview') documentView.setMode(presentation);
    };
    if (retainedDocument && loadedSourceId === plan.source.source_id) showDocument();
    detail.append(head, host);
    renderMode(presentation);
    if (canvas) {
      rememberReader(planId, 'overview');
      heading.focus({ preventScroll: true });
    }
    if (successorHadFocus && !decision) {
      (detail.querySelector('.plan-successor') ?? heading).focus({ preventScroll: true });
    }
    if (filterHadFocus && !decision) {
      const target = activity?.querySelector('.plan-activity-filters [aria-pressed="true"]') ?? activityJump;
      target.focus({ preventScroll: true });
    }
    if (disclosures?.focused && !decision) {
      const replacement = [...(activity?.querySelectorAll('[data-plan-disclosure]') ?? [])]
        .find(node => node.dataset.planDisclosure === disclosures.focused);
      (replacement?.firstElementChild ?? activityJump).focus({ preventScroll: true });
    }
    if (decision) {
      rememberReader(planId, 'overview');
      const reveal = () => {
        if (own !== request || !summary.isConnected || summary.hidden) return;
        if (activity?.focusDecision(decision.decisionId, decision.revision)) return;
        const notice = element('p', 'meta', `Decision revision ${decision.revision} is unavailable in this plan.`);
        notice.setAttribute('role', 'status');
        summary.prepend(notice);
        heading.focus();
      };
      if (summary.isConnected) reveal();
      else queueMicrotask(reveal);
    }
    if (trigger) {
      root.dataset.panel = 'detail';
      const control = planControl(planId);
      if (control?.getClientRects && !control.getClientRects().length) heading.focus();
      else {
        if (changedPlan) {
          const scrollPort = root.closest?.('.lb-shell-main');
          if (scrollPort) scrollPort.scrollTop = 0;
        }
        control?.focus();
      }
    }
    if (loaded) appendJump(plan, runBar, showRendered);
    if (presentation !== 'overview') return loadDocument();

    function loadDocument() {
      if (loaded || own !== request) return;
      if (!pending) pending = readDocument().finally(() => { pending = null; });
      return pending;
    }

    async function readDocument() {
      failure?.remove();
      documentPanel.prepend(loading);
      host.setAttribute('aria-busy', 'true');
      try {
        const source = await adapter.source(plan.source.source_id);
        if (own !== request || selectedPlanId !== plan.id) return;
        if (documentView && loadedSourceId === plan.source.source_id) documentView.setMarkdown(source.content, contextTitle);
        else documentView = createDocumentView({ markdown: source.content, title: source.path, headingOffset: 2,
          contextTitle, chrome: false, mode: presentation === 'source' ? 'source' : 'rendered' });
        loadedSourceId = plan.source.source_id;
        loadedSourceKey = nextKey;
        loaded = true;
        sourcePath.textContent = source.path;
        showDocument();
        appendJump(plan, runBar, showRendered);
      } catch (error) {
        if (own !== request) return;
        failure = emptyState('Source unavailable', `${error.message}. ${documentPanel.contains(retainedDocument) ? 'The previously loaded original is retained below; it could not be refreshed.' : 'Restore the registered source and retry.'}`);
        const retry = button('Retry source', () => {
          void loadDocument();
          heading.focus();
        });
        retry.dataset.action = 'retry-plan-source';
        failure.append(retry);
        documentPanel.prepend(failure);
      } finally {
        loading.remove();
        host.setAttribute('aria-busy', 'false');
      }
    }
  }

  function renderIndex() {
    renderedIndexKey = indexKey();
    const focusedId = results.contains(document.activeElement) ? document.activeElement?.dataset?.planId : null;
    const scrollTop = results.scrollTop;
    const query = search.value.trim().toLocaleLowerCase();
    const matches = project.plans.filter(plan => {
      const path = sourcesById.get(plan.source.source_id)?.path ?? '';
      return `${plan.title ?? ''}\n${plan.id}\n${path}`.toLocaleLowerCase().includes(query);
    });
    const filtered = status === 'all' ? matches : matches.filter(plan => status === 'review' ? needsReview(plan) : plan.declared_lifecycle === status);
    if (order.value === 'title') filtered.sort((a, b) => (a.title ?? a.id).localeCompare(b.title ?? b.id));
    if (order.value === 'attention') {
      const score = plan => Number(plan.source_freshness !== 'current') + Number(plan.baseline_reference_status === 'stale')
        + Number((plan.native_observations ?? []).some(run => run.execution === 'failed'));
      filtered.sort((a, b) => score(b) - score(a));
    }
    renderFilters(matches, new Set(project.plans.map(plan => plan.declared_lifecycle)));
    // Keep an externally selected match visible without expanding the whole result prefix.
    const visible = filtered.slice(0, visibleCount);
    const revealed = filtered.find((plan, index) => index >= visibleCount && plan.id === selectedPlanId);
    if (revealed) visible.push(revealed);
    showMore.hidden = filtered.length <= visibleCount;
    count.textContent = showMore.hidden
      ? `${filtered.length} of ${project.plans.length} plan${project.plans.length === 1 ? '' : 's'}`
      : `${visible.length} of ${filtered.length} shown`;
    rows.replaceChildren();
    root.dataset.empty = String(project.plans.length === 0);
    if (!project.plans.length) {
      const empty = emptyState('No plans yet', 'Register a plan in Project to start tracking it here.');
      empty.classList.add('plan-list-empty');
      if (onEditProject) empty.append(button('Open project', onEditProject));
      rows.append(empty); return;
    }
    if (!filtered.length) {
      const empty = emptyState('No plans match', 'Try a different search or status.');
      empty.classList.add('plan-list-empty');
      empty.append(button('Clear filters', clearFilters));
      rows.append(empty); return;
    }
    rows.append(list(visible, plan => {
      const control = button('', event => selectPlan(plan.id, event.currentTarget));
      control.classList.add('plan-index-row');
      control.dataset.planId = plan.id;
      if (plan === revealed) control.dataset.revealed = 'true';
      control.setAttribute('aria-pressed', String(plan.id === selectedPlanId));
      const mark = element('span', 'plan-state-mark');
      mark.dataset.lifecycle = plan.declared_lifecycle;
      mark.setAttribute('aria-hidden', 'true');
      const identity = element('span', 'plan-row-identity');
      const path = sourcesById.get(plan.source.source_id)?.path;
      identity.append(element('span', 'plan-row-title', plan.title ?? plan.id));
      if (path && query && !`${plan.title ?? ''}\n${plan.id}`.toLocaleLowerCase().includes(query)) {
        identity.append(element('span', 'plan-row-path', path));
      }
      if (needsReview(plan)) identity.append(element('span', 'plan-warning', 'Needs review'));
      const lifecycle = lifecycleBadge(plan.declared_lifecycle);
      lifecycle.classList.add('plan-row-state');
      control.append(mark, identity, lifecycle);
      return control;
    }));
    results.scrollTop = scrollTop;
    if (focusedId) (planControl(focusedId) ?? search).focus({ preventScroll: true });
  }

  function update(next) {
    const previousPlan = project.plans.find(plan => plan.id === selectedPlanId);
    const previousKey = previousPlan ? sourceKey(previousPlan) : null;
    project = next;
    sourcesById = indexSources(next);
    if (!project.plans.some(plan => plan.id === selectedPlanId)) {
      selectedPlanId = project.plans[0]?.id ?? null;
      presentation = null;
    }
    const plan = project.plans.find(entry => entry.id === selectedPlanId);
    if (plan && activated) {
      const scopedActivity = scopePlanActivity(project, plan);
      if (readerKey(plan, scopedActivity) !== renderedReaderKey) {
        const restoreWidgetFocus = previousPlan?.id === plan.id
          ? captureBoardFilterFocus(detail) ?? capturePlanTableFocus(detail) : null;
        open(selectedPlanId, null, { scopedActivity, refresh: previousKey !== sourceKey(plan) });
        restoreWidgetFocus?.();
        return;
      }
    } else if (!plan && previousPlan) {
      request += 1;
      renderedReaderKey = undefined;
      showIndex();
      detail.replaceChildren(emptyState('No plans yet', 'Registered plans will appear here.'));
    }
    if (indexKey() !== renderedIndexKey) renderIndex();
  }
  renderIndex();
  if (!selectedPlanId) detail.append(emptyState('No plans yet', 'Registered plans will appear here.'));
  root.append(sidebar, detail);
  return { element: root, update, ownsItemHeading: true,
    updateRun(next) {
      if (next === runSnapshot) return;
      runSnapshot = next;
      updateWorkflowStatuses();
    },
    activate() {
      showIndex();
      if (activated || !selectedPlanId) return;
      if (detail.getClientRects && !detail.getClientRects().length && typeof ResizeObserver === 'function') {
        if (!initialReaderObserver) {
          initialReaderObserver = new ResizeObserver(() => {
            if (selectedPlanId && detail.getClientRects().length) void open(selectedPlanId);
          });
          initialReaderObserver.observe(root);
        }
        return;
      }
      return open(selectedPlanId);
    },
    open(planId, options) {
      if (options?.canvas) root.dataset.focusCanvas = 'true';
      else root.removeAttribute('data-focus-canvas');
      if (indexRoutePlan !== planId) { indexRoutePlan = null; listScrollTop = null; }
      root.dataset.panel = 'detail';
      return open(planId, null, options);
    },
  };
}
