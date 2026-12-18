import { render } from '@testing-library/react';
import { CardGrid } from './CardGrid';

describe('CardGrid', () => {
  it('fills each intermediate row and applies the 5-4-2 distribution at three columns', () => {
    const { container } = render(
      <CardGrid distribution="5-4-2">
        <div>Lock</div>
        <div>Statistics</div>
        <div>State</div>
      </CardGrid>,
    );

    const className = container.firstElementChild?.getAttribute('class');
    expect(className).toContain('md:[&>*]:col-span-2');
    expect(className).toContain('xl:[&>*]:col-span-1');
    expect(className).toContain(
      'xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,2fr)]',
    );
  });

  it('applies the 34-26-20 distribution at three columns', () => {
    const { container } = render(
      <CardGrid distribution="34-26-20">
        <div>Lifecycle</div>
        <div>Details</div>
        <div>Deployment</div>
      </CardGrid>,
    );

    const className = container.firstElementChild?.getAttribute('class');
    expect(className).toContain('md:[&>*]:col-span-2');
    expect(className).toContain(
      'xl:grid-cols-[minmax(0,34fr)_minmax(0,26fr)_minmax(0,20fr)]',
    );
  });
});
