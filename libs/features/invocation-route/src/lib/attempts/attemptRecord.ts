export const ATTEMPT_EVENT_TYPES = [
  'AttemptStarted',
  'AttemptEnded',
  'ActionRecorded',
  'SpanStarted',
  'SpanEnded',
  'ResultReceived',
] as const;

export type AttemptEventType = (typeof ATTEMPT_EVENT_TYPES)[number];

export type AttemptCauseKind =
  | 'first'
  | 'retry'
  | 'restart'
  | 'wake_up'
  | 'resume';
export type AttemptOutcomeKind =
  | 'returned'
  | 'failed'
  | 'restarted'
  | 'suspended'
  | 'paused'
  | 'killed'
  | 'lost';
export type SpanOutcome = 'ok' | 'value' | 'failure';
export type ResultVariant = 'value' | 'failure' | 'void';

export interface Failure {
  code?: number;
  message?: string;
  stacktrace?: string;
  metadata?: Record<string, string>;
}

export interface WokenBy {
  kind?: 'result' | 'signal' | 'cancel' | string;
  result_id?: number;
  signal_name?: string;
}

export interface AttemptCauseJson {
  kind?: AttemptCauseKind | string;
  woken_by?: WokenBy;
}

export interface AttemptOutcomeJson {
  kind?: AttemptOutcomeKind | string;
  failure?: Failure;
  retry_at?: number;
}

export interface PayloadJson {
  level?: 'summary' | 'full' | string;
  length?: number;
  payload?: { text?: string; base64?: string };
}

export interface RecordedResultJson extends PayloadJson, Failure {
  variant?: ResultVariant | string;
}

export interface ActionTarget {
  service?: string;
  handler?: string;
  key?: string;
}

export interface RecordedActionJson {
  kind?: string;
  name?: string;
  parent_span_id?: number;
  result_id?: number;
  invocation_id_result_id?: number;
  scope?: 'object' | 'invocation' | string;
  key?: string;
  value?: PayloadJson;
  target?: ActionTarget;
  invocation_id?: string;
  parameter?: PayloadJson;
  signal_name?: string;
  signal_index?: number;
  result?: RecordedResultJson;
  members?: RecordedActionJson[];
}

export interface AttemptStartedJson {
  ty: 'AttemptStarted';
  attempt?: number;
  deployment_id?: string;
  protocol_version?: number;
  cause?: AttemptCauseJson;
  scheduled_at?: number;
}

export interface AttemptEndedJson {
  ty: 'AttemptEnded';
  attempt?: number;
  outcome?: AttemptOutcomeJson;
}

export interface ActionRecordedJson extends RecordedActionJson {
  ty: 'ActionRecorded';
  attempt?: number;
}

export interface SpanStartedJson {
  ty: 'SpanStarted';
  attempt?: number;
  span_id?: number;
  parent_span_id?: number;
  name?: string;
}

export interface SpanEndedJson {
  ty: 'SpanEnded';
  attempt?: number;
  span_id?: number;
  result?: RecordedResultJson;
}

export interface ResultReceivedJson {
  ty: 'ResultReceived';
  attempt?: number;
  result_id?: number;
  result?: RecordedResultJson;
}

export type AttemptEventJson =
  | AttemptStartedJson
  | AttemptEndedJson
  | ActionRecordedJson
  | SpanStartedJson
  | SpanEndedJson
  | ResultReceivedJson;

export interface AttemptEventRow {
  appended_at?: string | null;
  lsn?: number | string | null;
  event_type?: string | null;
  event_json?: string | null;
}

export interface ParsedAttemptEvent {
  at: number;
  lsn?: number;
  order: number;
  attempt: number;
  event: AttemptEventJson;
}

export interface PayloadView {
  level: 'summary' | 'full';
  bytes?: number;
  text?: string;
  base64?: string;
  isBinary: boolean;
}

export interface ResultView {
  variant: ResultVariant;
  payload?: PayloadView;
  failure?: Failure;
}

export interface ActionDetails {
  scope?: 'object' | 'invocation' | string;
  key?: string;
  target?: ActionTarget;
  invocationId?: string;
  signalName?: string;
  signalIndex?: number;
}

export interface ActionNode {
  type: 'action';
  key: string;
  attempt: number;
  kind: string;
  name: string;
  at: number;
  parentSpanId?: number;
  resultId?: number;
  invocationIdResultId?: number;
  details: ActionDetails;
  payload?: PayloadView;
  carried?: ResultView;
  members?: ActionNode[];
  result?: ResultView & { at: number };
  endAt?: number;
  isAwaiting: boolean;
}

export interface SpanNode {
  type: 'span';
  key: string;
  attempt: number;
  spanId: number;
  name: string;
  parentSpanId?: number;
  startAt: number;
  endAt: number;
  endedBy: 'span' | 'attempt' | 'running';
  outcome?: SpanOutcome;
  value?: PayloadView;
  failure?: Failure;
  children: RecordNode[];
}

export interface OrphanResultNode {
  type: 'result';
  key: string;
  attempt: number;
  at: number;
  resultId?: number;
  result?: ResultView;
}

export type RecordNode = ActionNode | SpanNode | OrphanResultNode;

export interface Attempt {
  attempt: number;
  startAt: number;
  endAt: number;
  isRunning: boolean;
  started?: AttemptStartedJson;
  ended?: AttemptEndedJson;
  nodes: RecordNode[];
  actionCount: number;
  spanCount: number;
}

export type GapKind =
  | 'suspended'
  | 'backoff'
  | 'restart'
  | 'paused'
  | 'lost'
  | 'unknown';

export interface AttemptGap {
  key: string;
  from: number;
  to: number;
  kind: GapKind;
  after: Attempt;
  before?: Attempt;
  isOngoing: boolean;
}

export interface AttemptRecord {
  attempts: Attempt[];
  gaps: AttemptGap[];
  startAt: number;
  endAt: number;
  actionsByResultId: Map<string, ActionNode>;
}

export interface BuildAttemptRecordOptions {
  now?: number;
  createdAt?: string | null;
  completedAt?: string | null;
  isCompleted?: boolean;
}

const KNOWN_EVENT_TYPES = new Set<string>(ATTEMPT_EVENT_TYPES);

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toTime(value?: string | null) {
  if (!value) {
    return undefined;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

function utf8Length(text: string) {
  return new TextEncoder().encode(text).length;
}

function base64Length(encoded: string) {
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((encoded.length * 3) / 4) - padding);
}

export function parsePayload(json?: PayloadJson): PayloadView | undefined {
  if (!json || typeof json !== 'object') {
    return undefined;
  }
  if (json.level === 'summary') {
    return { level: 'summary', bytes: toNumber(json.length), isBinary: false };
  }
  if (json.level !== 'full') {
    return undefined;
  }
  const text = json.payload?.text;
  if (typeof text === 'string') {
    return { level: 'full', text, bytes: utf8Length(text), isBinary: false };
  }
  const base64 = json.payload?.base64;
  if (typeof base64 === 'string') {
    return {
      level: 'full',
      base64,
      bytes: base64Length(base64),
      isBinary: true,
    };
  }
  return undefined;
}

export function parseResult(json?: RecordedResultJson): ResultView | undefined {
  if (!json || typeof json !== 'object') {
    return undefined;
  }
  switch (json.variant) {
    case 'void':
      return { variant: 'void' };
    case 'value':
      return { variant: 'value', payload: parsePayload(json) };
    case 'failure':
      return {
        variant: 'failure',
        failure: {
          code: toNumber(json.code),
          message: json.message,
          stacktrace: json.stacktrace,
          metadata: json.metadata,
        },
      };
    default:
      return undefined;
  }
}

function spanOutcome(result?: ResultView): SpanOutcome | undefined {
  switch (result?.variant) {
    case 'void':
      return 'ok';
    case 'value':
      return 'value';
    case 'failure':
      return 'failure';
    default:
      return undefined;
  }
}

export function hasAttemptRecord(rows?: AttemptEventRow[] | null) {
  return Boolean(
    rows?.some(
      (row) =>
        row.event_type === 'AttemptStarted' ||
        row.event_type === 'AttemptEnded',
    ),
  );
}

export function parseAttemptEvents(
  rows: AttemptEventRow[],
): ParsedAttemptEvent[] {
  const parsed: ParsedAttemptEvent[] = [];
  rows.forEach((row, order) => {
    if (!row.event_json) {
      return;
    }
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(row.event_json);
    } catch {
      return;
    }
    if (!json || typeof json !== 'object') {
      return;
    }
    const ty = (json['ty'] as string | undefined) ?? row.event_type ?? '';
    if (!KNOWN_EVENT_TYPES.has(ty)) {
      return;
    }
    const attempt = toNumber(json['attempt']);
    const at = toTime(row.appended_at);
    if (attempt === undefined || at === undefined) {
      return;
    }
    parsed.push({
      at,
      lsn: toNumber(row.lsn),
      order,
      attempt,
      event: { ...json, ty } as AttemptEventJson,
    });
  });

  return parsed.sort((a, b) => {
    if (a.lsn !== undefined && b.lsn !== undefined && a.lsn !== b.lsn) {
      return a.lsn - b.lsn;
    }
    if (a.at !== b.at) {
      return a.at - b.at;
    }
    const rank = eventRank(a.event.ty) - eventRank(b.event.ty);
    if (rank !== 0) {
      return rank;
    }
    return a.order - b.order;
  });
}

const EVENT_RANK: Record<string, number> = {
  AttemptStarted: 0,
  SpanStarted: 1,
  ActionRecorded: 2,
  ResultReceived: 3,
  SpanEnded: 4,
  AttemptEnded: 5,
};

function eventRank(ty: string) {
  return EVENT_RANK[ty] ?? 3;
}

function resultKey(attempt: number, resultId: number) {
  return `${attempt}:${resultId}`;
}

class AttemptBuilder {
  readonly nodes: RecordNode[] = [];
  readonly spans = new Map<number, SpanNode>();
  readonly inserted = new Set<SpanNode>();
  readonly results = new Map<number, ActionNode>();
  started?: AttemptStartedJson;
  ended?: AttemptEndedJson;
  startAt?: number;
  endAt?: number;
  firstAt?: number;
  lastAt?: number;
  lastActivityAt?: number;
  actionCount = 0;
  spanCount = 0;
  private nextKey = 0;

  constructor(readonly attempt: number) {}

  key(prefix: string) {
    return `a${this.attempt}-${prefix}-${this.nextKey++}`;
  }

  seen(at: number) {
    this.firstAt = this.firstAt === undefined ? at : Math.min(this.firstAt, at);
    this.lastAt = this.lastAt === undefined ? at : Math.max(this.lastAt, at);
  }

  insert(node: RecordNode, parentSpanId?: number) {
    const parent =
      parentSpanId === undefined ? undefined : this.spans.get(parentSpanId);
    if (parent && parent !== node) {
      this.ensureInserted(parent);
      parent.children.push(node);
    } else {
      this.nodes.push(node);
    }
  }

  ensureInserted(span: SpanNode) {
    if (this.inserted.has(span)) {
      return;
    }
    this.inserted.add(span);
    this.insert(span, span.parentSpanId);
  }

  newSpan(
    spanId: number,
    at: number,
    name: string | undefined,
    parentSpanId: number | undefined,
  ): SpanNode {
    this.spanCount++;
    const span: SpanNode = {
      type: 'span',
      key: this.key('span'),
      attempt: this.attempt,
      spanId,
      name: name || `span ${spanId}`,
      parentSpanId,
      startAt: at,
      endAt: at,
      endedBy: 'running',
      children: [],
    };
    this.spans.set(spanId, span);
    return span;
  }

  action(json: RecordedActionJson, at: number, isMember: boolean): ActionNode {
    const carried = parseResult(json.result);
    const node: ActionNode = {
      type: 'action',
      key: this.key(isMember ? 'member' : 'action'),
      attempt: this.attempt,
      kind: json.kind ?? 'Action',
      name: json.name ?? '',
      at,
      parentSpanId: toNumber(json.parent_span_id),
      resultId: toNumber(json.result_id),
      invocationIdResultId: toNumber(json.invocation_id_result_id),
      details: {
        scope: json.scope,
        key: json.key,
        target: json.target,
        invocationId: json.invocation_id,
        signalName: json.signal_name,
        signalIndex: toNumber(json.signal_index),
      },
      payload:
        parsePayload(json.value) ??
        parsePayload(json.parameter) ??
        carried?.payload,
      carried,
      isAwaiting: false,
    };
    if (node.resultId !== undefined) {
      this.results.set(node.resultId, node);
    }
    return node;
  }

  endSpan(span: SpanNode, at: number, result: ResultView | undefined) {
    span.endAt = at;
    span.endedBy = 'span';
    span.outcome = spanOutcome(result);
    span.value = result?.payload;
    span.failure = result?.failure;
  }

  apply({ at, event }: ParsedAttemptEvent) {
    this.seen(at);
    if (event.ty !== 'AttemptEnded') {
      this.lastActivityAt = Math.max(this.lastActivityAt ?? at, at);
    }
    switch (event.ty) {
      case 'AttemptStarted': {
        this.started = event;
        this.startAt = at;
        return;
      }
      case 'AttemptEnded': {
        this.ended = event;
        this.endAt = at;
        return;
      }
      case 'SpanStarted': {
        const spanId = toNumber(event.span_id);
        if (spanId === undefined) {
          return;
        }
        const span = this.newSpan(
          spanId,
          at,
          event.name,
          toNumber(event.parent_span_id),
        );
        this.ensureInserted(span);
        return;
      }
      case 'SpanEnded': {
        const spanId = toNumber(event.span_id);
        if (spanId === undefined) {
          return;
        }
        let span = this.spans.get(spanId);
        if (!span) {
          span = this.newSpan(spanId, this.startAt ?? at, undefined, undefined);
          this.ensureInserted(span);
        }
        this.endSpan(span, at, parseResult(event.result));
        return;
      }
      case 'ActionRecorded': {
        this.actionCount++;
        const node = this.action(event, at, false);
        if (Array.isArray(event.members)) {
          node.members = event.members.map((member) =>
            this.action(member, at, true),
          );
        }
        this.insert(node, node.parentSpanId);
        return;
      }
      case 'ResultReceived': {
        const resultId = toNumber(event.result_id);
        const result = parseResult(event.result);
        const target =
          resultId === undefined ? undefined : this.results.get(resultId);
        if (target && result) {
          target.result = { ...result, at };
        } else {
          this.insert({
            type: 'result',
            key: this.key('result'),
            attempt: this.attempt,
            at,
            resultId,
            result,
          });
        }
        return;
      }
    }
  }

  finish(isRunning: boolean, now: number): Attempt {
    const startAt = this.startAt ?? this.firstAt ?? now;
    const endAt = this.ended
      ? this.ended.outcome?.kind === 'lost'
        ? (this.lastActivityAt ?? startAt)
        : (this.endAt ?? startAt)
      : isRunning
        ? Math.max(now, this.lastAt ?? startAt)
        : (this.lastAt ?? startAt);

    for (const span of this.spans.values()) {
      if (span.endedBy === 'running') {
        span.endAt = endAt;
        span.endedBy = isRunning ? 'running' : 'attempt';
      }
    }
    for (const node of this.results.values()) {
      if (node.kind === 'Call' || node.kind === 'AttachInvocation') {
        node.endAt = node.result?.at ?? endAt;
      } else if (node.result) {
        node.endAt = node.result.at;
      } else if (node.kind === 'ReadSignal') {
        node.endAt = endAt;
      }
      node.isAwaiting = isRunning && !node.result && node.endAt !== undefined;
    }

    return {
      attempt: this.attempt,
      startAt,
      endAt: Math.max(endAt, startAt),
      isRunning,
      started: this.started,
      ended: this.ended,
      nodes: this.nodes,
      actionCount: this.actionCount,
      spanCount: this.spanCount,
    };
  }
}

function gapKind(outcome?: string): GapKind {
  switch (outcome) {
    case 'suspended':
      return 'suspended';
    case 'failed':
      return 'backoff';
    case 'restarted':
      return 'restart';
    case 'paused':
      return 'paused';
    case 'lost':
      return 'lost';
    default:
      return 'unknown';
  }
}

const TERMINAL_OUTCOMES = new Set(['returned', 'killed']);

export function buildAttemptRecord(
  rows: AttemptEventRow[],
  options: BuildAttemptRecordOptions = {},
): AttemptRecord {
  const now = options.now ?? Date.now();
  const events = parseAttemptEvents(rows);
  const builders = new Map<number, AttemptBuilder>();
  for (const event of events) {
    let builder = builders.get(event.attempt);
    if (!builder) {
      builder = new AttemptBuilder(event.attempt);
      builders.set(event.attempt, builder);
    }
    builder.apply(event);
  }

  const sorted = [...builders.values()].sort((a, b) => a.attempt - b.attempt);
  const attempts = sorted.map((builder, index) => {
    const isLast = index === sorted.length - 1;
    const isRunning = isLast && !builder.ended && !options.isCompleted;
    return builder.finish(isRunning, now);
  });

  const actionsByResultId = new Map<string, ActionNode>();
  for (const builder of sorted) {
    for (const [resultId, node] of builder.results) {
      actionsByResultId.set(resultKey(builder.attempt, resultId), node);
    }
  }

  const gaps: AttemptGap[] = [];
  attempts.forEach((attempt, index) => {
    const next = attempts[index + 1];
    if (next) {
      gaps.push({
        key: `gap-${attempt.attempt}`,
        from: attempt.endAt,
        to: Math.max(next.startAt, attempt.endAt),
        kind: gapKind(attempt.ended?.outcome?.kind),
        after: attempt,
        before: next,
        isOngoing: false,
      });
    } else if (
      attempt.ended &&
      !options.isCompleted &&
      !TERMINAL_OUTCOMES.has(String(attempt.ended.outcome?.kind))
    ) {
      gaps.push({
        key: `gap-${attempt.attempt}`,
        from: attempt.endAt,
        to: Math.max(now, attempt.endAt),
        kind: gapKind(attempt.ended.outcome?.kind),
        after: attempt,
        isOngoing: true,
      });
    }
  });

  const firstStart = attempts[0]?.startAt ?? now;
  const createdAt = toTime(options.createdAt);
  const completedAt = toTime(options.completedAt);
  const lastEnd = Math.max(
    attempts.at(-1)?.endAt ?? firstStart,
    gaps.at(-1)?.to ?? firstStart,
  );
  const startAt = Math.min(createdAt ?? firstStart, firstStart);
  const endAt = Math.max(completedAt ?? lastEnd, lastEnd);

  return { attempts, gaps, startAt, endAt, actionsByResultId };
}

export function findActionByResultId(
  record: AttemptRecord,
  resultId: number | undefined,
  beforeAttempt: number,
) {
  if (resultId === undefined) {
    return undefined;
  }
  for (let attempt = beforeAttempt - 1; attempt >= 1; attempt--) {
    const node = record.actionsByResultId.get(resultKey(attempt, resultId));
    if (node) {
      return node;
    }
  }
  return undefined;
}

export function walkNodes(
  nodes: RecordNode[],
  visit: (node: RecordNode, depth: number) => void,
  depth = 0,
) {
  for (const node of nodes) {
    visit(node, depth);
    if (node.type === 'span') {
      walkNodes(node.children, visit, depth + 1);
    }
  }
}
