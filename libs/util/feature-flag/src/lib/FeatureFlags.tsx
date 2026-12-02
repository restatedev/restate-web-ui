import {
  createContext,
  PropsWithChildren,
  use,
  useSyncExternalStore,
} from 'react';
import { getQueryClient } from '@restate/util-react-query';
import { FEATURE_FLAG_METADATA } from './metadata';
import {
  FEATURE_FLAGS,
  QUERY_ENGINES,
  type FeatureFlag,
  type QueryEngine,
} from './type';

const FEATURE_FLAG_CHANGE_EVENT = 'restate-feature-flag-change';
const QUERY_ENGINE_STORAGE_KEY = 'QUERY_ENGINE';

interface FeatureFlagsSnapshot {
  featureFlags: Partial<Record<FeatureFlag, boolean>>;
  queryEngine?: QueryEngine;
}

const EMPTY_SNAPSHOT: FeatureFlagsSnapshot = { featureFlags: {} };

const FeatureFlagsContext = createContext<
  FeatureFlagsSnapshot & {
    setFeatureFlag?: (flag: FeatureFlag, value: boolean) => void;
  }
>(EMPTY_SNAPSHOT);

export function isFeatureEnabled(flag: FeatureFlag) {
  return (
    typeof localStorage !== 'undefined' && localStorage.getItem(flag) === 'true'
  );
}

export function isQueryEngine(value: unknown): value is QueryEngine {
  return QUERY_ENGINES.some((engine) => engine === value);
}

export function getQueryEngine(): QueryEngine | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  const engine = localStorage.getItem(QUERY_ENGINE_STORAGE_KEY);
  return isQueryEngine(engine) ? engine : undefined;
}

function notifyChange() {
  refreshFeatureFlags();
  window.dispatchEvent(new Event(FEATURE_FLAG_CHANGE_EVENT));
}

export function setFeatureFlag(flag: FeatureFlag, value: boolean) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(flag, String(value));
  notifyChange();
  if (FEATURE_FLAG_METADATA[flag].serverFeature) {
    void getQueryClient().invalidateQueries();
  }
}

export function setQueryEngine(engine: QueryEngine | undefined) {
  if (typeof localStorage === 'undefined') return;
  if (engine) {
    localStorage.setItem(QUERY_ENGINE_STORAGE_KEY, engine);
  } else {
    localStorage.removeItem(QUERY_ENGINE_STORAGE_KEY);
  }
  notifyChange();
  void getQueryClient().invalidateQueries();
}

let value: FeatureFlagsSnapshot = EMPTY_SNAPSHOT;

function readFeatureFlags(): FeatureFlagsSnapshot {
  if (typeof localStorage === 'undefined') return EMPTY_SNAPSHOT;
  return {
    featureFlags: FEATURE_FLAGS.reduce(
      (result, flag) => ({
        ...result,
        [flag]: isFeatureEnabled(flag),
      }),
      {} as Record<FeatureFlag, boolean>,
    ),
    queryEngine: getQueryEngine(),
  };
}

function refreshFeatureFlags() {
  value = readFeatureFlags();
}

function getFeatureFlags() {
  return value;
}

function getServerFeatureFlags() {
  return EMPTY_SNAPSHOT;
}

function isFeatureFlagKey(key: string | null) {
  return (
    key === QUERY_ENGINE_STORAGE_KEY ||
    Boolean(key && ([...FEATURE_FLAGS] as string[]).includes(key))
  );
}

function onFlagChange(callback: VoidFunction) {
  let active = true;
  const update = () => {
    refreshFeatureFlags();
    callback();
  };
  function storageEventHandler(event: StorageEvent) {
    if (isFeatureFlagKey(event.key)) {
      update();
    }
  }

  queueMicrotask(() => {
    if (active) update();
  });
  window.addEventListener('storage', storageEventHandler);
  window.addEventListener(FEATURE_FLAG_CHANGE_EVENT, update);
  return () => {
    active = false;
    window.removeEventListener('storage', storageEventHandler);
    window.removeEventListener(FEATURE_FLAG_CHANGE_EVENT, update);
  };
}

export function FeatureFlags({ children }: PropsWithChildren) {
  const { featureFlags, queryEngine } = useSyncExternalStore(
    onFlagChange,
    getFeatureFlags,
    getServerFeatureFlags,
  );

  return (
    <FeatureFlagsContext.Provider
      value={{ featureFlags, queryEngine, setFeatureFlag }}
    >
      {children}
    </FeatureFlagsContext.Provider>
  );
}

export function useIsFeatureFlagEnabled(flag: FeatureFlag) {
  const { featureFlags } = use(FeatureFlagsContext);

  return Boolean(featureFlags[flag]);
}

export function useQueryEngine() {
  return use(FeatureFlagsContext).queryEngine;
}
