import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { VirtualObjectInstanceTarget } from './VirtualObjectInstanceTarget';

describe('VirtualObjectInstanceTarget', () => {
  it('uses compact connected geometry outside headers', () => {
    const { container } = render(
      <MemoryRouter>
        <VirtualObjectInstanceTarget
          identity={{ service: 'Counter', key: 'user-1', scope: 'tenant-a' }}
          showService={false}
        />
      </MemoryRouter>,
    );

    const group = container.querySelector('[data-chip-group]');
    expect(group?.getAttribute('class')).toContain(
      '[&_[data-chip]]:[--chip-height:1.5rem]',
    );
    expect(group?.getAttribute('class')).toContain(
      '[&>[data-chip]:not(:first-child)]:-ml-0.5',
    );
  });

  it('retains larger header geometry', () => {
    const { container } = render(
      <MemoryRouter>
        <VirtualObjectInstanceTarget
          identity={{ service: 'Counter', key: 'user-1', scope: 'tenant-a' }}
          variant="header"
        />
      </MemoryRouter>,
    );

    const group = container.querySelector('[data-chip-group]');
    expect(group?.getAttribute('class')).toContain(
      '[&_[data-chip]]:[--chip-height:1.75rem]',
    );
    expect(group?.getAttribute('class')).not.toContain(
      '[&_[data-chip]]:[--chip-height:1.5rem]',
    );
  });

  it('keeps the end of a long key', () => {
    render(
      <MemoryRouter>
        <VirtualObjectInstanceTarget
          identity={{
            service: 'Counter',
            key: '7714f07a-5fce-46d5-979e-a6ba8b655411',
          }}
          density="tight"
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('55411')).toBeTruthy();
  });

  it('can cut a short key too', () => {
    render(
      <MemoryRouter>
        <VirtualObjectInstanceTarget
          identity={{ service: 'Counter', key: 'acct-1003' }}
          density="tight"
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByText('acct-1003').closest('[data-truncate-tooltip]')
        ?.parentElement?.className,
    ).toContain('text-ellipsis');
  });
});
