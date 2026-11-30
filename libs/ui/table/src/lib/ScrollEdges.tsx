import { type PropsWithChildren, useEffect, useState } from 'react';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';

const EDGE_TOLERANCE = 2;
const SCROLL_PAGE = 0.8;

interface Edges {
  start: boolean;
  end: boolean;
}

const NO_EDGES: Edges = { start: false, end: false };

function useScrollEdges(scrollElement: HTMLElement | null) {
  const [edges, setEdges] = useState(NO_EDGES);

  useEffect(() => {
    if (!scrollElement) return;
    const update = () => {
      const { scrollLeft, scrollWidth, clientWidth } = scrollElement;
      const start = scrollLeft > EDGE_TOLERANCE;
      const end = scrollWidth - clientWidth - scrollLeft > EDGE_TOLERANCE;
      setEdges((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(scrollElement);
    scrollElement
      .querySelectorAll('table')
      .forEach((table) => observer.observe(table));
    scrollElement.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      scrollElement.removeEventListener('scroll', update);
      setEdges(NO_EDGES);
    };
  }, [scrollElement]);

  return edges;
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

interface ScrollEdgeButtonsProps {
  scrollElement: HTMLElement | null;
  className?: string;
}

export function ScrollEdgeButtons({
  scrollElement,
  className,
  children,
}: PropsWithChildren<ScrollEdgeButtonsProps>) {
  const edges = useScrollEdges(scrollElement);
  const { root, button } = buttonsStyles();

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
          variant="icon"
          size="sm"
          aria-label="Scroll left"
          onClick={() => scrollByPage(-1)}
          className={button({ side: 'start' })}
        >
          <Icon name={IconName.ChevronLeft} size="sm" />
        </Button>
      )}
      {edges.end && (
        <Button
          variant="icon"
          size="sm"
          aria-label="Scroll right"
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

interface ScrollEdgeFadesProps {
  scrollElement: HTMLElement | null;
  className?: string;
}

export function ScrollEdgeFades({
  scrollElement,
  className,
  children,
}: PropsWithChildren<ScrollEdgeFadesProps>) {
  const edges = useScrollEdges(scrollElement);
  const { root, fade } = fadesStyles();

  return (
    <div className={root({ className })}>
      {children}
      {edges.start && <div aria-hidden className={fade({ side: 'start' })} />}
      {edges.end && <div aria-hidden className={fade({ side: 'end' })} />}
    </div>
  );
}
