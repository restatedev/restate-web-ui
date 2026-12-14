import type { ReactNode } from 'react';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: 'min-w-0 truncate px-0.5 font-mono leading-5 font-medium text-tertiary',
});

export function StepLabel({ children }: { children: ReactNode }) {
  return <span className={styles()}>{children}</span>;
}
