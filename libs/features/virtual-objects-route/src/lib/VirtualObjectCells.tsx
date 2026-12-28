import type { components } from '@restate/data-access-admin-api-spec';
import {
  InvocationStatusBadge,
  InvocationTableDate,
  NeutralStatusBadge,
} from '@restate/features-invocation-ui';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { VirtualObjectRow } from './useVirtualObjectList';

const styles = tv({
  slots: {
    status: 'flex min-w-0 items-center gap-1.5',
    handler: 'truncate font-mono text-xs text-muted',
    pastRetention:
      'text-xs text-muted underline decoration-faint decoration-dashed decoration-from-font underline-offset-[0.2em]',
    none: 'text-subtle',
  },
});

function StatusBadge({
  status,
}: {
  status: components['schemas']['VirtualObjectInstanceStatus'];
}) {
  if (status === 'idle') {
    return <NeutralStatusBadge density="fit">Idle</NeutralStatusBadge>;
  }
  return status === 'queued' ? (
    <InvocationStatusBadge status="new" label="Queued" density="fit" />
  ) : (
    <InvocationStatusBadge status={status} density="fit" />
  );
}

export function VirtualObjectStatusContent({ row }: { row: VirtualObjectRow }) {
  const s = styles();
  return (
    <span className={s.status()}>
      {row.status && <StatusBadge status={row.status} />}
      {row.handler && <span className={s.handler()}>{row.handler}()</span>}
    </span>
  );
}

export function LastActivityContent({ row }: { row: VirtualObjectRow }) {
  const s = styles();
  if (row.lastEnqueuedAt) {
    return (
      <InvocationTableDate
        value={row.lastEnqueuedAt}
        tooltipTitle="Last exclusive invocation or state edit at"
      />
    );
  }
  return row.isPastRetention ? (
    <HoverTooltip content="Restate has no exclusive handler invocations of this object on record. Its state stays until you delete it.">
      <span className={s.pastRetention()}>Past retention</span>
    </HoverTooltip>
  ) : (
    <span className={s.none()}>—</span>
  );
}
