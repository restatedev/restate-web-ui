import { InvocationId } from '@restate/features-invocation-route';
import { Target } from '@restate/features-service-target';
import { Deployment } from '@restate/features-deployment';
import { Cell } from '@restate/ui-table';
import { DateTooltip, TruncateWithTooltip } from '@restate/ui-tooltip';
import { formatDurations, formatNumber } from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { createContext, use } from 'react';

const iso8601UTCPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function isISODateString(str: string) {
  return iso8601UTCPattern.test(str);
}

const invocationIdPattern = /^inv_[0-9a-zA-Z]+$/;

function isInvocationIdString(str: string) {
  return invocationIdPattern.test(str);
}

type IntrospectionValueType = string | number | boolean | undefined | null;
type IntrospectionRow = Record<string, IntrospectionValueType>;

export const IntrospectionServicesContext = createContext<ReadonlySet<string>>(
  new Set(),
);

function isServiceColumn(col: string) {
  return col.includes('service_name') || col === 'name';
}

export type CellFormat = 'auto' | 'plain';

export function renderIntrospectionCell(
  col: string,
  row: IntrospectionRow,
  format: CellFormat = 'auto',
) {
  if (col === '__actions__') {
    return <Cell key={col} />;
  }

  const value = row[col];
  const isAuto = format === 'auto';
  const className =
    typeof value === 'string' &&
    (isInvocationIdString(value) || (isAuto && value.startsWith('dp_')))
      ? undefined
      : isAuto && typeof value === 'string' && isServiceColumn(col)
        ? 'pr-2'
        : isAuto && typeof value === 'string' && isISODateString(value)
          ? undefined
          : 'min-h-6';

  return (
    <Cell key={col} className={className}>
      <IntrospectionValue col={col} value={value} format={format} />
    </Cell>
  );
}

function IntrospectionValue({
  col,
  value,
  format,
}: {
  col: string;
  value: IntrospectionValueType | IntrospectionValueType[];
  format: CellFormat;
}) {
  const services = use(IntrospectionServicesContext);
  if (typeof value === 'string' && isInvocationIdString(value)) {
    return <InvocationId id={value} />;
  }
  if (format === 'plain') {
    const text = Array.isArray(value)
      ? value.map(String).join(', ')
      : value !== undefined
        ? String(value)
        : undefined;
    return (
      <TruncateWithTooltip
        size={text && (text.length > 100 || text.includes('\n')) ? 'lg' : 'sm'}
      >
        {text || <br />}
      </TruncateWithTooltip>
    );
  }

  if (typeof value === 'string' && value.startsWith('dp_')) {
    return (
      <Deployment
        deploymentId={value}
        className="m-0 max-w-full p-0 pr-0.5 text-inherit [&_a:before]:rounded-md"
        showEndpoint={false}
      />
    );
  }

  if (
    typeof value === 'string' &&
    isServiceColumn(col) &&
    services.has(value)
  ) {
    return (
      <Target
        target={value}
        showHandler={false}
        density="fit"
        className="w-full"
      />
    );
  }

  if (typeof value === 'string' && isISODateString(value)) {
    return <DateValue col={col} value={value} />;
  }

  const _formattedValue = Array.isArray(value)
    ? value.map((item) => formattedValue(item)).join(', \n')
    : value !== undefined
      ? formattedValue(String(value))
      : undefined;

  return (
    <TruncateWithTooltip
      size={
        typeof _formattedValue === 'string' &&
        (_formattedValue.length > 100 || _formattedValue.includes('\n'))
          ? 'lg'
          : 'sm'
      }
    >
      {_formattedValue ?? <br />}
    </TruncateWithTooltip>
  );
}

function DateValue({ col, value }: { col: string; value: string }) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const date = new Date(value);
  const { isPast, ...parts } = durationSinceLastSnapshot(date);
  const duration = formatDurations(parts);

  return (
    <>
      {!isPast && <span className="font-normal text-muted">in </span>}
      <DateTooltip date={date} title={col}>
        {duration}
      </DateTooltip>
      {isPast && <span className="font-normal text-muted"> ago</span>}
    </>
  );
}

function formattedValue(value?: IntrospectionValueType) {
  if (typeof value === 'string') {
    try {
      if (value.length < 10000) {
        const parsed = JSON.parse(value);
        if (parsed === Infinity) {
          throw new Error('cannot parse');
        }
        return JSON.stringify(parsed, null, 2);
      }
      return (
        value.slice(0, 10000) +
        ` … ${formatNumber(value.length - 10000, true)} more characters`
      );
    } catch (e) {
      return value;
    }
  }
  return value;
}
