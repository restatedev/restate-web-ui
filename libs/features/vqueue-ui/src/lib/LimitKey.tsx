import { Chip, ChipSegment } from '@restate/ui-chip';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import {
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    root: 'inline-flex w-fit max-w-full min-w-0 align-middle',
    chip: 'max-w-full bg-raised font-mono text-tertiary',
    segment: 'max-w-full px-1.5',
    nestedSegment: 'text-muted',
    icon: 'h-3.5 w-3.5 shrink-0 text-subtle',
    copy: '-mr-1 ml-0.5 shrink-0 p-1 [&_svg]:h-2.5 [&_svg]:w-2.5',
  },
  variants: {
    variant: {
      default: {
        segment: 'pr-1',
      },
      table: {
        root: 'w-full',
        icon: 'size-3',
        segment: 'gap-0.5',
        nestedSegment: 'px-1.5',
      },
    },
    hasNestedSegment: {
      true: {
        chip: [
          '[&>[data-chip-segment]:first-child]:shrink',
          '[&>[data-chip-segment]:last-child]:shrink-[2]',
        ],
        segment: 'pr-2.5',
      },
    },
    hasChevron: {
      true: {
        nestedSegment: 'pr-1',
      },
    },
  },
  compoundVariants: [
    {
      variant: 'table',
      hasNestedSegment: true,
      class: {
        chip: '[&>[data-chip-segment]:last-child]:min-w-[min(2.75rem,40%)]',
        segment: 'pr-1.5',
      },
    },
  ],
  defaultVariants: {
    variant: 'default',
  },
});

export interface LimitKeyProps {
  value?: string;
  variant?: 'default' | 'table';
  className?: string;
  relationship?: 'scope';
  showCopy?: boolean;
  showChevron?: boolean;
  showTooltip?: boolean;
}

export function LimitKey({
  value,
  variant = 'default',
  className,
  relationship,
  showCopy = variant !== 'table',
  showChevron = false,
  showTooltip = true,
}: LimitKeyProps) {
  if (!value) return null;

  const separatorIndex = value.indexOf('/');
  const firstLevel =
    separatorIndex === -1 ? value : value.slice(0, separatorIndex);
  const secondLevel =
    separatorIndex === -1 ? undefined : value.slice(separatorIndex + 1);
  const { root, chip, segment, nestedSegment, icon, copy } = styles({
    variant,
    hasNestedSegment: secondLevel !== undefined,
    hasChevron: showChevron,
  });
  const copyButton = showCopy ? (
    <Copy copyText={value} className={copy()} />
  ) : null;

  const chipContent = (
    <Chip
      left={relationship === 'scope' ? 'angled' : 'straight'}
      size={variant === 'table' ? 'sm' : 'md'}
      className={chip()}
    >
      <ChipSegment className={segment()}>
        <Icon name={IconName.LimitKey} className={icon()} />
        <TruncateTooltipTrigger>{firstLevel}</TruncateTooltipTrigger>
        {secondLevel === undefined && copyButton}
        {secondLevel === undefined && showChevron && (
          <Icon name={IconName.ChevronRight} className={icon()} />
        )}
      </ChipSegment>
      {secondLevel !== undefined && (
        <ChipSegment tone="subtle" className={nestedSegment()}>
          <TruncateTooltipTrigger>{secondLevel}</TruncateTooltipTrigger>
          {copyButton}
          {showChevron && (
            <Icon name={IconName.ChevronRight} className={icon()} />
          )}
        </ChipSegment>
      )}
    </Chip>
  );

  return (
    <span
      className={root({ className })}
      data-limit-key={value}
      data-limit-key-relationship={relationship}
    >
      {showTooltip ? (
        <TruncateWithTooltip
          tooltipContent={value}
          copyText={value}
          hideCopy={!showCopy && variant !== 'table'}
          overflowVisible
        >
          {chipContent}
        </TruncateWithTooltip>
      ) : (
        chipContent
      )}
    </span>
  );
}
