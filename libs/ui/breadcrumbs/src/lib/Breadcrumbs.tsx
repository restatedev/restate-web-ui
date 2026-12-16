import type { PropsWithChildren } from 'react';
import { Button } from '@restate/ui-button';
import { Chip, ChipSegment } from '@restate/ui-chip';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { tv } from '@restate/util-styles';
import { useBreadcrumbPages, useBreadcrumbs } from './BreadcrumbsProvider';
import type { BreadcrumbComponentProps, TrailCrumb } from './types';

export type BreadcrumbsVariant = 'flat' | 'back';

const styles = tv({
  slots: {
    nav: 'isolate flex max-w-full min-w-0 items-center gap-3 max-md:gap-2',
    icon: 'size-3 shrink-0 text-subtle',
    label: 'min-w-0 truncate',
    tab: 'group/tab flex min-w-0 rounded-[0.625rem] no-underline focus-visible:outline-offset-0 md:rounded-b-none',
    tabRoot: '',
    tabSegment: 'px-2.5 pb-0.5 max-md:px-2 max-md:pb-0',
    arrow: 'size-3.5 shrink-0 text-accent',
    section: 'whitespace-nowrap',
    path: 'hidden min-w-0 items-center gap-1 sm:flex',
    compact: 'shrink-0 sm:hidden',
    identity:
      'flex min-w-0 items-center gap-1.5 pb-0.5 text-2xs font-normal text-muted max-md:gap-1 max-md:pb-0 [&_[data-crumb-label]]:font-mono [&>button]:size-5 max-md:[&>button]:size-6.5',
  },
  variants: {
    isBack: {
      true: {
        tab: 'shrink-0',
        tabRoot:
          'bg-accent-subtle text-xs font-medium text-accent-strong ring-accent-muted group-hover/tab:bg-accent-muted group-active/tab:bg-accent-emphasis',
      },
      false: {
        tab: 'max-w-xs min-w-18',
        tabRoot:
          'min-w-18 bg-subtle text-2xs font-normal text-tertiary group-hover/tab:bg-surface group-hover/tab:text-primary group-active/tab:bg-tint [&_[data-crumb-label]]:font-mono',
        tabSegment: 'justify-center gap-1.5',
      },
    },
    hasAncestors: {
      true: {
        nav: 'sm:gap-1',
        identity: 'sm:ml-2',
        section: 'max-[360px]:hidden',
      },
    },
  },
});

export function CrumbContent({ crumb }: BreadcrumbComponentProps) {
  const { icon, label } = styles();
  return (
    <>
      <Icon name={crumb.icon} className={icon()} />
      <span data-crumb-label className={label()}>
        {crumb.label}
      </span>
    </>
  );
}

function PageCrumb({ crumb }: BreadcrumbComponentProps) {
  const pages = useBreadcrumbPages();
  const Content =
    pages.find((page) => page.pattern === crumb.pattern)?.Content ??
    CrumbContent;
  return <Content crumb={crumb} />;
}

function BreadcrumbLink({
  crumb,
  isBack = false,
  preserveQueryParams,
  children,
}: PropsWithChildren<
  BreadcrumbComponentProps & {
    isBack?: boolean;
    preserveQueryParams?: string[];
  }
>) {
  const s = styles({ isBack });
  return (
    <Link
      href={crumb.href}
      preserveQueryParams={preserveQueryParams}
      variant="secondary"
      aria-label={crumb.label}
      className={s.tab()}
    >
      <Chip variant="tab" className={s.tabRoot()}>
        <ChipSegment className={s.tabSegment()}>
          {children ?? <PageCrumb crumb={crumb} />}
        </ChipSegment>
      </Chip>
    </Link>
  );
}

function BreadcrumbMenu({ crumbs }: { crumbs: TrailCrumb[] }) {
  return (
    <Dropdown>
      <DropdownTrigger>
        <Button variant="icon" size="sm" aria-label="Show intermediate pages">
          <Icon name={IconName.Ellipsis} size="sm" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownMenu aria-label="Intermediate pages">
          {crumbs.map((crumb) => (
            <DropdownItem
              key={crumb.pathname}
              href={crumb.href}
              value={crumb.pathname}
            >
              <Icon name={crumb.icon} size="sm" className="shrink-0" />
              <span className="min-w-0 wrap-anywhere">{crumb.label}</span>
            </DropdownItem>
          ))}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}

export function Breadcrumbs({
  variant = 'flat',
  className,
  preserveQueryParams,
}: {
  variant?: BreadcrumbsVariant;
  className?: string;
  preserveQueryParams?: string[];
}) {
  const crumbs = useBreadcrumbs();
  const list = crumbs[0];
  const detail = crumbs.at(-1);
  if (!list || !detail || crumbs.length < 2) return null;
  const ancestors = crumbs.slice(1, -1);
  const s = styles({ hasAncestors: ancestors.length > 0 });
  return (
    <nav aria-label="Breadcrumb" className={s.nav({ className })}>
      <BreadcrumbLink
        isBack
        crumb={list}
        preserveQueryParams={preserveQueryParams}
      >
        <span
          className="flex h-full items-center justify-center"
          title={`Back to ${list.label}`}
        >
          <Icon name={IconName.ArrowLeft} className={s.arrow()} />
        </span>
        <span data-location-section className={s.section()}>
          {list.label}
        </span>
      </BreadcrumbLink>

      {ancestors.length > 0 && (
        <>
          <div className={s.compact()}>
            <BreadcrumbMenu crumbs={ancestors} />
          </div>
          <div className={s.path()}>
            {ancestors.length > 2 && (
              <BreadcrumbMenu crumbs={ancestors.slice(0, -2)} />
            )}
            {ancestors.slice(-2).map((crumb) => (
              <BreadcrumbLink key={crumb.pathname} crumb={crumb} />
            ))}
          </div>
        </>
      )}

      {variant === 'back' ? (
        <span aria-current="page" className="sr-only">
          {detail.label}
        </span>
      ) : (
        <div aria-current="page" title={detail.label} className={s.identity()}>
          <PageCrumb crumb={detail} />
        </div>
      )}
    </nav>
  );
}
