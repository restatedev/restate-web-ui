import {
  type CalendarDate,
  fromDate,
  getLocalTimeZone,
  toCalendarDate,
  today,
} from '@internationalized/date';
import { Button } from '@restate/ui-button';
import { focusRing } from '@restate/ui-focus';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import {
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  Heading,
} from 'react-aria-components';

const styles = tv({
  slots: {
    root: 'flex w-fit flex-col gap-1',
    header: 'flex items-center justify-between gap-2',
    heading: 'text-sm font-semibold text-primary',
    navigation: 'flex items-center gap-0.5',
    grid: 'border-separate border-spacing-y-0.5',
    headerCell: 'pb-1 text-2xs font-medium text-subtle',
  },
});

const cellStyles = tv({
  extend: focusRing,
  base: 'flex size-8 cursor-default items-center justify-center text-xs text-primary tabular-nums outline-offset-0 forced-color-adjust-none',
  variants: {
    isInRange: {
      false: 'rounded-lg hover:bg-tint pressed:bg-tint-strong',
      true: 'bg-accent-subtle text-accent-strong',
    },
    isEdge: {
      true: 'bg-accent text-inverse hover:bg-accent pressed:bg-accent',
    },
    isRangeStart: {
      true: 'rounded-l-lg',
    },
    isRangeEnd: {
      true: 'rounded-r-lg',
    },
    isOutsideMonth: {
      true: 'text-faint',
    },
    isToday: {
      true: 'font-semibold underline decoration-2 underline-offset-4',
    },
    isDisabled: {
      true: 'text-faint hover:bg-transparent',
    },
  },
});

export interface DateRangeCalendarValue {
  start?: Date;
  end?: Date;
}

export interface DateRangeCalendarProps {
  value?: Date | null;
  range?: DateRangeCalendarValue;
  maxValue?: Date;
  onChange?: (value: Date) => void;
  'aria-label'?: string;
  className?: string;
}

function toLocalCalendarDate(value?: Date | null) {
  return value && !Number.isNaN(value.valueOf())
    ? toCalendarDate(fromDate(value, getLocalTimeZone()))
    : undefined;
}

function isSameDay(a?: CalendarDate, b?: CalendarDate) {
  return Boolean(a && b && a.compare(b) === 0);
}

export function DateRangeCalendar({
  value,
  range,
  maxValue,
  onChange,
  className,
  ...props
}: DateRangeCalendarProps) {
  const { root, header, heading, navigation, grid, headerCell } = styles();
  const todayDate = today(getLocalTimeZone());
  const selectedDate = toLocalCalendarDate(value);
  const start = toLocalCalendarDate(range?.start);
  const end = toLocalCalendarDate(range?.end);
  const first = start ?? end;
  const last = end ?? start;

  return (
    <Calendar
      aria-label={props['aria-label'] ?? 'Date'}
      value={selectedDate ?? null}
      maxValue={toLocalCalendarDate(maxValue)}
      defaultFocusedValue={selectedDate ?? last ?? todayDate}
      onChange={(date) => onChange?.(date.toDate(getLocalTimeZone()))}
      className={root({ className })}
    >
      <div className={header()}>
        <Heading className={heading()} />
        <div className={navigation()}>
          <Button slot="previous" variant="icon" size="sm">
            <Icon name={IconName.ChevronLeft} size="sm" />
          </Button>
          <Button slot="next" variant="icon" size="sm">
            <Icon name={IconName.ChevronRight} size="sm" />
          </Button>
        </div>
      </div>
      <CalendarGrid className={grid()} weekdayStyle="short">
        <CalendarGridHeader>
          {(day) => (
            <CalendarHeaderCell className={headerCell()}>
              {day}
            </CalendarHeaderCell>
          )}
        </CalendarGridHeader>
        <CalendarGridBody>
          {(date) => (
            <CalendarCell
              date={date}
              className={({ isOutsideMonth, isDisabled, isFocusVisible }) =>
                cellStyles({
                  isInRange: Boolean(
                    first &&
                    last &&
                    date.compare(first) >= 0 &&
                    date.compare(last) <= 0,
                  ),
                  isEdge: isSameDay(date, start) || isSameDay(date, end),
                  isRangeStart: isSameDay(date, first),
                  isRangeEnd: isSameDay(date, last),
                  isOutsideMonth,
                  isDisabled,
                  isFocusVisible,
                  isToday: date.compare(todayDate) === 0,
                })
              }
            />
          )}
        </CalendarGridBody>
      </CalendarGrid>
    </Calendar>
  );
}
