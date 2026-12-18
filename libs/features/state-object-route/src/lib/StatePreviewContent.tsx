import {
  type RestateCodecOptions,
  useDecodeValues,
  useResolvedCodecOptions,
} from '@restate/features-codec';
import { DecodedText } from '@restate/features-invocation-route';
import { Skeleton } from '@restate/ui-loading';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatBytes, formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { Fragment, useMemo } from 'react';
import type { StatePreviewResult } from './useStatePreviews';

type LoadedStatePreview = Extract<StatePreviewResult, { status: 'loaded' }>;

const MAX_VALUE_LENGTH = 200;

const styles = tv({
  slots: {
    tooltip: 'min-w-0',
    root: 'block w-full truncate font-mono text-xs',
    name: 'mr-1.5 text-subtle',
    value: 'mr-3 text-tertiary',
    size: 'mr-3 font-sans text-muted',
    more: 'text-subtle',
    loading: 'block h-4 w-40 max-w-full',
  },
});

function useDecodedEntries({
  service,
  key,
  entries,
}: LoadedStatePreview['preview']) {
  const serviceCodecOptions = useResolvedCodecOptions(
    useMemo(() => ({ service: { value: { name: service } } }), [service]),
  );
  const encodedValues = useMemo(
    () =>
      entries.flatMap(({ name, value }) =>
        value === undefined
          ? []
          : [
              {
                name,
                value,
                codecOptions: {
                  ...serviceCodecOptions,
                  key,
                  command: { type: 'GetState', name },
                } satisfies RestateCodecOptions,
              },
            ],
      ),
    [entries, key, serviceCodecOptions],
  );
  const decodedValues = useDecodeValues(encodedValues);
  return new Map(
    encodedValues.map(({ name, value }, index) => {
      const decoded = decodedValues[index];
      return [
        name,
        {
          text: (decoded?.data ?? value).slice(0, MAX_VALUE_LENGTH),
          isDecoding: decoded?.isDecoding,
        },
      ];
    }),
  );
}

function LoadedStatePreview({ preview, isPartial }: LoadedStatePreview) {
  const s = styles();
  const decodedEntries = useDecodedEntries(preview);
  const { entries, numKeys, size } = preview;
  const hidden = numKeys - entries.length;
  const total = `${formatNumber(numKeys)} ${numKeys === 1 ? 'key' : 'keys'}, ${formatBytes(size)}`;
  return (
    <HoverTooltip
      className={s.tooltip()}
      content={isPartial ? `At least ${total}` : total}
    >
      <span className={s.root()}>
        {entries.map((entry) => {
          const decoded = decodedEntries.get(entry.name);
          return (
            <Fragment key={entry.name}>
              <span className={s.name()}>{entry.name}</span>
              {decoded ? (
                <DecodedText
                  className={s.value()}
                  isDecoding={decoded.isDecoding}
                >
                  {decoded.text}
                </DecodedText>
              ) : (
                <span className={s.size()}>{formatBytes(entry.size)}</span>
              )}
            </Fragment>
          );
        })}
        {hidden > 0 && (
          <span className={s.more()}>
            +{formatNumber(hidden)}
            {isPartial && ' or more'}
          </span>
        )}
      </span>
    </HoverTooltip>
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
  if (state.status === 'loaded') {
    return <LoadedStatePreview {...state} />;
  }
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
