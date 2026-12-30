import {
  type RefObject,
  startTransition,
  useEffect,
  useRef,
  useState,
} from 'react';

const MAX_PRESENTATION_HEADROOM_MS = 2_000;
const MIN_PRESENTATION_STEP_MS = 33;

export function getHeadroomStepMs(
  visibleWindowDurationMs: number,
  containerWidthPx: number,
) {
  return containerWidthPx > 0
    ? Math.max(
        MIN_PRESENTATION_STEP_MS,
        visibleWindowDurationMs / containerWidthPx / 2,
      )
    : Infinity;
}

export function getPresentationHeadroomMs(elapsedMs: number, stepMs: number) {
  const headroomMs = Math.min(
    MAX_PRESENTATION_HEADROOM_MS,
    Math.max(0, elapsedMs),
  );
  if (!(stepMs > 0)) {
    return headroomMs;
  }
  return stepMs > headroomMs ? 0 : Math.floor(headroomMs / stepMs) * stepMs;
}

export function usePresentedNow({
  authoritativeNowMs,
  shouldAdvance,
  headroomStepMsRef,
  rangeKey,
}: {
  authoritativeNowMs: number;
  shouldAdvance: boolean;
  headroomStepMsRef: RefObject<number>;
  rangeKey?: string;
}) {
  const [headroom, setHeadroom] = useState({
    fromMs: authoritativeNowMs,
    lengthMs: 0,
  });
  const presentedNowMsRef = useRef(authoritativeNowMs);
  const lastRangeKeyRef = useRef(rangeKey);

  useEffect(() => {
    if (!shouldAdvance) {
      return;
    }
    const startedAt = Date.now();
    let shownMs = 0;
    let frame = window.requestAnimationFrame(function tick() {
      const lengthMs = getPresentationHeadroomMs(
        Date.now() - startedAt,
        headroomStepMsRef.current,
      );
      if (lengthMs !== shownMs) {
        shownMs = lengthMs;
        startTransition(() =>
          setHeadroom({ fromMs: authoritativeNowMs, lengthMs }),
        );
      }
      frame = window.requestAnimationFrame(tick);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [shouldAdvance, authoritativeNowMs, headroomStepMsRef]);

  if (!shouldAdvance || lastRangeKeyRef.current !== rangeKey) {
    lastRangeKeyRef.current = rangeKey;
    presentedNowMsRef.current = authoritativeNowMs;
  }
  if (shouldAdvance) {
    presentedNowMsRef.current = Math.max(
      headroom.fromMs === authoritativeNowMs
        ? authoritativeNowMs + headroom.lengthMs
        : authoritativeNowMs,
      presentedNowMsRef.current,
    );
  }
  return presentedNowMsRef.current;
}
