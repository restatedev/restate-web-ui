import { syncDataTableColumns } from './columnSync';

function render(html: string) {
  const table = document.createElement('div');
  table.innerHTML = html;
  return table;
}

describe('syncDataTableColumns', () => {
  it('gives a cell that spans columns the width of all of them', () => {
    const table = render(`
      <div role="row">
        <div role="columnheader" data-key="key" aria-colindex="1"></div>
        <div role="columnheader" data-key="status" aria-colindex="2"></div>
        <div role="columnheader" data-key="inbox" aria-colindex="3"></div>
      </div>
      <div>
        <div role="row">
          <div data-panel-table-cell><div role="rowheader" aria-colindex="1"></div></div>
          <div data-panel-table-cell data-column-span="2"><div role="gridcell" aria-colindex="2"></div></div>
        </div>
      </div>
    `);

    syncDataTableColumns(
      table,
      new Map([
        ['key', 300],
        ['status', 150],
        ['inbox', 70],
      ]),
    );

    const [name, value] = table.querySelectorAll<HTMLElement>(
      '[data-panel-table-cell]',
    );
    expect(name?.style.width).toBe('300px');
    expect(value?.style.width).toBe('220px');
  });
});
