import { fireEvent, render, screen } from '@testing-library/react';
import { RailCount, type RailCountProps } from './RailCount';
import { RailCheckRow } from './RailSection';

function renderCount(props: RailCountProps) {
  const row = (count: RailCountProps) => (
    <RailCheckRow
      label="Running"
      count={<RailCount rollKey="all" {...count} />}
      isSelected={false}
      onChange={() => undefined}
    />
  );
  const { container, rerender } = render(row(props));
  return {
    show: (next: RailCountProps) => rerender(row(next)),
    rolling: () =>
      Array.from(container.querySelectorAll('.animate-rollDigit'), (digit) => {
        const previous = digit.firstElementChild?.textContent ?? '';
        return `${previous}→${digit.textContent?.slice(previous.length)}`;
      }),
  };
}

describe('RailCount', () => {
  it('rolls only the digits that changed', () => {
    const { show, rolling } = renderCount({ value: '1.28K' });
    expect(rolling()).toEqual([]);
    show({ value: '1.31K' });
    expect(rolling()).toEqual(['2→3', '8→1']);
    show({ value: '1.32K' });
    expect(rolling()).toEqual(['1→2']);
  });

  it('is named by the new number alone while it rolls', () => {
    const { show, rolling } = renderCount({ value: '123' });
    show({ value: '124' });
    expect(rolling()).toEqual(['3→4']);
    expect(screen.getByRole('checkbox', { name: 'Running124' })).toBeTruthy();
  });

  it('keeps the same text and leaves nothing else behind', () => {
    const { show, rolling } = renderCount({ value: '123' });
    const count = screen.getByText('123');
    const text = count.firstChild;
    show({ value: '124' });
    const digit = count.querySelector('.animate-rollDigit');
    if (!digit) throw new Error('Nothing rolls');
    fireEvent(digit, new Event('webkitAnimationEnd', { bubbles: true }));
    expect(rolling()).toEqual([]);
    expect(Array.from(count.childNodes)).toEqual([text]);
    expect(count.textContent).toBe('124');
  });

  it.each([
    ['more than two digits change', { value: '123' }, { value: '234' }],
    ['the length changes', { value: '99' }, { value: '100' }],
    ['the unit changes', { value: '99K' }, { value: '99M' }],
    ['a sign takes the place of a digit', { value: '12+' }, { value: '123' }],
    ['the count was unknown', { value: '–' }, { value: '5' }],
    ['the count was loading', { isLoading: true }, { value: '000' }],
    [
      'it counts something else',
      { value: '12', rollKey: 'all' },
      { value: '13', rollKey: 'failed' },
    ],
    [
      'it has no key',
      { value: '12', rollKey: undefined },
      { value: '13', rollKey: undefined },
    ],
  ])('just switches when %s', (_, before, after) => {
    const { show, rolling } = renderCount(before);
    show(after);
    expect(rolling()).toEqual([]);
  });
});
