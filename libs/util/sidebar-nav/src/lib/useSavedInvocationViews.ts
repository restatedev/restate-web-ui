import { getDefaultSavedView, useSavedViews } from '@restate/ui-saved-views';
import { useRestateContext } from '@restate/features-restate-context';
import { splitScopedBaseUrl } from '@restate/util-scope';
import { SAVED_INVOCATION_VIEWS_KEY } from './savedInvocationViews';

export function useSavedInvocationViews() {
  const { baseUrl = '' } = useRestateContext();
  return useSavedViews(
    SAVED_INVOCATION_VIEWS_KEY,
    splitScopedBaseUrl(baseUrl).baseUrl,
  );
}

export function getDefaultInvocationView(scope = '') {
  return getDefaultSavedView(SAVED_INVOCATION_VIEWS_KEY, scope);
}
