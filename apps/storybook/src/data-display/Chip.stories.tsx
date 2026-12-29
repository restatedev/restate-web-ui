import type { Meta, StoryObj } from '@storybook/react-vite';
import { Chip, ChipGroup, ChipSegment, ChipText } from '@restate/ui-chip';
import { Icon, IconName } from '@restate/ui-icons';

const meta = {
  title: 'Data display/Chip',
  component: Chip,
  args: { size: 'lg' },
  argTypes: {
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
    left: { control: 'inline-radio', options: ['straight', 'angled'] },
    right: { control: 'inline-radio', options: ['straight', 'angled'] },
  },
} satisfies Meta<typeof Chip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Chip {...args}>
      <ChipSegment>
        <Icon name={IconName.Box} size="xs" />
        Checkout
      </ChipSegment>
    </Chip>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      {(['sm', 'md', 'lg'] as const).map((size) => (
        <Chip key={size} size={size}>
          <ChipSegment>{size}</ChipSegment>
        </Chip>
      ))}
    </div>
  ),
};

export const Tones: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      {(['raised', 'subtle', 'muted', 'scope'] as const).map((tone) => (
        <Chip key={tone} size="lg">
          <ChipSegment tone={tone}>{tone}</ChipSegment>
        </Chip>
      ))}
    </div>
  ),
};

export const Target: Story = {
  render: () => (
    <ChipGroup density="compact">
      <Chip left="straight" right="angled" size="lg">
        <ChipSegment tone="raised">
          <Icon name={IconName.Box} size="xs" />
          Checkout
        </ChipSegment>
      </Chip>
      <Chip left="angled" right="angled" size="lg">
        <ChipSegment tone="subtle">
          <Icon name={IconName.VirtualObject} size="xs" />
          cart-1042
        </ChipSegment>
      </Chip>
      <Chip left="angled" right="straight" size="lg">
        <ChipSegment tone="muted">process()</ChipSegment>
      </Chip>
    </ChipGroup>
  ),
};

export const Fit: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {[120, 170, 300].map((width) => (
        <div key={width} style={{ width }}>
          <ChipGroup density="fit">
            <Chip
              left="straight"
              right="angled"
              containerClassName="min-w-7 flex-[0_3_auto]"
            >
              <ChipSegment tone="raised">PaymentProcessingService</ChipSegment>
            </Chip>
            <Chip
              left="angled"
              right="angled"
              containerClassName="min-w-17 flex-[0_10_auto]"
            >
              <ChipSegment tone="subtle">
                <ChipText fade={false}>acct-1042</ChipText>
              </ChipSegment>
            </Chip>
            <Chip
              left="angled"
              right="straight"
              containerClassName="min-w-7 flex-[0_1_auto]"
            >
              <ChipSegment tone="muted">chargePaymentMethod()</ChipSegment>
            </Chip>
          </ChipGroup>
        </div>
      ))}
    </div>
  ),
};

export const Link: Story = {
  render: () => (
    <Chip size="lg" href="/services/Checkout" aria-label="Open Checkout">
      <ChipSegment tone="raised">
        <Icon name={IconName.Box} size="xs" />
        Checkout
      </ChipSegment>
    </Chip>
  ),
};
