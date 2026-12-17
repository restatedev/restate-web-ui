import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  Rail,
  RailCheckRow,
  RailCount,
  RailLayout,
  RailMain,
  RailNav,
  RailNavPicker,
  RailSection,
  type RailNavGroup,
} from '@restate/ui-rail';

const meta = {
  title: 'Navigation/Rail',
  component: RailNav,
  parameters: {
    layout: 'fullscreen',
    docs: { story: { inline: false, height: '520px' } },
  },
} satisfies Meta<typeof RailNav>;

export default meta;
type Story = StoryObj<typeof meta>;

const SERVICES = [
  'AgentRun',
  'Cart',
  'Checkout',
  'Inventory',
  'Ledger',
  'Locker',
  'PipelineRun',
  'PipelineStore',
  'PipelineWorker',
  'Profile',
  'Shipping',
  'Wallet',
];

const GROUPS: RailNavGroup[] = [
  {
    id: 'virtual-objects',
    title: 'Virtual Objects',
    items: SERVICES.map((name) => ({
      id: name,
      label: name,
      href: `?service=${name}`,
    })),
  },
  {
    id: 'workflows',
    title: 'Workflows',
    items: ['Onboarding', 'Refund'].map((name) => ({
      id: name,
      label: name,
      href: `?service=${name}`,
    })),
  },
];

function Placeholder() {
  return (
    <p className="p-4 text-sm text-secondary">
      The table of the picked service.
    </p>
  );
}

export const ServiceList: Story = {
  args: {
    groups: GROUPS,
    selectedId: 'Ledger',
    searchLabel: 'Find a service',
  },
  render: (args) => (
    <RailLayout>
      <Rail aria-label="Services" resizeLabel="Resize services">
        <RailNav {...args} />
      </Rail>
      <RailMain>
        <Placeholder />
      </RailMain>
    </RailLayout>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Ledger' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Find a service' }),
    );
    await userEvent.type(
      canvas.getByRole('searchbox', { name: 'Find a service' }),
      'pipe',
    );
    const nav = canvas.getByRole('navigation', { name: 'Virtual Objects' });
    await expect(within(nav).getAllByRole('link')).toHaveLength(3);
    within(nav).getByRole('link', { name: 'PipelineRun' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(
      within(nav).getByRole('link', { name: 'PipelineStore' }),
    ).toHaveFocus();
  },
};

export const NestedItems: Story = {
  args: {
    variant: 'filter',
    groups: [
      {
        id: 'status',
        title: 'Status',
        items: [
          { id: 'all', label: 'All statuses', href: '?' },
          {
            id: 'completed',
            label: 'Completed',
            href: '?status=completed',
            level: 'parent',
          },
          ...['Succeeded', 'Failed', 'Cancelled'].map((label) => ({
            id: label,
            label,
            href: `?status=${label}`,
            level: 'child' as const,
          })),
        ],
      },
    ],
    selectedId: 'Failed',
  },
  render: (args) => (
    <RailLayout>
      <Rail aria-label="Filters" resizeLabel="Resize filters">
        <RailNav {...args} />
      </Rail>
      <RailMain>
        <Placeholder />
      </RailMain>
    </RailLayout>
  ),
};

export const Loading: Story = {
  args: {
    groups: [{ id: 'virtual-objects', title: 'Virtual Objects', items: [] }],
    isLoading: true,
    searchLabel: 'Find a service',
  },
  render: (args) => (
    <RailLayout>
      <Rail aria-label="Services" resizeLabel="Resize services">
        <RailNav {...args} />
      </Rail>
      <RailMain>
        <Placeholder />
      </RailMain>
    </RailLayout>
  ),
};

export const NarrowPicker: Story = {
  args: {
    groups: GROUPS,
    selectedId: 'Ledger',
    searchLabel: 'Find a service',
  },
  parameters: { layout: 'padded' },
  render: ({ groups, selectedId }) => (
    <RailNavPicker
      groups={groups}
      selectedId={selectedId}
      aria-label="Service"
    />
  ),
};

function StatusChecks() {
  const [selected, setSelected] = useState(['running']);
  const toggle = (id: string) => (isSelected: boolean) =>
    setSelected((current) =>
      isSelected ? [...current, id] : current.filter((item) => item !== id),
    );
  return (
    <div className="w-64 p-2">
      <RailSection
        variant="filter"
        title="Status"
        info="Counts come from the stats table."
      >
        <RailCheckRow
          size="sm"
          label="Running"
          isSelected={selected.includes('running')}
          count={<RailCount value="12" />}
          onChange={toggle('running')}
        />
        <RailCheckRow
          size="sm"
          label="Backing off"
          isSelected={selected.includes('backing-off')}
          count={<RailCount value="3" tone="warning" />}
          onChange={toggle('backing-off')}
        />
        <RailCheckRow
          size="sm"
          label="Failed"
          isSelected={selected.includes('failed')}
          count={<RailCount value="1.2K" tone="danger" />}
          onChange={toggle('failed')}
        />
        <RailCheckRow
          size="sm"
          label="Paused"
          isEmpty
          isSelected={selected.includes('paused')}
          count={<RailCount value="0" tone="empty" />}
          onChange={toggle('paused')}
        />
      </RailSection>
    </div>
  );
}

export const CheckRows: Story = {
  args: { groups: [], searchLabel: 'Find a service' },
  parameters: { layout: 'padded' },
  render: () => <StatusChecks />,
};
