import { ReactNode } from 'react';
import {
  CancelNotes,
  KillNotes,
  PurgeNotes,
  RestartNotes,
} from '@restate/features-explainers';
import { IconName } from '@restate/ui-icons';
import type { CalloutIntent } from '@restate/ui-callout';
import { InlineTooltip } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { OperationType } from './types';
import { FilterItem } from '@restate/data-access-admin-api-spec';

export interface OperationConfig {
  title: string;
  icon: IconName;
  iconClassName: string;
  submitVariant: 'primary' | 'destructive';
  description: (
    count: number | undefined,
    isLowerBound: boolean,
    duration: string,
    params:
      | {
          invocationIds: string[];
        }
      | {
          filters: (FilterItem & { isActionImplicitFilter?: boolean })[];
        },
  ) => ReactNode;
  alertIntent?: CalloutIntent;
  alertContent?: ReactNode;
  submitText: string;
  formMethod: 'POST';
  formAction: string;
  progressTitle: string;
  completedText: string;
  emptyMessage: string;
}

function invocationCount(
  count: number | undefined,
  isLowerBound: boolean,
  duration: string,
  params: Parameters<OperationConfig['description']>[3],
) {
  const sampledWithoutMatches = count === 0 && isLowerBound;
  const label = (
    <span className="font-medium text-secondary">
      {count === undefined ? (
        <span
          role="status"
          aria-label="Loading invocation count"
          className="inline-block h-[0.8em] w-[3.5em] animate-pulse rounded-sm bg-strong align-[-0.05em]"
        />
      ) : sampledWithoutMatches ? null : (
        <>
          {formatNumber(count, true)}
          {isLowerBound ? '+' : ''}
        </>
      )}{' '}
      {count === undefined
        ? 'invocations'
        : formatPlurals(count, {
            one: 'invocation',
            other: 'invocations',
          })}
    </span>
  );
  if (count === undefined) return label;
  return (
    <InlineTooltip
      description={
        sampledWithoutMatches
          ? `The sample ${duration} found no matches, but there may be some.`
          : isLowerBound
            ? `At least this many, counted ${duration}. The real number may be higher.`
            : `Counted ${duration}. The number may have changed since then.`
      }
      variant="inline-help"
      className="[&_button]:invisible"
      visible={'filters' in params}
    >
      {label}
    </InlineTooltip>
  );
}

export const OPERATION_CONFIG: Record<OperationType, OperationConfig> = {
  cancel: {
    title: 'Cancel invocations',
    submitText: 'Confirm',
    icon: IconName.Cancel,
    iconClassName: 'text-danger-subtle',
    submitVariant: 'destructive',
    formMethod: 'POST',
    formAction: '/query/invocations/cancel',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to cancel{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria?'
          : '?'}
      </p>
    ),
    alertIntent: 'info',
    alertContent: <CancelNotes />,
    progressTitle: 'Cancelling invocations',
    completedText: 'Cancelled',
    emptyMessage: 'Only in-flight invocations can be cancelled.',
  },
  pause: {
    title: 'Pause invocations',
    submitText: 'Pause',
    icon: IconName.Pause,
    iconClassName: 'text-danger-subtle',
    submitVariant: 'destructive',
    formMethod: 'POST',
    formAction: '/query/invocations/pause',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to pause{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria?'
          : '?'}{' '}
        They may not pause right away.
      </p>
    ),
    alertIntent: 'info',
    alertContent:
      'Paused invocations will stop executing until manually resumed.',
    progressTitle: 'Pausing invocations',
    completedText: 'Paused',
    emptyMessage: 'Only running or suspended invocations can be paused.',
  },
  'restart-as-new': {
    title: 'Restart as new invocations',
    submitText: 'Restart',
    icon: IconName.Restart,
    submitVariant: 'primary',
    iconClassName: '',
    formMethod: 'POST',
    formAction: '/query/invocations/restart-as-new',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to restart{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'as new matching the following criteria?'
          : ' as new?'}
      </p>
    ),
    alertIntent: 'info',
    alertContent: (
      <RestartNotes>
        <li>
          Creates a new invocation for each one except workflows, with the same
          input and a <strong>different ID</strong>.
        </li>
      </RestartNotes>
    ),
    progressTitle: 'Restarting invocations',
    completedText: 'Restarted',
    emptyMessage: 'Only completed invocations can be restarted.',
  },
  resume: {
    title: 'Resume invocations',
    submitText: 'Resume',
    icon: IconName.Resume,
    submitVariant: 'primary',
    iconClassName: '',
    formMethod: 'POST',
    formAction: '/query/invocations/resume',
    description: (count, isLowerBound, duration, params) => (
      <p>
        You're about to resume{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria.'
          : '.'}
      </p>
    ),
    progressTitle: 'Resuming invocations',
    completedText: 'Resumed',
    emptyMessage: 'Only paused invocations can be resumed.',
  },
  'retry-now': {
    title: 'Retry invocations now',
    submitText: 'Retry',
    icon: IconName.RetryNow,
    iconClassName: '',
    submitVariant: 'primary',
    formMethod: 'POST',
    formAction: '/query/invocations/resume',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to retry{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria now?'
          : ' now?'}
      </p>
    ),
    alertIntent: 'info',
    alertContent:
      'Starts a new attempt now instead of waiting for the next retry. The invocations stay on their current deployment.',
    progressTitle: 'Retrying invocations',
    completedText: 'Retried',
    emptyMessage: 'Only backing-off invocations can be retried.',
  },
  kill: {
    title: 'Kill invocations',
    submitText: 'Kill',
    icon: IconName.Kill,
    iconClassName: 'text-danger-subtle',
    submitVariant: 'destructive',
    formMethod: 'POST',
    formAction: '/query/invocations/kill',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to kill{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria?'
          : '?'}
      </p>
    ),
    alertIntent: 'warning',
    alertContent: <KillNotes />,
    progressTitle: 'Killing invocations',
    completedText: 'Killed',
    emptyMessage: 'Only in-flight invocations can be killed.',
  },
  purge: {
    title: 'Purge invocations',
    icon: IconName.Trash,
    iconClassName: 'text-danger-subtle',
    submitText: 'Purge',
    submitVariant: 'destructive',
    formMethod: 'POST',
    formAction: '/query/invocations/purge',
    description: (count, isLowerBound, duration, params) => (
      <p>
        Are you sure you want to purge{' '}
        {invocationCount(count, isLowerBound, duration, params)}{' '}
        {'filters' in params && params.filters?.length > 0
          ? 'matching the following criteria?'
          : '?'}
      </p>
    ),
    alertIntent: 'info',
    alertContent: <PurgeNotes />,
    progressTitle: 'Purging invocations',
    completedText: 'Purged',
    emptyMessage: 'Only completed invocations can be purged.',
  },
};
