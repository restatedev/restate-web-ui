import { useEffect, useMemo, useRef, useState } from 'react';
import { Input as AriaInput, SearchField } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

export const RAIL_SEARCH_FROM = 8;

const styles = tv({
  slots: {
    field:
      'mb-1 flex h-7 min-w-0 shrink-0 items-center rounded-lg border-[0.5px] border-tint-subtle bg-tint-subtle text-primary shadow-[inset_0_1px_0px_0px_--theme(--box-shadow-color-default/3%)] has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus',
    searchIcon: 'ml-2 h-3.5 w-3.5 shrink-0 text-muted',
    input:
      'h-6.5 min-h-6.5 w-full min-w-0 border-0 bg-transparent py-0.5 pr-1 pl-1.5 text-0.5xs text-current shadow-none outline-none placeholder:text-muted focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
    clear:
      'mr-0.5 flex h-5 w-5 shrink-0 rounded-md p-0 text-subtle shadow-none hover:bg-muted hover:text-tertiary pressed:bg-emphasis',
  },
});

const buttonStyles = tv({
  base: '',
  variants: {
    isOpen: { true: 'bg-tint', false: '' },
  },
});

export function useRailSearch(itemCount: number, threshold = RAIL_SEARCH_FROM) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);
  const isAvailable = itemCount >= threshold;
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

export type RailSearch = ReturnType<typeof useRailSearch>;

export interface RailSearchButtonProps {
  search: RailSearch;
  label: string;
}

export function RailSearchButton({ search, label }: RailSearchButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const { focusRequest } = search;
  useEffect(() => {
    if (focusRequest) ref.current?.focus();
  }, [focusRequest]);
  if (!search.isAvailable) return null;
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          ref={ref}
          variant="icon"
          size="2xs"
          aria-label={label}
          aria-expanded={search.isOpen}
          className={buttonStyles({ isOpen: search.isOpen })}
          onClick={search.toggle}
        >
          <Icon name={IconName.Search} size="xs" tone="subtle" />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{label}</TooltipContent>
    </Tooltip>
  );
}

export interface RailSearchFieldProps {
  search: RailSearch;
  label: string;
}

export function RailSearchField({ search, label }: RailSearchFieldProps) {
  const s = styles();
  if (!search.isOpen) return null;
  const { query } = search;
  return (
    <SearchField
      aria-label={label}
      value={query}
      onChange={search.setQuery}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !query) search.dismiss();
      }}
      autoFocus
      className={s.field()}
    >
      <Icon name={IconName.Search} className={s.searchIcon()} />
      <AriaInput placeholder={label} className={s.input()} />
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
  );
}

export function matchesRailSearch(name: string, query: string) {
  const needle = query.trim().toLowerCase();
  return !needle || name.toLowerCase().includes(needle);
}

export function HiddenRailSelection({
  search,
  count,
}: {
  search: RailSearch;
  count: number;
}) {
  if (!search.query || !count) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={() => search.setQuery('')}
    >
      {count} selected outside search · Show
    </Button>
  );
}
