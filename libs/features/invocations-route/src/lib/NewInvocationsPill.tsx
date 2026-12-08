import { STATUS_LABELS } from '@restate/features-status-chart';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import type { NewInvocationCounts } from './newInvocationCounts';
import { formatCount } from './rail/model';
import { RailCount } from './rail/RailList';

const PROBLEM_STATUSES = [
  { name: 'failed', tone: 'danger' },
  { name: 'backing-off', tone: 'warning' },
  { name: 'paused', tone: 'warning' },
] as const;

const styles = tv({
  slots: {
    wrapper: 'pointer-events-none sticky bottom-6 z-20 flex justify-center',
    button: 'pointer-events-auto',
    status: 'ml-1.5 flex items-center gap-1',
  },
  variants: {
    isVisible: {
      true: { wrapper: 'mt-3' },
    },
  },
});

function getProblemCounts(byStatus: NewInvocationCounts['byStatus']) {
  return PROBLEM_STATUSES.flatMap(({ name, tone }) => {
    const count = byStatus.get(name);
    if (!count) return [];
    return [{ name, tone, count, label: STATUS_LABELS[name] ?? name }];
  });
}

export function NewInvocationsPill({
  counts,
  onClick,
}: {
  counts: NewInvocationCounts;
  onClick: () => void;
}) {
  const { total } = counts;
  const problems = getProblemCounts(counts.byStatus);
  const isVisible = Boolean(total) || problems.length > 0;
  const s = styles({ isVisible });
  const headline = total
    ? `${formatNumber(total)} new ${formatPlurals(total, {
        one: 'invocation',
        other: 'invocations',
      })}`
    : 'Since this list loaded';
  const label = [
    headline,
    ...problems.map(
      ({ count, label }) => `${formatNumber(count)} ${label.toLowerCase()}`,
    ),
  ].join(', ');
  return (
    <div className={s.wrapper()} aria-live="polite">
      {isVisible && (
        <Button
          variant="floating"
          size="xs"
          className={s.button()}
          aria-label={`${label}. Refresh to show them`}
          onClick={onClick}
        >
          <Icon name={IconName.Retry} size="sm" />
          {headline}
          {problems.map(({ name, tone, count, label }) => (
            <span key={name} className={s.status()}>
              {label}
              <RailCount value={formatCount(count)} tone={tone} />
            </span>
          ))}
        </Button>
      )}
    </div>
  );
}
