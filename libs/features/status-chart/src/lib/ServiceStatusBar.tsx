import type { ReactNode } from 'react';
import {
  toServiceInvocationsHref,
  toServiceStatusInvocationsHref,
  toDeploymentStatusInvocationsHref,
  toServiceAndHandlerInvocationsHref,
  toServiceAndHandlerStatusInvocationsHref,
} from '@restate/util-invocation-links';
import {
  getRangeLabel,
  useRestateContext,
} from '@restate/features-restate-context';
import type { components } from '@restate/data-access-admin-api-spec';
import { HoverTooltip } from '@restate/ui-tooltip';
import type {
  ServiceIssue,
  IssueSeverity,
} from '@restate/features-system-health';
import {
  buildStatusEntries,
  InvocationsBreakdownTooltipContent,
  type StatusBarEntry,
} from './InvocationsBreakdownTooltipContent';
import { tv } from '@restate/util-styles';

function getIssuesByStatus(serviceIssues: ServiceIssue[]) {
  const map = new Map<string, IssueSeverity>();
  for (const issue of serviceIssues) {
    if (issue.kind === 'sla' && issue.status) {
      const existing = map.get(issue.status);
      if (!existing || issue.severity === 'high') {
        map.set(issue.status, issue.severity);
      }
    }
  }
  return map;
}

const styles = tv({
  base: 'flex h-3 gap-1 overflow-hidden rounded-lg border border-default bg-muted p-0.5',
  variants: {
    isLoading: {
      true: 'animate-pulse',
      false: '',
    },
  },
});

export function StackedStatusBar({
  total,
  statuses,
  tooltipContent,
  ariaLabel,
  isLoading,
  className,
  onOpenChange,
}: {
  total: number;
  statuses: {
    name: string;
    count: number;
    fillLight: string;
    stroke: string;
    borderType?: StatusBarEntry['borderType'];
  }[];
  tooltipContent: ReactNode;
  ariaLabel?: string;
  isLoading?: boolean;
  className?: string;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  if (!total) return <div className="h-3" />;

  return (
    <HoverTooltip
      content={tooltipContent}
      size="lg"
      className={className}
      onOpenChange={onOpenChange}
    >
      <div
        role={ariaLabel ? 'img' : undefined}
        aria-label={ariaLabel}
        className={styles({ isLoading })}
      >
        {statuses.map((status) => (
          <div
            key={status.name}
            className="h-full rounded-[1px] transition-all first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(status.count / total) * 100}%`,
              backgroundColor: `color-mix(in srgb, ${status.fillLight} 60%, var(--background-color-surface))`,
              outline: `1px ${status.borderType ? 'dashed' : 'solid'} ${status.stroke}`,
              minWidth: status.count > 0 ? 4 : 0,
            }}
          />
        ))}
      </div>
    </HoverTooltip>
  );
}

function StatusBar({
  title,
  total,
  totalLink,
  statuses,
  getStatusLink,
  issuesByStatus,
  isLoading,
  noun,
  ariaLabel,
  onOpenChange,
}: {
  title: ReactNode;
  total: number;
  totalLink: string;
  statuses: StatusBarEntry[];
  getStatusLink: (statusName: string) => string;
  issuesByStatus?: Map<string, IssueSeverity>;
  isLoading?: boolean;
  noun?: { one: string; other: string };
  ariaLabel?: string;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const tooltipContent = (
    <InvocationsBreakdownTooltipContent
      title={title}
      total={total}
      totalLink={totalLink}
      statuses={statuses}
      getStatusLink={getStatusLink}
      issuesByStatus={issuesByStatus}
      noun={noun}
    />
  );

  return (
    <StackedStatusBar
      total={total}
      statuses={statuses}
      tooltipContent={tooltipContent}
      ariaLabel={ariaLabel}
      isLoading={isLoading}
      onOpenChange={onOpenChange}
    />
  );
}

export function ServiceStatusBar({
  serviceName,
  handlerName,
  data,
  statusEntries,
  serviceIssues = [],
  linkParams,
  isLoading,
  noun,
  rangeLabel,
  ariaLabel,
  totalLink: totalLinkOverride,
  getStatusLink: getStatusLinkOverride,
  onOpenChange,
}: {
  serviceName: string;
  handlerName?: string;
  data?: components['schemas']['InvocationsSummaryResponse'];
  statusEntries?: StatusBarEntry[];
  serviceIssues?: ServiceIssue[];
  linkParams?: URLSearchParams;
  isLoading?: boolean;
  noun?: { one: string; other: string };
  ariaLabel?: string;
  totalLink?: string;
  // Overrides the default range label in the tooltip header (e.g. "in-flight"
  // for the overview when the summary is scoped to in-flight invocations).
  rangeLabel?: ReactNode;
  getStatusLink?: (statusName: string) => string;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const { baseUrl } = useRestateContext();
  const range = data?.range;

  const rows = handlerName
    ? (data?.byServiceAndHandlerAndStatus ?? []).filter(
        (s) => s.service === serviceName && s.handler === handlerName,
      )
    : (data?.byServiceAndStatus ?? []).filter((s) => s.service === serviceName);
  const statuses = statusEntries ?? buildStatusEntries(rows);
  const total = statuses.reduce((sum, s) => sum + s.count, 0);
  const issuesByStatus = handlerName
    ? undefined
    : getIssuesByStatus(serviceIssues);

  const title = (
    <>
      <div className="text-base! leading-7 font-medium text-inverse-tertiary!">
        <span className="text-base! leading-7 font-medium text-inverse-tertiary!">
          {serviceName}
        </span>
        {handlerName && (
          <>
            <span className="text-base! leading-7 font-medium text-inverse-tertiary! opacity-60">
              {' '}
              /{' '}
            </span>
            <span className="text-base! leading-7 font-medium text-inverse-tertiary! italic">
              {handlerName}()
            </span>
          </>
        )}
      </div>
      <div className="text-0.5xs! font-normal text-inverse-muted!">
        {rangeLabel ?? getRangeLabel(range)}
      </div>
    </>
  );

  const totalLink =
    totalLinkOverride ??
    (handlerName
      ? toServiceAndHandlerInvocationsHref(baseUrl, serviceName, handlerName, {
          existingParams: linkParams,
        })
      : toServiceInvocationsHref(baseUrl, serviceName, {
          existingParams: linkParams,
        }));

  const getStatusLink =
    getStatusLinkOverride ??
    ((statusName: string) =>
      handlerName
        ? toServiceAndHandlerStatusInvocationsHref(
            baseUrl,
            serviceName,
            handlerName,
            statusName,
            { existingParams: linkParams },
          )
        : toServiceStatusInvocationsHref(baseUrl, serviceName, statusName, {
            existingParams: linkParams,
          }));

  return (
    <StatusBar
      title={title}
      total={total}
      totalLink={totalLink}
      statuses={statuses}
      getStatusLink={getStatusLink}
      issuesByStatus={issuesByStatus}
      isLoading={isLoading}
      noun={noun}
      ariaLabel={ariaLabel}
      onOpenChange={onOpenChange}
    />
  );
}

export function DeploymentStatusBar({
  deploymentId,
  label,
  statusEntries,
  linkParams,
  isLoading,
  rangeLabel,
  ariaLabel,
  totalLink,
}: {
  deploymentId: string;
  label: ReactNode;
  statusEntries: StatusBarEntry[];
  linkParams?: URLSearchParams;
  isLoading?: boolean;
  rangeLabel?: ReactNode;
  ariaLabel?: string;
  totalLink: string;
}) {
  const { baseUrl } = useRestateContext();
  return (
    <StatusBar
      title={
        <>
          <div className="text-base! leading-7 font-medium text-inverse-tertiary!">
            {label}
          </div>
          {rangeLabel && (
            <div className="text-0.5xs! font-normal text-inverse-muted!">
              {rangeLabel}
            </div>
          )}
        </>
      }
      total={statusEntries.reduce((sum, s) => sum + s.count, 0)}
      totalLink={totalLink}
      statuses={statusEntries}
      getStatusLink={(statusName) =>
        toDeploymentStatusInvocationsHref(baseUrl, deploymentId, statusName, {
          existingParams: linkParams,
        })
      }
      isLoading={isLoading}
      ariaLabel={ariaLabel}
    />
  );
}
