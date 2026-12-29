export type SpanFold = { from: number; to: number; reveal: number };

const SOLID = 'var(--background-color-surface)';
const FAINT_PERCENT = 30;
const SOFT_EDGE_PX = 6;

export function getFoldMask(
  folds: SpanFold[],
  { shiftPx = 0, inside = FAINT_PERCENT } = {},
) {
  const stops = folds.flatMap(({ from, to, reveal }) => {
    const faint = `color-mix(in srgb, ${SOLID} ${100 - (100 - inside) * reveal}%, transparent)`;
    return [
      `${SOLID} calc(${from}% + ${shiftPx}px)`,
      `${faint} calc(${from}% + ${shiftPx + SOFT_EDGE_PX}px)`,
      `${faint} calc(${to}% + ${shiftPx - SOFT_EDGE_PX}px)`,
      `${SOLID} calc(${to}% + ${shiftPx}px)`,
    ];
  });
  return `linear-gradient(90deg, ${SOLID} 0%, ${stops.join(', ')}, ${SOLID} 100%)`;
}
