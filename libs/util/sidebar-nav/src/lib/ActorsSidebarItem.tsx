import { useActorNames } from '@restate/data-access-admin-api-hooks';
import {
  actorKeyHref,
  actorsHref,
  type VirtualObjectInstanceIdentity,
} from '@restate/features-virtual-object-instance';
import { IconName } from '@restate/ui-icons';
import { SidebarNavItem } from '@restate/ui-layout';
import { useCallback } from 'react';
import { useKeyPageSubItems } from './VirtualObjectsSidebarItem';

interface ActorsSidebarItemProps {
  baseUrl?: string;
  disabled?: boolean;
  preserveSearchParams?: boolean | string[];
}

export function ActorsSidebarItem({
  baseUrl = '',
  disabled,
  preserveSearchParams = true,
}: ActorsSidebarItemProps) {
  const actorNames = useActorNames();
  const isShown = useCallback(
    (identity: VirtualObjectInstanceIdentity) =>
      actorNames.has(identity.service),
    [actorNames],
  );
  const hrefOf = useCallback(
    (identity: VirtualObjectInstanceIdentity) =>
      actorKeyHref(baseUrl, identity.service, identity.key),
    [baseUrl],
  );
  const extraSubItems = useKeyPageSubItems({
    path: actorsHref(baseUrl),
    hrefOf,
    isShown,
    preserveSearchParams,
  });
  if (actorNames.size === 0) {
    return null;
  }
  return (
    <SidebarNavItem
      href={actorsHref(baseUrl)}
      icon={IconName.TableProperties}
      label="Actors"
      preserveSearchParams={preserveSearchParams}
      disabled={disabled}
      extraSubItems={extraSubItems}
      defaultExpanded={extraSubItems.length > 0}
    />
  );
}
