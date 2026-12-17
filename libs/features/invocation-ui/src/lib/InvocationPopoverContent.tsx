import type { ReactNode } from 'react';
import { useGetInvocation } from '@restate/data-access-admin-api-hooks';
import { Copy } from '@restate/ui-copy';
import { DropdownSection } from '@restate/ui-dropdown';
import { QueryErrorNotice } from '@restate/ui-error';
import { Spinner } from '@restate/ui-loading';
import { ServiceTarget } from '@restate/features-service-target';
import { Status } from './Status';

interface InvocationPopoverContentProps {
  id: string;
  title?: ReactNode;
}

export function InvocationPopoverContent({
  id,
  title,
}: InvocationPopoverContentProps) {
  const query = useGetInvocation(id, {
    refetchOnMount: 'always',
  });
  const { data: invocation, isPending } = query;
  return (
    <div className="min-w-0">
      <DropdownSection
        title={
          <span className="flex min-w-0 items-center gap-1.5">
            {title ?? (
              <span className="truncate font-mono text-xs font-medium text-tertiary">
                {id}
              </span>
            )}
            <Copy copyText={id} size="xs" tone="secondary" />
          </span>
        }
      >
        <div className="flex flex-wrap items-start gap-x-2 gap-y-3 px-3 py-2.5">
          <QueryErrorNotice
            label="this invocation"
            query={query}
            className="w-full"
          />
          {isPending ? (
            <div className="flex min-h-6 w-full items-center justify-center gap-1.5 text-xs text-muted">
              <Spinner size="md" />
              Loading…
            </div>
          ) : invocation ? (
            <>
              <ServiceTarget
                scope={invocation.scope}
                service={invocation.target_service_name}
                serviceKey={invocation.target_service_key}
                handler={invocation.target_handler_name}
                serviceType={invocation.target_service_ty}
                className="max-w-full flex-none"
              />
              <Status invocation={invocation} />
            </>
          ) : !query.error ? (
            <span className="text-xs text-muted">Invocation not found</span>
          ) : null}
        </div>
      </DropdownSection>
    </div>
  );
}
