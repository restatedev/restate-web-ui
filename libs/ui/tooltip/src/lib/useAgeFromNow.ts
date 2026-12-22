import { useEffect, useState } from 'react';

export const JUST_NOW_MS = 10_000;
const MINUTE_MS = 60_000;

function ageStep(age: number) {
  return age < MINUTE_MS ? JUST_NOW_MS : MINUTE_MS;
}

export function floorAge(age: number) {
  return age - (age % ageStep(age));
}

export function useAgeFromNow(date: string) {
  const [now, setNow] = useState(() => Date.now());
  const age = Math.max(0, now - new Date(date).getTime());
  useEffect(() => {
    if (!Number.isFinite(age)) return;
    const step = ageStep(age);
    const timeout = setTimeout(() => setNow(Date.now()), step - (age % step));
    return () => clearTimeout(timeout);
  }, [age, now]);
  return age;
}
