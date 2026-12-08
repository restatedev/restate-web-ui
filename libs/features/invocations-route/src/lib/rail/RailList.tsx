import type { ReactNode } from 'react';
import { Button } from '@restate/ui-button';
import { Checkbox } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { formatCount } from './model';

const countStyles = tv({
  base: 'min-w-5 shrink-0 rounded border px-1 text-right text-2xs leading-4 font-medium tabular-nums',
  variants: {
    tone: {
      neutral: 'border-transparent text-muted',
      empty: 'border-transparent font-normal text-subtle',
      warning: 'border-warning-strong/20 bg-warning-subtle text-warning-strong',
      danger: 'border-danger-strong/10 bg-danger-subtle text-danger-strong',
    },
    isLoading: {
      true: 'animate-pulse border-transparent bg-emphasis text-transparent',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type RailCountTone = 'neutral' | 'empty' | 'warning' | 'danger';

export function RailCount({
  value,
  tone,
  isLoading,
  placeholder,
}: {
  value?: string;
  tone?: RailCountTone;
  isLoading?: boolean;
  placeholder?: string;
}) {
  if (isLoading) {
    return (
      <span aria-hidden className={countStyles({ isLoading })}>
        {placeholder ?? value ?? '000'}
      </span>
    );
  }
  if (value === undefined) return null;
  return <span className={countStyles({ tone })}>{value}</span>;
}

const newCountStyles = tv({
  base: 'ml-1.5 text-2xs leading-none font-medium text-info-strong tabular-nums',
});

export function RailNewCount({ count }: { count: number }) {
  return (
    <span
      className={newCountStyles()}
      title={`${formatCount(count)} more since this list loaded`}
    >
      +{formatCount(count)}
      <span className="sr-only"> since this list loaded</span>
    </span>
  );
}

const INFO_OPEN_DELAY = 700;
const INFO_CLOSE_DELAY = 100;

export function InfoButton({
  info,
  label = 'About these counts',
}: {
  info: string;
  label?: string;
}) {
  return (
    <Tooltip delay={INFO_OPEN_DELAY} closeDelay={INFO_CLOSE_DELAY}>
      <TooltipTrigger>
        <Button variant="icon" size="2xs" aria-label={label}>
          <Icon name={IconName.Info} size="xs" tone="subtle" />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{info}</TooltipContent>
    </Tooltip>
  );
}

const sectionStyles = tv({
  slots: {
    root: 'flex shrink-0 flex-col overflow-hidden rounded-xl border border-default bg-surface shadow-xs',
    head: 'flex h-[35px] shrink-0 items-center justify-between gap-3 border-b border-default bg-linear-to-b from-(--sheen-emphasis)/70 to-muted/80 px-3 shadow-[inset_0_2px_0_0_--theme(--box-shadow-color-edge/95%)]',
    heading: 'flex min-w-0 items-center gap-1.5',
    title: 'min-w-0 truncate text-xs font-semibold text-secondary',
    body: 'flex min-w-0 flex-col p-1',
  },
});

export function RailSection({
  title,
  info,
  action,
  summary,
  children,
}: {
  title: string;
  info?: string;
  action?: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const s = sectionStyles();
  return (
    <section className={s.root()}>
      <div className={s.head()}>
        <div className={s.heading()}>
          <h3 className={s.title()}>{title}</h3>
          {info && !summary && <InfoButton info={info} />}
        </div>
        {summary}
        {summary && info && <InfoButton info={info} />}
        {action}
      </div>
      <div className={s.body()}>{children}</div>
    </section>
  );
}

const checkStyles = tv({
  slots: {
    row: 'flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-lg border border-transparent pr-2 pl-1 text-0.5xs text-primary hover:bg-tint-subtle',
    label: 'min-w-0 flex-1 truncate leading-4',
  },
  variants: {
    isStrong: { true: { row: 'font-medium' } },
    isEmpty: { true: { row: 'text-muted' } },
  },
});

export function RailCheckRow({
  label,
  title,
  count,
  leading,
  isSelected,
  isIndeterminate,
  isStrong,
  isEmpty,
  onChange,
}: {
  label: ReactNode;
  title?: string;
  count?: ReactNode;
  leading?: ReactNode;
  isSelected: boolean;
  isIndeterminate?: boolean;
  isStrong?: boolean;
  isEmpty?: boolean;
  onChange: (isSelected: boolean) => void;
}) {
  const s = checkStyles({ isStrong, isEmpty: isEmpty && !isSelected });
  return (
    <Checkbox
      size="sm"
      isSelected={isSelected}
      isIndeterminate={isIndeterminate}
      onChange={onChange}
      className={s.row()}
    >
      {leading}
      <span className={s.label()} title={title}>
        {label}
      </span>
      {count}
    </Checkbox>
  );
}
