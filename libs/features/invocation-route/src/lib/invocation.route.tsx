import {
  useGetInvocationJournalWithInvocationV2,
  useInvocationAttemptEvents,
  useServiceDetails,
} from '@restate/data-access-admin-api-hooks';
import { ErrorBanner } from '@restate/ui-error';
import { useParams, useSearchParams } from 'react-router';
import {
  EXPAND_INVOCATIONS_PARAM,
  FOCUS_INVOCATION_PARAM,
  getRestateError,
  InvocationStatusHeader,
  Status,
  useFailureRelatedCommandIndex,
  LastErrorKindNote,
  getInvocationCodeErrorKind,
} from '@restate/features-invocation-ui';
import { InvocationDeploymentCard } from './InvocationDeploymentCard';
import { InvocationChainCard } from './InvocationChainCard';
import { InvocationDetailsCard } from './InvocationDetailsCard';
import { InvocationFlowControlCard } from './InvocationFlowControlCard';
import { Link } from '@restate/ui-link';
import { Icon, IconName } from '@restate/ui-icons';
import { Section } from '@restate/ui-section';
import { Actions } from './actions';
import { JournalV2 } from './JournalV2';
import { LAST_FAILURE_HASH } from './journalLineLinks';
import { findOwnPauseOrRetry } from './problemRows';
import { useRestateContext } from '@restate/features-restate-context';
import { ServiceTarget } from '@restate/features-service-target';
import { tv } from '@restate/util-styles';
import { Copy } from '@restate/ui-copy';
import { useEffect, useMemo, useRef } from 'react';
import { Breadcrumbs } from '@restate/ui-breadcrumbs';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
} from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import {
  Invocation,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import {
  ERROR_CODES,
  RestateError,
  UI_ERROR_CODES,
} from '@restate/util-errors';
import { useInvocationsRecent } from '@restate/util-sidebar-nav';
import { SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { CardGrid } from '@restate/ui-card';
import { Skeleton, Spinner } from '@restate/ui-loading';
import { buildAttemptRecord, hasAttemptRecord } from './attempts/attemptRecord';
import { AttemptRecordView } from './attempts/AttemptRecordView';
import { HoverTooltip } from '@restate/ui-tooltip';

const INVOCATION_VIEW_PARAM = 'view';
const ATTEMPT_POLL_INTERVAL = 2000;

const lastFailureContainer = tv({
  base: 'z-20 min-w-0 origin-bottom-right rounded-2xl p-0',
});
const lastFailureContent = tv({
  // Minimal: a light flat tint with a soft hairline border and just a whisper
  // of shadow — deliberately quieter and flatter than the glossy header so it
  // reads as a calm callout rather than a second hero card.
  base: 'flex-auto rounded-2xl border shadow-xs',
  variants: {
    isFailed: {
      true: 'border-danger bg-danger-subtle',
      false: 'border-warning bg-warning-subtle',
    },
  },
});
// Downward "tail" where the stem meets the callout's bottom-center: a rotated
// square whose top half tucks behind the banner (z below the Section), leaving
// a bordered triangle pointing at the stem so the banner reads as a marker.
const lastFailureNotch = tv({
  base: 'pointer-events-none absolute bottom-0 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rotate-45 border-r border-b',
  variants: {
    isFailed: {
      true: 'border-danger bg-danger-subtle',
      false: 'border-warning bg-warning-subtle',
    },
  },
});

function Component() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { setRecent } = useInvocationsRecent();

  useEffect(() => {
    if (id) {
      setRecent({ type: 'invocation', value: id });
    }
  }, [id, setRecent]);

  const {
    data: journalAndInvocationData,
    isPending,
    error,
    dataUpdatedAt,
    refetch: refetchInvocation,
  } = useGetInvocationJournalWithInvocationV2(String(id), {
    refetchOnMount: true,
    staleTime: 0,
    enabled: Boolean(id),
  });

  const isInvocationCompleted = Boolean(journalAndInvocationData?.completed_at);
  const targetService = journalAndInvocationData?.target_service_name;
  const targetHandler = journalAndInvocationData?.target_handler_name;
  const serviceDetails = useServiceDetails(String(targetService), {
    enabled: Boolean(targetService),
  });
  const isExplicitRecovery =
    serviceDetails.data?.handlers.find(({ name }) => name === targetHandler)
      ?.protocol_family === 'ExplicitRecovery';
  const isFamilyPending = Boolean(targetService) && serviceDetails.isPending;
  const shouldPollAttempts = isExplicitRecovery && !isInvocationCompleted;
  const attemptEvents = useInvocationAttemptEvents(String(id), {
    enabled: Boolean(id) && isExplicitRecovery,
    refetchInterval: shouldPollAttempts ? ATTEMPT_POLL_INTERVAL : false,
  });
  useEffect(() => {
    if (shouldPollAttempts && attemptEvents.dataUpdatedAt) {
      void refetchInvocation();
    }
  }, [shouldPollAttempts, attemptEvents.dataUpdatedAt, refetchInvocation]);
  const isAttemptViewPending =
    isFamilyPending ||
    (isExplicitRecovery && attemptEvents.isPending && !attemptEvents.isError);
  const hasAttempts = hasAttemptRecord(attemptEvents.data);
  const attemptRecord = useMemo(
    () =>
      hasAttempts && attemptEvents.data
        ? buildAttemptRecord(attemptEvents.data, {
            now: attemptEvents.dataUpdatedAt,
            createdAt: journalAndInvocationData?.created_at,
            completedAt: journalAndInvocationData?.completed_at,
            isCompleted: isInvocationCompleted,
          })
        : undefined,
    [
      hasAttempts,
      attemptEvents.data,
      attemptEvents.dataUpdatedAt,
      journalAndInvocationData?.created_at,
      journalAndInvocationData?.completed_at,
      isInvocationCompleted,
    ],
  );
  const requestedView = searchParams.get(INVOCATION_VIEW_PARAM);
  const selectedView = isExplicitRecovery
    ? requestedView === 'waterfall'
      ? 'waterfall'
      : 'attempts'
    : attemptRecord
      ? requestedView === 'waterfall' || requestedView === 'journal'
        ? requestedView
        : 'attempts'
      : 'journal';

  const { baseUrl } = useRestateContext();
  const showFlowControl = Boolean(journalAndInvocationData?.vqueue);

  const isPaused = journalAndInvocationData?.status === 'paused';
  const { commandIndex: relatedCommandIndex, pausedError: pausedErrorData } =
    useFailureRelatedCommandIndex(journalAndInvocationData, {
      refetchOnMount: true,
      staleTime: 0,
    });
  const pausedError =
    isPaused && pausedErrorData?.message
      ? new RestateError(
          pausedErrorData.message,
          pausedErrorData.relatedRestateErrorCode,
          true,
          pausedErrorData.stack,
        )
      : undefined;

  const currentQueryParams = useMemo(
    () => Array.from(searchParams.keys()),
    [searchParams],
  );
  const relatedCommand = useMemo(
    () =>
      typeof relatedCommandIndex === 'number'
        ? journalAndInvocationData?.journal?.entries?.find(
            (entry) =>
              entry.category === 'command' &&
              entry.commandIndex === relatedCommandIndex,
          )
        : undefined,
    [journalAndInvocationData, relatedCommandIndex],
  );
  const hasRelatedCommandRow = Boolean(
    relatedCommand && relatedCommand.type !== 'Input',
  );
  const isHeldUp =
    isPaused || journalAndInvocationData?.status === 'backing-off';
  const codeErrorKind = journalAndInvocationData
    ? getInvocationCodeErrorKind(journalAndInvocationData)
    : undefined;
  const hasOwnFailureRow = useMemo(
    () =>
      isHeldUp &&
      Boolean(
        findOwnPauseOrRetry(
          journalAndInvocationData?.journal?.entries,
          relatedCommandIndex,
        ),
      ),
    [isHeldUp, journalAndInvocationData, relatedCommandIndex],
  );
  const failureLineHash = isExplicitRecovery
    ? undefined
    : hasRelatedCommandRow
      ? `#command-${relatedCommandIndex}`
      : hasOwnFailureRow
        ? LAST_FAILURE_HASH
        : undefined;

  const lastError = getRestateError(journalAndInvocationData) ?? pausedError;
  const shouldShowFailure =
    Boolean(lastError) &&
    !['killed', 'cancelled'].includes(String(journalAndInvocationData?.status));

  const isFailed = !!journalAndInvocationData?.completion_failure;

  const { OnboardingGuide } = useRestateContext();
  // `?restore=1` is the invocations route's opt-in marker for restoring the
  // last filter/sort/column state from lastQuery — done via URL flag rather
  // than reading lastQuery here so navigation always uses the freshest
  // saved state. We keep any non-persistent detail-page params (panel,
  // etc.) so the back-nav preserves them; filter_*/sort_*/column come
  // from lastQuery and would conflict if forwarded.
  const invocationsBackHref = useMemo(() => {
    const out = new URLSearchParams();
    searchParams.forEach((value, key) => {
      if (
        key.startsWith('filter_') ||
        key.startsWith('sort_') ||
        key === 'column' ||
        key === EXPAND_INVOCATIONS_PARAM ||
        key === FOCUS_INVOCATION_PARAM
      ) {
        return;
      }
      out.append(key, value);
    });
    out.set('restore', '1');
    return `${baseUrl}/invocations?${out.toString()}`;
  }, [baseUrl, searchParams]);

  const hasUnavailableError = Boolean(error) && !journalAndInvocationData;
  if (hasUnavailableError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col pt-4">
        <Breadcrumbs className="mt-8 px-5 md:mt-0" />
        <InvocationUnavailable
          id={id}
          error={error as Error}
          backHref={invocationsBackHref}
        />
      </div>
    );
  }

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
      <div className="flex min-h-0 flex-1 flex-col pt-4 [--cp-toolbar-top:5rem] [--cp-toolbar-tuck:5rem] max-md:[--cp-toolbar-top:calc(0.75rem+var(--header-height,3.5rem)+0.5rem)] max-md:[--cp-toolbar-tuck:var(--cp-toolbar-top)]">
        {/* Sticky floating header: target + status stay visible while the
            page scrolls. Status-tinted gradient telegraphs invocation state
            without coloring the whole card. The breadcrumb trail docks onto
            it as a flat ledge tucked under the bar's top edge. */}
        <InvocationStatusHeader
          invocation={journalAndInvocationData}
          icon={IconName.Invocation}
          iconLabel="Invocation"
          trail={<Breadcrumbs variant="flat" />}
        >
          {journalAndInvocationData?.target && (
            <ServiceTarget
              scope={journalAndInvocationData.scope}
              service={journalAndInvocationData.target_service_name}
              serviceKey={journalAndInvocationData.target_service_key}
              handler={journalAndInvocationData.target_handler_name}
              serviceType={journalAndInvocationData.target_service_ty}
              variant="header"
              className="min-w-0 flex-[0_1_auto]"
            />
          )}
          {journalAndInvocationData && (
            <div className="shrink-0 pr-2 *:origin-[center_left] *:scale-[1.15]">
              <Status
                invocation={journalAndInvocationData}
                className=""
                mini="md"
                timeline={false}
              />
            </div>
          )}
          <div className="ml-auto shrink-0">
            <Actions
              invocation={journalAndInvocationData}
              mini={false}
              className="rounded-l-lg text-[0.9375rem]"
              splitClassName="rounded-r-lg"
            />
          </div>
        </InvocationStatusHeader>
        <CardGrid
          columns={showFlowControl ? 3 : 2}
          distribution={showFlowControl ? '5-4-2' : 'equal'}
          className="relative z-40 mx-5 mt-3 empty:hidden"
        >
          {isPending ? (
            <>
              <Skeleton shape="card" className="block min-h-28 w-full" />
              <Skeleton shape="card" className="block min-h-28 w-full" />
            </>
          ) : (
            <>
              {showFlowControl && journalAndInvocationData && (
                <InvocationFlowControlCard
                  invocation={journalAndInvocationData}
                  data={journalAndInvocationData.vqueueSnapshot}
                  journalEntries={journalAndInvocationData.journal?.entries}
                />
              )}
              <InvocationDetailsCard
                invocation={journalAndInvocationData}
                vqueueSnapshot={journalAndInvocationData?.vqueueSnapshot}
              />
              <InvocationDeploymentCard invocation={journalAndInvocationData} />
            </>
          )}
        </CardGrid>
        <InvocationChainCard
          invocation={journalAndInvocationData}
          className="relative z-30 mx-5 mt-2"
        />
        <div
          className="relative z-10 flex flex-col gap-4 px-5"
          data-failure-anchor-root
        >
          {shouldShowFailure && !error && (
            // No timeline below `md` (the journal panel/divider are
            // display:none there) → nothing to anchor to, so hide the whole
            // block. A CSS media query, not :has(), because the divider stays
            // in the DOM below `md` (just display:none) so :has() always
            // matches. md:contents keeps the children as flex items at md+.
            <div className="contents">
              <Anchor
                invocation={journalAndInvocationData}
                hasLastFailure={Boolean(lastError)}
              />

              {/* Page-centered (mx-auto, content-width). The notch/stem slide
                  along the bottom edge to follow the journal divider; the
                  banner only nudges over (--failure-banner-shift) once the
                  notch nears an edge, so a wide error shifts rather than
                  shrinks. */}
              <div
                className="relative mx-auto w-fit max-w-full"
                style={{ left: 'var(--failure-banner-shift, 0px)' }}
              >
                <Section
                  id="last-failure-section"
                  className={lastFailureContainer({})}
                >
                  <ErrorBanner
                    error={lastError}
                    className={lastFailureContent({
                      isFailed: isFailed || Boolean(codeErrorKind),
                    })}
                    isTransient={!isFailed && !codeErrorKind}
                  >
                    {codeErrorKind && (
                      <LastErrorKindNote kind={codeErrorKind} />
                    )}
                  </ErrorBanner>
                </Section>
                <div
                  aria-hidden
                  className={lastFailureNotch({
                    isFailed: isFailed || Boolean(codeErrorKind),
                  })}
                  style={{
                    left: 'var(--failure-notch-x, 50%)',
                    display: 'var(--failure-notch-display, none)',
                  }}
                />
              </div>
              {failureLineHash && (
                <div
                  className="-translate-y-2 px-2"
                  style={{ marginLeft: 'var(--failure-anchor-x, 0px)' }}
                >
                  <Link
                    variant="icon"
                    className="inline-flex rounded-md px-2 text-xs"
                    preserveQueryParams={currentQueryParams}
                    href={failureLineHash}
                  >
                    {hasRelatedCommandRow
                      ? `Go to the related line (#${relatedCommandIndex})`
                      : 'Go to the related line'}
                    <Icon
                      name={IconName.ChevronDown}
                      size="md"
                      className="ml-1"
                    />
                  </Link>
                </div>
              )}
            </div>
          )}
          {error && journalAndInvocationData && <ErrorBanner error={error} />}
        </div>

        <ContentPanel
          className="-mt-[calc(var(--cp-toolbar-tuck,0px)-1.5rem)]"
          tabs={{
            items: [
              ...(attemptRecord
                ? [
                    {
                      id: 'attempts',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          Attempts
                          <span className="rounded-full bg-muted px-1.5 text-2xs text-tertiary tabular-nums">
                            {attemptRecord.attempts.length}
                          </span>
                        </span>
                      ),
                    },
                    { id: 'waterfall', label: 'Waterfall' },
                  ]
                : []),
              ...(isExplicitRecovery
                ? []
                : [
                    {
                      id: 'journal',
                      label: (
                        <span className="inline-flex items-center">
                          Journal
                          {OnboardingGuide && (
                            <OnboardingGuide stage="view-invocation" />
                          )}
                        </span>
                      ),
                    },
                  ]),
            ],
            defaultId:
              attemptRecord || isExplicitRecovery ? 'attempts' : 'journal',
            queryParam: INVOCATION_VIEW_PARAM,
          }}
        >
          <ContentPanelBody>
            {isAttemptViewPending ? (
              <div className="flex items-center gap-1.5 p-4 text-sm text-muted">
                <Spinner className="h-4 w-4" />
                Loading…
              </div>
            ) : isExplicitRecovery && !attemptRecord ? (
              <ContentPanelSection>
                <div className="p-4 text-sm text-muted">
                  No attempts yet: the handler has not started.
                </div>
              </ContentPanelSection>
            ) : attemptRecord && selectedView !== 'journal' ? (
              <AttemptRecordView
                key={String(id)}
                record={attemptRecord}
                view={selectedView}
                title={journalAndInvocationData?.target ?? String(id)}
                toolbarExtra={
                  <HoverTooltip content="Raw attempt events">
                    <Link
                      variant="icon"
                      aria-label="Raw attempt events"
                      href={`${baseUrl}/introspection?query=${encodeURIComponent(`SELECT appended_at, lsn, event_type, event_json FROM sys_journal_events WHERE id = '${id}' ORDER BY lsn`)}`}
                      target="_blank"
                    >
                      <Icon name={IconName.ScanSearch} className="h-4 w-4" />
                    </Link>
                  </HoverTooltip>
                }
              />
            ) : (
              <JournalV2 invocationId={String(id)} key={String(id)} />
            )}
          </ContentPanelBody>
        </ContentPanel>
      </div>
    </SnapshotTimeProvider>
  );
}
export const invocation = { Component };

function InvocationUnavailable({
  id,
  error,
  backHref,
}: {
  id?: string;
  error: Error;
  backHref: string;
}) {
  const code = error instanceof RestateError ? error.restate_code : undefined;
  const isNotFound = code === UI_ERROR_CODES.invocationNotFound;
  const entry = code ? ERROR_CODES[code] : undefined;
  const heading = entry?.summary ?? 'This invocation could not be loaded';
  const help = entry?.help;

  return (
    <EmptyState
      icon={isNotFound ? IconName.ScanSearch : IconName.TriangleAlert}
      intent={isNotFound ? 'neutral' : 'danger'}
      title={heading}
      description={help}
    >
      {id && (
        <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-default bg-surface py-1 pr-1 pl-2.5 font-mono text-xs text-tertiary shadow-xs">
          <Icon
            name={IconName.Invocation}
            size="sm"
            className="fill-accent-muted text-accent"
          />
          <span className="min-w-0 truncate">{id}</span>
          <Copy
            copyText={String(id)}
            className="shrink-0 rounded-md p-1 [&_svg]:h-3 [&_svg]:w-3"
          />
        </div>
      )}
      {!isNotFound && <ErrorBanner error={error} className="w-full" />}
      <Link
        href={backHref}
        variant="button"
        className="inline-flex items-center gap-1.5"
      >
        <Icon name={IconName.ArrowLeft} size="md" />
        Back to invocations
      </Link>
    </EmptyState>
  );
}

const anchorStyles = tv({
  base: '',
  slots: {
    line: 'invisible absolute top-0 right-0 left-1/2 z-10 border-l',
    anchor:
      'absolute bottom-0 left-0 z-10 h-2 w-2 -translate-x-1/2 rounded-full border-2 border-surface/60',
  },
  variants: {
    isFailed: {
      true: { line: 'border-danger', anchor: 'bg-danger-vivid' },
      false: { line: 'border-warning', anchor: 'bg-warning-vivid' },
    },
  },
});

function Anchor({
  invocation,
  hasLastFailure,
}: {
  invocation?: Invocation & { journal?: { entries?: JournalEntryV2[] } };
  hasLastFailure?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const { line, anchor } = anchorStyles({
    isFailed: Boolean(invocation?.completion_failure),
  });

  useEffect(() => {
    const element = ref.current;
    const root =
      element?.closest<HTMLElement>('[data-failure-anchor-root]') ?? null;
    // The notch protrudes ~half its rotated diagonal below the callout; start
    // the stem there so it continues cleanly from the notch tip to the row.
    const NOTCH_PX = 7;
    const bottomElement = () =>
      document.querySelector('[data-last-failure-position]') ??
      document.querySelector('[data-last-failure=true]') ??
      document.querySelector('[data-last-failure-fallback]');
    const topElement = () => document.querySelector('#last-failure-section');
    const dividerElement = () => document.querySelector('[data-separator]');
    const updateStyles = () => {
      const bottomRect = bottomElement()?.getBoundingClientRect();
      const topRect = topElement()?.getBoundingClientRect();
      const wrapperRect = element?.parentElement?.getBoundingClientRect();
      const dividerRect = dividerElement()?.getBoundingClientRect();
      // The block only mounts when the timeline is shown (shouldShowFailure
      // gates on showTimeline), so here we just wait for the (lazy) divider to
      // mount, then anchor to it. Until it's measurable the line stays
      // `invisible` and the notch `display:none` (their defaults).
      if (
        element &&
        bottomRect &&
        topRect &&
        wrapperRect &&
        dividerRect &&
        dividerRect.width > 0
      ) {
        // Vertical: the stem runs from just below the callout's notch down to
        // the failing row.
        const rowCenter = bottomRect.top + bottomRect.height / 2;
        const top = topRect.bottom - wrapperRect.top + NOTCH_PX;
        const height = rowCenter - topRect.bottom - NOTCH_PX;
        element.style.visibility = 'visible';
        element.style.top = `${top}px`;
        element.style.height = height > 0 ? `${height}px` : '0px';

        // Horizontal: the stem sits on the divider. The banner stays
        // page-centered and the notch/stem slide along its bottom edge; we
        // only nudge the banner over (--failure-banner-shift) once the notch
        // comes within `off` of an edge, so a wide error shifts rather than
        // shrinks. We also publish the stem's x (--failure-anchor-x, for the
        // "go to related line" link) and the notch's x (--failure-notch-x).
        const x = dividerRect.left + dividerRect.width / 2 - wrapperRect.left;
        element.style.left = `${x}px`;
        root?.style.setProperty('--failure-anchor-x', `${x}px`);
        const halfW = topRect.width / 2;
        const off = Math.min(24, halfW);
        const dx = x - wrapperRect.width / 2;
        const slack = halfW - off;
        const shift = dx > slack ? dx - slack : dx < -slack ? dx + slack : 0;
        root?.style.setProperty('--failure-banner-shift', `${shift}px`);
        root?.style.setProperty('--failure-notch-x', `${dx + halfW - shift}px`);
        root?.style.setProperty('--failure-notch-display', 'block');
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        updateStyles();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('resize', updateStyles);
    updateStyles();

    const resizeObserver = new ResizeObserver(updateStyles);
    const observePanels = () => {
      document
        .querySelectorAll('[data-panel]')
        .forEach((panel) => resizeObserver.observe(panel));
    };
    observePanels();

    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        observePanels();
        updateStyles();
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', updateStyles);
      resizeObserver.disconnect();
      observer.disconnect();
      cancelAnimationFrame(frame);
      root?.style.removeProperty('--failure-anchor-x');
      root?.style.removeProperty('--failure-banner-shift');
      root?.style.removeProperty('--failure-notch-x');
      root?.style.removeProperty('--failure-notch-display');
    };
  }, [hasLastFailure]);

  return (
    <div className="pointer-events-none relative z-40 w-full translate-y-4">
      <div ref={ref} className={line()}>
        <div className={anchor()} />
      </div>
    </div>
  );
}
