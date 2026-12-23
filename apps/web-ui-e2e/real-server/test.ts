import {
  expect,
  test as base,
  type Locator,
  type Request,
} from '@playwright/test';
import type { Call, Seed } from './seed';

export const test = base.extend<
  { seed: Seed; everyQuerySucceeds: void },
  { server: string }
>({
  server: ['', { option: true, scope: 'worker' }],
  seed: async ({ server }, runTest) => {
    await runTest(JSON.parse(process.env[`SEED_${server}`] ?? ''));
  },
  everyQuerySucceeds: [
    async ({ page }, runTest) => {
      const pending = new Set<Request>();
      const failed: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/query') pending.add(request);
      });
      page.on('requestfinished', async (request) => {
        if (!pending.has(request)) return;
        const response = await request.response();
        if (!response?.ok()) {
          failed.push(
            `${response?.status()} ${request.url()}\n${await response?.text()}`,
          );
        }
        pending.delete(request);
      });
      page.on('requestfailed', (request) => {
        const reason = request.failure()?.errorText;
        if (pending.delete(request) && reason !== 'net::ERR_ABORTED') {
          failed.push(`${reason} ${request.url()}`);
        }
      });
      await runTest();
      await expect.poll(() => pending.size, 'queries finish').toBe(0);
      expect(failed.join('\n\n'), 'every /query request succeeds').toBe('');
    },
    { auto: true },
  ],
});

export { expect };

async function shownInvocationIds(grid: Locator) {
  const links = await grid
    .getByRole('rowheader')
    .getByRole('link', { name: /^inv_/ })
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href') ?? ''),
    );
  return links.map((href) => href.replace(/^.*\/|\?.*$/g, ''));
}

export async function expectInvocations(
  grid: Locator,
  { invocations }: Seed,
  expected: Call[],
) {
  const names = new Map(
    Object.entries(invocations).map(([name, id]) => [id, name]),
  );
  await expect
    .poll(async () => {
      const ids = await shownInvocationIds(grid);
      return ids.map((id) => names.get(id) ?? id).toSorted();
    })
    .toEqual(expected.toSorted());
}

export async function expectOrderByCreation(
  grid: Locator,
  { createdAt }: Seed,
  order: 'ASC' | 'DESC',
) {
  const shown = (await shownInvocationIds(grid)).map((id) => createdAt[id]);
  const oldestFirst = shown.toSorted();
  expect(shown).toEqual(
    order === 'ASC' ? oldestFirst : oldestFirst.toReversed(),
  );
}
