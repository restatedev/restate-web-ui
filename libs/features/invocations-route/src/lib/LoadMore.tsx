import { Button } from '@restate/ui-button';
import { Spinner } from '@restate/ui-loading';

export type LoadMoreState =
  | { isAvailable: true; isLoading: boolean; error?: Error | null }
  | { isAvailable: false; reason: string };

export function LoadMore({
  state,
  onLoadMore,
}: {
  state: LoadMoreState;
  onLoadMore: VoidFunction;
}) {
  const isLoading = state.isAvailable && state.isLoading;
  return (
    <div className="flex max-w-full min-w-0 items-center gap-2">
      <Button
        variant="secondary"
        size="xs"
        onClick={isLoading ? undefined : onLoadMore}
        disabled={!state.isAvailable}
      >
        {isLoading ? (
          <span className="flex items-center gap-1.5">
            <Spinner size="sm" />
            Loading more…
          </span>
        ) : (
          'Load more invocations'
        )}
      </Button>
      {state.isAvailable ? (
        state.error && (
          <span className="truncate text-danger">
            Couldn’t load more: {state.error.message}
          </span>
        )
      ) : (
        <span className="truncate">{state.reason}</span>
      )}
    </div>
  );
}
