import { button, element, statusChip } from './components.mjs';

const VISIBLE_WORKERS = 6;
const activityKinds = { tool: 'Tool', mcp: 'MCP', skill: 'Skill' };
const activityStatuses = {
  completed: { state: 'neutral', label: 'Completed' },
  failed: { state: 'failed', label: 'Failed' },
  cancelled: { state: 'neutral', label: 'Cancelled' },
  started: { state: 'neutral', label: 'Started' },
  recorded: { state: 'neutral', label: 'Recorded' },
};

function workerMetrics(counts) {
  const strip = element('dl', 'execution-swarm-counts');
  const item = element('div', 'execution-swarm-count');
  if (counts.active) item.dataset.metric = 'active';
  const value = counts.recorded ? `${counts.active} of ${counts.recorded}` : '—';
  item.append(element('dt', '', 'Running workers'), element('dd', '', value));
  strip.append(item);
  return strip;
}

function attemptDistribution(model) {
  if (!model.counts.attempts) return null;
  const section = element('section', 'execution-attempt-distribution');
  const chart = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chart.setAttribute('viewBox', `0 0 ${model.counts.attempts} 1`);
  chart.setAttribute('preserveAspectRatio', 'none');
  chart.setAttribute('aria-hidden', 'true');
  const legend = element('ul', 'execution-attempt-legend');
  let offset = 0;
  for (const [state, label] of [['running', 'Running'], ['finished', 'Finished'],
    ['failed', 'Failed'], ['cancelled', 'Cancelled'], ['other', 'Other or unreported']]) {
    const count = model.distribution[state];
    if (!count) continue;
    const rect = document.createElementNS(chart.namespaceURI, 'rect');
    rect.setAttribute('x', String(offset));
    rect.setAttribute('y', '0');
    rect.setAttribute('width', String(count));
    rect.setAttribute('height', '1');
    rect.dataset.attemptState = state;
    chart.append(rect);
    offset += count;
    const item = element('li', '', `${count} ${label}`);
    item.dataset.attemptState = state;
    legend.append(item);
  }
  section.append(element('h3', '', `Attempt outcomes · ${model.counts.attempts}`), chart, legend);
  return section;
}

export function createSwarmView({ model: initialModel, onAttemptSelect, onTaskSelect }) {
  const root = element('section', 'execution-swarm');
  root.setAttribute('aria-label', 'Reported workers');
  let modelKey;
  let disclosures = new Map();
  let openDisclosures = new Set();
  let focusedAttempt;
  let workerFilter = 'all';

  function moreRecords(className, id, label, build) {
    const more = element('details', className);
    more.dataset.swarmDisclosure = id;
    more.append(element('summary', '', label));
    let mounted = false;
    const mount = () => {
      if (mounted) return;
      mounted = true;
      more.append(build());
    };
    more.addEventListener('toggle', () => { if (more.open) mount(); });
    disclosures.set(more, mount);
    return more;
  }

  function attemptRow(attempt) {
    const row = element('li', 'execution-worker-attempt');
    const select = button('', () => onAttemptSelect?.({ taskId: attempt.taskId, attemptId: attempt.id }));
    select.className = 'execution-worker-select';
    select.dataset.swarmAttempt = attempt.id;
    select.setAttribute('aria-label', `${attempt.taskTitle} · ${attempt.execution.label} · Inspect attempt ${attempt.id}`);
    select.title = `Inspect attempt ${attempt.id}`;
    select.append(element('span', 'execution-worker-task', attempt.taskTitle), statusChip(attempt.execution));
    if (attempt.parent) {
      const ancestry = element('div', 'execution-worker-parent');
      ancestry.append(element('span', 'meta', 'Parent task'));
      if (attempt.parent.available) {
        const parent = button(attempt.parent.title, () => onTaskSelect?.(attempt.parent.id));
        parent.className = 'execution-worker-parent-link';
        parent.dataset.swarmParent = attempt.parent.id;
        parent.setAttribute('aria-label', `Inspect parent task ${attempt.parent.title}`);
        ancestry.append(parent);
      } else ancestry.append(element('span', 'meta', `${attempt.parent.title} (outside this snapshot)`));
      row.append(ancestry);
    }
    row.append(select);
    return row;
  }

  function workerCard(worker) {
    const card = element('li', 'execution-worker');
    card.dataset.workerId = worker.id;
    card.dataset.active = String(worker.active);
    const heading = element('div', 'execution-worker-heading');
    heading.append(element('h3', '', worker.id));
    card.append(heading);
    const priority = workerFilter === 'failed' ? 'failed' : 'active';
    const orderedAttempts = workerFilter === 'failed'
      ? [...worker.attempts].sort((a, b) => Number(b.execution.state === priority) - Number(a.execution.state === priority))
      : worker.attempts;
    const visibleAttempts = Math.max(1, orderedAttempts.filter(attempt => attempt.execution.state === priority).length);
    const attempts = element('ul', 'execution-worker-attempts');
    attempts.append(...orderedAttempts.slice(0, visibleAttempts).map(attemptRow));
    card.append(attempts);
    if (orderedAttempts.length > visibleAttempts) {
      const hidden = orderedAttempts.slice(visibleAttempts);
      const remaining = hidden.length;
      if (hidden.some(attempt => attempt.id === focusedAttempt)) openDisclosures.add(worker.id);
      const more = moreRecords('execution-worker-more', worker.id, `${remaining} more ${remaining === 1 ? 'attempt' : 'attempts'}`, () => {
        const rest = element('ul', 'execution-worker-attempts');
        rest.append(...hidden.map(attemptRow));
        return rest;
      });
      const failures = hidden.filter(attempt => attempt.execution.state === 'failed').length;
      if (failures) more.firstChild.append(element('span', 'execution-worker-failures', ` · ${failures} failed`));
      card.append(more);
    }
    if (worker.activity.length) {
      card.append(moreRecords('execution-worker-activity', `activity:${worker.id}`,
        `Recent tool activity · ${worker.activity.length}`, () => {
          const rows = element('ul', 'execution-worker-activity-list');
          for (const event of worker.activity) {
            const row = element('li', 'execution-worker-activity-row');
            const heading = element('div', 'execution-worker-activity-heading');
            heading.append(element('span', '', `${activityKinds[event.kind]} · ${event.server ? `${event.server} / ` : ''}${event.name}`),
              statusChip(activityStatuses[event.status] ?? { state: 'unavailable', label: 'Status unreported' }));
            row.append(heading);
            const detail = [event.at, Number.isSafeInteger(event.duration_ms) ? `${event.duration_ms} ms` : null].filter(Boolean);
            if (detail.length) row.append(element('span', 'meta', detail.join(' · ')));
            rows.append(row);
          }
          return rows;
        }));
    }
    return card;
  }

  function update(model) {
    const key = JSON.stringify([model, workerFilter]);
    if (key === modelKey) return;
    openDisclosures = new Set([...root.querySelectorAll('details')].filter(node => node.open).map(node => node.dataset.swarmDisclosure));
    disclosures = new Map();
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    focusedAttempt = focused?.dataset.swarmAttempt;
    const focusedParent = focused?.dataset.swarmParent;
    const focusedFilter = focused?.dataset.swarmFilter;
    const focusedDisclosure = focused?.parentNode?.dataset.swarmDisclosure;
    const header = element('header', 'execution-swarm-header');
    header.append(element('h2', '', 'Reported workers'), workerMetrics(model.counts));
    const filters = element('div', 'execution-worker-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filter reported workers');
    const failed = model.workers.filter(worker => worker.attempts.some(attempt => attempt.execution.state === 'failed'));
    const running = model.workers.filter(worker => worker.active);
    const options = [['all', 'All', model.workers], ['running', 'Running', running], ['failed', 'With failures', failed]];
    const useful = options.filter(([id, , workers]) => id === 'all' || id === workerFilter || id === focusedFilter
      || (workers.length > 0 && workers.length < model.workers.length));
    for (const [id, label, workers] of useful) {
      const control = button(`${label} · ${workers.length}`, () => { workerFilter = id; update(model); });
      control.dataset.swarmFilter = id;
      control.setAttribute('aria-pressed', String(id === workerFilter));
      filters.append(control);
    }
    const visibleWorkers = options.find(([id]) => id === workerFilter)[2];
    const grid = element('ul', 'execution-worker-grid');
    grid.append(...visibleWorkers.slice(0, VISIBLE_WORKERS).map(workerCard));
    const children = [header];
    const distribution = attemptDistribution(model);
    if (distribution) children.push(distribution);
    if (model.workers.length && (useful.length > 1 || focusedFilter)) children.push(filters);
    const activity = model.activity;
    const linked = activity.tool + activity.mcp + activity.skill;
    const reportedKinds = [[activity.tool, 'tool'], [activity.mcp, 'MCP'], [activity.skill, 'skill']]
      .filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`);
    const coverage = linked ? `Linked observations · ${reportedKinds.join(' · ')}`
      : 'No tool activity linked to reported workers.';
    const observations = element('p', 'meta execution-swarm-activity', [coverage,
      activity.unlinked ? `${activity.unlinked} ${activity.unlinked === 1 ? 'observation' : 'observations'} without matching worker links` : '',
      activity.total > activity.retained ? `Latest ${activity.retained} of ${activity.total} runtime records` : ''].filter(Boolean).join(' · '));
    if (linked) header.append(observations);
    if (visibleWorkers.length) children.push(grid);
    else if (model.workers.length) children.push(element('p', 'meta', 'No matching workers. Choose another filter.'));
    else children.push(element('p', 'meta', 'Worker identities have not been reported. Inspect task records below.'));
    if (!linked) children.push(observations);
    if (visibleWorkers.length > VISIBLE_WORKERS) {
      if (visibleWorkers.slice(VISIBLE_WORKERS).some(worker => worker.attempts.some(attempt => attempt.id === focusedAttempt))) openDisclosures.add('all-workers');
      const more = moreRecords('execution-swarm-more', 'all-workers', `${visibleWorkers.length - VISIBLE_WORKERS} more workers`, () => {
        const rest = element('ul', 'execution-worker-grid');
        rest.append(...visibleWorkers.slice(VISIBLE_WORKERS).map(workerCard));
        return rest;
      });
      children.push(more);
    }
    if (model.counts.unreported || model.counts.cancelled) children.push(element('p', 'meta execution-swarm-coverage',
      [model.counts.unreported ? `${model.counts.unreported} ${model.counts.unreported === 1 ? 'attempt' : 'attempts'} without a reported worker` : '',
        model.counts.cancelled ? `${model.counts.cancelled} cancelled ${model.counts.cancelled === 1 ? 'attempt' : 'attempts'}` : ''].filter(Boolean).join(' · ')));
    root.replaceChildren(...children);
    for (const [node, mount] of disclosures) {
      node.open = openDisclosures.has(node.dataset.swarmDisclosure);
      if (node.open) mount();
    }
    if (focused) {
      const target = [...root.querySelectorAll('button')].find(node =>
        (focusedAttempt && node.dataset.swarmAttempt === focusedAttempt) || (focusedParent && node.dataset.swarmParent === focusedParent)
        || (focusedFilter && node.dataset.swarmFilter === focusedFilter));
      const disclosure = [...root.querySelectorAll('details')].find(node => focusedDisclosure && node.dataset.swarmDisclosure === focusedDisclosure);
      for (let parent = target?.parentNode; parent && parent !== root; parent = parent.parentNode) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
      (target ?? disclosure?.firstChild)?.focus();
    }
    modelKey = key;
  }
  update(initialModel);
  return { element: root, update };
}
