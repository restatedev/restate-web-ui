import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
} from 'react';
import { useNavigate } from 'react-router';
import {
  parseServiceIds,
  parseStatuses,
  withServices,
  withStatuses,
} from './model';

export function useFilterNavigation(
  baseUrl: string,
  searchParams: URLSearchParams,
) {
  const navigate = useNavigate();
  const [params, setParams] = useOptimistic(searchParams);
  const latest = useRef(params);
  useLayoutEffect(() => {
    latest.current = params;
  });
  const statusParam = params.get('filter_status');
  const serviceParam = params.get('filter_target_service_name');
  const statuses = useMemo(() => parseStatuses(statusParam), [statusParam]);
  const services = useMemo(() => parseServiceIds(serviceParam), [serviceParam]);
  const go = useCallback(
    (next: URLSearchParams) =>
      startTransition(async () => {
        setParams(next);
        await navigate(`${baseUrl}/invocations?${next.toString()}`, {
          preventScrollReset: true,
        });
      }),
    [baseUrl, navigate, setParams],
  );
  const setStatuses = useCallback(
    (values: string[] | undefined) => go(withStatuses(latest.current, values)),
    [go],
  );
  const setServices = useCallback(
    (values: string[] | undefined) => go(withServices(latest.current, values)),
    [go],
  );
  return { statuses, services, setStatuses, setServices };
}
