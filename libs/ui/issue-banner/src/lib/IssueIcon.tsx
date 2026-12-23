import { Icon, IconName } from '@restate/ui-icons';
// eslint-disable-next-line no-restricted-imports
import type { IssueSeverity } from '@restate/features-system-health';
import {
  issueIconFrameStyles,
  issueIconStyles,
  issuePingStyles,
} from './styles';

const ICONS = {
  high: IconName.CircleAlert,
  low: IconName.TriangleAlert,
} satisfies Record<IssueSeverity, IconName>;

export function IssueIcon({
  severity,
  surface = 'default',
  size = 'sm',
  isPinging = false,
  className,
}: {
  severity: IssueSeverity;
  surface?: 'default' | 'inverse';
  size?: 'xs' | 'sm';
  isPinging?: boolean;
  className?: string;
}) {
  const name = ICONS[severity];
  return (
    <span className={issueIconFrameStyles({ size, className })}>
      {isPinging && (
        <Icon name={name} className={issuePingStyles({ severity })} />
      )}
      <Icon name={name} className={issueIconStyles({ severity, surface })} />
    </span>
  );
}
