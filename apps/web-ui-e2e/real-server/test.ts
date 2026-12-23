import {
  expect,
  test as base,
  type Locator,
  type Request,
  type Response,
} from '@playwright/test';
import type { Call, Seed } from './seed';

async function describeFailure(response: Response) {
  const body = await response.text().catch(() => '');
  return `${response.status()} ${response.url()}\n${body}`;
}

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
      const failures: Promise<string>[] = [];
      const trackQuery = (request: Request) => {
        if (new URL(request.url()).pathname === '/query') pending.add(request);
      };
      page.on('request', trackQuery);
      page.on('response', (response) => {
        if (pending.has(response.request()) && !response.ok()) {
          failures.push(describeFailure(response));
        }
      });
      page.on('requestfinished', (request) => {
        pending.delete(request);
      });
      page.on('requestfailed', (request) => {
        const reason = request.failure()?.errorText;
        if (pending.delete(request) && reason !== 'net::ERR_ABORTED') {
          failures.push(Promise.resolve(`${reason} ${request.url()}`));
        }
      });
      await runTest();
      page.off('request', trackQuery);
      await expect.poll(() => pending.size, 'queries finish').toBe(0);
      const messages = await Promise.all(failures);
      expect(messages.join('\n\n'), 'every /query request succeeds').toBe('');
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
  const ids = await shownInvocationIds(grid);
  const shown = ids.map((id) => Date.parse(createdAt[id] ?? ''));
  const oldestFirst = shown.toSorted((a, b) => a - b);
  expect(shown).toEqual(
    order === 'ASC' ? oldestFirst : oldestFirst.toReversed(),
  );
}
