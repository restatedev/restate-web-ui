import { render, screen } from '@testing-library/react';
import { RailCount, type RailCountProps } from './RailCount';
import { RailCheckRow } from './RailSection';

let rolled: string[] = [];
let animations: Animation[] = [];

beforeEach(() => {
  rolled = [];
  animations = [];
  HTMLElement.prototype.animate = function (this: HTMLElement) {
    rolled.push(`${this.dataset.previous}→${this.textContent}`);
    const animation = { cancel: vi.fn() } as unknown as Animation;
    animations.push(animation);
    return animation;
  };
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  vi.unstubAllGlobals();
});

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
    oldDigits: () => container.querySelectorAll('[data-previous]').length,
    show: (next: RailCountProps) => {
      rolled = [];
      rerender(row(next));
    },
  };
}

describe('RailCount', () => {
  it('rolls only the digits that changed', () => {
    const { show } = renderCount({ value: '1.28K' });
    expect(rolled).toEqual([]);
    show({ value: '1.31K' });
    expect(rolled).toEqual(['28→31']);
    show({ value: '1.32K' });
    expect(rolled).toEqual(['1→2']);
    show({ value: '1.32K' });
    expect(rolled).toEqual([]);
  });

  it('rolls everything between two changed digits', () => {
    const { show } = renderCount({ value: '1.9K' });
    show({ value: '2.0K' });
    expect(rolled).toEqual(['1.9→2.0']);
  });

  it('has the new number alone as its text and name', () => {
    const { show } = renderCount({ value: '123' });
    show({ value: '124' });
    const row = screen.getByRole('checkbox', { name: 'Running124' });
    expect(row.closest('label')?.textContent).toBe('Running124');
  });

  it('drops the old digits when the roll ends', () => {
    const { show, oldDigits } = renderCount({ value: '123' });
    show({ value: '124' });
    expect(oldDigits()).toBe(1);
    animations[0]?.onfinish?.({} as AnimationPlaybackEvent);
    expect(oldDigits()).toBe(0);
  });

  it('stops a roll that the next change interrupts', () => {
    const { show, oldDigits } = renderCount({ value: '123' });
    show({ value: '124' });
    show({ value: '567' });
    expect(animations[0]?.cancel).toHaveBeenCalled();
    expect(rolled).toEqual([]);
    expect(oldDigits()).toBe(0);
  });

  it('just switches with reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    }));
    const { show } = renderCount({ value: '123' });
    show({ value: '124' });
    expect(rolled).toEqual([]);
    expect(screen.getByRole('checkbox', { name: 'Running124' })).toBeTruthy();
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
    const { show } = renderCount(before);
    show(after);
    expect(rolled).toEqual([]);
  });
});
