import { ChipSegment } from '@restate/ui-chip';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import {
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { ScopeLinkChip } from './ScopeLinkChip';
import { ScopeMark } from './ScopeMark';
import { TargetDetails } from './TargetDetails';
import type { ScopeLinkFrom } from './useScopeLink';

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 items-center align-middle',
    chip: 'max-w-full text-xs font-medium text-tertiary',
    segment: 'max-w-[22rem] px-1.5 font-medium text-tertiary',
    copy: '-mr-1 ml-0.5 shrink-0 p-1 [&_svg]:h-2.5 [&_svg]:w-2.5',
  },
  variants: {
    variant: {
      default: {},
      table: { root: 'w-full' },
    },
    hasRelationship: {
      true: { segment: 'pr-2 pl-1.25' },
    },
    left: {
      straight: {},
      angled: { segment: 'pl-2' },
    },
  },
});

export type ScopeRelationship = 'target' | 'rule';
export type ScopeVariant = 'default' | 'table';

export interface ScopeProps {
  value?: string;
  icon?: IconName;
  iconClassName?: string;
  className?: string;
  containerClassName?: string;
  segmentClassName?: string;
  relationship?: ScopeRelationship;
  variant?: ScopeVariant;
  showCopy?: boolean;
  showChevron?: boolean;
  showTooltip?: boolean;
  left?: 'straight' | 'angled';
  linkFrom?: ScopeLinkFrom;
}

export function Scope({
  value,
  icon,
  iconClassName,
  className,
  containerClassName,
  segmentClassName,
  relationship,
  variant = 'default',
  showCopy = false,
  showChevron = false,
  showTooltip = variant === 'table',
  left,
  linkFrom,
}: ScopeProps) {
  if (!value) return null;

  const { root, chip, segment, copy } = styles({
    variant,
    left,
    hasRelationship: Boolean(relationship),
  });
  const scopeChip = (
    <ScopeLinkChip
      scope={value}
      linkFrom={linkFrom}
      left={left}
      right={relationship ? 'angled' : 'straight'}
      size={variant === 'table' ? 'sm' : 'lg'}
      className={chip({ className })}
    >
      <ChipSegment
        tone="scope"
        className={segment({ className: segmentClassName })}
      >
        {icon && <Icon aria-hidden name={icon} className={iconClassName} />}
        <ScopeMark />
        <TruncateTooltipTrigger>{value}</TruncateTooltipTrigger>
        {showCopy && <Copy copyText={value} className={copy()} />}
        {showChevron && (
          <Icon name={IconName.ChevronRight} size="sm" tone="subtle" />
        )}
      </ChipSegment>
    </ScopeLinkChip>
  );

  return (
    <span
      className={root({ className: containerClassName })}
      data-scope={value}
      data-scope-relationship={relationship}
    >
      {showTooltip ? (
        <TruncateWithTooltip
          tooltipContent={
            <TargetDetails items={[{ term: 'Scope', description: value }]} />
          }
          copyText={value}
          overflowVisible
          alwaysShow
        >
          {scopeChip}
        </TruncateWithTooltip>
      ) : (
        scopeChip
      )}
    </span>
  );
}
