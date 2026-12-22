import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { RailNav, RailNavPicker, type RailNavGroup } from './RailNav';

function groupOf(count: number): RailNavGroup {
  return {
    id: 'virtual-objects',
    title: 'Virtual Objects',
    items: Array.from({ length: count }, (_, index) => ({
      id: `Service${index}`,
      label: `Service${index}`,
      href: `?service=Service${index}`,
    })),
  };
}

function renderNav(groups: RailNavGroup[], selectedId?: string) {
  return render(
    <MemoryRouter>
      <RailNav
        groups={groups}
        selectedId={selectedId}
        searchLabel="Find a service"
      />
    </MemoryRouter>,
  );
}

describe('RailNav', () => {
  it('marks the selected service as the current page', () => {
    renderNav([groupOf(3)], 'Service1');
    expect(
      screen
        .getByRole('link', { name: 'Service1' })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen
        .getByRole('link', { name: 'Service0' })
        .getAttribute('aria-current'),
    ).toBeNull();
  });

  it('shows the search button only from 8 services', () => {
    const { unmount } = renderNav([groupOf(7)]);
    expect(screen.queryByRole('button', { name: 'Find a service' })).toBeNull();
    unmount();
    renderNav([groupOf(8)]);
    expect(screen.getByRole('button', { name: 'Find a service' })).toBeTruthy();
  });

  it('keeps the active selection discoverable through search', async () => {
    const user = userEvent.setup();
    renderNav([groupOf(10)], 'Service5');
    await user.click(screen.getByRole('button', { name: 'Find a service' }));
    await user.type(screen.getByRole('searchbox'), 'Service2');
    await user.click(
      screen.getByRole('button', { name: /1 selected outside search/ }),
    );
    expect(
      screen
        .getByRole('link', { name: 'Service5' })
        .getAttribute('aria-current'),
    ).toBe('page');
  });

  it('filters the list by the search text', async () => {
    const user = userEvent.setup();
    renderNav([groupOf(12)]);
    await user.click(screen.getByRole('button', { name: 'Find a service' }));
    await user.type(
      screen.getByRole('searchbox', { name: 'Find a service' }),
      'service1',
    );
    const nav = screen.getByRole('navigation', { name: 'Virtual Objects' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Service1', 'Service10', 'Service11']);
  });

  it('says when nothing matches', async () => {
    const user = userEvent.setup();
    renderNav([groupOf(8)]);
    await user.click(screen.getByRole('button', { name: 'Find a service' }));
    await user.type(
      screen.getByRole('searchbox', { name: 'Find a service' }),
      'cart',
    );
    expect(screen.getByText('Nothing matches “cart”')).toBeTruthy();
  });

  it('moves focus with the arrow keys without following the link', () => {
    renderNav([groupOf(3)], 'Service0');
    const first = screen.getByRole('link', { name: 'Service0' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getByRole('link', { name: 'Service1' }),
    );
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute('aria-current')).toBe('page');
  });

  it('shows only the groups with matches while searching', async () => {
    const user = userEvent.setup();
    renderNav([
      groupOf(8),
      {
        id: 'workflows',
        title: 'Workflows',
        items: [{ id: 'Refund', label: 'Refund', href: '?service=Refund' }],
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Find a service' }));
    await user.type(
      screen.getByRole('searchbox', { name: 'Find a service' }),
      'refund',
    );
    expect(
      screen.queryByRole('navigation', { name: 'Virtual Objects' }),
    ).toBeNull();
    expect(screen.getByRole('link', { name: 'Refund' })).toBeTruthy();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
  });

  it('hides groups without services', () => {
    renderNav([groupOf(2), { id: 'workflows', title: 'Workflows', items: [] }]);
    expect(screen.queryByRole('navigation', { name: 'Workflows' })).toBeNull();
  });

  describe('with nested items', () => {
    const STATUSES: RailNavGroup[] = [
      {
        id: 'status',
        title: 'Status',
        items: [
          { id: 'all', label: 'All statuses', href: '?' },
          { id: 'open', label: 'Not completed', href: '?status=open' },
          {
            id: 'running',
            label: 'Running',
            href: '?status=running',
            isNested: true,
          },
          {
            id: 'paused',
            label: 'Paused',
            href: '?status=paused',
            isNested: true,
          },
          { id: 'completed', label: 'Completed', href: '?status=completed' },
          {
            id: 'failed',
            label: 'Failed',
            href: '?status=failed',
            isNested: true,
          },
        ],
      },
    ];
    const statusNav = (selectedId: string) => (
      <MemoryRouter>
        <RailNav groups={STATUSES} selectedId={selectedId} />
      </MemoryRouter>
    );
    const shownLabels = () =>
      screen.getAllByRole('link').map(({ textContent }) => textContent);

    it('keeps them closed until their parent is opened', async () => {
      render(statusNav('all'));
      expect(shownLabels()).toEqual([
        'All statuses',
        'Not completed',
        'Completed',
      ]);
      await userEvent.click(
        screen.getByRole('button', { name: 'Expand Completed' }),
      );
      expect(shownLabels()).toEqual([
        'All statuses',
        'Not completed',
        'Completed',
        'Failed',
      ]);
    });

    it('opens the parent of the selection and leaves it open', () => {
      const { rerender } = render(statusNav('failed'));
      expect(shownLabels()).toContain('Failed');
      expect(shownLabels()).not.toContain('Running');
      rerender(statusNav('open'));
      expect(shownLabels()).toContain('Running');
      rerender(statusNav('all'));
      expect(shownLabels()).toContain('Running');
      expect(shownLabels()).toContain('Failed');
    });

    it('never hides the selected item', async () => {
      render(statusNav('running'));
      await userEvent.click(
        screen.getByRole('button', { name: 'Collapse Not completed' }),
      );
      expect(shownLabels()).toContain('Running');
      expect(shownLabels()).not.toContain('Paused');
    });
  });
});

describe('RailNavPicker', () => {
  it('checks an “all” item whose id is empty', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <RailNavPicker
          aria-label="Service"
          selectedId=""
          groups={[
            {
              id: 'services',
              title: 'Services',
              items: [
                { id: '', label: 'All services', href: '?' },
                { id: 'Cart', label: 'Cart', href: '?service=Cart' },
              ],
            },
          ]}
        />
      </MemoryRouter>,
    );

    await user.click(
      screen.getByRole('button', { name: 'Service: All services' }),
    );

    expect(
      screen
        .getByRole('menuitemradio', { name: 'All services' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen
        .getByRole('menuitemradio', { name: 'Cart' })
        .getAttribute('aria-checked'),
    ).toBe('false');
  });
});
