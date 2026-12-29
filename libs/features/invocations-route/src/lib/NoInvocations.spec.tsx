import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ComponentProps } from 'react';
import { NoInvocations } from './NoInvocations';

type Filters = ComponentProps<typeof NoInvocations>['filters'];

const status = (...value: string[]) =>
  ({
    field: 'status',
    type: 'STRING_LIST',
    operation: 'IN',
    value,
  }) as Filters[number];
const key = {
  field: 'target_service_key',
  type: 'STRING',
  operation: 'EQUALS',
  value: 'cart-1',
} as Filters[number];

function renderEmpty(filters: Filters, totalInAnyStatus?: number) {
  render(
    <MemoryRouter>
      <NoInvocations
        filters={filters}
        totalInAnyStatus={totalInAnyStatus}
        allInvocationsHref="/invocations?sort_field=created_at"
      />
    </MemoryRouter>,
  );
  return {
    title: screen.getByRole('heading').textContent,
    link: screen.queryByRole('link')?.textContent,
  };
}

it('names the only status that was searched and says how many others exist', () => {
  expect(renderEmpty([status('running')], 1)).toEqual({
    title: 'Nothing is running',
    link: 'Show all invocations',
  });
  expect(screen.getByText('1 invocation has a different status.')).toBeTruthy();
});

it('leaves out the total while it is unknown', () => {
  expect(renderEmpty([status('running')]).title).toBe('Nothing is running');
  expect(screen.queryByText(/different status/)).toBeNull();
});

it.each<[string, Filters]>([
  ['several statuses', [status('running', 'paused')]],
  ['a status and a key', [status('running'), key]],
  ['a key', [key]],
])('offers to clear %s', (_, filters) => {
  expect(renderEmpty(filters, 12)).toEqual({
    title: 'No invocations match these filters',
    link: 'Clear filters',
  });
});

it.each<[string, Filters, number | undefined]>([
  ['without filters', [], undefined],
  ['when no status has any', [status('running')], 0],
])('says there are no invocations yet %s', (_, filters, total) => {
  expect(renderEmpty(filters, total)).toEqual({
    title: 'No invocations yet',
    link: undefined,
  });
});

it('still offers to clear another filter when nothing matches it', () => {
  expect(renderEmpty([key], 0).link).toBe('Clear filters');
});
