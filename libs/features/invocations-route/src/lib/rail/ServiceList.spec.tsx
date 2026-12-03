import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ServiceListEntry } from '../useServiceTabs';
import { ServiceList } from './ServiceList';

const entries: ServiceListEntry[] = ['Alpha', 'Beta', 'Gamma'].map((name) => ({
  id: name,
  name,
  href: '',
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
});
