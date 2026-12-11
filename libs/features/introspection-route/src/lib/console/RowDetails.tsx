import { useSearchParams } from 'react-router';
import { InvocationId } from '@restate/features-invocation-route';
import { Button } from '@restate/ui-button';
import { Card, CardHeader } from '@restate/ui-card';
import { EmptyState } from '@restate/ui-empty-state';
import { Heading } from '@restate/ui-heading';
import { Icon, IconName } from '@restate/ui-icons';
import {
  ComplementaryClose,
  ComplementaryHeader,
  ComplementaryWithSearchParam,
  useParamValue,
} from '@restate/ui-layout';
import { showSuccessNotification } from '@restate/ui-notification';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import {
  formatDateTime,
  formatDurations,
  formatNumber,
} from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';
import { tv } from '@restate/util-styles';
import type { RunOutcome } from './run';

export const ROW_PARAM = 'row';

const styles = tv({
  slots: {
    nullValue: 'font-mono text-2xs text-subtle',
    idBox: 'inline-flex max-w-full align-top',
    relative: 'text-muted',
    root: 'flex flex-col gap-3',
    title: 'px-1',
    list: 'flex flex-col py-1',
    field: 'flex min-w-0 flex-col gap-0.5 px-3 py-1.5',
    name: 'font-mono text-2xs text-subtle',
    value: 'min-w-0 text-xs [overflow-wrap:anywhere] text-secondary',
    json: 'mt-0.5 overflow-x-auto rounded-lg bg-subtle p-2 font-mono text-xs leading-5 whitespace-pre-wrap text-secondary',
    headerButton: 'flex h-7 w-7 items-center justify-center rounded-full p-0',
  },
});

function PanelButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: IconName;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const s = styles();
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          variant="secondary"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className={s.headerButton()}
        >
          <Icon name={icon} size="sm" />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{label}</TooltipContent>
    </Tooltip>
  );
}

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
    if (/^inv_\w+$/.test(value)) {
      return (
        <span className={s.idBox()}>
          <InvocationId id={value} />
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
    return <span>{value}</span>;
  }
  if (typeof value === 'object') {
    return <pre className={s.json()}>{JSON.stringify(value, null, 2)}</pre>;
  }
  return <span className="tabular-nums">{String(value)}</span>;
}

function RowPanel({ outcome }: { outcome?: RunOutcome }) {
  const s = styles();
  const index = Number(useParamValue());
  const [, setSearchParams] = useSearchParams();
  const rows = outcome?.rows ?? [];
  const row = rows[index];
  const columns = outcome?.columns ?? [];

  const go = (next: number) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set(ROW_PARAM, String(next));
        return params;
      },
      { preventScrollReset: true },
    );

  return (
    <>
      <ComplementaryHeader>
        <PanelButton
          label="Previous row"
          icon={IconName.ChevronUp}
          disabled={!row || index <= 0}
          onClick={() => go(index - 1)}
        />
        <PanelButton
          label="Next row"
          icon={IconName.ChevronDown}
          disabled={!row || index >= rows.length - 1}
          onClick={() => go(index + 1)}
        />
        <PanelButton
          label="Copy the row as JSON"
          icon={IconName.Copy}
          disabled={!row}
          onClick={() => {
            void navigator.clipboard
              .writeText(JSON.stringify(row, null, 2))
              .then(() => showSuccessNotification('Copied the row as JSON'));
          }}
        />
        <ComplementaryClose>
          <PanelButton label="Close" icon={IconName.X} />
        </ComplementaryClose>
      </ComplementaryHeader>
      {row ? (
        <div className={s.root()}>
          <Heading level={2} size="lg" className={s.title()}>
            Row {formatNumber(index + 1)}{' '}
            <span className="font-normal text-muted">
              of {formatNumber(rows.length)}
            </span>
          </Heading>
          <Card>
            <CardHeader title={`${columns.length} columns`} />
            <dl className={s.list()}>
              {columns.map((column) => (
                <div key={column} className={s.field()}>
                  <dt className={s.name()}>{column}</dt>
                  <dd className={s.value()}>
                    <FieldValue value={row[column]} />
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      ) : (
        <EmptyState
          icon={IconName.Rows3}
          title="Row not found"
          description="Run the query again and pick a row."
        />
      )}
    </>
  );
}

export function RowDetails({ outcome }: { outcome?: RunOutcome }) {
  return (
    <ComplementaryWithSearchParam paramName={ROW_PARAM}>
      <RowPanel outcome={outcome} />
    </ComplementaryWithSearchParam>
  );
}
