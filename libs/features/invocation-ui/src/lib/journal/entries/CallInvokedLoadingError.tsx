import { Button } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { IssueIcon } from '@restate/ui-issue-banner';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';

export function CallInvokedLoadingError({
  error,
  defaultOpen,
}: {
  error: Error | null | undefined;
  defaultOpen?: boolean;
}) {
  if (!error) {
    return null;
  }

  return (
    <Popover defaultOpen={defaultOpen}>
      <PopoverTrigger>
        <Button aria-label="Show error" variant="icon">
          <IssueIcon severity="high" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-w-md" placement="right top">
        <ErrorBanner error={error} />
      </PopoverContent>
    </Popover>
  );
}
