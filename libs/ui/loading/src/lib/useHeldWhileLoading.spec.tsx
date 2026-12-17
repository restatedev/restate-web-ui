import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { vi } from 'vitest';
import { useHeldWhileLoading } from './useHeldWhileLoading';

function renderLoading(value: string, isLoading: boolean, strict = false) {
  return renderHook(
    (props: { value: string; isLoading: boolean }) =>
      useHeldWhileLoading(props.value, props.isLoading),
    {
      initialProps: { value, isLoading },
      wrapper: strict ? StrictMode : undefined,
    },
  );
}

describe('useHeldWhileLoading', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('keeps the last loaded value until loading takes 300 ms', () => {
    const { result, rerender } = renderLoading('orders', false);

    rerender({ value: 'loading', isLoading: true });
    wait(299);
    expect(result.current).toEqual({
      value: 'orders',
      isHeld: true,
      isSlow: false,
    });
    wait(1);
    expect(result.current).toEqual({
      value: 'loading',
      isHeld: false,
      isSlow: true,
    });
  });

  it('waits again on the next load', () => {
    const { result, rerender } = renderLoading('orders', false);

    rerender({ value: 'loading', isLoading: true });
    wait(300);
    rerender({ value: 'carts', isLoading: false });
    rerender({ value: 'loading', isLoading: true });
    expect(result.current).toEqual({
      value: 'carts',
      isHeld: true,
      isSlow: false,
    });
  });

  it.each([false, true])(
    'does not wait again when it replaces visible skeletons (strict mode: %s)',
    (strict) => {
      const first = renderLoading('first', true, strict);
      wait(300);
      const second = renderLoading('second', true, strict);
      first.unmount();
      expect(second.result.current.isSlow).toBe(true);

      second.unmount();
      const third = renderLoading('third', true, strict);
      expect(third.result.current.isSlow).toBe(false);
      third.unmount();
    },
  );
});
