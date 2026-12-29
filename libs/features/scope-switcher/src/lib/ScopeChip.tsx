import { useLocation } from 'react-router';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { useRestateContext } from '@restate/features-restate-context';
import { showsAllScopes } from '@restate/util-scope';
import { tv } from '@restate/util-styles';
import { ShowAllScopes } from './ShowAllScopes';

const styles = tv({
  slots: {
    root: 'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-surface py-0.5 pr-0.5 pl-2 text-xs text-muted shadow-xs',
    name: 'min-w-0 font-medium text-primary',
  },
})();

export function ScopeChip() {
  const { scope, baseUrl } = useRestateContext();
  const { pathname } = useLocation();
  if (!scope || showsAllScopes(baseUrl, pathname)) return null;

  return (
    <span className={styles.root()}>
      Scope
      <span className={styles.name()}>
        <TruncateWithTooltip>{scope}</TruncateWithTooltip>
      </span>
      <ShowAllScopes />
    </span>
  );
}
