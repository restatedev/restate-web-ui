import type { QueryContext } from './shared.js';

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
