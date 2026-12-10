import { getDefaultSavedView, useSavedViews } from '@restate/ui-saved-views';
import { useRestateContext } from '@restate/features-restate-context';
import { SAVED_INVOCATION_VIEWS_KEY } from './savedInvocationViews';

export function useSavedInvocationViews() {
  const { baseUrl: scope = '' } = useRestateContext();
  return useSavedViews(SAVED_INVOCATION_VIEWS_KEY, scope);
}

export function getDefaultInvocationView(scope = '') {
  return getDefaultSavedView(SAVED_INVOCATION_VIEWS_KEY, scope);
}
