import { InlineTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { PropsWithChildren } from 'react';

export type FlowControlRuleLevel = 'scope' | 'level1' | 'level2';

export const FLOW_CONTROL_RULE_LEVEL_META: Record<
  FlowControlRuleLevel,
  {
    label: string;
    shortLabel: string;
    pattern: string;
    summary: string;
    description: string;
  }
> = {
  scope: {
    label: 'Scope',
    shortLabel: 'Scope',
    pattern: 'scope',
    summary: 'One concurrency budget for matching invocations in each scope.',
    description:
      'Limits all invocations in one scope, including those with a limit key.',
  },
  level1: {
    label: 'Level 1',
    shortLabel: 'L1',
    pattern: 'scope/l1',
    summary:
      'One concurrency budget for each matching Level 1 value within its scope.',
    description: 'Limits one group inside a scope, including its L2 groups.',
  },
  level2: {
    label: 'Level 2',
    shortLabel: 'L2',
    pattern: 'scope/l1/l2',
    summary:
      'One concurrency budget for each matching Level 2 value within its Level 1 parent.',
    description:
      'Limits one group inside an L1 group. It sets no limit for the levels above.',
  },
};

const RULE_LEVELS: FlowControlRuleLevel[] = ['scope', 'level1', 'level2'];

const rowStyles = tv({
  base: 'grid grid-cols-[3.5rem_minmax(0,1fr)] gap-4 border-b border-neutral-strong/70 px-2.5 py-2 last:border-b-0',
  variants: {
    active: {
      true: 'bg-inverse-muted/70',
      false: 'bg-transparent',
    },
  },
});

export function FlowControlRuleLevelExplainer({
  children,
  activeLevel,
  className,
}: PropsWithChildren<{
  activeLevel?: FlowControlRuleLevel;
  className?: string;
}>) {
  return (
    <InlineTooltip
      variant="indicator-button"
      className={className}
      title="How rule levels work"
      ariaLabel="Explain flow-control rule levels"
      description={
        <div className="w-80">
          <p className="text-xs leading-4 text-subtle">
            The depth of the pattern sets the level that the rule limits.
          </p>
          <div className="mt-2 overflow-hidden rounded-lg border border-neutral-strong/70">
            {RULE_LEVELS.map((level) => {
              const meta = FLOW_CONTROL_RULE_LEVEL_META[level];
              return (
                <div
                  key={level}
                  className={rowStyles({ active: level === activeLevel })}
                >
                  <div>
                    <div className="text-xs font-semibold text-inverse">
                      {meta.shortLabel}
                    </div>
                    <code className="text-[0.5625rem] text-subtle">
                      {meta.pattern}
                    </code>
                  </div>
                  <p className="text-xs leading-4 text-faint">
                    {meta.description}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="mt-2.5 text-xs leading-4 text-faint">
            An invocation starts only when every level with a limit has
            capacity. For an L2 key, that can be Scope, L1 and L2.
          </p>
          <p className="mt-2 text-xs leading-4 text-subtle">
            If several rules match at one level, the most specific one applies.
          </p>
        </div>
      }
      learnMoreHref="https://docs.restate.dev/services/flow-control#configuring-concurrency-limits"
    >
      {children}
    </InlineTooltip>
  );
}
