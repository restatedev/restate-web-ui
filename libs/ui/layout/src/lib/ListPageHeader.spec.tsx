import { IconName } from '@restate/ui-icons';
import { render, screen } from '@testing-library/react';
import { ListPageHeader } from './ListPageHeader';

describe('ListPageHeader', () => {
  it('keeps the description and its links visible below the page title', () => {
    render(
      <ListPageHeader icon={IconName.Workflow} title="Workflows">
        Browse workflow runs. <a href="#workflow">Learn more</a>
      </ListPageHeader>,
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Workflows',
    });
    expect(heading.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('paragraph').textContent).toContain(
      'Browse workflow runs.',
    );
    expect(
      screen.getByRole('link', { name: 'Learn more' }).getAttribute('href'),
    ).toBe('#workflow');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('omits the paragraph without a description', () => {
    render(<ListPageHeader icon={IconName.Database} title="State" />);
    expect(screen.queryByRole('paragraph')).toBeNull();
  });
});
