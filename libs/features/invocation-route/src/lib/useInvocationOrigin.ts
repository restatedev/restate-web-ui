import { useRestateContext } from '@restate/features-restate-context';
import { useBreadcrumbs } from '@restate/ui-breadcrumbs';

export function useInvocationOrigin() {
  const { baseUrl } = useRestateContext();
  const [origin] = useBreadcrumbs();
  const list = origin?.kind === 'list' ? origin : undefined;
  const fromAnotherList = list && list.resource !== 'invocations';
  return {
    href:
      list && (fromAnotherList || list.href !== list.pathname)
        ? list.href
        : `${baseUrl}/invocations?restore=1`,
    label: fromAnotherList ? list.label : 'invocations',
  };
}
