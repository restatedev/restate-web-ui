import { RuleOptionsNotice } from './RuleOptionsNotice';
import { useTableSort } from '@restate/ui-table';
import {
  useListLimitRules,
  useListUserLimits,
} from '@restate/data-access-admin-api-hooks';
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
import {
  AddFilterTrigger,
  FilterBuilder,
  ToolbarFilterChip,
  QueryClause,
  QueryClauseOption,
  QueryClauseSchema,
  QueryClauseType,
  readFilterClauses,
  useFilterBuilder,
  writeFilterClauses,
} from '@restate/ui-filter-builder';
import { IconName } from '@restate/ui-icons';
import { useCallback, useMemo, useRef } from 'react';

import { Form, useSearchParams } from 'react-router';
import { CounterTable } from './CounterTable';
import { FlowControlHeader, useFlowControlTabs } from './FlowControlPage';
import { LIMIT_LIST_QUERY_SIZE } from './limits.constants';
import {
  LIMIT_COUNTER_FILTER_SCHEMA,
  toLimitCounterFilters,
} from './limits.counterFilters';
import {
  LimitRuleFilterOption,
  LimitRuleFilterValue,
  limitRulePopoverClassName,
} from './LimitRuleFilterValue';
import {
  ALL_LIMIT_COUNTERS,
  ANY_RULE_LIMIT_COUNTERS,
  LIMIT_COUNTER_RULE_QUERY_PARAM,
  limitCounterRuleSelection,
  parseLimitCounterRuleSelection,
  selectedLimitCounterRule,
} from './navigation';

const TABLE_SORT = {
  columns: ['usage', 'pattern', 'waiting', 'counter'],
  initial: { column: 'waiting', direction: 'descending' },
} as const;

const RULE_OPTIONS_REQUEST = {
  sort: { field: 'pattern' as const, order: 'ASC' as const },
  limit: LIMIT_LIST_QUERY_SIZE,
};

type CounterSortField = 'counter' | 'usage' | 'pattern' | 'waiting';
type ListLimitCountersRequestBody =
  components['schemas']['ListLimitCountersRequestBody'];

function CountersComponent() {
  const { baseUrl, scope } = useRestateContext();
  const counterSchema = useMemo(
    () => omitScopeField(LIMIT_COUNTER_FILTER_SCHEMA, scope),
    [scope],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = useFlowControlTabs(baseUrl, 'counters');
  const searchString = searchParams.toString();
  const ruleSelection = parseLimitCounterRuleSelection(
    searchParams.get(LIMIT_COUNTER_RULE_QUERY_PARAM),
  );
  const selectedRule = selectedLimitCounterRule(ruleSelection);
  const rules = useListLimitRules(RULE_OPTIONS_REQUEST);
  const ruleOptions = rules.data?.rules ?? [];
  const ruleFilterSchema = useMemo(
    () =>
      ({
        id: LIMIT_COUNTER_RULE_QUERY_PARAM,
        label: 'Rule',
        operations: [{ value: 'EQUALS', label: 'is' }],
        type: 'STRING',
        options: [
          {
            value: ANY_RULE_LIMIT_COUNTERS,
            label: 'any',
            description: 'Counters governed by any configured rule.',
          },
          {
            value: ALL_LIMIT_COUNTERS,
            label: 'any or none',
            description: 'Include counters without a configured rule.',
          },
          ...ruleOptions.map((rule) => ({
            value: limitCounterRuleSelection(rule.pattern),
            label: rule.pattern,
          })),
        ],
      }) satisfies QueryClauseSchema<'STRING'>,
    [ruleOptions],
  );
  const filterSchema = useMemo(
    () => [ruleFilterSchema, ...counterSchema],
    [ruleFilterSchema, counterSchema],
  );
  const committedCounterFilters = useMemo(
    () => readFilterClauses(new URLSearchParams(searchString), counterSchema),
    [searchString, counterSchema],
  );
  const committedFilters = useMemo(
    () => [
      ...committedCounterFilters,
      new QueryClause(ruleFilterSchema, {
        operation: 'EQUALS',
        value: ruleSelection,
      }),
    ],
    [committedCounterFilters, ruleFilterSchema, ruleSelection],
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
  const [sortDescriptor, setSortDescriptor] = useTableSort(TABLE_SORT);
  const pickedFilters = useMemo(
    () => toLimitCounterFilters(committedCounterFilters),
    [committedCounterFilters],
  );
  const filters = useMemo(
    () => [...pickedFilters, ...toScopeFilters(scope)],
    [pickedFilters, scope],
  );
  const commonRequest = useMemo<ListLimitCountersRequestBody>(
    () => ({
      ...(filters.length > 0 && { filters }),
      ...(sortDescriptor && {
        sort: {
          field: sortDescriptor.column as CounterSortField,
          order: sortDescriptor.direction === 'ascending' ? 'ASC' : 'DESC',
        } as const,
      }),
      limit: LIMIT_LIST_QUERY_SIZE,
    }),
    [filters, sortDescriptor],
  );
  const counterRequest = useMemo(
    () => ({
      ...commonRequest,
      includeUnlimited: ruleSelection === ALL_LIMIT_COUNTERS,
      ...(selectedRule ? { rulePattern: selectedRule } : {}),
    }),
    [commonRequest, ruleSelection, selectedRule],
  );
  const counters = useListUserLimits(counterRequest, { paginated: true });
  const renderRuleValue = useCallback((item: QueryClause<QueryClauseType>) => {
    const value =
      typeof item.value.value === 'string'
        ? parseLimitCounterRuleSelection(item.value.value)
        : ANY_RULE_LIMIT_COUNTERS;
    const pattern = selectedLimitCounterRule(value);
    if (pattern) {
      return <LimitRuleFilterValue pattern={pattern} />;
    }
    return value === ANY_RULE_LIMIT_COUNTERS ? 'any' : 'any or none';
  }, []);
  const renderRuleOption = useCallback(
    (option: QueryClauseOption) => {
      const rulePattern = selectedLimitCounterRule(
        parseLimitCounterRuleSelection(option.value),
      );
      const rule = ruleOptions.find(
        (candidate) => candidate.pattern === rulePattern,
      );
      if (rulePattern && rule) {
        return <LimitRuleFilterOption rule={rule} />;
      }
      return (
        <span className="flex flex-col gap-0.5">
          <span>{option.label}</span>
          <span className="text-xs opacity-80">{option.description}</span>
        </span>
      );
    },
    [ruleOptions],
  );
  const hasFilters = pickedFilters.length > 0;
  const hasFilteredResults = hasFilters || ruleSelection !== ALL_LIMIT_COUNTERS;
  const clearFilters = hasFilteredResults
    ? () => {
        const next = writeFilterClauses(searchParams, []);
        next.set(LIMIT_COUNTER_RULE_QUERY_PARAM, ALL_LIMIT_COUNTERS);
        setSearchParams(next, { preventScrollReset: true });
      }
    : undefined;
  const emptyTitle = hasFilters
    ? 'No matching limit counters'
    : selectedRule
      ? 'No active limit counters for this rule'
      : ruleSelection === ANY_RULE_LIMIT_COUNTERS
        ? 'No matching limit counters'
        : 'No active limit counters';
  const emptyDescription = hasFilters
    ? 'Try adjusting the active filters.'
    : selectedRule
      ? 'No active limit counters currently match the selected rule.'
      : ruleSelection === ANY_RULE_LIMIT_COUNTERS
        ? 'No active limit counters currently match a configured rule.'
        : 'Limit counters appear while matching invocations are active.';
  const isFetching =
    counters.isFetching || counters.isFetchingNextPage || rules.isFetching;
  const hasMoreOptions = Boolean(rules.data?.hasMore);
  const applyPattern = (input: string) => {
    const pattern = input.trim();
    if (!pattern) return false;
    const next = new URLSearchParams(searchParams);
    next.set(
      LIMIT_COUNTER_RULE_QUERY_PARAM,
      limitCounterRuleSelection(pattern),
    );
    setSearchParams(next, { preventScrollReset: true });
    return true;
  };
  const pageToolbar = (
    <>
      <Form
        ref={formRef}
        className="min-w-0 flex-auto"
        onSubmit={(event) => {
          event.preventDefault();
          const ruleFilter = query.getItem(LIMIT_COUNTER_RULE_QUERY_PARAM);
          const next = writeFilterClauses(
            searchParams,
            query.items.filter(
              (item) => item.id !== LIMIT_COUNTER_RULE_QUERY_PARAM,
            ),
          );
          next.set(
            LIMIT_COUNTER_RULE_QUERY_PARAM,
            parseLimitCounterRuleSelection(
              typeof ruleFilter?.value.value === 'string'
                ? ruleFilter.value.value
                : ANY_RULE_LIMIT_COUNTERS,
            ),
          );
          setSearchParams(next, { preventScrollReset: true });
        }}
      >
        <FilterBuilder
          query={query}
          schema={filterSchema}
          multiple
          canRemoveItem={(key) => key !== LIMIT_COUNTER_RULE_QUERY_PARAM}
        >
          <AddFilterTrigger
            variant="toolbar"
            placeholder="Filter limit counters…"
            title="Limit counter filters"
            onInputSubmit={hasMoreOptions ? applyPattern : undefined}
            inputSubmitLabel={() => 'Match pattern'}
            onItemRemove={scheduleSubmit}
            onClear={clearFilters}
            clearLabel="Clear filters and include counters without rules"
          >
            {(props) => {
              const isRule = props.item.id === LIMIT_COUNTER_RULE_QUERY_PARAM;
              return (
                <ToolbarFilterChip
                  {...props}
                  valueClassName={isRule ? 'max-w-56' : undefined}
                  popoverClassName={
                    isRule ? limitRulePopoverClassName : undefined
                  }
                  renderValue={isRule ? renderRuleValue : undefined}
                  renderOption={isRule ? renderRuleOption : undefined}
                />
              );
            }}
          </AddFilterTrigger>
        </FilterBuilder>
      </Form>
      <RefreshButton
        isFetching={isFetching}
        label="Refresh limit counters"
        busyLabel="Refreshing limit counters"
        onClick={() => {
          void counters.refetch();
          void rules.refetch();
        }}
      />
    </>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <FlowControlHeader page="Limit counters" />
      <ContentPanel tabs={tabs}>
        <ContentPanelToolbar variant="search">
          {pageToolbar}
        </ContentPanelToolbar>
        <ContentPanelBody bottomSpace>
          <ContentPanelSection flush>
            {hasMoreOptions && <RuleOptionsNotice count={ruleOptions.length} />}
            <CounterTable
              ariaLabel="Limit counters"
              counters={counters}
              baseUrl={baseUrl}
              variant="all"
              dependencies={[searchString, ruleSelection, counters.isFetching]}
              sortDescriptor={sortDescriptor}
              onSortChange={setSortDescriptor}
              emptyPlaceholder={
                <EmptyState
                  onClearFilters={clearFilters}
                  clearLabel="Show all counters"
                  icon={hasFilters ? IconName.Search : IconName.Gauge}
                  title={emptyTitle}
                  description={emptyDescription}
                />
              }
            />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  );
}

export const limitCounters = { Component: CountersComponent };
