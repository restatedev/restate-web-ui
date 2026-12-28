import type { QueryContext } from './shared.js';

// For specs that answer `query` themselves. explain.setup.ts reads their SQL
// from here.
export function testContext(
  context: Pick<QueryContext, 'query'> & Partial<QueryContext>,
): QueryContext {
  return {
    features: new Set(),
    baseUrl: '',
    adminApi: () => Promise.reject(new Error('Not mocked')),
    ...context,
  };
}
