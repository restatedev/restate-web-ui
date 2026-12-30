import { type KeyboardEvent, memo, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useListScopes } from '@restate/data-access-admin-api-hooks';
import { InlineError } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { tv } from '@restate/util-styles';
import { getScopeOptions, sortScopeNames } from './scopeOptions';
import { useScopeHref } from './useScopeHref';

const PAGE_SIZE = 50;

const styles = tv({
  slots: {
    root: 'flex w-72 max-w-full flex-col',
    search: 'flex items-center gap-2 border-b px-3.5',
    input:
      'h-10 min-w-0 flex-auto border-0 bg-transparent px-0 text-0.5xs text-primary shadow-none ring-0 outline-none placeholder:text-subtle focus:ring-0 [&::-webkit-search-cancel-button]:hidden',
    list: 'flex max-h-80 flex-col overflow-auto p-1.5',
    item: 'flex h-7.5 shrink-0 cursor-default items-center gap-1.5 rounded-lg px-2 text-0.5xs text-secondary no-underline outline-0 hover:bg-tint-subtle focus-visible:bg-tint active:bg-tint',
    name: 'min-w-0 truncate',
    note: 'flex items-center gap-2 px-3.5 py-3 text-xs text-muted',
  },
  variants: {
    isCurrent: {
      true: { item: 'font-medium text-primary' },
    },
    isEnterTarget: {
      true: { item: 'bg-tint' },
    },
  },
});

const ScopeOption = memo(function ScopeOption({
  href,
  label,
  isCurrent,
  isEnterTarget,
  onOpen,
}: {
  href: string;
  label: string;
  isCurrent?: boolean;
  isEnterTarget?: boolean;
  onOpen: () => void;
}) {
  const s = styles({ isCurrent, isEnterTarget });
  return (
    <Link
      to={href}
      discover="none"
      aria-current={isCurrent}
      onClick={onOpen}
      className={s.item()}
    >
      <span className={s.name()} title={label}>
        {label}
      </span>
      {isCurrent && <Icon name={IconName.Check} size="xs" aria-hidden />}
    </Link>
  );
});

function handleKeys(event: KeyboardEvent<HTMLElement>) {
  const input = event.currentTarget.querySelector('input');
  const links = [...event.currentTarget.querySelectorAll('a')];
  const index = links.findIndex((link) => link === document.activeElement);
  if (event.key === 'Enter' && index < 0) {
    if (input?.value.trim()) {
      links[0]?.click();
    }
  } else if (event.key === 'ArrowDown') {
    links[index + 1]?.focus();
  } else if (event.key === 'ArrowUp') {
    (index > 0 ? links[index - 1] : input)?.focus();
  } else {
    return;
  }
  event.preventDefault();
}

export function ScopeMenu({
  scope,
  onOpen,
}: {
  scope?: string;
  onOpen: () => void;
}) {
  const getHref = useScopeHref();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLElement>(null);
  const { data, isPending, error } = useListScopes();
  const names = useMemo(() => sortScopeNames(data?.scopes ?? []), [data]);
  const { options, typedScope } = getScopeOptions(
    names,
    query,
    data?.hasMore === false,
  );
  const s = styles();
  const hasQuery = query.trim() !== '';

  return (
    <div className={s.root()} onKeyDown={handleKeys}>
      <div className={s.search()}>
        <Icon name={IconName.Search} size="sm" tone="subtle" />
        <input
          type="search"
          autoFocus
          aria-label="Find a scope"
          placeholder="Find a scope…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(PAGE_SIZE);
            if (listRef.current) {
              listRef.current.scrollTop = 0;
            }
          }}
          className={s.input()}
        />
      </div>
      <nav
        ref={listRef}
        aria-label="Scopes"
        onScroll={({ currentTarget: list }) => {
          if (list.scrollTop + 2 * list.clientHeight >= list.scrollHeight) {
            setLimit(
              (current) => Math.min(current, options.length) + PAGE_SIZE,
            );
          }
        }}
        className={s.list()}
      >
        {!hasQuery && (
          <ScopeOption
            href={getHref()}
            label="All scopes"
            isCurrent={!scope}
            onOpen={onOpen}
          />
        )}
        {options.slice(0, limit).map((name, index) => (
          <ScopeOption
            key={name}
            href={getHref(name)}
            label={name}
            isCurrent={name === scope}
            isEnterTarget={hasQuery && index === 0}
            onOpen={onOpen}
          />
        ))}
        {typedScope && (
          <ScopeOption
            href={getHref(typedScope)}
            label={`Open “${typedScope}”`}
            isEnterTarget={options.length === 0}
            onOpen={onOpen}
          />
        )}
      </nav>
      {isPending && !error && (
        <p className={s.note()}>
          <Spinner />
          Loading scopes…
        </p>
      )}
      {error && (
        <div className={s.note()}>
          <InlineError>
            Could not load the scopes. Type a name to open one.
          </InlineError>
        </div>
      )}
      {data && options.length === 0 && !typedScope && (
        <p className={s.note()}>
          {names.length === 0
            ? 'No invocation has a scope yet.'
            : 'No matching scope.'}
        </p>
      )}
    </div>
  );
}
