import { useEffect, useState } from 'react';
import { useHeld } from './useHeld';

const LOADING_DELAY_MS = 300;

let visibleSkeletons = 0;

export function useHeldWhileLoading<T>(value: T, isLoading: boolean) {
  const [isLate, setIsLate] = useState(() => visibleSkeletons > 0);

  if (!isLoading && isLate) {
    setIsLate(false);
  }

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setIsLate(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const isSlow = isLoading && isLate;
  useEffect(() => {
    if (!isSlow) return;
    visibleSkeletons += 1;
    return () => {
      visibleSkeletons -= 1;
    };
  }, [isSlow]);

  const isHolding = isLoading && !isLate;
  const held = useHeld(value, isHolding);

  return { value: held, isHeld: isHolding && held !== value, isSlow };
}
