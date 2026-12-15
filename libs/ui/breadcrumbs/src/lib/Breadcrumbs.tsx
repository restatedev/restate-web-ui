import { Chip, ChipSegment } from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { tv } from '@restate/util-styles';
import { useBreadcrumbPages, useBreadcrumbs } from './BreadcrumbsProvider';
import type { BreadcrumbComponentProps } from './types';

export type BreadcrumbsVariant = 'flat' | 'back';

const styles = tv({
  slots: {
    nav: 'isolate flex max-w-full min-w-0 items-center gap-3 max-md:gap-2',
    icon: 'size-3 shrink-0 text-subtle',
    label: 'min-w-0 truncate',
    back: 'group/back flex shrink-0 rounded-[0.625rem] no-underline focus-visible:outline-offset-0 md:rounded-b-none',
    backRoot:
      'bg-subtle text-xs font-medium text-secondary group-hover/back:bg-surface group-hover/back:text-primary group-active/back:bg-tint',
    backSegment: 'px-2.5 pb-0.5 max-md:px-2 max-md:pb-0',
    arrow: 'size-3.5 shrink-0 text-accent',
    section: 'whitespace-nowrap',
    identity:
      'flex min-w-0 items-center gap-1.5 pb-0.5 text-2xs font-normal text-muted max-md:gap-1 max-md:pb-0 [&_[data-crumb-label]]:font-mono [&>button]:size-5 max-md:[&>button]:size-6.5',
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
  const pages = useBreadcrumbPages();
  const [list, detail] = crumbs;
  if (!list || !detail) return null;
  const s = styles();
  const Content =
    pages.find((page) => page.pattern === detail.pattern)?.Content ??
    CrumbContent;

  return (
    <nav aria-label="Breadcrumb" className={s.nav({ className })}>
      <Link
        href={list.href}
        preserveQueryParams={preserveQueryParams}
        variant="secondary"
        aria-label={list.label}
        className={s.back()}
      >
        <Chip variant="tab" className={s.backRoot()}>
          <ChipSegment className={s.backSegment()}>
            <span
              className="flex h-full items-center justify-center"
              title={`Back to ${list.label}`}
            >
              <Icon name={IconName.ArrowLeft} className={s.arrow()} />
            </span>
            <span data-location-section className={s.section()}>
              {list.label}
            </span>
          </ChipSegment>
        </Chip>
      </Link>

      {variant === 'back' ? (
        <span aria-current="page" className="sr-only">
          {detail.label}
        </span>
      ) : (
        <div aria-current="page" title={detail.label} className={s.identity()}>
          <Content crumb={detail} />
        </div>
      )}
    </nav>
  );
}
