import { tv } from '@restate/util-styles';

export const scopeRowStyles = tv({
  slots: {
    button: 'group/scope-row',
    icon: 'text-subtle transition-colors duration-200 group-hover/scope-row:text-tertiary',
  },
})();
