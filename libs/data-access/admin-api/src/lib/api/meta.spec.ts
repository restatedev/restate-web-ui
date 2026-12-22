import { describe, expect, it } from 'vitest';
import { getEnabledFeatures, getServerQueryEngine } from './meta';

const SERVER_V1 = {
  version: '1.8.2',
  features: { indexes: true, query_engine_v2_default: false },
  query_engine: { default_engine: 'v1', stats_tables: true },
};
const SERVER_V2 = {
  version: '1.8.2',
  features: { indexes: true, query_engine_v2_default: true },
  query_engine: { default_engine: 'v2', stats_tables: true },
};
const OLDER_SERVER = { version: '1.8.1', features: { indexes_v1: true } };

describe('getEnabledFeatures', () => {
  it('distinguishes disabled VQueues from a server that no longer reports the flag', () => {
    expect(getEnabledFeatures({ features: { vqueues: false } })).toEqual([
      'vqueues.disabled',
    ]);
    expect(getEnabledFeatures({ features: { vqueues: true } })).toEqual([
      'vqueues',
    ]);
    expect(getEnabledFeatures({ features: {} })).toEqual([]);
  });

  it('keeps the server default engine without a choice', () => {
    expect(getEnabledFeatures(SERVER_V1)).not.toContain(
      'query_engine_v2_default',
    );
    expect(getEnabledFeatures(SERVER_V2)).toContain('query_engine_v2_default');
  });

  it('follows the chosen engine on servers that run both', () => {
    expect(getEnabledFeatures(SERVER_V1, 'v2')).toEqual([
      'indexes',
      'query_engine.stats_tables',
      'query_engine_v2_default',
    ]);
    expect(getEnabledFeatures(SERVER_V2, 'v1')).toEqual([
      'indexes',
      'query_engine.stats_tables',
    ]);
  });

  it('ignores the choice on servers older than 1.8.2', () => {
    expect(getEnabledFeatures(OLDER_SERVER, 'v2')).toEqual(['indexes_v1']);
  });
});

describe('getServerQueryEngine', () => {
  it('reads the default engine from /version', () => {
    expect(getServerQueryEngine(SERVER_V1)).toBe('v1');
    expect(getServerQueryEngine(SERVER_V2)).toBe('v2');
    expect(getServerQueryEngine(OLDER_SERVER)).toBeUndefined();
    expect(
      getServerQueryEngine({ query_engine: { default_engine: 'v3' } }),
    ).toBeUndefined();
  });
});
