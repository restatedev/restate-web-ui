import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PopulationEntry } from './model';
import { StatusTree } from './StatusTree';

const byStatus: PopulationEntry[] = [
  { name: 'new', count: 1, statuses: ['new'] },
  { name: 'backing-off', count: 15, statuses: ['backing-off'] },
  { name: 'suspended', count: 20020, statuses: ['suspended'] },
  { name: 'paused', count: 99, statuses: ['paused'] },
  { name: 'succeeded', count: 133020, statuses: ['succeeded'] },
];

function renderTree(selected: string[], entries = byStatus) {
  const onChange = vi.fn();
  const tree = (statuses: string[], rows: PopulationEntry[]) => (
    <StatusTree
      byStatus={rows}
      selected={new Set(statuses)}
      isLoading={false}
      onChange={onChange}
    />
  );
  const { rerender } = render(tree(selected, entries));
  return {
    onChange,
    rerender: (statuses: string[], rows = entries) =>
      rerender(tree(statuses, rows)),
  };
}

function statusRow(name: RegExp) {
  return screen.queryByRole('checkbox', { name }) as HTMLInputElement | null;
}

describe('StatusTree', () => {
  it('hides Ready and Yielded while they are 0 and not selected', () => {
    renderTree([]);
    expect(statusRow(/^Ready/)).toBeNull();
    expect(statusRow(/^Yielded/)).toBeNull();
  });

  it('shows Ready and Yielded while they are selected', () => {
    const { onChange } = renderTree([
      'new',
      'backing-off',
      'paused',
      'ready',
      'yielded',
    ]);
    expect(statusRow(/^Ready/)?.checked).toBe(true);
    expect(statusRow(/^Yielded/)?.checked).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /^New/ }));
    expect(onChange).toHaveBeenCalledWith([
      'backing-off',
      'paused',
      'ready',
      'yielded',
    ]);
  });

  it('keeps Ready and Yielded once they were shown', () => {
    const { rerender } = renderTree(
      [],
      [...byStatus, { name: 'ready', count: 3, statuses: ['ready'] }],
    );
    expect(statusRow(/^Ready/)).not.toBeNull();
    expect(statusRow(/^Yielded/)).toBeNull();
    rerender(['yielded'], byStatus);
    expect(statusRow(/^Ready/)).not.toBeNull();
    expect(statusRow(/^Yielded/)?.checked).toBe(true);
    rerender([], byStatus);
    expect(statusRow(/^Ready/)?.checked).toBe(false);
    expect(statusRow(/^Yielded/)?.checked).toBe(false);
  });

  it('selects every not completed status from the group', () => {
    const { onChange } = renderTree([]);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Not completed/ }));
    expect(onChange).toHaveBeenCalledWith([
      'scheduled',
      'new',
      'ready',
      'yielded',
      'backing-off',
      'running',
      'suspended',
      'paused',
    ]);
  });
});
