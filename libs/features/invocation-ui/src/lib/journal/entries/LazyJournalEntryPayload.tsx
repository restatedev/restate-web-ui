import { JournalPopoverContent } from '../JournalPopoverContent';
import type {
  JournalEntryPayloads,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { useGetJournalEntryPayloads } from '@restate/data-access-admin-api-hooks';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import { DropdownSection } from '@restate/ui-dropdown';
import {
  Popover,
  PopoverHoverTrigger,
  PopoverTrigger,
} from '@restate/ui-popover';
import { preloadEditor } from '@restate/ui-editor';
import { Portal } from '@restate/ui-portal';
import { tv, cx } from '@restate/util-styles';
import { formatBytes } from '@restate/util-intl';
import {
  createContext,
  memo,
  use,
  type ReactNode,
  useId,
  useMemo,
  useState,
} from 'react';
import { Value } from '../Value';
import { Headers } from '../Headers';
import { Failure } from '../Failure';
import { useRestateContext } from '@restate/features-restate-context';
import { useJournalEntriesContext } from '../JournalContext';
import { getFailureClassName, useIsFit } from '../fitRows';
import { useHoverPinPopover } from './useHoverPinPopover';
import {
  StaticCodecOptionsProvider,
  useCodec,
  type RestateCodecOptions,
} from '@restate/features-codec';
import { ErrorBanner } from '@restate/ui-error';
import { SegmentedControl } from '@restate/ui-tabs';

const TARGET_INVOCATION_COMMAND_TYPES = [
  'Call',
  'OneWayCall',
  'AttachInvocation',
] as const;

function withTargetInvocationCommand(
  options: RestateCodecOptions,
  type: 'Input' | 'Output',
): RestateCodecOptions {
  const currentType = options.command?.type;
  const isTargetInvocation = TARGET_INVOCATION_COMMAND_TYPES.some(
    (t) => t === currentType,
  );

  if (!isTargetInvocation) {
    return options;
  }

  return { ...options, command: { ...options.command, type } };
}

function useTargetInvocationCodecOptions(type: 'Input' | 'Output') {
  const codecOptions = useCodec();

  return useMemo(
    () => withTargetInvocationCommand(codecOptions, type),
    [codecOptions, type],
  );
}

const styles = tv({
  base: 'contents items-center gap-1 rounded-md py-0 pl-0.5 text-2xs text-secondary',
  slots: {
    value: 'mr-0.5 contents font-mono leading-5 font-semibold text-muted',
    content:
      'mb-1 w-[90vw] max-w-[min(90vw,600px)] min-w-80 overflow-auto py-0 pr-0 pl-4',
    trigger:
      'mx-0.5 my-0.5 flex h-5 min-w-6 items-center justify-center gap-0 rounded-xl p-0 font-sans text-2xs font-medium shadow-none outline-offset-0',
    triggerLabel: 'block min-w-0 truncate',
  },
  variants: {
    isVoid: {
      true: {
        trigger:
          'pointer-events-none mx-0 w-fit border-transparent bg-transparent font-mono text-0.5xs leading-5 font-normal text-subtle',
        triggerLabel: 'mx-1.5',
      },
      false: {
        trigger: 'text-muted',
      },
    },
  },
  defaultVariants: {
    isVoid: false,
  },
});

const fitTriggerStyles = tv({
  base: 'mx-0.5 my-0.5 flex h-5 min-w-6 shrink-0 items-center justify-center rounded-xl px-1 py-0 font-sans text-2xs font-medium whitespace-nowrap text-muted shadow-none outline-offset-0',
});

const HOVER_OPEN_DELAY_MS = 700;
const HOVER_CLOSE_DELAY_MS = 100;
const HOVER_HANDOFF_DELAY_MS = 250;
const HOVER_MAX_PAYLOAD_BYTES = 100 * 1024;

type PayloadField = keyof Pick<
  JournalEntryPayloads,
  'parameters' | 'value' | 'headers' | 'keys' | 'failure'
>;

// For some entries the payload (and its size) lives on the completion entry
// rather than the command itself — e.g. a `Call`/`Run` result is stored on the
// matching notification row, not the command row.
function payloadComesFromCompletion(
  entry: JournalEntryV2,
  field?: PayloadField,
): boolean {
  if (entry.category === 'notification') {
    return false;
  }

  switch (entry.type) {
    case 'Call':
      return field === 'value' || field === 'failure';

    case 'Run':
    case 'GetPromise':
    case 'PeekPromise':
    case 'AttachInvocation':
    case 'GetLazyState':
    case 'GetLazyStateKeys':
    case 'Awakeable':
      return field === 'value' || field === 'failure' || field === 'keys';

    default:
      return false;
  }
}

function getPayloadEntryIndex(
  entry?: JournalEntryV2,
  field?: PayloadField,
): number | undefined {
  if (!entry) {
    return undefined;
  }
  return payloadComesFromCompletion(entry, field)
    ? entry.completionIndex
    : entry.index;
}

// Estimated byte size of the payload, derived from the journal entry's
// `raw_length`. Available even before the payload itself is fetched.
function getPayloadEntrySize(
  entry?: JournalEntryV2,
  field?: PayloadField,
): number | undefined {
  if (!entry) {
    return undefined;
  }
  return payloadComesFromCompletion(entry, field)
    ? entry.completionSize
    : entry.size;
}

function getInitialData<F extends PayloadField>(
  entry: JournalEntryV2,
  field: F,
): Pick<JournalEntryPayloads, F> | undefined {
  if (!entry.isLoaded) {
    return undefined;
  }

  switch (field) {
    case 'value':
    case 'failure':
      return {
        value: (entry as { value?: string }).value,
        failure: (
          entry as {
            error?: {
              message?: string;
              restateCode?: string;
              metadata?: Array<{ key: string; value: string }>;
            };
          }
        ).error
          ? {
              message: (entry as { error?: { message?: string } }).error
                ?.message,
              restate_code: (entry as { error?: { restateCode?: string } })
                .error?.restateCode,
              metadata: (
                entry as {
                  error?: { metadata?: Array<{ key: string; value: string }> };
                }
              ).error?.metadata,
            }
          : undefined,
      } as Pick<JournalEntryPayloads, F>;
    case 'parameters':
      return {
        parameters: (entry as { parameters?: string }).parameters,
        headers: (entry as { headers?: { key: string; value: string }[] })
          .headers,
      } as Pick<JournalEntryPayloads, F>;
    case 'headers':
      return {
        parameters: (entry as { parameters?: string }).parameters,
        headers: (entry as { headers?: { key: string; value: string }[] })
          .headers,
      } as Pick<JournalEntryPayloads, F>;
    case 'keys':
      return { keys: (entry as { keys?: string[] }).keys } as Pick<
        JournalEntryPayloads,
        F
      >;
    default:
      return undefined;
  }
}

function useLazyPayload<F extends PayloadField>(
  invocationId: string | undefined,
  entry: JournalEntryV2 | undefined,
  field: F,
) {
  const entryIndex = getPayloadEntryIndex(entry, field);
  const size = getPayloadEntrySize(entry, field);
  const [shouldFetch, setShouldFetch] = useState(false);

  const shouldAutoFetch =
    !!entry?.error ||
    entry?.resultType === 'void' ||
    entry?.resultType === 'failure';

  const loadedData = useMemo(
    () =>
      entry?.isLoaded
        ? (getInitialData(entry, field) as JournalEntryPayloads | undefined)
        : undefined,
    [entry, field],
  );
  const {
    data: fetchedData,
    isPending: isFetchPending,
    error,
    isSuccess,
    refetch,
  } = useGetJournalEntryPayloads(invocationId ?? '', entryIndex ?? -1, {
    enabled:
      entryIndex !== undefined &&
      !!invocationId &&
      !entry?.isLoaded &&
      (shouldFetch || shouldAutoFetch),
    refetchOnMount: false,
    staleTime: Infinity,
  });

  const isLoaded = entry?.isLoaded || isSuccess;
  const data = entry?.isLoaded ? loadedData : fetchedData;
  const isPending = entry?.isLoaded ? false : isFetchPending;

  return {
    data: data?.[field] as JournalEntryPayloads[F] | undefined,
    rawData: data,
    failure: data?.failure,
    isPending,
    error,
    isLoaded,
    size,
    onOpen: () => {
      setShouldFetch(true);
      if (error) {
        refetch();
      }
    },
  };
}

type PayloadTab = 'parameters' | 'headers';

interface PayloadPopoverProps {
  title: string;
  triggerLabel: ReactNode;
  waterMark?: ReactNode;
  children: ReactNode;
  onOpenChange?: (isOpen: boolean) => void;
  isVoid?: boolean;
  /** Estimated payload size in bytes, shown on the trigger before loading. */
  size?: number;
  tabs?: {
    items: PayloadTab[];
    active: PayloadTab;
    onChange: (tab: PayloadTab) => void;
  };
  contentClassName?: string;
  portalId: string;
}

function PayloadSizeBadge({
  size,
  className,
}: {
  size?: number;
  className?: string;
}) {
  if (typeof size !== 'number') {
    return null;
  }

  return (
    <span className={cx('ml-1.5 tabular-nums', className)}>
      (~{formatBytes(size)})
    </span>
  );
}

const PayloadContext = createContext<PayloadPopoverProps | null>(null);

function PayloadDetails() {
  const props = use(PayloadContext);
  if (!props) return null;
  const {
    title,
    waterMark,
    children,
    isVoid = false,
    size,
    tabs,
    contentClassName,
    portalId,
  } = props;
  const { content } = styles({ isVoid });
  return (
    <DropdownSection
      className={content({ className: contentClassName })}
      title={
        <div className="flex min-h-5.5 items-center text-0.5xs">
          {tabs ? (
            <SegmentedControl
              label={title}
              value={tabs.active}
              options={tabs.items.map((tab) => ({
                value: tab,
                label: tab.charAt(0).toUpperCase() + tab.slice(1),
              }))}
              onChange={tabs.onChange}
            />
          ) : (
            <span className="inline-block pl-2">{title}</span>
          )}
          {!isVoid && (
            <PayloadSizeBadge
              size={size}
              className="text-2xs font-medium text-muted"
            />
          )}
          <div className="ml-auto">{waterMark}</div>
          <Portal className="ml-2" id={portalId} />
        </div>
      }
    >
      {children}
    </DropdownSection>
  );
}

function PayloadPopover(props: PayloadPopoverProps) {
  const { detail, isFit = false } = useJournalEntriesContext();
  const { title, triggerLabel, isVoid = false, size, onOpenChange } = props;
  const hoverPin = useHoverPinPopover(onOpenChange);
  return (
    <PayloadContext value={props}>
      <PayloadTrigger
        {...hoverPin}
        isFit={isFit}
        title={title}
        triggerLabel={triggerLabel}
        isVoid={isVoid}
        size={detail.size ? size : undefined}
        isHoverDisabled={
          isVoid || (typeof size === 'number' && size > HOVER_MAX_PAYLOAD_BYTES)
        }
        onOpenChange={isFit ? hoverPin.onOpenChange : onOpenChange}
      />
    </PayloadContext>
  );
}

interface PayloadTriggerProps extends Omit<
  ReturnType<typeof useHoverPinPopover>,
  'onOpenChange'
> {
  onOpenChange?: (open: boolean) => void;
  isFit: boolean;
  title: string;
  triggerLabel: ReactNode;
  isVoid: boolean;
  size?: number;
  isHoverDisabled: boolean;
}

const PayloadTrigger = memo(function PayloadTrigger({
  isFit,
  title,
  triggerLabel,
  isVoid,
  size,
  isHoverDisabled,
  onOpenChange,
  triggerRef,
  onPress,
  onPressStart,
  isPinned,
  isOpen,
}: PayloadTriggerProps) {
  const {
    base,
    value,
    trigger,
    triggerLabel: triggerLabelStyle,
  } = styles({ isVoid });
  const sizeBadge = !isVoid && size !== undefined && (
    <PayloadSizeBadge
      size={size}
      className="text-3xs font-normal text-subtle"
    />
  );
  return (
    <div className={base()}>
      <span
        className={value()}
        onPointerDownCapture={(event) => {
          if (isFit) onPressStart(event);
          preloadEditor();
        }}
        onFocus={preloadEditor}
        onKeyDownCapture={isFit ? onPressStart : undefined}
      >
        <Popover {...(isFit ? { isOpen, onOpenChange } : { onOpenChange })}>
          {isFit ? (
            <PopoverHoverTrigger
              openDelay={HOVER_OPEN_DELAY_MS}
              closeDelay={HOVER_CLOSE_DELAY_MS}
              handoffDelay={HOVER_HANDOFF_DELAY_MS}
              isPinned={isPinned}
              isHoverDisabled={isHoverDisabled}
            >
              {isVoid ? (
                <Button
                  ref={triggerRef}
                  className={trigger({ className: 'shrink-0' })}
                  variant="secondary"
                  onClick={onPress}
                >
                  <span className={triggerLabelStyle()}>
                    {triggerLabel}
                    <span className="inline-block w-3" />
                  </span>
                </Button>
              ) : (
                <Button
                  ref={triggerRef}
                  className={fitTriggerStyles()}
                  variant="secondary"
                  onClick={onPress}
                  aria-label={title}
                >
                  <span className="font-mono leading-5">{'{…}'}</span>
                  {sizeBadge}
                </Button>
              )}
            </PopoverHoverTrigger>
          ) : (
            <PopoverTrigger>
              <Button className={trigger()} variant="secondary">
                {!isVoid && (
                  <Icon name={IconName.Eye} size="xs" className="mx-1.5" />
                )}
                <span className={triggerLabelStyle()}>
                  {triggerLabel}
                  {sizeBadge}
                  <span className="inline-block w-3" />
                </span>
              </Button>
            </PopoverTrigger>
          )}
          <JournalPopoverContent
            className="[&_header]:px-0 [&_header]:pt-1"
            isNonModal={isFit}
            {...(isFit && { autoFocus: isPinned })}
          >
            <PayloadDetails />{' '}
          </JournalPopoverContent>
        </Popover>
      </span>
    </div>
  );
});

function PayloadContent({
  isPending,
  error,
  children,
}: {
  isPending: boolean;
  error: Error | null;
  children: ReactNode;
}) {
  return (
    <>
      {isPending && (
        <div className="flex items-center gap-1.5 py-2.5 pr-4 text-sm text-muted">
          <Spinner size="md" />
          Loading…
        </div>
      )}
      {error && <ErrorBanner error={error} className="-ml-4" />}
      {children}
    </>
  );
}

interface LazyPayloadProps {
  invocationId?: string;
  entry?: JournalEntryV2;
  title?: string;
  isBase64?: boolean;
  hideWhenEntryIsPending?: boolean;
}

function LazyValue({
  invocationId,
  entry,
  title = 'Result',
  isBase64,
  hideWhenEntryIsPending = false,
}: LazyPayloadProps) {
  const { EncodingWaterMark } = useRestateContext();
  const outputCodecOptions = useTargetInvocationCodecOptions('Output');
  const { hideOutput, isFit = false } = useJournalEntriesContext();
  const portalId = useId();
  const isHiddenPendingEntry = hideWhenEntryIsPending && entry?.isPending;
  const { data, failure, isPending, error, isLoaded, size, onOpen } =
    useLazyPayload(
      invocationId,
      isHiddenPendingEntry ? undefined : entry,
      'value',
    );

  if (
    !entry ||
    !invocationId ||
    hideOutput ||
    isHiddenPendingEntry ||
    (entry.attemptKey && !data && !failure?.message)
  ) {
    return null;
  }

  if (failure?.message) {
    return (
      <Failure
        message={failure.message}
        restate_code={failure.restate_code}
        metadata={failure.metadata}
        isRetrying={entry.isRetrying}
        className={getFailureClassName(isFit, failure.message)}
      />
    );
  }

  const isVoid =
    isLoaded &&
    !data &&
    !failure &&
    (entry.resultType === 'void' || entry.resultType === 'success');

  return (
    <PayloadPopover
      title={title}
      triggerLabel={isVoid ? 'void' : title}
      isVoid={isVoid}
      size={size}
      portalId={portalId}
      waterMark={
        EncodingWaterMark && isBase64 && data ? (
          <EncodingWaterMark value={data} />
        ) : undefined
      }
      onOpenChange={(isOpen) => isOpen && onOpen()}
    >
      <PayloadContent isPending={isPending} error={error}>
        {data ? (
          <StaticCodecOptionsProvider options={outputCodecOptions}>
            <Value
              value={data}
              className="font-mono text-xs"
              isBase64={isBase64}
              showCopyButton
              portalId={portalId}
              renderWhenReady={isFit}
            />
          </StaticCodecOptionsProvider>
        ) : (
          isVoid && (
            <div className="py-2 text-xs text-muted">
              No value returned (void)
            </div>
          )
        )}
      </PayloadContent>
    </PayloadPopover>
  );
}

function LazyInput({
  invocationId,
  entry,
  title = 'Input',
  isBase64,
}: LazyPayloadProps) {
  const { EncodingWaterMark } = useRestateContext();
  const inputCodecOptions = useTargetInvocationCodecOptions('Input');
  const [activeTab, setActiveTab] = useState<PayloadTab>('parameters');
  const isFit = useIsFit();
  const portalId = useId();

  const { rawData, isPending, error, isLoaded, size, onOpen } = useLazyPayload(
    invocationId,
    entry,
    'parameters',
  );

  const parametersData = rawData?.parameters;
  const headersData = rawData?.headers;

  if (!entry || !invocationId || (entry.attemptKey && !parametersData)) {
    return null;
  }

  return (
    <PayloadPopover
      title={title}
      triggerLabel={title}
      size={size}
      portalId={portalId}
      waterMark={
        EncodingWaterMark &&
        isBase64 &&
        parametersData &&
        activeTab === 'parameters' ? (
          <EncodingWaterMark value={parametersData} />
        ) : undefined
      }
      onOpenChange={(isOpen) => isOpen && onOpen()}
      tabs={{
        items: ['parameters', 'headers'],
        active: activeTab,
        onChange: setActiveTab,
      }}
      contentClassName={
        activeTab === 'headers'
          ? 'pl-0 bg-transparent border-none shadow-none'
          : undefined
      }
    >
      <PayloadContent isPending={isPending} error={error}>
        {activeTab === 'parameters' ? (
          parametersData ? (
            <StaticCodecOptionsProvider options={inputCodecOptions}>
              <Value
                value={parametersData}
                className="font-mono text-xs"
                isBase64={isBase64}
                showCopyButton
                portalId={portalId}
                renderWhenReady={isFit}
              />
            </StaticCodecOptionsProvider>
          ) : (
            isLoaded && (
              <div className="py-2 text-xs text-muted">No parameters</div>
            )
          )
        ) : headersData && headersData.length > 0 ? (
          <Headers headers={headersData} showCopyButton portalId={portalId} />
        ) : (
          isLoaded && (
            <div className="rounded-xl border bg-surface px-4 py-2 text-xs text-muted shadow-xs">
              No headers
            </div>
          )
        )}
      </PayloadContent>
    </PayloadPopover>
  );
}

function LazyKeys({
  invocationId,
  entry,
  title = 'Keys',
}: Omit<LazyPayloadProps, 'isBase64'>) {
  const { data, isPending, error, isLoaded, size, onOpen } = useLazyPayload(
    invocationId,
    entry,
    'keys',
  );
  const isFit = useIsFit();
  const portalId = useId();

  if (!entry || !invocationId) {
    return null;
  }

  return (
    <PayloadPopover
      title={title}
      triggerLabel={title}
      size={size}
      portalId={portalId}
      onOpenChange={(isOpen) => isOpen && onOpen()}
    >
      <PayloadContent isPending={isPending} error={error}>
        {data && data.length > 0 ? (
          <Value
            value={JSON.stringify(data)}
            className="font-mono text-xs"
            showCopyButton
            portalId={portalId}
            renderWhenReady={isFit}
          />
        ) : (
          isLoaded && <div className="py-2 text-xs text-muted">No keys</div>
        )}
      </PayloadContent>
    </PayloadPopover>
  );
}

interface LazyFailureProps {
  invocationId?: string;
  entry?: JournalEntryV2;
  className?: string;
  isRetrying?: boolean;
  title?: string;
}

function LazyFailure({
  invocationId,
  entry,
  className,
  isRetrying,
  title,
}: LazyFailureProps) {
  const { failure, isPending } = useLazyPayload(invocationId, entry, 'failure');

  if (!entry || !invocationId) {
    return null;
  }

  if (entry.resultType !== 'failure') {
    return null;
  }

  if (isPending) {
    return (
      <div className={className}>
        <Spinner size="xs" />
      </div>
    );
  }

  const errorData = entry.isLoaded
    ? entry.error
    : failure
      ? {
          message: failure.message,
          restateCode: failure.restate_code,
          metadata: failure.metadata,
        }
      : undefined;

  if (!errorData) {
    return <span className={className}>Failed</span>;
  }

  return (
    <Failure
      restate_code={errorData.restateCode}
      message={errorData.message ?? 'Failed'}
      metadata={errorData.metadata}
      className={className}
      isRetrying={isRetrying}
      title={title}
    />
  );
}

export const LazyJournalEntryPayload = {
  Value: LazyValue,
  Input: LazyInput,
  Keys: LazyKeys,
  Failure: LazyFailure,
};
