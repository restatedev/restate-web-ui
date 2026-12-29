import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { JournalContextProvider } from '../JournalContext';
import { COMPACT_DETAIL } from '../useJournalDetail';
import { ExpandInvocationButton } from './ExpandInvocationButton';

type ProviderProps = ComponentProps<typeof JournalContextProvider>;

const addInvocationId = vi.fn();
const removeInvocationId = vi.fn();

function journal(props: Partial<ProviderProps>) {
  return (
    <JournalContextProvider
      invocationIds={['inv_parent']}
      addInvocationId={addInvocationId}
      removeInvocationId={removeInvocationId}
      start={0}
      end={1}
      dataUpdatedAt={0}
      isLive={false}
      detail={COMPACT_DETAIL}
      {...props}
    >
      <ExpandInvocationButton
        invocationId="inv_child"
        parentInvocationId="inv_parent"
      />
    </JournalContextProvider>
  );
}

describe('ExpandInvocationButton', () => {
  it('follows the expansion state of its own invocation', () => {
    const { rerender, container } = render(journal({}));

    fireEvent.click(screen.getByRole('button', { name: 'Expand invocation' }));
    expect(addInvocationId).toHaveBeenCalledWith('inv_child');

    rerender(
      journal({
        invocationIds: ['inv_parent', 'inv_child'],
        isPending: { inv_child: true },
      }),
    );
    expect(container.querySelector('.animate-logoRun')).not.toBeNull();

    rerender(journal({ invocationIds: ['inv_parent', 'inv_child'] }));
    expect(container.querySelector('.animate-logoRun')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse invocation' }),
    );
    expect(removeInvocationId).toHaveBeenCalledWith('inv_child');

    rerender(
      journal({
        invocationIds: ['inv_parent', 'inv_child'],
        error: { inv_child: new Error('failed to load') },
      }),
    );
    expect(screen.queryByRole('button', { name: /invocation/ })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('opens the error when the invocation the user expanded fails to load', () => {
    const { rerender } = render(journal({}));
    fireEvent.click(screen.getByRole('button', { name: 'Expand invocation' }));

    const invocationIds = ['inv_parent', 'inv_child'];
    rerender(journal({ invocationIds, isPending: { inv_child: true } }));
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(
      journal({
        invocationIds,
        error: { inv_child: new Error('failed to load') },
      }),
    );
    expect(screen.getByRole('dialog').textContent).toContain('failed to load');

    const icon = screen.getByRole('button', { name: 'Show error' });
    fireEvent.pointerDown(icon);
    fireEvent.click(icon);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the error closed when a loaded invocation fails later', () => {
    const { rerender } = render(journal({}));
    fireEvent.click(screen.getByRole('button', { name: 'Expand invocation' }));

    const invocationIds = ['inv_parent', 'inv_child'];
    rerender(journal({ invocationIds, isPending: { inv_child: true } }));
    rerender(journal({ invocationIds }));
    rerender(
      journal({
        invocationIds,
        error: { inv_child: new Error('failed to load') },
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show error' })).toBeTruthy();
  });

  it('keeps a dismissed error closed when the invocation is fetched again', () => {
    const { rerender } = render(journal({}));
    fireEvent.click(screen.getByRole('button', { name: 'Expand invocation' }));

    const invocationIds = ['inv_parent', 'inv_child'];
    const pending = { invocationIds, isPending: { inv_child: true } };
    const failed = {
      invocationIds,
      error: { inv_child: new Error('failed to load') },
    };
    rerender(journal(pending));
    rerender(journal(failed));
    rerender(journal(pending));
    expect(screen.getByRole('dialog')).toBeTruthy();

    rerender(journal(failed));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(journal(pending));
    rerender(journal(failed));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show error' })).toBeTruthy();
  });

  it('opens the error only for the invocation expanded last', () => {
    const { rerender } = render(journal({}));
    fireEvent.click(screen.getByRole('button', { name: 'Expand invocation' }));

    const invocationIds = ['inv_parent', 'inv_child', 'inv_expanded_later'];
    rerender(journal({ invocationIds, isPending: { inv_child: true } }));
    rerender(
      journal({
        invocationIds,
        error: { inv_child: new Error('failed to load') },
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show error' })).toBeTruthy();
  });

  it('warns instead of expanding an invocation shown earlier in the tree', () => {
    render(journal({ invocationIds: ['inv_child', 'inv_parent'] }));

    expect(screen.queryByRole('button', { name: /invocation/ })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
