import { useId, type Key, type ReactNode } from 'react';
import {
  SelectionIndicator,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';
import { Icon, type IconName } from '@restate/ui-icons';
import { HintTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const groupStyles = tv({
  base: 'isolate',
  variants: {
    size: {
      sm: 'inline-flex shrink-0 items-center gap-0.5 rounded-[0.5625rem] bg-tint-subtle p-[3px] shadow-[inset_0_0_0_0.5px_--theme(--box-shadow-color-default/10%),inset_0_1px_2px_0_--theme(--box-shadow-color-default/6%)]',
      md: 'relative flex max-w-full gap-0 rounded-xl border-[0.5px] border-tint-subtle bg-tint-subtle shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-default/3%)]',
      icon: 'inline-flex shrink-0 items-center',
    },
    wrap: { true: 'max-w-full shrink flex-wrap' },
    hasDescriptions: { true: 'max-w-full shrink flex-wrap items-stretch' },
  },
  defaultVariants: { size: 'sm' },
});

const itemStyles = tv({
  base: 'relative isolate outline-offset-2 outline-focus focus-visible:outline-2',
  variants: {
    size: {
      sm: 'rounded-md px-2.5 py-px text-0.5xs font-medium transition-colors duration-150',
      md: 'flex min-h-0 cursor-default items-baseline justify-center gap-1.5 rounded-xl px-3 py-1.5 font-sans text-xs whitespace-nowrap transition forced-color-adjust-none [-webkit-tap-highlight-color:transparent]',
      icon: 'flex h-7 w-7 cursor-default items-center justify-center rounded-lg transition-colors duration-150',
    },
    isSelected: {
      true: 'text-primary',
      false: '',
    },
    wrap: { true: 'whitespace-nowrap' },
    hasDescription: {
      true: 'flex flex-col items-start px-2.5 py-1 text-left',
    },
  },
  compoundVariants: [
    {
      size: 'sm',
      isSelected: false,
      className: 'text-muted hover:text-primary',
    },
    {
      size: 'md',
      isSelected: false,
      className: 'text-tertiary hover:text-primary pressed:text-primary',
    },
    {
      size: 'icon',
      isSelected: false,
      className: 'text-subtle hover:text-secondary',
    },
    { size: 'icon', isSelected: true, className: 'text-secondary' },
  ],
  defaultVariants: { size: 'sm' },
});

const indicatorStyles = tv({
  base: 'absolute inset-0 -z-10 motion-safe:transition-[translate,width,height] motion-safe:duration-300 motion-safe:ease-out',
  variants: {
    size: {
      sm: 'rounded-md bg-raised shadow-[0_1px_2px_0_--theme(--box-shadow-color-default/12%),0_0_0_0.5px_--theme(--box-shadow-color-default/16%)]',
      md: 'rounded-xl border border-tint bg-raised shadow-xs',
      icon: 'rounded-lg bg-tint',
    },
  },
  defaultVariants: { size: 'sm' },
});

export type SegmentedControlSize = 'sm' | 'md';

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  description?: string;
  hint?: ReactNode;
  count?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  options: SegmentedControlOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  size?: SegmentedControlSize;
  wrap?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  size,
  wrap,
  className,
}: SegmentedControlProps<T>) {
  const id = useId();
  const look = options.some((option) => option.icon) ? 'icon' : size;
  const hasDescriptions = options.some((option) => option.description);
  const onSelectionChange = (keys: Set<Key>) => {
    const [key] = keys;
    const option = options.find((option) => option.value === key);
    if (option && option.value !== value) {
      onChange(option.value);
    }
  };

  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={value ? [value] : []}
      onSelectionChange={onSelectionChange}
      className={groupStyles({ size: look, wrap, hasDescriptions, className })}
    >
      {options.map((option) => {
        const descriptionId = `${id}-${option.value}`;
        return (
          <HintTooltip
            key={option.value}
            hint={option.hint ?? (option.icon && option.label)}
            placement="bottom"
          >
            <ToggleButton
              id={option.value}
              aria-label={
                option.description || option.icon ? option.label : undefined
              }
              aria-describedby={option.description ? descriptionId : undefined}
              className={({ isSelected }) =>
                itemStyles({
                  size: look,
                  isSelected,
                  wrap,
                  hasDescription: Boolean(option.description),
                })
              }
            >
              <SelectionIndicator className={indicatorStyles({ size: look })} />
              {option.icon ? (
                <Icon name={option.icon} size="md" />
              ) : (
                <span>{option.label}</span>
              )}
              {option.count}
              {option.description && (
                <span
                  id={descriptionId}
                  className="text-2xs font-normal text-muted"
                >
                  {option.description}
                </span>
              )}
            </ToggleButton>
          </HintTooltip>
        );
      })}
    </ToggleButtonGroup>
  );
}
