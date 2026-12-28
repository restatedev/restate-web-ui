import { ErrorBoundary } from '@restate/ui-error';
import { lazy, Suspense } from 'react';
import type { ChartProps } from './types';

const EChart = lazy(() => import('./EChart'));

export function Chart<T extends object>(props: ChartProps<T>) {
  const { width = '100%', height = '100%', style, className } = props;
  const space = (
    <div className={className} style={{ width, height, ...style }} />
  );

  return (
    <ErrorBoundary fallback={space}>
      <Suspense fallback={space}>
        <EChart {...(props as unknown as ChartProps<object>)} />
      </Suspense>
    </ErrorBoundary>
  );
}
