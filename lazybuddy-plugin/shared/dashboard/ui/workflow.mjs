import { button, createStatusChip, element } from './components.mjs';
import { executionState } from './live-execution-model.mjs';

const MAX_STEPS = 12;
const stepId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(value);
const boundedText = value => value.trim() && value.length <= 2000 && !value.includes('\0');

export function fitsWorkflowForm(steps) {
  return Array.isArray(steps) && steps.length > 0 && steps.length <= MAX_STEPS
    && steps.every(step => stepId(step?.id) && typeof step.label === 'string'
      && Object.keys(step).every(key => ['id', 'label', 'task_id', 'note', 'depends_on'].includes(key))
      && (step.task_id === undefined || stepId(step.task_id))
      && (step.note === undefined || typeof step.note === 'string')
      && (step.depends_on === undefined || (Array.isArray(step.depends_on)
        && step.depends_on.length < MAX_STEPS && step.depends_on.every(stepId))))
    && new Set(steps.map(step => step.id)).size === steps.length;
}

export function stagesFor(steps) {
  if (!fitsWorkflowForm(steps) || steps.some(({ label, note, depends_on = [] }) =>
    !boundedText(label) || (note !== undefined && !boundedText(note))
    || new Set(depends_on).size !== depends_on.length)) return null;
  const remaining = new Set(steps);
  const placed = new Set();
  const stages = [];
  while (remaining.size) {
    const stage = [...remaining].filter(step => (step.depends_on ?? []).every(id => placed.has(id)));
    if (!stage.length) return null;
    stages.push(stage);
    for (const step of stage) {
      placed.add(step.id);
      remaining.delete(step);
    }
  }
  return stages;
}

function attachTask(item, taskId) {
  const row = element('div', 'workflow-task meta');
  row.dataset.taskId = taskId;
  const unavailable = { state: 'unavailable', label: 'Task unavailable' };
  const chip = createStatusChip(unavailable);
  let open;
  const inspect = button('Inspect', () => open?.(taskId));
  inspect.classList.add('workflow-inspect');
  inspect.dataset.taskId = taskId;
  row.append(chip.element);
  item.append(row);
  return ({ taskById, onOpenTask }) => {
    const task = taskById?.get(taskId);
    const available = task?.id === taskId && Object.hasOwn(executionState, task.execution);
    const status = !available ? unavailable : task.execution === 'not_started' && task.blocker
      ? { state: 'attention', label: 'Blocked' } : executionState[task.execution];
    if (chip.get() !== status.state || chip.getLabel() !== status.label) chip.set(status);
    open = available ? onOpenTask : undefined;
    if (open) {
      inspect.setAttribute('aria-label', `Inspect task ${task.title || taskId}`);
      if (!inspect.parentNode) row.append(inspect);
    } else if (inspect.parentNode) {
      if (document.activeElement === inspect) item.focus({ preventScroll: true });
      inspect.remove();
    }
  };
}

export function createWorkflow(spec, context = {}) {
  if (!Object.keys(spec).every(key => ['type', 'title', 'steps'].includes(key)) || !boundedText(spec.title)) return null;
  const stages = stagesFor(spec.steps);
  if (!stages) return null;
  const section = element('section', 'plan-widget plan-widget-workflow');
  section.append(element('h4', '', spec.title), element('p', 'meta', 'Planned workflow'));
  const targets = new Map();
  const linkedTasks = [];
  for (const [index, stage] of stages.entries()) {
    const group = element('div', 'workflow-stage');
    const heading = element('h5', 'workflow-stage-title', `Stage ${index + 1}`);
    if (stage.length > 1) heading.append(element('span', 'meta', 'In parallel'));
    const steps = element('ul', 'workflow-steps');
    for (const step of stage) {
      const item = element('li', 'workflow-step');
      item.tabIndex = -1;
      item.dataset.stepId = step.id;
      item.append(element('strong', '', step.label));
      if (step.task_id) linkedTasks.push(attachTask(item, step.task_id));
      if (step.note) item.append(element('p', 'workflow-note meta', step.note));
      if (step.depends_on?.length) {
        const links = element('div', 'workflow-links meta');
        links.append(element('span', '', 'After'));
        for (const id of step.depends_on) {
          const target = targets.get(id);
          const link = button(target.label, () => target.item.focus());
          link.classList.add('workflow-prerequisite');
          link.dataset.dependsOn = id;
          link.setAttribute('aria-label', `Go to prerequisite: ${target.label}`);
          links.append(link);
        }
        item.append(links);
      }
      targets.set(step.id, { item, label: step.label });
      steps.append(item);
    }
    group.append(heading, steps);
    section.append(group);
  }
  section.updateWorkflowContext = (next = {}) => {
    for (const update of linkedTasks) update(next);
  };
  section.updateWorkflowContext(context);
  return section;
}

export function renderWorkflowForm(steps, { fields, field, action, changeRows }) {
  fields.append(element('p', 'meta', 'Enter prerequisite IDs separated by commas. Leave blank for independent steps.'));
  steps.forEach((step, index) => {
    const row = element('div', 'widget-form-row stack');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', `Step ${index + 1} · ${step.id}`);
    const values = element('div', 'editor-form-grid');
    values.append(
      field(`Step label · ID ${step.id}`, step.label, `widget-form-step-label-${index}`, value => { step.label = value; }),
      field('Prerequisite IDs', (step.depends_on ?? []).join(', '), `widget-form-step-dependencies-${index}`, value => {
        if (value.trim()) step.depends_on = value.split(',').map(id => id.trim());
        else delete step.depends_on;
      }),
      field('Native task ID (optional)', step.task_id ?? '', `widget-form-step-task-${index}`, value => {
        if (value.trim()) step.task_id = value.trim();
        else delete step.task_id;
      }),
      field('Note (optional)', step.note ?? '', `widget-form-step-note-${index}`, value => {
        if (value.trim()) step.note = value;
        else delete step.note;
      }, { multiline: true }));
    const remove = action('Remove step', `widget-form-remove-step-${index}`, () => changeRows(() => {
      steps.splice(index, 1);
      for (const other of steps) {
        if (!other.depends_on?.includes(step.id)) continue;
        other.depends_on = other.depends_on.filter(id => id !== step.id);
        if (!other.depends_on.length) delete other.depends_on;
      }
    }, 'widget-form-add-step'), steps.length === 1);
    remove.setAttribute('aria-label', `Remove step ${step.id}`);
    row.append(values, remove);
    fields.append(row);
  });
  fields.append(action('Add step', 'widget-form-add-step', () => changeRows(() => {
    let number = steps.length + 1;
    while (steps.some(step => step.id === `step-${number}`)) number++;
    steps.push({ id: `step-${number}`, label: '' });
  }, `widget-form-step-label-${steps.length}`), steps.length >= MAX_STEPS));
}
