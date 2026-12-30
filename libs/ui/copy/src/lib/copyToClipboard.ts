function copyWithCopyEvent(text: string) {
  let isCopied = false;
  const onCopy = (event: ClipboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    event.clipboardData?.setData('text/plain', text);
    isCopied = event.clipboardData !== null;
  };
  const selection = document.getSelection();
  const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, i) =>
    selection?.getRangeAt(i),
  );
  const target = document.createElement('span');
  target.textContent = '.';
  target.style.cssText =
    'position:fixed;top:0;opacity:0;-webkit-user-select:text;user-select:text';
  document.body.appendChild(target);
  selection?.selectAllChildren(target);
  window.addEventListener('copy', onCopy, true);
  try {
    if (!document.execCommand('copy') || !isCopied) {
      throw new Error('The browser did not allow copying');
    }
  } finally {
    window.removeEventListener('copy', onCopy, true);
    target.remove();
    selection?.removeAllRanges();
    for (const range of ranges) {
      if (range) selection?.addRange(range);
    }
  }
}

export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    copyWithCopyEvent(text);
  }
}
