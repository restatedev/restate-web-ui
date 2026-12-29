import { render } from '@testing-library/react';
import { Chart } from './Chart';
import { Pie, Slice } from './configParser';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn();
    disconnect = vi.fn();
  },
);

it('keeps the space of a chart until its library has loaded', async () => {
  const { container } = render(
    <Chart width="200px" height="100px" className="chart">
      <Pie>
        <Slice name="Running" value={1} />
      </Pie>
    </Chart>,
  );
  const space = () => {
    const element = container.querySelector<HTMLElement>('.chart');
    return [element?.style.width, element?.style.height];
  };

  expect(space()).toEqual(['200px', '100px']);
  expect(container.querySelector('.chart')?.childElementCount).toBe(0);

  await vi.waitFor(
    () => expect(container.querySelector('.chart svg')).not.toBeNull(),
    { timeout: 4000 },
  );
  expect(space()).toEqual(['200px', '100px']);
});

it('leaves the space empty when the library fails to load', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.resetModules();
  vi.doMock('./EChart', () => {
    throw new Error('Failed to fetch dynamically imported module');
  });
  const { Chart } = await import('./Chart');
  const { container } = render(
    <main>
      <Chart width="200px" height="100px" className="chart">
        <Pie>
          <Slice name="Running" value={1} />
        </Pie>
      </Chart>
    </main>,
  );

  await vi.waitFor(() => expect(logged).toHaveBeenCalled());
  expect(
    container.querySelector<HTMLElement>('main .chart')?.style.height,
  ).toBe('100px');
});
