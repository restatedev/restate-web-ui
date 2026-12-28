import { Button } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { IssueIcon } from '@restate/ui-issue-banner';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { useHoverPinPopover } from './useHoverPinPopover';

export function CallInvokedLoadingError({
  error,
  defaultOpen,
}: {
  error: Error;
  defaultOpen?: boolean;
}) {
  const { isOpen, onOpenChange, triggerRef, onPress, onPressStart } =
    useHoverPinPopover(undefined, defaultOpen);

  return (
    <span onPointerDownCapture={onPressStart} onKeyDownCapture={onPressStart}>
      <Popover isOpen={isOpen} onOpenChange={onOpenChange}>
        <PopoverTrigger>
          <Button
            ref={triggerRef}
            aria-label="Show error"
            variant="icon"
            onClick={onPress}
          >
            <IssueIcon severity="high" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="max-w-md"
          placement="right top"
          isNonModal
          autoFocus
        >
          <ErrorBanner error={error} />
        </PopoverContent>
      </Popover>
    </span>
  );
}
