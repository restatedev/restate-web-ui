import { useMemo, useState } from 'react';
import { ListBox, ListBoxItem } from 'react-aria-components';
import { Button } from '@restate/ui-button';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import {
  RailCount,
  RailSearchField,
  matchesRailSearch,
  type RailSearch,
} from '@restate/ui-rail';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { shortType } from './schema';
import { textButtonStyles } from './RunControls';
import type { SchemaTable } from './schema';

const itemStyles = tv({
  base: 'flex h-7 w-full min-w-0 shrink-0 cursor-default items-center gap-2 rounded-md pr-1.5 pl-2 -outline-offset-2 outline-focus transition-colors focus-visible:outline-2',
  variants: {
    isSelected: {
      true: 'bg-tint text-primary',
      false: 'text-secondary hover:bg-tint-subtle hover:text-primary',
    },
  },
});

const styles = tv({
  slots: {
    root: 'grid h-full min-h-0 grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]',
    side: 'flex min-h-0 flex-col border-r border-default px-2 pt-2',
    list: 'flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain pt-1 pb-2 outline-none',
    tableName: 'min-w-0 flex-1 truncate font-mono text-xs',
    loading: 'flex h-7 items-center px-2.5',
    loadingLabel: 'h-3',
    empty: 'px-2.5 py-1 text-0.5xs text-subtle',
    detail: 'min-h-0 overflow-y-auto overscroll-contain',
    head: 'sticky top-0 z-10 flex items-start gap-3 border-b border-default bg-surface px-4 py-2.5',
    titleBox: 'flex min-w-0 flex-1 flex-col gap-0.5',
    title: 'truncate font-mono text-sm font-medium text-primary',
    note: 'text-xs text-muted',
    columns:
      'grid grid-cols-[minmax(8rem,max-content)_minmax(3.5rem,max-content)_minmax(0,1fr)_auto] gap-x-5 px-2 py-1.5',
    column:
      'group col-span-4 grid grid-cols-subgrid items-baseline rounded-lg px-2 py-1 hover:bg-tint-subtle',
    columnName:
      'font-mono text-xs leading-5 [overflow-wrap:anywhere] text-primary',
    columnType: 'font-mono text-2xs text-subtle',
    description: 'text-xs leading-5 text-muted',
    actions:
      'flex items-center gap-0.5 self-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
  },
});

const LOADING_WIDTHS = ['w-28', 'w-20', 'w-24', 'w-16', 'w-24'] as const;

const FROM_TABLE = /\bfrom\s+"?([a-z_][a-z0-9_]*)/i;

function tableInQuery(sql: string) {
  return FROM_TABLE.exec(sql)?.[1]?.toLowerCase();
}

export function TablesBrowser({
  tables,
  isLoading,
  getQuery,
  picked,
  onPick,
  onQueryTable,
  onInsert,
}: {
  tables: SchemaTable[];
  isLoading: boolean;
  getQuery: () => string;
  picked?: string;
  onPick: (table: string) => void;
  onQueryTable: (table: string) => void;
  onInsert: (text: string) => void;
}) {
  const s = styles();
  const [query, setQuery] = useState('');
  const [preferred] = useState(() => tableInQuery(getQuery()));
  const search: RailSearch = {
    isAvailable: true,
    isOpen: true,
    query,
    setQuery,
    toggle: () => undefined,
    dismiss: () => undefined,
    focusRequest: 0,
  };
  const needle = query.trim();
  const visible = useMemo(
    () =>
      needle
        ? tables.filter(
            (table) =>
              matchesRailSearch(table.name, needle) ||
              table.columns.some((column) =>
                matchesRailSearch(column.name, needle),
              ),
          )
        : tables,
    [tables, needle],
  );
  const table =
    visible.find((item) => item.name === picked) ??
    visible.find((item) => item.name === preferred) ??
    visible.find((item) => item.name === 'sys_invocation') ??
    visible[0];
  const columns =
    table && needle && !matchesRailSearch(table.name, needle)
      ? table.columns.filter((column) => matchesRailSearch(column.name, needle))
      : (table?.columns ?? []);

  return (
    <div className={s.root()}>
      <div className={s.side()}>
        <RailSearchField search={search} label="Find a table or column" />
        {isLoading ? (
          LOADING_WIDTHS.map((width, index) => (
            <span key={index} className={s.loading()}>
              <Skeleton
                shape="text"
                className={s.loadingLabel({ class: width })}
              />
            </span>
          ))
        ) : visible.length === 0 ? (
          <p className={s.empty()}>No table or column matches “{needle}”</p>
        ) : (
          <ListBox
            aria-label="Tables"
            items={visible}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={table ? [table.name] : []}
            onSelectionChange={(keys) => {
              if (keys === 'all') return;
              const [key] = keys;
              if (typeof key === 'string') onPick(key);
            }}
            className={s.list()}
          >
            {(item) => (
              <ListBoxItem
                id={item.name}
                textValue={item.name}
                className={({ isSelected }) => itemStyles({ isSelected })}
              >
                <span className={s.tableName()}>{item.name}</span>
                <RailCount value={String(item.columns.length)} />
              </ListBoxItem>
            )}
          </ListBox>
        )}
      </div>
      {table && (
        <section aria-label={table.name} className={s.detail()}>
          <div className={s.head()}>
            <div className={s.titleBox()}>
              <h3 className={s.title()}>{table.name}</h3>
              {table.note && <p className={s.note()}>{table.note}</p>}
            </div>
            <Button
              variant="secondary"
              size="xs"
              className={textButtonStyles()}
              onClick={() => onQueryTable(table.name)}
            >
              <Icon name={IconName.Play} size="xs" />
              Query this table
            </Button>
          </div>
          <div role="list" aria-label="Columns" className={s.columns()}>
            {columns.map((column) => (
              <div key={column.name} role="listitem" className={s.column()}>
                <span className={s.columnName()}>{column.name}</span>
                <span className={s.columnType()}>{shortType(column.type)}</span>
                <span className={s.description()}>{column.description}</span>
                <span className={s.actions()}>
                  <HoverTooltip content="Put the name at the cursor in the query">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Insert ${column.name} into the query`}
                      onClick={() => onInsert(column.name)}
                    >
                      Insert
                    </Button>
                  </HoverTooltip>
                  <Copy copyText={column.name} size="xs" />
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
