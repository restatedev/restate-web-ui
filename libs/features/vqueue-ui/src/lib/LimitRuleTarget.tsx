import { ChipGroup, type ChipGroupDensity } from '@restate/ui-chip';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { LimitKey } from './LimitKey';
import { limitTargetChips, type LimitTargetVariant } from './limitTarget';
import { Scope } from './Scope';
import { TargetDetails } from './TargetDetails';

export type LimitRuleLevel = 'scope' | 'level1' | 'level2';
export type LimitRuleTargetVariant = LimitTargetVariant;

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 items-center align-middle',
    identity: 'min-w-0',
  },
  variants: {
    variant: {
      default: {},
      header: {},
      table: {
        root: 'w-full',
        identity: 'w-full',
      },
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

export interface LimitRuleTargetProps {
  pattern: string;
  href?: string;
  className?: string;
  variant?: LimitRuleTargetVariant;
  density?: ChipGroupDensity;
  showChevron?: boolean;
  showTooltip?: boolean;
}

export function getLimitRuleLevel(pattern: string): LimitRuleLevel {
  const components = pattern.split('/');
  if (components.length >= 3) return 'level2';
  if (components.length === 2) return 'level1';
  return 'scope';
}

export function LimitRuleTarget({
  pattern,
  href,
  className,
  variant = 'default',
  density,
  showChevron,
  showTooltip = true,
}: LimitRuleTargetProps) {
  const [scope = '', level1, level2] = pattern.split('/');
  if (!scope) return null;

  const limitKey = [level1, level2].filter(Boolean).join('/');
  const level = getLimitRuleLevel(pattern);
  const chips = limitTargetChips[variant];
  const resolvedShowChevron =
    showChevron ?? (variant === 'table' && Boolean(href));
  const { root, identity } = styles({ variant });

  const target = (
    <span
      className={root({ className })}
      data-limit-rule={pattern}
      data-limit-rule-level={level}
    >
      <ChipGroup
        variant={chips.variant}
        density={density ?? chips.density}
        href={href}
        aria-label={`Limit rule ${pattern}`}
        className={identity()}
      >
        <Scope
          value={scope}
          relationship={limitKey ? 'rule' : undefined}
          showChevron={resolvedShowChevron && !limitKey}
        />
        {limitKey && (
          <LimitKey
            value={limitKey}
            relationship="scope"
            showCopy={false}
            showChevron={resolvedShowChevron}
            showTooltip={false}
          />
        )}
      </ChipGroup>
    </span>
  );

  if (!showTooltip) return target;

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
      copyText={pattern}
      hideCopy={variant !== 'table'}
      overflowVisible
      containerClassName={variant === 'table' ? 'w-full' : undefined}
    >
      {target}
    </TruncateWithTooltip>
  );
}
