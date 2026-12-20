import { button, element, segmentedControl } from './components.mjs';

export const WORK_STATUSES = Object.freeze([
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
]);

export function createWorkBoard(title, items, onEditStatus, { boardMode = 'board', boardQuery = '', boardStatus = '' } = {}) {
  const section = element('details', 'plan-widget plan-work-board');
  const heading = element('summary', 'plan-widget-heading');
  heading.append(element('strong', '', title), element('span', 'meta', `${items.length} items`));
  const toolbar = element('div', 'plan-work-toolbar');
  const counts = element('ul', 'plan-work-counts');
  counts.setAttribute('aria-label', 'Declared status counts');
  const indexed = items.map((item, index) => ({ item, index, search: `${item.text} ${item.owner ?? ''}`.toLowerCase() }));
  const groups = WORK_STATUSES.map(status => ({ ...status, items: indexed.filter(({ item }) => item.status === status.value) }));
  for (const group of groups) counts.append(element('li', 'meta', `${group.label}: ${group.items.length}`));
  const content = element('div');
  const views = segmentedControl({ label: `${title} view`, current: boardMode,
    options: [{ value: 'list', label: 'List' }, { value: 'board', label: 'Board' }], onChange: render });
  const search = element('input', 'plan-work-search');
  search.type = 'search';
  search.placeholder = 'Search tasks or owners';
  search.setAttribute('aria-label', `Search tasks or owners in ${title}`);
  search.value = boardQuery;
  const status = element('select', 'plan-work-status');
  status.setAttribute('aria-label', `Filter ${title} by status`);
  for (const { value, label } of [{ value: '', label: 'All statuses' }, ...WORK_STATUSES]) {
    const option = element('option', '', label);
    option.value = value;
    status.append(option);
  }
  status.value = boardStatus;
  const matches = element('p', 'meta plan-work-results');
  matches.setAttribute('role', 'status');
  const clear = button('Clear filters', () => {
    search.value = '';
    status.value = '';
    render(section.dataset.boardMode);
    search.focus();
  });
  clear.classList.add('plan-work-clear');
  search.addEventListener('input', () => render(section.dataset.boardMode));
  status.addEventListener('change', () => render(section.dataset.boardMode));
  toolbar.append(search, status, views.element, clear);
  section.append(heading, element('p', 'meta', 'Planned status'), toolbar, matches, counts, content);

  function row({ item, index }, showStatus = false) {
    const entry = element('li', 'plan-work-item');
    entry.dataset.workStatus = item.status;
    entry.append(element('strong', 'plan-work-text', item.text));
    const metadata = element('div', 'plan-work-meta');
    if (showStatus) metadata.append(element('span', 'meta', WORK_STATUSES.find(status => status.value === item.status).label));
    if (item.owner) metadata.append(element('span', 'meta', `Owner: ${item.owner}`));
    if (onEditStatus) {
      const edit = button('Change status', () => onEditStatus(index));
      edit.dataset.action = 'edit-plan-board-status';
      edit.setAttribute('aria-label', `Change status for ${item.text}`);
      metadata.append(edit);
    }
    if (showStatus || item.owner || onEditStatus) entry.append(metadata);
    return entry;
  }
  function render(view) {
    section.dataset.boardMode = view;
    section.dataset.boardQuery = search.value;
    section.dataset.boardStatus = status.value;
    const query = search.value.trim().toLowerCase();
    const filtered = Boolean(query || status.value);
    const shown = filtered ? indexed.filter(entry =>
      (!status.value || entry.item.status === status.value) && entry.search.includes(query)) : indexed;
    const result = shown.length ? `Showing ${shown.length} of ${items.length} tasks` : 'No matching tasks';
    matches.textContent = filtered ? result : '';
    counts.hidden = filtered;
    clear.hidden = !filtered;
    content.replaceChildren();
    content.className = view === 'board' ? 'plan-work-lanes' : 'plan-work-list';
    if (!shown.length) return;
    if (view === 'list') {
      const list = element('ul', 'plan-work-items');
      list.setAttribute('aria-label', `${title} items`);
      list.append(...shown.map(item => row(item, true)));
      content.append(list);
      return;
    }
    for (const group of groups) {
      const entries = filtered ? shown.filter(({ item }) => item.status === group.value) : group.items;
      if (filtered && !entries.length) continue;
      const lane = element('section', 'plan-work-lane');
      lane.setAttribute('aria-label', `${group.label}: ${entries.length} items`);
      const header = element('h4', 'plan-work-lane-heading');
      header.append(element('span', '', group.label), element('span', 'meta', String(entries.length)));
      const list = element('ul', 'plan-work-items');
      list.append(...entries.map(item => row(item)));
      lane.append(header, list);
      if (!entries.length) lane.append(element('p', 'meta', 'No items'));
      content.append(lane);
    }
  }
  render(boardMode);
  return section;
}
