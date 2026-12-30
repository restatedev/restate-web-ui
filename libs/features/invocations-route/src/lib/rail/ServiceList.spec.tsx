import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ServiceListEntry } from '../useServiceTabs';
import { ServiceList } from './ServiceList';

const entries: ServiceListEntry[] = ['Alpha', 'Beta', 'Gamma'].map((name) => ({
  id: name,
  name,
}));

function renderList(selected: string[]) {
  const list = (ids: string[]) => (
    <ServiceList
      entries={entries}
      selectedIds={new Set(ids)}
      isLoading={false}
      onChange={vi.fn()}
    />
  );
  const { rerender } = render(list(selected));
  return (ids: string[]) => rerender(list(ids));
}

function order() {
  return screen
    .getAllByRole('checkbox')
    .map((checkbox) => checkbox.closest('label')?.textContent);
}

describe('ServiceList', () => {
  it('lists selected services first', () => {
    renderList(['Gamma']);
    expect(order()).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('keeps the order while focus is in the list', () => {
    const rerender = renderList([]);
    const gamma = screen.getByRole('checkbox', { name: 'Gamma' });
    fireEvent.focus(gamma);
    rerender(['Gamma']);
    expect(order()).toEqual(['Alpha', 'Beta', 'Gamma']);
    fireEvent.blur(gamma, { relatedTarget: document.body });
    expect(order()).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('rolls the counts of the first 30 services only', () => {
    const list = (count: string) => (
      <ServiceList
        entries={Array.from({ length: 40 }, (_, index) => ({
          id: `Service${index}`,
          name: `Service${index}`,
          badge: { count },
        }))}
        isLoading={false}
        countsKey="all"
        onChange={vi.fn()}
      />
    );
    const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
    HTMLElement.prototype.animate = animate;
    const { rerender } = render(list('12'));
    rerender(list('13'));
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    expect(animate).toHaveBeenCalledTimes(30);
    expect(order()).toHaveLength(40);
  });
});
