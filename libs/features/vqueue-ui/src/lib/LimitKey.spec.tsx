import { render, screen } from '@testing-library/react';
import { LimitKey } from './LimitKey';

describe('LimitKey', () => {
  it('renders hierarchical levels as adjacent segments in one copyable chip', () => {
    const { container } = render(<LimitKey value="team/customer-1" />);

    expect(screen.getByText('team')).toBeTruthy();
    expect(screen.getByText('customer-1')).toBeTruthy();
    expect(screen.getByRole('button')).toBeTruthy();
    expect(
      Array.from(container.querySelectorAll('[data-chip-segment]')).map(
        (segment) => segment.textContent,
      ),
    ).toEqual(['team', 'customer-1']);
    expect(container.querySelectorAll('[data-chip]')).toHaveLength(1);
    expect(container.querySelector('[data-limit-key-icon]')).toBeTruthy();
    expect(
      container
        .querySelector('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).not.toContain('min-w-20');
    expect(
      container.querySelector('[data-chip-root]')?.getAttribute('class'),
    ).toContain('[&>[data-chip-segment]:last-child]:shrink-[2]');
    expect(
      container
        .querySelector('[data-limit-key]')
        ?.getAttribute('data-limit-key'),
    ).toBe('team/customer-1');
  });

  it('renders the table presentation without a separate copy button', () => {
    const { container } = render(
      <LimitKey value="team/customer-1" variant="table" />,
    );

    expect(container.querySelectorAll('[data-chip]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-chip-segment]')).toHaveLength(2);
    expect(container.querySelector('[data-chip]')?.classList).toContain(
      '[--chip-height:var(--chip-height-sm,1.25rem)]',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders a single-level limit key as one chip', () => {
    const { container } = render(<LimitKey value="team" />);

    expect(container.querySelectorAll('[data-chip]')).toHaveLength(1);
    expect(screen.getByText('team')).toBeTruthy();
    expect(screen.getByRole('button')).toBeTruthy();
  });

  it('uses compact right padding after a nested trailing chevron', () => {
    const { container } = render(
      <LimitKey value="team/customer-1" showChevron showCopy={false} />,
    );
    const segments = container.querySelectorAll('[data-chip-segment-inner]');

    expect(container.querySelector('.lucide-chevron-right')).toBeTruthy();
    expect(segments.item(1).getAttribute('class')).toContain('pr-1');
  });

  it('angles the left edge when it follows a scope', () => {
    const { container } = render(
      <LimitKey
        value="team/customer-1"
        relationship="scope"
        showCopy={false}
      />,
    );

    expect(
      container.querySelector('[data-chip-root]')?.getAttribute('class'),
    ).toContain('rounded-l-[3px]');
    expect(
      container
        .querySelector('[data-limit-key]')
        ?.getAttribute('data-limit-key-relationship'),
    ).toBe('scope');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders nothing without a limit key', () => {
    const { container } = render(<LimitKey />);

    expect(container.firstChild).toBeNull();
  });
});
