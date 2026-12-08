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

const NOT_COMPLETED = [
  'scheduled',
  'new',
  'ready',
  'yielded',
  'backing-off',
  'running',
  'suspended',
  'paused',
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
  it('hides Ready and Yielded while they are 0', () => {
    renderTree([]);
    expect(statusRow(/^Ready/)).toBeNull();
    expect(statusRow(/^Yielded/)).toBeNull();
  });

  it('keeps hidden statuses in a preset without showing them', () => {
    const { onChange } = renderTree([
      'new',
      'backing-off',
      'paused',
      'ready',
      'yielded',
    ]);
    expect(statusRow(/^Ready/)).toBeNull();
    expect(statusRow(/^Not completed/)?.indeterminate).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /^New/ }));
    expect(onChange).toHaveBeenCalledWith([
      'backing-off',
      'paused',
      'ready',
      'yielded',
    ]);
  });

  it('drops hidden statuses once no shown status of their group is left', () => {
    const { onChange } = renderTree(['paused', 'ready', 'yielded']);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Paused/ }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('selects every not completed status from the group without new rows', () => {
    const { onChange, rerender } = renderTree([]);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Not completed/ }));
    expect(onChange).toHaveBeenCalledWith(NOT_COMPLETED);
    rerender(NOT_COMPLETED);
    expect(statusRow(/^Not completed/)?.checked).toBe(true);
    expect(statusRow(/^Ready/)).toBeNull();
    expect(statusRow(/^Yielded/)).toBeNull();
  });

  it('shows Ready and Yielded when a filter selects only them', () => {
    renderTree(['ready', 'yielded']);
    expect(statusRow(/^Ready/)?.checked).toBe(true);
    expect(statusRow(/^Yielded/)?.checked).toBe(true);
  });

  it('shows no zeros for counts that are loading or failed', () => {
    render(
      <StatusTree
        byStatus={byStatus}
        pendingStatuses={new Set(['succeeded', 'failed', 'cancelled'])}
        unavailableStatuses={new Set(['new'])}
        isLoading={false}
        onChange={vi.fn()}
      />,
    );
    expect(statusRow(/^Failed$/)).not.toBeNull();
    expect(statusRow(/^Completed$/)).not.toBeNull();
    expect(statusRow(/^New\s*–$/)).not.toBeNull();
    expect(statusRow(/^Not completed\s*–$/)).not.toBeNull();
    expect(statusRow(/^Suspended\s*20/)).not.toBeNull();
  });

  it('keeps a group total from stage counts when its rows are unknown', () => {
    render(
      <StatusTree
        byStatus={byStatus}
        byStage={[
          { name: 'suspended', count: 20020, statuses: ['suspended'] },
          {
            name: 'finished',
            count: 133260,
            statuses: ['succeeded', 'failed', 'cancelled', 'killed'],
          },
        ]}
        unavailableStatuses={
          new Set(['succeeded', 'failed', 'cancelled', 'killed'])
        }
        isLoading={false}
        onChange={vi.fn()}
      />,
    );
    expect(statusRow(/^Completed\s*133\.26K$/)).not.toBeNull();
    expect(statusRow(/^Succeeded\s*–$/)).not.toBeNull();
  });

  it('marks a merged row as partly selected', () => {
    renderTree(
      ['backing-off'],
      [
        {
          name: 'ready-yielded-backing-off',
          label: 'Ready, yielded or backing off',
          count: 15,
          statuses: ['ready', 'yielded', 'backing-off'],
        },
        { name: 'suspended', count: 20020, statuses: ['suspended'] },
      ],
    );
    const merged = statusRow(/^Ready, yielded or backing off/);
    expect(merged?.checked).toBe(false);
    expect(merged?.indeterminate).toBe(true);
  });

  it('shows Ready once it is above 0 and keeps it at 0', () => {
    const { rerender } = renderTree(
      [],
      [...byStatus, { name: 'ready', count: 3, statuses: ['ready'] }],
    );
    expect(statusRow(/^Ready/)).not.toBeNull();
    expect(statusRow(/^Yielded/)).toBeNull();
    rerender([], byStatus);
    expect(statusRow(/^Ready/)?.checked).toBe(false);
  });
});

describe('StatusTree new counts', () => {
  it('shows gains next to problem statuses only', () => {
    render(
      <StatusTree
        byStatus={byStatus}
        newByStatus={
          new Map([
            ['backing-off', 3],
            ['succeeded', 5],
          ])
        }
        isLoading={false}
        onChange={vi.fn()}
      />,
    );
    expect(statusRow(/^Backing off/)?.closest('label')?.textContent).toBe(
      'Backing off+3 since this list loaded15',
    );
    expect(statusRow(/^Succeeded/)?.closest('label')?.textContent).toBe(
      'Succeeded133.02K',
    );
  });
});
