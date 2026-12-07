import { useEffect, useRef, useState } from 'react';
import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { MetricComparison } from '@restate/ui-metric-comparison';
import { ServiceTarget } from '@restate/features-service-target';
import { formatNumber, formatRoundedDuration } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useOverviewContext } from './OverviewContext';
import {
  getAttentionHref,
  getAttentionItems,
  getVisibleItems,
  KIND_SECTION,
  SECTIONS,
  type AttentionItem,
  type AttentionKind,
  type AttentionSection,
} from './needsAttention';

const SECTION_LABELS: Record<AttentionSection, string> = {
  blocking: 'Blocking other invocations',
  stuck: "Won't recover without you",
  failing: 'Failing more than usual',
  recovering: 'May recover on its own',
};

const SECTION_INTENTS: Record<AttentionSection, BadgeIntent> = {
  blocking: 'warning',
  stuck: 'warning',
  failing: 'danger',
  recovering: 'neutral',
};

const KIND_LABELS: Record<AttentionKind, string> = {
  blocking: 'waiting',
  waiting: 'waiting',
  paused: 'paused',
  'removed-deployment': 'on deleted deployment',
  failed: 'failed in 1h',
  retrying: 'backing off',
  'retrying-running': 'retrying while running',
  'running-long': 'running 15+ min',
};

const FALLBACK_CAUSES: Partial<Record<AttentionKind, string>> = {
  paused: 'Paused until someone resumes them',
  retrying: 'Waiting for the next attempt after a failure',
  'retrying-running': 'Running again after failed attempts',
  'running-long': 'Running without errors for over 15 min',
  failed: 'Failed in the last hour',
};

const rowStyles = tv({
  slots: {
    grid: 'grid min-w-0 grow grid-cols-1 items-center gap-x-3 gap-y-0.5 py-0.5 @min-[28rem]/attention:grid-cols-[minmax(0,1fr)_auto]',
    cause:
      'truncate pl-0.5 text-2xs text-subtle @min-[28rem]/attention:col-start-1 @min-[28rem]/attention:row-start-2',
    facts:
      'flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-0.5 @min-[28rem]/attention:contents',
    count:
      '@min-[28rem]/attention:col-start-2 @min-[28rem]/attention:row-start-1 @min-[28rem]/attention:justify-self-end',
    meta: 'text-2xs whitespace-nowrap text-subtle tabular-nums @min-[28rem]/attention:col-start-2 @min-[28rem]/attention:row-start-2 @min-[28rem]/attention:justify-self-end',
  },
});

const sectionStyles = tv({
  slots: {
    header: 'flex items-center gap-0.5 px-3 pt-2 pb-0.5',
    title: 'text-2xs font-medium text-muted',
    more: '-my-1',
  },
});

const NO_SECTIONS: ReadonlySet<AttentionSection> = new Set();

const UNAVAILABLE_LABELS: Record<string, string> = {
  running: 'running invocations',
  failures: 'failures in the last hour',
  deployments: 'deleted deployments',
  holders: 'lock holders',
  blocked: 'why invocations wait',
};

function formatPercent(rate: number) {
  const percent = rate * 100;
  return `${formatNumber(percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent))}%`;
}

function Cause({ item }: { item: AttentionItem }) {
  if (item.kind === 'removed-deployment') {
    return (
      <>
        {item.deployments && item.deployments > 1
          ? `Pinned to ${item.deployments} deleted deployments, such as `
          : 'Pinned to the deleted deployment '}
        <code className="font-mono">{item.deployment}</code>
      </>
    );
  }
  const { error } = item;
  if (error) {
    const showCode =
      error.code !== undefined &&
      error.code !== 500 &&
      !error.message.includes(String(error.code));
    return (
      <>
        {showCode && (
          <code className="mr-1.5 font-mono text-subtle">{error.code}</code>
        )}
        {error.message}
      </>
    );
  }
  return <>{item.reason ?? FALLBACK_CAUSES[item.kind] ?? ''}</>;
}

function Meta({ item, asOf }: { item: AttentionItem; asOf?: string }) {
  const styles = rowStyles();
  if (item.kind === 'failed' && item.failureRate !== undefined) {
    const ratio =
      item.usualFailureRate && item.usualFailureRate > 0
        ? Math.round(item.failureRate / item.usualFailureRate)
        : undefined;
    const usual =
      item.usualFailureRate !== undefined
        ? formatPercent(item.usualFailureRate)
        : undefined;
    return (
      <span className={styles.meta()}>
        <MetricComparison
          size="xs"
          decorative
          label="Failed invocations"
          value={formatPercent(item.failureRate)}
          qualifier="of invocations"
          ratio={ratio}
          average={usual}
        />
        {usual && <span className="sr-only">, usually {usual}</span>}
      </span>
    );
  }
  const asOfTime = asOf ? Date.parse(asOf) : NaN;
  const oldest =
    item.oldestAt && Number.isFinite(asOfTime)
      ? formatRoundedDuration(asOfTime - Date.parse(item.oldestAt))
      : undefined;
  const parts = [
    item.recent === undefined
      ? undefined
      : item.recent > 0
        ? `+${formatNumber(item.recent)} in 1h`
        : 'none new',
    oldest && `oldest ${oldest}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <span className={styles.meta()}>{parts.join(' · ')}</span>;
}

function AttentionRow({
  item,
  href,
  asOf,
}: {
  item: AttentionItem;
  href: string;
  asOf?: string;
}) {
  const styles = rowStyles();
  return (
    <CardLinkRow href={href}>
      <span className={styles.grid()}>
        <ServiceTarget
          service={item.service}
          handler={item.handler}
          showHandler={Boolean(item.handler)}
          links={false}
          className="max-w-full justify-self-start"
        />
        <span className={styles.cause()}>
          <Cause item={item} />
        </span>
        <span className={styles.facts()}>
          <span className={styles.count()}>
            <Badge intent={SECTION_INTENTS[KIND_SECTION[item.kind]]} size="xs">
              {`${formatNumber(item.count)} ${KIND_LABELS[item.kind]}`}
            </Badge>
          </span>
          <Meta item={item} asOf={asOf} />
        </span>
      </span>
    </CardLinkRow>
  );
}

export function NeedsAttentionCard({
  className,
  onExpandedChange,
}: {
  className?: string;
  onExpandedChange?: (isExpanded: boolean) => void;
}) {
  const {
    baseUrl,
    linkParams,
    attentionGroups,
    attentionAsOf,
    attentionUnavailable,
    waitingServices,
    waitingAsOf,
    isAttentionLoading,
    isAttentionError,
    attentionError,
    refetchAttention,
  } = useOverviewContext();
  const [expandedSections, setExpandedSections] = useState(NO_SECTIONS);
  const [revealed, setRevealed] = useState<{ index: number }>();
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (revealed) {
      listRef.current?.querySelectorAll('a')[revealed.index]?.focus();
    }
  }, [revealed]);
  const items = getAttentionItems(
    attentionGroups ?? [],
    waitingServices ?? [],
    waitingAsOf,
  );
  const collapsed = getVisibleItems(items, NO_SECTIONS);
  const visible = getVisibleItems(items, expandedSections);
  const hidden = items.length - visible.length;
  const isExpanded = visible.length > collapsed.length;
  const expand = (sections: AttentionSection[]) => {
    const next = new Set([...expandedSections, ...sections]);
    if (!isExpanded) onExpandedChange?.(true);
    setExpandedSections(next);
    return next;
  };
  const collapse = () => {
    onExpandedChange?.(false);
    setExpandedSections(NO_SECTIONS);
  };
  const styles = sectionStyles();
  const asOf = attentionAsOf ?? waitingAsOf;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );

  return (
    <Card className={className}>
      <CardHeader title="Needs attention" />
      {isAttentionError ? (
        <div className="p-2">
          <ErrorBanner error={attentionError} />
        </div>
      ) : isAttentionLoading ? (
        Array.from({ length: 3 }, (_, index) => (
          <CardRow key={index}>
            <Skeleton shape="text" className="h-3 w-full" />
          </CardRow>
        ))
      ) : (
        <>
          {unavailable.length > 0 && (
            <div className="p-2">
              <Callout intent="warning" title="Some checks could not run">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  Missing: {unavailable.join(', ')}.
                  <Button
                    variant="secondary"
                    onClick={() => refetchAttention()}
                  >
                    Retry
                  </Button>
                </span>
              </Callout>
            </div>
          )}
          {visible.length === 0 ? (
            unavailable.length === 0 && (
              <CardRow>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Icon name={IconName.CircleCheck} size="sm" tone="subtle" />
                  Nothing needs attention right now.
                </span>
              </CardRow>
            )
          ) : (
            <div
              ref={listRef}
              className="@container/attention flex flex-col py-1"
            >
              {SECTIONS.map((section) => {
                const isInSection = (item: AttentionItem) =>
                  KIND_SECTION[item.kind] === section;
                const rows = visible.filter(isInSection);
                if (rows.length === 0) return null;
                const more = items.filter(isInSection).length - rows.length;
                return (
                  <section key={section} className="flex flex-col">
                    <div className={styles.header()}>
                      <h4 className={styles.title()}>
                        {SECTION_LABELS[section]}
                      </h4>
                      {more > 0 && (
                        <Button
                          variant="ghost"
                          size="xs"
                          className={styles.more()}
                          onClick={() => {
                            const next = getVisibleItems(
                              items,
                              expand([section]),
                            );
                            setRevealed({
                              index: next.findIndex(
                                (item) => !visible.includes(item),
                              ),
                            });
                          }}
                        >
                          +{formatNumber(more)}
                          <span className="sr-only"> more</span>
                        </Button>
                      )}
                    </div>
                    {rows.map((item) => (
                      <AttentionRow
                        key={`${item.kind}\x00${item.service}\x00${item.handler ?? ''}`}
                        item={item}
                        asOf={asOf}
                        href={getAttentionHref(item, baseUrl, linkParams, asOf)}
                      />
                    ))}
                  </section>
                );
              })}
            </div>
          )}
          {(isExpanded || hidden > 0) && (
            <CardRow>
              <Button
                variant="ghost"
                onClick={() => (isExpanded ? collapse() : expand(SECTIONS))}
              >
                <Icon
                  name={isExpanded ? IconName.ChevronUp : IconName.ChevronDown}
                  size="xs"
                />
                {isExpanded ? 'Show less' : `Show ${formatNumber(hidden)} more`}
              </Button>
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
