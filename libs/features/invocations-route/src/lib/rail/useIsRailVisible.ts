import { useSyncExternalStore } from 'react';

const RAIL_QUERY = '(min-width: 48rem)';

function matches() {
  return typeof window.matchMedia !== 'function'
    ? true
    : window.matchMedia(RAIL_QUERY).matches;
}

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(RAIL_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function useIsRailVisible() {
  return useSyncExternalStore(subscribe, matches, () => true);
}
