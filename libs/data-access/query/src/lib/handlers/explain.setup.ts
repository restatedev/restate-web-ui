import { afterEach, inject, vi } from 'vitest';
import type { QueryContext } from './shared.js';

// The specs still get their mocked answers. But every statement they build is
// also planned by the server at EXPLAIN_ON, if that server has the features the
// statement was built for.
const server = process.env['EXPLAIN_ON'];
const serverFeatures = new Set(inject('features'));
const statements = new Set<string>();
const { fetch } = globalThis;

function recorded(context: QueryContext): QueryContext {
  const recording: QueryContext = {
    ...context,
    query(sql, id) {
      const needed = [...recording.features];
      if (needed.every((name) => serverFeatures.has(name))) statements.add(sql);
      return context.query(sql, id);
    },
  };
  return recording;
}

vi.mock(import('./shared.js'), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    createQueryContext: (...args) =>
      recorded(original.createQueryContext(...args)),
  };
});

vi.mock(import('./testContext.js'), async (importOriginal) => {
  const { testContext } = await importOriginal();
  return { testContext: (context) => recorded(testContext(context)) };
});

async function explain(sql: string) {
  const response = await fetch(`${server}/query`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ query: `EXPLAIN ${sql}` }),
  });
  return response.ok ? [] : [`${await response.text()}\n${sql}`];
}

afterEach(async () => {
  const errors = (await Promise.all([...statements].map(explain))).flat();
  statements.clear();
  if (errors.length > 0) {
    throw new Error(`${server} rejects this SQL\n\n${errors.join('\n\n')}`);
  }
}, 30_000);
