import {
  DELETE_DEPLOYMENT_QUERY_PARAM,
  PROMOTE_DEPLOYMENT_QUERY_PARAM,
  usePromoteChanges,
  promoteWording,
} from '@restate/features-deployment';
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
  const deleteHref = `?${DELETE_DEPLOYMENT_QUERY_PARAM}=${deploymentId}`;
  const promoteHref = `?${PROMOTE_DEPLOYMENT_QUERY_PARAM}=${deploymentId}`;
  const { adminApiVersion } = useRestateContext();
  const canPromote = (adminApiVersion ?? 0) >= 6;
  const { changing, changes, isRollback, isReady } = usePromoteChanges(
    canPromote ? deploymentId : undefined,
  );
  const wording = promoteWording(isRollback);
  const isHeader = variant === 'header';
  const hasForward = changing.some(({ direction }) => direction === 'forward');
  const primaryAction =
    canPromote && isHeader && hasForward
      ? {
          href: promoteHref,
          label: wording.action,
          icon: IconName.ArrowUp,
          destructive: false,
        }
      : {
          href: updateHref,
          label: 'Update',
          icon: IconName.Pencil,
          destructive: false,
        };
  const promoteDescription =
    changing.length === 0
      ? 'Already the latest for all its services'
      : isRollback
        ? 'New invocations go back to it'
        : changes.length === 1
          ? 'New invocations of its service run on it'
          : changing.length === changes.length
            ? `New invocations of its ${changes.length} services run on it`
            : `New invocations of ${changing.length} of its services run on it`;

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
          {canPromote && isReady && changes.length > 0 && (
            <DropdownItem href={promoteHref} isDisabled={changing.length === 0}>
              {isHeader && (
                <Icon
                  name={isRollback ? IconName.History : IconName.ArrowUp}
                  size="sm"
                  tone="dimmed"
                />
              )}
              <div className="flex flex-col gap-0.5 whitespace-normal">
                <span>{wording.menu}</span>
                <span className="text-xs font-normal opacity-70">
                  {promoteDescription}
                </span>
              </div>
            </DropdownItem>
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
