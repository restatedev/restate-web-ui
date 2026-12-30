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
  formatWorkflowRunIdentity,
  type WorkflowRunIdentity,
} from './identity';

const targetStyles = tv({
  slots: {
    chip: 'max-w-full text-xs font-medium text-tertiary',
    service: 'max-w-[18rem] pl-1.5 font-medium text-tertiary',
    workflowId: 'max-w-[28rem] font-mono text-[90%] text-muted',
    icon: 'h-3.5 w-3.5 shrink-0 text-subtle',
  },
  variants: {
    showService: {
      true: {},
      false: {
        workflowId: 'pl-1.5 font-sans text-xs font-medium text-tertiary',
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
        workflowId: 'pl-2',
      },
    },
  ],
});

export interface WorkflowRunTargetProps {
  identity: WorkflowRunIdentity;
  className?: string;
  containerClassName?: string;
  variant?: ChipGroupVariant;
  density?: ChipGroupDensity;
  href?: string;
  showScope?: boolean;
  showService?: boolean;
}

export function WorkflowRunTarget({
  identity,
  className,
  containerClassName,
  variant,
  density,
  href,
  showScope = true,
  showService = true,
}: WorkflowRunTargetProps) {
  const { service, id, scope } = identity;
  const hasVisibleScope = showScope && Boolean(scope);
  const resolvedDensity =
    density ?? (variant === 'header' ? 'default' : 'compact');
  const copyText = formatWorkflowRunIdentity(identity);
  const {
    chip,
    service: serviceStyle,
    workflowId,
    icon,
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
        aria-label={href ? `Workflow run ${copyText}` : undefined}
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
              <Icon name={IconName.Box} className={icon()} />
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
            className={workflowId()}
          >
            <Icon name={IconName.Workflow} className={icon()} />
            {id ? (
              <TruncateTooltipTrigger>
                <TruncateMiddle text={id} monospace={showService} />
              </TruncateTooltipTrigger>
            ) : (
              <>&nbsp;</>
            )}
            {href && (
              <Icon
                name={IconName.ChevronRight}
                size="sm"
                tone="subtle"
                className="-mr-1"
              />
            )}
          </ChipSegment>
        </Chip>
      </ScopedChipGroup>
    </TruncateWithTooltip>
  );
}
