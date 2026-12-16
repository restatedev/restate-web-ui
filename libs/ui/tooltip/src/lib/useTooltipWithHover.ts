import { RefObject, useEffect } from 'react';

const HOVER_OPEN_DELAY = 500;
const HOVER_CLOSE_DELAY = 250;

export function useTooltipWithHover({
  shouldDisplayTooltip,
  open,
  close,
  triggerRef,
  contentRef,
  delay = HOVER_OPEN_DELAY,
  closeDelay = HOVER_CLOSE_DELAY,
}: {
  shouldDisplayTooltip?: VoidFunction;
  open: VoidFunction;
  close: VoidFunction;
  triggerRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  delay?: number;
  closeDelay?: number;
}) {
  useEffect(() => {
    const elementTriggeringHover = triggerRef?.current;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const enterHandler = () => {
      if (timeout) {
        clearTimeout(timeout);
      }
      timeout = setTimeout(() => {
        const shouldDisplay = shouldDisplayTooltip
          ? shouldDisplayTooltip()
          : true;
        if (shouldDisplay) {
          open();
        }
      }, delay);
    };

    const leaveHandler = (e: MouseEvent) => {
      const hoveredElement = e.relatedTarget as HTMLElement;
      const isHoverElementTooltip = hoveredElement?.role === 'tooltip';
      contentRef.current?.addEventListener(
        'mouseenter',
        () => {
          if (timeout) {
            clearTimeout(timeout);
          }
        },
        { once: true },
      );
      if (!isHoverElementTooltip) {
        if (timeout) {
          clearTimeout(timeout);
        }
        timeout = setTimeout(() => {
          close();
        }, closeDelay);
      }
    };
    elementTriggeringHover?.addEventListener('mouseenter', enterHandler);
    elementTriggeringHover?.addEventListener('mouseleave', leaveHandler);

    return () => {
      if (timeout) {
        clearTimeout(timeout);
      }
      elementTriggeringHover?.removeEventListener('mouseenter', enterHandler);
      elementTriggeringHover?.removeEventListener('mouseleave', leaveHandler);
    };
  }, [
    close,
    closeDelay,
    contentRef,
    delay,
    open,
    shouldDisplayTooltip,
    triggerRef,
  ]);
}
