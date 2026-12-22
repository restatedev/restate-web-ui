import { InvocationId } from '@restate/features-invocation-route';
import { formatDateTime, formatDurations } from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    nullValue: 'font-mono text-2xs text-subtle',
    idBox: 'flex max-w-full min-w-0 align-top',
    relative: 'text-muted',
    json: 'mt-0.5 max-h-96 overflow-auto rounded-lg bg-subtle p-2 font-mono text-xs leading-5 whitespace-pre-wrap text-secondary',
    text: 'block max-h-96 overflow-y-auto whitespace-pre-wrap',
  },
});

export const INVOCATION_ID = /^inv_[0-9A-Za-z]+$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function DateField({ value }: { value: string }) {
  const s = styles();
  const since = useDurationSinceLastSnapshot();
  const date = new Date(value);
  const { isPast, ...parts } = since(date);
  const duration = formatDurations(parts);
  return (
    <span>
      {formatDateTime(date, 'system')}
      <span className={s.relative()}>
        {' · '}
        {isPast ? `${duration} ago` : `in ${duration}`}
      </span>
    </span>
  );
}

function asJson(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return undefined;
  }
}

export function FieldValue({ value }: { value: unknown }) {
  const s = styles();
  if (value === null || value === undefined) {
    return <span className={s.nullValue()}>NULL</span>;
  }
  if (typeof value === 'string') {
    if (INVOCATION_ID.test(value)) {
      return (
        <span className={s.idBox()}>
          <InvocationId id={value} density="fit" truncateInMiddle />
        </span>
      );
    }
    if (ISO_UTC.test(value)) {
      return <DateField value={value} />;
    }
    const json = asJson(value);
    if (json) {
      return <pre className={s.json()}>{json}</pre>;
    }
    return <span className={s.text()}>{value}</span>;
  }
  if (typeof value === 'object') {
    return <pre className={s.json()}>{JSON.stringify(value, null, 2)}</pre>;
  }
  return <span className="tabular-nums">{String(value)}</span>;
}
