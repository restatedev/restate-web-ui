import { render, renderHook } from '@testing-library/react';
import { useWorktreeTitle } from './useWorktreeTitle';

describe('useWorktreeTitle', () => {
  beforeEach(() => {
    document.title = 'Restate';
  });

  it('adds the branch to the title', () => {
    renderHook(() => useWorktreeTitle('feature'));
    expect(document.title).toBe('feature · Restate');
  });

  it('adds it again when a route changes the title', async () => {
    renderHook(() => useWorktreeTitle('feature'));
    document.title = 'Rules · Restate';
    await vi.waitFor(() =>
      expect(document.title).toBe('feature · Rules · Restate'),
    );
  });

  it('adds it again when React updates the title of an open page', async () => {
    function Page({ title }: { title: string }) {
      useWorktreeTitle('feature');
      return <title>{title}</title>;
    }
    const { rerender } = render(<Page title="inv_1 · Restate" />);
    expect(document.title).toBe('feature · inv_1 · Restate');
    rerender(<Page title="Orders/checkout · Restate" />);
    await vi.waitFor(() =>
      expect(document.title).toBe('feature · Orders/checkout · Restate'),
    );
  });

  it('leaves the title alone without a branch', () => {
    renderHook(() => useWorktreeTitle(''));
    expect(document.title).toBe('Restate');
  });
});
