import { setTimeout as sleep } from 'node:timers/promises';
import { servers, services, type Server, type Services } from './servers.ts';

const finalStages = {
  report: 'running',
  paid: 'finished',
  declined: 'finished',
  refund: 'suspended',
  cancelledRefund: 'finished',
  killedRefund: 'finished',
  nextMonth: 'inbox',
  delivery: 'backing-off',
  label: 'paused',
  apple: 'finished',
  hold: 'running',
  pear: 'inbox',
  scopedPlum: 'finished',
  scopedHold: 'running',
  scopedPear: 'inbox',
  bob: 'suspended',
  ann: 'finished',
  scopedEve: 'suspended',
  charge: 'finished',
};

export type Call = keyof typeof finalStages;
export type Seed = {
  invocations: Record<Call, string>;
  createdAt: Record<string, string>;
  deployments: Record<'latest' | 'busy' | 'drained', string>;
};

async function request(
  url: string,
  body?: unknown,
  {
    method = 'POST',
    headers = {},
  }: { method?: string; headers?: Record<string, string> } = {},
) {
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${url}: ${response.status} ${text}`);
  }
  return text ? JSON.parse(text) : undefined;
}

async function waitFor(what: string, isDone: () => Promise<boolean>) {
  const deadline = Date.now() + 30_000;
  while (!(await isDone())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}`);
    await sleep(100);
  }
}

export async function seed(
  { name, features, admin, ingress }: Server,
  services: Services,
): Promise<Seed> {
  const query = async (sql: string): Promise<Record<string, string>[]> =>
    (await request(`${admin}/query`, { query: sql })).rows;
  const register = async (uri: string): Promise<string> =>
    (await request(`${admin}/deployments`, { uri })).id;
  const send = async (
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<string> =>
    (await request(`${ingress}/${path}`, body, { headers })).invocationId;

  const version = await request(`${admin}/version`, undefined, {
    method: 'GET',
  });
  for (const feature of features) {
    if (!version.features[feature]) {
      throw new Error(`${name} runs without "${feature}" from servers.json`);
    }
  }

  const drained = await register(services.drained);
  const busy = await register(services.busy);
  const report = await send('Reports/build/send');
  await waitFor(`${name}: Reports runs on the old deployment`, async () => {
    const [entry] = await query(
      `SELECT deployment FROM sys_vqueue_entry_status WHERE entry_id = '${report}'`,
    );
    return entry?.['deployment'] === busy;
  });
  const latest = await register(services.latest);

  await request(
    `${admin}/limits/rules`,
    [{ pattern: 'eu', limits: { concurrency: 10 } }],
    { method: 'PUT' },
  );

  const scopedCart = 'restate/scope/eu/send/acme.Cart/cart.1';
  const invocations: Record<Call, string> = {
    report,
    paid: await send('acme.Checkout/pay/send', 10, {
      'idempotency-key': 'order-1',
    }),
    declined: await send('acme.Checkout/pay/send', -1),
    refund: await send('acme.Checkout/refund/send'),
    cancelledRefund: await send('acme.Checkout/refund/send'),
    killedRefund: await send('acme.Checkout/refund/send'),
    nextMonth: await send('acme.Checkout/pay/send?delay=30d', 5),
    delivery: await send('Shipping/deliver/send'),
    label: await send('Shipping/label/send'),
    apple: await send('acme.Cart/cart.1/add/send', 'apple'),
    hold: await send('acme.Cart/cart.1/hold/send'),
    pear: await send('acme.Cart/cart.1/add/send', 'pear'),
    scopedPlum: await send(`${scopedCart}/add`, 'plum'),
    scopedHold: await send(`${scopedCart}/hold`),
    scopedPear: await send(`${scopedCart}/add`, 'pear'),
    bob: await send('Signup/bob/run/send', 'trial'),
    ann: await send('Signup/ann/run/send', 'pro'),
    scopedEve: await send('restate/scope/eu/send/Signup/eve/run', 'trial'),
    charge: '',
  };
  await request(
    `${admin}/invocations/${invocations.cancelledRefund}/cancel`,
    undefined,
    { method: 'PATCH' },
  );
  await request(
    `${admin}/invocations/${invocations.killedRefund}/kill`,
    undefined,
    { method: 'PATCH' },
  );
  await waitFor(`${name}: Signup calls acme.Checkout`, async () => {
    const [charge] = await query(
      `SELECT id FROM sys_invocation_status WHERE invoked_by_id = '${invocations.ann}'`,
    );
    invocations.charge = charge?.['id'] ?? '';
    return Boolean(charge);
  });

  await waitFor(`${name}: every call reaches its stage`, async () => {
    const entries = await query(
      'SELECT entry_id, stage, status FROM sys_vqueue_entry_status',
    );
    const stages = new Map(
      entries.map(({ entry_id, stage, status }) => [
        entry_id,
        status === 'backing-off' ? status : stage,
      ]),
    );
    return Object.entries(finalStages).every(
      ([call, stage]) => stages.get(invocations[call as Call]) === stage,
    );
  });

  const calls = await query('SELECT id, created_at FROM sys_invocation_status');
  return {
    invocations,
    createdAt: Object.fromEntries(
      calls.map(({ id, created_at }) => [id, created_at]),
    ),
    deployments: { latest, busy, drained },
  };
}

export default async function seedServers() {
  await Promise.all(
    servers.map(async (server) => {
      process.env[`SEED_${server.name}`] = JSON.stringify(
        await seed(server, services),
      );
    }),
  );
}
