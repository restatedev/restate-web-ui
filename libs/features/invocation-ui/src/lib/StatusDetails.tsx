import { Invocation } from '@restate/data-access-admin-api-spec';
import {
  addDurationToDate,
  formatCompactDateTime,
  formatCompactISODuration,
  formatNumber,
  formatOrdinals,
  formatRoundedDuration,
  normaliseDuration,
  parseISODuration,
} from '@restate/util-intl';
import { useSnapshotTime } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import { getLastStatusChange } from './StatusTimeline';
import {
  formatRetryLimit,
  getAttemptCount,
  getRetryAttempt,
  type RetryLimit,
  useRetryLimit,
} from './retryLimit';

const factTextStyles = tv({
  base: 'text-inverse',
  variants: { isMono: { true: 'font-mono break-all', false: '' } },
});

type Fact = {
  label: string;
  date?: string | Date;
  text?: string;
  late?: string;
  isMono?: boolean;
};

const SUMMARY: Record<Invocation['status'], string> = {
  new: 'Accepted and waiting to start',
  scheduled: 'Waits for its start time',
  ready: 'Can run now and waits for its turn',
  'backing-off': 'Waits to retry after a failed attempt',
  yielded: 'Gave its turn back and waits to run again',
  running: 'An attempt is running',
  suspended: 'Waits for a result, such as a call, a timer or a signal',
  paused: 'Held until someone resumes it',
  succeeded: 'Finished with a result',
  failed: 'Finished with an error',
  cancelled: 'Cancelled before it finished',
  killed: 'Stopped without running its cleanup',
};

function deployment(invocation: Invocation): Fact {
  return {
    label: 'Deployment',
    text:
      invocation.last_attempt_deployment_id ?? invocation.pinned_deployment_id,
    isMono: true,
  };
}

function isSameSecond(a?: string, b?: string) {
  return (
    !a || !b || Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 1000
  );
}

function attempts(label: string, count?: number): Fact {
  return { label, text: count ? formatNumber(count) : undefined };
}

function retainedUntil(invocation: Invocation): Fact {
  const retention = invocation.completion_retention;
  if (!invocation.completed_at || typeof retention !== 'string') {
    return { label: 'Kept until' };
  }
  const duration = normaliseDuration(parseISODuration(retention));
  const isZero = Object.values(duration).every((part) => !part);
  return {
    label: 'Kept until',
    date: isZero
      ? undefined
      : addDurationToDate(invocation.completed_at, duration),
    text: isZero ? 'Not kept after it finished' : undefined,
  };
}

function getFacts(invocation: Invocation, retryLimit?: RetryLimit): Fact[] {
  const lastChange = getLastStatusChange(invocation);
  switch (invocation.status) {
    case 'new':
      return [
        { label: 'Waiting since', date: invocation.inboxed_at ?? lastChange },
        { label: 'Created', date: invocation.created_at },
      ];
    case 'scheduled':
      return [
        {
          label: 'Starts',
          date: invocation.scheduled_start_at,
          late: 'waiting to run',
        },
        {
          label: 'Scheduled',
          date: invocation.scheduled_at ?? invocation.created_at,
        },
      ];
    case 'ready':
      return [
        { label: 'Ready since', date: lastChange },
        attempts('Attempts so far', getAttemptCount(invocation)),
        { label: 'Created', date: invocation.created_at },
      ];
    case 'backing-off':
      return [
        { label: 'Last failure', date: lastChange },
        {
          label: 'Next retry',
          date: invocation.next_retry_at,
          late: 'waiting to run',
        },
        ...(retryLimit
          ? []
          : [attempts('Failed attempts', getRetryAttempt(invocation))]),
        { label: 'First attempt', date: invocation.running_at },
        deployment(invocation),
      ];
    case 'yielded':
      return [
        { label: 'Yielded since', date: lastChange },
        attempts('Attempts so far', getAttemptCount(invocation)),
        { label: 'First attempt', date: invocation.running_at },
      ];
    case 'running': {
      const retryCount = invocation.retry_count ?? 0;
      const startedAt = invocation.last_start_at ?? invocation.running_at;
      return [
        {
          label:
            retryCount > 1
              ? `${formatOrdinals(retryCount)} attempt started`
              : 'Attempt started',
          date: startedAt,
        },
        {
          label: 'First attempt',
          date: isSameSecond(startedAt, invocation.running_at)
            ? undefined
            : invocation.running_at,
        },
        deployment(invocation),
      ];
    }
    case 'suspended':
      return [
        { label: 'Suspended since', date: invocation.modified_at },
        { label: 'First attempt', date: invocation.running_at },
        deployment(invocation),
      ];
    case 'paused':
      return [
        { label: 'Paused since', date: invocation.modified_at },
        attempts('Failed attempts', getRetryAttempt(invocation)),
        deployment(invocation),
      ];
    case 'succeeded':
    case 'failed':
    case 'cancelled':
    case 'killed':
      return [
        { label: 'Finished', date: invocation.completed_at },
        {
          label: 'Took',
          text: invocation.duration
            ? formatCompactISODuration(invocation.duration)
            : undefined,
        },
        attempts('Attempts', getAttemptCount(invocation)),
        retainedUntil(invocation),
      ];
    default:
      return [];
  }
}

function RelativeDate({
  date,
  late,
  now,
}: {
  date: string | Date;
  late?: string;
  now: number;
}) {
  const value = new Date(date);
  const offset = value.getTime() - now;
  const amount = formatRoundedDuration(Math.abs(offset), { relative: true });
  const relative =
    offset > 0
      ? `in ${amount}`
      : late
        ? `was due ${amount} ago, ${late}`
        : `${amount} ago`;
  return (
    <>
      <span className="text-inverse">{relative}</span>
      <span className="text-inverse-muted">
        {formatCompactDateTime(value, new Date(now))}
      </span>
    </>
  );
}

export function StatusDetails({ invocation }: { invocation: Invocation }) {
  const now = useSnapshotTime();
  const isBackingOff = invocation.status === 'backing-off';
  const limit = useRetryLimit(invocation, { enabled: isBackingOff });
  const retryLimit = isBackingOff ? limit : undefined;
  const facts = getFacts(invocation, retryLimit).filter(
    (fact) => fact.date || fact.text,
  );
  return (
    <div className="flex max-w-xs flex-col gap-2 py-1 break-normal">
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold text-inverse">
          {SUMMARY[invocation.status]}
        </p>
        {retryLimit && (
          <p className="text-inverse">{formatRetryLimit(retryLimit)}</p>
        )}
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {facts.map((fact) => (
            <div key={fact.label} className="contents">
              <dt className="text-inverse-tertiary">{fact.label}</dt>
              <dd className="flex min-w-0 flex-wrap gap-x-1.5">
                {fact.date ? (
                  <RelativeDate date={fact.date} late={fact.late} now={now} />
                ) : (
                  <span className={factTextStyles({ isMono: fact.isMono })}>
                    {fact.text}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
