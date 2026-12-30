import type { ReactNode } from 'react';
import { Button } from '@restate/ui-button';
import { Checkbox } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

export interface RailInfoButtonProps {
  info: string;
  label?: string;
}

export function RailInfoButton({
  info,
  label = 'About these counts',
}: RailInfoButtonProps) {
  return (
    <Tooltip>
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
  variants: {
    variant: {
      default: {},
      filter: { title: 'text-0.5xs leading-4' },
    },
  },
});

export interface RailSectionProps {
  title: string;
  variant?: 'default' | 'filter';
  info?: string;
  action?: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
}

export function RailSection({
  title,
  variant = 'default',
  info,
  action,
  summary,
  children,
}: RailSectionProps) {
  const s = sectionStyles({ variant });
  return (
    <section className={s.root()}>
      <div className={s.head()}>
        <div className={s.heading()}>
          <h3 className={s.title()}>{title}</h3>
          {info && !summary && <RailInfoButton info={info} />}
        </div>
        {summary}
        {summary && info && <RailInfoButton info={info} />}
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
    size: { sm: { row: 'h-7' }, md: {} },
    isStrong: { true: { row: 'font-medium' } },
    isEmpty: { true: { row: 'text-muted' } },
  },
});

export interface RailCheckRowProps {
  size?: 'sm' | 'md';
  label: ReactNode;
  title?: string;
  count?: ReactNode;
  leading?: ReactNode;
  isSelected: boolean;
  isIndeterminate?: boolean;
  isStrong?: boolean;
  isEmpty?: boolean;
  onChange: (isSelected: boolean) => void;
}

export function RailCheckRow({
  size = 'md',
  label,
  title,
  count,
  leading,
  isSelected,
  isIndeterminate,
  isStrong,
  isEmpty,
  onChange,
}: RailCheckRowProps) {
  const s = checkStyles({ size, isStrong, isEmpty: isEmpty && !isSelected });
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
