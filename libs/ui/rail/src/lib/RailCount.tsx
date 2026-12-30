import { useLayoutEffect, useRef, useState } from 'react';
import { tv } from '@restate/util-styles';

const countStyles = tv({
  base: 'min-w-5 shrink-0 rounded border px-1 text-right text-2xs leading-4 font-medium tabular-nums',
  variants: {
    tone: {
      neutral: 'border-transparent text-muted',
      empty: 'border-transparent font-normal text-subtle',
      warning: 'border-warning-strong/20 bg-warning-subtle text-warning-strong',
      danger: 'border-danger-strong/10 bg-danger-subtle text-danger-strong',
    },
    isLoading: {
      true: 'animate-pulse border-transparent bg-emphasis text-transparent',
    },
    canRoll: { true: 'overflow-clip' },
  },
  defaultVariants: { tone: 'neutral' },
});

export type RailCountTone = 'neutral' | 'empty' | 'warning' | 'danger';

const digitsStyles = tv({
  base: "data-previous:relative data-previous:inline-block data-previous:before:absolute data-previous:before:bottom-full data-previous:before:left-0 data-previous:before:content-[attr(data-previous)_/_'']",
});

const MAX_ROLLING_DIGITS = 2;

function withoutDigits(value: string) {
  return value.replace(/\d/g, '0');
}

function getChangedRange(previous: string, value: string) {
  if (withoutDigits(previous) !== withoutDigits(value)) return undefined;
  const changed = [...value].flatMap((digit, index) =>
    digit === previous[index] ? [] : [index],
  );
  const start = changed[0];
  const last = changed.at(-1);
  if (
    start === undefined ||
    last === undefined ||
    changed.length > MAX_ROLLING_DIGITS
  ) {
    return undefined;
  }
  return { start, end: last + 1, previous: previous.slice(start, last + 1) };
}

function RollingCount({
  value,
  tone,
}: {
  value: string;
  tone?: RailCountTone;
}) {
  const digitsRef = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const [roll, setRoll] = useState<ReturnType<typeof getChangedRange>>();
  if (shown !== value) {
    setShown(value);
    setRoll(getChangedRange(shown, value));
  }

  useLayoutEffect(() => {
    const digits = digitsRef.current;
    if (
      !roll ||
      !digits?.animate ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const stop = () => {
      delete digits.dataset.previous;
    };
    digits.dataset.previous = roll.previous;
    const animation = digits.animate(
      { transform: ['translateY(100%)', 'none'] },
      { duration: 400, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
    animation.onfinish = stop;
    return () => {
      animation.cancel();
      stop();
    };
  }, [roll]);

  const { start, end } = roll ?? { start: 0, end: value.length };
  return (
    <span className={countStyles({ tone, canRoll: true })}>
      {value.slice(0, start)}
      <span ref={digitsRef} className={digitsStyles()}>
        {value.slice(start, end)}
      </span>
      {value.slice(end)}
    </span>
  );
}

export interface RailCountProps {
  value?: string;
  tone?: RailCountTone;
  isLoading?: boolean;
  placeholder?: string;
  /** What the count depends on, such as the filters. When it changes, the number switches without rolling. */
  rollKey?: string;
}

/**
 * A count in a rail. With a `rollKey`, the digits that changed roll over.
 *
 * Rolling can be costly: each update adds 5 to 10 ms of style, layout and
 * compositing work on the main thread. That's fine for a refresh. Don't pass
 * `rollKey` in performance-sensitive UI: numbers that update often, table rows,
 * or anything that changes while the user scrolls or types.
 */
export function RailCount({
  value,
  tone,
  isLoading,
  placeholder,
  rollKey,
}: RailCountProps) {
  if (isLoading) {
    return (
      <span aria-hidden className={countStyles({ isLoading })}>
        {placeholder ?? value ?? '000'}
      </span>
    );
  }
  if (value === undefined) return null;
  if (rollKey === undefined) {
    return <span className={countStyles({ tone })}>{value}</span>;
  }
  return <RollingCount key={rollKey} value={value} tone={tone} />;
}
