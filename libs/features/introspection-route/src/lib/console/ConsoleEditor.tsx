import { lazy, Suspense, type RefObject } from 'react';
import { editorColors } from '@restate/ui-editor';
import { ErrorBoundary } from '@restate/ui-error';
import { Skeleton } from '@restate/ui-loading';
import { useHydrated } from '@restate/util-remix';
import { tv } from '@restate/util-styles';
import type { SchemaTable } from './schema';
import type {
  ConsoleEditorHandle,
  EditorMark,
  RunTarget,
  SqlDialect,
} from './editorTypes';

const ClientConsoleEditor = lazy(() =>
  import('./.client/ConsoleEditor').then((module) => ({
    default: module.ConsoleEditor,
  })),
);

const styles = tv({
  slots: {
    root: 'relative flex min-h-0 flex-1 flex-col',
    frame:
      'flex min-h-0 flex-1 flex-col overflow-hidden bg-surface pt-2 [&_.monaco-scrollable-element>.scrollbar>.slider]:rounded-full',
    body: 'min-h-0 flex-1',
    loading: 'flex h-full items-center gap-1.5 px-3 text-sm text-muted',
    placeholder: 'flex flex-col pt-2.5 font-mono text-[13px]',
    line: 'flex h-5 items-center',
    lineNumber:
      'w-[2.1875rem] shrink-0 pr-3 text-right text-subtle tabular-nums',
    bar: 'h-2.5 max-w-[calc(100%-3.5rem)]',
  },
});

const PLACEHOLDER_LINES = 12;
const EMPTY_LINE_WIDTH = 32;

function EditorPlaceholder({ text }: { text: string }) {
  const s = styles();
  const statement = text.trimEnd();
  const widths = statement
    ? statement
        .split('\n')
        .slice(0, PLACEHOLDER_LINES)
        .map((line) => Math.min(line.trimEnd().length, 80))
    : [EMPTY_LINE_WIDTH];
  return (
    <div className={s.placeholder()}>
      {widths.map((width, index) => (
        <div key={index} aria-hidden className={s.line()}>
          <span className={s.lineNumber()}>{index + 1}</span>
          {width > 0 && (
            <Skeleton className={s.bar()} style={{ width: `${width}ch` }} />
          )}
        </div>
      ))}
      <span className="sr-only">Loading editor…</span>
    </div>
  );
}

const MIN_HEIGHT = 160;
const MAX_HEIGHT = 420;

export interface ConsoleEditorProps {
  defaultValue: string;
  onChange?: (value: string) => void;
  onRun?: (target: RunTarget) => void;
  onTargetChange?: (target: RunTarget | undefined) => void;
  onFocus?: () => void;
  handleRef?: RefObject<ConsoleEditorHandle | null>;
  schema: SchemaTable[];
  dialect?: SqlDialect;
  mark?: EditorMark;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  className?: string;
}

export function ConsoleEditor({
  className,
  ariaLabel = 'SQL editor',
  ...props
}: ConsoleEditorProps) {
  const hydrated = useHydrated();
  const s = styles();
  const loading = <EditorPlaceholder text={props.defaultValue} />;

  return (
    <div className={s.root({ className })}>
      <div
        data-console-editor-frame=""
        className={s.frame({
          className: editorColors({ surface: 'default' }),
        })}
      >
        <div className={s.body()}>
          {hydrated ? (
            <ErrorBoundary
              fallback={
                <div className={s.loading()}>
                  Couldn’t load the editor. Reload the page to try again.
                </div>
              }
            >
              <Suspense fallback={loading}>
                <ClientConsoleEditor
                  {...props}
                  ariaLabel={ariaLabel}
                  minHeight={MIN_HEIGHT}
                  maxHeight={MAX_HEIGHT}
                  fill
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            loading
          )}
        </div>
      </div>
    </div>
  );
}
