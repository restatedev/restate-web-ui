import { useEffect, useState } from 'react';
import type { InvocationStatus } from '@restate/data-access-admin-api-spec';
import { drawBadgedIcon, type TabBadge } from './tabIcon';
import {
  useInvocationWhileHidden,
  type TabInvocation,
} from './useInvocationWhileHidden';

const STATUS_BADGES: Record<InvocationStatus, TabBadge> = {
  scheduled: 'waiting',
  new: 'waiting',
  ready: 'waiting',
  yielded: 'waiting',
  suspended: 'waiting',
  running: 'running',
  'backing-off': 'retrying',
  paused: 'paused',
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'stopped',
  killed: 'stopped',
};

const ICON_SIZES = ['32x32', '16x16'];

function showAppIcon() {
  document
    .querySelectorAll('link[rel="icon"]')
    .forEach((link) => link.replaceWith(link));
}

function useBadgedIcon(badge: TabBadge) {
  const [icon, setIcon] = useState<string>();

  useEffect(() => showAppIcon, []);

  useEffect(() => {
    const appIcon =
      document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;
    if (!appIcon) {
      return;
    }
    const image = new Image();
    image.onload = () => setIcon(drawBadgedIcon(image, badge));
    image.src = appIcon;
    return () => {
      image.onload = null;
    };
  }, [badge]);

  return icon;
}

function TabIcon({ badge }: { badge: TabBadge }) {
  const icon = useBadgedIcon(badge);
  return (
    icon &&
    ICON_SIZES.map((sizes) => (
      <link key={sizes} rel="icon" type="image/png" sizes={sizes} href={icon} />
    ))
  );
}

function LatestTabIcon({
  invocation,
  dataUpdatedAt,
}: {
  invocation: TabInvocation;
  dataUpdatedAt: number;
}) {
  const latest = useInvocationWhileHidden(invocation, dataUpdatedAt);
  return (
    latest && (
      <TabIcon
        badge={latest.isRetrying ? 'retrying' : STATUS_BADGES[latest.status]}
      />
    )
  );
}

export function InvocationTabIcon({
  invocation,
  dataUpdatedAt,
}: {
  invocation?: TabInvocation;
  dataUpdatedAt: number;
}) {
  return (
    invocation && (
      <LatestTabIcon invocation={invocation} dataUpdatedAt={dataUpdatedAt} />
    )
  );
}
