import { expect, it } from 'vitest';
import { rememberTabSearch } from './FlowControlPage';
it('remembers only list state when switching tabs', () => {
  expect(
    rememberTabSearch(
      '?sort=counter%3Aascending&rule=all&filter_scope=demo&new_rule=true&delete=true',
    ),
  ).toBe('?sort=counter%3Aascending&rule=all&filter_scope=demo');
  expect(rememberTabSearch('?dialog=true')).toBe('');
});
