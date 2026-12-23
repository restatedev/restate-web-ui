import { fireEvent, render, screen } from '@testing-library/react';
import { createRecordHeight, HeightResizer } from './ConsoleHeight';

const STORAGE_KEY = 'restate:introspection-row-height';

function resizeWindow(height: number) {
  window.innerHeight = height;
  window.dispatchEvent(new Event('resize'));
}

describe('createRecordHeight', () => {
  const initialHeight = window.innerHeight;
  beforeEach(() => {
    window.localStorage.clear();
    resizeWindow(900);
  });
  afterEach(() => resizeWindow(initialHeight));

  it('follows the window until a height is chosen', () => {
    const height = createRecordHeight();
    const panel = document.createElement('section');
    const onResize = vi.fn();
    height.attach(panel, onResize);
    expect(panel.style.getPropertyValue('--record-height')).toBe('448px');

    resizeWindow(500);
    expect(panel.style.getPropertyValue('--record-height')).toBe('260px');
    expect(onResize).toHaveBeenCalledTimes(1);

    height.attach(null);
    resizeWindow(900);
    expect(onResize).toHaveBeenCalledTimes(1);
  });

  it('follows the window again once the default height is back', () => {
    const height = createRecordHeight();
    height.set(472);
    height.save();
    height.set(448);
    height.save();
    resizeWindow(500);
    expect(height.get()).toBe(260);
  });

  it('leaves room for the table header and a row', () => {
    const height = createRecordHeight();
    resizeWindow(720);
    height.set(10_000);
    expect(height.get()).toBe(720 - 176);
    resizeWindow(1200);
    height.set(10_000);
    expect(height.get()).toBe(960);
  });

  it('shrinks a chosen height in a small window without forgetting it', () => {
    window.localStorage.setItem(STORAGE_KEY, '700');
    const height = createRecordHeight();
    resizeWindow(600);
    render(
      <HeightResizer height={height} controls="panel" aria-label="Resize" />,
    );
    expect(height.get()).toBe(424);

    const separator = screen.getByRole('separator');
    separator.setPointerCapture = vi.fn();
    fireEvent.pointerDown(separator, { button: 0 });
    fireEvent.lostPointerCapture(separator);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('700');

    resizeWindow(1000);
    expect(height.get()).toBe(700);
  });
});
