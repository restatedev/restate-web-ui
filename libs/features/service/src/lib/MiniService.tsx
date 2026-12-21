import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { Service } from '@restate/data-access-admin-api-spec';
import { serviceHref } from '@restate/util-panel';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { useRef } from 'react';
import { Revision } from '@restate/features-deployment';

const styles = tv({
  base: 'relative -m-1 flex flex-row items-center gap-2 p-1',
});

export function MiniService({
  className,
  service,
  showLink = true,
  showRevision = true,
}: {
  className?: string;
  service: Pick<Service, 'name' | 'revision'>;
  showLink?: boolean;
  showRevision?: boolean;
}) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const { baseUrl } = useRestateContext();

  return (
    <div className={styles({ className })}>
      <div className="h-6 w-6 shrink-0 rounded-md border bg-surface shadow-xs">
        <Icon name={IconName.Box} tone="subtle" className="h-full w-full p-1" />
      </div>

      <div className="flex flex-auto flex-row items-center gap-2 truncate text-0.5xs font-medium text-tertiary">
        {showLink ? (
          <TruncateWithTooltip copyText={service.name} triggerRef={linkRef}>
            {service.name}
          </TruncateWithTooltip>
        ) : (
          service.name
        )}
        {showRevision && (
          <Revision revision={service.revision} className="z-2 ml-auto" />
        )}
      </div>
      {showLink && (
        <Link
          ref={linkRef}
          aria-label={service.name}
          variant="secondary"
          href={serviceHref(baseUrl, { service: service.name })}
          className="m-1 ml-0 rounded-full outline-offset-0 before:absolute before:inset-0 before:rounded-lg before:content-[''] hover:before:bg-tint-subtle pressed:before:bg-tint"
        >
          <Icon name={IconName.ChevronRight} size="md" tone="subtle" />
        </Link>
      )}
    </div>
  );
}
