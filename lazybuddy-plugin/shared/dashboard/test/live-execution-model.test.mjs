import test from 'node:test';
import assert from 'node:assert/strict';
import { liveAttemptTimeline, liveExecutionProjection } from '../ui/live-execution-model.mjs';
import { advanceTimelineModel } from '../ui/timeline-model.mjs';

const attempt = (id, execution, verification, started, finished, worker = 'worker:one') => ({
  id, task_id: 'T1', criterion_id: 'C1', criterion_version: 1, plan_revision: 2,
  consumed_plan_revision: 2, worker_id: worker, parent_task_id: null, source_revision: 'source:2',
  execution, verification, started_at: started, finished_at: finished, evidence: [],
  provenance: { source_id: 'native', generation: 'g1', source_event_id: `event:${id}`, line: 1,
    kind: 'runtime', timestamp: finished ?? started },
});

test('timeline counts simultaneous attempts at half-open boundaries', () => {
  const at = second => `2026-10-10T12:00:${second}.000Z`;
  const attempts = [['long', '00', '10'], ['first', '01', '04'], ['second', '04', '07'], ['instant', '05', '05']]
    .map(([id, start, end]) => attempt(id, 'finished', 'unverified', at(start), at(end), id));
  const timeline = liveAttemptTimeline([{ id: 'T1', attempts }], at('10'));
  assert.equal(timeline.intervals.length, 4);
  assert.equal(timeline.peakConcurrency, 2);
  assert.equal(timeline.overlapCount, 2);
  assert.deepEqual(timeline.overlaps.map(({ a, b }) => [a, b]), [['long', 'first'], ['long', 'second']]);
});

test('dense timeline keeps every interval and bounds the overlap examples', () => {
  const start = '2026-10-10T12:00:00.000Z';
  const end = '2026-10-10T12:00:10.000Z';
  const attempts = Array.from({ length: 120 }, (_, index) =>
    attempt(`attempt:${index}`, 'finished', 'unverified', start, end, `worker:${index}`));
  const timeline = liveAttemptTimeline([{ id: 'T1', attempts }], end);
  assert.equal(timeline.intervals.length, 120);
  assert.equal(timeline.peakConcurrency, 120);
  assert.equal(timeline.overlapCount, 7140);
  assert.equal(timeline.overlaps.length, 24);
});

test('clock updates after the last boundary match a full model with open and closed attempts', () => {
  const tasks = [{ id: 'T1', attempts: [
    attempt('open:one', 'running', 'unverified', '2026-10-10T12:00:00.000Z', null),
    attempt('open:two', 'running', 'unverified', '2026-10-10T12:00:01.000Z', null, 'worker:two'),
    attempt('closed', 'finished', 'unverified', '2026-10-10T12:00:02.000Z', '2026-10-10T12:00:04.000Z'),
  ] }];
  const initial = liveAttemptTimeline(tasks, '2026-10-10T12:00:05.000Z');
  for (const asOf of ['2026-10-10T12:00:12.000Z', '2026-10-10T12:00:04.500Z']) {
    const next = advanceTimelineModel(initial, Date.parse(asOf));
    assert.deepEqual(next, liveAttemptTimeline(tasks, asOf));
    assert.equal(next.lanes, initial.lanes);
    assert.equal(next.intervals[2], initial.intervals[2]);
  }
  assert.equal(advanceTimelineModel(initial, Date.parse('2026-10-10T12:00:03.000Z')), null);
});

const snapshot = {
  schema_version: 1, project_id: 'project:live', run_id: 'run:bound', revision: 8, plan_revision: 2,
  tasks: [
    { id: 'T0', title: 'Prepare', scope: 'Prepare the native fixture', priority: 0, depends_on: [],
      execution: 'finished', verification: 'verified', blocker: null, criteria: [], attempts: [], progress: {} },
    { id: 'T1', title: 'Execute', scope: 'Run and verify the bounded task', priority: 1, depends_on: ['T0'],
      execution: 'running', verification: 'verifying', blocker: null, criteria: [{ id: 'C1' }], attempts: [
        attempt('attempt:failed', 'failed', 'failed', '2026-10-10T12:00:00.000Z', '2026-10-10T12:00:02.000Z'),
        attempt('attempt:retry', 'running', 'verifying', '2026-10-10T12:00:03.000Z', null),
        attempt('attempt:no-worker', 'finished', 'unverified', '2026-10-10T12:00:04.000Z', '2026-10-10T12:00:05.000Z', null),
      ], progress: {} },
  ],
};

test('a task joins Dependencies met when all prerequisites finish and has no blocker', () => {
  const release = { ...snapshot.tasks[0], id: 'release', execution: 'not_started',
    verification: 'unverified', depends_on: ['T0', 'T1'] };
  const blocked = { ...release, id: 'blocked', blocker: 'Awaiting review' };
  const before = { ...snapshot, tasks: [...snapshot.tasks, release, blocked] };
  assert.equal(liveExecutionProjection(before).document.activeTaskGroups.some(group => group.id === 'available'), false);
  const after = { ...before, tasks: before.tasks.map(task => task.id === 'T1' ? { ...task, execution: 'finished' } : task) };
  const groups = liveExecutionProjection(after).document.activeTaskGroups;
  assert.deepEqual(groups.map(group => [group.id, group.tasks.map(task => task.id)]),
    [['attention', ['blocked']], ['available', ['release']]]);
});

test('bound native snapshot projects task dependencies and timestamped attempts without invented layers', () => {
  const run = liveExecutionProjection(snapshot, { asOf: '2026-10-10T12:00:06.000Z' });
  assert.equal(run.document.level, 'batch');
  assert.deepEqual(run.document.nodes.map(node => node.id), ['T0', 'T1']);
  assert.deepEqual(run.document.edges, [{ from: 'T0', to: 'T1', kind: 'dependency', label: 'Recorded native task dependency' }]);
  assert.equal(run.document.nodes[0].drill, null, 'a task without attempts offers no fabricated deeper layer');
  assert.equal(run.document.nodes[1].drill, 'T1');
  assert.equal(run.timeline.intervals.length, 2, 'the attempt without a worker identity is omitted only from the timeline');
  assert.equal(run.timeline.omitted, 1);
  assert.deepEqual(run.timeline.retryChains, [], 'attempt ordering never fabricates a retry relationship');
  assert.equal(run.timeline.intervals.find(entry => entry.attemptId === 'attempt:retry').state, 'executing');

  const task = liveExecutionProjection(snapshot, { taskId: 'T1', asOf: '2026-10-10T12:00:06.000Z' });
  assert.equal(task.document.level, 'task');
  assert.deepEqual(task.document.nodes.map(node => node.id), ['attempt:failed', 'attempt:retry', 'attempt:no-worker']);
  assert.match(task.document.statusSentence.text, /Retry relationships remain unavailable/);
  assert.equal(task.document.nodes.find(node => node.id === 'attempt:failed').execution.state, 'failed');
  assert.equal(task.document.nodes.find(node => node.id === 'attempt:retry').verification.state, 'active');
  assert.match(task.document.nodes.find(node => node.id === 'attempt:no-worker').summary, /not reported/);
});
