import { describe, expect, it } from 'vitest';
import { formatIdleDuration } from './formatIdleDuration';
import { getGapText, placeLabels } from './IdleGapBreaks';

describe('placeLabels', () => {
  it('never lets labels overlap', () => {
    const centers = Array.from({ length: 30 }, (_, index) => 200 + index * 6);
    const placements = placeLabels(
      centers,
      centers.map(() => 'Retry 6s'),
      centers.map(() => '6s'),
      1200,
      centers.map(() => false),
      centers.map(() => false),
    );
    const placed = placements.filter((placement) => placement !== undefined);
    expect(placed.length).toBeLessThan(centers.length);
    for (const [index, a] of placed.entries()) {
      for (const b of placed.slice(index + 1)) {
        expect(a.row !== b.row || a.right <= b.left || b.right <= a.left).toBe(
          true,
        );
      }
    }
  });

  it('places the open label first', () => {
    const placements = placeLabels(
      [1000, 1010],
      ['Retry 1h 13m', 'Paused 23h 56m'],
      ['1h 13m', '23h 56m'],
      1100,
      [false, false],
      [false, true],
    );
    expect(placements[1]).toMatchObject({
      row: 0,
      text: 'Paused 23h 56m',
    });
  });

  it('drops the reason before it drops the duration', () => {
    const placements = placeLabels(
      [100, 180],
      ['Waiting 4m', 'Waiting 40d 21h'],
      ['4m', '40d 21h'],
      600,
      [false, false],
      [false, false],
    );
    expect(placements).toMatchObject([
      { row: 0, text: 'Waiting 4m' },
      { row: 0, text: '40d 21h' },
    ]);
  });
});

describe('formatIdleDuration', () => {
  it.each([
    [5 * 3_600_000 + 23 * 60_000, '5h 23m'],
    [22 * 3_600_000 + 13 * 60_000, '22h'],
    [10 * 3_600_000 + 31 * 60_000, '10h'],
    [26 * 3_600_000 + 10 * 60_000, '1d 2h'],
  ])('formats %d ms as %s', (durationMs, text) => {
    expect(formatIdleDuration(durationMs)).toBe(text);
  });
});

describe('getGapText', () => {
  it('writes the count of similar pauses next to the times sign', () => {
    expect(
      getGapText({
        id: 0,
        start: 0,
        end: 30_000,
        length: 30_000,
        timelineStart: 0,
        timelineEnd: 10,
        isOpen: false,
        isExpanded: false,
        kind: 'sleep',
        isThin: true,
        group: {
          starts: [0, 40_000, 80_000, 120_000],
          totalLength: 120_000,
          shortest: 30_000,
          longest: 30_000,
        },
      }),
    ).toEqual({ text: 'Sleep 4× 30s', shortText: '4× 30s' });
  });

  const fold = {
    id: 0,
    start: 0,
    end: 22 * 3_600_000,
    length: 22 * 3_600_000,
    timelineStart: 0,
    timelineEnd: 10,
    isOpen: true,
    isExpanded: false,
  };

  it('names the reason and leaves out "so far"', () => {
    expect(getGapText({ ...fold, kind: 'sleep' })).toEqual({
      text: 'Sleep 22h',
      shortText: '22h',
    });
  });

  it('calls a wait without a known reason idle', () => {
    expect(getGapText(fold).text).toBe('Idle 22h');
  });
});
