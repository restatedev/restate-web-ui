import { afterEach, inject, vi } from 'vitest';
import type { QueryContext } from './shared.js';

const server = process.env['EXPLAIN_ON'];
const serverFeatures = new Set(inject('features'));
const statements = new Set<string>();
const { fetch } = globalThis;

function recorded(context: QueryContext): QueryContext {
  const recording: QueryContext = {
    ...context,
    query(sql, id) {
      const needed = [...recording.features].filter(
        (name) => !name.startsWith('ui:'),
      );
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

function withRealIds(sql: string) {
  const invocationId = `'inv_138QuP7fV6QE6YrUowPnkKY10bRmU7ySaM'`;
  const vqueueId = `'vq_138QuP7fV6QE0NoD4EkPlLMQGoAPcsKI4T'`;
  return sql
    .replace(/'(inv|mut)(?![a-z])([^']|'')*'/g, invocationId)
    .replace(/'vq(?![a-z])([^']|'')*'/g, vqueueId)
    .replace(/('(inv|vq)_\w+')(, \1)+/g, '$1');
}

async function explain(sql: string) {
  const response = await fetch(`${server}/query`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ query: `EXPLAIN ${withRealIds(sql)}` }),
  });
  if (!response.ok) return [`${await response.text()}\n${sql}`];
  const { rows } = await response.json();
  const { plan_type, plan } = rows.at(-1);
  return plan_type === 'physical_plan' ? [] : [`${plan}\n${sql}`];
}

afterEach(async () => {
  const errors = (await Promise.all([...statements].map(explain))).flat();
  statements.clear();
  if (errors.length > 0) {
    throw new Error(`${server} rejects this SQL\n\n${errors.join('\n\n')}`);
  }
}, 30_000);
