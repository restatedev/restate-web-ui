import { useSessionObjectNames } from '@restate/data-access-admin-api-hooks';
import {
  sessionObjectKeyHref,
  sessionObjectsHref,
  type VirtualObjectInstanceIdentity,
} from '@restate/features-virtual-object-instance';
import { IconName } from '@restate/ui-icons';
import { SidebarNavItem } from '@restate/ui-layout';
import { useCallback } from 'react';
import { useKeyPageSubItems } from './VirtualObjectsSidebarItem';

interface SessionObjectsSidebarItemProps {
  baseUrl?: string;
  disabled?: boolean;
  preserveSearchParams?: boolean | string[];
}

export function SessionObjectsSidebarItem({
  baseUrl = '',
  disabled,
  preserveSearchParams = true,
}: SessionObjectsSidebarItemProps) {
  const sessionObjectNames = useSessionObjectNames();
  const isShown = useCallback(
    (identity: VirtualObjectInstanceIdentity) =>
      sessionObjectNames.has(identity.service),
    [sessionObjectNames],
  );
  const hrefOf = useCallback(
    (identity: VirtualObjectInstanceIdentity) =>
      sessionObjectKeyHref(baseUrl, identity.service, identity.key),
    [baseUrl],
  );
  const extraSubItems = useKeyPageSubItems({
    path: sessionObjectsHref(baseUrl),
    hrefOf,
    isShown,
    preserveSearchParams,
  });
  if (sessionObjectNames.size === 0) {
    return null;
  }
  return (
    <SidebarNavItem
      href={sessionObjectsHref(baseUrl)}
      icon={IconName.TableProperties}
      label="Session Objects"
      preserveSearchParams={preserveSearchParams}
      disabled={disabled}
      extraSubItems={extraSubItems}
      defaultExpanded={extraSubItems.length > 0}
    />
  );
}
