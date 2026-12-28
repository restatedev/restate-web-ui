import type { components } from '@restate/data-access-admin-api-spec';
import { useRestateContext } from '@restate/features-restate-context';
import {
  getInvocationStatusIntent,
  InvocationId,
  Status,
} from '@restate/features-invocation-ui';
import { LimitKey } from '@restate/features-vqueue-ui';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { Link } from '@restate/ui-link';
import { RelativeDate } from '@restate/ui-tooltip';
import {
  formatDurations,
  normaliseDuration,
  parseISODuration,
} from '@restate/util-intl';

type Invocation = components['schemas']['InvocationV2'];
type WorkflowRunStatsResponse =
  components['schemas']['WorkflowRunStatsResponse'];

interface WorkflowRunCardProps {
  invocation: Invocation;
  stats?: WorkflowRunStatsResponse;
}

function formatDuration(value: string) {
  return formatDurations(normaliseDuration(parseISODuration(value)));
}

export function WorkflowRunUnavailableBanner() {
  return (
    <div
      role="status"
      className="relative z-40 mx-5 mt-3 flex min-h-12 items-center gap-3 rounded-xl border border-pending/80 bg-pending-subtle px-3 py-2 shadow-xs"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-pending-muted text-pending">
        <Icon name={IconName.ClockAlert} size="md" />
      </span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-secondary">
          Run invocation not found
        </div>
        <div className="text-2xs text-muted">
          It may have been removed after its retention period elapsed.{' '}
          <Link
            href="https://docs.restate.dev/services/configuration#retention-of-completed-invocations"
            target="_blank"
            rel="noopener noreferrer"
            variant="secondary"
          >
            How to change retention
          </Link>
        </div>
      </div>
    </div>
  );
}

export function WorkflowRunCard({ invocation, stats }: WorkflowRunCardProps) {
  const { baseUrl } = useRestateContext();
  return (
    <Card intent={getInvocationStatusIntent(invocation)}>
      <CardHeader title="Execution" icon={IconName.Workflow} />
      <CardLinkRow
        variant="hero"
        href={`${baseUrl}/invocations/${invocation.id}`}
        aria-label={`Open invocation ${invocation.id}`}
        allowsInteractiveChildren
        className="flex-wrap gap-y-1"
        labelAction={
          <Copy
            copyText={invocation.id}
            className="ml-0 p-1 text-subtle [&_svg]:h-3.5 [&_svg]:w-3.5"
          />
        }
        label={
          <InvocationId
            id={invocation.id}
            popover={false}
            link={false}
            truncateInMiddle
            className="w-fit max-w-full min-w-0 text-sm font-normal [&_svg]:text-subtle"
          />
        }
      >
        <div className="min-w-0">
          <Status invocation={invocation} mini="md" timeline={false} />
        </div>
      </CardLinkRow>
      {/* TODO: Bring the VQueue ID row back when it is useful on Workflow run cards.
      {(invocation.vqueue?.vqueue_id ?? invocation.vqueue_id) && (
        <CardRow label="VQueue ID">
          <VQueueId
            id={invocation.vqueue?.vqueue_id ?? invocation.vqueue_id}
            size="md"
            truncateInMiddle
            className="ml-1 w-fit max-w-full min-w-0 [&_svg]:text-subtle"
          />
        </CardRow>
      )} */}
      {invocation.created_at && (
        <CardRow label="Created">
          <RelativeDate
            date={invocation.created_at}
            title="Run invocation created at"
          />
        </CardRow>
      )}
      {stats?.waitingToStartDuration && (
        <CardRow label="Waiting to start">
          <span className="text-xs text-tertiary tabular-nums">
            {formatDuration(stats.waitingToStartDuration)}
          </span>
        </CardRow>
      )}
      {invocation.limit_key && (
        <CardRow label="Limit key">
          <LimitKey value={invocation.limit_key} className="ml-1" />
        </CardRow>
      )}
    </Card>
  );
}
