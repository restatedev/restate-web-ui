import {
  useQuerySessionObject,
  type SessionObjectQueryValue,
} from '@restate/data-access-admin-api-hooks';
import type { VirtualObjectInstanceIdentity } from '@restate/features-virtual-object-instance';
import { SubmitButton } from '@restate/ui-button';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import { FormFieldTextarea } from '@restate/ui-form-field';
import { IconName } from '@restate/ui-icons';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { useMemo, useState, type FormEvent } from 'react';

const DEFAULT_QUERY =
  "SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name";

function formatValue(value: SessionObjectQueryValue | undefined) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') {
    return '$bigint' in value ? value.$bigint : `base64:${value.$blob}`;
  }
  return String(value);
}

export function SessionObjectDatabase({
  identity,
}: {
  identity: VirtualObjectInstanceIdentity;
}) {
  const [sql, setSql] = useState('');
  const { data, error, isFetching, refetch } = useQuerySessionObject(
    identity.service,
    identity.key,
    sql,
    {
      enabled: Boolean(sql),
      retry: false,
      staleTime: 0,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );

  const columns = useMemo<PanelTableColumn[]>(
    () =>
      (data?.columns ?? []).map((name, index) => ({
        id: String(index),
        name,
        isRowHeader: index === 0,
        allowsSorting: false,
        minWidth: 100,
      })),
    [data?.columns],
  );
  const items = useMemo(
    () => (data?.rows ?? []).map((row, index) => ({ id: String(index), row })),
    [data?.rows],
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = String(
      new FormData(event.currentTarget).get('sql') ?? '',
    ).trim();
    if (next === sql) void refetch();
    else setSql(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-2 px-3 pt-[calc(var(--cp-section-pt,0px)+0.75rem)]"
      >
        <FormFieldTextarea
          name="sql"
          label="Query this key's database"
          defaultValue={DEFAULT_QUERY}
          rows={4}
          required
        />
        <div className="flex items-center justify-between gap-2 text-xs text-subtle">
          <span>
            Read-only. Runs on the committed state, on the service's deployment.
          </span>
          <SubmitButton isPending={isFetching}>Run</SubmitButton>
        </div>
      </form>
      {sql && (
        <div className="-mt-[var(--cp-toolbar-tuck,0px)]">
          <PanelTable
            aria-label="Session Object database"
            columns={
              columns.length > 0
                ? columns
                : [{ id: '__empty__', name: '', isRowHeader: true }]
            }
            items={isFetching || error ? [] : items}
            bodyDependencies={[columns, error]}
            rowDependencies={[columns]}
            isLoading={isFetching}
            numOfRows={Math.min(items.length || 5, 8)}
            emptyPlaceholder={
              error ? (
                <EmptyState
                  icon={IconName.TriangleAlert}
                  intent="danger"
                  title="Couldn’t run query"
                >
                  <ErrorBanner error={error} className="w-full" />
                </EmptyState>
              ) : (
                <EmptyState
                  icon={IconName.Database}
                  title="No results found"
                  description="Your query ran successfully but returned no rows."
                />
              )
            }
            renderCell={(item, col) => (
              <Cell key={col.id}>
                <TruncateWithTooltip>
                  {formatValue(item.row[Number(col.id)])}
                </TruncateWithTooltip>
              </Cell>
            )}
          />
        </div>
      )}
      {data && !isFetching && !error && (
        <div className="px-4 pb-2 text-right text-xs text-subtle">
          <span className="font-medium text-muted">
            {formatNumber(data.rows.length)}
          </span>{' '}
          {data.rows.length === 1 ? 'row' : 'rows'}
          {data.truncated ? ' (truncated)' : ''}
        </div>
      )}
    </div>
  );
}
