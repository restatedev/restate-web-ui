import { describe, expect, it } from 'vitest';
import {
  type AttemptEntry,
  convertActorEvents,
  isActorJournal,
  type ActorEventRow,
} from './actorJournal.js';

function row(ms: number, event: Record<string, unknown>): ActorEventRow {
  return {
    appended_at: new Date(ms).toISOString(),
    event_type: String(event['ty']),
    event_json: JSON.stringify(event),
  };
}

function failingAttempt(attempt: number, at: number) {
  return [
    row(at, { ty: 'AttemptStarted', attempt, cause: { kind: 'retry' } }),
    row(at, { ty: 'SpanStarted', attempt, span_id: 1, name: 'fetch' }),
    row(at + 5, {
      ty: 'SpanEnded',
      attempt,
      span_id: 1,
      result: { variant: 'failure', code: 500, message: '502 Bad Gateway' },
    }),
    row(at + 5, {
      ty: 'AttemptEnded',
      attempt,
      outcome: { kind: 'failed', failure: { message: '502 Bad Gateway' } },
    }),
  ];
}

function allocator() {
  let index = 0;
  return () => index++;
}

describe('convertActorEvents', () => {
  it('folds consecutive attempts that did the same thing into one row', () => {
    const rows = [1, 2, 3].flatMap((attempt) =>
      failingAttempt(attempt, attempt * 1000),
    );

    const entries = convertActorEvents(rows, allocator());

    expect(isActorJournal(rows)).toBe(true);
    expect(entries.filter((entry) => entry.type === 'Attempt')).toEqual([
      expect.objectContaining({
        attempt: 1,
        lastAttempt: 3,
        count: 3,
        attemptKey: 'attempt-1',
        resultType: 'failure',
      }),
    ]);
    expect(entries.filter((entry) => entry.type === 'Span')).toEqual([
      expect.objectContaining({
        name: 'fetch',
        attemptKey: 'attempt-1',
        stepDepth: 1,
        resultType: 'failure',
        start: new Date(3000).toISOString(),
      }),
    ]);
  });

  it('leaves the final failure to the output row when there is one', () => {
    const failure = { code: 500, message: 'not enough kettle' };
    const rows = [
      ...failingAttempt(1, 1000),
      row(2000, { ty: 'AttemptStarted', attempt: 2, cause: { kind: 'retry' } }),
      row(2010, {
        ty: 'AttemptEnded',
        attempt: 2,
        outcome: { kind: 'returned', failure },
      }),
    ];
    const attempts = (hasOutput: boolean) =>
      convertActorEvents(rows, allocator(), hasOutput)
        .filter((entry) => entry.type === 'Attempt')
        .map(({ resultType, error }) => [resultType, error?.message]);

    expect(attempts(true)).toEqual([
      ['failure', '502 Bad Gateway'],
      [undefined, undefined],
    ]);
    expect(attempts(false)).toEqual([
      ['failure', '502 Bad Gateway'],
      ['failure', 'not enough kettle'],
    ]);
  });

  it('ends the awaited call when the next attempt wakes up', () => {
    const rows = [
      row(0, { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } }),
      row(1, {
        ty: 'ActionRecorded',
        attempt: 1,
        kind: 'Call',
        target: { service: 'courier', handler: 'book' },
        invocation_id: 'inv_1',
        result_id: 5,
      }),
      row(2, {
        ty: 'AttemptEnded',
        attempt: 1,
        outcome: { kind: 'suspended' },
      }),
      row(900, {
        ty: 'AttemptStarted',
        attempt: 2,
        cause: { kind: 'wake_up', woken_by: { kind: 'result', result_id: 5 } },
      }),
    ];

    const entries = convertActorEvents(rows, allocator());
    const attempts = entries.filter(
      (entry): entry is AttemptEntry => entry.type === 'Attempt',
    );
    const call = entries.find((entry) => entry.type === 'Call');

    expect(attempts.map((entry) => entry.attempt)).toEqual([1, 2]);
    expect(call).toEqual(
      expect.objectContaining({
        invocationId: 'inv_1',
        end: new Date(900).toISOString(),
        isPending: false,
      }),
    );
    expect(attempts.at(-1)).toEqual(
      expect.objectContaining({ isPending: true }),
    );
  });
  it('counts commits inside a step and right after it', () => {
    const commit = (at: number, parent?: number) =>
      row(at, {
        ty: 'ActionRecorded',
        attempt: 1,
        kind: 'AtomicGroup',
        members: [],
        name: 'commit',
        ...(parent ? { parent_span_id: parent } : {}),
      });
    const rows = [
      row(0, { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } }),
      commit(1),
      row(2, { ty: 'SpanStarted', attempt: 1, span_id: 1, name: 'model a/b' }),
      row(3, {
        ty: 'SpanEnded',
        attempt: 1,
        span_id: 1,
        result: { variant: 'void' },
      }),
      commit(4),
      row(5, {
        ty: 'SpanStarted',
        attempt: 1,
        span_id: 2,
        name: 'tool write_file',
      }),
      commit(6, 2),
      row(7, {
        ty: 'SpanEnded',
        attempt: 1,
        span_id: 2,
        result: { variant: 'void' },
      }),
      commit(8),
      commit(9),
      row(10, {
        ty: 'AttemptEnded',
        attempt: 1,
        outcome: { kind: 'returned' },
      }),
    ];

    const entries = convertActorEvents(rows, allocator());
    const spans = entries.filter((entry) => entry.type === 'Span');

    expect(entries.filter((entry) => entry.type === 'Commit')).toEqual(
      [
        [1, 1, undefined, undefined],
        [4, 1, undefined, 'model a/b'],
        [6, 2, 'tool write_file', undefined],
        [8, 1, undefined, 'tool write_file'],
        [9, 1, undefined, 'tool write_file'],
      ].map(([at, stepDepth, inStep, afterStep]) =>
        expect.objectContaining({
          start: new Date(Number(at)).toISOString(),
          stepDepth,
          inStep,
          afterStep,
          attempt: 1,
        }),
      ),
    );
    expect(spans).toEqual([
      expect.objectContaining({ name: 'model a/b', commitsAfter: 1 }),
      expect.objectContaining({
        name: 'tool write_file',
        commits: 1,
        commitsAfter: 2,
      }),
    ]);
    expect(spans[0]).not.toHaveProperty('commits');
  });

  it('gives a commit between parallel steps to the step that ended last', () => {
    const rows = [
      row(0, { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } }),
      row(1, {
        ty: 'SpanStarted',
        attempt: 1,
        span_id: 1,
        name: 'tool read_file',
      }),
      row(1, {
        ty: 'SpanStarted',
        attempt: 1,
        span_id: 2,
        name: 'tool read_file',
      }),
      row(2, {
        ty: 'SpanEnded',
        attempt: 1,
        span_id: 1,
        result: { variant: 'void' },
      }),
      row(3, {
        ty: 'ActionRecorded',
        attempt: 1,
        kind: 'AtomicGroup',
        members: [],
        name: 'commit',
      }),
      row(4, {
        ty: 'SpanEnded',
        attempt: 1,
        span_id: 2,
        result: { variant: 'void' },
      }),
    ];

    const spans = convertActorEvents(rows, allocator()).filter(
      (entry) => entry.type === 'Span',
    );

    expect(spans[0]).toEqual(expect.objectContaining({ commitsAfter: 1 }));
    expect(spans[1]).not.toHaveProperty('commitsAfter');
  });

  it('lists what a parallel step did right under that step', () => {
    const rows = [
      row(0, { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } }),
      row(1, { ty: 'SpanStarted', attempt: 1, span_id: 1, name: 'outer' }),
      row(1, { ty: 'SpanStarted', attempt: 1, span_id: 2, name: 'other' }),
      row(2, {
        ty: 'ActionRecorded',
        attempt: 1,
        kind: 'AtomicGroup',
        members: [],
        name: 'commit',
        parent_span_id: 2,
      }),
      row(3, {
        ty: 'ActionRecorded',
        attempt: 1,
        kind: 'Call',
        target: { service: 'utils', handler: 'wait' },
        result_id: 6,
        parent_span_id: 1,
      }),
      row(4, {
        ty: 'SpanEnded',
        attempt: 1,
        span_id: 2,
        result: { variant: 'void' },
      }),
      row(5, {
        ty: 'AttemptEnded',
        attempt: 1,
        outcome: { kind: 'suspended' },
      }),
    ];

    const steps = convertActorEvents(rows, allocator())
      .filter((entry) => entry.type !== 'Attempt')
      .map((entry) => [
        entry.type,
        (entry as { name?: string }).name ?? '',
        (entry as { stepDepth?: number }).stepDepth,
      ]);

    expect(steps).toEqual([
      ['Span', 'outer', 1],
      ['Call', '', 2],
      ['Span', 'other', 1],
      ['Commit', '', 2],
    ]);
  });
});
