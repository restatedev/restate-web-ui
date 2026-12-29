import { useState } from 'react';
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
    isRolling: { true: 'relative [-webkit-text-fill-color:transparent]' },
  },
  defaultVariants: { tone: 'neutral' },
});

export type RailCountTone = 'neutral' | 'empty' | 'warning' | 'danger';

const rollStyles = tv({
  slots: {
    root: 'pointer-events-none absolute inset-0 flex justify-end overflow-hidden px-1 select-none [-webkit-text-fill-color:currentcolor]',
    digit: 'relative animate-rollDigit motion-reduce:[animation-duration:0s]',
    previousDigit: 'absolute bottom-full left-0',
  },
});

const MAX_ROLLING_DIGITS = 2;

function withoutDigits(value: string) {
  return value.replace(/\d/g, '0');
}

function canRoll(previous: string, value: string) {
  return (
    withoutDigits(previous) === withoutDigits(value) &&
    [...value].filter((digit, index) => digit !== previous[index]).length <=
      MAX_ROLLING_DIGITS
  );
}

function RollingDigits({
  previous,
  value,
  onEnd,
}: {
  previous: string;
  value: string;
  onEnd: () => void;
}) {
  const s = rollStyles();
  return (
    <span aria-hidden className={s.root()} onAnimationEnd={onEnd}>
      {[...value].map((digit, index) =>
        digit === previous[index] ? (
          digit
        ) : (
          <span key={index} className={s.digit()}>
            <span className={s.previousDigit()}>{previous[index]}</span>
            {digit}
          </span>
        ),
      )}
    </span>
  );
}

function RollingCount({
  value,
  tone,
}: {
  value: string;
  tone?: RailCountTone;
}) {
  const [shown, setShown] = useState(value);
  const [previous, setPrevious] = useState<string>();
  if (shown !== value) {
    setShown(value);
    setPrevious(canRoll(shown, value) ? shown : undefined);
  }
  const isRolling = previous !== undefined;
  return (
    <span className={countStyles({ tone, isRolling })}>
      {value}
      {isRolling && (
        <RollingDigits
          key={value}
          previous={previous}
          value={value}
          onEnd={() => setPrevious(undefined)}
        />
      )}
    </span>
  );
}

export interface RailCountProps {
  value?: string;
  tone?: RailCountTone;
  isLoading?: boolean;
  placeholder?: string;
  rollKey?: string;
}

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
