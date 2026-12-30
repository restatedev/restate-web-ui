export type TabBadge =
  | 'waiting'
  | 'running'
  | 'retrying'
  | 'paused'
  | 'succeeded'
  | 'failed'
  | 'stopped';

const CROSS = 'M-2 -2L2 2M2 -2L-2 2';

const BADGES: Record<
  TabBadge,
  { color: string; path: string; lineWidth?: number; isFilled?: boolean }
> = {
  waiting: {
    color: '--background-color-neutral-strong',
    path: 'M-3.4 0H-3.39M0 0H0.01M3.4 0H3.41',
    lineWidth: 2.5,
  },
  running: {
    color: '--background-color-info',
    path: 'M-1.9 -3.1L3.3 0L-1.9 3.1Z',
    lineWidth: 1.2,
    isFilled: true,
  },
  retrying: {
    color: '--background-color-warning-vivid',
    path: 'M0 -3.1V0.3M0 3H0.01',
  },
  paused: {
    color: '--background-color-warning-vivid',
    path: 'M-1.9 -2.8V2.8M1.9 -2.8V2.8',
  },
  succeeded: {
    color: '--background-color-success',
    path: 'M-3 0.2L-0.9 2.3L3.1 -2.1',
  },
  failed: {
    color: '--text-color-danger-subtle',
    path: CROSS,
  },
  stopped: {
    color: '--background-color-neutral-strong',
    path: CROSS,
  },
};

const ICON_SIZE = 32;
const BADGE_RADIUS = 8.5;

export function drawBadgedIcon(appIcon: HTMLImageElement, badge: TabBadge) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ICON_SIZE;
  const context = canvas.getContext('2d');
  if (!context) {
    return undefined;
  }
  const { color, path, lineWidth = 2, isFilled } = BADGES[badge];
  const glyph = new Path2D(path);
  context.drawImage(appIcon, 0, 0, ICON_SIZE, ICON_SIZE);
  context.translate(ICON_SIZE - BADGE_RADIUS, ICON_SIZE - BADGE_RADIUS);
  context.fillStyle = getComputedStyle(
    document.documentElement,
  ).getPropertyValue(color);
  context.beginPath();
  context.arc(0, 0, BADGE_RADIUS, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = context.strokeStyle = 'white';
  context.lineWidth = lineWidth;
  context.lineCap = context.lineJoin = 'round';
  context.stroke(glyph);
  if (isFilled) {
    context.fill(glyph);
  }
  return canvas.toDataURL();
}
