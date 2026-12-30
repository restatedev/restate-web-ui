import { useTableSort } from '@restate/ui-table';
import { useListVqueues } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { useRestateContext } from '@restate/features-restate-context';
import { omitScopeField, toScopeFilters } from '@restate/util-scope';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
  RefreshButton,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import {
  AddFilterTrigger,
  FilterBuilder,
  readFilterClauses,
  useFilterBuilder,
  writeFilterClauses,
} from '@restate/ui-filter-builder';
import { IconName } from '@restate/ui-icons';
import { useCallback, useMemo, useRef } from 'react';

import { Form, useSearchParams } from 'react-router';
import { FlowControlHeader, useFlowControlTabs } from './FlowControlPage';
import { VQUEUE_LIST_QUERY_SIZE } from './limits.constants';
import { VQueueTable } from './VQueueTable';
import {
  createVQueueIdFilter,
  getVQueueIdFilterValue,
  toVQueueFilters,
  VQUEUE_FILTER_SCHEMA,
} from './limits.vqueueFilters';

type ListVQueuesRequestBody = components['schemas']['ListVQueuesRequestBody'];
type VQueueSortField = components['schemas']['VQueueSort']['field'];

const SORT_FIELDS = {
  vqueue: 'id',
  serviceLock: 'service',
  scope: 'scope',
  stages: 'unfinished',
  lastActivity: 'lastActivity',
} as const satisfies Record<string, VQueueSortField>;

const TABLE_SORT = { columns: Object.keys(SORT_FIELDS) } as const;

const FILTERED_TABLE_SORT = {
  ...TABLE_SORT,
  initial: { column: 'vqueue', direction: 'ascending' },
} as const;

function VQueuesComponent() {
  const { baseUrl, scope } = useRestateContext();
  const schema = useMemo(
    () => omitScopeField(VQUEUE_FILTER_SCHEMA, scope),
    [scope],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = useFlowControlTabs(baseUrl, 'vqueues');
  const searchString = searchParams.toString();
  const committedFilters = useMemo(
    () => readFilterClauses(new URLSearchParams(searchString), schema),
    [searchString, schema],
  );
  const query = useFilterBuilder(committedFilters);
  const formRef = useRef<HTMLFormElement | null>(null);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Removing a filter updates the list before this callback runs, but the
  // current render still exposes the old items. Defer submission until React
  // commits the removal so the URL is written from the updated list.
  // TODO: Have FilterBuilder provide the next items and remove this timer.
  const scheduleSubmit = useCallback(() => {
    clearTimeout(submitTimerRef.current);
    submitTimerRef.current = setTimeout(
      () => formRef.current?.requestSubmit(),
      0,
    );
  }, []);
  const pickedFilters = useMemo(
    () => toVQueueFilters(committedFilters),
    [committedFilters],
  );
  const filters = useMemo(
    () => [...pickedFilters, ...toScopeFilters(scope)],
    [pickedFilters, scope],
  );
  const hasFilters = pickedFilters.length > 0;
  const [sortDescriptor, setSortDescriptor] = useTableSort(
    filters.length > 0 ? FILTERED_TABLE_SORT : TABLE_SORT,
  );
  const request = useMemo<ListVQueuesRequestBody>(
    () => ({
      ...(filters.length > 0 && {
        filters,
      }),
      ...(sortDescriptor && {
        sort: {
          field:
            SORT_FIELDS[sortDescriptor.column as keyof typeof SORT_FIELDS] ??
            'lastActivity',
          order: sortDescriptor.direction === 'ascending' ? 'ASC' : 'DESC',
        },
      }),
      limit: VQUEUE_LIST_QUERY_SIZE,
    }),
    [filters, sortDescriptor],
  );
  const vqueues = useListVqueues(request, { paginated: true });
  const clearFilters = hasFilters
    ? () =>
        setSearchParams(writeFilterClauses(searchParams, []), {
          preventScrollReset: true,
        })
    : undefined;
  const emptyTitle = hasFilters
    ? 'No matching VQueues'
    : scope
      ? 'No VQueues in this scope'
      : 'No VQueues';
  const emptyDescription = hasFilters
    ? 'Try adjusting the active filters.'
    : 'VQueues appear as invocations enter service queues.';

  const applyVQueueId = useCallback(
    (input: string) => {
      const value = getVQueueIdFilterValue(input);
      if (!value) {
        return false;
      }
      const clause = createVQueueIdFilter(value);
      if (query.getItem(clause.id)) {
        query.update(clause.id, clause);
      } else {
        query.append(clause);
      }
      scheduleSubmit();
      return true;
    },
    [query, scheduleSubmit],
  );

  const pageToolbar = (
    <>
      <Form
        ref={formRef}
        className="min-w-0 flex-auto"
        onSubmit={(event) => {
          event.preventDefault();
          setSearchParams(writeFilterClauses(searchParams, query.items), {
            preventScrollReset: true,
          });
        }}
      >
        <FilterBuilder query={query} schema={schema} multiple>
          <AddFilterTrigger
            variant="toolbar"
            placeholder="Filter VQueues…"
            title="VQueue filters"
            onInputSubmit={applyVQueueId}
            inputSubmitLabel={(value) =>
              getVQueueIdFilterValue(value) ? 'Filter by ID' : undefined
            }
            onItemRemove={scheduleSubmit}
            onClear={clearFilters}
          />
        </FilterBuilder>
      </Form>
      <RefreshButton
        isFetching={vqueues.isFetching || vqueues.isFetchingNextPage}
        label="Refresh VQueues"
        busyLabel="Refreshing VQueues"
        onClick={() => void vqueues.refetch()}
      />
    </>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <FlowControlHeader page="VQueues" />
      <ContentPanel tabs={tabs}>
        <ContentPanelToolbar variant="search">
          {pageToolbar}
        </ContentPanelToolbar>
        <ContentPanelBody bottomSpace>
          <ContentPanelSection flush>
            <SnapshotTimeProvider lastSnapshot={vqueues.dataUpdatedAt}>
              <VQueueTable
                baseUrl={baseUrl}
                vqueues={vqueues}
                dependencies={[searchString, vqueues.isFetching]}
                sortDescriptor={sortDescriptor}
                onSortChange={setSortDescriptor}
                emptyPlaceholder={
                  <EmptyState
                    onClearFilters={clearFilters}
                    icon={hasFilters ? IconName.Search : IconName.Layers}
                    title={emptyTitle}
                    description={emptyDescription}
                  />
                }
              />
            </SnapshotTimeProvider>
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  );
}

export const vqueues = { Component: VQueuesComponent };
