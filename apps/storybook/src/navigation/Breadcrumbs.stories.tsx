import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Breadcrumbs,
  BreadcrumbsProvider,
  CrumbContent,
  type BreadcrumbComponentProps,
  type PageDefinition,
} from '@restate/ui-breadcrumbs';
import { Chip, ChipGroup, ChipSegment } from '@restate/ui-chip';
import { Copy } from '@restate/ui-copy';
import { Header } from '@restate/ui-header';
import { Icon, IconName } from '@restate/ui-icons';

const meta = {
  title: 'Navigation/Breadcrumbs',
  component: Breadcrumbs,
  parameters: {
    layout: 'padded',
    docs: { story: { inline: false, height: '260px' } },
  },
} satisfies Meta<typeof Breadcrumbs>;

export default meta;
type Story = StoryObj<typeof meta>;

function InvocationCrumbContent({ crumb }: BreadcrumbComponentProps) {
  return (
    <>
      <CrumbContent crumb={crumb} />
      <Copy copyText={crumb.label} size="2xs" tone="muted" />
    </>
  );
}

const pages: PageDefinition[] = [
  {
    pattern: '/invocations',
    kind: 'list',
    resource: 'invocations',
    label: 'Invocations',
    icon: IconName.Invocation,
  },
  {
    pattern: '/invocations/:id',
    currentOnly: true,
    kind: 'detail',
    resource: 'invocations',
    label: (params) => params['id'] ?? '',
    icon: IconName.Invocation,
    Content: InvocationCrumbContent,
  },
  {
    pattern: '/services',
    kind: 'list',
    resource: 'services',
    label: 'Services',
    icon: IconName.Box,
  },
  {
    pattern: '/services/:service',
    kind: 'detail',
    resource: 'services',
    label: (params) => params['service'] ?? '',
    icon: IconName.Box,
  },
];

const invocationId = 'inv_1gQNFQQ1HLWM7jo57gxCUiOlQ5nBYztfXV';

const invocationTrail = ['/invocations', `/invocations/${invocationId}`];

function Trail({ steps, children }: PropsWithChildren<{ steps: string[] }>) {
  const navigate = useNavigate();
  const { key, pathname } = useLocation();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    navigate(steps[index] ?? '/');
  }, [index, navigate, steps]);

  useEffect(() => {
    if (pathname === steps[index] && index < steps.length - 1) {
      setIndex(index + 1);
    }
  }, [key, pathname, index, steps]);

  return <BreadcrumbsProvider pages={pages}>{children}</BreadcrumbsProvider>;
}

function Target() {
  return (
    <ChipGroup density="compact" className="min-w-0 flex-[0_1_auto]">
      <Chip left="straight" right="angled" size="lg">
        <ChipSegment tone="raised">
          <Icon name={IconName.Box} size="xs" />
          Checkout
        </ChipSegment>
      </Chip>
      <Chip left="angled" right="straight" size="lg">
        <ChipSegment tone="muted">process()</ChipSegment>
      </Chip>
    </ChipGroup>
  );
}

const serviceTrail = ['/services', '/services/Checkout'];
const fromService = [
  ...serviceTrail,
  '/invocations/inv_first',
  `/invocations/${invocationId}`,
];

export const FromService: Story = {
  render: () => (
    <Trail steps={fromService}>
      <Header trail={<Breadcrumbs />}>
        <Target />
      </Header>
    </Trail>
  ),
};

export const Back: Story = {
  render: () => (
    <Trail steps={serviceTrail}>
      <Header trail={<Breadcrumbs variant="back" />}>
        <ChipGroup variant="header">
          <Chip left="straight" right="straight" size="lg">
            <ChipSegment>
              <Icon name={IconName.Box} size="xs" />
              Checkout
            </ChipSegment>
          </Chip>
        </ChipGroup>
      </Header>
    </Trail>
  ),
};

export const Flat: Story = {
  render: () => (
    <Trail steps={invocationTrail}>
      <Header trail={<Breadcrumbs />}>
        <Target />
      </Header>
    </Trail>
  ),
};
