import { Heading } from '@restate/ui-heading';
import { Icon, type IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import type {
  ComponentPropsWithoutRef,
  PropsWithChildren,
  ReactNode,
} from 'react';

const styles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-col gap-1.5 px-4 pt-6 pb-2 max-md:gap-3 max-md:pt-5.5 max-md:pb-1',
    titleRow:
      'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 pl-[var(--sidebar-toggle-gap,0px)]',
    heading: 'flex min-w-0 items-center gap-2 tracking-tight wrap-anywhere',
    icon: 'size-4.5 shrink-0 text-accent',
    description:
      'max-w-[88ch] min-w-0 text-0.5xs leading-5 text-pretty wrap-anywhere text-muted',
  },
});

export interface ListPageHeaderProps extends Omit<
  ComponentPropsWithoutRef<'section'>,
  'title'
> {
  icon: IconName;
  title: ReactNode;
  trailing?: ReactNode;
}

export function ListPageHeader({
  icon,
  title,
  trailing,
  children,
  className,
  ...props
}: PropsWithChildren<ListPageHeaderProps>) {
  const s = styles();

  return (
    <section
      {...props}
      data-list-page-header=""
      className={s.root({ className })}
    >
      <div className={s.titleRow()}>
        <Heading level={1} size="lg" className={s.heading()}>
          <Icon name={icon} className={s.icon()} />
          {title}
        </Heading>
        {trailing}
      </div>
      {children && <p className={s.description()}>{children}</p>}
    </section>
  );
}
