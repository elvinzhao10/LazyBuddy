import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniDom } from './fixtures/mini-dom.mjs';
import { createWidgetForm } from '../ui/widget-form.mjs';
import { createWorkflow } from '../ui/workflow.mjs';
import { createPlanWidgets, parsePlanWidgetBlocks } from '../ui/plan-widgets.mjs';

function fixture(raw) {
  const dom = createMiniDom();
  globalThis.document = dom.document;
  const input = document.createElement('textarea');
  input.value = raw;
  const jsonField = document.createElement('label');
  jsonField.append(input);
  let changes = 0;
  const form = createWidgetForm({ input, jsonField, onChange: () => { changes += 1; } });
  document.body.append(form.element);
  form.refresh({ preferForm: true });
  const find = id => form.element.querySelector(`[data-testid="${id}"]`);
  const edit = (id, value) => {
    const control = find(id);
    assert.ok(control, id);
    if (typeof value === 'boolean') control.checked = value; else control.value = value;
    control.dispatchEvent({ type: typeof value === 'boolean' || control.tagName === 'SELECT' ? 'change' : 'input' });
  };
  const click = id => find(id).click();
  return { form, input, jsonField, find, edit, click, changes: () => changes };
}

test('all widget forms edit canonical definitions and retain bytes across mode switches', () => {
  for (const spec of [
    { type: 'note', title: 'Title', text: 'Paragraph\nSecond line' },
    { type: 'table', title: 'Title', columns: ['Item', 'State'], rows: [['A', 'B']] },
    { type: 'checklist', title: 'Title', items: [{ text: 'Task', checked: false }] },
    { type: 'milestones', title: 'Title', items: [{ text: 'Delivery', date: '2026-12-20' }, { text: 'Later' }] },
    { type: 'board', title: 'Title', items: [{ text: 'Task', status: 'planned' }, { text: 'Review', status: 'blocked', owner: 'Ada' }] },
  ]) {
    const raw = `  ${JSON.stringify(spec)}\n`;
    const f = fixture(raw);
    assert.equal(f.jsonField.hidden, true);
    f.click('widget-json-toggle');
    assert.equal(f.jsonField.hidden, false);
    f.click('widget-json-toggle');
    assert.equal(f.input.value, raw, 'mode switches preserve original bytes');
    assert.equal(f.changes(), 0);
    assert.equal(document.activeElement, f.find('widget-form-title'));
    f.edit('widget-form-title', '<b>Literal title</b>');
    assert.equal(JSON.parse(f.input.value).title, '<b>Literal title</b>');
    if (spec.type === 'note') {
      f.edit('widget-form-text', 'New note\nStill literal');
      assert.equal(JSON.parse(f.input.value).text, 'New note\nStill literal');
    } else if (spec.type === 'table') {
      f.edit('widget-form-cell-0-0', 'Changed');
      f.edit('widget-form-column-1', 'Progress');
      f.click('widget-form-add-column');
      assert.equal(document.activeElement, f.find('widget-form-column-2'));
      f.edit('widget-form-column-2', 'Owner');
      f.click('widget-form-add-row');
      assert.equal(document.activeElement, f.find('widget-form-cell-1-0'));
      f.edit('widget-form-cell-1-2', 'Ada');
      f.click('widget-form-remove-column-1');
      assert.deepEqual(JSON.parse(f.input.value).rows, [['Changed', ''], ['', 'Ada']]);
      f.click('widget-form-remove-row-0');
      assert.deepEqual(JSON.parse(f.input.value).rows, [['', 'Ada']]);
      assert.equal(document.activeElement, f.find('widget-form-add-row'));
    } else {
      f.edit('widget-form-item-text-0', 'Updated');
      if (spec.type === 'checklist') {
        f.edit('widget-form-item-checked-0', true);
        assert.equal(JSON.parse(f.input.value).items[0].checked, true);
      } else if (spec.type === 'board') {
        const status = f.find('widget-form-item-status-0');
        assert.equal(status.tagName, 'SELECT');
        assert.deepEqual(status.children.map(option => option.value), ['planned', 'in_progress', 'blocked', 'done']);
        f.edit('widget-form-item-status-0', 'in_progress');
        f.edit('widget-form-item-owner-0', 'Sam');
        assert.deepEqual(JSON.parse(f.input.value).items[0], { text: 'Updated', status: 'in_progress', owner: 'Sam' });
        f.edit('widget-form-item-owner-1', '');
        assert.equal(Object.hasOwn(JSON.parse(f.input.value).items[1], 'owner'), false);
      } else {
        f.edit('widget-form-item-date-0', '2027-01-01');
        assert.equal(JSON.parse(f.input.value).items[0].date, '2027-01-01');
        assert.equal(Object.hasOwn(JSON.parse(f.input.value).items[1], 'date'), false);
        f.edit('widget-form-item-date-0', '');
        assert.equal(Object.hasOwn(JSON.parse(f.input.value).items[0], 'date'), false);
      }
      const count = JSON.parse(f.input.value).items.length;
      f.click('widget-form-add-row');
      assert.equal(JSON.parse(f.input.value).items.length, count + 1);
      assert.equal(document.activeElement, f.find(`widget-form-item-text-${count}`));
      f.click('widget-form-remove-row-0');
      assert.equal(JSON.parse(f.input.value).items.length, count);
    }
    assert.ok(f.changes() > 1, 'each form edit notifies preview invalidation');
    const changed = f.input.value;
    f.click('widget-json-toggle'); f.click('widget-json-toggle');
    assert.equal(f.input.value, changed);
  }
});

test('unrepresentable definitions preserve bytes and recover only after explicit JSON correction', () => {
  for (const raw of [
    '{ broken JSON',
    ' {"type":"note","title":"Title","text":"Text","extra":{"keep":true}}\n',
    '{"type":"checklist","title":"Title","items":[{"text":"Task","checked":false,"extra":1}]}',
    '{"type":"milestones","title":"Title","items":[{"text":"Task","date":null}]}',
    '{"type":"board","title":"Title","items":[{"text":"Task","status":"verified"}]}',
    '{"type":"board","title":"Title","items":[{"text":"Task","status":"planned","owner":null}]}',
    '{"type":"table","title":"Title","columns":["A"],"rows":[[42]]}',
  ]) {
    const f = fixture(raw);
    assert.equal(f.jsonField.hidden, false);
    assert.equal(f.find('widget-json-toggle').disabled, true);
    assert.equal(f.find('widget-form-notice').hidden, false);
    f.form.refresh({ preferForm: true });
    assert.equal(f.input.value, raw);
    assert.equal(f.changes(), 0);
    f.form.focus();
    assert.equal(document.activeElement, f.input);
    f.input.value = '{"type":"note","title":"Fixed","text":"Kept"}';
    f.input.dispatchEvent({ type: 'input' });
    assert.equal(f.changes(), 1);
    assert.equal(f.find('widget-json-toggle').disabled, false);
    assert.equal(f.jsonField.hidden, false, 'JSON editing does not move focus or hide itself');
    f.click('widget-json-toggle');
    assert.equal(f.find('widget-form-title').value, 'Fixed');
    assert.equal(f.input.value, '{"type":"note","title":"Fixed","text":"Kept"}');
  }
});

test('decision form keeps the selected option when an earlier option is removed', () => {
  const f = fixture(JSON.stringify({ type: 'decision', title: 'Coverage',
    choices: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }], selected: 2 }));
  f.click('widget-form-remove-choice-0');
  assert.equal(JSON.parse(f.input.value).selected, 1);
  assert.equal(f.find('widget-form-remove-choice-0').disabled, true);
  f.edit('widget-form-selected', '');
  assert.equal(Object.hasOwn(JSON.parse(f.input.value), 'selected'), false);
  f.edit('widget-form-tradeoff-1', 'More coverage');
  assert.equal(JSON.parse(f.input.value).choices[1].tradeoff, 'More coverage');
});

test('workflow groups forward references by depth and navigates within the selected widget', () => {
  globalThis.document = createMiniDom().document;
  const steps = [
    { id: 'publish', label: 'Publish', depends_on: ['check', 'review'] },
    { id: 'check', label: 'Check', depends_on: ['gather'], note: '<img src=x>' },
    { id: 'gather', label: 'Gather' }, { id: 'review', label: 'Review', depends_on: ['gather'] },
  ];
  const fence = items => `\`\`\`plan-widget\n${JSON.stringify({ type: 'workflow', title: 'Work', steps: items })}\n\`\`\``;
  const invalid = [{ id: 'bad', label: 'Loop', depends_on: ['bad'] }];
  const root = createPlanWidgets(parsePlanWidgetBlocks([steps, invalid, steps].map(fence).join('\n\n')));
  const workflows = root.querySelectorAll('.plan-widget-workflow');
  assert.equal(workflows.length, 2);
  const flow = workflows[1];
  assert.deepEqual(flow.querySelectorAll('.workflow-stage').map(group =>
    group.querySelectorAll('.workflow-step').map(row => row.dataset.stepId)), [['gather'], ['check', 'review'], ['publish']]);
  assert.equal(flow.querySelector('.workflow-note').textContent, '<img src=x>');
  assert.equal(flow.querySelector('img'), null);
  const control = flow.querySelector('[data-depends-on="review"]');
  assert.equal(control.tagName, 'BUTTON');
  control.click();
  assert.equal(document.activeElement, flow.querySelector('[data-step-id="review"]'));
});

test('workflow form preserves identities, edits prerequisites and removes references with the step', () => {
  const raw = JSON.stringify({ type: 'workflow', title: 'Opening', steps: [
    { id: 'step-3', label: 'Access' }, { id: 'check', label: 'Check' },
  ] });
  const f = fixture(raw);
  f.click('widget-json-toggle'); f.click('widget-json-toggle');
  assert.equal(f.input.value, raw);
  f.click('widget-form-add-step');
  assert.equal(document.activeElement, f.find('widget-form-step-label-2'));
  f.edit('widget-form-step-label-2', 'Publish');
  f.edit('widget-form-step-note-2', 'Share with guests');
  f.edit('widget-form-step-task-2', ' native:publish ');
  f.edit('widget-form-step-dependencies-2', 'step-3, check');
  const added = JSON.parse(f.input.value).steps[2];
  assert.ok(added.id && !['step-3', 'check'].includes(added.id));
  assert.deepEqual(added, { id: added.id, label: 'Publish', task_id: 'native:publish', note: 'Share with guests', depends_on: ['step-3', 'check'] });
  f.click('widget-form-remove-step-0');
  assert.deepEqual(JSON.parse(f.input.value).steps[1].depends_on, ['check']);
  assert.equal(f.find('widget-form-step-task-1').value, 'native:publish');
  f.edit('widget-form-step-task-1', '');
  f.edit('widget-form-step-note-1', '');
  f.edit('widget-form-step-dependencies-1', '');
  assert.deepEqual(JSON.parse(f.input.value).steps[1], { id: added.id, label: 'Publish' });
});

test('workflow reports only explicit task links and keeps execution separate from verification', () => {
  globalThis.document = createMiniDom().document;
  const flow = createWorkflow({ type: 'workflow', title: 'Work', steps: [
    { id: 'native', label: 'Unlinked' }, { id: 'review', label: 'Review', task_id: 'native' },
    { id: 'send', label: 'Send', task_id: 'pending' }, { id: 'other', label: 'Other', task_id: 'missing' },
  ] }, { taskById: new Map([
    ['native', { id: 'native', execution: 'finished', verification: 'verified' }],
    ['pending', { id: 'pending', execution: 'not_started', blocker: 'Waiting for review' }],
  ]) });
  assert.deepEqual(flow.querySelectorAll('.workflow-step').map(step => step.querySelector('.status')?.dataset.state),
    [undefined, 'neutral', 'attention', 'unavailable']);
  assert.deepEqual(flow.querySelectorAll('.status').map(chip => chip.textContent), ['Finished', 'Blocked', 'Task unavailable']);
  assert.equal(flow.querySelector('.workflow-inspect'), null);
});

test('workflow refresh preserves focus, uses the current inspector and clears unavailable task links', () => {
  globalThis.document = createMiniDom().document;
  const calls = [];
  const flow = createWorkflow({ type: 'workflow', title: 'Work', steps: [
    { id: 'review', label: 'Review', task_id: 'native' },
  ] }, { taskById: new Map([['native', { id: 'native', execution: 'running' }]]), onOpenTask: () => calls.push('old') });
  document.body.append(flow);
  const inspect = flow.querySelector('.workflow-inspect');
  inspect.focus();
  flow.updateWorkflowContext({ taskById: new Map([['native', { id: 'native', execution: 'failed' }]]),
    onOpenTask: id => calls.push(id) });
  assert.equal(flow.querySelector('.status').dataset.state, 'failed');
  assert.equal(document.activeElement, flow.querySelector('.workflow-inspect'));
  inspect.click();
  flow.updateWorkflowContext();
  assert.equal(flow.querySelector('.status').dataset.state, 'unavailable');
  assert.equal(flow.querySelector('.workflow-inspect'), null);
  assert.equal(document.activeElement, flow.querySelector('.workflow-step'));
  inspect.click();
  assert.deepEqual(calls, ['native']);
});
