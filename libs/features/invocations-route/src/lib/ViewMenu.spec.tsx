import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { ViewMenu, type ScanMode } from './ViewMenu';

function renderMenu(scan: ScanMode, onScanChange = vi.fn()) {
  render(
    <MemoryRouter>
      <ViewMenu scan={scan} onScanChange={onScanChange} />
    </MemoryRouter>,
  );
  return onScanChange;
}

function scanItem(name: 'Partial' | 'Complete') {
  return screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) });
}

describe('ViewMenu', () => {
  it('ticks Complete and shows no dot in a complete scan', async () => {
    renderMenu('complete');
    const button = screen.getByRole('button', { name: 'View' });
    expect(button.querySelector('[aria-hidden="true"] > svg')).toBeNull();

    await userEvent.click(button);
    expect(scanItem('Complete').getAttribute('aria-checked')).toBe('true');
    expect(scanItem('Partial').getAttribute('aria-checked')).toBe('false');
  });

  it('ticks Partial and marks the button with a dot in a partial scan', async () => {
    renderMenu('partial');
    const button = screen.getByRole('button', { name: 'View, partial scan' });
    expect(button.querySelector('[aria-hidden="true"] > svg')).not.toBeNull();

    await userEvent.click(button);
    expect(scanItem('Partial').getAttribute('aria-checked')).toBe('true');
    expect(scanItem('Complete').getAttribute('aria-checked')).toBe('false');
  });

  it('reports the picked scan mode', async () => {
    const onScanChange = renderMenu('complete');
    await userEvent.click(screen.getByRole('button', { name: 'View' }));
    await userEvent.click(scanItem('Partial'));
    expect(onScanChange).toHaveBeenCalledWith('partial');
  });
});
