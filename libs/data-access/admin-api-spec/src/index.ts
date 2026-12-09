import adminSpec from './lib/output.json' with { type: 'json' };

export type * from './lib/index.js';
export type * from './lib/type.js';
export * from './lib/type.js';
export * from './lib/visibility.js';
export * from './lib/lastError.js';
export * from './lib/retryPolicy.js';
export const spec = adminSpec;
