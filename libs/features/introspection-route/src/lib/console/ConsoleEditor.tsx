import { lazy, Suspense, type RefObject } from 'react';
import { editorColors } from '@restate/ui-editor';
import { ErrorBoundary } from '@restate/ui-error';
import { Spinner } from '@restate/ui-loading';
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
  },
});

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
  const loading = (
    <div className={s.loading()}>
      <Spinner size="sm" />
      Loading editor…
    </div>
  );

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
