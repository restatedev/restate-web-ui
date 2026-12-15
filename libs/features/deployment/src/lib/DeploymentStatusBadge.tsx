import { Badge } from '@restate/ui-badge';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

export type DeploymentLifecycleStatus = 'active' | 'draining' | 'drained';

export const DEPLOYMENT_LIFECYCLE_ORDER: Record<
  DeploymentLifecycleStatus,
  number
> = {
  active: 0,
  draining: 1,
  drained: 2,
};

export function getDeploymentLifecycleStatus({
  isRouted,
  isDrained,
}: {
  isRouted: boolean;
  isDrained: boolean;
}): DeploymentLifecycleStatus {
  if (isRouted) return 'active';
  return isDrained ? 'drained' : 'draining';
}

const styles = tv({
  base: 'relative inline-flex max-w-full shrink-0 gap-1.5 py-0.5!',
  variants: {
    status: {
      active: '',
      draining: '',
      drained: 'bg-muted text-tertiary',
    },
  },
});

const dotStyles = tv({
  base: 'absolute h-2 w-2 rounded-full',
  variants: {
    status: {
      active: 'bg-success',
      draining: 'bg-warning',
      drained: 'bg-neutral',
    },
    layer: {
      solid: '',
      pulse: 'opacity-40 motion-safe:animate-ping',
    },
  },
  compoundVariants: [
    { status: ['draining', 'drained'], layer: 'pulse', className: 'hidden' },
  ],
});

const INTENTS = {
  active: 'success',
  draining: 'warning',
  drained: 'neutral',
} as const;

const LABELS: Record<DeploymentLifecycleStatus, string> = {
  active: 'Active',
  draining: 'Draining',
  drained: 'Drained',
};

export const DRAINING_DESCRIPTION =
  'No new invocations are routed to this deployment. Waiting for in-flight invocations to finish.';

export function DeploymentStatusBadge({
  status,
  className,
}: {
  status: DeploymentLifecycleStatus;
  className?: string;
}) {
  const badge = (
    <Badge intent={INTENTS[status]} className={styles({ status, className })}>
      <span className="relative flex h-2 w-2 items-center justify-center">
        <span className={dotStyles({ status, layer: 'pulse' })} />
        <span className={dotStyles({ status, layer: 'solid' })} />
      </span>
      {LABELS[status]}
    </Badge>
  );
  if (status !== 'draining') return badge;
  return <HoverTooltip content={DRAINING_DESCRIPTION}>{badge}</HoverTooltip>;
}
