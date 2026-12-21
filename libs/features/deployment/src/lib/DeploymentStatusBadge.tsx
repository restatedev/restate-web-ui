import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type {
  DeploymentLifecycle,
  DeploymentLifecycleStatus,
} from './lifecycle';
import { LatestBadge } from './RoleBadges';
import { useSupportsDeploymentVersions } from './useSupportsDeploymentVersions';
import { formatList } from '@restate/util-intl';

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
      staged: 'border-[1.5px] border-current bg-transparent opacity-70',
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
      look: ['drained', 'staged'],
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

export function deploymentLifecycleNote(lifecycle: DeploymentLifecycle) {
  switch (lifecycle.status) {
    case 'latest':
      if (lifecycle.servicesCount > 1 && lifecycle.olderFor.length === 0) {
        return 'New invocations of all its services run here';
      }
      return lifecycle.olderFor.length > 0
        ? `Latest only for ${formatList(lifecycle.latestFor)}`
        : `New invocations of ${formatList(lifecycle.latestFor)} run here`;
    case 'staged':
      return lifecycle.latestFor.length > 0
        ? `Runs requests with its version header and new invocations of ${formatList(lifecycle.latestFor)}`
        : 'Newer than the latest, so only requests with its version header run here';
    case 'active':
      return lifecycle.latestElsewhere?.length
        ? `Not the latest for ${formatList(lifecycle.olderFor)}, but the latest for ${formatList(lifecycle.latestElsewhere)}`
        : 'Not the latest, but it still has unfinished invocations';
    case 'drained':
      return 'Not the latest and has no unfinished invocations';
  }
}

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
  const note = deploymentLifecycleNote(lifecycle);
  const badge = (
    <HoverTooltip content={note}>
      <Badge intent={INTENTS[look]} className={styles({ look, className })}>
        <Dot look={look} />
        {label}
      </Badge>
    </HoverTooltip>
  );
  if (!showLatest || !supportsVersions || lifecycle.status !== 'latest') {
    return badge;
  }
  return (
    <span className="inline-flex max-w-full min-w-0 shrink-0 items-center gap-1.5">
      {badge}
      <LatestBadge note={note} />
    </span>
  );
}
