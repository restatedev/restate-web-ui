import { useState } from 'react';
import { showErrorNotification } from '@restate/ui-notification';
import { copyToClipboard } from './copyToClipboard';

const COPIED_MS = 1000;

export function useCopy() {
  const [isCopied, setIsCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await copyToClipboard(text);
    } catch {
      showErrorNotification('Couldn’t copy');
      return;
    }
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), COPIED_MS);
  };
  return { isCopied, copy };
}
