/** Pure SDK for generating editable plan widgets in Node or the dashboard. */
import { parseMarkdown } from './markdown.mjs';
import { WORK_STATUSES } from './work-board.mjs';
import { stagesFor } from './workflow.mjs';

const types = new Map([
  ['timeline', 'milestones'], ['comparison', 'table'], ['progress', 'checklist'],
  ['milestones', 'milestones'], ['table', 'table'], ['checklist', 'checklist'], ['decision', 'decision'],
  ['metrics', 'metrics'], ['trend', 'trend'], ['board', 'board'], ['evidence', 'evidence'], ['note', 'note'], ['workflow', 'workflow'],
]);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(value);
const keys = (record, fields) => record !== null && typeof record === 'object' && !Array.isArray(record)
  && Object.keys(record).every(key => fields.includes(key));
const cell = value => typeof value === 'string' && value.length <= 2000 && !value.includes('\0');
const text = value => cell(value) && value.trim().length > 0;
const tableCell = value => cell(value) || (typeof value === 'number' && Number.isFinite(value));
const list = (values, min, max) => Array.isArray(values) && values.length >= min && values.length <= max
  && Object.keys(values).length === values.length;

const measure = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e15;

function date(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

export class VisualizationError extends TypeError {}

function validate(spec) {
  if (!text(spec.title)) throw new VisualizationError('Provide a title of 1–2,000 characters.');
  switch (spec.type) {
    case 'workflow':
      if (keys(spec, ['type', 'title', 'steps']) && list(spec.steps, 1, 12) && stagesFor(spec.steps)) return;
      throw new VisualizationError('Use 1–12 unique workflow steps with valid prerequisites and no cycles.');
    case 'note':
      if (keys(spec, ['type', 'title', 'text']) && text(spec.text)) return;
      throw new VisualizationError('Provide note text of 1–2,000 characters.');
    case 'evidence':
      if (keys(spec, ['type', 'title', 'items']) && list(spec.items, 1, 12)
        && spec.items.every(item => keys(item, ['label', 'artifact_id']) && text(item.label) && id(item.artifact_id))) return;
      throw new VisualizationError('Use 1–12 labeled evidence items with registered artifact IDs.');
    case 'board':
      if (keys(spec, ['type', 'title', 'items']) && list(spec.items, 1, 50)
        && spec.items.every(item => keys(item, ['text', 'status', 'owner']) && text(item.text)
          && WORK_STATUSES.some(status => status.value === item.status)
          && (item.owner === undefined || text(item.owner)))) return;
      throw new VisualizationError('Use 1–50 board items with text, declared status and an optional owner.');
    case 'milestones':
      if (keys(spec, ['type', 'title', 'items']) && list(spec.items, 1, 50)
        && spec.items.every(item => keys(item, ['text', 'date']) && text(item.text)
          && (item.date === undefined || date(item.date)))) return;
      throw new VisualizationError('Use 1–50 milestones with text and optional YYYY-MM-DD dates.');
    case 'checklist':
      if (keys(spec, ['type', 'title', 'items']) && list(spec.items, 1, 50)
        && spec.items.every(item => keys(item, ['text', 'checked']) && text(item.text)
          && typeof item.checked === 'boolean')) return;
      throw new VisualizationError('Use 1–50 tasks with text and a boolean checked field.');
    case 'metrics':
      if (keys(spec, ['type', 'title', 'items']) && list(spec.items, 1, 6)
        && spec.items.every(item => keys(item, ['label', 'value', 'unit', 'context'])
          && text(item.label) && measure(item.value) && (item.unit === undefined || text(item.unit))
          && (item.context === undefined || text(item.context)))) return;
      throw new VisualizationError('Use 1–6 labeled finite metrics (absolute value up to 10^15), with optional units and context.');
    case 'trend':
      if (keys(spec, ['type', 'title', 'unit', 'labels', 'series']) && text(spec.unit)
        && list(spec.labels, 2, 24) && spec.labels.every(text) && new Set(spec.labels).size === spec.labels.length
        && list(spec.series, 1, 4) && spec.series.every(series => keys(series, ['label', 'values'])
          && text(series.label) && list(series.values, spec.labels.length, spec.labels.length)
          && series.values.every(measure)) && new Set(spec.series.map(series => series.label)).size === spec.series.length) return;
      throw new VisualizationError('Use 2–24 unique period labels, one shared unit, and 1–4 uniquely labeled series with matching finite values (absolute value up to 10^15).');
    case 'table':
      if (keys(spec, ['type', 'title', 'columns', 'rows']) && list(spec.columns, 1, 8)
        && spec.columns.every(text) && list(spec.rows, 0, 50)
        && spec.rows.every(row => list(row, spec.columns.length, spec.columns.length) && row.every(tableCell))) return;
      throw new VisualizationError('Use 1–8 column names and up to 50 rows of matching text or finite numeric cells.');
    case 'decision':
      if (keys(spec, ['type', 'title', 'choices', 'selected', 'rationale']) && list(spec.choices, 2, 6)
        && spec.choices.every(choice => keys(choice, ['label', 'tradeoff']) && text(choice.label)
          && (choice.tradeoff === undefined || text(choice.tradeoff)))
        && (spec.selected === undefined || (Number.isInteger(spec.selected) && spec.selected >= 0
          && spec.selected < spec.choices.length)) && (spec.rationale === undefined || text(spec.rationale))) return;
      throw new VisualizationError('Use 2–6 labeled choices, an optional zero-based selection and optional rationale.');
    default:
      throw new VisualizationError('Unsupported visualization type.');
  }
}

/** Accept declarative input only. The wire format remains the project source-edit schema. */
export function createVisualization(input) {
  const spec = { ...input, type: types.get(input?.type) };
  validate(spec);
  if (spec.type === 'table') spec.rows = spec.rows.map(row => row.map(value => String(value)));
  const json = JSON.stringify(spec);
  if (json.length > 65536) throw new VisualizationError('The widget exceeds the 65,536-character source edit limit.');
  return JSON.parse(json);
}

export function visualizationFence(input) {
  return ['```plan-widget', JSON.stringify(createVisualization(input)), '```'].join('\n');
}

function namedLine(source, title) {
  if (typeof source !== 'string') throw new VisualizationError('Provide the current Markdown source.');
  const matches = parseMarkdown(source).blocks.filter(block => {
    if (block.kind !== 'code' || block.language !== 'plan-widget' || !block.closed) return false;
    try { return JSON.parse(block.text)?.title === title; }
    catch (error) {
      if (error instanceof SyntaxError) return false;
      throw error;
    }
  });
  if (matches.length !== 1) throw new VisualizationError('Expected exactly one closed widget with this title.');
  return matches[0].line;
}

/** Return one operation for source.edit.preview. The caller supplies revision, hash and authority. */
export function visualizationEdit(input, { anchor_id = 'document', line, source } = {}) {
  const spec = createVisualization(input);
  if (!id(anchor_id)) {
    throw new VisualizationError('Provide a valid source anchor ID.');
  }
  if (source !== undefined && line !== undefined) throw new VisualizationError('Choose a source or a line for replacement.');
  const target = source === undefined ? line : namedLine(source, spec.title);
  const text = JSON.stringify(spec);
  if (target === undefined) return { kind: 'insert_plan_widget', anchor_id, text };
  if (!Number.isSafeInteger(target) || target < 0) throw new VisualizationError('Provide a zero-based line number.');
  return { kind: 'set_plan_widget', anchor_id, line: target, text };
}

/** Scale each nonnegative decimal measure independently. Keep identifiers and mixed columns as text. */
export function comparisonScales({ columns, rows }) {
  return columns.map((_, index) => {
    if (!index || rows.length < 2) return null;
    const values = rows.map(row => row[index]);
    if (!values.every(value => /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)))) return null;
    const max = Math.max(...values);
    return max > Math.min(...values) ? max : null;
  });
}
