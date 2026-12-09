import { useListServices } from './hooks';

export function useIsSessionObject(service?: string) {
  const { data } = useListServices({ enabled: Boolean(service) });
  const metadata = service ? data.get(service) : undefined;
  return (
    metadata?.ty === 'VirtualObject' &&
    metadata.handlers.some(
      (handler) => handler.protocol_family === 'ExplicitRecovery',
    )
  );
}
