import { tv } from '@restate/util-styles';

export const scopeRowStyles = tv({
  slots: {
    button:
      'group/scope-row flex h-8.5 items-center border-tint-subtle bg-surface/70 bg-none! text-muted transition-colors duration-200 hover:bg-surface hover:text-secondary pressed:bg-muted',
    icon: 'text-subtle transition-colors duration-200 group-hover/scope-row:text-tertiary',
  },
})();
