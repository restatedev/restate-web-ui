import { execFile } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { servers } from './servers';

test('the server accepts every statement from the unit tests', async () => {
  test.setTimeout(120_000);
  const { project } = test.info();
  const server = servers.find(({ name }) => name === project.name);
  const failure = await new Promise<string>((resolve) => {
    execFile(
      'pnpm',
      ['vitest', 'run', '--project', 'node', 'libs/data-access/query'],
      {
        cwd: path.join(import.meta.dirname, '../../..'),
        env: { ...process.env, EXPLAIN_ON: server?.admin },
        maxBuffer: Infinity,
      },
      (error, stdout, stderr) => resolve(error ? stdout + stderr : ''),
    );
  });
  expect(failure).toBe('');
});
