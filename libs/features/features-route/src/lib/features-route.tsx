import { useVersion } from '@restate/data-access-admin-api';
import { QUERY_ENGINE_HEADER } from '@restate/data-access-query';
import { useRestateContext } from '@restate/features-restate-context';
import {
  FEATURE_FLAGS,
  FEATURE_FLAG_METADATA,
  isQueryEngine,
  setFeatureFlag,
  setQueryEngine,
  useIsFeatureFlagEnabled,
  useQueryEngine,
  type FeatureFlag,
  type QueryEngine,
} from '@restate/util-feature-flag';
import { Switch } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import { PageTitle } from '@restate/ui-layout';
import { Heading } from '@restate/ui-heading';
import { SegmentedControl } from '@restate/ui-tabs';

function FeatureFlagRow({ flag }: { flag: FeatureFlag }) {
  const { title, description, serverFeature } = FEATURE_FLAG_METADATA[flag];
  const isEnabled = useIsFeatureFlagEnabled(flag);

  return (
    <div className="flex items-start gap-4 px-4 py-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-primary">{title}</span>
        </div>
        <p className="text-sm text-muted">{description}</p>
        <code className="mt-0.5 font-mono text-2xs text-subtle">
          {flag}
          {serverFeature && ` · requires server feature ${serverFeature}`}
        </code>
      </div>
      <Switch
        aria-label={title}
        isSelected={isEnabled}
        onChange={(value) => setFeatureFlag(flag, value)}
        className="mt-1 shrink-0"
      />
    </div>
  );
}

const QUERY_ENGINE_OPTIONS: {
  value: QueryEngine | 'default';
  label: string;
  hint?: string;
}[] = [
  { value: 'default', label: 'Server default' },
  { value: 'v1', label: 'V1' },
  {
    value: 'v2',
    label: 'V2',
    hint: 'Experimental. Some tables need V1, and queries over large rows can fail.',
  },
];

function QueryEngineRow() {
  const queryEngine = useQueryEngine();
  const { status } = useRestateContext();
  const { data } = useVersion({ enabled: status === 'HEALTHY' });
  const defaultEngine = data?.query_engine?.default_engine;
  const isUnsupported = Boolean(data) && !data?.query_engine;

  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-3.5">
      <div className="flex min-w-64 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium text-primary">Query engine</span>
        <p className="text-sm text-muted">
          {isUnsupported
            ? 'Needs Restate 1.8.2 or newer. This server runs every query on V1.'
            : "Run this UI's SQL queries on query engine V1 or the experimental V2."}
        </p>
        {isQueryEngine(defaultEngine) && (
          <p className="text-sm text-muted">
            Server default: {defaultEngine.toUpperCase()}
          </p>
        )}
        <code className="mt-0.5 font-mono text-2xs text-subtle">
          {QUERY_ENGINE_HEADER}
        </code>
      </div>
      {!isUnsupported && (
        <SegmentedControl
          label="Query engine"
          options={QUERY_ENGINE_OPTIONS}
          value={queryEngine ?? 'default'}
          onChange={(value) =>
            setQueryEngine(value === 'default' ? undefined : value)
          }
          className="mt-1 shrink-0"
        />
      )}
    </div>
  );
}

function Component() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col px-4 py-2 sm:px-6">
      <PageTitle name="Features" />
      <div className="mb-5 flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border bg-surface shadow-xs">
          <Icon name={IconName.Sparkles} size="lg" tone="muted" />
        </div>
        <div className="flex flex-col">
          <Heading level={1} size="xl">
            Restate UI Labs
          </Heading>
          <p className="text-sm text-muted">
            Turn UI experimental features on or off. Preferences are saved in
            this browser only.
          </p>
        </div>
      </div>
      <div className="divide-y divide-muted overflow-hidden rounded-2xl border bg-surface shadow-xs">
        {FEATURE_FLAGS.map((flag) => (
          <FeatureFlagRow key={flag} flag={flag} />
        ))}
        <QueryEngineRow />
      </div>
    </div>
  );
}

export const features = { Component };
