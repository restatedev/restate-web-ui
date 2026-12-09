import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { useVersion } from '@restate/data-access-admin-api';
import {
  isServiceStateQuery,
  useListVirtualObjectState,
  useQueryVirtualObjectState,
} from '@restate/data-access-admin-api-hooks';
import { Button } from '@restate/ui-button';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { ErrorBanner } from '@restate/ui-error';
import {
  AddFilterTrigger,
  ClearFiltersButton,
  FilterBuilder,
  FilterChip,
  QueryClause,
  type QueryClauseSchema,
  type QueryClauseType,
  useFilterBuilder,
} from '@restate/ui-filter-builder';
import { Icon, IconName } from '@restate/ui-icons';
import { ListPageHeader } from '@restate/ui-layout';
import {
  Rail,
  RailLayout,
  RailMain,
  RailNav,
  RailNavPicker,
  type RailNavGroup,
  useIsRailVisible,
} from '@restate/ui-rail';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import {
  SnapshotTimeProvider,
  useDurationSinceLastSnapshot,
} from '@restate/util-snapshot-time';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDurations } from '@restate/util-intl';
import { Form, Navigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import invariant from 'tiny-invariant';
import { tv } from '@restate/util-styles';
import { useEditStateContext } from '@restate/features-edit-state';
import { useResolvedCodecOptions } from '@restate/features-codec';
import { useRestateContext } from '@restate/features-restate-context';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';
import {
  getStateServiceHref,
  getStateServiceSearch,
  rememberStateService,
  useValidateVirtualObject,
} from './stateServices';
import { getObjectKeyColumnName, StateObjectTable } from './StateObjectTable';
import { StateStorageBreakdown } from './StateStorageBreakdown';
import type { StateObjectRecord } from './types';

function urlKeyFor(schemaClause: QueryClauseSchema<QueryClauseType>) {
  if (schemaClause.metadata?.isSystem) {
    const column =
      (schemaClause.metadata?.column as string | undefined) ?? schemaClause.id;
    return `sysFilter_${column}`;
  }
  return `filter_${schemaClause.id}`;
}

function urlKeyForClause(clause: QueryClause<QueryClauseType>) {
  if (clause.type === 'KEY_VALUE') {
    return `filter_${clause.fieldValue}`;
  }
  return urlKeyFor(clause.schema);
}

function getQuery(
  searchParams: URLSearchParams,
  schema: QueryClauseSchema<QueryClauseType>[],
) {
  const clauses = schema
    .filter((schemaClause) => schemaClause.type !== 'KEY_VALUE')
    .flatMap((schemaClause) => {
      const rawValue = searchParams.get(urlKeyFor(schemaClause));
      if (rawValue) {
        return [QueryClause.fromJSON(schemaClause, rawValue)];
      }
      return [];
    });

  const customSchema = schema.find(
    (schemaClause) => schemaClause.type === 'KEY_VALUE',
  );
  if (customSchema) {
    const schemaKeys = new Set(schema.map(urlKeyFor));
    for (const [param, rawValue] of searchParams.entries()) {
      if (!param.startsWith('filter_') || schemaKeys.has(param)) continue;
      const fieldValue = param.slice('filter_'.length);
      if (!fieldValue) continue;
      const parsed = QueryClause.fromJSON(customSchema, rawValue);
      clauses.push(
        new QueryClause(customSchema, { ...parsed.value, fieldValue }),
      );
      break;
    }
  }

  return clauses;
}

function clausesToFilterArgs(clauses: QueryClause<QueryClauseType>[]): {
  systemFilters: FilterItem[];
  stateFilter?: FilterItem;
} {
  const systemFilters: FilterItem[] = [];
  let stateFilter: FilterItem | undefined;
  for (const clause of clauses) {
    if (!clause.isValid) continue;
    const operation = clause.value.operation;
    if (!operation) continue;
    const column = clause.schema.metadata?.column as string | undefined;
    const filter = {
      field: column ?? clause.fieldValue,
      operation,
      type: clause.type === 'KEY_VALUE' ? 'STRING' : clause.type,
      value: clause.value.value,
    } as FilterItem;
    if (clause.schema.metadata?.isSystem) {
      systemFilters.push(filter);
    } else {
      stateFilter = filter;
    }
  }
  return { systemFilters, stateFilter };
}

const CUSTOM_KEY_ID = `__rs-state-key__`;
const SERVICE_KEY_CLAUSE_ID = '__sys_service_key';

const stateRouteStyles = tv({
  base: 'relative flex min-h-0 flex-1 flex-col',
  variants: {
    hasStorageBreakdown: {
      true: 'gap-4',
      false: '',
    },
  },
});

const toolbarStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-wrap items-end justify-end gap-2',
    form: 'min-w-0 flex-[1_1_18rem]',
    actions: 'flex shrink-0 items-end gap-2',
    refreshIcon: 'h-3.5 w-3.5',
    loadingNote: 'px-4 pt-3 text-xs text-subtle',
  },
  variants: {
    isFetching: { true: { refreshIcon: 'animate-spin' } },
  },
});

function hasStateFilters(searchParams: URLSearchParams) {
  return Array.from(searchParams.keys()).some(
    (key) => key.startsWith('filter_') || key.startsWith('sysFilter_'),
  );
}

function sortedSearch(searchParams: URLSearchParams) {
  const sorted = new URLSearchParams(searchParams);
  sorted.sort();
  return sorted.toString();
}

function Component() {
  const [searchParams, setSearchParams] = useSearchParams();

  const { virtualObject: serviceName } = useParams<{
    virtualObject: string;
  }>();
  invariant(serviceName, 'Missing virtualObject param');
  const {
    isValid,
    isValidating,
    redirectTo,
    serviceType,
    virtualObjects,
    workflows,
  } = useValidateVirtualObject(serviceName);
  const isWorkflow = serviceType === 'workflow';
  const { baseUrl } = useRestateContext();
  const isRailVisible = useIsRailVisible();
  const showStateStorage = useIsFeatureFlagEnabled(
    'FEATURE_STATE_STORAGE_BREAKDOWN',
  );

  const { isSuccess: versionReady } = useVersion();
  const schema = useMemo(() => {
    const stringOps = [
      { value: 'EQUALS' as const, label: 'is' },
      { value: 'NOT_EQUALS' as const, label: 'is not' },
      { value: 'CONTAINS' as const, label: 'contains' },
      { value: 'NOT_CONTAINS' as const, label: 'does not contain' },
    ];
    const nullableStringOps = [
      ...stringOps,
      { value: 'IS NULL' as const, label: 'is null' },
      { value: 'IS NOT NULL' as const, label: 'is not null' },
    ];
    const clauses: QueryClauseSchema<QueryClauseType>[] = [];
    clauses.push({
      id: SERVICE_KEY_CLAUSE_ID,
      label: getObjectKeyColumnName(serviceType),
      operations: stringOps,
      type: 'STRING',
      metadata: { isSystem: true, column: 'service_key' },
    });
    clauses.push({
      id: '__sys_service_scope',
      label: 'Scope',
      operations: nullableStringOps,
      type: 'STRING',
      metadata: { isSystem: true, column: 'scope' },
    });

    clauses.push({
      id: CUSTOM_KEY_ID,
      label: 'State key',
      operations: stringOps,
      type: 'KEY_VALUE',
    });
    return clauses;
  }, [serviceType]);

  const queryFilters = useMemo(
    () => clausesToFilterArgs(getQuery(searchParams, schema)),
    [searchParams, schema],
  );
  const {
    dataUpdatedAt,
    errorUpdatedAt,
    error,
    data: serviceKeysData,
    isFetching,
  } = useQueryVirtualObjectState(serviceName, queryFilters, {
    refetchOnMount: true,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
    enabled: isValid,
  });

  const allItems = useMemo<{ key: string; scope?: string }[]>(() => {
    if (error) return [];
    if (!serviceKeysData) return [];
    return serviceKeysData.items;
  }, [serviceKeysData, error]);
  const sortedItems = useMemo(
    () => allItems.slice().sort((a, b) => a.key.localeCompare(b.key)),
    [allItems],
  );
  const listStateArgs = useMemo(() => ({ items: sortedItems }), [sortedItems]);
  const listObjects = useListVirtualObjectState(serviceName, listStateArgs, {
    refetchOnMount: true,
    refetchOnReconnect: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const stateObjects = useMemo<StateObjectRecord[]>(() => {
    if (error || listObjects.error) return [];
    const previews = new Map(
      (listObjects.data?.objects ?? []).map((obj) => [
        `${obj.key ?? ''}\x00${obj.scope ?? ''}`,
        obj,
      ]),
    );
    return sortedItems.map((item) => {
      const id = `${item.key}\x00${item.scope ?? ''}`;
      return {
        id,
        key: item.key,
        ...(item.scope !== undefined ? { scope: item.scope } : {}),
        state: previews.get(id)?.state ?? [],
      };
    });
  }, [error, listObjects.data, listObjects.error, sortedItems]);
  const isLoadingPreviews = listObjects.isFetching && !listObjects.data;

  const queryClient = useQueryClient();

  const query = useFilterBuilder(getQuery(searchParams, schema), !versionReady);
  const formRef = useRef<HTMLFormElement | null>(null);
  const submitTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const submittingRef = useRef<string>(undefined);
  const scheduleSubmit = useCallback(() => {
    clearTimeout(submitTimerRef.current);
    submitTimerRef.current = setTimeout(
      () => formRef.current?.requestSubmit(),
      0,
    );
  }, []);
  const applyObjectKeyFilter = useCallback(
    (input: string) => {
      const value = input.trim();
      const keySchema = schema.find(({ id }) => id === SERVICE_KEY_CLAUSE_ID);
      if (!value || !keySchema) return false;
      const clause = new QueryClause(keySchema, {
        operation: 'CONTAINS',
        value,
      });
      if (query.getItem(clause.id)) {
        query.update(clause.id, clause);
      } else {
        query.append(clause);
      }
      scheduleSubmit();
      return true;
    },
    [query, schema, scheduleSubmit],
  );
  const renderFilterOption = useCallback(
    (item: QueryClause<QueryClauseType>) => (
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0">{item.label}</span>
        <span className="min-w-0 truncate font-mono text-xs opacity-60">
          {item.operations.map((operation) => operation.label).join(' / ')}
        </span>
      </div>
    ),
    [],
  );
  const refetchState = useCallback(
    () =>
      queryClient.resetQueries({
        predicate: (query) => isServiceStateQuery(query, serviceName),
      }),
    [queryClient, serviceName],
  );

  const dataUpdate = error ? errorUpdatedAt : dataUpdatedAt;
  const setEditState = useEditStateContext();
  const stateError = error || listObjects.error;
  const hasActiveFilters = hasStateFilters(searchParams);
  const serviceCodecOptions = useMemo(
    () =>
      serviceType
        ? {
            service: { value: { name: serviceName } },
          }
        : undefined,
    [serviceName, serviceType],
  );
  const resolvedServiceCodecOptions =
    useResolvedCodecOptions(serviceCodecOptions);
  const isStateLoading =
    isFetching || (listObjects.isFetching && sortedItems.length !== 0);
  const serviceGroups = useMemo<RailNavGroup[]>(() => {
    const item = (service: string) => ({
      id: service,
      label: service,
      href: getStateServiceHref({
        baseUrl,
        service,
        searchParams,
        currentService: serviceName,
      }),
    });
    return [
      {
        id: 'virtual-objects',
        title: 'Virtual Objects',
        items: virtualObjects.map(item),
      },
      { id: 'workflows', title: 'Workflows', items: workflows.map(item) },
    ];
  }, [baseUrl, searchParams, serviceName, virtualObjects, workflows]);
  const hasServices = virtualObjects.length + workflows.length > 0;
  const s = toolbarStyles({ isFetching });

  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdate}>
      <div
        className={stateRouteStyles({
          hasStorageBreakdown: showStateStorage,
        })}
      >
        <ListPageHeader icon={IconName.Database} title="State">
          Browse and manage the key/value state stored by your Virtual Objects
          and Workflows.
        </ListPageHeader>
        {showStateStorage && (
          <div className="mx-auto flex w-full max-w-3xl flex-col items-stretch gap-2 px-4">
            <StateStorageBreakdown />
          </div>
        )}
        <ContentPanel>
          <ContentPanelToolbar variant="search">
            <div className={s.root()}>
              {!isRailVisible && (
                <RailNavPicker
                  groups={serviceGroups}
                  selectedId={serviceName}
                  aria-label="Service"
                  onSelect={rememberStateService}
                />
              )}
              <Form
                ref={formRef}
                action={`/query/services/${serviceName}/state`}
                method="POST"
                className={s.form()}
                onSubmit={(event) => {
                  event.preventDefault();
                  const newSearchParams = new URLSearchParams(
                    getStateServiceSearch(searchParams),
                  );
                  query.items
                    .filter((clause) => clause.isValid)
                    .forEach((item) => {
                      newSearchParams.set(urlKeyForClause(item), String(item));
                    });
                  const submission = sortedSearch(newSearchParams);
                  if (
                    submission === sortedSearch(searchParams) ||
                    submittingRef.current === submission
                  ) {
                    return;
                  }
                  submittingRef.current = submission;
                  setTimeout(() => {
                    submittingRef.current = undefined;
                  }, 0);
                  setSearchParams(newSearchParams, {
                    preventScrollReset: true,
                  });
                }}
              >
                <FilterBuilder
                  query={query}
                  schema={schema}
                  multiple
                  key={
                    schema
                      .map((clause) => clause.id)
                      .sort()
                      .join('') + serviceName
                  }
                >
                  <AddFilterTrigger
                    variant="toolbar"
                    placeholder="Filter state…"
                    title="State filters"
                    onInputSubmit={applyObjectKeyFilter}
                    onItemRemove={scheduleSubmit}
                    renderOption={renderFilterOption}
                  >
                    {(props) => (
                      <FilterChip
                        {...props}
                        appearance="light"
                        showRemove
                        popoverPlacement="bottom"
                      />
                    )}
                  </AddFilterTrigger>
                </FilterBuilder>
              </Form>
              <div className={s.actions()}>
                {hasActiveFilters && (
                  <ClearFiltersButton
                    onClear={() =>
                      setSearchParams(
                        new URLSearchParams(
                          getStateServiceSearch(searchParams),
                        ),
                        { preventScrollReset: true },
                      )
                    }
                  />
                )}
                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      type="button"
                      variant="icon"
                      aria-label={
                        isFetching ? 'Refreshing state' : 'Refresh state'
                      }
                      size="sm"
                      onClick={() => void refetchState()}
                      disabled={!isValid || isFetching}
                    >
                      <Icon name={IconName.Retry} className={s.refreshIcon()} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent size="sm">Refresh state</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </ContentPanelToolbar>
          <ContentPanelBody>
            <RailLayout>
              {(isValidating || hasServices) && (
                <Rail aria-label="Services" resizeLabel="Resize services">
                  <RailNav
                    groups={serviceGroups}
                    selectedId={serviceName}
                    isLoading={isValidating}
                    searchLabel="Find a service"
                    emptyLabel={(query) => <>No service matches “{query}”</>}
                    onSelect={rememberStateService}
                  />
                </Rail>
              )}
              <RailMain bottomSpace>
                <ContentPanelSection flush>
                  {stateError ? (
                    <div className="px-4 py-20">
                      <EmptyState
                        icon={IconName.TriangleAlert}
                        intent="danger"
                        title="Couldn’t load state"
                      >
                        <ErrorBanner error={stateError} className="w-full" />
                      </EmptyState>
                    </div>
                  ) : stateObjects.length > 0 || isStateLoading ? (
                    <StateObjectTable
                      key={serviceName}
                      items={stateObjects}
                      codecOptions={resolvedServiceCodecOptions}
                      serviceName={serviceName}
                      serviceType={serviceType}
                      isLoading={isStateLoading && stateObjects.length === 0}
                      isLoadingPreviews={isLoadingPreviews}
                      numOfRows={sortedItems.length || 5}
                      onEditObject={(row) =>
                        setEditState({
                          isEditing: true,
                          isDeleting: false,
                          objectKey: row.key,
                          service: serviceName,
                          resolveCodecMetadata: Boolean(serviceType),
                          scope: row.scope,
                        })
                      }
                      onDeleteObject={(row) =>
                        setEditState({
                          isEditing: true,
                          isDeleting: true,
                          objectKey: row.key,
                          service: serviceName,
                          resolveCodecMetadata: Boolean(serviceType),
                          scope: row.scope,
                        })
                      }
                      onEditValue={(row, stateKey) =>
                        setEditState({
                          isEditing: true,
                          isDeleting: false,
                          key: stateKey,
                          objectKey: row.key,
                          service: serviceName,
                          resolveCodecMetadata: Boolean(serviceType),
                          scope: row.scope,
                        })
                      }
                    />
                  ) : (
                    <div className="px-4 py-20">
                      <EmptyState
                        icon={IconName.Database}
                        title="No state found"
                        description={
                          hasActiveFilters
                            ? 'No state matches the current filters. Try adjusting or clearing them.'
                            : isWorkflow
                              ? 'State stored by this Workflow will appear here.'
                              : serviceType === 'virtual_object'
                                ? 'State stored by this Virtual Object will appear here.'
                                : 'State stored by this service will appear here.'
                        }
                      />
                    </div>
                  )}
                  {isFetching && !serviceKeysData && !stateError && (
                    <p className={s.loadingNote()}>
                      Services without state take longer to check.
                    </p>
                  )}
                  <Footnote data={serviceKeysData} key={dataUpdate} />
                </ContentPanelSection>
              </RailMain>
            </RailLayout>
          </ContentPanelBody>
        </ContentPanel>
      </div>
    </SnapshotTimeProvider>
  );
}

function Footnote({
  data,
}: {
  data?: ReturnType<typeof useQueryVirtualObjectState>['data'];
}) {
  const [now, setNow] = useState(() => Date.now());
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    setNow(Date.now());

    if (data) {
      interval = setInterval(() => {
        setNow(Date.now());
      }, 30_000);
    }

    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [data]);

  const duration = formatDurations(durationSinceLastSnapshot(now));
  const count = data?.items.length ?? 0;

  return (
    <div className="flex w-full flex-row-reverse flex-wrap items-center gap-2 pt-3 pr-4 pb-2 pl-2 text-center text-xs text-subtle">
      {data && (
        <div className="ml-auto">
          {count > 0 ? (
            <>
              <span className="font-medium text-muted">
                {count}
                {data.truncated ? '+' : ''}
              </span>{' '}
              instances
            </>
          ) : (
            'No instances found'
          )}{' '}
          as of <span className="font-medium text-muted">{duration} ago</span>
        </div>
      )}
    </div>
  );
}

export const virtualObject = { Component };
