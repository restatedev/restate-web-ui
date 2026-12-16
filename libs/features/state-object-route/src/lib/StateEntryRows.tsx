import { useListVirtualObjectStateEntries } from '@restate/data-access-admin-api-hooks';
import { useResolvedCodecOptions } from '@restate/features-codec';
import { useEditStateContext } from '@restate/features-edit-state';
import { Button } from '@restate/ui-button';
import { Spinner } from '@restate/ui-loading';
import { Cell, type PanelTableColumn, Row } from '@restate/ui-table';
import { formatBytes } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useMemo } from 'react';
import { Collection } from 'react-aria-components';
import {
  KeyCell,
  STATE_ENTRIES_PAGE_SIZE,
  StateValuePreview,
} from './StateObjectTable';
import type { StateEntry } from './types';
import type { StatePreviewResult } from './useStatePreviews';

const styles = tv({
  slots: {
    row: 'bg-surface hover:bg-subtle',
    nameCell: 'bg-subtle/30 pl-9',
    value: 'flex min-w-0 items-center gap-3 pr-4',
    preview: 'min-w-0 flex-1',
    size: 'shrink-0 font-mono text-xs text-muted',
    status: 'flex min-w-0 items-center gap-1.5 text-xs text-muted',
  },
});

type StateEntryRowsStatus = 'loading' | 'empty' | 'error' | 'more';
type StateEntryRow = { id: string } & (
  | { kind: 'entry'; entry: StateEntry }
  | { kind: StateEntryRowsStatus }
);

export interface StateEntryRowsProps {
  rowId: string;
  service: string;
  serviceKey: string;
  scope?: string;
  state: StatePreviewResult;
  columns: PanelTableColumn[];
  isExpanded: boolean;
  onFilter?: (stateKey: string, value: string) => void;
}

export function StateEntryRows({
  rowId,
  service,
  serviceKey,
  scope,
  state,
  columns,
  isExpanded,
  onFilter,
}: StateEntryRowsProps) {
  const s = styles();
  const setEditState = useEditStateContext();
  const query = useListVirtualObjectStateEntries(service, serviceKey, scope, {
    enabled: isExpanded,
    pageSize: STATE_ENTRIES_PAGE_SIZE,
  });
  const codecOptions = useResolvedCodecOptions(
    useMemo(
      () =>
        isExpanded ? { service: { value: { name: service } } } : undefined,
      [isExpanded, service],
    ),
  );
  const object = useMemo(
    () => ({
      id: rowId,
      key: serviceKey,
      ...(scope !== undefined ? { scope } : {}),
      state: [],
    }),
    [rowId, scope, serviceKey],
  );
  const loadedEntries = useMemo(
    () => query.data?.pages.flatMap((page) => page?.entries ?? []),
    [query.data],
  );
  const preview = state.status === 'loaded' ? state.preview : undefined;
  const previewEntries = useMemo(
    () =>
      (preview?.entries ?? [])
        .slice()
        .sort((a, b) => (a.name < b.name ? -1 : 1)),
    [preview],
  );
  const isPreviewComplete = previewEntries.length === preview?.numKeys;
  const entries = loadedEntries ?? previewEntries;
  const status: StateEntryRowsStatus | undefined = query.error
    ? 'error'
    : !loadedEntries
      ? isPreviewComplete
        ? undefined
        : 'loading'
      : query.hasNextPage
        ? 'more'
        : entries.length === 0
          ? 'empty'
          : undefined;
  const rows: StateEntryRow[] = [
    ...entries.map((entry) => ({
      id: `${rowId}\x00${entry.name}`,
      kind: 'entry' as const,
      entry,
    })),
    ...(status ? [{ id: `${rowId}\x00__${status}__`, kind: status }] : []),
  ];
  const [nameColumn, ...otherColumns] = columns;

  return (
    <Collection
      items={rows}
      dependencies={[
        object,
        previewEntries,
        columns,
        codecOptions,
        onFilter,
        query.dataUpdatedAt,
        query.error,
        query.hasNextPage,
        query.isFetchingNextPage,
      ]}
    >
      {(row) => (
        <Row
          id={row.id}
          columns={columns.slice(0, 2)}
          hasLeadingCell
          className={s.row()}
        >
          {(column) =>
            column.id === nameColumn?.id ? (
              <Cell className={s.nameCell()}>
                {row.kind === 'entry' && (
                  <KeyCell
                    serviceKey={row.entry.name}
                    className="text-xs font-medium"
                  />
                )}
              </Cell>
            ) : (
              <Cell colSpan={otherColumns.length}>
                {row.kind === 'entry' ? (
                  <div className={s.value()}>
                    <div className={s.preview()}>
                      <StateValuePreview
                        name={row.entry.name}
                        value={row.entry.value}
                        size={row.entry.size}
                        row={object}
                        codecOptions={codecOptions}
                        serviceName={service}
                        onFilter={
                          onFilter &&
                          ((value) => onFilter(row.entry.name, value))
                        }
                        onEdit={() =>
                          setEditState({
                            isEditing: true,
                            isDeleting: false,
                            key: row.entry.name,
                            service,
                            objectKey: serviceKey,
                            resolveCodecMetadata: true,
                            scope,
                          })
                        }
                      />
                    </div>
                    <span className={s.size()}>
                      {formatBytes(row.entry.size)}
                    </span>
                  </div>
                ) : row.kind === 'more' ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={query.isFetchingNextPage}
                    onClick={() => query.fetchNextPage()}
                  >
                    {query.isFetchingNextPage
                      ? 'Loading more keys…'
                      : 'Load more keys'}
                  </Button>
                ) : (
                  <span className={s.status()}>
                    {row.kind === 'loading' ? (
                      <>
                        <Spinner size="sm" />
                        Loading keys…
                      </>
                    ) : row.kind === 'empty' ? (
                      'No state keys'
                    ) : (
                      <>
                        Couldn’t load keys
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => query.refetch()}
                        >
                          Retry
                        </Button>
                      </>
                    )}
                  </span>
                )}
              </Cell>
            )
          }
        </Row>
      )}
    </Collection>
  );
}
