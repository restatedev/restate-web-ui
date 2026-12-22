import { useEffect, useState } from 'react';
import { useHeld } from './useHeld';

const FIRST_LOAD_DELAY_MS = 300;
const NEXT_LOAD_DELAY_MS = 1000;

export function useHeldWhileLoading<T>(value: T, isLoading: boolean) {
  const [isLate, setIsLate] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(!isLoading);

  if (!isLoading && isLate) {
    setIsLate(false);
  }
  if (!isLoading && !hasLoaded) {
    setHasLoaded(true);
  }

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(
      () => setIsLate(true),
      hasLoaded ? NEXT_LOAD_DELAY_MS : FIRST_LOAD_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [isLoading, hasLoaded]);

  const isHolding = isLoading && !isLate;
  const held = useHeld(value, isHolding);

  return {
    value: held,
    isHeld: isHolding && held !== value,
    isSlow: isLoading && isLate,
  };
}
