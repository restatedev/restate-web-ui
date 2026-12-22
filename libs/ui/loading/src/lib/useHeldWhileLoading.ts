import { useEffect, useState } from 'react';
import { useHeld } from './useHeld';

const LOADING_DELAY_MS = 300;

export function useHeldWhileLoading<T>(value: T, isLoading: boolean) {
  const [isLate, setIsLate] = useState(false);

  if (!isLoading && isLate) {
    setIsLate(false);
  }

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setIsLate(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const isHolding = isLoading && !isLate;
  const held = useHeld(value, isHolding);

  return {
    value: held,
    isHeld: isHolding && held !== value,
    isSlow: isLoading && isLate,
  };
}
