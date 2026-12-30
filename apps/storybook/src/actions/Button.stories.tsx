import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Button, SubmitButton } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';

const meta = {
  title: 'Actions/Button',
  component: Button,
  args: { children: 'Register deployment', onClick: fn() },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: [
        'primary',
        'secondary',
        'destructive',
        'icon',
        'ghost',
        'floating',
        'frosted',
      ],
    },
    size: { control: 'inline-radio', options: ['2xs', 'xs', 'sm', 'md', 'lg'] },
    disabled: { control: 'boolean' },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = { args: { variant: 'primary' } };

export const Secondary: Story = {
  args: { variant: 'secondary', children: 'Cancel' },
};

export const Destructive: Story = {
  args: { variant: 'destructive', children: 'Kill invocation' },
};

export const Disabled: Story = { args: { disabled: true } };

export const Variants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="primary">
        Primary
      </Button>
      <Button {...args} variant="secondary">
        Secondary
      </Button>
      <Button {...args} variant="destructive">
        Destructive
      </Button>
      <Button {...args} variant="icon" aria-label="Refresh">
        <Icon name={IconName.Retry} size="md" />
      </Button>
      <Button {...args} variant="ghost">
        Ghost
      </Button>
      <Button {...args} variant="primary" disabled>
        Disabled
      </Button>
    </div>
  ),
};

export const Floating: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="floating">
        <Icon name={IconName.ArrowDown} size="sm" />5 new entries
      </Button>
      <Button {...args} variant="floating" size="xs">
        <Icon name={IconName.Retry} size="sm" />3 new invocations
      </Button>
    </div>
  ),
};

export const Frosted: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button {...args} variant="frosted">
        All scopes
      </Button>
      <Button {...args} variant="frosted" aria-label="Search">
        <Icon name={IconName.Search} size="md" />
      </Button>
    </div>
  ),
};

export const Ghost: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="ghost">
        Last result
      </Button>
      <Button {...args} variant="ghost">
        <Icon name={IconName.Pencil} size="xs" />
        Edit
      </Button>
      <Button {...args} variant="ghost" size="xs">
        <Icon name={IconName.RetryNow} size="xs" />
        Reset
      </Button>
      <Button {...args} variant="ghost" size="xs">
        12 entries
        <Icon name={IconName.ChevronsUpDown} size="xs" tone="muted" />
      </Button>
      <Button {...args} variant="ghost" disabled>
        Disabled
      </Button>
    </div>
  ),
};

export const Sizes: Story = {
  render: (args) => (
    <div className="flex flex-col gap-6">
      <div className="flex items-end gap-4">
        {(['xs', 'sm', 'md'] as const).map((size) => (
          <span key={size} className="flex flex-col items-center gap-2">
            <Button {...args} variant="secondary" size={size}>
              Register deployment
            </Button>
            <code className="font-mono text-2xs text-tertiary">{size}</code>
          </span>
        ))}
      </div>
      <div className="flex items-end gap-4">
        {(['2xs', 'xs', 'sm', 'md', 'lg'] as const).map((size) => (
          <span key={size} className="flex flex-col items-center gap-2">
            <Button {...args} variant="icon" size={size} aria-label="Refresh">
              <Icon
                name={IconName.Retry}
                size={size === '2xs' ? '2xs' : 'sm'}
              />
            </Button>
            <code className="font-mono text-2xs text-tertiary">{size}</code>
          </span>
        ))}
      </div>
    </div>
  ),
};

export const ListToolbar: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-1">
      <Button {...args} variant="secondary" size="lg">
        <Icon name={IconName.ListFilter} size="sm" />
        All
        <Icon name={IconName.ChevronsUpDown} size="xs" />
      </Button>
      <Button {...args} variant="ghost" size="lg">
        <Icon name={IconName.TableProperties} size="sm" />
        View
      </Button>
      <Button {...args} variant="icon" size="lg" aria-label="Refresh">
        <Icon name={IconName.Retry} size="sm" />
      </Button>
      <Button {...args} variant="ghost" size="lg" disabled>
        Clear filters
      </Button>
    </div>
  ),
};

export const Submit: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <SubmitButton>Save</SubmitButton>
      <SubmitButton isPending>Saving</SubmitButton>
      <SubmitButton variant="destructive">Delete</SubmitButton>
    </div>
  ),
};
