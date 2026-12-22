import {
  isRelativeTime,
  parseRelativeTime,
  type ParsedRelativeTime,
  type RelativeTime,
  type RelativeTimeUnit,
} from '@restate/util-humantime';
import {
  formatDateRange,
  formatDayRange,
  formatPlurals,
  formatShortDate,
  formatShortDateTime,
} from '@restate/util-intl';

export type QueryClauseType =
  | 'CUSTOM_STRING'
  | 'KEY_VALUE'
  | 'STRING'
  | 'STRING_LIST'
  | 'NUMBER'
  | 'DATE';
export type QueryClauseOperationId =
  | 'EQUALS'
  | 'NOT_EQUALS'
  | 'IN'
  | 'NOT_IN'
  | 'BEFORE'
  | 'AFTER'
  | 'BETWEEN'
  | 'LESS_THAN'
  | 'GREATER_THAN'
  | 'CONTAINS'
  | 'NOT_CONTAINS'
  | 'IS NULL'
  | 'IS NOT NULL';

interface Option<T extends string> {
  value: T;
  label: string;
  description?: string;
}

export type QueryClauseOperation = Option<QueryClauseOperationId>;
export type QueryClauseOption = Option<string>;
export type QueryClauseRelativeDateValue = RelativeTime;
export type QueryClauseDateBound = Date | QueryClauseRelativeDateValue;
export type QueryClauseDateRangeValue = {
  start?: QueryClauseDateBound;
  end?: QueryClauseDateBound;
};
export interface QueryClauseSchema<T extends QueryClauseType> {
  id: string;
  label: string;
  operations: QueryClauseOperation[];
  type: T;
  group?: string;
  fieldPrefix?: string;
  loadOptions?: () => Promise<QueryClauseOption[]>;
  options?: QueryClauseOption[];
  metadata?: Record<string, unknown>;
}
export type QueryClauseValue<T extends QueryClauseType> = T extends 'STRING'
  ? string
  : T extends 'CUSTOM_STRING'
    ? string
    : T extends 'KEY_VALUE'
      ? string
      : T extends 'NUMBER'
        ? number
        : T extends 'STRING_LIST'
          ? string[]
          : T extends 'DATE'
            ? Date | QueryClauseDateRangeValue | QueryClauseRelativeDateValue
            : never;

export function queryClauseOperationRequiresValue(
  operation?: QueryClauseOperationId,
) {
  return !['IS NULL', 'IS NOT NULL'].includes(operation as string);
}

export class QueryClause<T extends QueryClauseType> {
  get id() {
    return this.schema.id;
  }

  get name() {
    return this.schema.id;
  }

  get label() {
    if (this.type === 'CUSTOM_STRING') {
      return this.fieldValue;
    }
    if (this.type === 'KEY_VALUE') {
      return this.value.fieldValue
        ? `${this.schema.fieldPrefix ?? ''}${this.value.fieldValue}`
        : this.schema.label;
    }
    return this.schema.label;
  }

  get textValue() {
    if (this.type === 'CUSTOM_STRING') {
      return this.fieldValue;
    }
    if (this.type === 'KEY_VALUE') {
      return this.value.fieldValue
        ? `${this.schema.fieldPrefix ?? ''}${this.value.fieldValue}`
        : this.schema.label;
    }
    return this.schema.label;
  }

  get type() {
    return this.schema.type;
  }

  get allowCustomValue() {
    return this.type === 'CUSTOM_STRING';
  }

  get operations() {
    return this.schema.operations;
  }

  get group() {
    return this.schema.group;
  }

  get hasImplicitOperation() {
    const [only] = this.operations;
    return (
      this.type === 'DATE' ||
      (this.operations.length === 1 &&
        only?.label === 'is' &&
        only.value === this.value.operation)
    );
  }

  get operationLabel() {
    if (this.hasImplicitOperation) {
      return undefined;
    }
    return this.schema.operations.find(
      (op) => op.value === this.value.operation,
    )?.label;
  }

  get valueLabel() {
    const value = this.value.value;
    if (this.type === 'DATE') {
      return formatDateClauseValue(
        this.value.operation,
        value as QueryClauseValue<'DATE'> | undefined,
      );
    }
    if (typeof value === 'number' || typeof value === 'string') {
      const valueOption = this.options?.find((opt) => opt.value === value);
      return valueOption?.label ?? String(value);
    }
    if (Array.isArray(value)) {
      return value
        .map((v) => this.options?.find((opt) => opt.value === v)?.label ?? v)
        .join(', ');
    }
    return '';
  }

  private _options?: QueryClauseOption[];
  private _disabled = false;
  get options() {
    return this._options;
  }

  get isValid() {
    if (this.type === 'KEY_VALUE' && !this.value.fieldValue) {
      return false;
    }
    if (this.type === 'DATE') {
      return isValidDateClauseValue(
        this.value.operation,
        this.value.value as QueryClauseValue<'DATE'> | undefined,
      );
    }
    if (Array.isArray(this.value.value)) {
      return this.value.value.length > 0;
    } else {
      return (
        !queryClauseOperationRequiresValue(this.value.operation) ||
        (this.value.value !== undefined &&
          this.value.value !== null &&
          this.value.value !== '')
      );
    }
  }

  get isAllSelected() {
    const selected = this.value.value;
    return Boolean(
      this.type === 'STRING_LIST' &&
      this.options &&
      this.options.length > 1 &&
      Array.isArray(selected) &&
      selected.length === this.options.length &&
      this.options.every(({ value }) => selected.includes(value)),
    );
  }

  get isNothingSelected() {
    if (this.type === 'STRING_LIST') {
      return Boolean(
        this.options &&
        Array.isArray(this.value.value) &&
        this.value.value.length === 0,
      );
    }
    return false;
  }

  get disabled() {
    return this._disabled;
  }

  get fieldValue() {
    return this.value.fieldValue ?? this.schema.id;
  }

  constructor(
    public readonly schema: QueryClauseSchema<T>,
    public readonly value: {
      operation?: QueryClauseOperationId;
      value?: QueryClauseValue<T>;
      fieldValue?: string;
    } = { operation: schema.operations[0]?.value, value: undefined },
  ) {
    this._options = schema.options;
    this._disabled = Boolean(
      schema.type === 'STRING_LIST' &&
      schema.options &&
      schema.options.length === 0,
    );
    this.schema
      .loadOptions?.()
      ?.then((opts) => {
        this._options = opts;
        this._disabled = schema.type === 'STRING_LIST' && opts.length === 0;
      })
      // eslint-disable-next-line @typescript-eslint/no-empty-function
      .catch(() => {});
  }

  toString() {
    if (
      queryClauseOperationRequiresValue(this.value.operation) &&
      (this.value.value === undefined ||
        this.value.value === null ||
        this.value.value === '')
    ) {
      return undefined;
    }
    return JSON.stringify({
      operation: this.value.operation,
      ...(typeof this.value.value !== 'undefined' && {
        value: this.value.value,
      }),
    });
  }

  static fromJSON(schema: QueryClauseSchema<QueryClauseType>, value: string) {
    try {
      const parsedValue = JSON.parse(value) as {
        operation?: QueryClauseOperationId;
        value?: number | string | string[] | SerializedDateRangeValue;
        fieldValue?: string;
      };
      return new QueryClause(schema, {
        operation: parsedValue.operation,
        value: getValue(schema.type, parsedValue.value),
        fieldValue: parsedValue.fieldValue,
      });
    } catch {
      return new QueryClause(schema);
    }
  }
}

type SerializedDateRangeValue = {
  start?: string;
  end?: string;
};

function isDateRangeValue(value: unknown): value is QueryClauseDateRangeValue {
  return (
    value != null &&
    typeof value === 'object' &&
    ('start' in value || 'end' in value)
  );
}

function isSerializedDateRangeValue(
  value: unknown,
): value is SerializedDateRangeValue {
  return (
    value != null &&
    typeof value === 'object' &&
    ('start' in value || 'end' in value)
  );
}

function isValidDate(value: Date) {
  return !Number.isNaN(value.getTime());
}

function getValue(
  type: QueryClauseType,
  value?: number | string | string[] | SerializedDateRangeValue,
) {
  if (type === 'CUSTOM_STRING' && typeof value === 'string') {
    return value;
  }
  if (type === 'KEY_VALUE' && typeof value === 'string') {
    return value;
  }
  if (type === 'STRING' && typeof value === 'string') {
    return value;
  }
  if (type === 'NUMBER' && !isNaN(Number(value))) {
    return Number(value);
  }
  if (type === 'DATE') {
    return parseDateClauseValue(value);
  }
  if (
    type === 'STRING_LIST' &&
    Array.isArray(value) &&
    value.every((v) => typeof v === 'string')
  ) {
    return value;
  }
  return undefined;
}

function parseDateBound(value?: string): QueryClauseDateBound | undefined {
  if (!value) {
    return undefined;
  }
  return isRelativeTime(value) ? value : new Date(value);
}

export function parseDateClauseValue(
  value: unknown,
): QueryClauseValue<'DATE'> | undefined {
  if (value instanceof Date) {
    return isValidDate(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    return parseDateBound(value);
  }
  if (isSerializedDateRangeValue(value)) {
    return {
      start: parseDateBound(value.start),
      end: parseDateBound(value.end),
    };
  }
  return undefined;
}

export function isValidDateBound(
  value: unknown,
): value is QueryClauseDateBound {
  return value instanceof Date ? isValidDate(value) : isRelativeTime(value);
}

export function resolveDateBound(
  value: QueryClauseDateBound,
  now = Date.now(),
) {
  if (value instanceof Date) {
    return value.getTime();
  }
  return now - (parseRelativeTime(value)?.ms ?? Number.NaN);
}

function isValidDateClauseValue(
  operation?: QueryClauseOperationId,
  value?: QueryClauseValue<'DATE'>,
) {
  if (operation === 'BETWEEN') {
    if (
      !isDateRangeValue(value) ||
      !isValidDateBound(value.start) ||
      !isValidDateBound(value.end)
    ) {
      return false;
    }
    if (value.start instanceof Date !== value.end instanceof Date) {
      return true;
    }
    const now = Date.now();
    return (
      resolveDateBound(value.start, now) < resolveDateBound(value.end, now)
    );
  }
  return isValidDateBound(value);
}

const RELATIVE_TIME_UNIT_LABELS: Record<
  RelativeTimeUnit,
  { one: string; other: string }
> = {
  m: { one: 'minute', other: 'minutes' },
  h: { one: 'hour', other: 'hours' },
  d: { one: 'day', other: 'days' },
};

function formatParsedDuration({ amount, unit }: ParsedRelativeTime) {
  return `${amount} ${formatPlurals(amount, RELATIVE_TIME_UNIT_LABELS[unit])}`;
}

export function formatRelativeDuration(value: RelativeTime) {
  const relativeTime = parseRelativeTime(value);
  return relativeTime ? formatParsedDuration(relativeTime) : '';
}

export function formatRelativeDateFilter(
  operation: QueryClauseOperationId | undefined,
  value: RelativeTime,
) {
  const duration = formatRelativeDuration(value);
  if (!duration) {
    return '';
  }
  return operation === 'BEFORE' ? `Older than ${duration}` : `Last ${duration}`;
}

function isStartOfDay(value: Date) {
  return (
    value.getHours() === 0 &&
    value.getMinutes() === 0 &&
    value.getSeconds() === 0 &&
    value.getMilliseconds() === 0
  );
}

function getLastDay(end: Date) {
  if (isStartOfDay(end)) {
    return new Date(end.getTime() - 1);
  }
  return end.getHours() === 23 && end.getMinutes() === 59 ? end : undefined;
}

function formatDate(value: Date) {
  return isStartOfDay(value)
    ? formatShortDate(value)
    : formatShortDateTime(value);
}

function formatDateBound(value: QueryClauseDateBound) {
  return value instanceof Date
    ? formatDate(value)
    : `${formatRelativeDuration(value)} ago`;
}

function formatRelativeDateValue(
  operation: QueryClauseOperationId | undefined,
  value: RelativeTime,
) {
  const relativeTime = parseRelativeTime(value);
  if (!relativeTime) {
    return '';
  }
  if (operation === 'BEFORE') {
    return `more than ${formatParsedDuration(relativeTime)} ago`;
  }
  return relativeTime.amount === 1
    ? `in the last ${RELATIVE_TIME_UNIT_LABELS[relativeTime.unit].one}`
    : `in the last ${formatParsedDuration(relativeTime)}`;
}

export function formatDateClauseValue(
  operation?: QueryClauseOperationId,
  value?: QueryClauseValue<'DATE'>,
) {
  if (isRelativeTime(value)) {
    return formatRelativeDateValue(operation, value);
  }
  if (value instanceof Date) {
    const date = formatDate(value);
    if (!date) {
      return '';
    }
    return operation === 'BEFORE' ? `before ${date}` : `since ${date}`;
  }
  if (isDateRangeValue(value)) {
    const { start, end } = value;
    if (start instanceof Date && end instanceof Date) {
      const lastDay = getLastDay(end);
      return isStartOfDay(start) && lastDay && start < lastDay
        ? formatDayRange(start, lastDay)
        : formatDateRange(start, end);
    }
    if (start && end) {
      return `${formatDateBound(start)} – ${formatDateBound(end)}`;
    }
    if (start) {
      return start instanceof Date
        ? `since ${formatDateBound(start)}`
        : formatRelativeDateValue('AFTER', start);
    }
    if (end) {
      return end instanceof Date
        ? `before ${formatDateBound(end)}`
        : formatRelativeDateValue('BEFORE', end);
    }
  }
  return '';
}
