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
    root: 'inline-flex max-w-full min-w-0 items-center align-middle',
    chip: 'max-w-full text-xs font-medium text-tertiary',
    segment: 'max-w-[22rem] pl-1 font-mono text-[90%] text-tertiary',
    inline:
      'inline-flex max-w-full min-w-0 items-center gap-1 font-mono text-[90%] text-tertiary',
    label:
      'inline-flex h-4 shrink-0 items-center rounded border border-strong/80 bg-raised/80 px-1 font-sans text-[0.5625rem] leading-none font-semibold tracking-[0.02em] text-muted',
    labelText: 'inline-flex h-full items-center',
    relationship: 'h-px w-3 shrink-0 bg-strong',
    copy: '-mr-1 ml-0.5 shrink-0 p-1 [&_svg]:h-2.5 [&_svg]:w-2.5',
    chevron: 'h-3.5 w-3.5 shrink-0 text-subtle',
  },
  variants: {
    presentation: {
      chip: {},
      inline: {
        root: 'shrink-0',
      },
    },
    variant: {
      default: {},
      table: {
        root: 'w-full',
        label: 'h-3.5 min-w-3.5 justify-center px-0.5',
      },
    },
    hasCopy: {
      true: {
        segment: 'pr-1',
      },
    },
    hasChevron: {
      true: {
        segment: 'pr-1',
      },
    },
    angledLeft: {
      true: {
        segment: 'pl-2',
      },
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

export type ScopePresentation = 'chip' | 'inline';
export type ScopeRelationship = 'target' | 'rule';
export type ScopeLabelVariant = 'full' | 'compact';
export type ScopeVariant = 'default' | 'table';

export interface ScopeProps {
  value?: string;
  icon?: IconName;
  iconClassName?: string;
  className?: string;
  containerClassName?: string;
  segmentClassName?: string;
  presentation?: ScopePresentation;
  relationship?: ScopeRelationship;
  labelVariant?: ScopeLabelVariant;
  variant?: ScopeVariant;
  showCopy?: boolean;
  showLabel?: boolean;
  showChevron?: boolean;
  left?: 'straight' | 'angled';
  href?: string;
  'aria-label'?: string;
}

export function Scope({
  value,
  icon,
  iconClassName,
  className,
  containerClassName,
  segmentClassName,
  presentation = 'chip',
  relationship,
  variant = 'default',
  labelVariant = variant === 'table' ? 'compact' : 'full',
  showCopy = false,
  showLabel = true,
  showChevron = false,
  left,
  href,
  'aria-label': ariaLabel,
}: ScopeProps) {
  if (!value) return null;

  const {
    root,
    chip,
    segment,
    inline,
    label,
    labelText,
    relationship: relationshipStyle,
    copy,
    chevron,
  } = styles({
    presentation,
    variant,
    hasCopy: showCopy,
    hasChevron: showChevron,
    angledLeft: left === 'angled',
  });
  const content = (
    <>
      {icon && <Icon aria-hidden name={icon} className={iconClassName} />}
      {showLabel && (
        <span className={label()}>
          <span
            aria-hidden={labelVariant === 'compact' ? true : undefined}
            className={labelText()}
          >
            {labelVariant === 'compact' ? 'S' : 'SCOPE'}
          </span>
          {labelVariant === 'compact' && <span className="sr-only">Scope</span>}
        </span>
      )}
      <TruncateTooltipTrigger>{value || <>&nbsp;</>}</TruncateTooltipTrigger>
      {showCopy && <Copy copyText={value} className={copy()} />}
      {showChevron && (
        <Icon name={IconName.ChevronRight} className={chevron()} />
      )}
    </>
  );
  const chipContent = (
    <Chip
      left={left}
      right={relationship ? 'angled' : 'straight'}
      size={variant === 'table' ? 'sm' : 'lg'}
      className={chip({ className })}
      href={href}
      aria-label={ariaLabel}
    >
      <ChipSegment
        tone="muted"
        className={segment({ className: segmentClassName })}
      >
        {content}
      </ChipSegment>
    </Chip>
  );

  return (
    <span
      className={root({ className: containerClassName })}
      data-scope={value}
      data-scope-relationship={relationship}
    >
      {presentation === 'chip' ? (
        variant === 'table' ? (
          <TruncateWithTooltip
            tooltipContent={value}
            copyText={value}
            overflowVisible
          >
            {chipContent}
          </TruncateWithTooltip>
        ) : (
          chipContent
        )
      ) : (
        <span className={inline({ className })}>{content}</span>
      )}
      {presentation === 'inline' && relationship && (
        <span
          aria-hidden="true"
          className={relationshipStyle()}
          data-scope-connector
        />
      )}
    </span>
  );
}
