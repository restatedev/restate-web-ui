import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type PropsWithChildren } from 'react';
import { Input as AriaInput, Label, SearchField } from 'react-aria-components';
import { expect, fn, within } from 'storybook/test';
import { Chip, ChipSegment } from '@restate/ui-chip';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelSection,
  ContentPanelToolbar,
  type ContentPanelTabs,
  RefreshButton,
} from '@restate/ui-content-panel';
import { Header } from '@restate/ui-header';
import { Icon, IconName } from '@restate/ui-icons';
import { FocusShortcutKey } from '@restate/ui-keyboard';
import { ListPageHeader } from '@restate/ui-layout';
import { Cell, PanelTable, type PanelTableColumn } from '@restate/ui-table';
import { TruncateWithTooltip } from '@restate/ui-tooltip';

const meta = {
  title: 'Layout/ContentPanel',
  component: ContentPanel,
  parameters: {
    layout: 'fullscreen',
    docs: { story: { inline: false, height: '620px' } },
  },
} satisfies Meta<typeof ContentPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

interface Instance {
  id: string;
  inbox: number;
  lockAcquired: string;
}

const instances: Instance[] = [
  { id: 'cart-1042', inbox: 3, lockAcquired: '2 min ago' },
  { id: 'cart-1043', inbox: 0, lockAcquired: '14 min ago' },
  { id: 'cart-1051', inbox: 12, lockAcquired: '1 h ago' },
  { id: 'cart-1068', inbox: 1, lockAcquired: '3 h ago' },
  { id: 'cart-1072', inbox: 0, lockAcquired: 'yesterday' },
  { id: 'cart-1090', inbox: 5, lockAcquired: 'yesterday' },
];

const columns: PanelTableColumn[] = [
  {
    id: 'identity',
    name: 'Virtual Object instance',
    isRowHeader: true,
    minWidth: 320,
  },
  {
    id: 'inbox',
    name: 'Inbox',
    numeric: true,
    defaultWidth: 220,
    minWidth: 180,
  },
  { id: 'lockAcquired', name: 'Lock acquired', defaultWidth: 150 },
];

function InstancesTable() {
  return (
    <PanelTable
      aria-label="Virtual Object instances"
      columns={columns}
      items={instances}
      numOfRows={6}
      renderCell={(item, column) => {
        if (column.id === 'inbox') {
          return <Cell numeric>{item.inbox}</Cell>;
        }
        if (column.id === 'lockAcquired') {
          return <Cell>{item.lockAcquired}</Cell>;
        }
        return (
          <Cell className="overflow-visible">
            <Chip
              left="straight"
              right="straight"
              size="lg"
              href={`/virtual-objects/Cart/${item.id}`}
              aria-label={`Virtual Object instance Cart/${item.id}`}
            >
              <ChipSegment tone="raised">
                <Icon name={IconName.VirtualObject} size="xs" />
                {item.id}
              </ChipSegment>
            </Chip>
          </Cell>
        );
      }}
    />
  );
}

function FilterField() {
  const [filter, setFilter] = useState('');
  return (
    <SearchField
      aria-label="Search Virtual Objects"
      value={filter}
      onChange={setFilter}
      enterKeyHint="search"
      className="group flex min-h-8.5 max-w-[48ch] min-w-0 flex-[1_1_48ch] items-center rounded-lg border border-default bg-surface text-primary shadow-xs hover:border-strong has-[input[data-focused=true]]:border-accent-strong has-[input[data-focused=true]]:ring-1 has-[input[data-focused=true]]:ring-focus pointer-coarse:min-h-11"
    >
      <Label className="sr-only">Search Virtual Objects</Label>
      <Icon name={IconName.Search} size="md" tone="muted" className="ml-2" />
      <AriaInput
        placeholder="Search Virtual Objects"
        className="min-h-8 w-full min-w-0 border-0 bg-transparent py-1 pr-1 pl-1.5 text-sm text-current shadow-none outline-none placeholder:text-muted focus:border-0 focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
      />
      <FocusShortcutKey variant="light" className="mr-1 shrink-0" />
    </SearchField>
  );
}

const refresh = {
  label: 'Refresh Virtual Objects',
  busyLabel: 'Refreshing Virtual Objects',
  isFetching: false,
  onClick: fn(),
};

function ListPage({ children }: PropsWithChildren) {
  return (
    <div className="relative flex h-screen min-h-0 flex-col [--cp-toolbar-top:0.75rem] [--cp-toolbar-tuck:0.75rem]">
      <ListPageHeader icon={IconName.VirtualObject} title="Virtual Objects">
        Browse the Virtual Object instances that have invocations in flight.
      </ListPageHeader>
      {children}
    </div>
  );
}

function serviceTabs(services: string[]): ContentPanelTabs {
  return {
    items: services.map((service) => ({
      id: service,
      label: (
        <span className="block max-w-[18ch]">
          <TruncateWithTooltip hideCopy tooltipContent={service}>
            {service}
          </TruncateWithTooltip>
        </span>
      ),
      menuLabel: service,
    })),
    defaultId: services[0],
    queryParam: 'service',
    maxVisible: 5,
  };
}

export const Default: Story = {
  render: () => (
    <ListPage>
      <ContentPanel tabs={serviceTabs(['Cart', 'Checkout', 'Inventory'])}>
        <ContentPanelToolbar variant="search">
          <FilterField />
          <RefreshButton {...refresh} />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <ContentPanelSection flush>
            <InstancesTable />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </ListPage>
  ),
};

export const MoreTabs: Story = {
  render: () => (
    <ListPage>
      <ContentPanel
        tabs={serviceTabs([
          'Cart',
          'Checkout',
          'Inventory',
          'Loyalty',
          'Notifications',
          'Payments',
          'Shipping',
        ])}
      >
        <ContentPanelToolbar variant="search">
          <FilterField />
          <RefreshButton {...refresh} />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <ContentPanelSection flush>
            <InstancesTable />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </ListPage>
  ),
};

export const WithoutTabs: Story = {
  render: () => (
    <ListPage>
      <ContentPanel>
        <ContentPanelToolbar variant="search">
          <FilterField />
          <RefreshButton {...refresh} />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <ContentPanelSection flush>
            <InstancesTable />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </ListPage>
  ),
};

export const Refreshing: Story = {
  render: () => (
    <ListPage>
      <ContentPanel>
        <ContentPanelToolbar variant="search">
          <FilterField />
          <RefreshButton {...refresh} isFetching />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <ContentPanelSection flush>
            <InstancesTable />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </ListPage>
  ),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: refresh.busyLabel,
    });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');
  },
};

function Target() {
  return (
    <Chip left="straight" right="straight" size="lg">
      <ChipSegment tone="raised">
        <Icon name={IconName.VirtualObject} size="xs" />
        Cart / cart-1042
      </ChipSegment>
    </Chip>
  );
}

export const DetailsPage: Story = {
  render: () => (
    <div className="flex h-screen min-h-0 flex-col pt-4 [--cp-toolbar-top:5rem] [--cp-toolbar-tuck:5rem]">
      <Header icon={IconName.VirtualObject} iconLabel="Virtual Object">
        <Target />
      </Header>
      <ContentPanel
        variant="details"
        tabs={{
          items: [
            { id: 'recent', label: 'Recent invocations' },
            { id: 'exclusive', label: 'Inbox' },
            { id: 'state', label: 'State' },
          ],
          defaultId: 'recent',
          queryParam: 'tab',
        }}
      >
        <ContentPanelToolbar className="justify-end gap-1 px-1 pb-1">
          <RefreshButton {...refresh} />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <ContentPanelSection flush>
            <InstancesTable />
          </ContentPanelSection>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  ),
};
