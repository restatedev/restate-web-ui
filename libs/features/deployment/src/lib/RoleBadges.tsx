import { Badge } from '@restate/ui-badge';

export function LatestBadge() {
  return (
    <Badge size="xs" intent="info" className="shrink-0">
      Latest
    </Badge>
  );
}

export function StagedBadge() {
  return (
    <Badge size="xs" className="shrink-0">
      Staged
    </Badge>
  );
}
