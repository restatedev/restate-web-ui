import { fireEvent, render, screen } from '@testing-library/react';
import { Rail, RailLayout, RailMain, type RailProps } from './Rail';

function renderRail(side?: RailProps['side']) {
  const rail = (
    <Rail side={side} aria-label="Filters" resizeLabel="Resize filters">
      Filter options
    </Rail>
  );
  const result = render(
    <RailLayout>
      {side !== 'right' && rail}
      <RailMain>Table</RailMain>
      {side === 'right' && rail}
    </RailLayout>,
  );
  const separator = screen.getByRole('separator', { name: 'Resize filters' });
  const frame = screen.getByRole('complementary', {
    name: 'Filters',
  }).parentElement!;
  const expectWidth = (width: number) => {
    expect(frame.style.getPropertyValue('--rail-width')).toBe(`${width}px`);
    expect(separator.getAttribute('aria-valuenow')).toBe(String(width));
  };
  return {
    ...result,
    separator,
    column: separator.parentElement!,
    expectWidth,
  };
}

afterEach(() => {
  localStorage.removeItem('restate:rail-width');
});

it.each([
  {
    side: undefined,
    border: 'border-r',
    edge: 'right-0',
    offset: 'translate-x-1/2',
    sign: 1,
  },
  {
    side: 'right' as const,
    border: 'border-l',
    edge: 'left-0',
    offset: '-translate-x-1/2',
    sign: -1,
  },
])(
  'keeps the separator next to the table and follows the pointer and keys for side=$side',
  ({ side, border, edge, offset, sign }) => {
    const { separator, column, expectWidth } = renderRail(side);
    expect(column.classList.contains(border)).toBe(true);
    expect(separator.classList.contains(edge)).toBe(true);
    expect(separator.classList.contains(offset)).toBe(true);
    expect(separator.getAttribute('aria-controls')).toBe(
      screen.getByRole('complementary', { name: 'Filters' }).id,
    );
    expectWidth(256);
    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expectWidth(256 - sign * 16);
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expectWidth(256);
    separator.setPointerCapture = vi.fn();
    fireEvent.pointerDown(separator, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 130 });
    expectWidth(256 + sign * 30);
    fireEvent.lostPointerCapture(separator, { pointerId: 1 });
    expect(localStorage.getItem('restate:rail-width')).toBe(
      String(256 + sign * 30),
    );
  },
);

it('preserves the width limits and restores the default on double click on the right', () => {
  const { separator, expectWidth } = renderRail('right');
  fireEvent.keyDown(separator, { key: 'Home' });
  fireEvent.keyDown(separator, { key: 'ArrowRight' });
  expectWidth(208);
  fireEvent.keyDown(separator, { key: 'End' });
  fireEvent.keyDown(separator, { key: 'ArrowLeft' });
  expectWidth(416);
  fireEvent.doubleClick(separator);
  expectWidth(256);
  expect(localStorage.getItem('restate:rail-width')).toBeNull();
});
