import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { renderIntrospectionCell } from './IntrospectionCell';

vi.mock('@restate/features-invocation-route', () => ({
  InvocationId: ({ id }: { id: string }) => (
    <a href={`/invocations/${id}`}>{id}</a>
  ),
}));

vi.mock('@restate/ui-table', () => ({
  Cell: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

describe('renderIntrospectionCell', () => {
  it('links invocation ids to their invocation', () => {
    const id = 'inv_18cx8m8ncFOM6d69099obI7DZNDIG1ex2x';
    render(renderIntrospectionCell('id', { id }));

    expect(screen.getByRole('link', { name: id }).getAttribute('href')).toBe(
      `/invocations/${id}`,
    );
  });

  it('shows canonical ids as text, since no invocation has that id', () => {
    const canonicalId = 'inv_18cx8m8ncFOM6d69099obI7DZNDIG1ex2x_1131574';
    render(
      renderIntrospectionCell('canonical_id', { canonical_id: canonicalId }),
    );

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(canonicalId)).toBeTruthy();
  });

  it('shows plain values exactly as stored', () => {
    render(
      <>
        {renderIntrospectionCell('price', { price: '1.50' }, 'plain')}
        {renderIntrospectionCell('big', { big: '9007199254740993' }, 'plain')}
        {renderIntrospectionCell('name', { name: 'dp_123' }, 'plain')}
      </>,
    );

    expect(screen.getByText('1.50')).toBeTruthy();
    expect(screen.getByText('9007199254740993')).toBeTruthy();
    expect(screen.getByText('dp_123')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('still links invocation ids in plain values', () => {
    const id = 'inv_18cx8m8ncFOM6d69099obI7DZNDIG1ex2x';
    render(renderIntrospectionCell('turn_id', { turn_id: id }, 'plain'));

    expect(screen.getByRole('link', { name: id })).toBeTruthy();
  });
});
