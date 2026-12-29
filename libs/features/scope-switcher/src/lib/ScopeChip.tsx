import { ScopeMark, TargetDetails } from '@restate/features-vqueue-ui';
import {
  TruncateTooltipTrigger,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { ShowAllScopes } from './ShowAllScopes';
import { useAppliedScope } from './useAppliedScope';

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 items-center gap-1 rounded-lg border bg-surface py-0.5 pr-0.5 pl-2 text-xs text-muted shadow-xs',
    name: 'flex min-w-0 items-center gap-1 font-medium text-tertiary',
  },
})();

export function ScopeChip() {
  const scope = useAppliedScope();
  if (!scope) return null;

  return (
    <span className={styles.root()}>
      <TruncateWithTooltip
        tooltipContent={
          <TargetDetails items={[{ term: 'Scope', description: scope }]} />
        }
        copyText={scope}
        alwaysShow
        overflowVisible
      >
        <span className={styles.name()}>
          <ScopeMark />
          <TruncateTooltipTrigger>{scope}</TruncateTooltipTrigger>
        </span>
      </TruncateWithTooltip>
      <ShowAllScopes />
    </span>
  );
}
