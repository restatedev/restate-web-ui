import { ChipGroup, type ChipGroupDensity } from '@restate/ui-chip';
import { IconName } from '@restate/ui-icons';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { LimitKey } from './LimitKey';
import { limitTargetChips, type LimitTargetVariant } from './limitTarget';
import { Scope } from './Scope';
import { TargetDetails } from './TargetDetails';

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 items-center align-middle',
    identity: 'min-w-0',
    identityIcon:
      'h-3.5 w-3.5 shrink-0 [&_path:first-child]:origin-[12px_14px] [&_path:first-child]:transition-transform',
  },
  variants: {
    variant: {
      default: {},
      header: {},
      table: { root: 'w-full' },
    },
    atCapacity: {
      false: {
        identityIcon: 'text-subtle [&_path:first-child]:rotate-[-75deg]',
      },
      true: {
        identityIcon:
          'text-pending [&_path:first-child]:rotate-[75deg] [&_path:first-child]:animate-gaugePressure motion-reduce:[&_path:first-child]:animate-none',
      },
    },
  },
  defaultVariants: { variant: 'default', atCapacity: false },
});

export interface LimitCounterTargetProps {
  scope: string;
  l1?: string;
  l2?: string;
  href?: string;
  className?: string;
  variant?: LimitTargetVariant;
  density?: ChipGroupDensity;
  showIcon?: boolean;
  showChevron?: boolean;
  usage?: number | null;
  limit?: number | null;
}

export function LimitCounterTarget({
  scope,
  l1,
  l2,
  href,
  className,
  variant = 'default',
  density,
  showIcon,
  showChevron,
  usage,
  limit,
}: LimitCounterTargetProps) {
  const limitKey = [l1, l2].filter(Boolean).join('/');
  const identity = [scope, limitKey].filter(Boolean).join('/');
  const chips = limitTargetChips[variant];
  const resolvedShowIcon = showIcon ?? variant === 'default';
  const atCapacity = usage != null && limit != null && usage >= limit;
  const resolvedShowChevron = showChevron ?? Boolean(href);
  const {
    root,
    identity: identityStyles,
    identityIcon,
  } = styles({ variant, atCapacity });

  const target = (
    <span className={root({ className })} data-limit-counter={identity}>
      <ChipGroup
        variant={chips.variant}
        density={density ?? chips.density}
        href={href}
        aria-label={`Limit counter ${identity}`}
        className={identityStyles({
          className: variant === 'table' ? 'w-full' : undefined,
        })}
      >
        <Scope
          value={scope}
          icon={resolvedShowIcon ? IconName.Gauge : undefined}
          iconClassName={identityIcon()}
          relationship={limitKey ? 'target' : undefined}
          showChevron={resolvedShowChevron && !limitKey}
        />
        {limitKey && (
          <LimitKey
            value={limitKey}
            relationship="scope"
            showCopy={false}
            showTooltip={false}
            showChevron={resolvedShowChevron}
          />
        )}
      </ChipGroup>
    </span>
  );

  return (
    <TruncateWithTooltip
      tooltipContent={
        <TargetDetails
          items={[
            { term: 'Scope', description: scope },
            { term: 'Limit key', description: limitKey },
          ]}
        />
      }
      alwaysShow
      copyText={identity}
      hideCopy={variant !== 'table'}
      overflowVisible
      containerClassName={variant === 'table' ? 'w-full' : undefined}
    >
      {target}
    </TruncateWithTooltip>
  );
}
