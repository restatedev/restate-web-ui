import { Scope } from '@restate/features-vqueue-ui';
import {
  Chip,
  ChipGroup,
  ChipSegment,
  ChipKeyText,
  isShortChipKey,
  type ChipGroupDensity,
  type ChipGroupVariant,
} from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import {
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
    service: 'max-w-[18rem] pl-1.5 font-medium text-tertiary',
    workflowId: 'max-w-[28rem] font-mono text-[90%] text-muted',
    icon: 'h-3.5 w-3.5 shrink-0 text-subtle',
    chevron: '-mr-1',
    workflowIdChip: '',
    container: '',
  },
  variants: {
    isShortId: {
      true: { workflowIdChip: 'shrink-0' },
      false: {
        workflowIdChip:
          'min-w-31 shrink-[9999] @max-[15rem]/target:min-w-28 @max-[13rem]/target:min-w-23',
      },
    },
    isFit: {
      true: {
        container: '@container/target w-full',
      },
      false: {},
    },
    showService: {
      true: {},
      false: {
        workflowId: 'pl-1.5 font-medium text-tertiary',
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
      isFit: true,
      showService: true,
      class: {
        chevron: '@max-[15rem]/target:hidden',
        icon: '@max-[13rem]/target:hidden',
      },
    },
    {
      isFit: true,
      showService: false,
      class: {
        chevron: '@max-[10rem]/target:hidden',
        icon: '@max-[8rem]/target:hidden',
      },
    },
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
  showService = true,
}: WorkflowRunTargetProps) {
  const { service, id, scope } = identity;
  const hasVisibleScope = Boolean(scope);
  const isFit = density === 'fit';
  const resolvedDensity = isFit
    ? 'tight'
    : (density ?? (variant === 'header' ? 'default' : 'compact'));
  const copyText = formatWorkflowRunIdentity(identity);
  const {
    serviceLink,
    chip,
    service: serviceStyle,
    workflowId,
    icon,
    chevron,
    workflowIdChip,
    container,
  } = targetStyles({
    showService,
    isShortId: isShortChipKey(id),
    isFit,
    hasLeadingScope: hasVisibleScope,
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
      containerClassName={container()}
      overflowVisible
    >
      <ChipGroup
        variant={variant}
        density={resolvedDensity}
        href={!showService || !serviceHref ? href : undefined}
        aria-label={href ? `Workflow run ${copyText}` : undefined}
        className={containerClassName}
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
          containerClassName={workflowIdChip()}
        >
          <ChipSegment
            tone={showService ? 'subtle' : 'raised'}
            className={workflowId()}
          >
            <Icon name={IconName.Workflow} className={icon()} />
            <ChipKeyText value={id} />
            {href && (
              <Icon
                name={IconName.ChevronRight}
                size="sm"
                tone="subtle"
                className={chevron()}
              />
            )}
          </ChipSegment>
        </Chip>
      </ChipGroup>
    </TruncateWithTooltip>
  );
}
