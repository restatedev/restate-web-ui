import { ReactNode } from 'react';
import { Input, Label, TextField } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Chip, ChipGroup, ChipSegment } from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

export interface PanelTableQuickOpenScope {
  value: string;
  onChange: (value: string) => void;
}

export interface PanelTableQuickOpenProps {
  ariaLabel: string;
  label: string;
  iconName: IconName;
  inputLabel: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onOpen: VoidFunction;
  isValid: boolean;
  disabled?: boolean;
  scope?: PanelTableQuickOpenScope;
}

export function PanelTableQuickOpen({
  ariaLabel,
  label,
  iconName,
  inputLabel,
  placeholder,
  value,
  onChange,
  onOpen,
  isValid,
  disabled = false,
  scope,
}: PanelTableQuickOpenProps) {
  return (
    <form
      aria-label={ariaLabel}
      className="@container/goto flex w-full min-w-0 items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (isValid) onOpen();
      }}
    >
      <span className="flex shrink-0 items-center gap-1.5 font-medium text-secondary">
        <Icon name={iconName} size="sm" tone="subtle" />
        <span className="@max-[28rem]/goto:sr-only">{label}</span>
      </span>
      <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-strong/80" />
      <ChipGroup className="w-full max-w-xl flex-1 items-center">
        {scope && (
          <Chip
            left="straight"
            right="angled"
            size="lg"
            className="w-full focus-within:outline-none [&>[data-chip-segment]]:flex-1"
            containerClassName="w-48 min-w-24 @max-[35rem]/goto:w-28 has-[input[data-focused=true]]:[--chip-border-color:var(--border-color-accent-strong)] has-[input[data-focus-visible=true]]:filter-[drop-shadow(0_0_2px_--theme(--border-color-accent-strong/35%))]"
          >
            <ChipSegment className="w-full bg-muted pr-0 pl-1.5">
              <span className="inline-flex h-4 shrink-0 items-center rounded border border-strong/80 bg-surface/80 px-1 text-[0.5625rem] leading-none font-semibold tracking-[0.02em] text-muted">
                SCOPE
              </span>
              <TextField
                className="flex min-w-0 flex-1 items-center"
                isDisabled={disabled}
                value={scope.value}
                onChange={scope.onChange}
              >
                <Label className="sr-only">Scope (optional)</Label>
                <Input
                  placeholder="optional"
                  className="h-full w-full min-w-0 border-0 bg-transparent py-0 pr-3 pl-0 font-mono text-xs text-secondary outline-none placeholder:font-sans placeholder:text-subtle focus:ring-0 focus:outline-hidden disabled:text-subtle"
                />
              </TextField>
            </ChipSegment>
          </Chip>
        )}
        <Chip
          left={scope ? 'angled' : 'straight'}
          right="straight"
          size="lg"
          className="w-full shadow-none focus-within:outline-none [&>[data-chip-segment]]:flex-1"
          containerClassName="max-w-80 min-w-28 flex-1 has-[input[data-focused=true]]:[--chip-border-color:var(--border-color-accent-strong)] has-[input[data-focus-visible=true]]:filter-[drop-shadow(0_0_2px_--theme(--border-color-accent-strong/35%))]"
        >
          <ChipSegment className="w-full bg-surface pr-0 pl-3">
            <Icon name={iconName} size="sm" tone="subtle" />
            <TextField
              className="flex min-w-0 flex-1 items-center"
              isDisabled={disabled}
              isRequired
              value={value}
              onChange={onChange}
            >
              <Label className="sr-only">{inputLabel}</Label>
              <Input
                placeholder={placeholder}
                className="h-full w-full min-w-0 border-0 bg-transparent py-0 pr-2.5 pl-0 font-mono text-xs text-secondary outline-none placeholder:font-sans placeholder:text-subtle focus:ring-0 focus:outline-hidden disabled:text-subtle"
              />
            </TextField>
          </ChipSegment>
        </Chip>
        <HoverTooltip content={label} className="ml-1 shrink-0">
          <Button
            type="submit"
            variant="primary"
            aria-label={label}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-0"
            disabled={disabled || !isValid}
          >
            <Icon name={IconName.ArrowRight} size="xs" />
          </Button>
        </HoverTooltip>
      </ChipGroup>
    </form>
  );
}

const quickOpenCaptionStyles = tv({
  slots: {
    root: 'flex min-w-0 flex-col gap-1',
    bar: 'flex h-9 w-full shrink-0 items-center rounded-xl bg-emphasis/30 px-2.5 text-xs supports-[-moz-appearance:none]:bg-emphasis/40',
  },
  variants: {
    placement: {
      table: { root: 'mx-4 mt-11 mb-1' },
      toolbar: {
        bar: '[scrollbar-width:none] overflow-x-auto overflow-y-hidden',
      },
    },
  },
  defaultVariants: { placement: 'table' },
});

export interface PanelTableQuickOpenCaptionProps {
  notice?: ReactNode;
  placement?: 'table' | 'toolbar';
  className?: string;
  children: ReactNode;
}

export function PanelTableQuickOpenCaption({
  notice,
  placement,
  className,
  children,
}: PanelTableQuickOpenCaptionProps) {
  const s = quickOpenCaptionStyles({ placement });
  return (
    <div data-panel-table-quick-open-caption className={s.root({ className })}>
      {notice}
      <div className={s.bar()}>{children}</div>
    </div>
  );
}
