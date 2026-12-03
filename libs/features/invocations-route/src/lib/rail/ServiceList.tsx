import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
} from 'react';
import { Input as AriaInput, Label, SearchField } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { ServiceListEntry } from '../useServiceTabs';
import { toggleValues } from './model';
import { RailCheckRow, RailCount } from './RailList';

const styles = tv({
  slots: {
    root: 'flex min-h-0 flex-col gap-px transition-opacity',
    list: '-mx-1 flex min-h-0 flex-col gap-px overflow-y-auto px-1 pb-1',
    field:
      'mb-1 flex h-7 min-w-0 shrink-0 items-center rounded-lg border-[0.5px] border-tint-subtle bg-tint-subtle text-primary shadow-[inset_0_1px_0px_0px_--theme(--box-shadow-color-default/3%)] has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus',
    searchIcon: 'ml-2 h-3.5 w-3.5 shrink-0 text-muted',
    input:
      'h-6.5 min-h-6.5 w-full min-w-0 border-0 bg-transparent py-0.5 pr-1 pl-1.5 text-0.5xs text-current shadow-none outline-none placeholder:text-muted focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
    clear:
      'mr-0.5 flex h-5 w-5 shrink-0 rounded-md p-0 text-subtle shadow-none hover:bg-muted hover:text-tertiary pressed:bg-emphasis',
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

const SEARCH_FROM = 8;

const searchButtonStyles = tv({
  base: '',
  variants: {
    isOpen: { true: 'bg-tint', false: '' },
  },
});

export function useServiceSearch(entries: ServiceListEntry[]) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);
  const isAvailable =
    entries.filter(({ isAll }) => !isAll).length >= SEARCH_FROM;
  const isShown = isAvailable && isOpen;
  return useMemo(() => {
    const close = () => {
      setOpen(false);
      setQuery('');
    };
    return {
      isAvailable,
      isOpen: isShown,
      query: isShown ? query : '',
      setQuery,
      toggle: () => (isShown ? close() : setOpen(true)),
      dismiss: () => {
        close();
        setFocusRequest((count) => count + 1);
      },
      focusRequest,
    };
  }, [isAvailable, isShown, query, focusRequest]);
}

export type ServiceSearch = ReturnType<typeof useServiceSearch>;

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

export function ServiceSearchButton({ search }: { search: ServiceSearch }) {
  const ref = useRef<HTMLButtonElement>(null);
  const { focusRequest } = search;
  useEffect(() => {
    if (focusRequest) ref.current?.focus();
  }, [focusRequest]);
  if (!search.isAvailable) return null;
  return (
    <Tooltip delay={700} closeDelay={100}>
      <TooltipTrigger>
        <Button
          ref={ref}
          variant="icon"
          size="2xs"
          aria-label="Find a service"
          aria-expanded={search.isOpen}
          className={searchButtonStyles({ isOpen: search.isOpen })}
          onClick={search.toggle}
        >
          <Icon name={IconName.Search} size="xs" tone="subtle" />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">Find a service</TooltipContent>
    </Tooltip>
  );
}

export const ServiceList = memo(function ServiceList({
  entries,
  selectedIds,
  isLoading,
  isRefreshing,
  search,
  className,
  onChange,
}: {
  entries: ServiceListEntry[];
  selectedIds?: Set<string>;
  isLoading: boolean;
  isRefreshing?: boolean;
  search?: ServiceSearch;
  className?: string;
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
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return ordered;
    return ordered.filter(({ name }) => name.toLowerCase().includes(needle));
  }, [query, ordered]);
  const count = (entry: ServiceListEntry) => (
    <RailCount
      value={entry.badge?.count}
      tone={entry.badge?.count === '0' ? 'empty' : 'neutral'}
      isLoading={isLoading}
      placeholder={entry.previousCount?.split(' / ')[0]}
    />
  );
  const serviceRow = (entry: ServiceListEntry) => (
    <RailCheckRow
      key={entry.id}
      label={entry.name}
      title={entry.name}
      count={count(entry)}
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
      {search?.isOpen && (
        <SearchField
          aria-label="Find a service"
          value={query}
          onChange={search.setQuery}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !query) search.dismiss();
          }}
          autoFocus
          className={s.field()}
        >
          <Label className="sr-only">Find a service</Label>
          <Icon name={IconName.Search} className={s.searchIcon()} />
          <AriaInput placeholder="Find a service" className={s.input()} />
          {query && (
            <Button
              type="button"
              variant="icon"
              aria-label="Clear search"
              className={s.clear()}
              onClick={() => search.setQuery('')}
            >
              <Icon name={IconName.X} size="sm" />
            </Button>
          )}
        </SearchField>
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
