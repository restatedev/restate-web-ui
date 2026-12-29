import { describe, expect, it } from 'vitest';
import { getTickLabels } from './tickLabels';

const HOUR = 3_600_000;
const ticks = [40, 80, 120, 160, 200, 240].map((time) => ({
  key: String(time),
  time,
}));
const labelsOf = (
  options: Partial<Parameters<typeof getTickLabels>[0]> = {},
) => [
  ...getTickLabels({
    ticks,
    folds: [],
    intervalMs: 40,
    toOffset: (time) => time,
    isFree: () => true,
    ...options,
  }).values(),
];

describe('getTickLabels', () => {
  it('counts from the start when nothing is folded', () => {
    expect(labelsOf()).toEqual([
      '+40ms',
      '+80ms',
      '+120ms',
      '+160ms',
      '+200ms',
      '+240ms',
    ]);
  });

  const folded = {
    folds: [{ timelineStart: 125, timelineEnd: 155 }],
    toOffset: (time: number) =>
      time > 125 ? time + 22 * HOUR + 8 * 60_000 + 52_180 : time,
  };

  it('always counts from the start and does not repeat a rounded label after a fold', () => {
    expect(labelsOf(folded)).toEqual(['+40ms', '+80ms', '+120ms', '+22h']);
  });

  it('labels later ticks after a fold once the rounded time changes', () => {
    expect(
      labelsOf({
        ...folded,
        toOffset: (time) => (time > 125 ? time * 10 + 2_000 : time),
      }),
    ).toEqual(['+40ms', '+80ms', '+120ms', '+3.6s', '+4s', '+4.4s']);
  });

  it('skips ticks inside a fold and moves the rounded label to the first free tick', () => {
    expect(
      labelsOf({
        ...folded,
        folds: [{ timelineStart: 100, timelineEnd: 155 }],
        isFree: (time) => time !== 160,
      }),
    ).toEqual(['+40ms', '+80ms', '+22h']);
  });
});
