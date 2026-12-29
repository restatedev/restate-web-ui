import { act, fireEvent, render, screen } from '@testing-library/react';
import { Copy } from './Copy';
import { copyToClipboard } from './copyToClipboard';

function setClipboard(clipboard: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: clipboard,
  });
}

function setExecCommand(run: () => boolean) {
  const execCommand = vi.fn(run);
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: execCommand,
  });
  return execCommand;
}

function browserCopies(copied: string[]) {
  return () => {
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { setData: (_type: string, text: string) => copied.push(text) },
    });
    document.body.dispatchEvent(event);
    return true;
  };
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

describe('copyToClipboard', () => {
  it('uses the clipboard API when the browser has it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    const execCommand = setExecCommand(() => true);
    await copyToClipboard('inv_1');
    expect(writeText).toHaveBeenCalledWith('inv_1');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('copies the exact text on plain HTTP, where the API is missing', async () => {
    setClipboard(undefined);
    const copied: string[] = [];
    setExecCommand(browserCopies(copied));
    await copyToClipboard('  {\n  "a": 1\n}\n');
    expect(copied).toEqual(['  {\n  "a": 1\n}\n']);
  });

  it('copies when the browser refuses the clipboard API', async () => {
    setClipboard({
      writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')),
    });
    const copied: string[] = [];
    setExecCommand(browserCopies(copied));
    await copyToClipboard('inv_1');
    expect(copied).toEqual(['inv_1']);
  });

  it('keeps the focus, the selection and the page as they were', async () => {
    setClipboard(undefined);
    setExecCommand(browserCopies([]));
    render(
      <>
        <p>selected text</p>
        <button>focused</button>
      </>,
    );
    screen.getByRole('button').focus();
    getSelection()?.selectAllChildren(screen.getByText('selected text'));
    const html = document.body.innerHTML;
    await copyToClipboard('inv_1');
    expect(document.activeElement).toBe(screen.getByRole('button'));
    expect(getSelection()?.toString()).toBe('selected text');
    expect(document.body.innerHTML).toBe(html);
  });

  it('fails when nothing was copied', async () => {
    setClipboard(undefined);
    setExecCommand(() => true);
    await expect(copyToClipboard('inv_1')).rejects.toThrow();
    setExecCommand(() => false);
    await expect(copyToClipboard('inv_1')).rejects.toThrow();
  });
});

describe('Copy', () => {
  it('says "Copied" only after a real copy', async () => {
    let finish: VoidFunction = () => undefined;
    setClipboard({
      writeText: () => new Promise<void>((resolve) => (finish = resolve)),
    });
    render(<Copy copyText="inv_1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('does not say "Copied" when copying failed', async () => {
    setClipboard(undefined);
    setExecCommand(() => false);
    render(<Copy copyText="inv_1" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });
});
