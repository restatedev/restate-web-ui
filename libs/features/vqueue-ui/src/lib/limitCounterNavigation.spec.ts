import { describe, expect, it } from 'vitest';
import { limitCountersForRuleHref } from './limitCounterNavigation';

describe('limitCountersForRuleHref', () => {
  it.each([
    ['', 'acme.eu/*', ''],
    ['/scopes/acme.eu', 'acme.eu/*', '/scopes/acme.eu'],
    ['/scopes/acme.eu', '*/team', '/scopes/acme.eu'],
    ['/scopes/acme.eu', 'globex/*', ''],
  ])('from %j to the counters of %s', (baseUrl, pattern, expected) => {
    expect(limitCountersForRuleHref(baseUrl, pattern)).toBe(
      `${expected}/flow-control/counters?${new URLSearchParams({ rule: `rule:${pattern}` })}`,
    );
  });
});
