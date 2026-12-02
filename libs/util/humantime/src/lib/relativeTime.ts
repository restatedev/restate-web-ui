export type RelativeTimeUnit = 'm' | 'h' | 'd';
export type RelativeTime = `now-${number}${RelativeTimeUnit}`;

export interface ParsedRelativeTime {
  amount: number;
  unit: RelativeTimeUnit;
  ms: number;
}

const RELATIVE_TIME_REGEXP = /^now-(\d+)(m|h|d)$/;

const UNIT_MS: Record<RelativeTimeUnit, number> = {
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseRelativeTime(
  value: unknown,
): ParsedRelativeTime | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const match = RELATIVE_TIME_REGEXP.exec(value);
  const amount = Number(match?.[1]);
  const unit = match?.[2] as RelativeTimeUnit | undefined;
  if (!unit || !Number.isSafeInteger(amount) || amount <= 0) {
    return undefined;
  }
  return { amount, unit, ms: amount * UNIT_MS[unit] };
}

export function isRelativeTime(value: unknown): value is RelativeTime {
  return parseRelativeTime(value) !== undefined;
}

export function resolveRelativeTime(value: string, now = Date.now()) {
  const relativeTime = parseRelativeTime(value);
  if (!relativeTime) {
    return value;
  }
  return new Date(now - relativeTime.ms).toISOString();
}
