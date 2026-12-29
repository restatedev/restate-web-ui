import { useEffect, useState } from 'react';
import {
  getInvocationStatusLabel,
  type Invocation,
  type InvocationStatus,
} from '@restate/data-access-admin-api-spec';
import { isCompletedInvocationStatus } from '@restate/data-access-admin-api-hooks';
import { drawBadgedIcon, type TabBadge } from './tabIcon';
import { useInvocationWhileHidden } from './useInvocationWhileHidden';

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

function useBadgedIcon(badge: TabBadge | undefined) {
  const [icon, setIcon] = useState<string>();

  useEffect(() => showAppIcon, []);

  useEffect(() => {
    const appIcon =
      document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;
    if (!badge || !appIcon) {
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

function StatusTab({ status, target }: Pick<Invocation, 'status' | 'target'>) {
  const isLive = !isCompletedInvocationStatus(status);
  const [wasLive, setWasLive] = useState(isLive);
  if (isLive && !wasLive) {
    setWasLive(true);
  }
  const icon = useBadgedIcon(wasLive ? STATUS_BADGES[status] : undefined);

  return (
    <>
      <title>{`${getInvocationStatusLabel(status) ?? status} · ${target}`}</title>
      {icon &&
        ICON_SIZES.map((sizes) => (
          <link
            key={sizes}
            rel="icon"
            type="image/png"
            sizes={sizes}
            href={icon}
          />
        ))}
    </>
  );
}

export function InvocationTab({
  invocation,
  dataUpdatedAt,
}: {
  invocation: Pick<Invocation, 'id' | 'status' | 'target'>;
  dataUpdatedAt: number;
}) {
  const latest = useInvocationWhileHidden(invocation, dataUpdatedAt);
  return latest && <StatusTab status={latest.status} target={latest.target} />;
}
