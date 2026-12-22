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

  it('keeps the last loaded value until loading takes 1 second', () => {
    const { result, rerender } = renderLoading('orders', false);

    rerender({ value: 'loading', isLoading: true });
    wait(999);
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

  it('counts the second from the first change when another one follows', () => {
    const { result, rerender } = renderLoading('orders', false);

    rerender({ value: 'loading carts', isLoading: true });
    wait(600);
    rerender({ value: 'loading boards', isLoading: true });
    wait(399);
    expect(result.current.isHeld).toBe(true);
    wait(1);
    expect(result.current).toEqual({
      value: 'loading boards',
      isHeld: false,
      isSlow: true,
    });
  });

  it('waits only 300 ms on the first load, when there is nothing to keep', () => {
    const { result, rerender } = renderLoading('loading', true);

    wait(299);
    expect(result.current).toEqual({
      value: 'loading',
      isHeld: false,
      isSlow: false,
    });
    wait(1);
    expect(result.current.isSlow).toBe(true);

    rerender({ value: 'orders', isLoading: false });
    rerender({ value: 'loading', isLoading: true });
    wait(999);
    expect(result.current).toEqual({
      value: 'orders',
      isHeld: true,
      isSlow: false,
    });
  });

  it('waits again on the next load', () => {
    const { result, rerender } = renderLoading('orders', false);

    rerender({ value: 'loading', isLoading: true });
    wait(1000);
    rerender({ value: 'carts', isLoading: false });
    rerender({ value: 'loading', isLoading: true });
    expect(result.current).toEqual({
      value: 'carts',
      isHeld: true,
      isSlow: false,
    });
  });
});
