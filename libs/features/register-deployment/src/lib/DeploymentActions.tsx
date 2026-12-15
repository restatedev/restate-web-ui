import {
  deleteDeploymentHref,
  drainDeploymentHref,
  promoteDeploymentHref,
  tagDeploymentHref,
  useDeploymentRoutes,
} from '@restate/features-deployment';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { DropdownItem } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { SplitButton } from '@restate/ui-split-button';
import { tv } from '@restate/util-styles';
import { UPDATE_DEPLOYMENT_QUERY } from './constant';

const primaryStyles = tv({
  base: '',
  variants: {
    variant: {
      row: 'invisible absolute right-full z-2 flex translate-x-px items-center gap-1 rounded-l-md rounded-r-none px-2 py-0.5 [font-size:inherit] [line-height:inherit] whitespace-nowrap drop-shadow-[-20px_2px_4px_--theme(--background-color-muted/50%)] group-hover:visible',
      header:
        'flex translate-x-px items-center gap-1 rounded-l-lg rounded-r-none px-2 py-0.5 text-[0.9375rem] [line-height:inherit] whitespace-nowrap',
    },
    destructive: {
      true: '',
      false: 'text-accent',
    },
  },
  compoundVariants: [
    { variant: 'row', destructive: true, className: 'text-danger' },
    { variant: 'header', destructive: true, className: 'text-danger' },
  ],
});

export function DeploymentActions({
  deploymentId,
  variant = 'row',
}: {
  deploymentId: string;
  variant?: 'row' | 'header';
}) {
  const updateHref = `?${UPDATE_DEPLOYMENT_QUERY}=${deploymentId}`;
  const deleteHref = deleteDeploymentHref(deploymentId);
  const { supportsDeploymentTags } = useRestateContext();
  const { data } = useListDeployments({ refetchOnMount: false });
  const { defaultServices, isRouted } = useDeploymentRoutes(deploymentId);
  const serviceCount =
    data?.deployments.get(deploymentId)?.services.length ?? 0;
  const servesDefaultForAll =
    serviceCount > 0 && defaultServices.length >= serviceCount;
  const primaryAction = {
    href: updateHref,
    label: 'Update',
    icon: IconName.Pencil,
    destructive: false,
  };
  const isHeader = variant === 'header';

  return (
    <SplitButton
      mini={!isHeader}
      variant="secondary"
      className={isHeader ? 'rounded-l-lg text-[0.9375rem]' : undefined}
      splitClassName={isHeader ? 'rounded-r-lg' : undefined}
      menus={
        <>
          <DropdownItem href={updateHref}>
            {isHeader && (
              <Icon name={IconName.Pencil} size="sm" tone="dimmed" />
            )}
            Update
          </DropdownItem>
          {supportsDeploymentTags && (
            <>
              <DropdownItem href={tagDeploymentHref(deploymentId)}>
                {isHeader && (
                  <Icon name={IconName.Tag} size="sm" tone="dimmed" />
                )}
                Add tag
              </DropdownItem>
              {!servesDefaultForAll && (
                <DropdownItem href={promoteDeploymentHref(deploymentId)}>
                  {isHeader && (
                    <Icon name={IconName.ArrowUp} size="sm" tone="dimmed" />
                  )}
                  Promote to default
                </DropdownItem>
              )}
              {isRouted && (
                <DropdownItem href={drainDeploymentHref(deploymentId)}>
                  {isHeader && (
                    <Icon name={IconName.CircleStop} size="sm" tone="dimmed" />
                  )}
                  Drain
                </DropdownItem>
              )}
            </>
          )}
          <DropdownItem href={deleteHref} destructive>
            {isHeader && <Icon name={IconName.Trash} size="sm" tone="dimmed" />}
            Delete
          </DropdownItem>
        </>
      }
    >
      <Link
        href={primaryAction.href}
        variant="secondary-button"
        className={primaryStyles({
          variant,
          destructive: primaryAction.destructive,
        })}
      >
        {isHeader && (
          <Icon
            name={primaryAction.icon}
            tone="dimmed"
            className="h-[0.9em] w-[0.9em] shrink-0"
          />
        )}
        {primaryAction.label}
      </Link>
    </SplitButton>
  );
}
