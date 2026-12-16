import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';

export const journalProblems = {
  danger: { icon: IconName.CircleX, label: 'Step or child invocation failed' },
  warning: { icon: IconName.CircleAlert, label: 'Paused or retrying' },
  unrecovered: {
    icon: IconName.CircleAlert,
    label: "Didn't recover from an error",
  },
  info: { icon: IconName.Hourglass, label: 'Waiting' },
  neutral: { icon: IconName.History, label: 'Recovered after an error' },
};

export type JournalProblemTone = keyof typeof journalProblems;

const mark = tv({
  base: 'inline-flex shrink-0 items-center justify-center',
  variants: {
    tone: {
      danger: 'bg-danger-subtle text-danger-strong',
      warning: 'bg-warning-subtle text-warning-strong',
      unrecovered: 'bg-warning-subtle text-warning-strong',
      info: 'bg-info-subtle text-info-strong',
      neutral: 'bg-muted text-tertiary',
    },
    numbered: {
      true: 'h-5 min-w-5.5 rounded-md px-0.5 leading-none font-medium tabular-nums underline-offset-2 [[aria-current=location]_&]:ring-1 [a:hover_&]:underline',
      false: 'size-5.5 bg-transparent',
    },
  },
});

interface JournalProblemMarkProps {
  tone: JournalProblemTone;
  lineNumber?: number;
}

export function JournalProblemMark({
  tone,
  lineNumber,
}: JournalProblemMarkProps) {
  const { icon, label } = journalProblems[tone];
  const numbered = lineNumber !== undefined;
  return (
    <span
      className={mark({ tone, numbered })}
      role={numbered ? undefined : 'img'}
      aria-label={numbered ? undefined : label}
      title={numbered ? undefined : label}
    >
      {lineNumber ?? <Icon name={icon} size="sm" />}
    </span>
  );
}
