import {
  useGetVirtualObjectState,
  useListVirtualObjectStateEntries,
} from '@restate/data-access-admin-api-hooks';
import { Button } from '@restate/ui-button';
import { Cell, PanelTable, PanelTableColumn, Row } from '@restate/ui-table';
import { ErrorBanner } from '@restate/ui-error';
import { DropdownItem, DropdownSection } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner, Skeleton } from '@restate/ui-loading';
import {
  base64ToUint8Array,
  uint8ArrayToUtf8OrByteArray,
} from '@restate/util-binary';
import { formatBytes } from '@restate/util-intl';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  usePopover,
} from '@restate/ui-popover';
import { DecodedValue, Value } from '@restate/features-invocation-route';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import {
  type RestateCodecOptions,
  StaticCodecOptionsProvider,
} from '@restate/features-codec';
import { SplitButton } from '@restate/ui-split-button';
import { useRestateContext } from '@restate/features-restate-context';
import {
  VirtualObjectInstanceTarget,
  virtualObjectInstanceHref,
} from '@restate/features-virtual-object-instance';
import {
  WorkflowRunTarget,
  workflowRunHref,
} from '@restate/features-workflow-run';
import { Portal } from '@restate/ui-portal';
import { Collection, type Key } from 'react-aria-components';
import {
  ComponentProps,
  Fragment,
  ReactNode,
  useCallback,
  useId,
  useMemo,
  useState,
} from 'react';
import type {
  StateEntry,
  StateObjectRecord,
  StateTableColumnId,
} from './types';

const COLLAPSED_STATE_PREVIEW_KEYS = 5;
export const STATE_ENTRIES_PAGE_SIZE = 100;

const sizeColumn: PanelTableColumn<StateTableColumnId> = {
  id: 'size',
  name: 'Size',
  numeric: true,
  width: 104,
};

type StateServiceType = 'virtual_object' | 'workflow' | 'service';

type StateChildRow =
  | {
      id: string;
      kind: 'state';
      name: string;
      value?: string;
      size: number;
    }
  | {
      id: string;
      kind: 'load_more';
    }
  | {
      id: string;
      kind: 'status';
      status: 'loading' | 'empty' | 'error';
    };

type StateEntriesTableRow =
  | ({ id: string; kind: 'state' } & StateEntry)
  | { id: string; kind: 'load_more' };

function PopoverButton(props: ComponentProps<typeof Button>) {
  const { close } = usePopover();
  return (
    <Button
      {...props}
      onClick={(e) => {
        close?.();
        props?.onClick?.(e);
      }}
    />
  );
}

const stateObjectStyles = tv({
  slots: {
    objectKeyCell: '[&&&]:overflow-visible',
    objectKey: 'flex min-w-0 items-center gap-2',
    chevron:
      'h-5 w-5 shrink-0 rounded-md p-0.5 text-subtle group-data-[expanded=true]/row:rotate-90',
    objectIcon:
      'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border bg-surface text-muted shadow-xs',
    stateKeyCell: 'bg-subtle/30',
    valueButton:
      'group/value flex w-full min-w-0 items-center justify-start rounded-lg border-0 bg-transparent! px-1.5 py-0.5 text-left font-mono text-xs text-muted shadow-none! hover:bg-transparent! pressed:bg-transparent!',
    valueButtonContent:
      'inline-flex max-w-full min-w-0 items-center gap-1 overflow-hidden rounded-lg px-1.5 py-0.5 group-hover/value:bg-muted group-pressed/value:bg-emphasis',
    valueButtonMeta: 'shrink-0 font-sans text-0.5xs text-subtle',
    valueStatus: 'px-3 py-2 text-xs text-muted',
    sizeText:
      'block max-w-full truncate font-mono text-xs whitespace-nowrap text-muted',
    collapsedPreview:
      'flex max-w-full min-w-0 items-baseline gap-1 overflow-hidden font-mono text-xs whitespace-nowrap text-muted',
    collapsedPreviewPair: 'inline-flex max-w-full min-w-0 items-baseline gap-1',
    collapsedPreviewKey:
      'inline-block max-w-[18ch] min-w-0 truncate align-bottom font-medium text-tertiary',
    collapsedPreviewValue:
      'inline-block max-w-[28ch] truncate align-bottom text-muted',
    collapsedPreviewPunctuation: 'shrink-0 text-subtle',
    refreshingStatus:
      'flex min-w-0 items-center gap-1.5 text-xs text-subtle italic',
    childStatus: 'flex min-w-0 items-center gap-1.5 text-xs text-muted',
    actionsCell: '[&&&]:overflow-visible',
    actions: 'flex min-w-0 items-center justify-end gap-1.5',
    objectActionButton:
      'invisible absolute right-full z-2 translate-x-px rounded-l-md rounded-r-none px-2 py-0.5 [font-size:inherit] [line-height:inherit] group-focus-within:visible group-hover:visible',
    childObjectCell: 'bg-subtle/30',
    childRow: 'bg-surface hover:bg-subtle',
    childRowLast: '[&_td]:border-b! [&_td]:border-default',
    loadMoreCell: 'bg-subtle/60',
  },
});

export function getObjectKeyColumnName(
  serviceType: StateServiceType | undefined,
) {
  if (serviceType === 'workflow') {
    return 'Workflow ID';
  }
  if (serviceType === 'virtual_object') {
    return 'Object key';
  }
  return 'Service key';
}

function getObjectIdentityColumnName(
  serviceType: StateServiceType | undefined,
) {
  if (serviceType === 'workflow') {
    return 'Workflow run';
  }
  if (serviceType === 'virtual_object') {
    return 'Virtual Object instance';
  }
  return getObjectKeyColumnName(serviceType);
}

function useStateObjectEntries(
  serviceName: string,
  row: StateObjectRecord,
  enabled: boolean,
) {
  const entriesQuery = useListVirtualObjectStateEntries(
    serviceName,
    row.key,
    row.scope,
    { enabled, pageSize: STATE_ENTRIES_PAGE_SIZE },
  );
  const loadedEntries = useMemo(
    () => entriesQuery.data?.pages.flatMap((page) => page?.entries ?? []),
    [entriesQuery.data],
  );

  return { entriesQuery, loadedEntries };
}

export function StateObjectTable({
  items,
  codecOptions,
  serviceName,
  serviceType,
  isLoading,
  isLoadingPreviews,
  emptyPlaceholder,
  numOfRows,
  onEditObject,
  onDeleteObject,
  onEditValue,
}: {
  items: StateObjectRecord[];
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  serviceType?: StateServiceType;
  isLoading?: boolean;
  isLoadingPreviews?: boolean;
  emptyPlaceholder: ReactNode;
  numOfRows: number;
  onEditObject: (row: StateObjectRecord) => void;
  onDeleteObject: (row: StateObjectRecord) => void;
  onEditValue: (row: StateObjectRecord, stateKey: string) => void;
}) {
  const { baseUrl } = useRestateContext();
  const columns = useMemo<PanelTableColumn<StateTableColumnId>[]>(
    () => [
      {
        id: 'object_key',
        name: getObjectIdentityColumnName(serviceType),
        isRowHeader: true,
        defaultWidth: '1fr',
        minWidth: 180,
      },
      {
        id: 'state_key',
        name: 'State key',
        defaultWidth: 160,
        minWidth: 120,
      },
      {
        id: 'value',
        name: 'Value',
        defaultWidth: '2fr',
        minWidth: 240,
      },
      sizeColumn,
      {
        id: 'actions',
        name: 'Actions',
        hideLabel: true,
        width: 72,
      },
    ],
    [serviceType],
  );
  const [expandedKeys, setExpandedKeys] = useState<Set<Key>>(() => new Set());
  const itemIds = useMemo(
    () => new Set<Key>(items.map((item) => item.id)),
    [items],
  );
  const visibleExpandedKeys = useMemo(
    () =>
      new Set<Key>(
        Array.from(expandedKeys).filter((itemId) => itemIds.has(itemId)),
      ),
    [expandedKeys, itemIds],
  );
  const objectRows = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const toggleExpanded = useCallback((rowId: Key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  }, []);

  return (
    <PanelTable
      aria-label="State"
      columns={columns}
      columnWidthsStorageKey="state-objects-user-col-widths-v2"
      items={items}
      emptyPlaceholder={emptyPlaceholder}
      isLoading={isLoading}
      numOfRows={numOfRows}
      treeColumn="object_key"
      expandedKeys={visibleExpandedKeys}
      onExpandedChange={(nextExpandedKeys) => {
        setExpandedKeys(new Set(nextExpandedKeys));
      }}
      onRowAction={(rowId) => {
        const row = objectRows.get(String(rowId));
        if (row) {
          toggleExpanded(row.id);
        }
      }}
      bodyDependencies={[
        codecOptions,
        visibleExpandedKeys,
        baseUrl,
        serviceName,
        serviceType,
        isLoadingPreviews,
      ]}
      rowDependencies={[codecOptions, visibleExpandedKeys, isLoadingPreviews]}
      renderCell={(row, col) => (
        <StateObjectCell
          row={row}
          col={col}
          codecOptions={codecOptions}
          baseUrl={baseUrl}
          serviceName={serviceName}
          serviceType={serviceType}
          isExpanded={visibleExpandedKeys.has(row.id)}
          isLoadingPreview={isLoadingPreviews}
          onEditObject={onEditObject}
          onDeleteObject={onDeleteObject}
        />
      )}
      renderChildRows={(row, tableColumns) => (
        <StateObjectChildRows
          row={row}
          columns={tableColumns}
          codecOptions={codecOptions}
          serviceName={serviceName}
          isExpanded={visibleExpandedKeys.has(row.id)}
          onEditValue={(stateKey) => onEditValue(row, stateKey)}
        />
      )}
    />
  );
}

export function StateEntriesTable({
  codecOptions,
  serviceName,
  serviceKey,
  scope,
  emptyPlaceholder,
  onEditValue,
}: {
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  serviceKey: string;
  scope?: string;
  emptyPlaceholder?: ReactNode;
  onEditValue: (stateKey: string) => void;
}) {
  const columns = useMemo<PanelTableColumn<StateTableColumnId>[]>(
    () => [
      {
        id: 'state_key',
        name: 'State key',
        isRowHeader: true,
        defaultWidth: 280,
        minWidth: 180,
      },
      {
        id: 'value',
        name: 'Value',
        minWidth: 360,
      },
      sizeColumn,
      {
        id: 'actions',
        name: 'Actions',
        hideLabel: true,
        width: 72,
      },
    ],
    [],
  );
  const row = useMemo<StateObjectRecord>(
    () => ({
      id: `${serviceKey}\x00${scope ?? ''}`,
      key: serviceKey,
      ...(scope !== undefined ? { scope } : {}),
      state: [],
    }),
    [scope, serviceKey],
  );
  const { entriesQuery, loadedEntries } = useStateObjectEntries(
    serviceName,
    row,
    true,
  );
  const items = useMemo<StateEntriesTableRow[]>(
    () => [
      ...(loadedEntries ?? []).map((entry) => ({
        id: `${row.id}\x00${entry.name}`,
        kind: 'state' as const,
        ...entry,
      })),
      ...(entriesQuery.hasNextPage
        ? [{ id: `${row.id}\x00__load_more__`, kind: 'load_more' as const }]
        : []),
    ],
    [entriesQuery.hasNextPage, loadedEntries, row.id],
  );

  return (
    <PanelTable
      aria-label="State"
      columns={columns}
      columnWidthsStorageKey="state-entries-user-col-widths"
      items={items}
      isLoading={entriesQuery.isPending}
      error={entriesQuery.error}
      numOfRows={5}
      emptyPlaceholder={emptyPlaceholder}
      bodyDependencies={[
        codecOptions,
        row,
        serviceName,
        onEditValue,
        entriesQuery.dataUpdatedAt,
        entriesQuery.hasNextPage,
        entriesQuery.isFetchingNextPage,
      ]}
      rowDependencies={[codecOptions, row, serviceName]}
      renderCell={(entry, col) =>
        entry.kind === 'load_more' ? (
          <StateLoadMoreCell
            col={col}
            isFetchingNextPage={entriesQuery.isFetchingNextPage}
            onLoadMore={() => entriesQuery.fetchNextPage()}
          />
        ) : (
          <StateEntryCell
            row={row}
            entry={entry}
            col={col}
            codecOptions={codecOptions}
            serviceName={serviceName}
            onEditValue={onEditValue}
          />
        )
      }
    />
  );
}

function StateObjectCell({
  row,
  col,
  codecOptions,
  baseUrl,
  serviceName,
  serviceType,
  isExpanded,
  isLoadingPreview,
  onEditObject,
  onDeleteObject,
}: {
  row: StateObjectRecord;
  col: PanelTableColumn<StateTableColumnId>;
  codecOptions?: RestateCodecOptions;
  baseUrl: string;
  serviceName: string;
  serviceType?: StateServiceType;
  isExpanded: boolean;
  isLoadingPreview?: boolean;
  onEditObject: (row: StateObjectRecord) => void;
  onDeleteObject: (row: StateObjectRecord) => void;
}) {
  const {
    objectKeyCell,
    objectKey,
    chevron,
    actionsCell,
    actions,
    objectActionButton,
  } = stateObjectStyles();

  if (col.id === 'object_key') {
    return (
      <Cell className={objectKeyCell()}>
        <div className={objectKey()}>
          <Button slot="chevron" variant="icon" className={chevron()}>
            <Icon name={IconName.ChevronRight} className="h-full w-full" />
          </Button>
          <StateObjectIdentityTarget
            row={row}
            baseUrl={baseUrl}
            serviceName={serviceName}
            serviceType={serviceType}
          />
        </div>
      </Cell>
    );
  }

  if (col.id === 'value') {
    if (isExpanded) {
      return (
        <Cell>
          <StateObjectRefreshingStatus row={row} serviceName={serviceName} />
        </Cell>
      );
    }

    return (
      <Cell>
        <StateObjectCollapsedPreview
          row={row}
          codecOptions={codecOptions}
          serviceName={serviceName}
          isLoadingPreview={isLoadingPreview}
        />
      </Cell>
    );
  }

  if (col.id === 'actions') {
    return (
      <Cell className={actionsCell()}>
        <div className={actions()}>
          <SplitButton
            mini
            menus={
              <>
                <DropdownItem value="edit">Edit…</DropdownItem>
                <DropdownItem destructive value="delete">
                  Delete…
                </DropdownItem>
              </>
            }
            splitClassName="rounded-r-lg px-1.5 py-1"
            onSelect={(key) => {
              if (key === 'edit') {
                onEditObject(row);
              }
              if (key === 'delete') {
                onDeleteObject(row);
              }
            }}
          >
            <PopoverButton
              variant="secondary"
              onClick={() => onEditObject(row)}
              className={objectActionButton()}
            >
              Edit
            </PopoverButton>
          </SplitButton>
        </div>
      </Cell>
    );
  }

  return <Cell />;
}

function StateObjectIdentityTarget({
  row,
  baseUrl,
  serviceName,
  serviceType,
}: {
  row: StateObjectRecord;
  baseUrl: string;
  serviceName: string;
  serviceType?: StateServiceType;
}) {
  const identityScope = row.scope === undefined ? {} : { scope: row.scope };

  if (serviceType === 'workflow') {
    const identity = {
      service: serviceName,
      id: row.key,
      ...identityScope,
    };
    return (
      <WorkflowRunTarget
        density="tight"
        identity={identity}
        href={workflowRunHref(baseUrl, identity)}
        showService={false}
        containerClassName="max-w-full min-w-0"
      />
    );
  }

  if (serviceType === 'virtual_object') {
    const identity = {
      service: serviceName,
      key: row.key,
      ...identityScope,
    };
    return (
      <VirtualObjectInstanceTarget
        density="tight"
        identity={identity}
        href={virtualObjectInstanceHref(baseUrl, identity)}
        showService={false}
        containerClassName="max-w-full min-w-0"
      />
    );
  }

  const { objectIcon } = stateObjectStyles();
  return (
    <>
      <span className={objectIcon()}>
        <Icon name={IconName.Database} className="h-full w-full p-1" />
      </span>
      <KeyCell serviceKey={row.key} className="text-0.5xs font-medium" />
    </>
  );
}

function StateObjectRefreshingStatus({
  row,
  serviceName,
}: {
  row: StateObjectRecord;
  serviceName: string;
}) {
  const { refreshingStatus } = stateObjectStyles();
  const { entriesQuery } = useStateObjectEntries(serviceName, row, false);
  const isRefreshing =
    entriesQuery.isFetching &&
    !entriesQuery.isFetchingNextPage &&
    Boolean(entriesQuery.data);

  if (!isRefreshing) {
    return null;
  }

  return (
    <span className={refreshingStatus()}>
      <Spinner size="sm" />
      Refreshing keys…
    </span>
  );
}

function StateObjectCollapsedPreview({
  row,
  codecOptions,
  serviceName,
  isLoadingPreview,
}: {
  row: StateObjectRecord;
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  isLoadingPreview?: boolean;
}) {
  const {
    collapsedPreview,
    collapsedPreviewPair,
    collapsedPreviewKey,
    collapsedPreviewValue,
    collapsedPreviewPunctuation,
  } = stateObjectStyles();
  const { entriesQuery, loadedEntries } = useStateObjectEntries(
    serviceName,
    row,
    false,
  );
  const entries = loadedEntries ?? row.state;

  if (isLoadingPreview && !loadedEntries && row.state.length === 0) {
    return <Skeleton shape="block" className="block h-4 w-44 max-w-full" />;
  }
  const previewState = entries.slice(0, COLLAPSED_STATE_PREVIEW_KEYS);
  const isComplete = Boolean(loadedEntries) && !entriesQuery.hasNextPage;
  const showEllipsis = !isComplete || entries.length > previewState.length;

  return (
    <span className={collapsedPreview()}>
      <span className={collapsedPreviewPunctuation()}>{'{'}</span>
      {previewState.map((state, index) => (
        <Fragment key={state.name}>
          {index > 0 ? (
            <span className={collapsedPreviewPunctuation()}>,</span>
          ) : null}
          <span className={collapsedPreviewPair()}>
            <span className={collapsedPreviewKey()}>{state.name}</span>
            <span className={collapsedPreviewPunctuation()}>:</span>
            {state.value !== undefined ? (
              <StaticCodecOptionsProvider
                options={{
                  ...codecOptions,
                  key: row.key,
                  command: {
                    type: 'GetState',
                    name: state.name,
                  },
                }}
              >
                <DecodedValue
                  value={state.value}
                  isBase64
                  className={collapsedPreviewValue()}
                />
              </StaticCodecOptionsProvider>
            ) : (
              <>
                <span className={collapsedPreviewPunctuation()}>{'<'}</span>
                <span className={collapsedPreviewValue()}>
                  {formatBytes(state.size)}
                </span>
                <span className={collapsedPreviewPunctuation()}>{'>'}</span>
              </>
            )}
          </span>
        </Fragment>
      ))}
      {showEllipsis ? (
        <>
          {previewState.length > 0 ? (
            <span className={collapsedPreviewPunctuation()}>,</span>
          ) : null}
          <span className={collapsedPreviewPunctuation()}>...</span>
        </>
      ) : null}
      <span className={collapsedPreviewPunctuation()}>{'}'}</span>
    </span>
  );
}

function StateObjectChildRows({
  row,
  columns,
  codecOptions,
  serviceName,
  isExpanded,
  onEditValue,
}: {
  row: StateObjectRecord;
  columns: PanelTableColumn[];
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  isExpanded: boolean;
  onEditValue: (stateKey: string) => void;
}) {
  const { entriesQuery, loadedEntries } = useStateObjectEntries(
    serviceName,
    row,
    isExpanded,
  );
  const entries = loadedEntries ?? row.state.slice(0, STATE_ENTRIES_PAGE_SIZE);
  const hasError = Boolean(entriesQuery.error);
  const status = hasError
    ? 'error'
    : !loadedEntries
      ? 'loading'
      : entries.length === 0
        ? 'empty'
        : undefined;
  const trailingRow: StateChildRow | undefined = status
    ? { id: `${row.id}\x00__${status}__`, kind: 'status', status }
    : entriesQuery.hasNextPage
      ? { id: `${row.id}\x00__load_more__`, kind: 'load_more' }
      : undefined;
  const childRows: StateChildRow[] = [
    ...entries.map(({ name, value, size }) => ({
      id: `${row.id}\x00${name}`,
      kind: 'state' as const,
      name,
      ...(value !== undefined ? { value } : {}),
      size,
    })),
    ...(trailingRow ? [trailingRow] : []),
  ];
  const { childRow, childRowLast } = stateObjectStyles();
  const lastChildRowId = childRows.at(-1)?.id;

  return (
    <Collection
      items={childRows}
      dependencies={[
        row.key,
        row.scope,
        columns,
        codecOptions,
        serviceName,
        entriesQuery.dataUpdatedAt,
        entriesQuery.error,
        entriesQuery.hasNextPage,
        entriesQuery.isFetchingNextPage,
        Boolean(loadedEntries),
      ]}
    >
      {(child) => (
        <Row
          id={child.id}
          columns={columns}
          hasLeadingCell
          className={childRow({
            className: child.id === lastChildRowId ? childRowLast() : undefined,
          })}
        >
          {(col) => (
            <StateChildCell
              row={row}
              child={child}
              col={col}
              codecOptions={codecOptions}
              serviceName={serviceName}
              error={entriesQuery.error}
              isFetchingNextPage={entriesQuery.isFetchingNextPage}
              onLoadMore={() => entriesQuery.fetchNextPage()}
              onRetry={() => entriesQuery.refetch()}
              onEditValue={onEditValue}
            />
          )}
        </Row>
      )}
    </Collection>
  );
}

function StateChildCell({
  row,
  child,
  col,
  codecOptions,
  serviceName,
  error,
  isFetchingNextPage,
  onLoadMore,
  onRetry,
  onEditValue,
}: {
  row: StateObjectRecord;
  child: StateChildRow;
  col: PanelTableColumn;
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  error?: Error | null;
  isFetchingNextPage: boolean;
  onLoadMore: VoidFunction;
  onRetry: VoidFunction;
  onEditValue: (stateKey: string) => void;
}) {
  const { childObjectCell, loadMoreCell, childStatus } = stateObjectStyles();

  if (child.kind === 'status') {
    if (col.id === 'object_key') {
      return (
        <Cell className={loadMoreCell()}>
          {child.status === 'loading' ? (
            <span className={childStatus({ className: 'pl-7' })}>
              <Spinner size="sm" />
              Loading keys…
            </span>
          ) : child.status === 'empty' ? (
            <span className={childStatus({ className: 'pl-7' })}>
              No state keys
            </span>
          ) : (
            <span className={childStatus({ className: 'pl-7' })}>
              Couldn’t load keys
              <Button
                variant="secondary"
                onClick={onRetry}
                className="rounded-lg px-2 py-0.5 text-xs font-normal text-tertiary"
              >
                Retry
              </Button>
            </span>
          )}
        </Cell>
      );
    }
    if (col.id === 'value' && child.status === 'error') {
      return (
        <Cell className={loadMoreCell()}>
          <span className="block max-w-full truncate text-xs text-danger">
            {error?.message}
          </span>
        </Cell>
      );
    }
    return <Cell className={loadMoreCell()} />;
  }

  if (col.id === 'object_key') {
    return <Cell className={childObjectCell()} />;
  }

  if (child.kind === 'load_more') {
    return (
      <StateLoadMoreCell
        col={col}
        isFetchingNextPage={isFetchingNextPage}
        onLoadMore={onLoadMore}
      />
    );
  }

  return (
    <StateEntryCell
      row={row}
      entry={child}
      col={col}
      codecOptions={codecOptions}
      serviceName={serviceName}
      onEditValue={onEditValue}
    />
  );
}

function StateLoadMoreCell({
  col,
  isFetchingNextPage,
  onLoadMore,
}: {
  col: PanelTableColumn;
  isFetchingNextPage: boolean;
  onLoadMore: VoidFunction;
}) {
  const { loadMoreCell } = stateObjectStyles();

  if (col.id !== 'state_key') {
    return <Cell className={loadMoreCell()} />;
  }

  return (
    <Cell className={loadMoreCell()}>
      <Button
        variant="secondary"
        onClick={onLoadMore}
        disabled={isFetchingNextPage}
        className="flex w-fit max-w-full items-center gap-1.5 truncate rounded-lg px-2 py-1 text-xs font-normal text-tertiary"
      >
        {isFetchingNextPage ? (
          <>
            <Spinner size="sm" />
            Loading more keys…
          </>
        ) : (
          'Load more keys'
        )}
      </Button>
    </Cell>
  );
}

function StateEntryCell({
  row,
  entry,
  col,
  codecOptions,
  serviceName,
  onEditValue,
}: {
  row: StateObjectRecord;
  entry: StateEntry;
  col: PanelTableColumn;
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  onEditValue: (stateKey: string) => void;
}) {
  const { stateKeyCell, actionsCell, actions, objectActionButton, sizeText } =
    stateObjectStyles();

  if (col.id === 'state_key') {
    return (
      <Cell className={stateKeyCell()}>
        <KeyCell serviceKey={entry.name} className="text-xs font-medium" />
      </Cell>
    );
  }

  if (col.id === 'size') {
    return (
      <Cell numeric>
        <span className={sizeText()}>{formatBytes(entry.size)}</span>
      </Cell>
    );
  }

  if (col.id === 'value') {
    return (
      <Cell>
        <StateValuePreview
          name={entry.name}
          value={entry.value}
          size={entry.size}
          row={row}
          codecOptions={codecOptions}
          serviceName={serviceName}
          onEdit={() => onEditValue(entry.name)}
        />
      </Cell>
    );
  }

  if (col.id === 'actions') {
    return (
      <Cell className={actionsCell()}>
        <div className={actions()}>
          <SplitButton
            mini
            menus={<DropdownItem value="edit">Edit…</DropdownItem>}
            splitClassName="rounded-r-lg px-1.5 py-1"
            onSelect={(key) => {
              if (key === 'edit') {
                onEditValue(entry.name);
              }
            }}
          >
            <PopoverButton
              onClick={() => onEditValue(entry.name)}
              variant="secondary"
              className={objectActionButton()}
            >
              Edit
            </PopoverButton>
          </SplitButton>
        </div>
      </Cell>
    );
  }

  return <Cell />;
}

const MAX_FILTER_VALUE_LENGTH = 200;

function toFilterValue(base64Value?: string) {
  if (!base64Value) return undefined;
  const text = uint8ArrayToUtf8OrByteArray(base64ToUint8Array(base64Value));
  if (typeof text !== 'string') return undefined;
  let value = text;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'string') value = parsed;
  } catch {
    value = text;
  }
  return value && value.length <= MAX_FILTER_VALUE_LENGTH ? value : undefined;
}

export function StateValuePreview({
  name,
  value,
  size,
  row,
  codecOptions,
  serviceName,
  onFilter,
  onEdit,
}: {
  name: string;
  value?: string;
  size: number;
  row: StateObjectRecord;
  codecOptions?: RestateCodecOptions;
  serviceName: string;
  onFilter?: (value: string) => void;
  onEdit: VoidFunction;
}) {
  const portalId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { EncodingWaterMark } = useRestateContext();
  const { valueButton, valueButtonContent, valueButtonMeta, valueStatus } =
    stateObjectStyles();
  const valueQuery = useGetVirtualObjectState(
    serviceName,
    row.key,
    row.scope,
    {
      enabled: isOpen && value === undefined,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
    },
    [name],
  );
  const fetchedValue = useMemo(() => {
    return valueQuery.data?.state.find((state) => state.name === name)?.value;
  }, [name, valueQuery.data]);
  const resolvedValue = value ?? fetchedValue;
  const isValueLoaded = resolvedValue !== undefined;
  const filterValue =
    onFilter && isOpen ? toFilterValue(resolvedValue) : undefined;
  const stateCodecOptions = {
    ...codecOptions,
    key: row.key,
    command: {
      type: 'GetState' as const,
      name,
    },
  };

  return (
    <Popover onOpenChange={setIsOpen}>
      <PopoverTrigger>
        <Button variant="secondary" className={valueButton()}>
          <span className={valueButtonContent()}>
            {EncodingWaterMark && isValueLoaded && (
              <EncodingWaterMark
                value={resolvedValue}
                mini
                className="shrink-0"
              />
            )}
            <span className="block min-w-0 truncate font-mono text-xs text-muted">
              {isValueLoaded ? (
                <StaticCodecOptionsProvider options={stateCodecOptions}>
                  <DecodedValue value={resolvedValue} isBase64 />
                </StaticCodecOptionsProvider>
              ) : (
                <span className="text-muted">Load value</span>
              )}
            </span>
            {!isValueLoaded ? (
              <span className={valueButtonMeta()}>{formatBytes(size)}</span>
            ) : null}
          </span>
        </Button>
      </PopoverTrigger>

      <PopoverContent>
        <DropdownSection
          className="mb-1 w-[90vw] max-w-[min(90vw,64rem)] overflow-auto py-0 pr-0 pl-4"
          title={
            <div className="flex min-w-0 items-center gap-2 text-0.5xs">
              <span className="min-w-0 truncate font-mono">
                <TruncateWithTooltip copyText={name}>
                  {name}
                </TruncateWithTooltip>
              </span>
              <Portal id={portalId} className="mr-1 ml-auto shrink-0" />
              {onFilter && filterValue !== undefined && (
                <PopoverButton
                  onClick={() => onFilter(filterValue)}
                  variant="secondary"
                  className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-normal"
                >
                  Filter by this value
                </PopoverButton>
              )}
              <PopoverButton
                onClick={onEdit}
                variant="secondary"
                className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-normal"
              >
                Edit
                <Icon name={IconName.ExternalLink} size="xs" />
              </PopoverButton>
            </div>
          }
        >
          {isValueLoaded ? (
            <StaticCodecOptionsProvider options={stateCodecOptions}>
              <Value
                value={resolvedValue}
                className="w-full py-0 font-mono text-xs"
                showCopyButton
                portalId={portalId}
                isBase64
              />
            </StaticCodecOptionsProvider>
          ) : valueQuery.error ? (
            <div className="py-3 pr-4">
              <ErrorBanner error={valueQuery.error} className="w-full" />
            </div>
          ) : (
            <div className={valueStatus()}>
              {valueQuery.isFetching ? 'Loading value…' : 'Value not found'}
            </div>
          )}
        </DropdownSection>
      </PopoverContent>
    </Popover>
  );
}

const stylesKey = tv({
  base: 'relative -ml-1 max-w-full min-w-0 font-mono text-tertiary',
  slots: {
    container: 'block max-w-full min-w-0 pl-1 align-middle',
    button:
      'relative -ml-1 block max-w-full min-w-0 rounded-md border-0 bg-transparent p-0 text-left font-mono text-tertiary shadow-none hover:bg-muted pressed:bg-emphasis',
  },
});

export function KeyCell({
  serviceKey,
  className,
  onOpen,
}: {
  serviceKey: string;
  className?: string;
  onOpen?: VoidFunction;
}) {
  const { base, container, button } = stylesKey();
  const content = (
    <div className={container({})}>
      <TruncateWithTooltip copyText={serviceKey}>
        {serviceKey}
      </TruncateWithTooltip>
    </div>
  );

  if (onOpen) {
    return (
      <Button variant="icon" onClick={onOpen} className={button({ className })}>
        {content}
      </Button>
    );
  }

  return <div className={base({ className })}>{content}</div>;
}
