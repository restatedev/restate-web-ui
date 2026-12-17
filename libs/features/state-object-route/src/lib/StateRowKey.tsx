import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import type { PropsWithChildren } from 'react';
import type { Key } from 'react-aria-components';
import type { StatePreviewResult } from './useStatePreviews';

const styles = tv({
  slots: {
    root: 'flex min-w-0 items-center gap-1',
    chevron:
      'h-5 w-5 shrink-0 rounded-md p-0.5 text-subtle group-data-[expanded=true]/row:rotate-90',
    chevronIcon: 'h-full w-full',
    space: 'h-5 w-5 shrink-0',
    content: 'min-w-0 flex-1',
  },
});

export function canExpandState(
  state: StatePreviewResult | undefined,
): state is StatePreviewResult {
  return state !== undefined && state.status !== 'empty';
}

export function expandedStateIds(
  openIds: ReadonlySet<Key>,
  rows: { id: string; state?: StatePreviewResult }[],
) {
  const ids = rows
    .filter(({ id, state }) => openIds.has(id) && canExpandState(state))
    .map(({ id }) => id);
  return ids.length === openIds.size ? openIds : new Set<Key>(ids);
}

export type StateRowKeyProps = PropsWithChildren<{
  state?: StatePreviewResult;
}>;

export function StateRowKey({ state, children }: StateRowKeyProps) {
  const s = styles();
  return (
    <div className={s.root()}>
      {canExpandState(state) ? (
        <Button
          slot="chevron"
          variant="icon"
          aria-label="Show state"
          className={s.chevron()}
        >
          <Icon name={IconName.ChevronRight} className={s.chevronIcon()} />
        </Button>
      ) : (
        <span className={s.space()} />
      )}
      <div className={s.content()}>{children}</div>
    </div>
  );
}
