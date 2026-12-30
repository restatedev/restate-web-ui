import { Icon, type IconName } from '@restate/ui-icons';
import { tv, type Intent } from '@restate/util-styles';
import type { PropsWithChildren, ReactNode } from 'react';

export type HeaderIconProps =
  | {
      icon: IconName;
      iconLabel: string;
    }
  | {
      icon?: undefined;
      iconLabel?: undefined;
    };

export type HeaderProps = PropsWithChildren<
  {
    intent?: Intent;
    mobileSticky?: 'header' | 'trail';
    className?: string;
    iconClassName?: string;
    trail?: ReactNode;
    actions?: ReactNode;
  } & HeaderIconProps
>;

const headerStyles = tv({
  slots: {
    root: 'pointer-events-none sticky top-0 z-[45] min-w-0 pt-4 pb-2',
    surfaceRow:
      'relative px-5 before:pointer-events-auto before:absolute before:inset-x-0 before:top-0 before:h-1/2 before:bg-canvas max-md:px-4',
    base: 'pointer-events-auto relative flex min-h-12 min-w-0 items-center gap-3.5 rounded-2xl border bg-surface bg-linear-to-r px-3 py-2 transition-colors [--background-color-raised:var(--raised-on-tint)] [--raised-muted:var(--raised-on-tint-muted)] [--raised-scope:var(--raised-on-tint-scope)] [--raised-subtle:var(--raised-on-tint-subtle)] max-md:flex-wrap max-md:gap-x-2.5 max-md:gap-y-1 max-md:after:order-1 max-md:after:h-0 max-md:after:basis-full',
    icon: '-my-1 -ml-5 inline-flex min-h-9 max-w-full shrink-0 items-center gap-1.5 rounded-[0.6875rem] bg-accent-subtle px-2.5 text-0.5xs leading-5 font-semibold tracking-[-0.01em] text-accent-strong/80 shadow-xs ring-1 ring-accent-muted max-lg:size-9 max-lg:justify-center max-lg:px-0',
    glyph: 'size-4.5 shrink-0 text-accent',
    label: 'hidden min-w-0 wrap-anywhere lg:block',
    trailRow:
      'pointer-events-auto -mt-4 hidden min-w-0 bg-canvas px-9 pt-4 has-[nav]:flex max-md:pr-4 max-md:pb-2 max-md:pl-[calc(1rem+var(--sidebar-toggle-gap,0px))] md:-mb-0.5',
    content:
      'flex min-w-0 items-center gap-3.5 max-md:contents max-md:[&>:first-child]:max-w-full max-md:[&>:nth-child(n+2)]:order-2',
    actions: 'ml-auto flex shrink-0 items-center max-md:order-2',
  },
  variants: {
    mobileSticky: {
      header: {},
      trail: {
        root: 'max-md:contents',
        trailRow: 'max-md:sticky max-md:top-0 max-md:z-[45] max-md:mt-0',
        surfaceRow: 'max-md:pb-2',
      },
    },
    hasLabel: {
      true: {
        content: 'max-md:[&>:first-child]:max-w-[calc(100%-1.625rem)]',
      },
    },
    intent: {
      success: {
        base: 'border-success from-success-muted/90 from-0% via-surface/70 via-50% to-success-subtle/60',
      },
      danger: {
        base: 'border-danger from-danger-muted/90 from-0% via-surface/70 via-50% to-danger-subtle/60',
      },
      warning: {
        base: 'border-warning from-warning-muted/90 from-0% via-surface/70 via-50% to-warning-subtle/60',
      },
      pending: {
        base: 'border-pending from-pending-muted/90 from-0% via-surface/70 via-50% to-pending-subtle/60',
      },
      info: {
        base: 'border-info from-info-muted/90 from-0% via-surface/70 via-50% to-info-subtle/60',
      },
      neutral: {
        base: 'border-default from-muted/90 from-0% via-surface/70 via-50% to-subtle/60',
      },
    } satisfies Record<Intent, { base: string }>,
  },
});

function publishHeaderHeight(header: HTMLElement | null) {
  const parent = header?.parentElement;
  if (!header || !parent || typeof ResizeObserver === 'undefined') {
    return;
  }
  const trail = header.querySelector<HTMLElement>('[data-header-trail]');
  const observer = new ResizeObserver(() => {
    const height = header.offsetHeight || trail?.offsetHeight || 0;
    parent.style.setProperty('--header-height', `${height}px`);
  });
  observer.observe(header);
  if (trail) observer.observe(trail);
  return () => {
    observer.disconnect();
    parent.style.removeProperty('--header-height');
  };
}

export function Header({
  intent = 'neutral',
  mobileSticky = 'header',
  icon,
  iconLabel,
  iconClassName,
  className,
  trail,
  actions,
  children,
}: HeaderProps) {
  const styles = headerStyles({
    intent,
    mobileSticky,
    hasLabel: Boolean(icon),
  });
  return (
    <header
      data-detail-header
      ref={publishHeaderHeight}
      className={styles.root()}
    >
      {trail && (
        <div data-header-trail className={styles.trailRow()}>
          {trail}
        </div>
      )}
      <div className={styles.surfaceRow()}>
        <div data-header-surface className={styles.base({ className })}>
          {icon && (
            <span role="img" aria-label={iconLabel} className={styles.icon()}>
              <Icon
                name={icon}
                className={styles.glyph({ className: iconClassName })}
              />
              <span className={styles.label()}>{iconLabel}</span>
            </span>
          )}
          <div data-header-content className={styles.content()}>
            {children}
          </div>
          {actions && (
            <div data-header-actions className={styles.actions()}>
              {actions}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
