import { button, element, segmentedControl } from './components.mjs';

const MAX_ROWS = 100;
const TEXT_LIMIT = 4000;
let activityDate;
const preview = value => {
  const text = String(value ?? '');
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}… (preview limited to 4,000 characters)` : text;
};
const instant = value => typeof value === 'string' ? Date.parse(value) : NaN;
const sameInstant = (left, right) => Number.isFinite(instant(left)) && instant(left) === instant(right);
const decisionRevisionKey = (id, revision) => JSON.stringify([id, revision]);
function activityTime(at) {
  activityDate ??= new Intl.DateTimeFormat(document.documentElement?.lang || undefined,
    { dateStyle: 'medium', timeStyle: 'short' });
  const time = element('time', 'plan-activity-time', activityDate.format(instant(at)));
  time.setAttribute('datetime', at);
  time.title = at;
  return time;
}

function appendRows(parent, records, render, { tag, className, initial, more, key, expanded }) {
  let showMore;
  const retained = records.slice(0, MAX_ROWS);
  const list = element(tag, className);
  list.append(...retained.slice(0, initial).map(render));
  parent.append(list);
  if (retained.length > initial) {
    const disclosure = element('details', 'plan-activity-more');
    disclosure.dataset.planDisclosure = key;
    disclosure.append(element('summary', '', `${more} (${retained.length - initial})`));
    let revealed = false;
    function reveal() {
      if (!disclosure.open || revealed) return;
      revealed = true;
      const remaining = element(tag, className);
      if (tag === 'ol') remaining.setAttribute('start', String(initial + 1));
      remaining.append(...retained.slice(initial).map(render));
      disclosure.append(remaining);
    }
    disclosure.addEventListener('toggle', reveal);
    showMore = () => { disclosure.open = true; reveal(); };
    parent.append(disclosure);
    if (expanded) showMore();
  }
  if (records.length > MAX_ROWS) parent.append(element('p', 'plan-activity-limit',
    `Showing ${MAX_ROWS} of ${records.length} records. The remaining records are available in the project record.`));
  return showMore;
}

function decisionHistory(changes, key, openDisclosures) {
  const details = element('details', 'plan-activity-details');
  details.dataset.planDisclosure = key;
  details.append(element('summary', '', `Decision history (${changes.length})`));
  function reveal() {
    if (!details.open) return;
    details.removeEventListener('toggle', reveal);
    appendRows(details, changes, change => {
      const row = element('li', 'plan-activity-row');
      if (change.choice?.text) row.append(element('p', 'plan-decision-current',
        change.choice.text + (change.choice.truncated ? '…' : '')));
      const meta = element('p', 'plan-activity-meta');
      meta.append(activityTime(change.at), ` · ${change.revisionChange}`);
      row.append(meta);
      return row;
    }, {
      tag: 'ol', className: 'plan-activity-list', initial: 5, more: 'Earlier changes',
      key: key + ':earlier', expanded: openDisclosures?.has(key + ':earlier'),
    });
  }
  details.addEventListener('toggle', reveal);
  if (openDisclosures?.has(key)) { details.open = true; reveal(); }
  return details;
}

function decisionRow({ item, reference, considered, needsReview, changes }, items, decisionLink, openDisclosures) {
  const row = element('li', 'plan-decision-row');
  row.dataset.decisionId = item.id;
  const current = reference.item_revision === item.revision;
  const title = element('h4', 'plan-decision-title', preview(item.title ?? item.id));
  title.tabIndex = -1;
  const heading = element('div', 'plan-decision-heading');
  heading.append(title);
  if (needsReview) heading.append(element('span', 'plan-decision-review', 'Needs review'));
  const currentChoice = item.chosen ? preview(item.chosen) : 'No chosen option recorded.';
  const recordedChoice = considered ? preview(considered.chosen) + (considered.truncated ? '…' : '') : null;
  const revisionLabel = current ? `revision ${item.revision}`
    : `considered revision ${reference.item_revision} · current revision ${item.revision}`;
  row.append(heading);
  if (recordedChoice && (considered.truncated || considered.chosen !== item.chosen)) {
    const comparison = element('div', 'plan-decision-comparison');
    const previous = element('p', 'plan-decision-chosen');
    previous.append(element('span', 'plan-decision-meta', `Considered · revision ${reference.item_revision}`), recordedChoice);
    const latest = element('p', 'plan-decision-current');
    latest.append(element('span', 'plan-decision-meta', `Current · revision ${item.revision} · ${preview(item.state)}`), currentChoice);
    comparison.append(previous, latest);
    row.append(comparison);
  } else {
    row.append(element('p', 'plan-decision-chosen', recordedChoice
      ? `Considered choice · ${recordedChoice}` : `${current ? '' : 'Current choice · '}${currentChoice}`),
      element('p', 'plan-decision-meta', `${preview(item.state)} · ${revisionLabel}`));
    if (!current && !recordedChoice) row.append(element('p', 'plan-decision-meta', 'Considered choice unavailable.'));
  }
  if (item.superseded_by) row.append(element('p', 'plan-decision-meta',
    `Superseded by ${preview(items.get(item.superseded_by)?.title ?? item.superseded_by)}`));
  if (considered || item.rationale || item.authority || item.rejected?.length || decisionLink || changes?.length) {
    const details = element('details', 'plan-decision-details');
    details.dataset.planDisclosure = decisionRevisionKey(item.id, reference.item_revision);
    details.open = Boolean(openDisclosures?.has(details.dataset.planDisclosure));
    details.append(element('summary', '', current ? 'Decision details' : 'Decision details and provenance'));
    if (considered) {
      const provenance = element('p', 'plan-decision-meta');
      provenance.append('Considered choice recorded ', activityTime(considered.recorded_at),
        ` · ${preview(considered.command_id)}`);
      details.append(provenance);
    }
    if (!current && (item.rationale || item.authority || item.rejected?.length)) {
      details.append(element('p', 'plan-decision-meta', `Details for current revision ${item.revision}`));
    }
    if (item.rationale) details.append(element('p', '', `Rationale: ${preview(item.rationale)}`));
    if (item.rejected?.length) {
      details.append(element('p', '', 'Rejected alternatives'));
      const alternatives = element('ul', 'plan-decision-alternatives');
      alternatives.append(...item.rejected.slice(0, 16).map(value => element('li', '', preview(value))));
      details.append(alternatives);
    }
    if (item.authority) details.append(element('p', 'plan-decision-meta', `Authority: ${preview(item.authority)}`));
    if (changes?.length) details.append(decisionHistory(changes, details.dataset.planDisclosure + ':history', openDisclosures));
    if (decisionLink) {
      const status = element('p', 'plan-decision-meta');
      status.setAttribute('role', 'status');
      let fallback;
      const copy = button('Copy decision link', async () => {
        let url;
        try {
          url = decisionLink({ decisionId: item.id, revision: reference.item_revision });
          if (typeof url !== 'string' || !url) throw new Error('unavailable');
        } catch {
          status.textContent = 'Decision link unavailable.';
          return;
        }
        copy.disabled = true;
        try {
          if (!globalThis.navigator?.clipboard?.writeText) throw new Error('unavailable');
          await globalThis.navigator.clipboard.writeText(url);
          fallback?.remove(); fallback = null;
          status.textContent = 'Decision link copied.';
        } catch {
          if (!fallback) {
            fallback = element('textarea');
            fallback.readOnly = true; fallback.rows = 2;
            fallback.setAttribute('aria-label', 'Decision link');
            details.append(fallback);
          }
          fallback.value = url;
          status.textContent = 'Select and copy the decision link below.';
          fallback.focus(); fallback.select?.();
        } finally { copy.disabled = false; }
      });
      copy.dataset.action = 'copy-decision-link';
      details.append(copy, status);
    }
    row.append(details);
  }
  return row;
}

function activityFacts(project, plan, items) {
  const facts = [];
  const runs = new Map();
  for (const run of plan.native_runs ?? []) runs.set(run.run_id, runs.has(run.run_id) ? null : run);
  const add = fact => { if (Number.isFinite(instant(fact.at))) facts.push(fact); };
  const recorded = plan.activity?.entries;
  if (recorded?.length) {
    for (const event of recorded.slice().reverse()) {
      const title = ({
        'plan.create': 'Plan created',
        'register_plan': 'Plan saved',
        'plan.edit': 'Plan edited',
        'source.edit': event.widget_action === 'added' ? `Widget added: ${event.widget_title}`
          : event.widget_action === 'updated' ? `Widget updated: ${event.widget_title}` : 'Source edited',
        'source.adopt': 'Source adopted',
        'plan.transition': `Lifecycle changed to ${event.to_lifecycle}`,
        'link_native_run': 'Run linked',
      })[event.operation];
      if (!title) continue;
      const kind = ({ 'plan.create': 'registered', 'plan.transition': 'transition', 'link_native_run': 'run-linked' })[event.operation] ?? 'updated';
      add({ kind, at: event.occurred_at, title, detail: event.reason,
        run: kind === 'run-linked' ? runs.get(event.run_id) : null,
        actor: event.actor,
        meta: [`Project revision ${event.project_revision}`, event.actor && `By ${/^dashboard:[a-f0-9]{16,}$/i.test(event.actor) ? 'Dashboard' : event.actor}`,
          event.run_id && `Run ${event.run_id}`,
          event.successor_plan_id && `Successor ${event.successor_plan_id}`].filter(Boolean).join(' · ') });
    }
    if (!recorded.some(event => sameInstant(event.occurred_at, plan.updated_at))) {
      add({ kind: 'updated', at: plan.updated_at, title: 'Plan last updated' });
    }
  } else {
    const transition = plan.last_transition;
    add({ kind: 'registered', at: plan.registered_at, title: 'Plan registered' });
    if (!sameInstant(plan.updated_at, plan.registered_at) && !sameInstant(plan.updated_at, transition?.occurred_at)) {
      add({ kind: 'updated', at: plan.updated_at, title: 'Plan last updated' });
    }
    if (transition) add({ kind: 'transition', at: transition.occurred_at,
      title: `Lifecycle changed: ${transition.from} → ${transition.to}`,
      detail: transition.reason,
      meta: [transition.by && `By ${transition.by}`, transition.successor_plan_id && `Successor: ${transition.successor_plan_id}`].filter(Boolean).join(' · ') });
  }
  for (const fact of project.invalidations ?? []) {
    const affected = fact.affected?.find(entry => entry.plan_id === plan.id);
    if (!affected) continue;
    const item = items.get(fact.item_id);
    const decisionId = item?.kind === 'decision' ? item.id : null;
    const revisionChange = `Revision ${fact.from_revision} → ${fact.to_revision}`;
    add({ kind: decisionId ? 'decision-change' : 'invalidation', at: fact.occurred_at,
      title: `${decisionId ? 'Decision updated' : 'Baseline changed'}: ${item?.title ?? fact.item_id}`,
      decisionId,
      choice: decisionId ? fact.decision_choice : null,
      revisionChange,
      detail: `${revisionChange} · ${affected.carried_forward
        ? 'Reference carried forward' : 'Plan retained its earlier reference'} (considered revision ${affected.considered_revision})`,
      meta: [fact.reason, fact.command_id].filter(Boolean).join(' · ') });
  }
  for (const observation of project.observations ?? []) {
    if (!(observation.subject?.kind === 'plan' && observation.subject.id === plan.id)
      && !(observation.subject?.kind === 'run' && runs.has(observation.subject.id))) continue;
    add({ kind: 'observation', at: observation.observed_at,
      title: `${observation.classification} observation`, detail: observation.text,
      meta: `${observation.id} · ${observation.subject.kind}: ${observation.subject.id} · Source: ${observation.provenance?.reference ?? 'unreported'}`,
      artifactIds: observation.artifact_ids ?? [] });
  }
  return facts.sort((left, right) => instant(right.at) - instant(left.at));
}

function activityRow(fact, artifacts, onOpenEvidence, decisionActions, openRun, latest) {
  const row = element('li', 'plan-activity-row');
  row.dataset.activityKind = fact.kind;
  if (latest) row.classList.add('plan-activity-latest');
  row.append(element('p', 'plan-activity-title', preview(fact.title)), activityTime(fact.at));
  if (fact.choice?.text) row.append(element('p', 'plan-decision-current',
    `Recorded choice · ${fact.choice.text}${fact.choice.truncated ? '…' : ''}`));
  const content = fact.kind === 'observation' ? element('details', 'plan-activity-details') : row;
  if (content !== row) content.append(element('summary', '', 'Observation details'));
  const compactChange = Boolean(fact.choice?.text);
  if (fact.detail && !compactChange) content.append(element('p', 'plan-activity-text', preview(fact.detail)));
  if (fact.meta || (compactChange && fact.detail)) {
    if (fact.kind === 'decision-change' || fact.kind === 'invalidation') {
      const details = element('details', 'plan-activity-details');
      details.append(element('summary', '', 'Change record'));
      if (compactChange && fact.detail) details.append(element('p', 'plan-activity-meta', preview(fact.detail)));
      if (fact.meta) details.append(element('p', 'plan-activity-meta', preview(fact.meta)));
      content.append(details);
    } else if (fact.meta) {
      const meta = element('p', 'plan-activity-meta', preview(fact.meta));
      if (fact.actor) meta.title = fact.actor;
      content.append(meta);
    }
  }
  const openDecision = decisionActions.get(fact.decisionId);
  if (openDecision) {
    const link = button('View decision', openDecision);
    link.classList.add('plan-activity-decision');
    content.append(link);
  }
  if (openRun && fact.run) {
    const link = button(`Open run ${fact.run.run_id}`, () => openRun(fact.run));
    link.classList.add('plan-activity-evidence');
    content.append(link);
  }
  if (onOpenEvidence) {
    for (const artifactId of (fact.artifactIds ?? []).slice(0, 16)) {
      const artifact = artifacts.get(artifactId);
      if (!artifact) continue;
      const control = button(`Inspect ${preview(artifact.path)}`, () => onOpenEvidence(artifact.path));
      control.classList.add('plan-activity-evidence');
      content.append(control);
    }
    if (fact.artifactIds?.length > 16) content.append(element('p', 'plan-activity-limit',
      `Showing the first 16 of ${fact.artifactIds.length} evidence references.`));
  }
  if (content !== row) row.append(content);
  return row;
}

export function readPlanActivityDisclosures(root) {
  const open = new Set();
  let focused;
  for (const details of root.querySelectorAll('[data-plan-disclosure]')) {
    const key = details.dataset.planDisclosure;
    if (details.open) open.add(key);
    if (details.firstElementChild === document.activeElement) focused = key;
  }
  return { open, focused };
}

export function createPlanActivity(project, plan, { onOpenEvidence, onOpenRun, decisionLink, activityFilter = 'all', openDisclosures } = {}) {
  const root = element('section', 'plan-activity');
  root.setAttribute('aria-label', 'Plan decisions and activity');
  const items = new Map((project.items ?? []).map(item => [item.id, item]));
  const artifacts = new Map((project.artifacts ?? []).map(artifact => [artifact.id, artifact]));
  const staleIds = new Set(plan.stale_item_ids ?? []);
  const decisions = (plan.baseline_refs ?? []).map(reference => ({ reference, item: items.get(reference.item_id) }))
    .filter(({ item }) => item?.kind === 'decision')
    .map(entry => ({ ...entry, needsReview: staleIds.has(entry.item.id) || Boolean(entry.item.superseded_by) }))
    .sort((left, right) => Number(right.needsReview) - Number(left.needsReview));
  const decisionActions = new Map();
  const facts = activityFacts(project, plan, items);
  const decisionChanges = facts.filter(fact => fact.kind === 'decision-change');
  const changesByDecision = new Map();
  for (const change of decisionChanges) {
    if (!changesByDecision.has(change.decisionId)) changesByDecision.set(change.decisionId, []);
    changesByDecision.get(change.decisionId).push(change);
  }
  root.focusDecision = () => false;
  if (decisions.length) {
    const choices = new Map((project.considered_decision_choices ?? []).map(choice =>
      [decisionRevisionKey(choice.item_id, choice.item_revision), choice]));
    const decisionSection = element('section', 'plan-decisions');
    decisionSection.dataset.needsReview = String(decisions[0].needsReview);
    decisionSection.append(element('h3', 'plan-activity-header', 'Decisions'));
    const reviewCount = decisions.filter(entry => entry.needsReview).length;
    const rendered = new Map();
    const revealMore = appendRows(decisionSection, decisions, entry => {
      const { item, reference } = entry;
      const considered = reference.item_revision < item.revision
        ? choices.get(decisionRevisionKey(item.id, reference.item_revision)) : null;
      const row = decisionRow({ ...entry, considered, changes: changesByDecision.get(item.id) }, items, decisionLink, openDisclosures);
      rendered.set(entry.item.id, row);
      return row;
    }, {
      tag: 'ul', className: 'plan-decision-list', initial: Math.min(3, reviewCount || decisions.length), more: 'More linked decisions',
      key: 'linked-decisions', expanded: openDisclosures?.has('linked-decisions'),
    });
    for (const { item, reference } of decisions.slice(0, MAX_ROWS)) {
      decisionActions.set(item.id, () => root.focusDecision(item.id, reference.item_revision));
    }
    root.focusDecision = (decisionId, revision) => {
      const entry = decisions.slice(0, MAX_ROWS).find(({ item, reference }) =>
        item.id === decisionId && reference.item_revision === revision);
      if (!entry) return false;
      if (!rendered.get(decisionId)?.getClientRects?.().length) revealMore?.();
      const row = rendered.get(decisionId);
      const details = row?.querySelector('.plan-decision-details');
      if (details) details.open = true;
      const title = row?.querySelector('.plan-decision-title');
      title?.focus({ preventScroll: true });
      title?.scrollIntoView?.({ block: 'center' });
      return Boolean(title);
    };
    root.append(decisionSection);
  }
  const activity = element('section', 'plan-activity-history');
  activity.append(element('h3', 'plan-activity-header', 'Activity'));
  if (plan.activity?.total > plan.activity?.entries?.length) {
    activity.append(element('p', 'plan-activity-limit',
      `Showing the latest ${plan.activity.entries.length} of ${plan.activity.total} plan changes.`));
  }
  const timeline = element('div', 'plan-activity-timeline');
  function renderTimeline(visible, expanded = false) {
    timeline.replaceChildren();
    appendRows(timeline, visible, fact => activityRow(fact, artifacts, onOpenEvidence, decisionActions, onOpenRun, fact === visible[0]), {
      tag: 'ol', className: 'plan-activity-list', initial: 5, more: 'Earlier activity',
      key: 'earlier-activity', expanded,
    });
  }
  const hasFilter = decisionChanges.length > 0 && decisionChanges.length < facts.length;
  const activeFilter = hasFilter && activityFilter === 'decisions' ? 'decisions' : 'all';
  if (hasFilter) {
    const filter = segmentedControl({ label: 'Activity filter', current: activeFilter, options: [
      { value: 'all', label: 'All' },
      { value: 'decisions', label: `Decisions (${decisionChanges.length})` },
    ], onChange: mode => renderTimeline(mode === 'decisions' ? decisionChanges : facts) });
    filter.element.classList.add('plan-activity-filters');
    activity.append(filter.element);
  }
  if (facts.length) {
    renderTimeline(activeFilter === 'decisions' ? decisionChanges : facts, openDisclosures?.has('earlier-activity'));
    activity.append(timeline);
  } else activity.append(element('p', 'plan-activity-empty', 'No dated activity is recorded for this plan.'));
  root.append(activity);
  return root;
}

export function scopePlanActivity(project, plan) {
  const references = new Map((plan.baseline_refs ?? []).map(reference => [reference.item_id, reference.item_revision]));
  const invalidations = (project.invalidations ?? []).filter(fact => fact.affected?.some(entry => entry.plan_id === plan.id));
  const itemIds = new Set([...references.keys(), ...invalidations.map(fact => fact.item_id)]);
  const runIds = new Set((plan.native_runs ?? []).map(run => run.run_id));
  const observations = (project.observations ?? []).filter(({ subject }) =>
    (subject?.kind === 'plan' && subject.id === plan.id) || (subject?.kind === 'run' && runIds.has(subject.id)));
  const artifactIds = new Set(observations.flatMap(observation => observation.artifact_ids ?? []));
  for (const item of project.items ?? []) {
    if (references.has(item.id) && item.superseded_by) itemIds.add(item.superseded_by);
  }
  return {
    items: (project.items ?? []).filter(item => itemIds.has(item.id)),
    observations,
    invalidations,
    artifacts: (project.artifacts ?? []).filter(artifact => artifact.plan_id === plan.id || artifactIds.has(artifact.id)),
    considered_decision_choices: (project.considered_decision_choices ?? []).filter(choice =>
      references.get(choice.item_id) === choice.item_revision),
  };
}
