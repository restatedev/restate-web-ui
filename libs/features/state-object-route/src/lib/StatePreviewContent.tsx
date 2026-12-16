import {
  type RestateCodecOptions,
  StaticCodecOptionsProvider,
} from '@restate/features-codec';
import { DecodedValue } from '@restate/features-invocation-route';
import { Skeleton } from '@restate/ui-loading';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { useMemo } from 'react';
import type { StateEntry } from './types';
import type { StatePreviewResult } from './useStatePreviews';

const styles = tv({
  slots: {
    tooltip: 'min-w-0',
    root: 'block w-full truncate font-mono text-xs',
    pair: 'mr-3',
    name: 'mr-1.5 text-subtle',
    value: 'inline text-tertiary',
    size: 'font-sans text-muted',
    more: 'text-subtle',
    loading: 'block h-4 w-40 max-w-full',
  },
});

function StateEntryValue({
  service,
  serviceKey,
  entry,
}: {
  service: string;
  serviceKey: string;
  entry: StateEntry;
}) {
  const s = styles();
  const codecOptions = useMemo<RestateCodecOptions>(
    () => ({
      service: { value: { name: service } },
      key: serviceKey,
      command: { type: 'GetState', name: entry.name },
    }),
    [entry.name, service, serviceKey],
  );
  if (entry.value === undefined) {
    return <span className={s.size()}>{formatBytes(entry.size)}</span>;
  }
  return (
    <StaticCodecOptionsProvider options={codecOptions}>
      <DecodedValue value={entry.value} isBase64 className={s.value()} />
    </StaticCodecOptionsProvider>
  );
}

export interface StatePreviewContentProps {
  state?: StatePreviewResult;
}

export function StatePreviewContent({ state }: StatePreviewContentProps) {
  const s = styles();
  if (!state || state.status === 'loading') {
    return <Skeleton shape="block" className={s.loading()} />;
  }
  if (state.status !== 'loaded') {
    return (
      <span className={s.more()}>
        {state.status === 'empty'
          ? '—'
          : state.status === 'error'
            ? 'Couldn’t load'
            : 'Expand to load'}
      </span>
    );
  }
  const { service, key, entries, numKeys, size } = state.preview;
  const hidden = numKeys - entries.length;
  return (
    <HoverTooltip
      className={s.tooltip()}
      content={`${formatNumber(numKeys)} ${numKeys === 1 ? 'key' : 'keys'}, ${formatBytes(size)}`}
    >
      <span className={s.root()}>
        {entries.map((entry) => (
          <span key={entry.name} className={s.pair()}>
            <span className={s.name()}>{entry.name}</span>
            <StateEntryValue service={service} serviceKey={key} entry={entry} />
          </span>
        ))}
        {hidden > 0 && (
          <span className={s.more()}>+{formatNumber(hidden)}</span>
        )}
      </span>
    </HoverTooltip>
  );
}
