import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import type { PropsWithChildren } from 'react';
import type { Key } from 'react-aria-components';

const styles = tv({
  slots: {
    root: 'flex min-w-0 items-center gap-1',
    chevron:
      'h-5 w-5 shrink-0 rounded-md p-0.5 text-subtle group-data-[expanded=true]/row:rotate-90',
    chevronIcon: 'h-full w-full',
    content: 'min-w-0 flex-1',
  },
});

export function expandedRowIds(
  openIds: ReadonlySet<Key>,
  rows: { id: string }[],
) {
  const ids = rows.filter(({ id }) => openIds.has(id)).map(({ id }) => id);
  return ids.length === openIds.size ? openIds : new Set<Key>(ids);
}

export type StateRowKeyProps = PropsWithChildren;

export function StateRowKey({ children }: StateRowKeyProps) {
  const s = styles();
  return (
    <div className={s.root()}>
      <Button
        slot="chevron"
        variant="icon"
        aria-label="Show state"
        className={s.chevron()}
      >
        <Icon name={IconName.ChevronRight} className={s.chevronIcon()} />
      </Button>
      <div className={s.content()}>{children}</div>
    </div>
  );
}
