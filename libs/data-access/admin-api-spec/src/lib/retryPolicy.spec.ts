import { countAttempts, resolveRetryPolicy } from './retryPolicy.js';

const service = {
  retry_policy: {
    initial_interval: '500ms',
    exponentiation_factor: 2,
    max_attempts: 70,
    max_interval: '1m',
    on_max_attempts: 'Pause' as const,
  },
  handlers: [
    { name: 'run', retry_policy: { max_attempts: null } },
    {
      name: 'charge',
      retry_policy: { max_attempts: 5, on_max_attempts: 'Kill' as const },
    },
  ],
};

describe('resolveRetryPolicy', () => {
  it('uses the service policy when the handler has no overrides', () => {
    expect(resolveRetryPolicy(service, 'run')).toEqual({
      initialInterval: '500ms',
      maxInterval: '1m',
      exponentiationFactor: 2,
      maxAttempts: 70,
      onMaxAttempts: 'Pause',
    });
  });

  it('lets each handler field override the service field', () => {
    expect(resolveRetryPolicy(service, 'charge')).toMatchObject({
      initialInterval: '500ms',
      maxAttempts: 5,
      onMaxAttempts: 'Kill',
    });
  });

  it('has no attempt limit when the service has none', () => {
    expect(
      resolveRetryPolicy(
        { retry_policy: { ...service.retry_policy, max_attempts: null } },
        'run',
      )?.maxAttempts,
    ).toBeUndefined();
  });

  it('is unknown when the server does not report a service policy', () => {
    expect(resolveRetryPolicy({ handlers: [] }, 'run')).toBeUndefined();
    expect(resolveRetryPolicy(undefined, 'run')).toBeUndefined();
  });
});

describe('countAttempts', () => {
  it('adds the retries that never left the running attempt', () => {
    expect(countAttempts({ starts: 68, retries: 69, backoffs: 67 })).toBe(70);
    expect(countAttempts({ starts: 3 })).toBe(3);
    expect(countAttempts({ starts: 2, retries: 1, backoffs: 3 })).toBe(2);
  });
});
