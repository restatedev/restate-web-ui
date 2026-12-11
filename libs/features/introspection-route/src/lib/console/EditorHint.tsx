import { useEffect, useState, type RefObject } from 'react';
import { tv } from '@restate/util-styles';
import type { RunTarget } from './editorTypes';
import { isMac } from './RunControls';

const styles = tv({
  base: 'flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted',
  slots: {
    keys: 'font-medium text-tertiary',
  },
  variants: {
    tone: {
      default: {},
      inverse: { base: 'text-inverse-muted', keys: 'text-inverse-secondary' },
    },
  },
});

export type TargetListener = (target: RunTarget | undefined) => void;

export function EditorHint({
  target,
  targetRef,
  short = false,
  tone = 'default',
  className,
}: {
  target?: RunTarget;
  targetRef?: RefObject<TargetListener | null>;
  short?: boolean;
  tone?: 'default' | 'inverse';
  className?: string;
}) {
  const s = styles({ tone });
  const [subscribed, setSubscribed] = useState<RunTarget>();
  useEffect(() => {
    if (!targetRef) return;
    targetRef.current = setSubscribed;
    return () => {
      targetRef.current = null;
    };
  }, [targetRef]);
  const current = targetRef ? subscribed : target;
  const meta = isMac() ? '⌘' : 'Ctrl';
  const what = current?.isSelection
    ? 'the selection'
    : current && current.statementCount > 1
      ? current.startLine === current.endLine
        ? `the marked statement, line ${current.startLine}`
        : `the marked statement, lines ${current.startLine}–${current.endLine}`
      : 'the query';
  return (
    <div className={s.base({ className })}>
      <span>
        <span className={s.keys()}>{meta}↵</span>{' '}
        {short ? 'runs' : `runs ${what}`}
      </span>
      <span>
        <span className={s.keys()}>⇧⌥F</span> {short ? 'formats' : 'formats it'}
      </span>
    </div>
  );
}
