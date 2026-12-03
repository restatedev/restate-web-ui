import {
  DropdownItem,
  DropdownMenu,
  DropdownSection,
  DropdownSeparator,
} from '@restate/ui-dropdown';
import {
  DateRangeCalendar,
  type DateRangeCalendarValue,
  FormFieldInput,
} from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import {
  QueryClause,
  type QueryClauseDateRangeValue,
  type QueryClauseType,
  formatRelativeDateFilter,
  isValidDateBound,
  resolveDateBound,
} from '@restate/ui-query-builder';
import {
  isRelativeTime,
  parseRelativeTime,
  type RelativeTime,
} from '@restate/util-humantime';
import { formatTimeZoneName } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { type ComponentProps, useRef, useState } from 'react';
import { Autocomplete, Input, SearchField } from 'react-aria-components';
import {
  type DateBound,
  type DateRangeBound,
  type ParsedDateInput,
  formatDateInput,
  getLastInstant,
  parseDateInput,
  parseDurationInput,
  pickCalendarDay,
} from './dateInput';

type RelativeOperation = 'AFTER' | 'BEFORE';
type RelativeValue = { operation: RelativeOperation; value: RelativeTime };
type RangeTexts = { start: string; end: string };

const QUICK_RANGES: Record<RelativeOperation, RelativeTime[]> = {
  AFTER: ['now-15m', 'now-1h', 'now-24h', 'now-7d'],
  BEFORE: ['now-1h', 'now-1d'],
};

const styles = tv({
  slots: {
    body: 'flex flex-col sm:flex-row',
    quick: 'flex flex-col sm:w-56',
    search: 'flex items-center gap-2 border-b px-3',
    searchInput:
      'h-10 min-w-0 flex-auto border-0! bg-transparent px-0! text-sm text-primary shadow-none! ring-0! outline-none! placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden',
    empty: 'px-3 py-3 text-xs text-muted',
    custom:
      'flex flex-col gap-2 border-t p-3 sm:w-62 sm:border-t-0 sm:border-l',
    note: 'text-xs text-muted',
    calendar: 'mt-1',
  },
});

const TYPED_PREFIXES: Record<RelativeOperation, RegExp> = {
  AFTER: /^(?:last|past)\s+/i,
  BEFORE: /^older\s+than\s+/i,
};

interface DateFilterEditorProps {
  clause: QueryClause<QueryClauseType>;
  onUpdate?: (clause: QueryClause<QueryClauseType>) => void;
  onApply: VoidFunction;
}

export function DateFilterEditor({
  clause,
  onUpdate,
  onApply,
}: DateFilterEditorProps) {
  const { body } = styles();

  return (
    <DropdownSection title={clause.label}>
      <div className={body()}>
        <QuickRanges
          label={clause.label}
          current={getRelativeValue(clause)}
          onPick={({ operation, value }) => {
            onUpdate?.(
              new QueryClause(clause.schema, {
                ...clause.value,
                operation,
                value,
              }),
            );
            onApply();
          }}
        />
        <CustomRange
          range={getRange(clause)}
          onChange={(range) => onUpdate?.(withRange(clause, range))}
        />
      </div>
    </DropdownSection>
  );
}

function QuickRanges({
  label,
  current,
  onPick,
}: {
  label: string;
  current?: RelativeValue;
  onPick: (value: RelativeValue) => void;
}) {
  const { quick, search, searchInput, empty } = styles();
  const [query, setQuery] = useState('');
  const groups = (['AFTER', 'BEFORE'] as const)
    .map((operation) => ({
      operation,
      values: getQuickValues(operation, query, current),
    }))
    .filter(({ values }) => values.length > 0);
  const selectedKeys = groups.flatMap(({ operation, values }) =>
    values
      .filter(
        (value) =>
          current?.operation === operation &&
          getDuration(value) === getDuration(current.value),
      )
      .map((value) => getKey({ operation, value })),
  );

  return (
    <div className={quick()}>
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        <SearchField
          autoFocus
          aria-label="Search time ranges"
          className={search()}
        >
          <Icon name={IconName.Search} size="sm" tone="subtle" />
          <Input
            placeholder="Search or type 45m, 3d"
            className={searchInput()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
              }
            }}
          />
        </SearchField>
        <DropdownMenu
          selectable
          aria-label={`${label} time ranges`}
          selectedItems={selectedKeys}
          shouldCloseOnSelect={false}
          escapeKeyBehavior="none"
          onSelect={(key) => {
            const value = parseKey(key);
            if (value) {
              onPick(value);
            }
          }}
        >
          {groups.flatMap(({ operation, values }, index) => [
            ...(index > 0
              ? [<DropdownSeparator key={`${operation}:separator`} />]
              : []),
            ...values.map((value) => (
              <DropdownItem
                key={getKey({ operation, value })}
                value={getKey({ operation, value })}
              >
                {formatRelativeDateFilter(operation, value)}
              </DropdownItem>
            )),
          ])}
        </DropdownMenu>
        {groups.length === 0 && (
          <p className={empty()}>No matching range. Try 45m, 6h or 3d.</p>
        )}
      </Autocomplete>
    </div>
  );
}

function CustomRange({
  range,
  onChange,
}: {
  range: QueryClauseDateRangeValue;
  onChange: (range: QueryClauseDateRangeValue) => void;
}) {
  const { custom, note, calendar } = styles();
  const [openedAt] = useState(() => new Date());
  const [editing, setEditing] = useState<DateRangeBound>('start');
  const [changed, setChanged] = useState<DateRangeBound>('end');
  const [shown, setShown] = useState({ start: false, end: false });
  const endInputRef = useRef<HTMLInputElement>(null);
  const example = getExampleDate(openedAt);
  const formatted = {
    start: formatDateInput(range.start),
    end: formatDateInput(range.end),
  };
  const [edit, setEdit] = useState({ formatted, texts: formatted });
  let texts = edit.texts;
  if (
    edit.formatted.start !== formatted.start ||
    edit.formatted.end !== formatted.end
  ) {
    texts = {
      start: isSameText(edit.texts.start, formatted.start, 'start')
        ? edit.texts.start
        : formatted.start,
      end: isSameText(edit.texts.end, formatted.end, 'end')
        ? edit.texts.end
        : formatted.end,
    };
    setEdit({ formatted, texts });
  }
  const errors = getRangeErrors(texts, range, example, changed);
  const calendarRange = toCalendarRange(range, openedAt.getTime());

  const commit = () => {
    if (
      !errors.start &&
      !errors.end &&
      (texts.start !== formatted.start || texts.end !== formatted.end)
    ) {
      onChange(getTypedRange(texts, range));
    }
  };

  const change = (bound: DateRangeBound, text: string) => {
    const nextTexts = { ...texts, [bound]: text };
    const nextErrors = getRangeErrors(nextTexts, range, example, bound);
    setEdit((current) => ({ ...current, texts: nextTexts }));
    setChanged(bound);
    setShown((current) => ({
      start: current.start && Boolean(nextErrors.start),
      end: current.end && Boolean(nextErrors.end),
    }));
  };

  const fieldProps = (
    bound: DateRangeBound,
  ): ComponentProps<typeof FormFieldInput> => {
    const error = shown[bound] ? errors[bound] : undefined;
    return {
      value: texts[bound],
      isInvalid: Boolean(error),
      errorMessage: error,
      onFocus: () => setEditing(bound),
      onBlur: () => {
        setShown((current) => ({
          ...current,
          [bound]: Boolean(errors[bound]),
        }));
        commit();
      },
      onChange: (text: string) => change(bound, text),
      onKeyDown: (event) => {
        if (
          event.key !== 'Enter' ||
          !(event.target instanceof HTMLInputElement)
        ) {
          event.continuePropagation();
          return;
        }
        event.preventDefault();
        if (errors.start || errors.end) {
          setShown({ start: Boolean(errors.start), end: Boolean(errors.end) });
          return;
        }
        commit();
        const { form } = event.target;
        setTimeout(() => form?.requestSubmit());
      },
    };
  };

  return (
    <div className={custom()}>
      <FormFieldInput
        label="From"
        placeholder="Any time"
        {...fieldProps('start')}
      />
      <FormFieldInput
        ref={endInputRef}
        label="To"
        placeholder="now"
        {...fieldProps('end')}
      />
      <p className={note()}>
        {`Times in ${Intl.DateTimeFormat().resolvedOptions().timeZone} (${formatTimeZoneName(openedAt, 'shortOffset')})`}
      </p>
      <DateRangeCalendar
        aria-label={editing === 'start' ? 'From day' : 'To day'}
        value={
          editing === 'start' || isValidDateBound(range.end)
            ? calendarRange[editing]
            : null
        }
        range={calendarRange}
        maxValue={openedAt}
        onChange={(day) => {
          onChange(pickCalendarDay(getTypedRange(texts, range), editing, day));
          setEditing('end');
          setTimeout(() => endInputRef.current?.focus());
        }}
        className={calendar()}
      />
    </div>
  );
}

function getTypedRange(
  texts: RangeTexts,
  range: QueryClauseDateRangeValue,
): QueryClauseDateRangeValue {
  return {
    start: readBound(texts.start, 'start', range.start),
    end: readBound(texts.end, 'end', range.end),
  };
}

function readBound(text: string, bound: DateRangeBound, current?: DateBound) {
  const parsed = parseDateInput(text, bound);
  if (!parsed || text.trim() === formatDateInput(current)) {
    return current;
  }
  return getBound(parsed);
}

function isSameText(text: string, formatted: string, bound: DateRangeBound) {
  return formatDateInput(getBound(parseDateInput(text, bound))) === formatted;
}

function getRangeErrors(
  texts: RangeTexts,
  range: QueryClauseDateRangeValue,
  example: string,
  changed: DateRangeBound,
): Partial<RangeTexts> {
  const unreadable = `Can't read this. Try now-6h, 3d or ${example}.`;
  const parsedStart = parseDateInput(texts.start, 'start');
  const parsedEnd = parseDateInput(texts.end, 'end');
  if (!parsedStart || !parsedEnd) {
    return {
      start: parsedStart ? undefined : unreadable,
      end: parsedEnd ? undefined : unreadable,
    };
  }
  if (parsedStart.kind === 'now') {
    return { start: 'Must be before now.' };
  }
  const { start, end } = getTypedRange(texts, range);
  const now = Date.now();
  const startTime =
    start === undefined ? undefined : resolveDateBound(start, now);
  const endTime = end === undefined ? now : resolveDateBound(end, now);
  if (startTime === undefined || startTime < endTime) {
    return {};
  }
  return changed === 'start'
    ? { start: 'Must be before To.' }
    : { end: 'Must be after From.' };
}

function getBound(parsed?: ParsedDateInput): DateBound | undefined {
  return parsed?.kind === 'value' ? parsed.value : undefined;
}

function getExampleDate(value: Date) {
  const date = new Date(value);
  date.setHours(9, 0, 0, 0);
  return formatDateInput(date);
}

function getDuration(value: RelativeTime) {
  return parseRelativeTime(value)?.ms ?? 0;
}

function getKey({ operation, value }: RelativeValue) {
  return `${operation}:${value}`;
}

function parseKey(key: string): RelativeValue | undefined {
  const [operation, value] = key.split(':');
  if (
    (operation === 'AFTER' || operation === 'BEFORE') &&
    isRelativeTime(value)
  ) {
    return { operation, value };
  }
  return undefined;
}

function getTypedValues(
  operation: RelativeOperation,
  query: string,
): RelativeTime[] | undefined {
  const other = operation === 'AFTER' ? 'BEFORE' : 'AFTER';
  if (TYPED_PREFIXES[other].test(query.trim())) {
    return undefined;
  }
  const text = query.trim().replace(TYPED_PREFIXES[operation], '');
  const amount = Number(text);
  if (/^\d+$/.test(text) && Number.isSafeInteger(amount) && amount > 0) {
    return [`now-${amount}m`, `now-${amount}h`, `now-${amount}d`];
  }
  const typed = parseDurationInput(text);
  return typed ? [typed] : undefined;
}

function getQuickValues(
  operation: RelativeOperation,
  query: string,
  current?: RelativeValue,
) {
  const typed = getTypedValues(operation, query);
  if (typed) {
    return typed;
  }
  const presets =
    current?.operation === operation
      ? [...QUICK_RANGES[operation], current.value]
      : QUICK_RANGES[operation];
  const byDuration = new Map<number, RelativeTime>();
  for (const value of presets) {
    if (!byDuration.has(getDuration(value))) {
      byDuration.set(getDuration(value), value);
    }
  }
  const text = query.trim().toLowerCase();
  return Array.from(byDuration.entries())
    .sort(([a], [b]) => a - b)
    .map(([, value]) => value)
    .filter((value) =>
      formatRelativeDateFilter(operation, value).toLowerCase().includes(text),
    );
}

function getRelativeValue(
  clause: QueryClause<QueryClauseType>,
): RelativeValue | undefined {
  const { operation, value } = clause.value;
  if (
    (operation === 'AFTER' || operation === 'BEFORE') &&
    isRelativeTime(value)
  ) {
    return { operation, value };
  }
  return undefined;
}

function getRange(
  clause: QueryClause<QueryClauseType>,
): QueryClauseDateRangeValue {
  const { operation, value } = clause.value;
  if (value instanceof Date || isRelativeTime(value)) {
    return operation === 'BEFORE' ? { end: value } : { start: value };
  }
  if (
    value != null &&
    typeof value === 'object' &&
    ('start' in value || 'end' in value)
  ) {
    return value;
  }
  return {};
}

function withRange(
  clause: QueryClause<QueryClauseType>,
  { start, end }: QueryClauseDateRangeValue,
) {
  if (start && end) {
    return new QueryClause(clause.schema, {
      ...clause.value,
      operation: 'BETWEEN',
      value: { start, end },
    });
  }
  if (end) {
    return new QueryClause(clause.schema, {
      ...clause.value,
      operation: 'BEFORE',
      value: end,
    });
  }
  return new QueryClause(clause.schema, {
    ...clause.value,
    operation: 'AFTER',
    value: start,
  });
}

function toCalendarRange(
  { start, end }: QueryClauseDateRangeValue,
  now: number,
): DateRangeCalendarValue {
  const startDate = isValidDateBound(start)
    ? new Date(resolveDateBound(start, now))
    : undefined;
  if (isValidDateBound(end)) {
    return { start: startDate, end: new Date(getLastInstant(end, now)) };
  }
  return { start: startDate, end: startDate ? new Date(now) : undefined };
}
