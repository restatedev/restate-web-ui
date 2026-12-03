import { useEffect, useRef } from 'react';

export function useHeld<T>(value: T, isHolding: boolean) {
  const settled = useRef<{ value: T } | undefined>(undefined);
  useEffect(() => {
    if (!isHolding) settled.current = { value };
  });
  return isHolding && settled.current ? settled.current.value : value;
}
