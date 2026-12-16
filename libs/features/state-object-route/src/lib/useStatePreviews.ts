import { usePreviewState } from '@restate/data-access-admin-api-hooks';
import type { components } from '@restate/data-access-admin-api-spec';
import { useMemo } from 'react';

type VirtualObjectIdentity = components['schemas']['VirtualObjectIdentity'];
type StatePreview = components['schemas']['StatePreview'];
type StateKeySizes = Map<string, { size: number; count: number }>;

export type StatePreviewResult =
  | { status: 'loading' | 'error' | 'unknown' | 'empty' }
  | { status: 'loaded'; preview: StatePreview; isPartial?: boolean };

export function stateObjectId({ service, key, scope }: VirtualObjectIdentity) {
  return JSON.stringify([service, key, scope]);
}

function toRequest(objects: VirtualObjectIdentity[]) {
  return objects
    .map(({ service, key, scope }) => ({
      service,
      key,
      ...(scope !== undefined ? { scope } : {}),
    }))
    .sort((a, b) => (stateObjectId(a) < stateObjectId(b) ? -1 : 1));
}

function getKeySizes(previews: StatePreview[]) {
  const services = new Map<string, StateKeySizes>();
  for (const { service, entries } of previews) {
    const sizes: StateKeySizes = services.get(service) ?? new Map();
    for (const { name, size } of entries) {
      const total = sizes.get(name) ?? { size: 0, count: 0 };
      sizes.set(name, { size: total.size + size, count: total.count + 1 });
    }
    services.set(service, sizes);
  }
  return services;
}

function withSmallKeysFirst(
  preview: StatePreview,
  sizes: StateKeySizes | undefined,
): StatePreview {
  const averageSize = (name: string) => {
    const total = sizes?.get(name);
    return total ? total.size / total.count : 0;
  };
  return {
    ...preview,
    entries: preview.entries
      .slice()
      .sort(
        (a, b) =>
          averageSize(a.name) - averageSize(b.name) ||
          (a.name < b.name ? -1 : 1),
      ),
  };
}

export function useStatePreviews(pages: VirtualObjectIdentity[][]) {
  const { data, errors, isFetching, refetch } = usePreviewState(
    useMemo(() => pages.map(toRequest), [pages]),
  );
  const states = useMemo(() => {
    const results = new Map<string, StatePreviewResult>();
    const keySizes = getKeySizes(data.flatMap((page) => page?.objects ?? []));
    pages.forEach((page, index) => {
      const pageData = data[index];
      const missing: StatePreviewResult = pageData
        ? { status: pageData.truncated ? 'unknown' : 'empty' }
        : { status: errors[index] ? 'error' : 'loading' };
      for (const object of page) results.set(stateObjectId(object), missing);
      for (const preview of pageData?.objects ?? []) {
        results.set(stateObjectId(preview), {
          status: 'loaded',
          preview: withSmallKeysFirst(preview, keySizes.get(preview.service)),
          isPartial: pageData?.truncated,
        });
      }
    });
    return results;
  }, [data, errors, pages]);

  return { states, isFetching, refetch };
}
