import { assertProjectState, assertProjectionOptions, fail } from './contract.mjs';
import { sha256Text } from './history.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const runKey = value => JSON.stringify([value.runtime, value.native_project_id, value.run_id]);
const PLAN_HISTORY_LIMIT = 25;
const DECISION_PREVIEW_LIMIT = 256;
const DECISION_PREVIEW_CHARS = 240;

function indexLink(index, key, value) {
  const links = index.get(key);
  if (links) links.push(value);
  else index.set(key, [value]);
}

function planChanges({ command, receipt }, planIds) {
  const { operation, payload } = command.operation === 'project.change.apply' ? command.payload.change : command;
  if (receipt.status !== 'saved') return [];
  if (operation === 'source.edit' || operation === 'source.adopt') {
    const ids = receipt.changed_ids.filter(id => planIds.has(id));
    if (!ids.length) return [];
    const event = { operation, occurred_at: receipt.occurred_at, project_revision: receipt.revision, actor: receipt.actor };
    const edit = operation === 'source.edit' && payload.edits.length === 1 ? payload.edits[0] : null;
    // Keep an internal reference until the bounded history is selected. Older
    // widget bodies need not be parsed to project only the latest events.
    return ids.map(id => ({ id, event, edit }));
  }
  if (!['plan.create', 'plan.edit', 'register_plan', 'plan.transition', 'link_native_run'].includes(operation)) return [];
  const id = payload.plan_id ?? payload.id;
  if (!planIds.has(id) || !receipt.changed_ids.includes(id)) return [];
  const event = { operation, occurred_at: receipt.occurred_at, project_revision: receipt.revision };
  if (operation === 'plan.transition') {
    event.to_lifecycle = payload.to_lifecycle;
    event.actor = receipt.actor;
    if (payload.reason) event.reason = payload.reason.slice(0, 4000);
    if (payload.successor_plan_id) event.successor_plan_id = payload.successor_plan_id;
  }
  if (operation === 'link_native_run') event.run_id = payload.run_id;
  return [{ id, event }];
}

function retainedPlanEvent({ event, edit }) {
  if (!edit || !['insert_plan_widget', 'set_plan_widget'].includes(edit.kind)) return event;
  let spec = edit.widget;
  if (!spec && typeof edit.text === 'string') {
    try { spec = JSON.parse(edit.text); } catch { return event; }
  }
  if (typeof spec?.title !== 'string' || !spec.title.trim()) return event;
  return { ...event, widget_action: edit.kind === 'insert_plan_widget' ? 'added' : 'updated',
    widget_title: spec.title.slice(0, 240) };
}

function consideredDecisionChoices(state, itemById) {
  const needed = new Map();
  for (const plan of state.plans) for (const reference of plan.baseline_refs) {
    const item = itemById.get(reference.item_id);
    if (item.kind !== 'decision' || item.revision === reference.item_revision) continue;
    if (!needed.has(item.id)) needed.set(item.id, new Set());
    needed.get(item.id).add(reference.item_revision);
  }
  if (!needed.size) return [];
  const latest = new Map();
  const choices = new Map();
  for (const { command, receipt } of state.receipts) {
    if (receipt.status !== 'saved') continue;
    // The invalidation describes the pre-command revision, before these inputs
    // replace its choice. Older affected revisions do not establish that choice.
    for (const fact of receipt.invalidations ?? []) {
      const prior = latest.get(fact.item_id);
      if (!prior || !needed.get(fact.item_id)?.has(fact.from_revision)) continue;
      choices.set(JSON.stringify([fact.item_id, fact.from_revision]), {
        item_id: fact.item_id, item_revision: fact.from_revision, ...prior,
      });
    }
    const { operation, payload } = command.operation === 'project.change.apply' ? command.payload.change : command;
    if (!['record_baseline_items', 'amend_baseline'].includes(operation)) continue;
    const changed = new Set(receipt.changed_ids);
    for (const input of payload.items) {
      if (!needed.has(input.id) || !changed.has(input.id)) continue;
      if (typeof input.chosen !== 'string') {
        latest.delete(input.id);
        continue;
      }
      latest.set(input.id, { chosen: input.chosen.slice(0, 4000), recorded_at: receipt.occurred_at,
        command_id: command.command_id, ...(input.chosen.length > 4000 ? { truncated: true } : {}) });
    }
  }
  return [...choices.values()];
}

function projectedInvalidations(receipts) {
  const invalidations = [];
  let previews = 0;
  for (let index = receipts.length - 1; index >= 0; index--) {
    const { command, receipt } = receipts[index];
    const facts = receipt.invalidations ?? [];
    if (!facts.length) continue;
    const { operation, payload } = command.operation === 'project.change.apply' ? command.payload.change : command;
    const explicitChoices = previews < DECISION_PREVIEW_LIMIT && receipt.status === 'saved'
      && ['record_baseline_items', 'amend_baseline'].includes(operation);
    const choices = explicitChoices ? new Map(payload.items.filter(item => item.kind === 'decision'
      && typeof item.chosen === 'string' && item.chosen.trim()).map(item => [item.id, item.chosen])) : null;
    for (let offset = facts.length - 1; offset >= 0; offset--) {
      const fact = facts[offset];
      const chosen = previews < DECISION_PREVIEW_LIMIT ? choices?.get(fact.item_id) : undefined;
      if (chosen) previews++;
      invalidations.push({
        command_id: command.command_id, occurred_at: receipt.occurred_at,
        item_id: fact.item_id, from_revision: fact.from_revision, to_revision: fact.to_revision,
        reason: fact.reason,
        affected: fact.affected.map(entry => ({ plan_id: entry.plan_id,
          considered_revision: entry.considered_revision, carried_forward: entry.carried_forward })),
        ...(chosen ? { decision_choice: { text: chosen.slice(0, DECISION_PREVIEW_CHARS),
          truncated: chosen.length > DECISION_PREVIEW_CHARS } } : {}),
      });
    }
  }
  return invalidations.reverse();
}

export function projectSnapshot(state, options = {}) {
  assertProjectState(state); assertProjectionOptions(options);
  const identity = options.identity ?? null;
  const sourceById = new Map(state.sources.map(source => [source.id, source]));
  const observations = new Map((options.sourceObservations ?? []).map(value => [value.source_id, value]));
  for (const observation of observations.values()) {
    if (!sourceById.has(observation.source_id)) fail('UNKNOWN_SOURCE', 'An observation references an unregistered source');
  }
  const runObservations = new Map((options.runObservations ?? []).map(value => [runKey(value), value]));
  for (const observation of runObservations.values()) {
    if (observation.runtime !== state.runtime) fail('FOREIGN_RUNTIME', 'A run observation belongs to another runtime');
  }
  const issues = [];
  function sourceStatus(sourceId, acceptedHash) {
    const source = sourceById.get(sourceId); const observation = observations.get(sourceId);
    if (!observation) return 'unobserved';
    if (observation.status !== 'available') return observation.status;
    return observation.sha256 === acceptedHash && (!observation.path || observation.path === source.path) ? 'current' : 'changed';
  }
  const sources = state.sources.map(source => {
    const observation = observations.get(source.id);
    const status = sourceStatus(source.id, source.accepted_sha256);
    if (status !== 'current') issues.push({ code: `SOURCE_${status.toUpperCase()}`, subject_id: source.id, source_id: source.id });
    return { ...clone(source), observation: { status, sha256: observation?.sha256 ?? null,
      path: observation?.path ?? null, observed_at: observation?.observed_at ?? null } };
  });
  const itemById = new Map(state.items.map(item => [item.id, item]));
  const consideredChoices = consideredDecisionChoices(state, itemById);
  const historyById = new Map();
  const planIds = new Set(state.plans.map(plan => plan.id));
  for (const receipt of state.receipts) {
    for (const change of planChanges(receipt, planIds)) {
      let history = historyById.get(change.id);
      if (!history) {
        history = { total: 0, entries: [] };
        historyById.set(change.id, history);
      }
      history.total += 1;
      if (history.entries.length === PLAN_HISTORY_LIMIT) history.entries.shift();
      history.entries.push(change);
    }
  }
  const retainedEvents = new Map();
  for (const history of historyById.values()) {
    history.entries = history.entries.map(change => {
      if (!retainedEvents.has(change.event)) retainedEvents.set(change.event, retainedPlanEvent(change));
      return retainedEvents.get(change.event);
    });
  }
  const plansByItem = new Map();
  const plans = state.plans.map(plan => {
    const stale = [];
    for (const reference of plan.baseline_refs) {
      indexLink(plansByItem, reference.item_id, plan.id);
      if (itemById.get(reference.item_id).revision !== reference.item_revision) stale.push(reference.item_id);
    }
    const referenceStatus = stale.length ? 'stale' : plan.baseline_refs.length ? 'current' : 'unassessed';
    if (stale.length) issues.push({ code: 'STALE_BASELINE_REFERENCES', subject_id: plan.id, source_id: plan.source.source_id });
    const history = historyById.get(plan.id);
    return { ...clone(plan), ...(history ? { activity: history } : {}), alignment: 'unassessed', baseline_reference_status: referenceStatus,
      stale_item_ids: stale, source_freshness: sourceStatus(plan.source.source_id, plan.source.sha256),
      native_observations: plan.native_runs.map(reference => runObservations.get(runKey(reference))).filter(Boolean).map(clone) };
  });
  const items = state.items.map(item => ({ ...clone(item), source_freshness: sourceStatus(item.source.source_id, item.source.sha256),
    contributing_plan_ids: plansByItem.get(item.id) ?? [] }));
  const retainedObservations = (state.observations ?? []).map(clone);
  const observationsByComponent = new Map();
  for (const observation of retainedObservations) {
    if (observation.subject.kind === 'architecture') {
      indexLink(observationsByComponent, observation.subject.id, observation.id);
    }
  }
  const architecture = (state.architecture ?? []).map(element => ({ ...clone(element),
    observed_via_observation_ids: observationsByComponent.get(element.id) ?? [] }));
  const accepted = items.filter(item => item.state === 'accepted');
  // Invalidation facts retained by accepted amendments: the exact plan
  // relationships a behavioral baseline change invalidated. Carried-forward
  // references moved in the same transaction; the rest stay pending until
  // reconciliation (T08) assesses them. Historical plans keep their considered
  // revisions here — their completion is never reopened.
  const invalidations = projectedInvalidations(state.receipts);
  const snapshot = { schema_version: 1, project_id: state.project_id, runtime: state.runtime,
    repository_key: identity ? identity.repository_key : state.repository_key,
    revision: state.revision, baseline_revision: state.baseline_revision,
    observation_revision: state.observation_revision ?? 0,
    sources, items, plans,
    proposals: (state.proposals ?? []).map(clone), architecture, research: (state.research ?? []).map(clone),
    reconciliations: (state.reconciliations ?? []).map(clone), observations: retainedObservations,
    invalidations, ...(consideredChoices.length ? { considered_decision_choices: consideredChoices } : {}),
    artifacts: (state.artifacts ?? []).map(clone), requests: (state.requests ?? []).map(clone),
    summary: {
      accepted_features: accepted.filter(item => item.kind === 'feature').length,
      accepted_principles: accepted.filter(item => item.kind === 'principle').length,
      accepted_requirements: accepted.filter(item => item.kind === 'requirement').length,
      accepted_decisions: accepted.filter(item => item.kind === 'decision').length,
      plan_count: plans.length,
      unassigned_item_ids: accepted.filter(item => item.contributing_plan_ids.length === 0).map(item => item.id),
      pending_proposals: (state.proposals ?? []).filter(proposal => proposal.state === 'proposed').length,
    }, issues };
  if (identity) snapshot.identity = { repository_key: identity.repository_key, basis: identity.basis,
    legacy_repository_key: identity.legacy_repository_key ?? null };
  if (options.worktreeObservations) {
    // Worktrees of one repository share the registry identity while carrying separate
    // working revisions; without a registry each root keeps its own path-derived key.
    const shared = Boolean(identity && identity.basis === 'registry');
    snapshot.worktrees = { status: 'observed',
      identity: { basis: identity ? identity.basis : 'canonical-path',
        repository_key: identity ? identity.repository_key : state.repository_key, shared },
      entries: options.worktreeObservations.map(entry => ({ ...entry,
        ...(shared ? {} : { repository_key: `repo:${sha256Text(entry.root)}` }) })) };
  }
  return snapshot;
}
