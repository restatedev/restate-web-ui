import { useMemo, useRef } from 'react';
import type { editor } from 'monaco-editor';
import { Editor } from '@restate/ui-editor';
import { tv } from '@restate/util-styles';
import { Copy } from '@restate/ui-copy';
import { InPortal } from '@restate/ui-portal';
import { ErrorBanner } from '@restate/ui-error';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import {
  Popover,
  PopoverContent,
  PopoverHoverTrigger,
} from '@restate/ui-popover';
import { useDecode } from '@restate/features-codec';
import { Spinner } from '@restate/ui-loading';
import { formatJsonText } from './formatJsonText';

const styles = tv({
  slots: {
    editor:
      'max-w-full [&_.monaco-editor]:w-[100vw]! [&_.monaco-editor]:max-w-full!',
  },
  variants: {
    state: {
      ready: {},
      pending: {
        editor:
          '[&_.view-line>span]:animate-scanlineSweep [&_.view-line>span]:[background-image:linear-gradient(90deg,var(--text-color-secondary)_0%,var(--text-color-secondary)_42%,var(--text-color-subtle)_50%,var(--text-color-secondary)_58%,var(--text-color-secondary)_100%)] [&_.view-line>span]:[background-size:250%_100%] [&_.view-line>span]:bg-clip-text [&_.view-line>span]:[background-position:100%_0] [&_.view-line>span]:bg-no-repeat [&_.view-line>span]:[-webkit-text-fill-color:transparent]',
      },
    },
  },
  defaultVariants: {
    state: 'ready',
  },
});

export function Value({
  value,
  className,
  isBase64,
  showCopyButton,
  portalId,
  renderWhenReady = false,
}: {
  value?: string;
  className?: string;
  isBase64?: boolean;
  showCopyButton?: boolean;
  portalId?: string;
  renderWhenReady?: boolean;
}) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const { data, error, isPending, isFetching } = useDecode(value, isBase64);
  const displayValue = data ?? value;
  const isDecoding = !error && (isPending || isFetching);
  const { editor: editorClassName } = styles({
    state: isDecoding ? 'pending' : 'ready',
  });
  const editorValue = useMemo(
    () =>
      renderWhenReady && typeof displayValue === 'string'
        ? formatJsonText(displayValue)
        : displayValue,
    [renderWhenReady, displayValue],
  );

  if (typeof displayValue === 'undefined') {
    return null;
  }

  if (renderWhenReady && isDecoding) {
    return (
      <div className="flex items-center gap-1.5 py-2.5 pr-4 text-sm text-muted">
        <Spinner size="md" />
        Loading…
      </div>
    );
  }

  return (
    <div className="flex w-full items-center">
      <div className="relative min-w-0 flex-auto">
        <Editor
          value={editorValue}
          editorRef={editorRef}
          readonly
          isFormatted={renderWhenReady}
          key={displayValue}
          className={editorClassName({ className })}
        />
        {error && (
          <Popover>
            <PopoverHoverTrigger>
              <Button
                variant="icon"
                aria-label="Decoding error"
                className="absolute top-2.5 right-1.5 z-10 h-5.5 w-5.5 rounded-lg border border-pending/80 bg-pending-subtle p-1 text-pending-strong shadow-xs hover:bg-pending-muted"
              >
                <Icon name={IconName.TriangleAlert} className="h-full w-full" />
              </Button>
            </PopoverHoverTrigger>
            <PopoverContent>
              <ErrorBanner error={error} className="max-w-2xl" />
            </PopoverContent>
          </Popover>
        )}
      </div>
      {showCopyButton && (
        <InPortal id={String(portalId)}>
          <Copy
            copyText={displayValue}
            className="ml-3 h-5.5 w-5.5 rounded-lg border bg-surface p-1 text-primary shadow-xs"
          />
        </InPortal>
      )}
    </div>
  );
}

const decodedValueStyles = tv({
  base: '',
  variants: {
    state: {
      ready: '',
      pending:
        'animate-scanlineSweep [background-image:linear-gradient(90deg,var(--text-color-secondary)_0%,var(--text-color-secondary)_42%,var(--text-color-subtle)_50%,var(--text-color-secondary)_58%,var(--text-color-secondary)_100%)] [background-size:250%_100%] bg-clip-text [background-position:100%_0] bg-no-repeat [-webkit-text-fill-color:transparent]',
    },
  },
  defaultVariants: {
    state: 'ready',
  },
});

export function DecodedText({
  children,
  className,
  isDecoding,
}: {
  children: string;
  className?: string;
  isDecoding?: boolean;
}) {
  return (
    <span
      className={decodedValueStyles({
        state: isDecoding ? 'pending' : 'ready',
        className,
      })}
    >
      {children}
    </span>
  );
}

const MAX_VALUE_LENGTH = 1000;
export function DecodedValue({
  value,
  className,
  isBase64,
}: {
  value?: string;
  className?: string;
  isBase64?: boolean;
}) {
  const { data, error, isPending, isFetching } = useDecode(value, isBase64);
  const displayValue = data ?? value;

  if (typeof displayValue === 'undefined') {
    return null;
  }

  return (
    <DecodedText
      className={className}
      isDecoding={!error && (isPending || isFetching)}
    >
      {displayValue.slice(0, MAX_VALUE_LENGTH)}
    </DecodedText>
  );
}
