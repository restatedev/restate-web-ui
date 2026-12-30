import { render, screen } from '@testing-library/react';
import { Scope } from './Scope';

describe('Scope', () => {
  it('renders the scope in a straight chip', () => {
    const { container } = render(<Scope value="scope-41" />);

    expect(screen.getByText('scope-41')).toBeTruthy();
    expect(screen.getByText('Scope').classList).toContain('sr-only');
    expect(container.querySelector('.lucide-focus')).toBeTruthy();
    expect(
      container.querySelector('[data-chip-root]')?.getAttribute('class'),
    ).toContain('rounded-l-[var(--chip-inner-radius)]');
    expect(
      container.querySelector('[data-chip-root]')?.getAttribute('class'),
    ).toContain('rounded-r-[var(--chip-inner-radius)]');
    expect(
      container.querySelector('[data-scope]')?.getAttribute('data-scope'),
    ).toBe('scope-41');
  });

  it('renders nothing without a scope', () => {
    const { container, rerender } = render(<Scope />);

    expect(container.firstChild).toBeNull();

    rerender(<Scope value="" />);

    expect(container.firstChild).toBeNull();
  });

  it('interlocks a chip scope with the following target', () => {
    const { container } = render(
      <Scope value="scope-41" relationship="target" />,
    );

    expect(
      container.querySelector('[data-chip-root]')?.getAttribute('class'),
    ).toContain('rounded-r-[3px]');
    expect(container.querySelector('[data-scope-connector]')).toBeNull();
  });

  it('adds room after an angled leading edge', () => {
    const { container } = render(<Scope value="scope-41" left="angled" />);

    expect(
      container
        .querySelector('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).toContain('pl-2');
  });

  it('allows a target to remove the standalone scope width cap', () => {
    const { container } = render(
      <Scope value="scope-41" segmentClassName="max-w-none" />,
    );

    expect(
      container
        .querySelector('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).toContain('max-w-none');
    expect(
      container
        .querySelector('[data-chip-segment-inner]')
        ?.getAttribute('class'),
    ).not.toContain('max-w-[22rem]');
  });

  it('renders a visible copy action when requested', () => {
    render(<Scope value="scope-41" showCopy />);

    expect(screen.getByRole('button')).toBeTruthy();
  });

  it('renders a trailing chevron when requested', () => {
    const { container } = render(<Scope value="scope-41" showChevron />);

    expect(container.querySelector('.lucide-chevron-right')).toBeTruthy();
  });

  it('renders the table presentation without a visible copy action', () => {
    const { container } = render(<Scope value="scope-41" variant="table" />);

    expect(
      container.querySelector('[data-scope]')?.getAttribute('class'),
    ).toContain('w-full');
    expect(container.querySelector('[data-chip]')?.classList).toContain(
      '[--chip-height:var(--chip-height-sm,1.25rem)]',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
