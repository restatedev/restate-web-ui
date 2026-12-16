import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Chip, ChipGroup, ChipKeyText, ChipSegment, ChipText } from './Chip';

describe('Chip', () => {
  it('should render segment content', () => {
    render(
      <Chip>
        <ChipSegment>llm</ChipSegment>
        <ChipSegment>*</ChipSegment>
        <ChipSegment>batch</ChipSegment>
      </Chip>,
    );
    expect(screen.getByText('llm')).toBeTruthy();
    expect(screen.getByText('*')).toBeTruthy();
    expect(screen.getByText('batch')).toBeTruthy();
  });

  it('should apply segment className to the segment background element', () => {
    const { container } = render(
      <Chip>
        <ChipSegment className="bg-accent-subtle">llm</ChipSegment>
      </Chip>,
    );
    const inner = container.querySelector('[data-chip-segment-inner]');
    expect(inner?.className).toContain('bg-accent-subtle');
  });

  it('should render the whole chip as a link when href is provided', () => {
    render(
      <MemoryRouter>
        <Chip href="/limits" aria-label="llm rule">
          <ChipSegment>llm</ChipSegment>
        </Chip>
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'llm rule' });
    expect(link.getAttribute('href')).toBe('/limits');
  });

  it('should not render a link without href', () => {
    render(
      <Chip>
        <ChipSegment>llm</ChipSegment>
      </Chip>,
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('should render a reusable header chip group', () => {
    const { container } = render(
      <ChipGroup variant="header">
        <Chip left="straight" right="angled">
          <ChipSegment>service</ChipSegment>
        </Chip>
        <Chip left="angled" right="straight">
          <ChipSegment>key</ChipSegment>
        </Chip>
      </ChipGroup>,
    );
    const group = container.querySelector('[data-chip-group]');
    expect(group?.className).toContain('mix-blend-tone');
    expect(group?.className).toContain('[--chip-radius:0.625rem]');
    expect(group?.className).toContain('[--chip-slope:5px]');
    expect(group?.className).toContain(
      '[&>[data-chip]:not(:first-child)]:-ml-px',
    );
  });

  it('should render compact connected chip groups', () => {
    const { container } = render(
      <ChipGroup density="compact">
        <Chip left="straight" right="angled">
          <ChipSegment>scope</ChipSegment>
        </Chip>
        <Chip left="angled" right="straight">
          <ChipSegment>identity</ChipSegment>
        </Chip>
      </ChipGroup>,
    );
    const group = container.querySelector('[data-chip-group]');
    expect(group?.className).toContain('[--chip-height:1.5rem]');
    expect(group?.className).toContain('[--chip-slope:5px]');
    expect(group?.className).toContain(
      '[&>[data-chip]:not(:first-child)]:-ml-0.5',
    );
  });

  it('should render chip groups without transition or brightness effects', () => {
    const { container } = render(
      <ChipGroup>
        <Chip right="angled">
          <ChipSegment>scope</ChipSegment>
        </Chip>
      </ChipGroup>,
    );
    const group = container.querySelector('[data-chip-group]');
    expect(group?.className).toContain('transition-none');
    expect(group?.className).toContain('hover:brightness-100');
    expect(group?.className).toContain('[&_[data-chip]]:transition-none');
    expect(group?.className).toContain('[&_[data-chip-root]]:transition-none');
  });

  it('should preserve the angled-edge slope across sizes', () => {
    const { container } = render(
      <>
        <Chip size="sm" right="angled">
          <ChipSegment>small</ChipSegment>
        </Chip>
        <Chip size="md" right="angled">
          <ChipSegment>medium</ChipSegment>
        </Chip>
        <Chip size="lg" right="angled">
          <ChipSegment>large</ChipSegment>
        </Chip>
      </>,
    );
    const chips = container.querySelectorAll('[data-chip]');
    expect(chips[0]?.className).toContain(
      '[--chip-height:var(--chip-height-sm,1.25rem)]',
    );
    expect(chips[0]?.className).toContain('[--chip-slope:5px]');
    expect(chips[1]?.className).toContain('[--chip-height:1.5rem]');
    expect(chips[1]?.className).toContain('[--chip-slope:6px]');
    expect(chips[2]?.className).toContain('[--chip-height:1.625rem]');
    expect(chips[2]?.className).toContain('[--chip-slope:6.5px]');
  });

  it('should size fit groups by their own width and pad each chip by its edges', () => {
    const { container } = render(
      <ChipGroup density="fit">
        <Chip left="straight" right="angled">
          <ChipSegment>Payments</ChipSegment>
        </Chip>
        <Chip left="angled" right="straight">
          <ChipSegment>
            <ChipText fade={false}>acct-1001</ChipText>
          </ChipSegment>
        </Chip>
      </ChipGroup>,
    );
    const group = container.querySelector('[data-chip-group]');
    expect(group?.className).toContain('@container/chips');
    expect(group?.className).toContain('[&_[data-chip]]:[--chip-gap:8px]');
    expect(group?.className).toContain(
      '@max-[11rem]/chips:[&_[data-chip]]:[--chip-gap:7px]',
    );
    const [first, last] = container.querySelectorAll('[data-chip]');
    expect(first?.className).toContain('[--chip-pl:calc(var(--chip-gap)-2px)]');
    expect(first?.className).toContain(
      '[--chip-pr:calc(var(--chip-gap)-1px+var(--chip-slope)/2)]',
    );
    expect(last?.className).toContain(
      '[--chip-pl:calc(var(--chip-gap)-1px+var(--chip-slope)/2)]',
    );
    expect(last?.className).toContain('[--chip-pr:calc(var(--chip-gap)-2px)]');
    expect(
      container.querySelector('[data-chip-segment-inner]')?.className,
    ).toContain('pl-(--chip-pl)');
  });

  it('should fade cut text inside the end padding of fit chips', () => {
    render(
      <ChipGroup density="fit">
        <Chip>
          <ChipSegment>chargePaymentMethod()</ChipSegment>
        </Chip>
        <Chip>
          <ChipSegment>
            <ChipText fade={false}>acct-1001</ChipText>
          </ChipSegment>
        </Chip>
      </ChipGroup>,
    );
    const faded = screen.getByText('chargePaymentMethod()');
    expect(faded.hasAttribute('data-chip-text')).toBe(true);
    expect(faded.className).toContain('pr-(--chip-pr)');
    expect(faded.className).toContain('[mask-image:');
    expect(faded.className).not.toContain('truncate');
    const plain = screen.getByText('acct-1001');
    expect(plain.className).toContain('truncate');
    expect(plain.className).not.toContain('[mask-image:');
  });

  it('should keep the ellipsis and segment padding outside fit groups', () => {
    const { container } = render(
      <Chip left="angled">
        <ChipSegment>
          <ChipText>send()</ChipText>
        </ChipSegment>
      </Chip>,
    );
    expect(screen.getByText('send()').className).toContain('truncate');
    expect(screen.getByText('send()').className).not.toContain('pr-(');
    expect(container.querySelector('[data-chip]')?.className).not.toContain(
      '--chip-pl',
    );
  });

  it.each(['tight', 'fit'] as const)(
    'keeps the same size and spacing for direct and wrapped chips in %s groups',
    (density) => {
      const { container } = render(
        <ChipGroup density={density}>
          <Chip right="angled">scope</Chip>
          <span>
            <Chip left="angled">key</Chip>
          </span>
        </ChipGroup>,
      );
      const classes = container.querySelector('[data-chip-group]')?.className;
      expect(classes).toContain(
        '[--chip-height:var(--chip-height-sm,1.25rem)]',
      );
      expect(classes).toContain('[&_[data-chip]]:[--chip-slope:4px]');
      expect(classes).toContain('[&>:not(:first-child)]:-ml-[2px]');
      expect(classes).not.toContain(
        '@max-[11rem]/chips:[&_[data-chip]]:[--chip-slope:',
      );
    },
  );

  it('keeps the flat bottom specific to header tabs', () => {
    const { container } = render(
      <>
        <Chip variant="tab">Invocations</Chip>
        <Chip>order-1089</Chip>
      </>,
    );
    const [back, key] = container.querySelectorAll('[data-chip-root]');
    expect(back?.className).toContain('md:rounded-b-none');
    expect(key?.className).not.toContain('md:rounded-b-none');
  });

  it('should render angled borders without CSS filters', () => {
    const { container } = render(
      <Chip right="angled">
        <ChipSegment>scope</ChipSegment>
      </Chip>,
    );
    const chip = container.querySelector('[data-chip]');
    const root = container.querySelector('[data-chip-root]');
    expect(chip?.className).toContain('p-px');
    expect(chip?.className).toContain('[clip-path:var(--chip-clip)]');
    expect(chip?.className).toContain(
      '[--chip-inner-radius:calc(var(--chip-radius)-1px)]',
    );
    expect(root?.className).toContain('h-full');
    expect(root?.className).toContain('[clip-path:var(--chip-inner-clip)]');
    expect(chip?.className).not.toContain('filter:drop-shadow');
    expect(root?.className).not.toContain('drop-shadow');
  });

  it('should render the whole chip group as a link when href is provided', () => {
    render(
      <MemoryRouter>
        <ChipGroup href="/objects" aria-label="object target">
          <Chip>
            <ChipSegment>object</ChipSegment>
          </Chip>
        </ChipGroup>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('link', { name: 'object target' }).getAttribute('href'),
    ).toBe('/objects');
  });

  it('should keep both ends of a long key', () => {
    const key = '7714f07a-5fce-46d5-979e-a6ba8b655411';
    const { container } = render(<ChipKeyText value={key} />);

    expect(container.textContent).toBe(key);
    expect(screen.getByText('55411')).toBeTruthy();
  });

  it('should keep a long key in one piece when it is cut at the end', () => {
    const key = '7714f07a-5fce-46d5-979e-a6ba8b655411';
    render(<ChipKeyText value={key} cut="end" />);

    expect(screen.getByText(key)).toBeTruthy();
  });

  it('should keep a short key in one piece', () => {
    render(<ChipKeyText value="workflow-1352" />);

    expect(screen.getByText('workflow-1352')).toBeTruthy();
  });
});
