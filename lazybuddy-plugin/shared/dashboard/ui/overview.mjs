// Overview composes read-only project and runtime projections into plan routes,
// attention items, and an expandable evidence trail.
import { announce, button, element, statusChip } from './components.mjs';
import { createOverviewRuntimeSummary } from './overview-runtime-summary.mjs';
import { createRunMonitor } from './run-monitor.mjs';
import { createProjectMapSpike } from './project-map-spike.mjs';
import { overviewFixture } from './overview-fixture.mjs';
import { displayProjectName } from './project-view-primitives.mjs';
import { hasPlanWidgets, parsePlanWidgetBlocks } from './plan-widgets.mjs';
import { createVisualization, VisualizationError } from './visualization-sdk.mjs';

let noteSequence = 0;
const telemetryRenderKey = telemetry => JSON.stringify(telemetry ? { ...telemetry, observed_at: undefined } : null);

// Hidden description targets remain available to aria-describedby without
// exposing unrelated overview help when another workspace view is active.
function explain(subject, text) {
  if (!subject || !text) return null;
  const host = subject.ownerDocument?.body ?? globalThis.document?.body ?? subject.parentNode;
  if (!host) return null;
  const note = element('span', 'native-note');
  note.id = `overview-note-${++noteSequence}`;
  note.hidden = true;
  note.textContent = text;
  host.append(note);
  subject.setAttribute('aria-describedby', note.id);
  if (!subject.getAttribute('title')) subject.setAttribute('title', text);
  return note;
}

// Token-driven micro-bar: proportional segments from REAL projected values
// only. Parts with non-finite or negative values drop out; a total of zero
// renders nothing (absence never draws an invented bar). The geometry is
// aria-hidden — the numbers stay visible as text in the owning surface.
export function microBar(parts) {
  const clean = (Array.isArray(parts) ? parts : []).filter(part => Number.isFinite(part?.value) && part.value >= 0);
  const total = clean.reduce((sum, part) => sum + part.value, 0);
  if (!clean.length || total <= 0) return null;
  const bar = element('span', 'overview-microbar');
  bar.dataset.testid = 'overview-microbar';
  bar.setAttribute('aria-hidden', 'true');
  for (const part of clean) {
    const segment = element('span', 'overview-microbar-segment');
    if (part.state) segment.dataset.state = part.state;
    if (segment.style) segment.style.flexGrow = String(part.value);
    bar.append(segment);
  }
  return bar;
}

// Contributing-record routing. The view never invents a destination: a record
// id is openable only when the projected data itself carries the route — a
// plan node (drilled through onNodeDrill, which the shell maps to its plan
// tab via the onOpenItem family), or a criterion gate check the macro map can
// select and focus. Anything else (request ids, worktree facts, interval
// records, blocker codes) has no source anchor or report route in this
// bundle and renders the explicit unavailable action with a note.
function recordRoute(record, { nodes, drill, selectAndFocus, expandGroup }) {
  const node = nodes.find(entry => entry.id === record);
  if (node?.kind === 'plan') {
    return {
      label: 'Open plan tab',
      note: 'Opens this plan through the shell plan-tab route.',
      open() { drill({ nodeId: record }); selectAndFocus(record); },
    };
  }
  if (node) {
    return {
      label: 'Show in map',
      note: 'Selects and focuses this object in the macro map below.',
      open() { selectAndFocus(record); },
    };
  }
  const criterion = /^criterion:([^@]+)@/.exec(record);
  if (criterion) {
    const check = nodes.flatMap(node => node.children ?? [])
      .find(candidate => candidate.id.includes('#criterion:') && candidate.id.endsWith(`:${criterion[1]}`));
    if (check) {
      const parentId = check.id.slice(0, check.id.indexOf('#'));
      return {
        label: 'Show gate check',
        note: 'Expands the owning plan group and focuses this gate check in the macro map.',
        open() {
          expandGroup(parentId);
          selectAndFocus(check.id, { afterRender: true });
        },
      };
    }
  }
  return null;
}

/* -- Named components (V2-T4 decomposition) --------------------------- */

// Project identity and shortcuts, followed by traceable project signals.
export function createStatusHero({ fixture, ownNote, openClause, runId, onNavigate, attentionCount = 0, onShowAttention }) {
  const hero = element('article', 'overview-hero');
  hero.dataset.testid = 'overview-hero';
  const head = element('header', 'overview-hero-head');
  const titleText = displayProjectName(fixture.title, fixture.projection.project_id);
  const title = element('h2', 'overview-hero-title', titleText);
  ownNote(title, [fixture.statement.text, fixture.statement.coverage].filter(Boolean).join(' '));
  const information = element('div', 'overview-hero-info');
  information.append(title);
  const identity = element('p', 'meta cluster overview-hero-identity');
  identity.dataset.testid = 'overview-identity';
  identity.append(element('span', '', fixture.projection.runtime), element('span', '', fixture.projection.repository_key));
  if (fixture.context?.branch) identity.append(element('span', '', `branch ${fixture.context.branch}`));
  if (runId) identity.append(element('span', '', `Run ${runId}`));
  information.append(identity);
  head.append(information);
  if ((runId && onNavigate) || (attentionCount && onShowAttention)) {
    const actions = element('div', 'overview-hero-actions');
    if (attentionCount && onShowAttention) {
      const label = attentionCount === 1 ? 'Review 1 item' : `Review ${attentionCount} items`;
      const review = button(label, onShowAttention);
      review.className = 'overview-review';
      actions.append(review);
    }
    if (runId && onNavigate) actions.append(button('Open agents', () => onNavigate('execution')));
    head.append(actions);
  }
  hero.append(head);

  const statusSection = element('details', 'overview-hero-status');
  const statusHeading = element('summary', '', 'Project signals');
  ownNote(statusHeading, 'Coverage and freshness qualify the summary; absence of a finding does not prove project health.');
  statusSection.append(statusHeading, createProjectSignals({ fixture, ownNote, openClause }));
  hero.append(statusSection);
  return hero;
}

function createProjectSignals({ fixture, ownNote, openClause }) {
  const line = element('p', 'overview-sentence-line');
  line.dataset.testid = 'overview-status-sentence';
  line.setAttribute('aria-label', fixture.statusSentence.text);
  if (!fixture.statusSentence.clauses.length) line.append(element('span', 'meta', 'No additional signals reported.'));
  for (const clause of fixture.statusSentence.clauses) {
    if (clause.unavailable) {
      const note = element('span', 'overview-clause-note');
      note.dataset.clauseId = clause.id;
      note.dataset.unavailable = 'true';
      note.append(statusChip({ state: 'unavailable', label: clause.text }));
      ownNote(note, 'This information is unavailable.');
      line.append(note);
      continue;
    }
    const control = button('', () => openClause(clause));
    control.className = 'overview-clause';
    control.dataset.clauseId = clause.id;
    control.dataset.ref = clause.ref ?? '';
    control.dataset.records = clause.records.join(',');
    control.setAttribute('aria-label', `${clause.text} — open contributing records`);
    control.append(statusChip({ state: clause.state ?? 'neutral', label: clause.text }));
    line.append(control);
  }
  return line;
}

// Component 2 — attention list: the native queue whose rows open their
// contributing records in the dock.
export function createAttentionList({ fixture, ownNote, openRecords, runtimeProblems = [], onNavigate }) {
  const queue = [...fixture.attentionQueue, ...runtimeProblems.map(problem => ({ id: `runtime:${problem.id}`, title: problem.title,
    detail: problem.detail, state: 'attention', chipLabel: 'Runtime', records: [problem.id], destination: problem.destination }))];
  const attention = element('section', 'overview-attention');
  attention.dataset.testid = 'overview-queue';
  attention.dataset.pending = String(queue.length > 0);
  const header = element('header', 'overview-panel-heading');
  const heading = element('h2', 'overview-section-title', 'Needs attention');
  heading.tabIndex = -1;
  ownNote(heading, 'Review open proposals, conflicts, outdated references and blockers.');
  header.append(heading);
  if (queue.length) attention.append(header);
  if (!queue.length) {
    const note = element('p', 'overview-clear-note meta', 'No open items');
    attention.append(note);
    return attention;
  }
  const list = element('ul', 'overview-attention-list');
  list.dataset.testid = 'overview-attention-list';
  list.dataset.nativeList = 'true'; // j/k traversal through the T11 focus layer
  list.setAttribute('aria-label', 'Attention queue');
  const remaining = element('details', 'overview-attention-more');
  const remainingCount = queue.length - 1;
  remaining.append(element('summary', '', `Show ${remainingCount} more attention item${remainingCount === 1 ? '' : 's'}`));
  const moreList = element('ul', 'overview-attention-list');
  moreList.dataset.nativeList = 'true';
  moreList.setAttribute('aria-label', 'More attention items');
  const readinessReasons = {
    NATIVE_RUN_NOT_LINKED: 'Link a native run to observe execution.',
    GATE_BLOCKED: 'A prerequisite verification gate has not passed.',
    CRITERIA_UNSATISFIED: 'Required verification criteria remain unsatisfied.',
  };
  const planNames = new Map((fixture.nodes ?? []).filter(node => node.kind === 'plan').map(node => [node.id, node.title]));
  for (const [index, item] of queue.entries()) {
    const entry = element('li', 'overview-attention-row');
    entry.dataset.queueId = item.id;
    const control = button('', () => item.destination ? onNavigate?.(item.destination)
      : openRecords({ id: item.id, title: item.title, note: item.detail, records: item.records }));
    control.className = 'overview-attention-control';
    control.dataset.queueId = item.id;
    control.dataset.records = item.records.join(',');
    control.dataset.state = item.state;
    const recordTitle = ['stale-baseline', 'blocked-readiness'].includes(item.kind) ? planNames.get(item.records[0]) : null;
    const title = recordTitle ?? (item.kind === 'proposal' ? item.title.replace(/^Baseline decision pending — /, '') : item.title);
    control.setAttribute('aria-label', item.destination ? `${title} — inspect in ${item.destination}`
      : `${title} — ${item.chipLabel ?? item.kind} — open contributing records`);
    const copy = element('span', 'overview-attention-copy');
    const detail = String(item.detail ?? '').split(', ').map(reason => readinessReasons[reason] ?? reason).join(' ');
    copy.append(element('span', 'overview-attention-title', title));
    if (detail) copy.append(element('span', 'meta overview-attention-detail', detail));
    const arrow = element('span', 'overview-row-arrow', index === 0 ? (item.destination ? 'Inspect →' : 'Review →') : '›');
    arrow.setAttribute('aria-hidden', 'true');
    control.append(statusChip({ state: item.state, label: item.chipLabel ?? item.kind }), copy, arrow);
    entry.append(control);
    (index === 0 ? list : moreList).append(entry);
  }
  attention.append(list);
  if (remainingCount > 0) { remaining.append(moreList); attention.append(remaining); }
  return attention;
}

function featuredCanvasSummary(blocks) {
  let metrics, choice;
  for (const block of blocks) {
    if (block.kind !== 'code' || block.language !== 'plan-widget') continue;
    let spec;
    try { spec = JSON.parse(block.text); } catch { continue; }
    if ((spec?.type !== 'metrics' || metrics) && (spec?.type !== 'decision' || choice)) continue;
    try { spec = createVisualization(spec); }
    catch (error) { if (error instanceof VisualizationError) continue; throw error; }
    if (spec.type === 'metrics') metrics = spec.items.slice(0, 3);
    else if (spec.type === 'decision' && Number.isInteger(spec.selected)) choice = spec.choices[spec.selected]?.label;
    if (metrics && choice) break;
  }
  if (!metrics?.length && !choice) return null;
  const summary = element('span', 'overview-canvas-summary');
  // These are plan-authored snapshots; no model inference or native status.
  if (metrics?.length) {
    const group = element('span', 'overview-canvas-metrics');
    group.setAttribute('aria-label', 'Plan metrics');
    for (const item of metrics) {
      const metric = element('span', 'overview-canvas-metric');
      const value = element('strong', '', String(item.value));
      if (item.unit) value.append(element('span', 'overview-canvas-unit', item.unit));
      metric.append(element('span', 'meta', item.label), value);
      group.append(metric);
    }
    summary.append(group);
  }
  if (choice) {
    const decision = element('span', 'overview-canvas-decision');
    decision.append(element('span', 'meta', 'Plan choice'), element('strong', '', choice));
    summary.append(decision);
  }
  return summary;
}

function createPlanPreview({ fixture, plans, openPlan, openCanvas, onNavigate, openRecords }) {
  const preview = element('section', 'overview-plan-preview');
  const heading = element('h2', 'overview-section-title', 'Plans');
  const planById = new Map(fixture.nodes.filter(node => node.kind === 'plan').map(node => [node.id, node]));
  const sourceById = new Map((plans ?? []).map(plan => [plan.id, plan.text]));
  const planIds = [...fixture.lifecycle.active.records, ...fixture.lifecycle.future.records, ...fixture.lifecycle.historical.records];
  const header = element('header', 'overview-panel-heading');
  header.append(heading);
  if (onNavigate && planIds.length) {
    const browse = button('All plans →', () => onNavigate('plans'));
    browse.className = 'overview-browse';
    header.append(browse);
  }
  preview.append(header);
  if (!planIds.length) {
    const empty = element('div', 'overview-plan-empty');
    const copy = element('div', 'stack');
    copy.append(element('h3', 'lb-empty-title', 'No plans yet'),
      element('p', 'meta', 'Register a plan source in Project.'));
    empty.append(copy);
    if (onNavigate) empty.append(button('Open Project', () => onNavigate('project')));
    preview.append(empty);
    return preview;
  }
  const delivery = fixture.metrics.find(metric => metric.id === 'metric:active-progress');
  if (delivery?.bar) {
    const { satisfied, required } = delivery.bar;
    const progress = button('', () => openRecords({
      id: delivery.id, title: delivery.label, note: delivery.coverage, records: delivery.records,
    }));
    progress.className = 'overview-delivery';
    progress.setAttribute('aria-label', `Active delivery: ${delivery.value} required tasks and criteria satisfied — open contributing records`);
    const track = element('progress', 'overview-lifecycle-track');
    track.setAttribute('aria-hidden', 'true');
    track.setAttribute('value', String(satisfied));
    track.setAttribute('max', String(required));
    track.dataset.state = satisfied === required ? 'verified' : 'active';
    progress.append(element('strong', '', delivery.label), element('span', '', delivery.chip.label), track);
    preview.append(progress);
  }
  const list = element('ul', 'overview-plan-list');
  list.setAttribute('aria-label', 'Plans');
  list.dataset.nativeList = 'true';
  let featured = false;
  for (const id of planIds.slice(0, 5)) {
    const node = planById.get(id);
    if (!node) continue;
    const row = element('li', '');
    const visual = sourceById.get(id);
    const blocks = openCanvas ? parsePlanWidgetBlocks(visual) : [];
    const canvas = Boolean(openCanvas && (node.execution.state === 'active' || hasPlanWidgets(blocks)));
    const control = button('', () => canvas ? openCanvas(id) : openPlan(id));
    control.className = 'overview-plan-link';
    const lifecycle = node.execution.label.replace(/^Lifecycle: /, '').replace(/ \(reason recorded\)$/, '');
    const name = element('span', 'overview-plan-name', node.title);
    const status = statusChip({ state: node.execution.state, label: lifecycle });
    status.dataset.lifecycle = lifecycle;
    status.classList.add('overview-plan-status');
    const arrow = element('span', 'overview-row-arrow', canvas ? 'Open canvas →' : '›');
    control.append(name, status, arrow);
    if (canvas) {
      control.classList.add('overview-canvas-link');
      if (!featured) {
        control.classList.add('overview-canvas-featured'); featured = true;
        const summary = featuredCanvasSummary(blocks);
        if (summary) control.append(summary);
      }
    } else arrow.setAttribute('aria-hidden', 'true');
    row.append(control);
    list.append(row);
  }
  preview.append(list);
  return preview;
}

// The ring represents declared lifecycles, including paused and abandoned
// plans. Each legend entry opens the exact records behind its segment.
export function createPlanLifecycleStrip({ fixture, ownNote, openRecords }) {
  const strip = element('section', 'overview-lifecycle');
  strip.dataset.testid = 'overview-lifecycle';
  const heading = element('h2', 'overview-section-title', 'Plan lifecycle');
  ownNote(heading, 'Plans grouped by their recorded status.');
  strip.append(heading);
  const groups = { active: 'Current', future: 'Upcoming', historical: 'History' };
  const total = Object.keys(groups).reduce((sum, group) => sum + fixture.lifecycle[group].count, 0);
  strip.hidden = total === 0;
  if (!total) return strip;
  const figure = element('div', 'overview-lifecycle-figure');
  figure.setAttribute('aria-hidden', 'true');
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 100 100');
  figure.append(ring, element('strong', '', total.toLocaleString()), element('span', 'meta', total === 1 ? 'plan' : 'plans'));
  const cells = element('div', 'overview-lifecycle-cells');
  cells.dataset.total = String(total);
  let offset = 0;
  for (const [group, label] of Object.entries(groups)) {
    const entry = fixture.lifecycle[group];
    if (entry.count) {
      const segment = document.createElementNS(ring.namespaceURI, 'circle');
      segment.dataset.group = group;
      segment.setAttribute('cx', '50');
      segment.setAttribute('cy', '50');
      segment.setAttribute('r', '43');
      segment.setAttribute('pathLength', String(total));
      segment.setAttribute('stroke-dasharray', `${entry.count} ${total}`);
      segment.setAttribute('transform', `rotate(${360 * offset / total} 50 50)`);
      ring.append(segment);
      offset += entry.count;
    }
    const cell = button('', () => openRecords({
      id: `lifecycle:${group}`,
      title: `Plans — ${group}`,
      note: 'Lifecycle strip segment — the records are exactly the declared plans in this group.',
      records: entry.records,
    }));
    cell.className = 'overview-lifecycle-cell';
    cell.dataset.group = group;
    cell.dataset.count = String(entry.count);
    cell.setAttribute('aria-label', `${label} · ${entry.count} plan${entry.count === 1 ? '' : 's'} — open contributing records`);
    const count = element('span', 'overview-lifecycle-count', String(entry.count));
    count.dataset.numeric = 'true';
    cell.append(count, element('span', 'overview-lifecycle-label', label));
    const track = element('progress', 'overview-lifecycle-track');
    track.setAttribute('aria-hidden', 'true');
    track.setAttribute('value', String(entry.count));
    track.setAttribute('max', String(total));
    cell.append(track);
    cells.append(cell);
  }
  strip.append(figure, cells);
  return strip;
}

// Component 4 — coverage tiles: the compact metric tiles. Every available
// total opens its contributing records; unavailable renders hollow, never
// zero. Micro-bars ride the tiles only where the fixture carries a real
// ratio (bar) or comparison (compare).
export function createCoverageTiles({ fixture, ownNote, openRecords }) {
  const metrics = element('section', 'overview-metrics stack');
  metrics.dataset.testid = 'overview-metrics';
  const heading = element('h2', '', 'Metrics');
  ownNote(heading, 'Select a total to see its records. Missing figures appear as unavailable, never as zero.');
  metrics.append(heading);
  const row = element('div', 'overview-tiles');
  row.setAttribute('role', 'toolbar');
  row.setAttribute('aria-label', 'Compact metrics — every total opens its contributing records');
  for (const metric of fixture.metrics) {
    // The value is always the tabular figure; unavailable renders the em
    // dash plus the hollow chip, never a zero that reads as a measurement.
    const figure = element('span', 'lb-metric-value', metric.unavailable ? '—' : metric.value);
    figure.dataset.numeric = 'true';
    let tile;
    if (metric.unavailable) {
      tile = element('div', 'lb-metric overview-tile');
      tile.dataset.unavailable = 'true';
      const unavailableChip = statusChip({ state: 'unavailable', label: 'not projected' });
      ownNote(unavailableChip, metric.coverage ?? 'This input is not projected in the current bundle; it never reads as zero.');
      tile.append(figure, unavailableChip);
    } else {
      tile = button('', () => openRecords({ id: metric.id, title: metric.label, note: metric.coverage, records: metric.records }));
      tile.className = 'lb-metric overview-tile';
      tile.setAttribute('aria-label', `${metric.label}: ${metric.value} — open contributing records`);
      tile.append(figure);
      if (metric.chip) tile.append(statusChip(metric.chip));
    }
    if (!metric.unavailable) {
      // Micro-bars from projected facts only: the satisfied/required ratio,
      // the token split, the elapsed/wall/agent minutes.
      const bar = metric.bar && metric.bar.required > 0
        ? microBar([{ label: 'satisfied', value: metric.bar.satisfied, state: 'verified' },
          { label: 'remaining', value: Math.max(metric.bar.required - metric.bar.satisfied, 0), state: 'attention' }])
        : metric.compare ? microBar(metric.compare.map(part => ({ label: part.label, value: part.value }))) : null;
      if (bar) tile.append(bar);
    }
    tile.dataset.metricId = metric.id;
    tile.dataset.testid = 'overview-tile';
    tile.prepend(element('span', 'lb-metric-label meta', metric.label));
    if (metric.detail) tile.append(element('span', 'meta overview-tile-detail', metric.detail));
    row.append(tile);
  }
  row.addEventListener('keydown', event => {
    const controls = [...row.querySelectorAll('button[data-metric-id]')];
    const index = controls.indexOf(document.activeElement);
    if (index === -1) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = controls[(index + (event.key === 'ArrowRight' ? 1 : controls.length - 1)) % controls.length];
    next.focus();
  });
  metrics.append(row);
  return metrics;
}

// Component 5 — the first-class macro map section (composition view at
// default zoom; the list equivalent stays reachable through the spike).
export function createMacroMapSection({ spike, ownNote }) {
  const mapSection = element('details', 'overview-map overview-disclosure');
  mapSection.dataset.testid = 'overview-map';
  const heading = element('h2', '', 'Project map');
  ownNote(heading, 'Project areas, plans and dependencies. Switch to the list for a text view.');
  const label = element('summary', '');
  label.append(heading);
  const toolbar = spike.element.querySelector('.spike-toolbar');
  const layoutStatus = spike.element.querySelector('.spike-status');
  const legend = spike.element.querySelector('.spike-legend');
  if (toolbar && layoutStatus) toolbar.prepend(layoutStatus);
  if (toolbar && legend) {
    const legendDetails = element('details', 'spike-legend-details');
    legendDetails.append(element('summary', '', 'Edge legend'), legend);
    toolbar.append(legendDetails);
  }
  mapSection.append(label, spike.element);
  return mapSection;
}

// Component 6 — freshness line: one compact meta line of observed freshness
// facts (git observation, stale baseline references, plan source freshness,
// projection revisions). Every fact names its source; an unprojected input
// reads as not projected, never as fresh.
export function createFreshnessLine({ fixture, ownNote }) {
  const line = element('p', 'meta cluster overview-freshness');
  line.dataset.testid = 'overview-freshness';
  line.setAttribute('aria-label', 'Projection freshness');
  const freshness = fixture.freshness;
  const parts = [`projection revision ${freshness.revisions.projection} · baseline ${freshness.revisions.baseline} · observation ${freshness.revisions.observation}`];
  if (freshness.gitProjected) parts.push(`git observed ${freshness.observedAt ?? 'at an unstamped time'}`);
  else parts.push('git observation not projected');
  const freshnessCounts = freshness.sourceFreshness;
  parts.push(`${freshnessCounts.current} current · ${freshnessCounts.changed + freshnessCounts.missing} changed/missing plan sources`);
  parts.push(freshness.staleReferenceCount ? `${freshness.staleReferenceCount} stale baseline references` : 'no stale baseline references');
  line.append(document.createTextNode(parts.join(' · ')));
  ownNote(line, 'Source records show when information was last updated.');
  return line;
}

export function createOverviewView({ bundle, callbacks = {}, showProjectIdentity = true }) {
  const monitorState = {};
  let fixture = overviewFixture(bundle);
  let fixtureRenderKey = JSON.stringify(fixture);
  let runtimeRenderKey = telemetryRenderKey(bundle.telemetry);
  const mapFixture = { ...fixture, statement: undefined, metrics: undefined, attentionQueue: undefined, statusSentence: undefined, context: undefined, projection: undefined, lifecycle: undefined, freshness: undefined };
  let mapFingerprint = JSON.stringify(mapFixture);
  const spike = createProjectMapSpike({ fixture: mapFixture, inspectorContent: node => {
    const detail = element('div', 'stack overview-node-detail');
    detail.append(element('h3', '', node.title), element('code', 'meta', node.id));
    for (const [label, value] of [['Execution', node.execution], ['Verification', node.verification]]) {
      const row = element('div', 'cluster');
      row.append(element('span', 'meta', label), statusChip(value)); detail.append(row);
    }
    detail.append(element('p', '', node.summary ?? 'No summary recorded.'));
    const planId = node.kind === 'plan' ? node.id : node.id.split('#')[0];
    const plan = bundle.snapshot.plans.find(entry => entry.id === planId);
    const item = bundle.snapshot.items.find(entry => entry.id === node.id);
    const source = plan?.source ?? item?.source;
    if (source) {
      const section = element('section', 'stack');
      const record = bundle.snapshot.sources?.find(entry => entry.id === source.source_id);
      section.append(element('h4', '', 'Registered source'), element('code', 'meta', record?.path ?? source.source_id),
        element('p', 'meta', `Source ${plan?.source_freshness ?? item?.source_freshness ?? 'unavailable'} · revision ${plan?.revision ?? item?.revision ?? 'unavailable'}`));
      detail.append(section);
    }
    const edges = fixture.edges.filter(edge => edge.from === node.id || edge.to === node.id);
    if (edges.length) {
      const section = element('section', 'stack'); section.append(element('h4', '', 'Dependencies and relationships'));
      for (const edge of edges) section.append(element('p', 'meta', `${edge.from} → ${edge.to} · ${edge.label}`));
      detail.append(section);
    }
    if (plan) detail.append(button('Open plan', () => callbacks.onNodeDrill?.({ nodeId: plan.id })));
    return detail;
  }, callbacks: {
    onSelect: event => callbacks.onNodeSelect?.(event),
    onDrill: event => callbacks.onNodeDrill?.(event),
    onViewportChange: event => callbacks.onMapViewportChange?.(event),
  } });

  // T22 perf budget: the clipped notes this view appends to the body are
  // tracked so the view can take them with it — a polling refresh that swaps
  // the overview must not leave the previous render's notes behind (they
  // would otherwise accumulate on every tick for the life of the page).
  const ownedNotes = new Map();
  let recordsNote = null;
  const ownNote = (subject, text) => { const created = explain(subject, text); if (created) ownedNotes.set(subject, created); return created; };

  const root = element('section', 'overview-view stack');
  root.dataset.testid = 'overview-view';
  root.dataset.docId = fixture.docId;

  const recordsPanel = element('aside', 'panel overview-records stack');
  recordsPanel.dataset.testid = 'overview-records';
  recordsPanel.tabIndex = 0;
  recordsPanel.setAttribute('role', 'region');
  recordsPanel.setAttribute('aria-label', 'Contributing records');
  let openRecordsId = null;
  let openRecordsSelection = null;

  const spikeApi = {
    selectAndFocus(nodeId, { afterRender = false } = {}) {
      macroSection.open = true;
      spike.select(nodeId);
      if (afterRender) {
        // The spike relayers expanded groups over two microtask ticks; the
        // focus attempt rides after the re-render, never before it.
        Promise.resolve().then(() => Promise.resolve()).then(() => spike.focusNode(nodeId));
      } else spike.focusNode(nodeId);
    },
    expandGroup(nodeId) {
      if (spike.getStats().collapsed.includes(nodeId)) spike.toggleGroup(nodeId);
    },
  };

  const routeFor = record => recordRoute(record, {
    nodes: fixture.nodes,
    drill: event => callbacks.onNodeDrill?.(event),
    selectAndFocus: spikeApi.selectAndFocus,
    expandGroup: spikeApi.expandGroup,
  });

  function openRecords({ id, title, note, records }, { notify = true } = {}) {
    openRecordsId = id;
    openRecordsSelection = structuredClone({ id, title, note, records });
    recordsPanel.replaceChildren();
    recordsPanel.append(element('h3', '', 'Contributing records'));
    const heading = element('p', 'meta overview-records-title', title ?? id);
    recordsPanel.append(heading);
    // The read-only caveat and the caller note are methodology meta — they
    // supplement through a tooltip, never as a wall of text under the list.
    // Repeated opens reuse ONE note (the previous one is retired), so a long
    // session of record browsing cannot accumulate body nodes either.
    recordsNote?.remove();
    recordsNote = ownNote(heading, `${title ?? id} · read-only projection; the records below are the sources of this value.${note ? ` ${note}` : ''}`);
    const list = element('ul', 'overview-record-list');
    if (!records.length) {
      const empty = element('li', 'overview-record overview-record-empty');
      empty.append(element('span', 'meta', 'No contributing records — this total is an exact zero or explicitly unavailable.'));
      list.append(empty);
    }
    for (const record of records) {
      const item = element('li', 'overview-record');
      item.dataset.recordId = record;
      const route = typeof callbacks.onOpenRecord === 'function'
        ? { label: 'Open record', note: 'Opens through the host-provided record route.', open: () => callbacks.onOpenRecord({ record }) }
        : routeFor(record);
      if (route) {
        const control = button('', () => route.open());
        control.className = 'overview-record-open';
        control.dataset.recordId = record;
        control.dataset.route = route.label;
        control.setAttribute('aria-label', `${route.label} — ${record}`);
        control.append(element('code', 'overview-record-id', record), element('span', 'meta overview-record-route', route.label));
        ownNote(control, route.note);
        item.append(control);
      } else {
        const code = element('code', 'overview-record-id', record);
        const unavailable = statusChip({ state: 'unavailable', label: 'No open route' });
        ownNote(unavailable, 'No source anchor or report tab is projected for this record id in this bundle; it stays listed for traceability only.');
        item.append(code, unavailable);
      }
      list.append(item);
    }
    recordsPanel.append(list);
    if (notify) {
      callbacks.onRecordsOpened?.({ id, title, records });
      announce(`${title ?? id}: ${records.length} contributing record${records.length === 1 ? '' : 's'} listed.`);
    }
  }

  function openClause(clause) {
    if (clause.ref) spikeApi.selectAndFocus(clause.ref);
    openRecords({ id: clause.id, title: clause.text, note: 'Status sentence clause — traceable summary, not a health score.', records: clause.records });
    callbacks.onClauseOpened?.(clause);
  }

  const macroSection = createMacroMapSection({ spike, ownNote });
  const onNavigate = callbacks.onNavigateDestination;
  const openPlan = nodeId => {
    if (callbacks.onNodeDrill) callbacks.onNodeDrill({ nodeId });
    else spikeApi.selectAndFocus(nodeId);
  };
  const createWorklist = () => {
    const worklist = element('div', 'overview-worklist');
    const attention = createAttentionList({ fixture, ownNote, openRecords, runtimeProblems: bundle.telemetry?.problems ?? [], onNavigate });
    const plans = createPlanPreview({ fixture, plans: bundle.snapshot.plans, openPlan, openCanvas: callbacks.onOpenCanvas, onNavigate, openRecords });
    const lifecycle = createPlanLifecycleStrip({ fixture, ownNote, openRecords });
    const hasAttention = attention.dataset.pending === 'true';
    worklist.dataset.priority = hasAttention ? 'attention' : 'plans';
    if (hasAttention) worklist.append(attention);
    worklist.append(plans);
    if (!lifecycle.hidden) worklist.append(lifecycle);
    if (!hasAttention && showProjectIdentity) worklist.append(attention);
    return worklist;
  };
  const createRunSummary = () => {
    const monitor = createRunMonitor({ telemetry: bundle.telemetry, onNavigate, state: monitorState });
    monitor.hidden = monitor.classList.contains('run-monitor-empty');
    return monitor;
  };
  const createEvidence = () => {
    const details = element('details', 'overview-disclosure overview-evidence');
    const label = element('summary', '');
    label.append(element('h2', '', 'Project metrics'));
    const content = element('div', 'overview-evidence-content');
    if (!showProjectIdentity) {
      const signals = element('section', 'overview-project-signals');
      signals.append(element('h2', 'overview-section-title', 'Project signals'),
        createProjectSignals({ fixture, ownNote, openClause }));
      content.append(signals);
    }
    content.append(createCoverageTiles({ fixture, ownNote, openRecords }),
      createOverviewRuntimeSummary({ telemetry: bundle.telemetry, onNavigate }),
      createFreshnessLine({ fixture, ownNote }));
    details.append(label, content);
    return details;
  };
  const sectionBuilders = [createWorklist, createRunSummary, () => macroSection, createEvidence];
  if (showProjectIdentity) sectionBuilders.unshift(() => createStatusHero({
    fixture, ownNote, openClause, runId: bundle.telemetry?.run_id, onNavigate,
    attentionCount: fixture.attentionQueue.length + (bundle.telemetry?.problems?.length ?? 0),
    onShowAttention: () => root.querySelector('.overview-attention-control')?.focus(),
  }));
  const sections = sectionBuilders.map(build => build());
  root.append(...sections);

  recordsPanel.append(element('h3', '', 'Contributing records'));
  const hint = element('p', 'meta overview-records-hint', 'Select a metric, clause or attention item to list the records behind it.');
  ownNote(hint, 'Select a linked record to open its details.');
  recordsPanel.append(hint);
  root.append(recordsPanel);

  function pruneNotes() {
    for (const [subject, note] of ownedNotes) if (!root.contains(subject) && !recordsPanel.contains(subject)) {
      note.remove?.(); ownedNotes.delete(subject);
    }
  }

  return {
    element: root,
    select: (nodeId, options) => spike.select(nodeId, options),
    closeExpandedMap: () => spike.closeExpandedMap(),
    focusNode: nodeId => { macroSection.open = true; return spike.focusNode(nodeId); },
    toggleGroup: nodeId => spike.toggleGroup(nodeId),
    setMode: mode => spike.setMode(mode),
    setViewport: (viewport, reason) => spike.setViewport(viewport, reason),
    fitViewport: () => spike.fitViewport(),
    applyMapUpdate: nextMapFixture => spike.applyUpdate(nextMapFixture),
    applyBundleUpdate(nextBundle) {
      const nextFixture = overviewFixture(nextBundle);
      const nextFixtureKey = JSON.stringify(nextFixture);
      const nextRuntimeKey = telemetryRenderKey(nextBundle.telemetry);
      const sameTelemetry = runtimeRenderKey === nextRuntimeKey;
      bundle = nextBundle; fixture = nextFixture;
      if (fixtureRenderKey === nextFixtureKey && sameTelemetry) return;
      fixtureRenderKey = nextFixtureKey;
      runtimeRenderKey = nextRuntimeKey;
      root.dataset.docId = fixture.docId;
      const nextMap = { ...fixture, statement: undefined, metrics: undefined, attentionQueue: undefined,
        statusSentence: undefined, context: undefined, projection: undefined, lifecycle: undefined, freshness: undefined };
      const nextFingerprint = JSON.stringify(nextMap);
      if (nextFingerprint !== mapFingerprint) { mapFingerprint = nextFingerprint; spike.applyUpdate(nextMap); }
      for (const [index, build] of sectionBuilders.entries()) {
        if (sections[index] === macroSection) continue;
        if (sameTelemetry && (sections[index].classList.contains('run-monitor') || sections[index].classList.contains('overview-operations'))) continue;
        const previous = sections[index]; const next = build();
        const focused = previous.contains(document.activeElement) ? document.activeElement : null;
        if (previous.tagName === 'DETAILS' && next.tagName === 'DETAILS') next.open = previous.open;
        const disclosures = [...previous.querySelectorAll('details')].map(entry => entry.open);
        [...next.querySelectorAll('details')].forEach((entry, position) => { if (disclosures[position] !== undefined) entry.open = disclosures[position]; });
        root.insertBefore(next, previous); previous.remove(); sections[index] = next;
        if (focused) {
          const replacement = [...next.querySelectorAll('button,input,select,summary,a,[tabindex]')].find(control => control.getAttribute('aria-label')
            ? control.getAttribute('aria-label') === focused.getAttribute('aria-label') : control.textContent === focused.textContent);
          replacement?.focus();
          if (replacement?.type === 'search' && focused.selectionStart !== null) replacement.setSelectionRange?.(focused.selectionStart, focused.selectionEnd);
        }
      }
      pruneNotes();
    },
    pruneNotes,
    openRecords,
    getOpenRecords: () => openRecordsSelection ? structuredClone(openRecordsSelection) : null,
    restoreRecords(selection) {
      const entry = [...fixture.metrics, ...fixture.attentionQueue, ...fixture.statusSentence.clauses].find(entry => entry.id === selection.id);
      const group = selection.id.startsWith('lifecycle:') ? fixture.lifecycle[selection.id.slice('lifecycle:'.length)] : null;
      if (!entry && !group) return null;
      const current = { id: selection.id, title: entry?.title ?? entry?.label ?? entry?.text ?? selection.title,
        note: entry?.detail ?? entry?.coverage ?? selection.note, records: entry?.records ?? group.records };
      openRecords(current, { notify: false });
      return current;
    },
    // T22: retires this render's clipped notes when the view is dropped (the
    // shell calls it on every polling swap); additive — callers that ignore
    // it keep the previous behavior minus the leak.
    dispose() { spike.closeExpandedMap(); for (const note of ownedNotes.values()) note.remove?.(); ownedNotes.clear(); recordsNote = null; },
    getStats() {
      return {
        docId: fixture.docId,
        selectedNodeId: spike.getStats().selectedId,
        clauseIds: fixture.statusSentence.clauses.map(clause => clause.id),
        metricIds: fixture.metrics.map(metric => metric.id),
        queueIds: fixture.attentionQueue.map(item => item.id),
        openRecordsId,
        lifecycleCounts: {
          active: fixture.lifecycle.active.count,
          future: fixture.lifecycle.future.count,
          historical: fixture.lifecycle.historical.count,
        },
        map: spike.getStats(),
      };
    },
    getFixture() { return structuredClone(fixture); },
  };
}
