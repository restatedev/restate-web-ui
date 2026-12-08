import { Fragment } from 'react';
import { STATUS_LABELS } from '@restate/features-status-chart';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import type { NewInvocationCounts } from './newInvocationCounts';

const PROBLEM_STATUSES = [
  { name: 'failed', tone: 'danger' },
  { name: 'backing-off', tone: 'warning' },
  { name: 'paused', tone: 'warning' },
] as const;

const styles = tv({
  slots: {
    wrapper:
      'pointer-events-none sticky top-[calc(var(--cp-toolbar-top,0px)+var(--cp-toolbar-height,0px)+3.25rem-var(--cp-toolbar-tuck,0px))] z-30 mt-11 -mb-19 flex h-8 items-start justify-center',
    button: 'pointer-events-auto',
    status: '',
  },
  variants: {
    tone: {
      danger: { status: 'text-danger' },
      warning: { status: 'text-warning' },
    },
  },
});

function getProblemCounts(byStatus: NewInvocationCounts['byStatus']) {
  return PROBLEM_STATUSES.flatMap(({ name, tone }) => {
    const count = byStatus.get(name);
    if (!count) return [];
    const label = (STATUS_LABELS[name] ?? name).toLowerCase();
    return [{ name, tone, count, label }];
  });
}

export function NewInvocationsPill({
  counts,
  onClick,
}: {
  counts: NewInvocationCounts;
  onClick: () => void;
}) {
  const s = styles();
  const { total } = counts;
  const problems = getProblemCounts(counts.byStatus);
  const isVisible = Boolean(total) || problems.length > 0;
  return (
    <div className={s.wrapper()} aria-live="polite">
      {isVisible && (
        <Button variant="floating" className={s.button()} onClick={onClick}>
          <Icon name={IconName.Retry} size="sm" />
          <span>
            {total
              ? `${formatNumber(total)} new ${formatPlurals(total, {
                  one: 'invocation',
                  other: 'invocations',
                })}`
              : null}
            {problems.map(({ name, tone, count, label }, index) => (
              <Fragment key={name}>
                {total || index > 0 ? ' · ' : null}
                <span className={styles({ tone }).status()}>
                  {`${formatNumber(count)} ${total ? '' : 'more '}${label}`}
                </span>
              </Fragment>
            ))}
          </span>
        </Button>
      )}
    </div>
  );
}
