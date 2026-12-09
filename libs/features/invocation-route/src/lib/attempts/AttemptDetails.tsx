import { Badge } from '@restate/ui-badge';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { DateTooltip } from '@restate/ui-tooltip';
import { formatBytes, formatCompactTime } from '@restate/util-intl';
import { useState } from 'react';
import type {
  ActionNode,
  Attempt,
  Failure,
  PayloadView,
  RecordNode,
  SpanNode,
} from './attemptRecord';
import {
  ActionSubject,
  RowIcon,
  actionIcon,
  actionVerb,
  formatOffset,
  formatSpan,
  isSend,
  nodeTone,
} from './AttemptParts';

export function formatTime(time: number) {
  const date = new Date(time);
  const base = formatCompactTime(date);
  return `${base}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-subtle">{label}</span>
      <span className="font-medium text-tertiary tabular-nums">{children}</span>
    </span>
  );
}

export function FailureDetail({ failure }: { failure?: Failure }) {
  const [isOpen, setOpen] = useState(false);
  if (!failure) {
    return null;
  }
  const text = [failure.message, failure.stacktrace].filter(Boolean).join('\n');
  const hasStack = Boolean(
    failure.stacktrace && failure.stacktrace !== failure.message,
  );
  const summary = (
    <>
      {hasStack && (
        <Icon
          name={isOpen ? IconName.ChevronDown : IconName.ChevronRight}
          className="h-3 w-3 shrink-0"
        />
      )}
      <Icon name={IconName.CircleX} className="h-3.5 w-3.5 shrink-0" />
      {failure.code !== undefined && (
        <span className="shrink-0 rounded bg-danger-subtle px-1 font-mono text-2xs text-danger-strong">
          {failure.code}
        </span>
      )}
      <span className="min-w-0 truncate font-medium">{failure.message}</span>
    </>
  );
  return (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-danger/20 bg-danger-subtle/40 px-2.5 py-1.5"
      data-failure
    >
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-danger">
        {hasStack ? (
          <button
            type="button"
            onClick={() => setOpen(!isOpen)}
            aria-expanded={isOpen}
            aria-label={isOpen ? 'Hide stack trace' : 'Show stack trace'}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded text-left outline-offset-2 outline-focus focus-visible:outline-2"
          >
            {summary}
          </button>
        ) : (
          summary
        )}
        <Copy copyText={text} size="2xs" className="ml-auto shrink-0" />
      </span>
      {hasStack && isOpen && (
        <pre className="max-h-64 overflow-auto font-mono text-2xs whitespace-pre-wrap text-danger/80">
          {failure.stacktrace}
        </pre>
      )}
    </div>
  );
}

const PAYLOAD_PREVIEW_CHARS = 2000;

function Payload({ payload, label }: { payload: PayloadView; label?: string }) {
  if (payload.level !== 'full') {
    return null;
  }
  const size =
    payload.bytes === undefined ? undefined : formatBytes(payload.bytes);
  const text = payload.text ?? '';
  const isCut = text.length > PAYLOAD_PREVIEW_CHARS;
  const caption = [
    label,
    payload.isBinary ? 'binary' : undefined,
    size,
    isCut ? `first ${PAYLOAD_PREVIEW_CHARS} characters shown` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5"
      data-payload={payload.isBinary ? 'binary' : 'text'}
    >
      <span className="flex items-center gap-1 text-2xs text-muted">
        <span className="tabular-nums">{caption}</span>
        <Copy
          copyText={payload.isBinary ? (payload.base64 ?? '') : text}
          size="2xs"
        />
      </span>
      {!payload.isBinary && (
        <pre className="max-h-48 overflow-auto rounded-md border border-inset bg-inset px-2 py-1 font-mono text-2xs break-all whitespace-pre-wrap text-tertiary shadow-[inset_0_1px_2px_0px_var(--box-shadow-color-inset)]">
          {isCut ? `${text.slice(0, PAYLOAD_PREVIEW_CHARS)}…` : text}
        </pre>
      )}
    </div>
  );
}

function SpanStatus({ span }: { span: SpanNode }) {
  const duration = formatSpan(span.endAt - span.startAt);
  if (span.endedBy === 'running') {
    return (
      <Badge size="xs" variant="info">
        open · {duration}
      </Badge>
    );
  }
  if (span.endedBy === 'attempt') {
    return (
      <Badge size="xs" className="border-dashed">
        {duration} · closed at attempt end
      </Badge>
    );
  }
  return (
    <Badge
      size="xs"
      variant={span.outcome === 'failure' ? 'danger' : 'success'}
      className="tabular-nums"
    >
      {span.outcome ?? 'ok'} · {duration}
    </Badge>
  );
}

export function ActionStatus({
  node,
  attempt,
}: {
  node: ActionNode;
  attempt: Attempt;
}) {
  if (node.kind === 'AtomicGroup') {
    return (
      <Badge size="xs" className="gap-1">
        <Icon name={IconName.Check} className="h-3 w-3" />
        applied, all or none
      </Badge>
    );
  }
  if (isSend(node)) {
    return (
      <Badge size="xs" className="gap-1">
        <Icon name={IconName.ArrowUpRight} className="h-3 w-3" />
        sent, not awaited
      </Badge>
    );
  }
  if (node.result) {
    const took = formatSpan(node.result.at - node.at);
    return (
      <Badge
        size="xs"
        variant={node.result.variant === 'failure' ? 'danger' : 'success'}
        className="tabular-nums"
      >
        {node.result.variant === 'failure'
          ? 'failure'
          : node.result.variant === 'void'
            ? 'done'
            : 'result'}{' '}
        in {took}
      </Badge>
    );
  }
  if (node.resultId !== undefined && node.endAt !== undefined) {
    if (attempt.isRunning) {
      return (
        <Badge size="xs" variant="info" className="gap-1">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-info-vivid" />
          waiting · #{node.resultId}
        </Badge>
      );
    }
    return (
      <Badge size="xs" className="border-dashed">
        no result in this attempt · #{node.resultId}
      </Badge>
    );
  }
  return null;
}

function ActionSummary({
  node,
  attempt,
}: {
  node: ActionNode;
  attempt: Attempt;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="shrink-0 text-xs font-medium text-secondary">
        {actionVerb(node)}
      </span>
      {node.name && (
        <span className="text-xs text-tertiary">“{node.name}”</span>
      )}
      <ActionSubject node={node} />
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <ActionStatus node={node} attempt={attempt} />
      </span>
    </div>
  );
}

function ActionPayloads({ node }: { node: ActionNode }) {
  return (
    <>
      <FailureDetail failure={node.carried?.failure} />
      {node.payload && <Payload payload={node.payload} />}
      <FailureDetail failure={node.result?.failure} />
      {node.result?.payload && (
        <Payload payload={node.result.payload} label="result" />
      )}
    </>
  );
}

export function NodeDetail({
  node,
  attempt,
}: {
  node: RecordNode;
  attempt: Attempt;
}) {
  if (node.type === 'span') {
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="text-2xs font-medium tracking-wide text-subtle uppercase">
            span
          </span>
          <span className="font-medium text-primary">{node.name}</span>
          <Fact label="started">
            {`${formatOffset(node.startAt - attempt.startAt)} into attempt ${attempt.attempt}`}
          </Fact>
          <span className="ml-auto">
            <SpanStatus span={node} />
          </span>
        </div>
        <FailureDetail failure={node.failure} />
        {node.value && <Payload payload={node.value} label="span value" />}
      </div>
    );
  }
  if (node.type === 'result') {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-tertiary">result #{node.resultId} received</span>
        <Fact label="at">
          {`${formatOffset(node.at - attempt.startAt)} into attempt ${attempt.attempt}`}
        </Fact>
        <Badge size="xs" className="ml-auto">
          {node.result?.variant ?? 'value'}
        </Badge>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <ActionSummary node={node} attempt={attempt} />
      <span className="text-2xs text-muted tabular-nums">
        {formatOffset(node.at - attempt.startAt)} into attempt {attempt.attempt}
      </span>
      {node.kind === 'AtomicGroup' ? (
        node.members &&
        node.members.length > 0 && (
          <ul className="flex flex-col gap-1.5 rounded-lg border border-tint bg-category-2/5 px-2 py-1.5">
            {node.members.map((member) => (
              <li key={member.key} className="flex min-w-0 flex-col gap-1">
                <div className="flex min-w-0 items-center gap-2">
                  <RowIcon name={actionIcon(member)} tone={nodeTone(member)} />
                  <div className="min-w-0 flex-1">
                    <ActionSummary node={member} attempt={attempt} />
                  </div>
                </div>
                <ActionPayloads node={member} />
              </li>
            ))}
          </ul>
        )
      ) : (
        <ActionPayloads node={node} />
      )}
    </div>
  );
}

export function AttemptDetail({ attempt }: { attempt: Attempt }) {
  const time = attempt.started ? attempt.startAt : attempt.endAt;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-baseline gap-1">
          <span className="text-subtle">
            {attempt.started ? 'started at' : 'ended at'}
          </span>
          <DateTooltip
            date={new Date(time)}
            title={attempt.started ? 'Started' : 'Ended'}
          >
            <span className="font-medium text-tertiary tabular-nums">
              {formatTime(time)}
            </span>
          </DateTooltip>
        </span>
        {attempt.started && (
          <Fact label={attempt.isRunning ? 'running for' : 'lasted'}>
            {formatSpan(attempt.endAt - attempt.startAt)}
          </Fact>
        )}
        <Fact label="actions">{String(attempt.actionCount)}</Fact>
      </div>
      <FailureDetail failure={attempt.ended?.outcome?.failure} />
      {attempt.nodes.length === 0 && (
        <p className="text-xs text-subtle">
          {attempt.started
            ? 'No recorded actions in this attempt.'
            : 'This attempt ended before the handler started: nothing ran.'}
        </p>
      )}
    </div>
  );
}
