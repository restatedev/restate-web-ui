import { ScopedChipGroup } from '@restate/features-vqueue-ui';
import {
  Chip,
  ChipSegment,
  type ChipGroupDensity,
  type ChipGroupVariant,
} from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import {
  TruncateMiddle,
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import {
  formatVirtualObjectInstanceIdentity,
  type VirtualObjectInstanceIdentity,
} from './identity';

const targetStyles = tv({
  slots: {
    chip: 'max-w-full text-xs font-medium text-tertiary',
    service: 'max-w-[18rem] pl-1.5 font-medium text-tertiary',
    key: 'max-w-[28rem] font-mono text-[90%] text-muted',
    serviceIcon: 'h-3.5 w-3.5 shrink-0 text-subtle',
    instanceIcon: 'h-3.5 w-3.5 shrink-0 text-subtle',
    chevron: '-mr-1.5 h-3.5 w-3.5 shrink-0 text-subtle',
  },
  variants: {
    showService: {
      true: {},
      false: {
        key: 'pl-1.5 font-sans text-xs font-medium text-tertiary',
      },
    },
    hasLeadingScope: {
      true: {
        service: 'pl-2',
      },
      false: {},
    },
  },
  compoundVariants: [
    {
      showService: false,
      hasLeadingScope: true,
      class: {
        key: 'pl-2',
      },
    },
  ],
});

export interface VirtualObjectInstanceTargetProps {
  identity: VirtualObjectInstanceIdentity;
  className?: string;
  containerClassName?: string;
  variant?: ChipGroupVariant;
  density?: ChipGroupDensity;
  href?: string;
  showScope?: boolean;
  showService?: boolean;
  showKeyIcon?: boolean;
}

export function VirtualObjectInstanceTarget({
  identity,
  className,
  containerClassName,
  variant,
  density,
  href,
  showScope = true,
  showService = true,
  showKeyIcon = true,
}: VirtualObjectInstanceTargetProps) {
  const { service, key, scope } = identity;
  const hasVisibleScope = showScope && Boolean(scope);
  const resolvedDensity =
    density ?? (variant === 'header' ? 'default' : 'compact');
  const copyText = formatVirtualObjectInstanceIdentity(identity);
  const {
    chip,
    service: serviceStyle,
    key: keyStyle,
    serviceIcon,
    instanceIcon,
    chevron,
  } = targetStyles({
    showService,
    hasLeadingScope: hasVisibleScope,
  });

  return (
    <TruncateWithTooltip
      tooltipContent={copyText}
      copyText={copyText}
      alwaysShow={hasVisibleScope}
      overflowVisible
    >
      <ScopedChipGroup
        scope={hasVisibleScope ? scope : undefined}
        scopeClassName={className}
        variant={variant}
        density={resolvedDensity}
        href={href}
        aria-label={href ? `Virtual Object ${copyText}` : undefined}
        className={containerClassName}
      >
        {showService && (
          <Chip
            left={hasVisibleScope ? 'angled' : 'straight'}
            right="angled"
            size="lg"
            className={chip({ className })}
          >
            <ChipSegment tone="raised" className={serviceStyle()}>
              <Icon name={IconName.Box} className={serviceIcon()} />
              <TruncateTooltipTrigger>{service}</TruncateTooltipTrigger>
            </ChipSegment>
          </Chip>
        )}
        <Chip
          left={showService || hasVisibleScope ? 'angled' : 'straight'}
          right="straight"
          size="lg"
          className={chip({ className })}
        >
          <ChipSegment
            tone={showService ? 'subtle' : 'raised'}
            className={keyStyle()}
          >
            {showKeyIcon && (
              <Icon name={IconName.VirtualObject} className={instanceIcon()} />
            )}
            {key ? (
              <TruncateTooltipTrigger>
                <TruncateMiddle text={key} monospace={showService} />
              </TruncateTooltipTrigger>
            ) : (
              <>&nbsp;</>
            )}
            {href && (
              <Icon name={IconName.ChevronRight} className={chevron()} />
            )}
          </ChipSegment>
        </Chip>
      </ScopedChipGroup>
    </TruncateWithTooltip>
  );
}
