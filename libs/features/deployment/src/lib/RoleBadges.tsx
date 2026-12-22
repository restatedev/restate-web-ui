import { Badge } from '@restate/ui-badge';
import { HoverTooltip } from '@restate/ui-tooltip';

export function LatestBadge({ note }: { note?: string }) {
  const badge = (
    <Badge size="xs" intent="info" className="shrink-0">
      Latest
    </Badge>
  );
  return note ? (
    <HoverTooltip
      content={note}
      contentClassName="break-normal wrap-break-word"
    >
      {badge}
    </HoverTooltip>
  ) : (
    badge
  );
}

export function StagedBadge() {
  return (
    <Badge size="xs" className="shrink-0">
      Staged
    </Badge>
  );
}
