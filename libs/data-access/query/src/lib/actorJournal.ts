import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';

export type ActorEventRow = {
  lsn?: number;
  appended_at?: string;
  event_type?: string;
  event_json?: string;
};

type Target = { service?: string; handler?: string; key?: string };
type Failure = {
  code?: number;
  message?: string;
  stacktrace?: string;
  metadata?: { key: string; value: string }[];
};
type Result = {
  variant?: 'void' | 'value' | 'failure';
  code?: number;
  message?: string;
};
type Cause = {
  kind?: string;
  woken_by?: { kind?: string; result_id?: number; signal_name?: string };
};
type Outcome = { kind?: string; failure?: Failure; retry_at?: number };
type Action = {
  kind?: string;
  target?: Target;
  invocation_id?: string;
  result_id?: number;
  name?: string;
  key?: string;
  signal_name?: string;
  parent_span_id?: number;
  members?: Action[];
};
type ActorEvent = Action & {
  ty?: string;
  attempt?: number;
  span_id?: number;
  name?: string;
  cause?: Cause;
  outcome?: Outcome;
  result?: Result;
};

type StepEntry = JournalEntryV2 & {
  attemptKey?: string;
  stepDepth?: number;
};

type Step = { entry: StepEntry; signature: string; parentSpanId?: number };

type ParsedAttempt = {
  attempt: number;
  start?: string;
  end?: string;
  cause?: Cause;
  outcome?: Outcome;
  steps: Step[];
  spans: Map<number, Step>;
  lastEnded?: Step;
};

export type AttemptEntry = {
  category: 'event';
  type: 'Attempt';
  index: number;
  start?: string;
  end?: string;
  isPending: boolean;
  attempt: number;
  lastAttempt: number;
  count: number;
  outcome?: string;
  retryAt?: string;
  resultType?: 'failure';
  error?: JournalEntryV2['error'];
  attemptKey: string;
  stepCount: number;
};

const ACTOR_EVENT_TYPES = new Set([
  'AttemptStarted',
  'AttemptEnded',
  'SpanStarted',
  'SpanEnded',
  'ActionRecorded',
  'ResultReceived',
]);

export function isActorJournal(rows: ActorEventRow[]) {
  return rows.some((row) => row.event_type === 'AttemptStarted');
}

export function isActorEvent(row: ActorEventRow) {
  return ACTOR_EVENT_TYPES.has(String(row.event_type));
}

function parse(row: ActorEventRow): ActorEvent | undefined {
  try {
    return JSON.parse(row.event_json ?? '') as ActorEvent;
  } catch {
    return undefined;
  }
}

function toResultType(result?: Result) {
  if (result?.variant === 'failure') {
    return 'failure' as const;
  }
  if (result?.variant === 'value') {
    return 'success' as const;
  }
  if (result?.variant === 'void') {
    return 'void' as const;
  }
  return undefined;
}

function actionEntry(
  action: Action,
  start: string | undefined,
): StepEntry | undefined {
  const target = {
    serviceName: action.target?.service,
    handlerName: action.target?.handler,
    serviceKey: action.target?.key,
    invocationId: action.invocation_id,
  };
  switch (action.kind) {
    case 'Call':
      return typeof action.result_id === 'number'
        ? { category: 'command', type: 'Call', start, ...target }
        : { category: 'command', type: 'OneWayCall', start, ...target };
    case 'SetState':
      return { category: 'command', type: 'SetState', start, key: action.key };
    case 'ClearState':
      return {
        category: 'command',
        type: 'ClearState',
        start,
        key: action.key,
      } as StepEntry;
    case 'ClearAllState':
      return { category: 'command', type: 'ClearAllState', start };
    case 'CancelInvocation':
      return {
        category: 'command',
        type: 'Cancel',
        start,
        invocationId: action.invocation_id,
      };
    case 'SendSignal':
      return {
        category: 'command',
        type: 'SendSignal',
        start,
        signalName: action.signal_name,
        invocationId: action.invocation_id,
      };
    case 'AttachInvocation':
      return {
        category: 'command',
        type: 'AttachInvocation',
        start,
        invocationId: action.invocation_id,
      } as StepEntry;
    default:
      return undefined;
  }
}

function stepSignature(entry: StepEntry, depth: number) {
  const target = entry as { serviceName?: string; handlerName?: string };
  return [
    depth,
    entry.type,
    entry.name ?? '',
    target.serviceName ?? '',
    target.handlerName ?? '',
    entry.resultType ?? '',
    entry.error?.message ?? '',
  ].join('|');
}

function parseAttempts(rows: ActorEventRow[]) {
  const attempts = new Map<number, ParsedAttempt>();
  const callByResultId = new Map<number, StepEntry>();

  for (const row of rows) {
    const event = parse(row);
    if (!event || typeof event.attempt !== 'number') {
      continue;
    }
    const at = row.appended_at;
    let attempt = attempts.get(event.attempt);
    if (!attempt) {
      attempt = { attempt: event.attempt, steps: [], spans: new Map() };
      attempts.set(event.attempt, attempt);
    }
    const current = attempt;
    const spanOf = (spanId?: number) =>
      typeof spanId === 'number' ? current.spans.get(spanId) : undefined;
    const spanDepth = (spanId?: number) => {
      if (typeof spanId !== 'number') {
        return 1;
      }
      return (spanOf(spanId)?.entry.stepDepth ?? 0) + 1;
    };
    const addStep = (
      entry: StepEntry,
      depth: number,
      parentSpanId?: number,
    ) => {
      entry.stepDepth = depth;
      entry.isLoaded = true;
      const step = { entry, signature: '', parentSpanId };
      current.steps.push(step);
      return step;
    };

    switch (event.ty) {
      case 'AttemptStarted': {
        current.start = at;
        current.cause = event.cause;
        const resultId = event.cause?.woken_by?.result_id;
        const call =
          typeof resultId === 'number'
            ? callByResultId.get(resultId)
            : undefined;
        if (call && !call.end) {
          call.end = at;
          call.isPending = false;
        }
        break;
      }
      case 'SpanStarted': {
        const step = addStep(
          {
            category: 'command',
            type: 'Span',
            name: event.name,
            start: at,
            spanId: event.span_id,
            attempt: current.attempt,
          } as StepEntry,
          spanDepth(event.parent_span_id),
          event.parent_span_id,
        );
        if (
          typeof event.span_id === 'number' &&
          !current.spans.has(event.span_id)
        ) {
          current.spans.set(event.span_id, step);
        }
        break;
      }
      case 'SpanEnded': {
        const span = spanOf(event.span_id);
        if (span) {
          if (span.entry.stepDepth === 1) {
            current.lastEnded = span;
          }
          span.entry.end = at;
          span.entry.resultType = toResultType(event.result);
          if (event.result?.variant === 'failure') {
            span.entry.error = {
              code: event.result.code,
              message: event.result.message,
            };
          }
        }
        break;
      }
      case 'ActionRecorded': {
        if (event.kind === 'AtomicGroup' && event.name === 'commit') {
          const inside = spanOf(event.parent_span_id);
          const before = inside ? undefined : current.lastEnded;
          if (inside) {
            inside.entry.commits = (inside.entry.commits ?? 0) + 1;
          } else if (before) {
            before.entry.commitsAfter = (before.entry.commitsAfter ?? 0) + 1;
          }
          addStep(
            {
              category: 'event',
              type: 'Commit',
              start: at,
              attempt: current.attempt,
              inStep: inside?.entry.name,
              afterStep: before?.entry.name,
            } as StepEntry,
            spanDepth(event.parent_span_id),
            event.parent_span_id,
          );
        }
        const depth = spanDepth(event.parent_span_id);
        const actions =
          event.kind === 'AtomicGroup' ? (event.members ?? []) : [event];
        for (const action of actions) {
          const entry = actionEntry(action, at);
          if (!entry) {
            continue;
          }
          addStep(entry, depth, event.parent_span_id);
          if (typeof action.result_id === 'number') {
            entry.isPending = true;
            callByResultId.set(action.result_id, entry);
          }
        }
        break;
      }
      case 'ResultReceived': {
        const call =
          typeof event.result_id === 'number'
            ? callByResultId.get(event.result_id)
            : undefined;
        if (call) {
          call.end = at;
          call.isPending = false;
          call.resultType = toResultType(event.result);
          if (event.result?.variant === 'failure') {
            call.error = {
              code: event.result.code,
              message: event.result.message,
            };
          }
        }
        break;
      }
      case 'AttemptEnded':
        current.end = at;
        current.outcome = event.outcome;
        break;
    }
  }

  for (const attempt of attempts.values()) {
    attempt.steps = inTreeOrder(attempt.steps);
    for (const step of attempt.steps) {
      if (step.entry.type === 'Span' && !step.entry.end && attempt.end) {
        step.entry.end = attempt.end;
      }
      if (attempt.end && step.entry.isPending) {
        const isLaterResolved = step.entry.end !== undefined;
        if (!isLaterResolved) {
          step.entry.isPending = false;
        }
      }
      if (attempt.end === undefined && step.entry.type === 'Span') {
        step.entry.isPending = !step.entry.end;
      }
      step.signature = stepSignature(step.entry, step.entry.stepDepth ?? 1);
    }
  }

  return {
    attempts: [...attempts.values()].sort((a, b) => a.attempt - b.attempt),
  };
}

function spanIdOf(step: Step) {
  const { spanId } = step.entry as { spanId?: number };
  return typeof spanId === 'number' ? spanId : undefined;
}

function inTreeOrder(steps: Step[]) {
  const spanIds = new Set(steps.map(spanIdOf));
  const children = new Map<number, Step[]>();
  const roots: Step[] = [];
  for (const step of steps) {
    const parent = step.parentSpanId;
    if (
      parent !== undefined &&
      spanIds.has(parent) &&
      parent !== spanIdOf(step)
    ) {
      children.set(parent, [...(children.get(parent) ?? []), step]);
    } else {
      roots.push(step);
    }
  }
  const ordered: Step[] = [];
  const visit = (step: Step) => {
    ordered.push(step);
    const spanId = spanIdOf(step);
    const nested = spanId === undefined ? undefined : children.get(spanId);
    if (spanId === undefined || !nested) {
      return;
    }
    children.delete(spanId);
    nested.forEach(visit);
  };
  roots.forEach(visit);
  for (const rest of children.values()) {
    rest.forEach(visit);
  }
  return ordered;
}

function attemptSignature(attempt: ParsedAttempt) {
  return JSON.stringify([
    attempt.steps.map((step) => step.signature),
    attempt.outcome?.kind ?? '',
    attempt.outcome?.failure?.message ?? '',
  ]);
}

export function convertActorEvents(
  rows: ActorEventRow[],
  allocateIndex: () => number,
  hasOutput = false,
): (AttemptEntry | StepEntry)[] {
  const { attempts } = parseAttempts(rows);

  const groups: ParsedAttempt[][] = [];
  let previousSignature: string | undefined;
  for (const attempt of attempts) {
    const signature = attempt.end ? attemptSignature(attempt) : undefined;
    const group = groups.at(-1);
    if (group && signature && signature === previousSignature) {
      group.push(attempt);
    } else {
      groups.push([attempt]);
    }
    previousSignature = signature;
  }

  const entries: (AttemptEntry | StepEntry)[] = [];
  for (const group of groups) {
    const first = group[0];
    const last = group.at(-1);
    if (!first || !last) {
      continue;
    }
    const attemptKey = `attempt-${first.attempt}`;
    const isFailureInOutput = hasOutput && last.outcome?.kind === 'returned';
    const failure = isFailureInOutput ? undefined : last.outcome?.failure;
    const retryAt = last.outcome?.retry_at;
    entries.push({
      category: 'event',
      type: 'Attempt',
      index: allocateIndex(),
      start: first.start,
      end: last.end,
      isPending: !last.end,
      attempt: first.attempt,
      lastAttempt: last.attempt,
      count: group.length,
      outcome: last.outcome?.kind,
      retryAt:
        typeof retryAt === 'number'
          ? new Date(retryAt).toISOString()
          : undefined,
      ...(failure && {
        resultType: 'failure' as const,
        error: {
          code: failure.code,
          message: failure.message,
          stack: failure.stacktrace,
          metadata: failure.metadata,
          isTransient: last.outcome?.kind === 'failed',
        },
      }),
      attemptKey,
      stepCount: last.steps.length,
    });
    for (const step of last.steps) {
      entries.push({ ...step.entry, index: allocateIndex(), attemptKey });
    }
  }
  return entries;
}
