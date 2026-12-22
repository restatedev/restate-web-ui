import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { useHeldWhileLoading } from './useHeldWhileLoading';

function renderLoading(value: string, isLoading: boolean) {
  return renderHook(
    (props: { value: string; isLoading: boolean }) =>
      useHeldWhileLoading(props.value, props.isLoading),
    { initialProps: { value, isLoading } },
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
});
