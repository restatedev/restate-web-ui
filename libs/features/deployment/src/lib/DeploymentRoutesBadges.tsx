import { Badge } from '@restate/ui-badge';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const DEPLOYMENT_TAG_PATTERN = /^[A-Za-z0-9._-]{1,63}$/;

export function isValidDeploymentTag(tag: string) {
  return DEPLOYMENT_TAG_PATTERN.test(tag);
}

export const DEPLOYMENT_TAG_DESCRIPTION =
  '1 to 63 letters, digits, dots, dashes or underscores';

export const DEPLOYMENT_TAG_HEADER = 'x-restate-deployment-tag';

const tagStyles = tv({
  base: 'max-w-[16ch] min-w-0 gap-0.5',
});

const listStyles = tv({
  base: 'flex min-w-0 flex-wrap items-center gap-1',
});

export function DefaultRouteBadge({ className }: { className?: string }) {
  return (
    <Badge intent="info" size="xs" className={className}>
      Default
    </Badge>
  );
}

export function DeploymentTagBadge({
  tag,
  className,
}: {
  tag: string;
  className?: string;
}) {
  return (
    <Badge
      intent="neutral"
      size="xs"
      mono
      className={tagStyles({ className })}
      title={tag}
    >
      <Icon name={IconName.Tag} size="2xs" />
      <span className="truncate">{tag}</span>
    </Badge>
  );
}

export function DeploymentRoutesBadges({
  servesDefault,
  tags,
  maxVisible = 2,
  className,
}: {
  servesDefault?: boolean;
  tags: readonly string[];
  maxVisible?: number;
  className?: string;
}) {
  if (!servesDefault && tags.length === 0) return null;
  const visibleTags = tags.slice(0, maxVisible);
  const hiddenTags = tags.slice(maxVisible);

  return (
    <div className={listStyles({ className })}>
      {servesDefault && <DefaultRouteBadge />}
      {visibleTags.map((tag) => (
        <DeploymentTagBadge key={tag} tag={tag} />
      ))}
      {hiddenTags.length > 0 && (
        <HoverTooltip
          content={
            <div className="flex flex-col gap-0.5 font-mono">
              {hiddenTags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
          }
        >
          <Badge intent="neutral" size="xs">
            +{hiddenTags.length}
            <span className="sr-only">: {hiddenTags.join(', ')}</span>
          </Badge>
        </HoverTooltip>
      )}
    </div>
  );
}
