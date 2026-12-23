import { renderHook } from '@testing-library/react';
import type { EChartsType } from 'echarts/core';
import type { BarTimeSeriesCfg } from '../types';
import { useChartEvents } from './useChartEvents';

type Row = { start: number; end: number; failed: number; cancelled: number };

const data: Row[] = [{ start: 1, end: 2, failed: 3, cancelled: 4 }];

function createChart() {
  const listeners = new Map<string, (params: object) => void>();
  const dispatchAction = vi.fn();
  const chart = {
    on: (event: string, ...args: unknown[]) =>
      listeners.set(event, args.at(-1) as (params: object) => void),
    off: (event: string) => listeners.delete(event),
    getZr: () => ({ on: vi.fn(), off: vi.fn() }),
    dispatchAction,
  } as unknown as EChartsType;
  const fire = (event: string, params: object) =>
    listeners.get(event)?.(params);
  return { chart, dispatchAction, fire };
}

describe('useChartEvents', () => {
  it('finds a series by its id after another one was hidden', () => {
    const onSelect = vi.fn();
    const toSeries = (id: string): BarTimeSeriesCfg<Row> => ({
      type: 'bar-time',
      id,
      dataKey: id,
      startRangeKey: 'start',
      endRangeKey: 'end',
      onSelect: ({ value }) => onSelect(id, value),
    });
    const { chart, dispatchAction, fire } = createChart();
    const { rerender } = renderHook(
      ({ ids }) =>
        useChartEvents<Row>(
          { current: chart },
          { data, series: ids.map(toSeries) },
        ),
      { initialProps: { ids: ['succeeded', 'failed', 'cancelled'] } },
    );
    rerender({ ids: ['failed', 'cancelled'] });

    const failedBar = { dataIndex: 0, seriesIndex: 1, seriesId: 'failed' };
    fire('click', failedBar);
    fire('mouseover', failedBar);

    expect(onSelect.mock.calls).toEqual([['failed', 3]]);
    expect(dispatchAction.mock.calls).toEqual(
      ['failed', 'cancelled'].map((seriesId) => [
        { type: 'highlight', seriesId, dataIndex: 0 },
      ]),
    );
  });
});
