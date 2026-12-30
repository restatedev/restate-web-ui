import {
  memo,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
} from 'react';
import { Skeleton } from '@restate/ui-loading';
import {
  HiddenRailSelection,
  matchesRailSearch,
  RailCheckRow,
  RailCount,
  RailSearchField,
  type RailSearch,
} from '@restate/ui-rail';
import { tv } from '@restate/util-styles';
import type { ServiceListEntry } from '../useServiceTabs';
import { toggleValues } from './model';

const styles = tv({
  slots: {
    root: 'flex min-h-0 flex-col gap-px transition-opacity',
    list: '-mx-1 flex min-h-0 flex-col gap-px overflow-y-auto px-1 pb-1',
    empty: 'px-2 py-1 text-0.5xs text-subtle',
  },
  variants: {
    isRefreshing: { true: { root: 'opacity-60' } },
  },
});

const loadingStyles = tv({
  slots: {
    row: 'flex h-7 items-center justify-between gap-2 px-2',
    label: 'h-3',
  },
  variants: {
    width: {
      long: { label: 'w-28' },
      short: { label: 'w-20' },
      medium: { label: 'w-24' },
    },
  },
});

const LOADING_ROWS = ['long', 'short', 'medium'] as const;
const MAX_ROLLING_ROWS = 30;

function selectedFirst(
  services: ServiceListEntry[],
  selectedIds: Set<string> | undefined,
) {
  if (!selectedIds?.size) return services;
  return [
    ...services.filter(({ id }) => selectedIds.has(id)),
    ...services.filter(({ id }) => !selectedIds.has(id)),
  ];
}

function inOrder(services: ServiceListEntry[], ids: string[]) {
  const rank = new Map(ids.map((id, index) => [id, index]));
  const rankOf = ({ id }: ServiceListEntry) => rank.get(id) ?? ids.length;
  return [...services].sort((a, b) => rankOf(a) - rankOf(b));
}

type Hold = 'pointer' | 'focus';

function useOrderWhileUsed(services: ServiceListEntry[]) {
  const [frozenIds, setFrozenIds] = useState<string[]>();
  const holds = useRef(new Set<Hold>());
  const ordered = useMemo(
    () => (frozenIds ? inOrder(services, frozenIds) : services),
    [frozenIds, services],
  );
  const hold = (reason: Hold) => {
    holds.current.add(reason);
    setFrozenIds((current) => current ?? ordered.map(({ id }) => id));
  };
  const release = (reason: Hold) => {
    holds.current.delete(reason);
    if (holds.current.size === 0) setFrozenIds(undefined);
  };
  return {
    ordered,
    listProps: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') hold('pointer');
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') release('pointer');
      },
      onFocus: () => hold('focus'),
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          release('focus');
        }
      },
    },
  };
}

export const ServiceList = memo(function ServiceList({
  entries,
  selectedIds,
  isLoading,
  isRefreshing,
  search,
  className,
  countsKey,
  onChange,
}: {
  entries: ServiceListEntry[];
  selectedIds?: Set<string>;
  isLoading: boolean;
  isRefreshing?: boolean;
  search?: RailSearch;
  className?: string;
  countsKey?: string;
  onChange: (ids: string[] | undefined) => void;
}) {
  const query = search?.query ?? '';
  const s = styles({ isRefreshing });
  const services = useMemo(
    () =>
      selectedFirst(
        entries.filter(({ isAll }) => !isAll),
        selectedIds,
      ),
    [entries, selectedIds],
  );
  const { ordered, listProps } = useOrderWhileUsed(services);
  const visible = useMemo(
    () => ordered.filter(({ name }) => matchesRailSearch(name, query)),
    [query, ordered],
  );
  const count = (entry: ServiceListEntry, index: number) => (
    <RailCount
      value={entry.badge?.count}
      tone={entry.badge?.count === '0' ? 'empty' : 'neutral'}
      isLoading={isLoading}
      placeholder={entry.previousCount?.split(' / ')[0]}
      rollKey={index < MAX_ROLLING_ROWS ? countsKey : undefined}
    />
  );
  const serviceRow = (entry: ServiceListEntry, index: number) => (
    <RailCheckRow
      key={entry.id}
      label={entry.name}
      title={entry.name}
      count={count(entry, index)}
      isSelected={Boolean(selectedIds?.has(entry.id))}
      isEmpty={!isLoading && Boolean(entry.isEmpty)}
      onChange={(isSelected) =>
        onChange(toggleValues(selectedIds, [entry.id], isSelected))
      }
    />
  );

  return (
    <div
      className={s.root({ className })}
      aria-busy={isRefreshing || undefined}
    >
      {search && (
        <>
          <RailSearchField search={search} label="Find a service" />
          <HiddenRailSelection
            search={search}
            count={
              search.query && selectedIds
                ? selectedIds.size -
                  visible.filter(({ id }) => selectedIds.has(id)).length
                : 0
            }
          />
        </>
      )}
      <div className={s.list()} {...listProps}>
        {visible.map(serviceRow)}
        {isLoading &&
          services.length === 0 &&
          LOADING_ROWS.map((width) => {
            const placeholder = loadingStyles({ width });
            return (
              <span key={width} aria-hidden className={placeholder.row()}>
                <Skeleton className={placeholder.label()} />
                <RailCount isLoading />
              </span>
            );
          })}
        {query && visible.length === 0 && (
          <p className={s.empty()}>No service matches “{query}”</p>
        )}
      </div>
    </div>
  );
});
