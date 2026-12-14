import { observeWindowOffset } from '@tanstack/react-virtual';

const FAST_SCROLL_PX_PER_MS = 3;
const FAST_SCROLL_JUMP_PX = 600;
const SETTLE_MS = 36;

export function createScrollSpeed() {
  let fastUntil = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const observe: typeof observeWindowOffset = (instance, notify) => {
    let lastY = instance.scrollOffset ?? 0;
    let lastTime = performance.now();
    const disconnect = observeWindowOffset(instance, (offset, scrolling) => {
      const now = performance.now();
      const elapsed = now - lastTime;
      const distance = Math.abs(offset - lastY);
      if (
        scrolling &&
        (distance > FAST_SCROLL_JUMP_PX ||
          (elapsed > 0 &&
            elapsed < 250 &&
            distance / elapsed > FAST_SCROLL_PX_PER_MS))
      ) {
        fastUntil = now + SETTLE_MS;
      }
      lastY = offset;
      lastTime = now;
      notify(offset, scrolling);
    });
    return () => {
      disconnect?.();
      clearTimeout(timeout);
      timeout = undefined;
      fastUntil = 0;
    };
  };
  function afterFastScroll(callback: () => void) {
    if (timeout !== undefined) return;
    const check = () => {
      const remaining = fastUntil - performance.now();
      if (remaining > 0) {
        timeout = setTimeout(check, remaining);
        return;
      }
      timeout = undefined;
      callback();
    };
    timeout = setTimeout(check, Math.max(0, fastUntil - performance.now()));
  }
  return {
    observe,
    isFast: () => performance.now() < fastUntil,
    afterFastScroll,
  };
}
