import { button, element, formField } from './components.mjs';
import { createVisualization, VisualizationError } from './visualization-sdk.mjs';
import { WORK_STATUSES } from './work-board.mjs';
import { fitsWorkflowForm, renderWorkflowForm } from './workflow.mjs';

const objectWithKeys = (value, keys) => value !== null && typeof value === 'object'
  && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
const text = value => typeof value === 'string';

// This checks representability only. The source-edit route owns validation.
function formDefinition(raw) {
  let spec;
  try { spec = JSON.parse(raw); } catch { return null; }
  if (['timeline', 'comparison', 'progress', 'metrics', 'trend'].includes(spec?.type)) {
    try { return createVisualization(spec); }
    catch (error) {
      if (error instanceof VisualizationError) return null;
      throw error;
    }
  }
  const keys = { note: ['text'], html: ['html'], table: ['columns', 'rows'], checklist: ['items'], milestones: ['items'], board: ['items'],
    decision: ['choices', 'selected', 'rationale'], workflow: ['steps'], evidence: ['items'] };
  if (!spec || typeof spec.type !== 'string' || !Object.hasOwn(keys, spec.type) || !objectWithKeys(spec, ['type', 'title', ...keys[spec.type]])
    || !text(spec.title)) return null;
  if (spec.type === 'note') return text(spec.text) ? spec : null;
  if (spec.type === 'workflow') return fitsWorkflowForm(spec.steps) ? spec : null;
  if (spec.type === 'html') return text(spec.html) ? spec : null;
  if (spec.type === 'decision') return Array.isArray(spec.choices) && spec.choices.length >= 2 && spec.choices.length <= 6
    && spec.choices.every(choice => objectWithKeys(choice, ['label', 'tradeoff'])
      && text(choice.label) && (choice.tradeoff === undefined || text(choice.tradeoff)))
    && (spec.selected === undefined || (Number.isInteger(spec.selected) && spec.selected >= 0 && spec.selected < spec.choices.length))
    && (spec.rationale === undefined || text(spec.rationale)) ? spec : null;
  if (spec.type === 'table') return Array.isArray(spec.columns) && spec.columns.length > 0
    && spec.columns.length <= 8 && spec.columns.every(text) && Array.isArray(spec.rows)
    && spec.rows.length <= 50 && spec.rows.every(row => Array.isArray(row)
      && row.length === spec.columns.length && row.every(text)) ? spec : null;
  if (!Array.isArray(spec.items) || spec.items.length > 50) return null;
  if (spec.type === 'evidence') return spec.items.length > 0 && spec.items.length <= 12
    && spec.items.every(item => objectWithKeys(item, ['label', 'artifact_id'])
      && text(item.label) && text(item.artifact_id)) ? spec : null;
  if (spec.type === 'board') return spec.items.every(item => objectWithKeys(item, ['text', 'status', 'owner'])
    && text(item.text) && WORK_STATUSES.some(status => status.value === item.status)
    && (item.owner === undefined || text(item.owner))) ? spec : null;
  return spec.items.every(item => spec.type === 'checklist'
    ? objectWithKeys(item, ['text', 'checked']) && text(item.text) && typeof item.checked === 'boolean'
    : objectWithKeys(item, ['text', 'date']) && text(item.text)
      && (item.date === undefined || text(item.date))) ? spec : null;
}

export function createWidgetForm({ input, jsonField, onChange, getArtifacts = () => [] }) {
  const root = element('div', 'widget-composer stack');
  const fields = element('div', 'widget-form stack');
  const notice = element('p', 'meta');
  notice.dataset.testid = 'widget-form-notice';
  notice.setAttribute('role', 'status');
  let spec = null;
  let jsonMode = false;
  const toggle = button('Advanced JSON', () => {
    if (jsonMode) {
      spec = formDefinition(input.value);
      if (!spec) { sync(); return; }
      jsonMode = false;
      render(); sync(); focus();
    } else {
      jsonMode = true; sync(); input.focus();
    }
  });
  toggle.dataset.testid = 'widget-json-toggle';
  const toolbar = element('div', 'cluster');
  toolbar.append(toggle);
  root.append(fields, toolbar, notice, jsonField);

  function sync() {
    fields.hidden = jsonMode;
    jsonField.hidden = !jsonMode;
    toggle.textContent = jsonMode ? 'Use form' : 'Advanced JSON';
    toggle.setAttribute('aria-expanded', String(jsonMode));
    toggle.disabled = jsonMode && !spec;
    notice.hidden = !jsonMode || Boolean(spec);
    notice.textContent = 'This definition needs JSON editing. Keep its fields here, or correct the JSON to use the form. Preview validates the definition.';
  }
  function commit() {
    input.value = JSON.stringify(spec, null, 2);
    onChange();
  }
  function focus(testid = 'widget-form-title') {
    if (jsonMode) input.focus();
    else (fields.querySelector(`[data-testid="${testid}"]`) ?? toggle).focus();
  }
  function numericInput(value) { return value.trim() ? Number(value) : null; }
  function changeRows(change, target) {
    change(); commit(); render(); focus(target);
  }
  function field(label, value, testid, update, { multiline = false, checkbox = false, help = '', options } = {}) {
    const control = element(options ? 'select' : multiline ? 'textarea' : 'input');
    if (options) for (const entry of options) {
      const option = element('option', '', entry.label); option.value = entry.value; control.append(option);
    }
    else if (!multiline) control.type = checkbox ? 'checkbox' : 'text';
    else control.rows = 3;
    control.dataset.testid = testid;
    if (checkbox) control.checked = value;
    control.addEventListener(checkbox || options ? 'change' : 'input', () => {
      update(checkbox ? control.checked : control.value); commit();
    });
    const wrapper = formField({ label, value: checkbox ? '' : value, control, help });
    wrapper.classList.add('editor-field');
    if (checkbox) wrapper.classList.add('widget-form-check');
    return wrapper;
  }
  function action(label, testid, onClick, disabled = false) {
    const control = button(label, onClick, { disabled });
    control.dataset.testid = testid;
    return control;
  }
  function render() {
    fields.replaceChildren();
    if (!spec) return;
    fields.append(field('Title', spec.title, 'widget-form-title', value => { spec.title = value; }));
    if (spec.type === 'evidence') {
      const linked = getArtifacts().map(({ id }) => ({ value: id, label: id }));
      if (!linked.length) fields.append(element('p', 'meta', 'Link a registered artifact to this plan or one of its runs before adding evidence.'));
      spec.items.forEach((item, index) => {
        const row = element('div', 'widget-form-row stack');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', `Evidence ${index + 1}`);
        const values = element('div', 'editor-form-grid');
        const options = [{ value: '', label: 'Select an artifact' }, ...linked];
        if (item.artifact_id && !linked.some(entry => entry.value === item.artifact_id)) {
          options.push({ value: item.artifact_id, label: `Unavailable · ${item.artifact_id}` });
        }
        values.append(field(`Label ${index + 1}`, item.label, `widget-form-label-${index}`, value => { item.label = value; }),
          field('Artifact ID', item.artifact_id, `widget-form-artifact-${index}`, value => { item.artifact_id = value; }, { options }));
        row.append(values, action('Remove evidence', `widget-form-remove-row-${index}`, () => changeRows(() => {
          spec.items.splice(index, 1);
        }, 'widget-form-add-row'), spec.items.length === 1));
        fields.append(row);
      });
      fields.append(action('Add evidence', 'widget-form-add-row', () => changeRows(() => {
        spec.items.push({ label: '', artifact_id: '' });
      }, `widget-form-label-${spec.items.length}`), spec.items.length >= 12 || !linked.length));
      return;
    }
    if (spec.type === 'workflow') {
      renderWorkflowForm(spec.steps, { fields, field, action, changeRows });
      return;
    }
    if (spec.type === 'html') {
      fields.append(field('HTML content', spec.html, 'widget-form-html', value => { spec.html = value; }, {
        multiline: true,
        help: 'Up to 16,000 characters. Use text, lists, tables, details/summary and progress. Add data-sortable="true" to a simple table with one header row. Scripts, styles, classes, links, forms and remote content are unsupported.',
      }));
      return;
    }
    if (spec.type === 'note') {
      fields.append(field('Note text', spec.text, 'widget-form-text', value => { spec.text = value; }, { multiline: true }));
      return;
    }
    if (spec.type === 'decision') {
      const options = [{ value: '', label: 'Open' }, ...spec.choices.map((_, index) => ({ value: String(index), label: `Option ${index + 1}` }))];
      fields.append(field('Plan choice', String(spec.selected ?? ''), 'widget-form-selected', value => {
        if (value === '') delete spec.selected;
        else spec.selected = Number(value);
      }, { options }));
      spec.choices.forEach((choice, index) => {
        const group = element('div', 'widget-form-row stack');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Option ${index + 1}`);
        group.append(
          field(`Option ${index + 1}`, choice.label, `widget-form-choice-${index}`, value => { choice.label = value; }),
          field('Tradeoff', choice.tradeoff ?? '', `widget-form-tradeoff-${index}`, value => {
            if (value.trim()) choice.tradeoff = value;
            else delete choice.tradeoff;
          }),
          action('Remove option', `widget-form-remove-choice-${index}`, () => changeRows(() => {
            spec.choices.splice(index, 1);
            if (spec.selected === index) delete spec.selected;
            else if (spec.selected > index) spec.selected -= 1;
          }, 'widget-form-add-choice'), spec.choices.length <= 2));
        fields.append(group);
      });
      fields.append(
        action('Add option', 'widget-form-add-choice', () => changeRows(() => {
          spec.choices.push({ label: '' });
        }, `widget-form-choice-${spec.choices.length}`), spec.choices.length >= 6),
        field('Rationale', spec.rationale ?? '', 'widget-form-rationale', value => {
          if (value.trim()) spec.rationale = value;
          else delete spec.rationale;
        }, { multiline: true }));
      return;
    }
    if (spec.type === 'metrics') {
      for (const [index, item] of spec.items.entries()) {
        const group = element('div', 'widget-form-row stack');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Metric ${index + 1}`);
        const values = element('div', 'editor-form-grid');
        values.append(
          field('Label', item.label, `widget-form-metric-label-${index}`, value => { item.label = value; }),
          field('Value', String(item.value ?? ''), `widget-form-metric-value-${index}`, value => { item.value = numericInput(value); }),
          field('Unit', item.unit ?? '', `widget-form-metric-unit-${index}`, value => {
            if (value.trim()) item.unit = value; else delete item.unit;
          }),
          field('Context', item.context ?? '', `widget-form-metric-context-${index}`, value => {
            if (value.trim()) item.context = value; else delete item.context;
          }));
        group.append(values, action('Remove metric', `widget-form-metric-remove-${index}`, () => changeRows(() => {
          spec.items.splice(index, 1);
        }, 'widget-form-metric-add'), spec.items.length === 1));
        fields.append(group);
      }
      fields.append(action('Add metric', 'widget-form-metric-add', () => changeRows(() => {
        spec.items.push({ label: '', value: null });
      }, `widget-form-metric-label-${spec.items.length}`), spec.items.length >= 6));
      return;
    }
    if (spec.type === 'trend') {
      fields.append(field('Shared unit', spec.unit, 'widget-form-trend-unit', value => { spec.unit = value; }));
      const seriesFields = element('div', 'editor-form-grid');
      for (const [index, series] of spec.series.entries()) {
        const group = element('div', 'widget-form-column');
        const remove = action('Remove series', `widget-form-trend-remove-series-${index}`, () => changeRows(() => {
          spec.series.splice(index, 1);
        }, 'widget-form-trend-add-series'), spec.series.length === 1);
        remove.setAttribute('aria-label', `Remove series ${index + 1}`);
        group.append(field(`Series ${index + 1}`, series.label, `widget-form-trend-series-${index}`, value => { series.label = value; }), remove);
        seriesFields.append(group);
      }
      fields.append(seriesFields, action('Add series', 'widget-form-trend-add-series', () => changeRows(() => {
        spec.series.push({ label: '', values: spec.labels.map(() => null) });
      }, `widget-form-trend-series-${spec.series.length}`), spec.series.length >= 4));
      for (const [index, label] of spec.labels.entries()) {
        const group = element('div', 'widget-form-row stack');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Period ${index + 1}`);
        const values = element('div', 'editor-form-grid');
        values.append(field('Period', label, `widget-form-trend-period-${index}`, value => { spec.labels[index] = value; }));
        for (const [i, series] of spec.series.entries()) {
          values.append(field(series.label || `Series ${i + 1}`, String(series.values[index] ?? ''),
            `widget-form-trend-value-${index}-${i}`, value => { series.values[index] = numericInput(value); }));
        }
        group.append(values, action('Remove period', `widget-form-trend-remove-period-${index}`, () => changeRows(() => {
          spec.labels.splice(index, 1); spec.series.forEach(series => series.values.splice(index, 1));
        }, 'widget-form-trend-add-period'), spec.labels.length <= 2));
        fields.append(group);
      }
      fields.append(action('Add period', 'widget-form-trend-add-period', () => changeRows(() => {
        spec.labels.push(''); spec.series.forEach(series => series.values.push(null));
      }, `widget-form-trend-period-${spec.labels.length}`), spec.labels.length >= 24));
      return;
    }
    if (spec.type === 'table') {
      fields.append(element('p', 'meta', 'Use the first column for labels. Numeric columns show bars relative to their largest value.'));
      const columns = element('div', 'editor-form-grid');
      spec.columns.forEach((name, column) => {
        const group = element('div', 'widget-form-column');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Column ${column + 1}`);
        const remove = action('Remove', `widget-form-remove-column-${column}`, () => changeRows(() => {
          spec.columns.splice(column, 1); spec.rows.forEach(row => row.splice(column, 1));
        }, 'widget-form-add-column'), spec.columns.length === 1);
        remove.setAttribute('aria-label', `Remove column ${column + 1}`);
        group.append(field(`Column ${column + 1}`, name, `widget-form-column-${column}`, value => { spec.columns[column] = value; }), remove);
        columns.append(group);
      });
      fields.append(columns, action('Add column', 'widget-form-add-column', () => changeRows(() => {
        spec.columns.push(''); spec.rows.forEach(row => row.push(''));
      }, `widget-form-column-${spec.columns.length}`), spec.columns.length >= 8));
      spec.rows.forEach((row, rowIndex) => {
        const group = element('div', 'widget-form-row stack');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Row ${rowIndex + 1}`);
        const cells = element('div', 'editor-form-grid');
        row.forEach((value, column) => cells.append(field(`Row ${rowIndex + 1} · ${spec.columns[column] || `Column ${column + 1}`}`,
          value, `widget-form-cell-${rowIndex}-${column}`, next => { row[column] = next; })));
        group.append(cells, action('Remove row', `widget-form-remove-row-${rowIndex}`, () => changeRows(() => {
          spec.rows.splice(rowIndex, 1);
        }, 'widget-form-add-row')));
        fields.append(group);
      });
      fields.append(action('Add row', 'widget-form-add-row', () => changeRows(() => {
        spec.rows.push(spec.columns.map(() => ''));
      }, `widget-form-cell-${spec.rows.length}-0`), spec.rows.length >= 50));
      return;
    }
    const checklist = spec.type === 'checklist';
    const board = spec.type === 'board';
    const itemLabel = board ? 'Item' : checklist ? 'Task' : 'Milestone';
    spec.items.forEach((item, index) => {
      const row = element('div', 'widget-form-row stack');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', `${itemLabel} ${index + 1}`);
      const values = element('div', 'editor-form-grid');
      values.append(field(`${itemLabel} ${index + 1}`, item.text,
        `widget-form-item-text-${index}`, value => { item.text = value; }));
      values.append(board
        ? field('Declared status', item.status, `widget-form-item-status-${index}`, value => { item.status = value; }, { options: WORK_STATUSES })
        : checklist
        ? field('Checked', item.checked, `widget-form-item-checked-${index}`, value => { item.checked = value; }, { checkbox: true })
        : field('Date (optional)', item.date ?? '', `widget-form-item-date-${index}`, value => {
          if (value) item.date = value; else delete item.date;
        }, { help: 'YYYY-MM-DD' }));
      if (board) values.append(field('Owner (optional)', item.owner ?? '', `widget-form-item-owner-${index}`, value => {
        if (value) item.owner = value; else delete item.owner;
      }));
      row.append(values, action('Remove row', `widget-form-remove-row-${index}`, () => changeRows(() => {
        spec.items.splice(index, 1);
      }, 'widget-form-add-row')));
      fields.append(row);
    });
    fields.append(action(board ? 'Add item' : checklist ? 'Add task' : 'Add milestone', 'widget-form-add-row', () => changeRows(() => {
      spec.items.push(board ? { text: '', status: 'planned' } : checklist ? { text: '', checked: false } : { text: '' });
    }, `widget-form-item-text-${spec.items.length}`), spec.items.length >= 50));
  }
  function refresh({ preferForm = false } = {}) {
    spec = formDefinition(input.value);
    if (preferForm) jsonMode = false;
    if (!spec) jsonMode = true;
    render(); sync();
  }
  input.addEventListener('input', () => { refresh(); onChange(); });
  return { element: root, refresh, focus };
}
