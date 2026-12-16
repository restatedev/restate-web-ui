import { Icon, IconName } from '@restate/ui-icons';
import { HintTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { ReactNode } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

const styles = tv({
  slots: {
    list: 'grid w-full grid-cols-[0.9fr_1.1fr] gap-x-1 gap-y-0.5 rounded-xl border border-default bg-surface p-[3px]',
    option:
      'group flex min-h-7 cursor-default items-center gap-1.5 rounded-lg px-1.5 py-1 text-0.5xs text-secondary outline-focus select-none hover:bg-muted focus-visible:outline-2 pointer-coarse:min-h-9 selected:bg-accent-subtle selected:font-medium selected:text-accent-strong',
    check: 'invisible group-selected:visible',
  },
  variants: {
    unpaired: { true: { list: '[&>:first-child]:col-span-2' } },
  },
});

interface RadioGridProps<T extends string> {
  label: string;
  value: T | null;
  options: { value: T; label: string; hint?: ReactNode }[];
  autoFocus?: boolean;
  onChange: (value: T) => void;
}

export function RadioGrid<T extends string>({
  label,
  value,
  options,
  autoFocus,
  onChange,
}: RadioGridProps<T>) {
  const s = styles({ unpaired: options.length % 2 !== 0 });
  return (
    <RadioGroup
      aria-label={label}
      className={s.list()}
      value={value}
      onChange={(next) => {
        const option = options.find((option) => option.value === next);
        if (option) onChange(option.value);
      }}
    >
      {options.map((option) => (
        <HintTooltip key={option.value} hint={option.hint} placement="bottom">
          <Radio
            value={option.value}
            autoFocus={autoFocus && value === option.value}
            className={s.option()}
          >
            <Icon name={IconName.Check} size="sm" className={s.check()} />
            <span>{option.label}</span>
          </Radio>
        </HintTooltip>
      ))}
    </RadioGroup>
  );
}
