import { render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { InvocationResults } from './InvocationResults';

type Summary = ComponentProps<typeof InvocationResults>['summary'];

function summaryOf({
  running,
  filter = 'all',
  isLoading = false,
}: {
  running: number;
  filter?: string;
  isLoading?: boolean;
}) {
  return {
    byStage: [],
    byStatus: [{ name: 'running', count: running, statuses: ['running'] }],
    queryKeys: [[filter]],
    isLoading,
    isBreakdownLoading: () => false,
    isBreakdownError: () => false,
  } as unknown as Summary;
}

function renderResults(first: Summary) {
  const results = (summary: Summary) => (
    <MemoryRouter>
      <InvocationResults
        table={null}
        summary={summary}
        services={{
          entries: [
            {
              id: 'Cart',
              name: 'Cart',
              badge: { count: String(summary.byStatus[0]?.count) },
            },
          ],
          isLoading: summary.isLoading,
        }}
        searchParams={new URLSearchParams()}
      />
    </MemoryRouter>
  );
  const { container, rerender } = render(results(first));
  return {
    show: (summary: Summary) => rerender(results(summary)),
    rollingCounts: () =>
      container.querySelectorAll('.animate-rollDigit').length,
  };
}

describe('InvocationResults', () => {
  it('rolls the counts that a refresh changed', () => {
    const { show, rollingCounts } = renderResults(summaryOf({ running: 12 }));
    show(summaryOf({ running: 13 }));
    expect(rollingCounts()).toBe(3);
  });

  it('switches the counts at once when the filters change', () => {
    const { show, rollingCounts } = renderResults(summaryOf({ running: 12 }));
    show(summaryOf({ running: 13, filter: 'Cart' }));
    expect(rollingCounts()).toBe(0);
  });

  it('switches the counts at once when the new filters had to load', () => {
    const { show, rollingCounts } = renderResults(summaryOf({ running: 12 }));
    show(summaryOf({ running: 0, filter: 'Cart', isLoading: true }));
    show(summaryOf({ running: 13, filter: 'Cart' }));
    expect(rollingCounts()).toBe(0);
    show(summaryOf({ running: 14, filter: 'Cart' }));
    expect(rollingCounts()).toBe(3);
  });
});
