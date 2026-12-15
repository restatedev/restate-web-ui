import {
  isSessionObjectService,
  useGetInvocationJournalWithInvocationV2,
  useListServices,
} from '@restate/data-access-admin-api-hooks';
import { ErrorBanner } from '@restate/ui-error';
import { useParams, useSearchParams } from 'react-router';
import {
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
import {
  ServiceTarget,
  type ServiceTargetLinks,
} from '@restate/features-service-target';
import { serviceHref } from '@restate/util-panel';
import { tv } from '@restate/util-styles';
import { Copy } from '@restate/ui-copy';
import { useEffect, useMemo, useRef } from 'react';
import { Breadcrumbs, useBreadcrumbs } from '@restate/ui-breadcrumbs';
import { PRESERVED_QUERY_PARAMS } from '@restate/util-panel';
import { ContentPanel, ContentPanelBody } from '@restate/ui-content-panel';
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
import { Skeleton } from '@restate/ui-loading';
import { sessionObjectKeyHref } from '@restate/features-virtual-object-instance';

const lastFailureContainer = tv({
  base: 'z-20 min-w-0 origin-bottom-right rounded-2xl p-0',
});
const lastFailureContent = tv({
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
  } = useGetInvocationJournalWithInvocationV2(String(id), {
    refetchOnMount: true,
    staleTime: 0,
    enabled: Boolean(id),
  });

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
  const failureLineHash = hasRelatedCommandRow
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
  const { data: services } = useListServices();
  const isSessionObject =
    isSessionObjectService(
      services.get(String(journalAndInvocationData?.target_service_name)),
    ) ||
    Boolean(
      journalAndInvocationData?.journal?.entries?.some(
        (entry) => entry.type === 'Attempt',
      ),
    );
  const sessionObjectLinks = useMemo<ServiceTargetLinks | undefined>(() => {
    const service = journalAndInvocationData?.target_service_name;
    const key = journalAndInvocationData?.target_service_key;
    const handler = journalAndInvocationData?.target_handler_name;
    if (!isSessionObject || !service || key === undefined) {
      return undefined;
    }
    const object = {
      href: sessionObjectKeyHref(baseUrl, service, key),
      ariaLabel: `Open Session Object ${service}/${key}`,
    };
    return {
      service: object,
      serviceKey: object,
      ...(handler
        ? { handler: { href: serviceHref(baseUrl, { service, handler }) } }
        : {}),
    };
  }, [
    baseUrl,
    isSessionObject,
    journalAndInvocationData?.target_handler_name,
    journalAndInvocationData?.target_service_key,
    journalAndInvocationData?.target_service_name,
  ]);

  if (error && !journalAndInvocationData) {
    return <InvocationUnavailable id={id} error={error} />;
  }

  return (
    <SnapshotTimeProvider lastSnapshot={dataUpdatedAt}>
      <div className="flex min-h-0 flex-1 flex-col [--cp-toolbar-top:var(--header-height,6.75rem)] [--cp-toolbar-tuck:var(--cp-toolbar-top)] [&_:focus]:scroll-mt-[var(--cp-toolbar-top)]">
        <h1 className="sr-only">Invocation {id}</h1>
        <InvocationStatusHeader
          actions={
            <Actions
              invocation={journalAndInvocationData}
              mini={false}
              className="rounded-l-lg text-sm"
              splitClassName="rounded-r-lg"
            />
          }
          invocation={journalAndInvocationData}
          trail={<Breadcrumbs />}
        >
          {journalAndInvocationData?.target && (
            <ServiceTarget
              scope={journalAndInvocationData.scope}
              service={journalAndInvocationData.target_service_name}
              serviceKey={journalAndInvocationData.target_service_key}
              handler={journalAndInvocationData.target_handler_name}
              serviceType={journalAndInvocationData.target_service_ty}
              isSessionObject={isSessionObject}
              variant="header"
              links={sessionObjectLinks}
              className="min-w-0 flex-[0_1_auto]"
            />
          )}
          {journalAndInvocationData && (
            <div className="shrink-0">
              <Status
                invocation={journalAndInvocationData}
                mini="md"
                timeline={false}
              />
            </div>
          )}
        </InvocationStatusHeader>
        <CardGrid
          columns={showFlowControl ? 3 : 2}
          distribution={showFlowControl ? '5-4-2' : 'equal'}
          className="relative z-40 mx-5 mt-2 empty:hidden max-md:mx-4"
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
                isSessionObject={isSessionObject}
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
          variant="details"
          tabs={{
            items: [
              {
                id: 'journal',
                label: (
                  <span className="inline-flex items-center">
                    {isSessionObject ? 'Timeline' : 'Journal'}
                    {OnboardingGuide && (
                      <OnboardingGuide stage="view-invocation" />
                    )}
                  </span>
                ),
              },
            ],
            defaultId: 'journal',
          }}
        >
          <ContentPanelBody>
            <JournalV2 invocationId={String(id)} key={String(id)} />
          </ContentPanelBody>
        </ContentPanel>
      </div>
    </SnapshotTimeProvider>
  );
}
export const invocation = { Component };

function InvocationUnavailable({ id, error }: { id?: string; error: Error }) {
  const { baseUrl } = useRestateContext();
  const [origin] = useBreadcrumbs();
  const list = origin?.kind === 'list' ? origin : undefined;
  const fromAnotherList = list && list.resource !== 'invocations';
  const backHref =
    list && (fromAnotherList || list.href !== list.pathname)
      ? list.href
      : `${baseUrl}/invocations?restore=1`;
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
        preserveQueryParams={PRESERVED_QUERY_PARAMS}
        variant="button"
        className="inline-flex items-center gap-1.5"
      >
        <Icon name={IconName.ArrowLeft} size="md" />
        Back to {fromAnotherList ? list.label : 'invocations'}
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
