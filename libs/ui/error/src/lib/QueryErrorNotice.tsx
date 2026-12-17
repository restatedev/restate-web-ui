import { Button } from '@restate/ui-button';
import {
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
} from '@restate/ui-disclosure';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { formatDateTime } from '@restate/util-intl';

interface QueryErrorNoticeProps {
  label: string;
  query: {
    data: unknown;
    dataUpdatedAt: number;
    error: Error | null;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
  className?: string;
}

const styles = tv({
  slots: {
    notice:
      'w-fit max-w-full rounded-xl border border-default bg-surface px-2 py-1 text-xs text-secondary shadow-xs',
    row: 'flex items-center gap-2',
    message: 'min-w-0 flex-auto',
    title: 'text-left font-medium wrap-anywhere',
    timestamp: 'block px-1 pb-0.5 text-muted',
    reason:
      'mx-1 mt-1 max-h-32 max-w-prose overflow-auto border-t border-tint py-2 wrap-anywhere whitespace-pre-wrap text-muted',
    retryIcon: '',
  },
  variants: {
    busy: {
      true: { retryIcon: 'motion-safe:animate-spin' },
    },
  },
});

export function QueryErrorNotice({
  label,
  query,
  className,
}: QueryErrorNoticeProps) {
  if (!query.error) return null;
  const cached = query.data !== undefined;
  const updated =
    cached && query.dataUpdatedAt > 0
      ? new Date(query.dataUpdatedAt)
      : undefined;
  const s = styles({ busy: query.isFetching });
  const message = (
    <>
      Couldn’t {cached ? 'refresh' : 'load'} {label}
    </>
  );
  return (
    <div role="status" className={className}>
      <Disclosure className={s.notice()}>
        <div className={s.row()}>
          <span className="shrink-0 text-warning">
            <Icon name={IconName.TriangleAlert} size="md" />
          </span>
          <div className={s.message()}>
            {query.error.message ? (
              <DisclosureTrigger variant="inline">
                <span className={s.title()}>{message}</span>
              </DisclosureTrigger>
            ) : (
              <span className={s.title()}>{message}</span>
            )}
            {updated && (
              <span className={s.timestamp()}>
                Last updated{' '}
                <time dateTime={updated.toISOString()}>
                  {formatDateTime(updated, 'system')}
                </time>
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            aria-label={(query.isFetching ? 'Retrying ' : 'Retry ') + label}
            aria-busy={query.isFetching}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <Icon name={IconName.Retry} size="sm" className={s.retryIcon()} />
            Retry
          </Button>
        </div>
        <DisclosurePanel>
          <div className={s.reason()}>{query.error.message}</div>
        </DisclosurePanel>
      </Disclosure>
    </div>
  );
}
