import { useSessionObjectNames } from '@restate/data-access-admin-api-hooks';
import type { ServiceType } from '@restate/data-access-admin-api-spec';
import {
  SERVICE_TYPE_LABELS,
  ServiceTypeExplainer,
} from '@restate/features-explainers';
import { Badge } from '@restate/ui-badge';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: '',
  variants: {
    variant: {
      default: '',
      subtle:
        'shrink-0 border-default bg-muted/70 px-1.5 py-0 text-2xs font-normal whitespace-nowrap text-muted',
    },
  },
  defaultVariants: { variant: 'default' },
});
export function ServiceType({
  type,
  service,
  variant = 'default',
  className,
}: {
  type?: ServiceType;
  service?: string;
  variant?: 'default' | 'subtle';
  className?: string;
}) {
  const sessionObjectNames = useSessionObjectNames();
  const isSessionObject =
    type === 'VirtualObject' &&
    service !== undefined &&
    sessionObjectNames.has(service);
  return (
    <Badge intent="info" size="sm" className={styles({ variant, className })}>
      <ServiceTypeExplainer
        type={type}
        isSessionObject={isSessionObject}
        variant="indicator-button"
        className="z-10"
      >
        {isSessionObject ? 'Session Object' : type && SERVICE_TYPE_LABELS[type]}
      </ServiceTypeExplainer>
    </Badge>
  );
}
