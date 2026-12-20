import { button, element } from './components.mjs';
import { parseMarkdown, renderMarkdownTable } from './markdown.mjs';
import { createWorkBoard } from './work-board.mjs';
import { comparisonScales, createVisualization, VisualizationError } from './visualization-sdk.mjs';
import { createWorkflow } from './workflow.mjs';

const MAX_BLOCKS = 24;
const CANVAS_FILTER_KEY = 'canvas-filter';
const CANVAS_FILTERS = ['all', 'insights', 'work', 'context'];

function compactWidget(spec) {
  switch (spec.type) {
    case 'trend': return spec.labels?.length <= 12 && spec.series?.length <= 3;
    case 'decision': return spec.choices?.length <= 3;
    case 'workflow': return spec.steps?.length <= 6;
    case 'milestones': case 'timeline': return spec.items?.length <= 5;
    case 'checklist': case 'progress': return spec.items?.length <= 6;
    case 'note': return spec.text?.length <= 500;
    default: return false;
  }
}

function widgetCategory(widget) {
  if (widget.matches('.plan-widget-metrics, .plan-widget-trend, .plan-widget-comparison')) return 'insights';
  if (widget.matches('.plan-widget-checklist, .plan-widget-timeline, .plan-widget-workflow, .plan-work-board')) return 'work';
  return 'context';
}
const MAX_ROWS = 50;
const TABLE_PREVIEW_ROWS = 12;
const isText = value => typeof value === 'string' && value.trim() && value.length <= 2000;
const HTML_TAGS = new Set('div section p h4 h5 h6 span strong em small code pre br hr ul ol li dl dt dd table caption thead tbody tfoot tr th td details summary progress'.split(' '));
const HTML_ATTRIBUTES = { table: ['data-sortable'], details: ['open'], th: ['scope', 'colspan', 'rowspan'],
  td: ['colspan', 'rowspan'], progress: ['value', 'max', 'aria-label'] };
let tableCollator;

function enableTableSorting(table, previous) {
  const headers = [...(table.tHead?.rows[0]?.cells ?? [])];
  const body = table.tBodies?.[0];
  const rows = [...(body?.rows ?? [])];
  const singleCell = cell => cell.colSpan === 1 && cell.rowSpan === 1;
  if (table.tHead?.rows.length !== 1 || table.tBodies.length !== 1 || rows.length < 2 || !headers.length
    || headers.some(cell => cell.tagName !== 'TH' || !singleCell(cell)
      || (cell.scope && cell.scope !== 'col') || !cell.textContent.trim())
    || rows.some(row => row.cells.length !== headers.length || [...row.cells].some(cell => !singleCell(cell)))
    || table.querySelector('table')) return;

  const key = JSON.stringify([table.caption?.textContent.trim() ?? '', headers.map(cell => cell.textContent.trim())]);
  table.planWidgetSortKey = key;
  const records = rows.map(row => ({ row, cells: [...row.cells].map(cell => cell.textContent.trim()) }));
  const indicators = headers.map(() => {
    const icon = element('span', '', '↕');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  });
  let active;
  function sort(column, direction) {
    active = direction ? { key, column, direction } : undefined;
    table.planWidgetSort = active;
    headers.forEach((header, index) => {
      if (active && index === column) header.setAttribute('aria-sort', direction);
      else header.removeAttribute('aria-sort');
      indicators[index].textContent = !active || index !== column ? '↕' : direction === 'ascending' ? '↑' : '↓';
    });
    const ordered = records.slice();
    if (active) {
      const values = records.map(record => record.cells[column]).filter(Boolean);
      const decimal = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
      const numeric = values.every(value => decimal.test(value) && Number.isFinite(Number(value)));
      tableCollator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
      ordered.sort((left, right) => {
        const a = left.cells[column], b = right.cells[column];
        if (!a || !b) return Number(!a) - Number(!b);
        const order = numeric ? Number(a) - Number(b) : tableCollator.compare(a, b);
        return direction === 'ascending' ? order : -order;
      });
    }
    body.append(...ordered.map(record => record.row));
  }
  headers.forEach((header, column) => {
    const control = button('', () => {
      const direction = active?.column === column ? active.direction : null;
      sort(column, direction === 'ascending' ? 'descending' : direction === 'descending' ? null : 'ascending');
    });
    control.classList.add('plan-widget-sort');
    control.append(...header.childNodes, indicators[column]);
    header.append(control);
  });
  if (previous?.key === key && headers[previous.column]
    && ['ascending', 'descending'].includes(previous.direction)) sort(previous.column, previous.direction);
}

function sortableTables(root) {
  return [...root.querySelectorAll('table[data-sortable="true"]')];
}

export function capturePlanTableFocus(reader) {
  const active = document.activeElement;
  if (!active || !reader.contains(active)) return null;
  if (active.dataset.canvasFilter) {
    const category = active.dataset.canvasFilter;
    return () => [...reader.querySelectorAll('.plan-widget-filters button')].find(control => control.dataset.canvasFilter === category)
      ?.focus({ preventScroll: true });
  }
  if (active.matches('.plan-trend-period')) {
    const key = active.closest('.plan-widget-trend').dataset.planWidgetKey;
    return () => [...reader.querySelectorAll('.plan-widget-trend')].find(widget => widget.dataset.planWidgetKey === key)
      ?.querySelector('.plan-trend-period')?.focus({ preventScroll: true });
  }
  if (!active.matches('.plan-widget-sort')) return null;
  const widget = active.closest('[data-plan-widget-key]');
  const table = active.closest('table');
  const column = active.closest('th').cellIndex;
  const position = sortableTables(widget).indexOf(table);
  return () => {
    const replacement = [...reader.querySelectorAll('[data-plan-widget-key]')].find(node =>
      node.dataset.planWidgetKey === widget.dataset.planWidgetKey);
    const candidate = replacement && sortableTables(replacement)[position];
    if (candidate?.planWidgetSortKey === table.planWidgetSortKey) {
      candidate.tHead.rows[0].cells[column]?.querySelector('.plan-widget-sort')?.focus({ preventScroll: true });
    }
  };
}

function htmlWidget(spec, state) {
  const section = element('section', 'plan-widget plan-widget-html');
  section.append(element('h4', '', spec.title));
  const content = element('div', 'plan-widget-html-content');
  let count = 0;
  function rebuild(source, depth) {
    if (++count > 500 || depth > 12) throw new Error('HTML exceeds 500 nodes or 12 nesting levels.');
    if (source.nodeType === 3) return document.createTextNode(source.textContent);
    const tag = source.localName;
    if (source.nodeType !== 1 || source.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !HTML_TAGS.has(tag)) {
      throw new Error('Use supported text, lists, tables, details and progress elements only.');
    }
    const target = document.createElement(tag);
    for (const { name, value } of source.attributes) {
      if (!(HTML_ATTRIBUTES[tag] ?? []).includes(name)) throw new Error(`The ${name} attribute is unsupported.`);
      if (name === 'data-sortable' && value !== 'true') throw new Error('Set data-sortable to true.');
      if (name === 'open' && value !== '' && value.toLowerCase() !== 'open') throw new Error('Use open without a value.');
      if (['colspan', 'rowspan'].includes(name) && (!/^[1-9]\d?$/.test(value) || Number(value) > 50)) {
        throw new Error('Table spans must be between 1 and 50.');
      }
      if (name === 'scope' && !['row', 'col', 'rowgroup', 'colgroup'].includes(value)) throw new Error('Use a valid table header scope.');
      if (name === 'aria-label' && !isText(value)) throw new Error('Progress labels must contain bounded text.');
      target.setAttribute(name, value);
    }
    if (tag === 'progress') {
      const value = source.getAttribute('value');
      const max = source.getAttribute('max') ?? '1';
      const number = input => typeof input === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input);
      if (!number(value) || !number(max) || Number(max) <= 0 || Number(max) > 1e9 || Number(value) > Number(max)) {
        throw new Error('Progress needs a nonnegative value and a positive maximum (up to 1000000000).');
      }
      if (!target.hasAttribute('aria-label')) target.setAttribute('aria-label', `${spec.title}: ${value} of ${max}`);
    }
    for (const child of source.childNodes) target.append(rebuild(child, depth + 1));
    if (tag === 'table') {
      const scroll = element('div', 'markdown-table-scroll');
      scroll.tabIndex = 0;
      scroll.setAttribute('role', 'region');
      scroll.setAttribute('aria-label', target.caption?.textContent.trim() || spec.title);
      scroll.append(target);
      return scroll;
    }
    return target;
  }
  try {
    // Parse in an inert template; only fresh allowlisted nodes enter the live document.
    const template = document.createElement('template');
    template.innerHTML = spec.html;
    for (const node of template.content.childNodes) content.append(rebuild(node, 1));
    if (!content.childNodes.length) throw new Error('HTML must contain visible content.');
    sortableTables(content).forEach((table, index) => enableTableSorting(table, state?.tableSorts?.[index]));
    section.append(content);
  } catch (error) {
    const notice = element('p', 'meta', `HTML preview unavailable. ${error.message} Edit the widget or open Document to view its source.`);
    notice.dataset.testid = 'html-widget-unavailable';
    section.append(notice);
  }
  return section;
}

function checklist(title, items, onEditTask) {
  const section = element('details', 'plan-widget plan-widget-checklist');
  const heading = element('summary', 'plan-widget-heading');
  const marked = items.filter(item => item.checked).length;
  const progress = element('progress', 'plan-checklist-progress');
  progress.max = items.length;
  progress.value = marked;
  progress.setAttribute('aria-hidden', 'true');
  if (marked === items.length) progress.classList.add('is-complete');
  const count = element('span', 'meta', `${marked} of ${items.length} marked`);
  const summary = element('span', 'plan-checklist-summary');
  summary.append(element('strong', '', title), progress, count);
  heading.append(summary);
  const rows = element('ul', 'plan-widget-rows');
  for (const item of items.slice(0, MAX_ROWS)) {
    const row = element('li', 'plan-widget-row');
    const status = element('span', 'plan-widget-mark', item.checked ? '✓' : '○');
    status.dataset.marked = String(item.checked);
    status.setAttribute('aria-label', item.checked ? 'Marked in source' : 'Unmarked in source');
    row.append(status, element('span', '', item.text));
    if (onEditTask && Number.isInteger(item.line) && item.line >= 0) {
      const edit = button('Edit', () => onEditTask(item));
      edit.dataset.action = 'edit-plan-task';
      edit.setAttribute('aria-label', `Edit checklist item: ${item.text}`);
      row.append(edit);
    }
    rows.append(row);
  }
  section.append(heading, rows);
  if (items.length > MAX_ROWS) section.append(element('p', 'meta', 'Open Document to see the remaining items.'));
  return section;
}

function table(spec, state) {
  const { title, columns: headers, rows } = spec;
  const scales = comparisonScales(spec);
  const section = element('details', 'plan-widget plan-widget-comparison');
  const scroll = element('div', 'markdown-table-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', title);
  const grid = element('table');
  const header = element('tr');
  for (const label of headers) {
    const cell = element('th', '', label);
    cell.scope = 'col';
    header.append(cell);
  }
  const head = element('thead');
  const body = element('tbody');
  head.append(header);
  for (const values of rows) {
    const row = element('tr');
    for (const [index, value] of values.entries()) {
      const cell = element('td', '', value);
      if (scales[index]) {
        const bar = element('progress', 'plan-comparison-bar plan-checklist-progress');
        bar.max = scales[index];
        bar.value = Number(value);
        bar.setAttribute('aria-hidden', 'true');
        cell.append(bar);
      }
      row.append(cell);
    }
    body.append(row);
  }
  grid.append(head, body);
  grid.setAttribute('data-sortable', 'true');
  enableTableSorting(grid, state?.tableSorts?.[0]);
  scroll.append(grid);
  section.append(element('summary', 'plan-widget-heading', title), scroll);
  return section;
}

function milestones(title, items) {
  const section = element('details', 'plan-widget plan-widget-timeline');
  const rows = element('ol', 'plan-widget-rows');
  for (const [index, item] of items.entries()) {
    const row = element('li', 'plan-widget-row plan-widget-milestone');
    const position = element('span', 'plan-timeline-index meta', String(index + 1));
    position.setAttribute('aria-hidden', 'true');
    row.append(position, element('strong', '', item.text));
    if (item.date) {
      const date = element('time', 'meta', item.date);
      date.dateTime = item.date;
      row.append(date);
    }
    rows.append(row);
  }
  section.append(element('summary', 'plan-widget-heading', title), rows);
  return section;
}

function widgetDefinition(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function decisionWidget(spec) {
  const section = element('section', 'plan-widget plan-widget-choice');
  section.append(element('h4', '', spec.title));
  const choices = element('ul', 'plan-widget-choices');
  for (const [index, choice] of spec.choices.entries()) {
    const card = element('li', 'plan-widget-choice-option');
    const selected = spec.selected === index;
    if (selected) {
      card.dataset.selected = 'true';
      card.append(element('span', 'meta', 'Plan choice'));
    }
    card.append(element('strong', '', choice.label));
    if (choice.tradeoff) card.append(element('p', 'meta', choice.tradeoff));
    choices.append(card);
  }
  section.append(choices);
  if (spec.rationale) {
    const rationale = element('details', 'plan-widget-choice-rationale');
    rationale.append(element('summary', '', 'Rationale'), element('p', '', spec.rationale));
    section.append(rationale);
  }
  return section;
}

function evidenceWidget(spec, artifacts, onOpenEvidence) {
  const section = element('section', 'plan-widget plan-widget-evidence');
  const rows = element('ul', 'plan-widget-rows');
  for (const { label, artifact_id: artifactId } of spec.items) {
    const artifact = artifacts.find(entry => entry.id === artifactId);
    const row = element('li', 'plan-widget-row');
    const identity = element('div', 'plan-evidence-identity');
    identity.append(element('strong', '', label),
      element('span', 'meta', `${artifact ? 'Registered' : 'Unavailable in this plan'} · ${artifactId}`));
    row.append(identity);
    if (artifact && onOpenEvidence) {
      const inspect = button('Inspect evidence', () => onOpenEvidence(artifact.path));
      inspect.setAttribute('aria-label', `Inspect evidence: ${label} · ${artifactId}`);
      row.append(inspect);
    }
    rows.append(row);
  }
  section.append(element('h4', '', spec.title), rows);
  return section;
}

function metricsWidget(spec) {
  const section = element('section', 'plan-widget plan-widget-metrics');
  const grid = element('dl', 'plan-metric-grid');
  for (const item of spec.items) {
    const metric = element('div', 'plan-metric');
    const value = element('dd', 'plan-metric-value', String(item.value));
    if (item.unit) value.append(element('span', 'plan-metric-unit', item.unit));
    metric.append(element('dt', 'meta', item.label), value);
    if (item.context) metric.append(element('dd', 'meta plan-metric-context', item.context));
    grid.append(metric);
  }
  section.append(element('h4', '', spec.title), grid);
  return section;
}

function trendWidget(spec, state) {
  const section = element('section', 'plan-widget plan-widget-trend');
  section.append(element('h4', '', spec.title));
  const legend = element('ul', 'plan-trend-legend');
  const readouts = [];
  for (const [index, series] of spec.series.entries()) {
    const entry = element('li');
    const key = element('span', 'plan-trend-key');
    key.dataset.series = String(index);
    key.setAttribute('aria-hidden', 'true');
    const value = element('strong', 'plan-trend-value');
    readouts.push(value);
    entry.append(key, element('span', '', series.label), value);
    legend.append(entry);
  }
  const period = element('select', 'plan-trend-period');
  period.setAttribute('aria-label', `${spec.title}: period`);
  for (const label of spec.labels) {
    const option = element('option', '', label);
    option.value = label;
    period.append(option);
  }
  const controls = element('div', 'plan-trend-controls');
  controls.append(period, legend);
  const values = spec.series.flatMap(series => series.values);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const figure = element('div', 'plan-trend-figure');
  // The chart is a visual summary; the adjacent table exposes every exact value.
  figure.setAttribute('aria-hidden', 'true');
  const top = element('div', 'plan-trend-axis meta', `${max} ${spec.unit}`);
  const bottom = element('div', 'plan-trend-axis meta', `${min} ${spec.unit}`);
  const plot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  plot.setAttribute('viewBox', '0 0 320 112');
  plot.setAttribute('preserveAspectRatio', 'none');
  for (const y of [4, 56, 108]) {
    const guide = document.createElementNS(plot.namespaceURI, 'line');
    for (const [name, value] of Object.entries({ x1: 4, x2: 316, y1: y, y2: y })) guide.setAttribute(name, String(value));
    guide.setAttribute('class', 'plan-trend-guide');
    plot.append(guide);
  }
  for (const [index, series] of spec.series.entries()) {
    const line = document.createElementNS(plot.namespaceURI, 'polyline');
    const points = series.values.map((value, column) => {
      const x = 4 + 312 * column / (spec.labels.length - 1);
      const y = max === min ? 56 : 108 - 104 * (value - min) / (max - min);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    });
    line.setAttribute('points', points.join(' '));
    line.setAttribute('class', 'plan-trend-line');
    line.setAttribute('data-series', String(index));
    plot.append(line);
  }
  const cursor = document.createElementNS(plot.namespaceURI, 'line');
  cursor.setAttribute('class', 'plan-trend-cursor');
  cursor.setAttribute('y1', '4');
  cursor.setAttribute('y2', '108');
  plot.append(cursor);
  const dots = spec.series.map((series, index) => {
    const dot = document.createElementNS(plot.namespaceURI, 'circle');
    dot.setAttribute('class', 'plan-trend-dot');
    dot.setAttribute('data-series', String(index));
    dot.setAttribute('r', '3');
    plot.append(dot);
    return dot;
  });
  function showPeriod(index) {
    const x = 4 + 312 * index / (spec.labels.length - 1);
    cursor.setAttribute('x1', String(x));
    cursor.setAttribute('x2', String(x));
    for (const [seriesIndex, series] of spec.series.entries()) {
      const value = series.values[index];
      readouts[seriesIndex].textContent = `${value} ${spec.unit}`;
      dots[seriesIndex].setAttribute('cx', String(x));
      dots[seriesIndex].setAttribute('cy', String(max === min ? 56 : 108 - 104 * (value - min) / (max - min)));
    }
  }
  period.value = spec.labels.includes(state?.trendPeriod) ? state.trendPeriod : spec.labels.at(-1);
  showPeriod(spec.labels.indexOf(period.value));
  period.addEventListener('change', () => showPeriod(spec.labels.indexOf(period.value)));
  plot.addEventListener('click', event => {
    const bounds = plot.getBoundingClientRect();
    if (!bounds.width) return;
    const position = ((event.clientX - bounds.left) / bounds.width * 320 - 4) / 312;
    const index = Math.max(0, Math.min(spec.labels.length - 1, Math.round(position * (spec.labels.length - 1))));
    period.value = spec.labels[index];
    period.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const periods = element('div', 'plan-trend-periods meta');
  periods.append(element('span', '', spec.labels[0]), element('span', '', spec.labels.at(-1)));
  figure.append(top, plot, bottom, periods);
  const data = element('details', 'plan-trend-data');
  data.open = state?.dataOpen ?? false;
  const scroll = element('div', 'markdown-table-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', `${spec.title} underlying data`);
  const grid = element('table');
  grid.append(element('caption', '', `Values in ${spec.unit}`));
  const head = element('thead');
  const header = element('tr');
  for (const label of ['Period', ...spec.series.map(series => series.label)]) {
    const cell = element('th', '', label); cell.scope = 'col'; header.append(cell);
  }
  head.append(header);
  const body = element('tbody');
  for (const [index, label] of spec.labels.entries()) {
    const row = element('tr');
    const cell = element('th', '', label); cell.scope = 'row'; row.append(cell);
    for (const series of spec.series) row.append(element('td', '', String(series.values[index])));
    body.append(row);
  }
  grid.append(head, body); scroll.append(grid);
  data.append(element('summary', '', 'View data'), scroll);
  section.append(controls, figure, data);
  return section;
}

function customWidget(spec, state, { editBoardStatus, artifacts, onOpenEvidence }) {
  if (spec.type === 'html' && Object.keys(spec).every(key => ['type', 'title', 'html'].includes(key))
    && typeof spec.html === 'string' && spec.html.trim() && spec.html.length <= 16000 && !spec.html.includes('\0')) {
    return htmlWidget(spec, state);
  }
  try {
    const visualization = createVisualization(spec);
    switch (visualization.type) {
      case 'workflow': return createWorkflow(visualization);
      case 'metrics': return metricsWidget(visualization);
      case 'trend': return trendWidget(visualization, state);
      case 'board': return createWorkBoard(visualization.title, visualization.items, editBoardStatus, state);
      case 'evidence': return evidenceWidget(visualization, artifacts, onOpenEvidence);
      case 'note': {
        const note = element('section', 'plan-widget plan-widget-note');
        note.append(element('h4', '', visualization.title), element('p', '', visualization.text));
        return note;
      }
      case 'checklist': return checklist(visualization.title, visualization.items);
      case 'table': return table(visualization, state);
      case 'milestones': return milestones(visualization.title, visualization.items);
      case 'decision': return decisionWidget(visualization);
      default: return null;
    }
  } catch (error) {
    if (error instanceof VisualizationError) return null;
    throw error;
  }
}

export function parsePlanWidgetBlocks(markdown) {
  const source = markdown ?? '';
  return /\||\[[ xX]\]|plan-widget/i.test(source) ? parseMarkdown(source).blocks : [];
}

const supportsTable = block => block.headers.length > 0 && block.headers.length <= 8;

export function hasPlanWidgets(blocks) {
  return blocks.some(block => (block.kind === 'list' && block.items.some(item => item.task !== null))
    || (block.kind === 'table' && supportsTable(block))
    || (block.kind === 'code' && block.language === 'plan-widget'));
}

function markdownTable(title, block, onOpenDocument) {
  const section = element('details', 'plan-widget');
  const shown = block.rows.slice(0, TABLE_PREVIEW_ROWS);
  section.append(element('summary', 'plan-widget-heading', title),
    renderMarkdownTable({ ...block, rows: shown }, title));
  if (shown.length < block.rows.length) {
    const footer = element('div', 'plan-widget-footer');
    footer.append(element('p', 'meta', `Showing ${shown.length} of ${block.rows.length} rows.`));
    if (onOpenDocument) {
      const open = element('button', '', 'Open full document');
      open.type = 'button';
      open.addEventListener('click', onOpenDocument);
      footer.append(open);
    }
    section.append(footer);
  }
  return section;
}

export function readPlanWidgetState(root) {
  const state = new Map([...root.children].filter(widget => widget.dataset.planWidgetKey).map(widget => [
    widget.dataset.planWidgetKey, { open: widget.open, boardMode: widget.dataset.boardMode || undefined,
      boardQuery: widget.classList.contains('plan-work-board') ? widget.dataset.boardQuery : undefined,
      boardStatus: widget.classList.contains('plan-work-board') ? widget.dataset.boardStatus : undefined,
      dataOpen: widget.querySelector('.plan-trend-data')?.open,
      trendPeriod: widget.querySelector('.plan-trend-period')?.value,
      tableSorts: sortableTables(widget).length ? sortableTables(widget).map(table => table.planWidgetSort) : undefined,
      disclosures: widget.classList.contains('plan-widget-html') ? htmlDisclosures(widget).map(disclosure => ({
        label: disclosure.firstElementChild?.textContent, open: disclosure.open,
      })) : undefined },
  ]));
  if (root.dataset.canvasFilter) state.set(CANVAS_FILTER_KEY, { canvasFilter: root.dataset.canvasFilter });
  return state;
}

function htmlDisclosures(widget) {
  return Array.from(widget.querySelectorAll('.plan-widget-html-content details'));
}

export function createPlanWidgets(parsedBlocks, { onOpenDocument, onEditTask, onEditWidget, widgetState,
  artifacts = [], onOpenEvidence, heading = 'Work breakdown' } = {}) {
  const root = element('section', 'plan-widgets');
  const title = heading ? element('h3', '', heading) : null;
  if (!title) root.setAttribute('aria-label', 'Plan visualizations');
  const groups = new Map();
  const occurrences = new Map();
  const blocks = [];
  let section = null;
  let invalid = 0;
  function keyFor(kind, title) {
    const identity = JSON.stringify([section?.text ?? '', kind, title]);
    const occurrence = (occurrences.get(identity) ?? 0) + 1;
    occurrences.set(identity, occurrence);
    return `${identity}:${occurrence}`;
  }
  for (const block of parsedBlocks) {
    if (block.kind === 'heading') {
      section = block;
    } else if (block.kind === 'list') {
      const items = block.items.filter(item => item.task !== null);
      if (!items.length) continue;
      if (!groups.has(section)) {
        const title = section?.text ?? 'Checklist';
        const group = { title, items: [], key: keyFor('markdown-checklist', title) };
        groups.set(section, group);
        blocks.push(group);
      }
      for (const item of items) groups.get(section).items.push({ text: item.text, checked: item.task, line: item.line });
    } else if (block.kind === 'code' && block.language === 'plan-widget') {
      if (blocks.length >= MAX_BLOCKS) continue;
      const spec = widgetDefinition(block.text);
      if (typeof spec?.type !== 'string' || !isText(spec.title)) {
        invalid += 1;
        continue;
      }
      const key = keyFor(spec.type, spec.title);
      const editBoardStatus = onEditWidget && block.closed
        ? boardItemIndex => onEditWidget({ ...block, boardItemIndex }) : undefined;
      const widget = customWidget(spec, widgetState?.get(key), { editBoardStatus, artifacts, onOpenEvidence });
      if (widget) {
        if (onEditWidget && block.closed) {
          const footer = element('div', 'plan-widget-footer');
          const edit = button('Edit widget', () => onEditWidget(block));
          edit.dataset.action = 'edit-plan-widget';
          edit.setAttribute('aria-label', `Edit widget: ${spec.title}`);
          footer.append(edit);
          const heading = widget.firstElementChild;
          if (widget.tagName !== 'DETAILS' && heading?.tagName === 'H4') {
            const header = element('header', 'plan-widget-header');
            widget.prepend(header);
            header.append(heading, footer);
          } else widget.append(footer);
        }
        const compactVisual = (widget.classList.contains('plan-widget-comparison') && spec.rows?.length <= 6 && spec.columns?.length <= 4)
          || (widget.classList.contains('plan-widget-timeline') && spec.items?.length <= 5);
        blocks.push({ widget, key, compactVisual, compactTile: compactWidget(spec), title: spec.title });
      }
      else if (blocks.length < MAX_BLOCKS) invalid += 1;
    } else if (block.kind === 'table') {
      if (blocks.length < MAX_BLOCKS && supportsTable(block)) {
        const title = section?.level > 1 ? section.text : 'Table';
        blocks.push({ widget: markdownTable(title, block, onOpenDocument), key: keyFor('markdown-table', title), title });
      } else invalid += 1;
    }
  }
  if (title) root.append(title);
  let compactPreviews = 0;
  const widgets = blocks.slice(0, MAX_BLOCKS).map(entry => {
    const widget = entry.widget ?? checklist(entry.title, entry.items, onEditTask);
    widget.dataset.planWidgetKey = entry.key;
    if (entry.compactTile || (!entry.widget && entry.items?.length <= 6)) widget.dataset.compactTile = 'true';
    const state = widgetState?.get(entry.key);
    if (widget.tagName === 'DETAILS') {
      if (state) widget.open = state.open;
      else if (entry.compactVisual && compactPreviews < 2) {
        widget.open = true;
        compactPreviews += 1;
      }
    } else if (state?.disclosures && widget.classList.contains('plan-widget-html')) {
      const disclosures = htmlDisclosures(widget);
      if (disclosures.length === state.disclosures.length
        && disclosures.every((node, index) => node.firstElementChild?.textContent === state.disclosures[index].label)) {
        disclosures.forEach((node, index) => { node.open = state.disclosures[index].open; });
      }
    }
    return widget;
  });
  function pairVisibleWidgets() {
    for (const widget of widgets) widget.removeAttribute('data-paired');
    const visible = widgets.filter(widget => !widget.hidden);
    for (let index = 0; index < visible.length - 1; index += 1) {
      const first = visible[index], second = visible[index + 1];
      if (first.dataset.compactTile === 'true' && second.dataset.compactTile === 'true') {
        first.dataset.paired = 'true'; second.dataset.paired = 'true'; index += 1;
      }
    }
  }
  pairVisibleWidgets();
  const first = widgets.find(widget => widget.tagName === 'DETAILS');
  if (first && !widgetState?.has(first.dataset.planWidgetKey)) first.open = true;
  if (widgets.length >= 4) {
    const navigation = element('div', 'plan-widget-navigation');
    const categories = widgets.map(widgetCategory);
    const filters = element('div', 'plan-widget-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filter canvas widgets');
    const available = CANVAS_FILTERS.filter(category => category === 'all' || categories.includes(category));
    const controls = new Map();
    function showCategory(category) {
      root.dataset.canvasFilter = category;
      widgets.forEach((widget, index) => { widget.hidden = category !== 'all' && categories[index] !== category; });
      pairVisibleWidgets();
      for (const [key, control] of controls) control.setAttribute('aria-pressed', String(key === category));
    }
    if (available.length > 2) {
      const labels = { all: 'All', insights: 'Insights', work: 'Work', context: 'Context' };
      for (const category of available) {
        const count = category === 'all' ? widgets.length : categories.filter(value => value === category).length;
        const control = button(`${labels[category]} · ${count}`, () => showCategory(category));
        control.dataset.canvasFilter = category;
        controls.set(category, control);
        filters.append(control);
      }
      const saved = widgetState?.get(CANVAS_FILTER_KEY)?.canvasFilter;
      showCategory(available.includes(saved) ? saved : 'all');
      navigation.append(filters);
    }
    const jump = element('select', 'plan-widget-jump');
    jump.setAttribute('aria-label', 'Jump to widget');
    const placeholder = element('option', '', 'Jump to widget…');
    placeholder.value = '';
    jump.append(placeholder);
    widgets.forEach((widget, index) => {
      const option = element('option', '', blocks[index].title ?? `Widget ${index + 1}`);
      option.value = String(index);
      jump.append(option);
    });
    jump.value = '';
    jump.addEventListener('change', () => {
      if (!jump.value) return;
      const widget = widgets[Number(jump.value)];
      if (!widget) return;
      if (widget.hidden) showCategory('all');
      if (widget.tagName === 'DETAILS') widget.open = true;
      const heading = widget.querySelector('h4, summary') ?? widget;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView?.({ block: 'start' });
      jump.value = '';
    });
    navigation.append(jump);
    root.append(navigation);
  }
  root.append(...widgets);
  if (!widgets.length || invalid || blocks.length > MAX_BLOCKS) {
    const message = !widgets.length && !invalid ? 'This plan has no structured work blocks yet.'
      : 'Some blocks are unavailable in this view. Open Document to see the original.';
    const footer = element('div', 'plan-widget-footer');
    footer.append(element('p', 'meta', message));
    if (onOpenDocument) {
      const button = element('button', '', 'Open document');
      button.type = 'button';
      button.addEventListener('click', onOpenDocument);
      footer.append(button);
    }
    root.append(footer);
  }
  return root;
}
