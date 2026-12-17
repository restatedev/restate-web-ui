import { expect, it } from 'vitest';
import { keyInvocationsHref } from './invocation-links.js';
it.each([undefined, 'eu / west'])(
  'preserves the service, key and scope %s',
  (scope) => {
    const url = new URL(
      keyInvocationsHref('/env', { service: 'a.b', key: 'a / +&', scope }),
      'http://localhost',
    );
    expect(url.pathname).toBe('/env/invocations');
    const clause = (key: string) =>
      JSON.parse(url.searchParams.get('filter_' + key)!);
    expect(clause('target_service_name')).toEqual({
      operation: 'IN',
      value: ['a.b'],
    });
    expect(clause('target_service_key')).toEqual({
      operation: 'EQUALS',
      value: 'a / +&',
    });
    expect(clause('scope')).toEqual(
      scope ? { operation: 'EQUALS', value: scope } : { operation: 'IS NULL' },
    );
  },
);
