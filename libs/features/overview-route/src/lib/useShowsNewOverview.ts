import { useReadsInvocationEntryIndexes } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';

export function useShowsNewOverview() {
  const readsEntryIndexes = useReadsInvocationEntryIndexes();
  const isEnabled = useIsFeatureFlagEnabled('FEATURE_NEW_OVERVIEW');
  const { scope } = useRestateContext();
  return readsEntryIndexes && isEnabled && !scope;
}
