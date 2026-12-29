import { Scope } from '@restate/features-vqueue-ui';
import {
  Chip,
  ChipGroup,
  ChipSegment,
  type ChipGroupDensity,
  type ChipGroupVariant,
} from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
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
    serviceLink:
      'inline-flex max-w-full min-w-0 no-underline transition-[filter] hover:brightness-[0.98] pressed:brightness-[0.96]',
    chip: 'max-w-full text-xs font-medium text-tertiary',
    group: '',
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
    isTight: {
      true: {
        group:
          'inline-grid auto-cols-[minmax(0,max-content)] grid-flow-col [&>*]:max-w-none!',
      },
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
  serviceHref?: string;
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
  serviceHref,
  showScope = true,
  showService = true,
}: WorkflowRunTargetProps) {
  const { service, id, scope } = identity;
  const hasVisibleScope = showScope && Boolean(scope);
  const resolvedDensity =
    density ?? (variant === 'header' ? 'default' : 'compact');
  const copyText = formatWorkflowRunIdentity(identity);
  const {
    serviceLink,
    chip,
    group,
    service: serviceStyle,
    workflowId,
    icon,
  } = targetStyles({
    showService,
    hasLeadingScope: hasVisibleScope,
    isTight: resolvedDensity === 'tight',
  });
  const serviceChip = (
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
  );

  return (
    <TruncateWithTooltip
      tooltipContent={copyText}
      copyText={copyText}
      alwaysShow={hasVisibleScope}
      overflowVisible
    >
      <ChipGroup
        variant={variant}
        density={resolvedDensity}
        href={!showService || !serviceHref ? href : undefined}
        aria-label={href ? `Workflow run ${copyText}` : undefined}
        className={group({ className: containerClassName })}
      >
        {hasVisibleScope && (
          <Scope value={scope} className={className} relationship="target" />
        )}
        {showService &&
          (serviceHref ? (
            <Link
              href={serviceHref}
              aria-label={`Open ${service} service`}
              variant="secondary"
              className={serviceLink()}
            >
              {serviceChip}
            </Link>
          ) : (
            serviceChip
          ))}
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
      </ChipGroup>
    </TruncateWithTooltip>
  );
}
