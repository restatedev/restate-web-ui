import {
  type PropsWithChildren,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { useScrollEdges } from '@restate/util-scroll-edges';
import { tv } from '@restate/util-styles';

const SCROLL_PAGE = 0.8;

type Side = 'start' | 'end';

function useArrowRef(side: Side, lostFocusRef: RefObject<Side | null>) {
  const elementRef = useRef<HTMLButtonElement | null>(null);
  const trackElement = useCallback(
    (element: HTMLButtonElement | null) => {
      if (!element && elementRef.current === document.activeElement) {
        lostFocusRef.current = side;
      }
      elementRef.current = element;
    },
    [side, lostFocusRef],
  );
  return [elementRef, trackElement] as const;
}

interface ScrollEdgesProps {
  scrollElement: HTMLElement | null;
  contentKey?: unknown;
  className?: string;
}

const buttonsStyles = tv({
  slots: {
    root: '',
    button: 'absolute top-1/2 -translate-y-1/2',
  },
  variants: {
    side: {
      start: { button: 'left-1' },
      end: { button: 'right-1' },
    },
  },
});

export function ScrollEdgeButtons({
  scrollElement,
  contentKey,
  className,
  children,
}: PropsWithChildren<ScrollEdgesProps>) {
  const edges = useScrollEdges(scrollElement, contentKey);
  const { root, button } = buttonsStyles();
  const lostFocusRef = useRef<Side | null>(null);
  const [startArrowRef, trackStartArrow] = useArrowRef('start', lostFocusRef);
  const [endArrowRef, trackEndArrow] = useArrowRef('end', lostFocusRef);

  useLayoutEffect(() => {
    const side = lostFocusRef.current;
    lostFocusRef.current = null;
    if (!side || edges[side]) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    (side === 'start' ? endArrowRef : startArrowRef).current?.focus();
  }, [edges, startArrowRef, endArrowRef]);

  const scrollByPage = (direction: -1 | 1) => {
    if (!scrollElement) return;
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    scrollElement.scrollBy({
      left: direction * Math.round(scrollElement.clientWidth * SCROLL_PAGE),
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <div
      className={root({ className })}
      data-scroll-start={edges.start || undefined}
      data-scroll-end={edges.end || undefined}
    >
      {children}
      {edges.start && (
        <Button
          ref={trackStartArrow}
          variant="icon"
          size="sm"
          aria-label="Scroll table left"
          onClick={() => scrollByPage(-1)}
          className={button({ side: 'start' })}
        >
          <Icon name={IconName.ChevronLeft} size="sm" />
        </Button>
      )}
      {edges.end && (
        <Button
          ref={trackEndArrow}
          variant="icon"
          size="sm"
          aria-label="Scroll table right"
          onClick={() => scrollByPage(1)}
          className={button({ side: 'end' })}
        >
          <Icon name={IconName.ChevronRight} size="sm" />
        </Button>
      )}
    </div>
  );
}

const fadesStyles = tv({
  slots: {
    root: 'relative',
    fade: 'pointer-events-none absolute inset-y-0 w-10 from-subtle to-transparent',
  },
  variants: {
    side: {
      start: { fade: 'left-0 bg-linear-to-r' },
      end: { fade: 'right-0 bg-linear-to-l' },
    },
  },
});

export function ScrollEdgeFades({
  scrollElement,
  contentKey,
  className,
  children,
}: PropsWithChildren<ScrollEdgesProps>) {
  const edges = useScrollEdges(scrollElement, contentKey);
  const { root, fade } = fadesStyles();

  return (
    <div className={root({ className })}>
      {children}
      {edges.start && <div aria-hidden className={fade({ side: 'start' })} />}
      {edges.end && <div aria-hidden className={fade({ side: 'end' })} />}
    </div>
  );
}
