import { useReadsInvocationEntryIndexes } from '@restate/data-access-admin-api-hooks';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';

export function useShowsNewOverview() {
  const readsEntryIndexes = useReadsInvocationEntryIndexes();
  const isEnabled = useIsFeatureFlagEnabled('FEATURE_NEW_OVERVIEW');
  return readsEntryIndexes && isEnabled;
}
