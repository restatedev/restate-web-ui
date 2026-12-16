import { render, screen } from '@testing-library/react';
import {
  Column,
  Row,
  Table,
  TableBody,
  TableHeader,
} from 'react-aria-components';
import { MemoryRouter } from 'react-router';
import { InvocationTableCell } from './InvocationTableCell';

describe('InvocationTableCell', () => {
  it('centers handlers alongside the invocation ID in detail panels', () => {
    const row = { id: 'inv_table', target_handler_name: 'busy' };
    render(
      <MemoryRouter>
        <Table aria-label="Invocations">
          <TableHeader>
            <Column isRowHeader>Invocation</Column>
            <Column>Handler</Column>
          </TableHeader>
          <TableBody>
            <Row>
              <InvocationTableCell column="id" row={row} />
              <InvocationTableCell column="target_handler_name" row={row} />
            </Row>
          </TableBody>
        </Table>
      </MemoryRouter>,
    );

    const handler = screen.getByText('busy').closest('[role="gridcell"]');
    expect(handler?.classList).toContain('align-middle');
    expect(screen.getByRole('rowheader').classList).toContain('align-middle');
  });

  it('renders a VQueue as a direct link', () => {
    render(
      <MemoryRouter>
        <Table aria-label="Invocations">
          <TableHeader>
            <Column isRowHeader>VQueue ID</Column>
          </TableHeader>
          <TableBody>
            <Row>
              <InvocationTableCell
                column="vqueue_id"
                row={{ id: 'inv_table', vqueue_id: 'vq_table' }}
              />
            </Row>
          </TableBody>
        </Table>
      </MemoryRouter>,
    );

    expect(
      screen
        .getByRole('link', { name: 'Open VQueue vq_table' })
        .getAttribute('href'),
    ).toBe('/flow-control/vqueues/vq_table');
    expect(
      screen.queryByRole('button', { name: 'Open VQueue vq_table' }),
    ).toBeNull();
  });

  it('renders the full invocation ID and leaves truncation to CSS', () => {
    const id = 'inv_1234567890abcdefghijklmnopqrstuv';
    render(
      <MemoryRouter>
        <Table aria-label="Invocations">
          <TableHeader>
            <Column isRowHeader>ID</Column>
          </TableHeader>
          <TableBody>
            <Row>
              <InvocationTableCell column="id" row={{ id }} />
            </Row>
          </TableBody>
        </Table>
      </MemoryRouter>,
    );

    expect(screen.getByRole('rowheader').textContent).toBe(id);
  });

  it('fits the ID to its cell: keeps the tail, then hides the chevron and the icon as the cell narrows', () => {
    const id = 'inv_1cta8AuQOSqF3lILAYuDFPveNarXK281ml';
    render(
      <MemoryRouter>
        <Table aria-label="Invocations">
          <TableHeader>
            <Column isRowHeader>ID</Column>
          </TableHeader>
          <TableBody>
            <Row>
              <InvocationTableCell column="id" row={{ id }} />
            </Row>
          </TableBody>
        </Table>
      </MemoryRouter>,
    );

    const cell = screen.getByRole('rowheader');
    const classes = (element: Element | null | undefined) =>
      element?.getAttribute('class')?.split(/\s+/) ?? [];
    expect(classes(cell.querySelector('[class*="@container/id"]'))).toContain(
      '@container/id',
    );
    const head = [...cell.querySelectorAll('span')].find(
      (span) => span.textContent === id.slice(0, -5) && span.style.minWidth,
    );
    expect(head?.style.minWidth).toBe('min(7ch, 100%)');
    expect(head?.nextElementSibling?.textContent).toBe(id.slice(-5));
    expect(classes(cell.querySelector('[data-invocation-icon]'))).toEqual(
      expect.arrayContaining([
        '@max-[10rem]/id:size-5',
        '@max-[7rem]/id:hidden',
      ]),
    );
    expect(classes(cell.querySelector('.lucide-chevron-right'))).toContain(
      '@max-[10rem]/id:hidden',
    );
    expect(classes(cell.querySelector(`a[aria-label="${id}"]`))).toEqual(
      expect.arrayContaining([
        '@max-[10rem]/id:outline-none',
        '@max-[10rem]/id:focus-visible:before:outline-2',
      ]),
    );
  });
});
