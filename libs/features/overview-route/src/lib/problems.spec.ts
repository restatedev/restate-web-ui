import type { components } from '@restate/data-access-admin-api-spec';
import { describe, expect, it } from 'vitest';
import {
  getProblemHref,
  getProblemIssues,
  getProblems,
  getVisibleProblems,
  type Problem,
  type ProblemSources,
} from './problems';

type Attention = components['schemas']['AttentionInvocationsV2Response'];
type Group = components['schemas']['AttentionInvocationsGroupV2'];
type Cause = components['schemas']['AttentionInvocationsCauseV2'];
type Handler = components['schemas']['AttentionInvocationsHandlerV2'];
type Waiting = components['schemas']['WaitingInvocationsV2Response'];
type Wait = components['schemas']['WaitingInvocationsBlockedV2'];

const asOf = '2026-01-01T02:00:00.000Z';
const hourAgo = '2026-01-01T01:00:00.000Z';
const ago = (minutes: number) =>
  new Date(Date.parse(asOf) - minutes * 60_000).toISOString();

function runs(count: number, minutes: number): Partial<Handler> {
  return {
    running: count,
    runningSince: ago(minutes),
    runningByAge: [5, 15, 30, 60, 180, 360, 720, 1_440].map((age) => ({
      olderThanMs: age * 60_000,
      count: minutes >= age ? count : 0,
    })),
  };
}

function cause(message: string, overrides: Partial<Cause> = {}): Cause {
  return {
    key: message,
    message,
    count: 1,
    firstAt: ago(30),
    invocationId: 'inv_1',
    ...overrides,
  };
}

function group(
  kind: Group['kind'],
  target: string,
  count: number,
  causes: Cause[] = [cause('boom')],
  overrides: Partial<Group> = {},
): Group {
  const [service = '', handler] = target.split('/');
  return {
    kind,
    service,
    handler,
    count,
    recent: count,
    oldestAt: ago(30),
    causes,
    ...overrides,
  };
}

function handler(target: string, overrides: Partial<Handler> = {}): Handler {
  const [service = '', name] = target.split('/');
  return {
    service,
    handler: name,
    due: 0,
    running: 0,
    completed: 0,
    failed: 0,
    retainedCompleted: 0,
    retainedFailed: 0,
    causes: [],
    ...overrides,
  };
}

function attention(overrides: Partial<Attention> = {}): Attention {
  return {
    asOf,
    completedSince: hourAgo,
    groups: [],
    handlers: [],
    deployments: [],
    queryDurationMs: 1,
    ...overrides,
  };
}

function waitingFor(
  services: Record<string, Partial<Wait>[]>,
  overrides: Partial<Waiting> = {},
): Waiting {
  return {
    asOf,
    queryDurationMs: 1,
    services: Object.entries(services).map(([service, waits]) => ({
      service,
      due: waits.reduce((due, wait) => due + (wait.invocations ?? 1), 0),
      blocked: waits.map((wait) => ({
        blockedOn: 'lock',
        invocations: 1,
        oldestDueAt: ago(30),
        ...wait,
      })),
    })),
    ...overrides,
  };
}

function holder(
  target: string,
  status: string,
  acquiredAt = ago(30),
): NonNullable<Wait['holder']> {
  const [service = '', name] = target.split('/');
  return { id: 'inv_holder', service, handler: name, status, acquiredAt };
}

const lock = (lockName: string): Wait['example'] => ({
  resource: 'lock',
  lockName,
});

function rows(sources: ProblemSources) {
  return getProblems(sources).map(
    ({ kind, severity, title, details, count, targets }) => ({
      kind,
      severity,
      title,
      details,
      count,
      targets: targets.map(({ service, handler: name }) =>
        [service, name].filter(Boolean).join('/'),
      ),
    }),
  );
}

function filters(problem: Problem | undefined) {
  if (!problem) return undefined;
  const { pathname, searchParams } = new URL(
    getProblemHref(problem, '/ui'),
    'http://restate.test',
  );
  return {
    pathname,
    ...Object.fromEntries(
      [...searchParams]
        .filter(([key]) => key.startsWith('filter_'))
        .map(([key, value]) => [
          key.replace('filter_', ''),
          JSON.parse(value).value,
        ]),
    ),
  };
}

describe('getProblems', () => {
  it('has nothing to show for healthy or missing data', () => {
    expect(getProblems({})).toEqual([]);
    expect(
      getProblems({
        attention: attention({
          handlers: [
            handler('Orders/confirm', {
              running: 3,
              due: 2,
              completed: 500,
              failed: 15,
              retainedCompleted: 5_000,
              retainedFailed: 150,
              firstCompletedAt: hourAgo,
              lastCompletedAt: asOf,
            }),
          ],
        }),
        waiting: waitingFor({}),
      }),
    ).toEqual([]);
  });

  it('shows one row for one error in several services', () => {
    const refused = [cause('connect ECONNREFUSED 10.0.4.12:9200')];
    const sources = {
      attention: attention({
        groups: [
          group('backing-off', 'Search/index', 60, refused),
          group('backing-off', 'Contacts/merge', 50, refused),
          group('backing-off', 'Invoices/send', 40, refused),
        ],
      }),
    };

    expect(rows(sources)).toEqual([
      {
        kind: 'backing-off',
        severity: 'medium',
        title: 'connect ECONNREFUSED 10.0.4.12:9200',
        details: [],
        count: 150,
        targets: ['Contacts/merge', 'Invoices/send', 'Search/index'],
      },
    ]);
    expect(filters(getProblems(sources)[0])).toEqual({
      pathname: '/ui/invocations',
      status: ['backing-off'],
      target_service_name: ['Contacts', 'Invoices', 'Search'],
      target_handler_name: ['index', 'merge', 'send'],
    });
  });

  it('splits a shared error by service when one link would open unrelated invocations', () => {
    const refused = [cause('connection refused')];
    const problems = getProblems({
      attention: attention({
        groups: [
          group('paused', 'A/read', 5, refused),
          group('paused', 'B/write', 5, refused),
          group('paused', 'A/write', 2, [cause('another error')]),
        ],
      }),
    });

    expect(
      problems.map(({ title, count, targets }) => [
        title,
        count,
        targets.length,
      ]),
    ).toEqual([
      ['connection refused', 5, 1],
      ['connection refused', 5, 1],
      ['another error', 2, 1],
    ]);
  });

  it('keeps services apart when no error explains most of the group', () => {
    const mixed = [cause('a'), cause('b'), cause('c')];
    expect(
      rows({
        attention: attention({
          groups: [
            group('paused', 'A/run', 9, mixed),
            group('paused', 'B/run', 9, mixed),
          ],
        }),
      }),
    ).toHaveLength(2);
  });

  it('keeps the first handler while similar counts move up and down', () => {
    const first = (index: number, reindex: number, bulk: number) =>
      rows({
        attention: attention({
          groups: [
            group('backing-off', 'Search/index', index, [cause('refused')]),
            group('backing-off', 'Search/reindex', reindex, [cause('refused')]),
            group('backing-off', 'Search/warm', bulk, [cause('refused')]),
          ],
        }),
      })[0]?.targets[0];

    expect(first(50, 49, 48)).toBe('Search/index');
    expect(first(47, 50, 49)).toBe('Search/index');
    expect(first(50, 49, 500)).toBe('Search/warm');
  });

  it('puts handlers whose errors were not read into one row, unless the errors failed to load', () => {
    const groups = Array.from({ length: 30 }, (_, index) =>
      group('paused', `Tenant${index}/sync`, 1, []),
    );

    expect(rows({ attention: attention({ groups }) })).toMatchObject([
      { title: 'No error details', count: 30 },
    ]);
    expect(
      rows({ attention: attention({ groups, unavailable: ['errors'] }) }),
    ).toHaveLength(30);
  });

  it('names invocations that keep the slots others wait for', () => {
    expect(
      rows({
        attention: attention({
          groups: [
            group('retrying', 'Webhooks/process', 36, [cause('HTTP 429')]),
          ],
          retryingWithoutBackoff: 36,
          handlers: [
            handler('Webhooks/process', { running: 36 }),
            handler('Reports/build', { running: 4 }),
          ],
        }),
        waiting: waitingFor({
          Orders: [{ blockedOn: 'invoker-concurrency', invocations: 120 }],
          Emails: [{ blockedOn: 'invoker-concurrency', invocations: 40 }],
        }),
      }),
    ).toEqual([
      {
        kind: 'retrying',
        severity: 'high',
        title: 'HTTP 429',
        details: [
          '160 waiting for a free slot in 2 services',
          '36 of 40 running retry without backing off',
        ],
        count: 36,
        targets: ['Webhooks/process'],
      },
    ]);
  });

  it('uses the full number of retries when only some were read', () => {
    const problems = (retryingWithoutBackoff: number) =>
      rows({
        attention: attention({
          groups: [
            group('retrying', 'Webhooks/process', 900, [cause('HTTP 429')], {
              countIsPartial: true,
            }),
            group('retrying', 'Reports/build', 100, [cause('timeout')], {
              countIsPartial: true,
            }),
          ],
          retryingWithoutBackoff,
          handlers: [
            handler('Webhooks/process', { running: 20_000 }),
            handler('Reports/build', { running: 4_000 }),
          ],
        }),
        waiting: waitingFor({
          Orders: [{ blockedOn: 'invoker-concurrency', invocations: 120 }],
        }),
      }).map(({ kind, details }) => [kind, ...details]);

    expect(problems(24_000)[0]).toEqual([
      'retrying',
      '120 waiting for a free slot in 1 service',
      '900+ of 24,000 running retry without backing off',
    ]);
    expect(problems(1_100)[0]?.[0]).toBe('capacity');
  });

  it('keeps the slot shortage apart when many small groups retry', () => {
    expect(
      rows({
        attention: attention({
          groups: Array.from({ length: 8 }, (_, index) =>
            group('retrying', `Tenant${index}/sync`, 3, [
              cause(`reason ${'abcdefgh'[index]}`),
            ]),
          ),
          retryingWithoutBackoff: 24,
          handlers: [handler('Reports/build', { running: 40 })],
        }),
        waiting: waitingFor({
          Orders: [{ blockedOn: 'invoker-concurrency', invocations: 120 }],
        }),
      })[0],
    ).toMatchObject({
      kind: 'capacity',
      title: 'No free concurrency slots',
      details: ['24 of 40 running retry without backing off'],
    });
  });

  it('names the busiest handler when no retries explain the missing slots', () => {
    expect(
      rows({
        attention: attention({
          handlers: [
            handler('Reports/build', { running: 30 }),
            handler('Orders/confirm', { running: 10 }),
          ],
        }),
        waiting: waitingFor({
          Orders: [{ blockedOn: 'invoker-concurrency', invocations: 120 }],
        }),
      }),
    ).toMatchObject([
      {
        kind: 'capacity',
        severity: 'high',
        title: 'No free concurrency slots',
        details: ['Reports/build has 30 of 40 running'],
      },
    ]);
  });

  it('ignores a short wait for a slot', () => {
    expect(
      rows({
        waiting: waitingFor({
          Orders: [{ blockedOn: 'invoker-concurrency', oldestDueAt: ago(0.5) }],
        }),
      }),
    ).toEqual([]);
  });

  it('adds the waiting work to the paused invocations that hold the key', () => {
    const waits = (names: string[]) => ({
      Cards: names.map((name) => ({
        invocations: 5,
        holder: holder('Cards/capture', 'paused'),
        example: lock(`Cards/${name}`),
      })),
    });
    const groups = [group('paused', 'Cards/capture', 13)];

    expect(
      rows({
        attention: attention({ groups }),
        waiting: waitingFor(waits(['4111'])),
      }),
    ).toMatchObject([
      {
        kind: 'paused',
        severity: 'high',
        count: 13,
        details: ['Holds Cards/4111, 5 waiting', 'All paused in the last hour'],
      },
    ]);
    expect(
      rows({
        attention: attention({ groups }),
        waiting: waitingFor(waits(['4111', '4222'])),
      })[0]?.details,
    ).toContain('Holds 2 keys, 10 waiting');
  });

  it('merges held keys by who holds them and separates busy queues', () => {
    const problems = getProblems({
      waiting: waitingFor({
        Account: [
          ...Array.from({ length: 500 }, (_, index) => ({
            invocations: index === 0 ? 40 : 1,
            holder: holder('Account/hold', 'suspended', ago(120)),
            example: lock(`Account/${index}`),
          })),
          {
            invocations: 80,
            queueId: 'vq_busy',
            holder: holder('Account/apply', 'running', ago(0.1)),
            example: lock('Account/busy'),
          },
          {
            invocations: 9,
            oldestDueAt: ago(1),
            holder: holder('Account/apply', 'running', ago(0.1)),
            example: lock('Account/new'),
          },
        ],
      }),
    });

    expect(
      problems.map(({ severity, title, details, count }) => ({
        severity,
        title,
        details,
        count,
      })),
    ).toEqual([
      {
        severity: 'medium',
        title: '500 keys are held by suspended invocations',
        details: ['40 waiting for Account/0', 'held for 2h'],
        count: 539,
      },
      {
        severity: 'low',
        title: 'Long queue for Account/busy',
        details: ['The queue is moving'],
        count: 80,
      },
    ]);
    expect(getProblemHref(problems[0] as Problem, '/ui')).toBe(
      '/ui/virtual-objects?service=Account&filter_status=suspended&sort_field=inbox&sort_order=DESC',
    );
    expect(getProblemHref(problems[1] as Problem, '/ui')).toBe(
      '/ui/flow-control/vqueues/vq_busy',
    );
  });

  it('opens a list that can show the keys', () => {
    const hrefOf = (
      status: string,
      latestDeployments?: ProblemSources['latestDeployments'],
    ) =>
      getProblemHref(
        getProblems({
          waiting: waitingFor({
            Account: ['a', 'b'].map((key) => ({
              holder: holder('Account/hold', status),
              example: lock(`Account/${key}`),
            })),
          }),
          latestDeployments,
        })[0] as Problem,
        '/ui',
      );
    const registered = new Map([['Account', 'dp_1']]);

    expect(hrefOf('yielded', registered)).toContain(
      '/ui/virtual-objects?service=Account&filter_status=queued&',
    );
    expect(hrefOf('running', registered)).toContain(
      '/ui/virtual-objects?service=Account&filter_status=running&',
    );
    const unregistered = hrefOf('running', new Map([['Orders', 'dp_1']]));
    expect(unregistered).toContain('/ui/invocations?');
    expect(decodeURIComponent(unregistered)).toContain('"value":["running"]');
    expect(decodeURIComponent(unregistered)).toContain('"value":["hold"]');
  });

  it('does not say that a queue moves when the holder is unknown', () => {
    const queue = (overrides: Partial<Waiting>) =>
      rows({
        waiting: waitingFor(
          {
            Ledger: [
              {
                invocations: 500,
                oldestDueAt: ago(3_000),
                example: lock('Ledger/a'),
              },
            ],
          },
          overrides,
        ),
      });

    expect(queue({ holdersIsUnavailable: true })).toMatchObject([
      {
        severity: 'medium',
        title: 'Long queue for Ledger/a',
        details: [],
      },
    ]);
    expect(queue({})).toMatchObject([{ severity: 'low', details: [] }]);
  });

  it('opens the holder of a single held key', () => {
    const [problem] = getProblems({
      waiting: waitingFor({
        Cart: [
          { holder: holder('Cart/add', 'running'), example: lock('Cart/7') },
        ],
      }),
    });

    expect(problem?.title).toBe('Cart/7 is held by one running invocation');
    expect(getProblemHref(problem as Problem, '/ui')).toBe(
      '/ui/invocations/inv_holder',
    );
  });

  it('groups limit waits by rule and shows unexplained waits only after a complete check', () => {
    const services: Record<string, Partial<Wait>[]> = {
      Payments: [
        {
          blockedOn: 'limit-key-concurrency',
          invocations: 18,
          example: {
            resource: 'limit-key-concurrency',
            blockedRule: 'tenants/*',
            scope: 'eu',
            limitKey: 'northwind',
          },
        },
      ],
      Orders: [{ blockedOn: 'unknown', invocations: 3 }],
    };

    expect(
      rows({ waiting: waitingFor(services) }).map(
        ({ kind, severity, details }) => ({ kind, severity, details }),
      ),
    ).toEqual([
      {
        kind: 'waiting',
        severity: 'medium',
        details: ['The scheduler gives no reason'],
      },
      {
        kind: 'limit',
        severity: 'low',
        details: ['Scope eu', 'limit key northwind'],
      },
    ]);
    expect(
      rows({ waiting: waitingFor(services, { blockedIsPartial: true }) }).map(
        ({ kind }) => kind,
      ),
    ).toEqual(['limit']);
  });

  it('opens only the invocations that wait for the same limit', () => {
    const limited = (limitKey?: string): Partial<Wait> => ({
      blockedOn: 'limit-key-concurrency',
      example: {
        resource: 'limit-key-concurrency',
        blockedRule: 'eu',
        scope: 'eu',
        ...(limitKey && { limitKey }),
      },
    });
    const problems = getProblems({
      waiting: waitingFor({
        Payments: [limited('northwind'), limited()],
        Refunds: [limited('northwind'), limited()],
      }),
    });

    expect(problems.map(filters)).toEqual(
      ['northwind', undefined].map((limitKey) => ({
        pathname: '/ui/invocations',
        status: ['new', 'scheduled', 'ready', 'yielded'],
        target_service_name: ['Payments', 'Refunds'],
        scope: 'eu',
        limit_key: limitKey,
      })),
    );
    expect(
      problems.map((problem) =>
        new URL(getProblemHref(problem, '/ui'), 'http://ui').searchParams.get(
          'filter_limit_key',
        ),
      ),
    ).toEqual([
      JSON.stringify({ operation: 'EQUALS', value: 'northwind' }),
      JSON.stringify({ operation: 'IS NULL' }),
    ]);
  });

  it('ranks a rising failure rate first and leaves out a steady small one', () => {
    const failures = (overrides: Partial<Handler>) =>
      handler('Orders/confirm', {
        completed: 1_000,
        failed: 30,
        retainedCompleted: 20_000,
        retainedFailed: 600,
        lastFailedAt: ago(1),
        causes: [cause('Card declined')],
        ...overrides,
      });
    const row = (overrides: Partial<Handler>) =>
      rows({ attention: attention({ handlers: [failures(overrides)] }) }).map(
        ({ kind, severity, details }) => ({ kind, severity, details }),
      );

    expect(row({})).toEqual([]);
    expect(row({ failed: 200, retainedFailed: 770 })).toEqual([
      {
        kind: 'failing',
        severity: 'high',
        details: ['20% of 1,000 failed in the last hour', '3% before'],
      },
    ]);
    expect(row({ failed: 150, retainedFailed: 3_000 })).toEqual([
      {
        kind: 'failing',
        severity: 'low',
        details: ['15% of 1,000 failed in the last hour', '15% before'],
      },
    ]);
  });

  it('opens the failures counted in the checked window', () => {
    const completedSince = ago(15);
    const [problem] = getProblems({
      attention: attention({
        completedSince,
        handlers: [
          handler('Emails/send', {
            completed: 40,
            failed: 40,
            retainedCompleted: 40,
            retainedFailed: 40,
          }),
        ],
      }),
    });

    expect(problem?.details).toEqual(['100% of 40 failed in the last 15m']);
    expect(filters(problem)).toEqual({
      pathname: '/ui/invocations',
      status: ['failed'],
      target_service_name: ['Emails'],
      target_handler_name: ['send'],
      completed_at: { start: completedSince, end: asOf },
    });
  });

  it('points at the latest deployment when only it fails', () => {
    const deployment = (id: string, byStatus: Record<string, number>) => ({
      id,
      service: 'Emails',
      isRegistered: true,
      byStatus,
    });
    const latestDeployments = new Map([['Emails', 'dp_2']]);

    expect(
      rows({
        latestDeployments,
        attention: attention({
          handlers: [
            handler('Emails/send', {
              completed: 98,
              failed: 58,
              retainedCompleted: 98,
              retainedFailed: 58,
            }),
          ],
          deployments: [
            deployment('dp_1', { succeeded: 40 }),
            deployment('dp_2', { failed: 58 }),
          ],
        }),
      })[0]?.details,
    ).toEqual([
      '59% of 98 failed in the last hour',
      'only on the latest deployment',
    ]);
    expect(
      rows({
        latestDeployments,
        attention: attention({
          groups: [group('paused', 'Emails/send', 5)],
          deployments: [
            deployment('dp_1', { succeeded: 40 }),
            deployment('dp_2', { paused: 5 }),
          ],
        }),
      }),
    ).toMatchObject([
      {
        severity: 'high',
        details: [
          'All paused in the last hour',
          'only on the latest deployment',
        ],
      },
    ]);
  });

  describe('evidence against the latest deployment', () => {
    const paused = (
      count: number,
      latest: Record<string, number>,
      earlier: Record<string, number>,
      kind: 'paused' | 'backing-off' = 'paused',
    ) =>
      rows({
        latestDeployments: new Map([['Emails', 'dp_2']]),
        attention: attention({
          groups: [group(kind, 'Emails/send', count)],
          deployments: [
            { id: 'dp_1', byStatus: earlier },
            { id: 'dp_2', byStatus: latest },
          ].map((item) => ({
            ...item,
            service: 'Emails',
            isRegistered: true,
          })),
        }),
      })[0];

    it.each([
      [
        'one backoff among a million successes there',
        paused(
          1,
          { 'backing-off': 1, succeeded: 1_000_000 },
          { succeeded: 50 },
          'backing-off',
        ),
      ],
      [
        'too little history on earlier deployments',
        paused(5, { paused: 5 }, { succeeded: 3 }),
      ],
      [
        'invocations that belong to another handler of the service',
        paused(5, { paused: 95 }, { paused: 5, succeeded: 100 }),
      ],
    ])('ignores %s', (_, problem) => {
      expect(problem).toMatchObject({
        severity: 'medium',
        details: expect.not.arrayContaining([
          expect.stringContaining('latest deployment'),
        ]),
      });
    });

    it('gives the failure rates only when earlier deployments failed too', () => {
      const failing = (failed: number) =>
        rows({
          latestDeployments: new Map([['Emails', 'dp_2']]),
          attention: attention({
            handlers: [
              handler('Emails/send', {
                completed: 200,
                failed: 58 + failed,
                retainedCompleted: 200,
                retainedFailed: 58 + failed,
              }),
            ],
            deployments: [
              { id: 'dp_1', byStatus: { failed, succeeded: 100 - failed } },
              { id: 'dp_2', byStatus: { failed: 58, succeeded: 42 } },
            ].map((item) => ({
              ...item,
              service: 'Emails',
              isRegistered: true,
            })),
          }),
        })[0]?.details[1];

      expect(failing(0)).toBe('only on the latest deployment');
      expect(failing(4)).toBe(
        '58% on the latest deployment, 4% on earlier ones',
      );
    });

    describe('that has just been registered', () => {
      const broken = (
        overrides: Partial<Handler> = {},
        {
          latest = { failed: 10 },
          earlier = { succeeded: 1_000 },
          createdAt = ago(2),
        }: {
          latest?: Record<string, number>;
          earlier?: Record<string, number>;
          createdAt?: string;
        } = {},
      ) =>
        rows({
          latestDeployments: new Map([['Emails', 'dp_2']]),
          attention: attention({
            handlers: [
              handler('Emails/send', {
                completed: 1_010,
                failed: 10,
                retainedCompleted: 1_010,
                retainedFailed: 10,
                causes: [cause('boom', { count: 8 })],
                failedDeployments: [{ id: 'dp_2', count: 8 }],
                ...overrides,
              }),
            ],
            deployments: [
              { id: 'dp_1', byStatus: earlier, createdAt: ago(5_000) },
              { id: 'dp_2', byStatus: latest, createdAt },
            ].map((item) => ({
              ...item,
              service: 'Emails',
              isRegistered: true,
            })),
          }),
        });

      it('shows its failures while earlier successes still hide them', () => {
        const row = {
          kind: 'failing',
          severity: 'high',
          count: 10,
          details: [
            '100% failed on the latest deployment, 0% before',
            '1% of 1,010 in the last hour',
          ],
        };

        expect(broken()).toMatchObject([row]);
        expect(
          broken({ retainedCompleted: 50_000, retainedFailed: 10 }),
        ).toMatchObject([row]);
      });

      it('compares a handler that often fails with its usual failures since the release', () => {
        const often = (failed: number) =>
          broken(
            {
              completed: 5_000,
              failed,
              retainedCompleted: 100_000,
              retainedFailed: 4_750 + failed,
            },
            {
              latest: { failed: 100, succeeded: 300 },
              earlier: { failed: 4_900, succeeded: 94_700 },
              createdAt: ago(5),
            },
          );

        expect(often(330)).toMatchObject([
          {
            severity: 'high',
            details: [
              '25% failed on the latest deployment, 5% before',
              '7% of 5,000 in the last hour',
            ],
          },
        ]);
        expect(often(300)).toEqual([]);
      });

      it('leaves out rates that count other handlers of the service', () => {
        expect(
          broken(
            {},
            {
              latest: { failed: 10, succeeded: 5 },
              earlier: { succeeded: 3_000 },
            },
          ),
        ).toMatchObject([
          {
            severity: 'high',
            details: [
              '1% of 1,010 failed in the last hour',
              'recent failures on the latest deployment',
            ],
          },
        ]);
      });

      it('does not blame it for the usual failures of another handler', () => {
        const failing = (
          name: string,
          completed: number,
          failed: number,
          retained: Partial<Handler>,
        ) =>
          handler(name, {
            completed,
            failed,
            causes: [cause(name, { count: 16 })],
            failedDeployments: [{ id: 'dp_2', count: 16 }],
            ...retained,
          });
        const failedTargets = (retained: Partial<Handler>) =>
          rows({
            latestDeployments: new Map([['Pay', 'dp_2']]),
            attention: attention({
              handlers: [
                failing('Pay/authorize', 1_000, 50, retained),
                failing('Pay/refund', 1_000, 20, {
                  retainedCompleted: 24_000,
                  retainedFailed: 20,
                }),
              ],
              deployments: [
                { id: 'dp_1', byStatus: { failed: 1_200, succeeded: 46_700 } },
                { id: 'dp_2', byStatus: { failed: 50, succeeded: 50 } },
              ].map((item) => ({
                ...item,
                service: 'Pay',
                isRegistered: true,
                createdAt: ago(40),
              })),
            }),
          }).map(({ targets }) => targets[0]);

        expect(
          failedTargets({ retainedCompleted: 24_000, retainedFailed: 1_200 }),
        ).toEqual(['Pay/refund']);
        expect(
          failedTargets({ retainedCompleted: 24_000, retainedFailed: 50 }),
        ).toEqual(['Pay/authorize', 'Pay/refund']);
      });

      it.each([
        [
          'two failures',
          broken(
            {
              failed: 2,
              causes: [cause('boom', { count: 2 })],
              failedDeployments: [{ id: 'dp_2', count: 2 }],
            },
            { latest: { failed: 2 } },
          ),
        ],
        [
          'a rate that earlier deployments had too',
          broken(
            {},
            {
              latest: { failed: 10, succeeded: 60 },
              earlier: { failed: 140, succeeded: 860 },
            },
          ),
        ],
        [
          'a few failures more than usual',
          broken(
            {},
            {
              latest: { failed: 5, succeeded: 12 },
              earlier: { failed: 140, succeeded: 860 },
            },
          ),
        ],
        [
          'early failures while the other invocations have not finished yet',
          broken(
            {},
            {
              latest: { failed: 10, running: 5, suspended: 185 },
              earlier: { failed: 50, succeeded: 950 },
            },
          ),
        ],
        [
          'too little history on earlier deployments',
          broken({}, { earlier: { succeeded: 19 } }),
        ],
        [
          'a handler whose failures ran on earlier deployments',
          broken({
            failedDeployments: [
              { id: 'dp_1', count: 6 },
              { id: 'dp_2', count: 2 },
            ],
          }),
        ],
        [
          'a deployment older than the checked hour',
          broken({}, { createdAt: ago(61) }),
        ],
      ])('ignores %s', (_, problems) => {
        expect(problems).toEqual([]);
      });
    });

    it('blames the latest deployment for each of the errors it brought', () => {
      expect(paused(50, { paused: 100 }, { succeeded: 1_000 })).toMatchObject({
        severity: 'high',
        details: [
          'All paused in the last hour',
          'only on the latest deployment',
        ],
      });
    });

    it('compares each service only with its own earlier deployments', () => {
      const deployment = (
        id: string,
        service: string,
        byStatus: Record<string, number>,
      ) => ({ id, service, isRegistered: true, byStatus });
      const problem = (emails: Record<string, number>[]) =>
        rows({
          latestDeployments: new Map([
            ['Emails', `dp_${emails.length - 1}`],
            ['Orders', 'dp_y'],
          ]),
          attention: attention({
            groups: [
              group('paused', 'Emails/send', 100, [cause('refused')]),
              group('paused', 'Orders/confirm', 5, [cause('refused')]),
            ],
            deployments: [
              ...emails.map((byStatus, index) =>
                deployment(`dp_${index}`, 'Emails', byStatus),
              ),
              deployment('dp_x', 'Orders', { succeeded: 1_000 }),
              deployment('dp_y', 'Orders', { paused: 5 }),
            ],
          }),
        });

      expect(problem([{ paused: 100, succeeded: 100 }])).toMatchObject([
        { severity: 'medium', details: [expect.any(String)] },
      ]);
      expect(problem([{ succeeded: 200 }, { paused: 100 }])).toMatchObject([
        {
          severity: 'high',
          details: [expect.any(String), 'only on the latest deployment'],
        },
      ]);
      expect(
        rows({
          latestDeployments: new Map([['Emails', 'dp_1']]),
          attention: attention({
            groups: [
              group('paused', 'Emails/send', 100, [cause('refused')]),
              group('paused', 'Orders/confirm', 1, [cause('refused')]),
            ],
            deployments: [
              deployment('dp_0', 'Emails', { succeeded: 1_000 }),
              deployment('dp_1', 'Emails', { paused: 100 }),
              deployment('dp_x', 'Orders', { paused: 1 }),
            ],
          }),
        }),
      ).toMatchObject([
        {
          severity: 'high',
          count: 101,
          details: [expect.any(String), 'only on the latest deployment'],
        },
      ]);
    });

    it('says when earlier deployments have some too', () => {
      expect(
        paused(52, { paused: 50, succeeded: 50 }, { paused: 2, succeeded: 98 }),
      ).toMatchObject({
        severity: 'high',
        details: [
          'All paused in the last hour',
          'more often on the latest deployment',
        ],
      });
    });

    it('blames no deployment when most of the invocations have none', () => {
      const details = (paused: number) =>
        rows({
          latestDeployments: new Map([['Orders', 'dp_new']]),
          attention: attention({
            groups: [group('paused', 'Orders/confirm', 100)],
            deployments: [
              {
                id: 'dp_new',
                service: 'Orders',
                isRegistered: true,
                byStatus: { paused },
              },
              {
                id: 'dp_old',
                service: 'Orders',
                isRegistered: true,
                byStatus: { succeeded: 100 },
              },
            ],
          }),
        })[0]?.details;

      expect(details(3)).toEqual(['All paused in the last hour']);
      expect(details(85)).toEqual(['All paused in the last hour']);
      expect(details(95)).toContain('only on the latest deployment');
      expect(details(100)).toEqual([
        'All paused in the last hour',
        'only on the latest deployment',
      ]);
    });

    it('compares deployments only for the handler behind the failures', () => {
      const failing = rows({
        latestDeployments: new Map([['Emails', 'dp_2']]),
        attention: attention({
          handlers: [
            handler('Emails/digest', {
              completed: 1_000,
              failed: 120,
              retainedCompleted: 1_000,
              retainedFailed: 120,
              causes: [cause('no template')],
            }),
            handler('Emails/send', {
              completed: 1_000,
              failed: 900,
              retainedCompleted: 1_000,
              retainedFailed: 900,
              causes: [cause('boom')],
            }),
          ],
          deployments: [
            {
              id: 'dp_1',
              service: 'Emails',
              isRegistered: true,
              byStatus: { failed: 120, succeeded: 880 },
            },
            {
              id: 'dp_2',
              service: 'Emails',
              isRegistered: true,
              byStatus: { failed: 900, succeeded: 100 },
            },
          ],
        }),
      });

      expect(failing.map(({ details }) => details)).toEqual([
        ['90% of 1,000 failed in the last hour'],
        ['12% of 1,000 failed in the last hour'],
      ]);
    });
  });

  it('keeps the same row when another handler joins the same error', () => {
    const id = (...targets: string[]) =>
      getProblems({
        attention: attention({
          groups: targets.map((target) =>
            group('backing-off', target, 10, [cause('refused')]),
          ),
        }),
      }).map((problem) => problem.id);

    expect(id('B/run', 'C/run')).toHaveLength(1);
    expect(id('A/run', 'B/run', 'C/run')).toEqual(id('B/run', 'C/run'));
  });

  it('ranks journal mismatches above ordinary errors and names them', () => {
    expect(
      rows({
        attention: attention({
          groups: [
            group('backing-off', 'Search/index', 900),
            group('backing-off', 'Agent/turn', 8, [
              cause('found a mismatch', { restateCode: 'RT0016' }),
            ]),
          ],
        }),
      }).map(({ severity, title }) => [severity, title]),
    ).toEqual([
      ['high', 'Journal mismatch'],
      ['medium', 'boom'],
    ]);
  });

  it.each([
    [
      { restateCode: 'RT0001', message: 'aborted (20s)' },
      'No response within the abort timeout (20s)',
    ],
    [
      {
        restateCode: 'RT0010',
        message: "error when calling 'http://api:9080/'",
      },
      'Network error calling http://api:9080',
    ],
    [{ message: '' }, 'No error message'],
  ])('names the cause %j', (overrides, title) => {
    expect(
      rows({
        attention: attention({
          groups: [group('paused', 'A/run', 1, [cause('', overrides)])],
        }),
      })[0]?.title,
    ).toBe(title);
  });

  it('puts old paused invocations after new ones', () => {
    expect(
      rows({
        attention: attention({
          groups: [
            group('paused', 'Imports/run', 5_000, [cause('old')], {
              recent: 0,
            }),
            group('paused', 'Reviews/publish', 3, [cause('new')], {
              recent: 1,
            }),
          ],
        }),
      }).map(({ title, details }) => [title, ...details]),
    ).toEqual([
      ['new', '1 paused in the last hour'],
      ['old', 'None paused in the last hour'],
    ]);
  });

  it('waits a minute before it shows a few backoffs', () => {
    const backoffs = (count: number, minutes: number) =>
      rows({
        attention: attention({
          groups: [
            group('backing-off', 'Rates/refresh', count, [
              cause('HTTP 503', { firstAt: ago(minutes) }),
            ]),
          ],
        }),
      }).length;

    expect(backoffs(4, 0.5)).toBe(0);
    expect(backoffs(4, 2)).toBe(1);
    expect(backoffs(5, 0.5)).toBe(1);
  });

  it('replaces retries of an unregistered deployment with one row for the deployment', () => {
    const sources = {
      attention: attention({
        groups: [
          group('backing-off', 'Exports/generate', 6, [
            cause('deployment not found', { restateCode: 'RT0011' }),
          ]),
        ],
        deployments: [
          {
            id: 'dp_gone',
            service: 'Exports',
            isRegistered: false,
            byStatus: { 'backing-off': 6, suspended: 14, succeeded: 900 },
          },
        ],
      }),
    };

    expect(rows(sources)).toEqual([
      {
        kind: 'deployment',
        severity: 'medium',
        title: 'Pinned to an unregistered deployment',
        details: ['dp_gone', '6 backing off, 14 suspended'],
        count: 20,
        targets: ['Exports'],
      },
    ]);
    expect(filters(getProblems(sources)[0])).toMatchObject({
      deployment: ['dp_gone'],
    });
  });

  describe('stopped work', () => {
    const busy = (overrides: Partial<Handler> = {}) =>
      handler('Shipments/dispatch', {
        completed: 500,
        retainedCompleted: 5_000,
        firstCompletedAt: hourAgo,
        lastCompletedAt: ago(10),
        usualRunMs: 2_000,
        ...runs(90, 10),
        ...overrides,
      });
    const dueFor = (
      minutes: number,
      blockedOn: Wait['blockedOn'] = 'unknown',
    ) =>
      waitingFor({
        Shipments: [{ blockedOn, invocations: 20, oldestDueAt: ago(minutes) }],
      });

    it('shows a handler that stopped completing its work', () => {
      expect(rows({ attention: attention({ handlers: [busy()] }) })).toEqual([
        {
          kind: 'stopped',
          severity: 'high',
          title: 'No completions for 10m',
          details: ['90 running', '5,000 completed before that'],
          count: 90,
          targets: ['Shipments/dispatch'],
        },
      ]);
    });

    it.each([
      ['it was quiet for a short time', { lastCompletedAt: ago(4) }],
      ['there is no work left', runs(2, 10)],
      ['the work has only just started', runs(90, 4)],
      ['its runs usually take that long', { usualRunMs: 6 * 60_000 }],
      ['nobody knows how long its runs take', { usualRunMs: undefined }],
      [
        'it rarely completes anything',
        { completed: 19, retainedCompleted: 19, usualRunMs: undefined },
      ],
    ])('stays silent when %s', (_, overrides) => {
      expect(
        rows({ attention: attention({ handlers: [busy(overrides)] }) }),
      ).toEqual([]);
    });

    it('explains the silence with the error or the lock behind it', () => {
      expect(
        rows({
          attention: attention({
            groups: [group('backing-off', 'Shipments/dispatch', 90)],
            handlers: [busy({ running: 0, runningByAge: [], due: 90 })],
          }),
        }),
      ).toMatchObject([
        {
          kind: 'backing-off',
          severity: 'high',
          details: ['No completions for 10m'],
        },
      ]);
      expect(
        rows({
          attention: attention({
            handlers: [busy({ running: 0, runningByAge: [], due: 90 })],
          }),
          waiting: waitingFor({
            Shipments: [
              {
                invocations: 90,
                holder: holder('Shipments/hold', 'suspended'),
                example: lock('Shipments/1'),
              },
            ],
          }),
        }).map(({ kind }) => kind),
      ).toEqual(['key']);
    });

    it('does not let a few or old paused invocations hide the silence', () => {
      const titles = (paused: Group) =>
        rows({
          attention: attention({
            groups: [paused],
            handlers: [busy({ ...runs(378, 10), due: 2_000 })],
          }),
        }).map(({ title, count }) => [title, count]);

      expect(
        titles(group('paused', 'Shipments/dispatch', 1, [cause('bad file')])),
      ).toEqual([
        ['No completions for 10m', 2_378],
        ['bad file', 1],
      ]);
      expect(
        titles(
          group('paused', 'Shipments/dispatch', 5_000, [cause('bad file')], {
            recent: 0,
          }),
        ),
      ).toEqual([
        ['No completions for 10m', 2_378],
        ['bad file', 5_000],
      ]);
    });

    it('mentions the silence in a row that covers several handlers', () => {
      const refused = [cause('connection refused')];
      expect(
        rows({
          attention: attention({
            groups: [
              group('backing-off', 'Shipments/dispatch', 90, refused),
              group('backing-off', 'Search/index', 10, refused),
            ],
            handlers: [busy({ running: 0, runningByAge: [], due: 90 })],
          }),
        }),
      ).toMatchObject([
        {
          severity: 'high',
          details: ['1 handler stopped completing'],
        },
      ]);
    });

    it('keeps the due work of other handlers next to a stopped one', () => {
      expect(
        rows({
          attention: attention({
            handlers: [busy(), handler('Shipments/report', { due: 500 })],
          }),
          waiting: waitingFor({
            Shipments: [
              { blockedOn: 'unknown', invocations: 500, oldestDueAt: ago(40) },
            ],
          }),
        }).map(({ kind, count }) => [kind, count]),
      ).toEqual([
        ['stopped', 90],
        ['waiting', 500],
      ]);
    });

    it('notices an hour without completions only when the whole hour was read', () => {
      const silent = busy({
        completed: 0,
        firstCompletedAt: undefined,
        lastCompletedAt: undefined,
        running: 0,
        runningSince: undefined,
        runningByAge: [],
        usualRunMs: undefined,
        due: 20,
      });
      expect(
        rows({
          attention: attention({ handlers: [silent] }),
          waiting: dueFor(20),
        }),
      ).toMatchObject([{ title: 'No completions in the last hour' }]);
      expect(
        rows({
          attention: attention({
            completedSince: ago(15),
            handlers: [silent],
          }),
          waiting: dueFor(20),
        }).map(({ kind }) => kind),
      ).toEqual(['waiting']);
      expect(
        rows({
          attention: attention({ handlers: [silent] }),
          waiting: dueFor(14),
        }).map(({ kind }) => kind),
      ).toEqual(['waiting']);
    });
  });

  describe('problems that last', () => {
    const HOUR = 60;
    const DAY = 24 * HOUR;
    const minutesUntil = (end: number) =>
      Array.from({ length: end - 10 }, (_, index) => index + 10);
    const changesOverTime = (
      minutes: number[],
      at: (minute: number) => ReturnType<typeof attention>,
    ) => {
      const changes: string[] = [];
      for (const minute of minutes) {
        const state = rows({ attention: at(minute) })
          .map(({ kind, severity }) => `${kind} ${severity}`)
          .join(', ');
        if (state !== changes.at(-1)?.split(': ')[1])
          changes.push(`${minute}m: ${state}`);
      }
      return changes;
    };

    const hung =
      ({
        perMinute,
        hanging,
        usualRunMs = 2_000,
        longestRunMs = usualRunMs,
      }: {
        perMinute: number;
        hanging: number;
        usualRunMs?: number;
        longestRunMs?: number;
      }) =>
      (minute: number) => {
        const completed = Math.floor(Math.max(0, HOUR - minute) * perMinute);
        const retained = Math.floor(Math.max(0, DAY - minute) * perMinute);
        return attention({
          handlers: [
            handler('Shipments/dispatch', {
              ...runs(hanging, minute),
              completed,
              retainedCompleted: retained,
              ...(completed > 0 && {
                firstCompletedAt: hourAgo,
                lastCompletedAt: ago(minute),
              }),
              ...(retained >= 20 && { usualRunMs, longestRunMs }),
            }),
          ],
        });
      };

    it.each([
      ['busy', { perMinute: 100, hanging: 400 }],
      ['steady', { perMinute: 5, hanging: 60 }],
      ['quiet', { perMinute: 0.5, hanging: 12 }],
    ])('keeps a hung %s handler for as long as it hangs', (_, options) => {
      const changes = changesOverTime(
        [...minutesUntil(23 * HOUR), DAY, 3 * DAY],
        hung(options),
      );

      expect(changes.map((change) => change.split(': ')[1])).toEqual(
        options.perMinute < 1
          ? ['', 'running-long medium', 'stopped high', 'running-long medium']
          : ['stopped high', 'running-long medium'],
      );
      expect(changes.at(-1)).toMatch(/^1440m/);
    });

    it('describes the hung handler during and after the first hour', () => {
      const at = hung({ perMinute: 5, hanging: 60 });

      expect(rows({ attention: at(45) })).toMatchObject([
        {
          title: 'No completions for 45m',
          details: ['60 running', '6,975 completed before that'],
        },
      ]);
      expect(rows({ attention: at(3 * HOUR) })).toMatchObject([
        {
          title: 'No completions in the last hour',
          details: ['60 running', '6,300 completed before that'],
        },
      ]);
    });

    it('keeps showing a few hung invocations', () => {
      const changes = changesOverTime(
        minutesUntil(23 * HOUR),
        hung({ perMinute: 5, hanging: 3 }),
      );

      expect(changes).toEqual(['10m: ', '15m: running-long medium']);
    });

    it('notices a stop although one earlier run took much longer', () => {
      const changes = changesOverTime(
        minutesUntil(23 * HOUR),
        hung({ perMinute: 5, hanging: 60, longestRunMs: 8 * HOUR * 60_000 }),
      );

      expect(changes).toEqual(['10m: stopped high']);
    });

    it('notices a stop while completions are read for less than five minutes', () => {
      expect(
        rows({
          attention: attention({
            completedSince: ago(4.9),
            handlers: [
              handler('Shipments/dispatch', {
                ...runs(300, 12),
                retainedCompleted: 50_000,
                usualRunMs: 2_000,
                longestRunMs: 2_000,
              }),
            ],
          }),
        }),
      ).toMatchObject([{ kind: 'stopped', count: 300 }]);
    });

    it('does not let one retrying call hide the hung ones', () => {
      expect(
        rows({
          attention: attention({
            groups: [group('retrying', 'Shipments/dispatch', 1)],
            handlers: [
              handler('Shipments/dispatch', {
                ...runs(50, 40),
                running: 51,
                completed: 400,
                retainedCompleted: 5_000,
                firstCompletedAt: hourAgo,
                lastCompletedAt: asOf,
                usualRunMs: 2_000,
                longestRunMs: 2_000,
              }),
            ],
          }),
        }).map(({ kind, count }) => [kind, count]),
      ).toEqual([
        ['running-long', 50],
        ['retrying', 1],
      ]);
    });

    it('stays silent about work that always takes long', () => {
      const changes = changesOverTime(
        minutesUntil(23 * HOUR),
        hung({ perMinute: 5, hanging: 60, usualRunMs: 100 * 60_000 }),
      );

      expect(changes).toEqual(['10m: ', '360m: stopped high']);
    });

    it('stays silent between the waves of a slow handler with a long queue', () => {
      expect(
        rows({
          attention: attention({
            handlers: [
              handler('Reports/build', {
                ...runs(60, 17),
                due: 500,
                completed: 120,
                retainedCompleted: 2_000,
                firstCompletedAt: ago(48),
                lastCompletedAt: ago(17),
                usualRunMs: 20 * 60_000,
              }),
            ],
          }),
          waiting: waitingFor({
            Reports: [
              { blockedOn: 'unknown', invocations: 500, oldestDueAt: ago(200) },
            ],
          }),
        }).map(({ kind }) => kind),
      ).not.toContain('stopped');
    });

    it('stays silent about the slow part of a batch', () => {
      expect(
        rows({
          attention: attention({
            handlers: [
              handler('Imports/run', {
                ...runs(80, 7),
                completed: 920,
                retainedCompleted: 3_920,
                firstCompletedAt: ago(8),
                lastCompletedAt: ago(7),
                usualRunMs: 30 * 60_000,
                longestRunMs: 30 * 60_000,
              }),
            ],
          }),
        }),
      ).toEqual([]);
    });

    it('does not blame healthy runs for one that is stuck', () => {
      const [problem] = rows({
        attention: attention({
          handlers: [
            handler('Reports/build', {
              ...runs(150, 50),
              running: 151,
              runningSince: ago(600),
              runningByAge: [
                { olderThanMs: 5 * 60_000, count: 151 },
                { olderThanMs: 30 * 60_000, count: 151 },
                { olderThanMs: HOUR * 60_000, count: 1 },
                { olderThanMs: 6 * HOUR * 60_000, count: 1 },
                { olderThanMs: 12 * HOUR * 60_000, count: 0 },
                { olderThanMs: DAY * 60_000, count: 0 },
              ],
              retainedCompleted: 400,
              usualRunMs: 2 * HOUR * 60_000,
              longestRunMs: 2.5 * HOUR * 60_000,
            }),
          ],
        }),
      });

      expect(problem).toMatchObject({
        kind: 'running-long',
        title: 'Running for 6h or more',
        details: ['1 of 151 running'],
        count: 1,
      });
    });

    it('does not count new work as waiting because of one old run', () => {
      const kinds = (waiting: ReturnType<typeof waitingFor> | undefined) =>
        rows({
          attention: attention({
            handlers: [
              handler('Shipments/dispatch', {
                ...runs(1, 40),
                due: 200,
                completed: 500,
                retainedCompleted: 5_000,
                firstCompletedAt: hourAgo,
                lastCompletedAt: ago(10),
                usualRunMs: 2_000,
              }),
            ],
          }),
          waiting,
        }).map(({ kind }) => kind);
      const atWait = (minutes: number) =>
        kinds(
          waitingFor({
            Shipments: [
              {
                blockedOn: 'unknown',
                invocations: 200,
                oldestDueAt: ago(minutes),
              },
            ],
          }),
        );

      expect(atWait(1)).not.toContain('stopped');
      expect(atWait(6)).toContain('stopped');
      expect(kinds(waitingFor({}))).not.toContain('stopped');
      expect(kinds(undefined)).toContain('stopped');
    });

    it('still reports due work that nothing completes when the usual pace is unknown', () => {
      expect(
        rows({
          attention: attention({
            handlers: [
              handler('Shipments/dispatch', {
                ...runs(4, 180),
                due: 200,
                retainedCompleted: 500,
              }),
            ],
          }),
        }),
      ).toMatchObject([
        { title: 'No completions in the last hour', severity: 'high' },
      ]);
    });

    it('keeps an outage on top for as long as it lasts', () => {
      const perMinute = 40;
      const changes = changesOverTime(minutesUntil(2 * DAY), (minute) =>
        attention({
          handlers: [
            handler('Emails/send', {
              completed: HOUR * perMinute,
              failed: Math.min(HOUR, minute) * perMinute,
              retainedCompleted: DAY * perMinute,
              retainedFailed: Math.min(DAY, minute) * perMinute,
              causes: [cause('locale is undefined')],
            }),
          ],
        }),
      );

      expect(changes).toEqual(['10m: failing high']);
    });
  });

  it('keeps unexplained waiting work next to a stopped handler and a held key', () => {
    const sources = (due: number) => ({
      attention: attention({
        handlers: [
          handler('Cart/add', {
            ...runs(90, 20),
            usualRunMs: 2_000,
            due,
            completed: 100,
            retainedCompleted: 100,
            firstCompletedAt: ago(40),
            lastCompletedAt: ago(20),
          }),
          handler('Cart/clear', { due: 200 - due }),
        ],
      }),
      waiting: waitingFor({
        Cart: [
          {
            invocations: 100,
            holder: holder('Cart/add', 'running'),
            example: lock('Cart/1'),
          },
          { blockedOn: 'unknown', invocations: 100 },
        ],
      }),
    });
    const counts = (due: number) =>
      rows(sources(due))
        .map(({ kind, count }) => [kind, count])
        .sort();

    expect(counts(100)).toEqual([
      ['key', 100],
      ['stopped', 90],
      ['waiting', 100],
    ]);
    expect(counts(200)).toEqual([
      ['key', 100],
      ['stopped', 190],
    ]);
  });

  it('opens the keys with moving queues and names the same one in every order', () => {
    const waits = ['b', 'a'].map((key) => ({
      invocations: 106,
      queueId: `vq_${key}`,
      holder: holder('acme.Inventory/recount', 'running', ago(1)),
      example: lock(`acme.Inventory/${key}`),
    }));
    for (const blocked of [waits, waits.toReversed()]) {
      const [problem] = getProblems({
        waiting: waitingFor({ 'acme.Inventory': blocked }),
      });

      expect(problem).toMatchObject({
        title: 'Long queues for 2 keys',
        details: ['106 waiting for acme.Inventory/a', 'the queue is moving'],
      });
      expect(getProblemHref(problem as Problem, '/ui')).toBe(
        '/ui/virtual-objects?service=acme.Inventory&sort_field=inbox&sort_order=DESC',
      );
    }

    const [unregistered] = getProblems({
      waiting: waitingFor({ 'acme.Inventory': waits }),
      latestDeployments: new Map(),
    });
    expect(filters(unregistered)).toEqual({
      pathname: '/ui/invocations',
      status: ['new', 'scheduled', 'ready', 'yielded'],
      target_service_name: ['acme.Inventory'],
    });
  });

  it('shows runs that take much longer than the ones before them', () => {
    const long = (longestRunMs?: number, minutes = 40) =>
      rows({
        attention: attention({
          handlers: [
            handler('Backfill/run', {
              ...runs(2, minutes),
              running: 4,
              completed: 300,
              firstCompletedAt: hourAgo,
              lastCompletedAt: asOf,
              usualRunMs: longestRunMs && 2_000,
              longestRunMs,
            }),
          ],
        }),
      });

    expect(long(undefined)).toEqual([]);
    expect(long(25 * 60_000)).toEqual([]);
    expect(long(2_000)).toMatchObject([
      {
        kind: 'running-long',
        title: 'Running for 15m or more',
        details: ['2 of 4 running', '300 others completed in the last hour'],
      },
    ]);
    expect(long(25 * 60_000, 70)).toMatchObject([
      { title: 'Running for 1h or more' },
    ]);
    expect(long(undefined, 1_500)).toMatchObject([
      { title: 'Running for 1d or more' },
    ]);
  });
});

describe('getVisibleProblems', () => {
  const problems = (length: number) =>
    getProblems({
      attention: attention({
        groups: Array.from({ length }, (_, index) =>
          group('paused', `Tenant${index}/sync`, 1, [cause(`error ${index}`)]),
        ),
      }),
    });

  it('shows ten rows, or eight and a button', () => {
    expect(getVisibleProblems(problems(10), 8)).toHaveLength(10);
    expect(getVisibleProblems(problems(11), 8)).toHaveLength(8);
    expect(getVisibleProblems(problems(11), 108)).toHaveLength(11);
  });
});

describe('getProblemIssues', () => {
  it('gives each affected service the same problems, without the low ones', () => {
    const problems = getProblems({
      attention: attention({
        groups: [
          group('paused', 'A/run', 5, [cause('refused')]),
          group('paused', 'B/run', 5, [cause('refused')]),
        ],
      }),
      waiting: waitingFor({
        C: [{ blockedOn: 'limit-key-concurrency', invocations: 2 }],
      }),
    });
    const issues = getProblemIssues(problems, '/ui');

    expect([...issues.keys()].sort()).toEqual(['A', 'B']);
    expect(issues.get('B')).toEqual([
      {
        kind: 'problem',
        severity: 'low',
        label: 'Paused: refused',
        href: getProblemHref(problems[0] as Problem, '/ui'),
      },
    ]);
  });
});
