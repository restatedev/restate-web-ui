import {
  MouseEvent,
  PropsWithChildren,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { HoverOverlay } from './TooltipContent';
import { useTooltipWithHover } from './useTooltipWithHover';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: 'relative block',
});

const SCROLL_SUPPRESS_MS = 700;
const PRESS_SUPPRESS_MS = 700;
let scrollSuppressUntil = 0;
let closeActiveHoverTooltip: (() => void) | null = null;

function markScrollSuppressed() {
  scrollSuppressUntil = Date.now() + SCROLL_SUPPRESS_MS;
}

const overlayStyles = tv({
  variants: { isClickThrough: { true: 'pointer-events-none', false: '' } },
});

const contentStyles = tv({
  base: '"flex **:text-inverse-secondary" items-start gap-4 py-0 break-all **:text-xs',
});

export function HoverTooltip({
  children,
  content,
  className,
  offset = 5,
  crossOffset,
  size = 'sm',
  followCursor = false,
  suppressOnScroll = false,
  placement,
  disabled = false,
  contentClassName,
  onOpenChange,
  delay,
  closeDelay,
  hideAfterPress = false,
}: PropsWithChildren<{
  content: ReactNode;
  className?: string;
  contentClassName?: string;
  offset?: number;
  crossOffset?: number;
  size?: 'sm' | 'default' | 'lg';
  followCursor?: boolean;
  suppressOnScroll?: boolean;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  disabled?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  delay?: number;
  closeDelay?: number;
  hideAfterPress?: boolean;
}>) {
  const triggerRef = useRef<HTMLElement>(null);
  const cursorAnchorRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isPointerOverRef = useRef(false);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const reopenTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressSuppressUntilRef = useRef(0);

  const [isOpen, setIsOpen] = useState<boolean>();
  const isOpenRef = useRef(false);
  const close = useCallback(() => {
    if (!isOpenRef.current) return;
    isOpenRef.current = false;
    setIsOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);
  const shouldDisplayTooltip = useCallback(() => {
    if (disabled) {
      return false;
    }
    if (Date.now() < pressSuppressUntilRef.current) {
      return false;
    }
    if (!suppressOnScroll) {
      return true;
    }
    return Date.now() >= scrollSuppressUntil;
  }, [disabled, suppressOnScroll]);

  const positionCursorAnchor = useCallback(() => {
    const trigger = triggerRef.current;
    const anchor = cursorAnchorRef.current;
    const pointer = lastPointerPosRef.current;
    if (!trigger || !anchor || !pointer) return;
    const rect = trigger.getBoundingClientRect();
    anchor.style.left = `${pointer.x - rect.left}px`;
    anchor.style.top = `${pointer.y - rect.top}px`;
  }, []);

  const open = useCallback(() => {
    if (isOpenRef.current || !shouldDisplayTooltip()) return;
    if (followCursor) positionCursorAnchor();
    if (closeActiveHoverTooltip && closeActiveHoverTooltip !== close) {
      closeActiveHoverTooltip();
    }
    isOpenRef.current = true;
    setIsOpen(true);
    onOpenChange?.(true);
  }, [
    close,
    followCursor,
    onOpenChange,
    positionCursorAnchor,
    shouldDisplayTooltip,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    closeActiveHoverTooltip = close;
    return () => {
      if (closeActiveHoverTooltip === close) {
        closeActiveHoverTooltip = null;
      }
    };
  }, [close, isOpen]);

  const clearReopenTimeout = useCallback(() => {
    if (reopenTimeoutRef.current) {
      clearTimeout(reopenTimeoutRef.current);
      reopenTimeoutRef.current = null;
    }
  }, []);

  const scheduleReopenIfHovered = useCallback(() => {
    clearReopenTimeout();
    reopenTimeoutRef.current = setTimeout(() => {
      reopenTimeoutRef.current = null;
      if (!isPointerOverRef.current || Date.now() < scrollSuppressUntil) {
        return;
      }

      const trigger = triggerRef.current;
      const pointerPos = lastPointerPosRef.current;
      if (!trigger || !pointerPos) {
        return;
      }

      const hoveredElement = document.elementFromPoint(
        pointerPos.x,
        pointerPos.y,
      );
      if (!hoveredElement || !trigger.contains(hoveredElement)) {
        isPointerOverRef.current = false;
        return;
      }

      open();
    }, SCROLL_SUPPRESS_MS + 20);
  }, [clearReopenTimeout, open]);

  useEffect(() => {
    return () => {
      clearReopenTimeout();
    };
  }, [clearReopenTimeout]);

  const handleWheelStart = useCallback(() => {
    markScrollSuppressed();
    close();
    scheduleReopenIfHovered();
  }, [close, scheduleReopenIfHovered]);

  useTooltipWithHover({
    open,
    close,
    triggerRef,
    contentRef,
    delay,
    closeDelay,
  });

  const trackPointer = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      if (!followCursor && !suppressOnScroll) return;
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
      if (followCursor && isOpenRef.current && shouldDisplayTooltip()) {
        positionCursorAnchor();
      }
    },
    [
      followCursor,
      positionCursorAnchor,
      shouldDisplayTooltip,
      suppressOnScroll,
    ],
  );

  const handleMouseEnter = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      isPointerOverRef.current = true;
      trackPointer(e);
      if (closeActiveHoverTooltip && closeActiveHoverTooltip !== close) {
        open();
      }
    },
    [close, open, trackPointer],
  );

  const handleMouseLeave = useCallback(() => {
    isPointerOverRef.current = false;
    if (hideAfterPress) {
      pressSuppressUntilRef.current = 0;
    }
    clearReopenTimeout();
  }, [clearReopenTimeout, hideAfterPress]);

  const handlePointerDown = useCallback(() => {
    pressSuppressUntilRef.current = hideAfterPress
      ? Number.POSITIVE_INFINITY
      : Date.now() + PRESS_SUPPRESS_MS;
    clearReopenTimeout();
    close();
  }, [clearReopenTimeout, close, hideAfterPress]);

  const handleOpenChange = useCallback(
    (nextIsOpen: boolean) => {
      if (nextIsOpen) {
        open();
      } else {
        close();
      }
    },
    [close, open],
  );

  const tooltipTriggerRef = followCursor ? cursorAnchorRef : triggerRef;

  return (
    <>
      <span
        ref={triggerRef}
        className={styles({ className })}
        onMouseMove={
          followCursor || suppressOnScroll ? trackPointer : undefined
        }
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onWheelCapture={suppressOnScroll ? handleWheelStart : undefined}
        onPointerDown={hideAfterPress ? undefined : handlePointerDown}
        onPointerDownCapture={hideAfterPress ? handlePointerDown : undefined}
      >
        {children}
        {followCursor && (
          <span
            ref={cursorAnchorRef}
            className="pointer-events-none absolute h-px w-px opacity-0"
            style={{ left: 0, top: 0 }}
          />
        )}
      </span>
      {isOpen !== undefined && (
        <HoverOverlay
          isOpen={isOpen}
          onOpenChange={handleOpenChange}
          size={size}
          offset={offset}
          crossOffset={crossOffset}
          placement={placement}
          triggerRef={tooltipTriggerRef}
          className={overlayStyles({
            isClickThrough: followCursor && size === 'sm',
          })}
        >
          <div
            ref={contentRef}
            className={contentStyles({ className: contentClassName })}
          >
            <div className="flex flex-col items-start gap-1">{content}</div>
          </div>
        </HoverOverlay>
      )}
    </>
  );
}
