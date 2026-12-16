import type { PropsWithChildren } from 'react';
import { SearchField, Input as AriaInput, Label } from 'react-aria-components';
import { useQueryHandlerFeatures } from '@restate/data-access-admin-api';
import { readsInvocationEntryIndexes } from '@restate/data-access-query';
import { ContentPanel, ContentPanelToolbar } from '@restate/ui-content-panel';
import { Skeleton } from '@restate/ui-loading';
import { useFocusShortcut, FocusShortcutKey } from '@restate/ui-keyboard';
import { formatNumber } from '@restate/util-intl';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { Button } from '@restate/ui-button';
import { OVERVIEW_MODE_PARAM, type OverviewMode } from './overviewMode';
import { DeploymentActions } from './DeploymentActions';
import { ServicesGroupBy } from './ServicesGroupBy';

const refreshIconStyles = tv({
  base: 'h-3.5 w-3.5',
  variants: {
    isRefreshing: {
      true: 'animate-spin',
    },
  },
});

function TabCount({
  count,
  isLoading,
}: {
  count: number;
  isLoading?: boolean;
}) {
  if (isLoading) {
    return <Skeleton className="ml-1 h-3 w-5" />;
  }
  return (
    <span className="ml-1 rounded bg-muted px-1 py-px text-2xs font-medium text-muted tabular-nums">
      {formatNumber(count, true)}
    </span>
  );
}

export function OverviewPanel({
  mode,
  servicesCount,
  deploymentsCount,
  isDeploymentsFetching,
  isServicesPending,
  isOverviewRefreshing,
  triggerManualRefresh,
  filter,
  setFilter,
  hideSearch,
  children,
}: PropsWithChildren<{
  mode: OverviewMode | 'triage';
  servicesCount: number;
  deploymentsCount: number;
  isDeploymentsFetching: boolean;
  isServicesPending: boolean;
  isOverviewRefreshing: boolean;
  triggerManualRefresh: () => void;
  filter: string;
  setFilter: (filter: string) => void;
  hideSearch?: boolean;
}>) {
  const features = useQueryHandlerFeatures();
  const filterRef = useFocusShortcut<HTMLInputElement>();
  const searchPlaceholder =
    mode === 'triage'
      ? 'Filter…'
      : mode === 'services'
        ? 'Search services…'
        : 'Search deployments…';
  return (
    <ContentPanel
      className="z-20 w-full"
      tabs={{
        queryParam: OVERVIEW_MODE_PARAM,
        defaultId: 'services',
        items: [
          {
            id: 'services',
            label: (
              <div className="flex items-center gap-2">
                <Icon name={IconName.Box} size="sm" />
                Services
                <TabCount
                  count={servicesCount}
                  isLoading={isDeploymentsFetching || isServicesPending}
                />
              </div>
            ),
          },
          {
            id: 'deployments',
            label: (
              <div className="flex items-center gap-2">
                <Icon name={IconName.Http} size="sm" />
                Deployments
                <TabCount
                  count={deploymentsCount}
                  isLoading={isDeploymentsFetching}
                />
              </div>
            ),
          },
          ...(readsInvocationEntryIndexes({ features })
            ? [
                {
                  id: 'triage',
                  label: (
                    <div className="flex items-center gap-2">
                      <Icon name={IconName.ScanSearch} size="sm" />
                      Investigate
                    </div>
                  ),
                },
              ]
            : []),
        ],
      }}
    >
      <ContentPanelToolbar variant="search" className="min-w-0">
        {!hideSearch && (
          <SearchField
            aria-label={
              mode === 'triage'
                ? 'Filter groups'
                : mode === 'services'
                  ? 'Search services and handlers'
                  : 'Search deployments'
            }
            value={filter}
            onChange={setFilter}
            enterKeyHint="search"
            className="group flex min-h-6.5 max-w-[38ch] min-w-0 flex-[1_1_38ch] items-center rounded-lg border border-default bg-surface/70 text-primary shadow-xs hover:bg-surface has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus"
          >
            <Label className="sr-only">{searchPlaceholder}</Label>
            <Icon
              name={IconName.Search}
              size="md"
              tone="subtle"
              className="ml-1.5"
            />
            <AriaInput
              ref={filterRef}
              placeholder={searchPlaceholder}
              className="h-6 min-h-6 w-full min-w-0 border-0 bg-transparent py-0.5 pr-1 pl-1 text-sm text-current shadow-none outline-none placeholder:text-subtle focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
            />
            {filter ? (
              <Button
                type="button"
                variant="icon"
                aria-label="Clear search"
                size="xs"
                className="mr-0.5 text-subtle shadow-none hover:bg-muted hover:text-tertiary pressed:bg-emphasis"
                onClick={() => setFilter('')}
              >
                <Icon name={IconName.X} size="sm" />
              </Button>
            ) : (
              <FocusShortcutKey variant="light" className="mr-1 shrink-0" />
            )}
          </SearchField>
        )}
        {mode === 'services' && <ServicesGroupBy />}
        <DeploymentActions />
        <Tooltip>
          <TooltipTrigger>
            <Button
              type="button"
              variant="icon"
              aria-label={
                isOverviewRefreshing
                  ? 'Refreshing overview'
                  : mode === 'triage'
                    ? 'Refresh'
                    : 'Refresh overview'
              }
              size="sm"
              onClick={triggerManualRefresh}
              disabled={isOverviewRefreshing}
            >
              <Icon
                name={IconName.Retry}
                className={refreshIconStyles({
                  isRefreshing: isOverviewRefreshing,
                })}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent size="sm">Refresh overview</TooltipContent>
        </Tooltip>
      </ContentPanelToolbar>
      {children}
    </ContentPanel>
  );
}
