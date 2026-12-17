import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { ScanMenu, type ScanMode } from './ScanMenu';

function renderMenu(scan: ScanMode, onScanChange = vi.fn()) {
  render(
    <MemoryRouter>
      <ScanMenu scan={scan} onScanChange={onScanChange} />
    </MemoryRouter>,
  );
  return onScanChange;
}

function scanItem(name: 'Partial' | 'Complete') {
  return screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) });
}

describe('ScanMenu', () => {
  it('returns keyboard focus to Scan when the menu is dismissed', async () => {
    const user = userEvent.setup();
    const onScanChange = renderMenu('complete');
    const button = screen.getByRole('button', { name: 'Scan' });
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(onScanChange).not.toHaveBeenCalled();
  });

  it('ticks Complete and shows no dot in a complete scan', async () => {
    renderMenu('complete');
    const button = screen.getByRole('button', { name: 'Scan' });
    expect(button.textContent).toBe('Scan');
    expect(button.querySelectorAll('svg')).toHaveLength(1);
    expect(button.querySelector('[aria-hidden="true"] > svg')).toBeNull();

    await userEvent.click(button);
    expect(scanItem('Complete').getAttribute('aria-checked')).toBe('true');
    expect(scanItem('Partial').getAttribute('aria-checked')).toBe('false');
  });

  it('ticks Partial and marks the button with a dot in a partial scan', async () => {
    renderMenu('partial');
    const button = screen.getByRole('button', { name: 'Scan, partial scan' });
    expect(button.querySelector('[aria-hidden="true"] > svg')).not.toBeNull();

    await userEvent.click(button);
    expect(scanItem('Partial').getAttribute('aria-checked')).toBe('true');
    expect(scanItem('Complete').getAttribute('aria-checked')).toBe('false');
  });

  it('reports the picked scan mode', async () => {
    const onScanChange = renderMenu('complete');
    await userEvent.click(screen.getByRole('button', { name: 'Scan' }));
    await userEvent.click(scanItem('Partial'));
    expect(onScanChange).toHaveBeenCalledWith('partial');
  });
});
