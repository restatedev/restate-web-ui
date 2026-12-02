import { ATTEMPT_FIXTURES, type AttemptFixture } from './attemptFixtures';
import {
  type ActionNode,
  type AttemptEventRow,
  type SpanNode,
  buildAttemptRecord,
  findActionByResultId,
  hasAttemptRecord,
  parseAttemptEvents,
  parsePayload,
  parseResult,
} from './attemptRecord';
import { buildWaterfallScale } from './waterfallScale';

function fixture(id: string): AttemptFixture {
  const found = ATTEMPT_FIXTURES.find((item) => item.id === id);
  if (!found) {
    throw new Error(id);
  }
  return found;
}

function build(item: AttemptFixture) {
  return buildAttemptRecord(item.rows, {
    now: Date.parse(item.now),
    createdAt: item.invocation.created_at,
    completedAt: item.invocation.completed_at,
    isCompleted: Boolean(item.invocation.completed_at),
  });
}

function row(
  appended_at: string,
  event: Record<string, unknown>,
  lsn?: number,
): AttemptEventRow {
  return {
    appended_at,
    lsn,
    event_type: String(event['ty']),
    event_json: JSON.stringify(event),
  };
}

describe('parseAttemptEvents', () => {
  it('orders by lsn, not by appended_at', () => {
    const at = '2026-11-24T10:00:00.000Z';
    const events = parseAttemptEvents([
      row(
        at,
        { ty: 'AttemptEnded', attempt: 1, outcome: { kind: 'returned' } },
        12,
      ),
      row(at, { ty: 'ActionRecorded', attempt: 1, kind: 'SetState' }, 11),
      row(
        at,
        { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } },
        10,
      ),
    ]);
    expect(events.map((event) => event.event.ty)).toEqual([
      'AttemptStarted',
      'ActionRecorded',
      'AttemptEnded',
    ]);
  });

  it('orders the events of one log record by their type', () => {
    const at = '2026-11-24T10:00:00.000Z';
    const events = parseAttemptEvents([
      row(
        at,
        { ty: 'AttemptEnded', attempt: 1, outcome: { kind: 'failed' } },
        20,
      ),
      row(at, { ty: 'SpanEnded', attempt: 1, span_id: 1 }, 20),
      row(at, { ty: 'ResultReceived', attempt: 1, result_id: 2 }, 20),
      row(
        at,
        { ty: 'ActionRecorded', attempt: 1, kind: 'Call', result_id: 2 },
        20,
      ),
      row(at, { ty: 'SpanStarted', attempt: 1, span_id: 1 }, 20),
      row(
        at,
        { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } },
        19,
      ),
    ]);
    expect(events.map((event) => event.event.ty)).toEqual([
      'AttemptStarted',
      'SpanStarted',
      'ActionRecorded',
      'ResultReceived',
      'SpanEnded',
      'AttemptEnded',
    ]);

    const record = buildAttemptRecord(
      [
        row(
          at,
          { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } },
          1,
        ),
        row(
          at,
          {
            ty: 'ResultReceived',
            attempt: 1,
            result_id: 2,
            result: {
              variant: 'value',
              level: 'full',
              payload: { text: '"ok"' },
            },
          },
          2,
        ),
        row(
          at,
          {
            ty: 'ActionRecorded',
            attempt: 1,
            kind: 'Call',
            result_id: 2,
            parent_span_id: 1,
          },
          2,
        ),
        row(at, { ty: 'SpanStarted', attempt: 1, span_id: 1, name: 'step' }, 2),
      ],
      { now: Date.parse(at) },
    );
    const [span] = record.attempts[0]?.nodes ?? [];
    expect(span?.type).toBe('span');
    const call = (span as SpanNode).children[0] as ActionNode;
    expect(call.kind).toBe('Call');
    expect(call.result?.payload).toBeDefined();
    expect(record.attempts[0]?.nodes).toHaveLength(1);
  });

  it('skips malformed and unrelated rows', () => {
    const at = '2026-11-24T10:00:00.000Z';
    const events = parseAttemptEvents([
      { appended_at: at, event_type: 'AttemptStarted', event_json: '{' },
      row(at, { ty: 'TransientError', attempt: 1 }),
      row(at, { ty: 'AttemptStarted' }),
      row(at, { ty: 'AttemptStarted', attempt: 1 }),
    ]);
    expect(events).toHaveLength(1);
  });

  it('ignores the event type this record replaced', () => {
    const at = '2026-11-24T10:00:00.000Z';
    const rows = [
      row(at, { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } }),
      row(at, { ty: 'ResultDelivered', attempt: 1, result_id: 2 }),
    ];
    expect(hasAttemptRecord(rows)).toBe(true);
    expect(parseAttemptEvents(rows)).toHaveLength(1);
  });
});

describe('parsePayload and parseResult', () => {
  it('reads a summary, a text payload and a binary payload', () => {
    expect(parsePayload({ level: 'summary', length: 41 })).toEqual({
      level: 'summary',
      bytes: 41,
      isBinary: false,
    });
    expect(parsePayload({ level: 'full', payload: { text: 'héllo' } })).toEqual(
      { level: 'full', text: 'héllo', bytes: 6, isBinary: false },
    );
    expect(
      parsePayload({ level: 'full', payload: { base64: '/wAB' } }),
    ).toEqual({ level: 'full', base64: '/wAB', bytes: 3, isBinary: true });
    expect(
      parsePayload({ level: 'full', payload: { base64: '/wA=' } })?.bytes,
    ).toBe(2);
    expect(parsePayload({})).toBeUndefined();
  });

  it('reads the three variants of a result', () => {
    expect(parseResult({ variant: 'void' })).toEqual({ variant: 'void' });
    expect(
      parseResult({ variant: 'value', level: 'summary', length: 3 }),
    ).toEqual({
      variant: 'value',
      payload: { level: 'summary', bytes: 3, isBinary: false },
    });
    expect(
      parseResult({
        variant: 'failure',
        code: 409,
        message: 'conflict',
        stacktrace: 'at handler',
        metadata: { k: 'v' },
      }),
    ).toEqual({
      variant: 'failure',
      failure: {
        code: 409,
        message: 'conflict',
        stacktrace: 'at handler',
        metadata: { k: 'v' },
      },
    });
    expect(parseResult({ variant: 'other' })).toBeUndefined();
  });
});

describe('buildAttemptRecord', () => {
  it('keeps every action in the attempt that made it', () => {
    const record = build(fixture('checkout'));
    expect(record.attempts.map((attempt) => attempt.attempt)).toEqual([1, 2]);
    const [first, second] = record.attempts;
    const firstRoot = first?.nodes[0] as SpanNode;
    const secondRoot = second?.nodes[0] as SpanNode;
    expect(firstRoot.name).toBe('checkout');
    expect(secondRoot.name).toBe('checkout');
    expect(firstRoot).not.toBe(secondRoot);
    expect(firstRoot.attempt).toBe(1);
    expect(secondRoot.attempt).toBe(2);
  });

  it('nests spans by parent_span_id and closes open spans at the attempt end', () => {
    const record = build(fixture('checkout'));
    const first = record.attempts[0];
    const checkout = first?.nodes[0] as SpanNode;
    const reserve = checkout.children[1] as SpanNode;
    expect(reserve.type).toBe('span');
    expect(reserve.name).toBe('reserve stock');
    expect(reserve.endedBy).toBe('attempt');
    expect(reserve.endAt).toBe(first?.endAt);
    const call = reserve.children[0] as ActionNode;
    expect(call.kind).toBe('Call');
    expect(call.result).toBeUndefined();
    expect(call.endAt).toBe(first?.endAt);
  });

  it('runs a call bar to its ResultReceived and keeps what it carried', () => {
    const record = build(fixture('checkout'));
    const second = record.attempts[1];
    const checkout = second?.nodes[0] as SpanNode;
    const reserve = checkout.children[0] as SpanNode;
    const call = reserve.children[0] as ActionNode;
    expect(call.result?.variant).toBe('value');
    expect(call.result?.payload?.text).toBe('{"reserved":true}');
    expect(call.payload?.text).toBe('{"sku":"sku-42","qty":2}');
    expect(call.endAt).toBe(call.result?.at);
  });

  it('shows the members of an atomic group with their payloads', () => {
    const record = build(fixture('checkout'));
    const second = record.attempts[1];
    const checkout = second?.nodes[0] as SpanNode;
    const reserve = checkout.children[0] as SpanNode;
    const group = checkout.children.find(
      (node) => node.type === 'action' && node.kind === 'AtomicGroup',
    ) as ActionNode;
    expect(group.members?.map((member) => member.kind)).toEqual([
      'SetState',
      'ClearState',
      'SetState',
      'SetState',
      'Call',
    ]);
    const [order, , progress, receipt, send] = group.members ?? [];
    expect(order?.payload).toEqual({
      level: 'summary',
      bytes: 212,
      isBinary: false,
    });
    expect(progress?.payload?.text).toBe('"committed"');
    expect(receipt?.payload?.isBinary).toBe(true);
    expect(send?.resultId).toBeUndefined();
    expect(send?.details.target?.service).toBe('Mailer');
    expect(reserve.endedBy).toBe('span');
    expect(reserve.outcome).toBe('ok');
    expect(checkout.value?.text).toBe('{"order":"o-1093"}');
  });

  it('reads how a span failed and what a signal carried', () => {
    const retries = build(fixture('retries'));
    const migrate = retries.attempts[3]?.nodes[0] as SpanNode;
    expect(migrate.outcome).toBe('failure');
    expect(migrate.failure?.stacktrace).toBe('at migrate (migrate.ts:42)');
    const cancel = build(fixture('cancel'));
    const rollback = cancel.attempts[1]?.nodes.find(
      (node) => node.type === 'action' && node.kind === 'AtomicGroup',
    ) as ActionNode;
    const signal = rollback.members?.[1];
    expect(signal?.details.signalName).toBe('fulfilment-cancelled');
    expect(signal?.carried?.variant).toBe('value');
    expect(signal?.payload?.bytes).toBe(24);
  });

  it('describes the gaps between attempts and what woke the invocation', () => {
    const record = build(fixture('checkout'));
    expect(record.gaps).toHaveLength(1);
    const gap = record.gaps[0];
    expect(gap?.kind).toBe('suspended');
    expect(gap?.before?.started?.cause?.woken_by?.result_id).toBe(4);
    const woken = findActionByResultId(record, 4, 2);
    expect(woken?.attempt).toBe(1);
    expect(woken?.details.target?.handler).toBe('reserve');
  });

  it('tolerates an attempt with an AttemptEnded and no AttemptStarted', () => {
    const record = build(fixture('retries'));
    const third = record.attempts[2];
    expect(third?.attempt).toBe(3);
    expect(third?.started).toBeUndefined();
    expect(third?.ended?.outcome?.kind).toBe('failed');
    expect(third?.ended?.outcome?.failure?.code).toBe(503);
    expect(record.attempts[0]?.ended?.outcome?.retry_at).toBeGreaterThan(0);
    expect(record.gaps.map((gap) => gap.kind)).toEqual([
      'backoff',
      'restart',
      'backoff',
      'paused',
    ]);
    expect(record.gaps.at(-1)?.isOngoing).toBe(true);
  });

  it('ends a lost attempt at its last event, not when the loss was recorded', () => {
    const record = buildAttemptRecord(
      [
        row(
          '2026-11-24T10:00:00.000Z',
          { ty: 'AttemptStarted', attempt: 1, cause: { kind: 'first' } },
          1,
        ),
        row(
          '2026-11-24T10:00:00.100Z',
          { ty: 'SpanStarted', attempt: 1, span_id: 1, name: 'work' },
          2,
        ),
        row(
          '2026-11-24T10:00:00.200Z',
          {
            ty: 'ActionRecorded',
            attempt: 1,
            kind: 'SetState',
            parent_span_id: 1,
          },
          3,
        ),
        row(
          '2026-11-24T12:00:00.000Z',
          { ty: 'AttemptEnded', attempt: 1, outcome: { kind: 'lost' } },
          4,
        ),
        row(
          '2026-11-24T12:00:00.010Z',
          { ty: 'AttemptStarted', attempt: 2, cause: { kind: 'restart' } },
          5,
        ),
      ],
      { now: Date.parse('2026-11-24T12:00:01.000Z') },
    );
    const [lost] = record.attempts;
    expect(lost?.endAt).toBe(Date.parse('2026-11-24T10:00:00.200Z'));
    const span = lost?.nodes[0] as SpanNode | undefined;
    expect(span?.endAt).toBe(Date.parse('2026-11-24T10:00:00.200Z'));
    expect(record.gaps[0]).toMatchObject({
      kind: 'lost',
      from: Date.parse('2026-11-24T10:00:00.200Z'),
      to: Date.parse('2026-11-24T12:00:00.010Z'),
    });
  });

  it('keeps the last attempt open while the invocation runs', () => {
    const item = fixture('running');
    const record = build(item);
    const last = record.attempts.at(-1);
    expect(last?.isRunning).toBe(true);
    expect(last?.endAt).toBe(Date.parse(item.now));
    const span = last?.nodes[0] as SpanNode;
    expect(span.endedBy).toBe('running');
    const pending = span.children[2] as ActionNode;
    expect(pending.isAwaiting).toBe(true);
  });
});

describe('buildWaterfallScale', () => {
  it('maps the invocation onto [0, 1] in both modes', () => {
    const record = build(fixture('checkout'));
    for (const compress of [false, true]) {
      const scale = buildWaterfallScale(record, compress);
      expect(scale.x(record.startAt)).toBe(0);
      expect(scale.x(record.endAt)).toBe(1);
      const [first, second] = record.attempts;
      expect(scale.x(first?.endAt ?? 0)).toBeLessThanOrEqual(
        scale.x(second?.startAt ?? 0),
      );
    }
  });

  it('shrinks the suspended gap when compressed', () => {
    const record = build(fixture('cancel'));
    const gap = record.gaps[0];
    const linear = buildWaterfallScale(record, false);
    const compressed = buildWaterfallScale(record, true);
    const width = (scale: typeof linear) =>
      scale.x(gap?.to ?? 0) - scale.x(gap?.from ?? 0);
    expect(width(compressed)).toBeLessThan(width(linear));
  });
});
