import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { DeploymentStatusDetails } from './DeploymentStatusDetails';
import type {
  DeploymentLifecycle,
  DeploymentLifecycleStatus,
} from './lifecycle';
import { LatestBadge } from './RoleBadges';
import { useSupportsDeploymentVersions } from './useSupportsDeploymentVersions';

type BadgeLook = 'staged' | 'active' | 'drained';

const styles = tv({
  base: 'relative inline-flex max-w-full shrink-0 gap-1.5 py-0.5!',
  variants: {
    look: {
      staged: '',
      active: '',
      drained: 'bg-muted text-tertiary',
    },
  },
});

const dotStyles = tv({
  base: 'absolute h-2 w-2 rounded-full',
  variants: {
    look: {
      staged: 'bg-success',
      active: 'bg-success',
      drained: 'bg-neutral',
    },
    layer: {
      solid: '',
      pulse: 'animate-ping opacity-40',
    },
  },
  compoundVariants: [
    {
      look: 'drained',
      layer: 'pulse',
      className: 'hidden',
    },
  ],
});

const INTENTS: Record<BadgeLook, BadgeIntent> = {
  staged: 'neutral',
  active: 'success',
  drained: 'neutral',
};

const LOOKS: Record<
  DeploymentLifecycleStatus,
  { look: BadgeLook; label: string }
> = {
  latest: { look: 'active', label: 'Active' },
  active: { look: 'active', label: 'Active' },
  staged: { look: 'staged', label: 'Staged' },
  drained: { look: 'drained', label: 'Drained' },
};

function Dot({ look }: { look: BadgeLook }) {
  return (
    <span className="relative flex h-2 w-2 items-center justify-center">
      <span className={dotStyles({ look, layer: 'pulse' })} />
      <span className={dotStyles({ look, layer: 'solid' })} />
    </span>
  );
}

export function DeploymentStatusBadge({
  lifecycle,
  className,
  showLatest = false,
}: {
  lifecycle: DeploymentLifecycle;
  className?: string;
  showLatest?: boolean;
}) {
  const supportsVersions = useSupportsDeploymentVersions();
  const { look, label } = LOOKS[lifecycle.status];
  return (
    <span className="inline-flex max-w-full min-w-0 shrink-0">
      <HoverTooltip content={<DeploymentStatusDetails lifecycle={lifecycle} />}>
        <span className="flex min-w-0 items-center gap-1.5">
          <Badge intent={INTENTS[look]} className={styles({ look, className })}>
            <Dot look={look} />
            {label}
          </Badge>
          {showLatest && supportsVersions && lifecycle.latestFor.length > 0 && (
            <LatestBadge />
          )}
        </span>
      </HoverTooltip>
    </span>
  );
}
