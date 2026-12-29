import { ErrorBoundary } from '@restate/ui-error';
import { useEffect, useState } from 'react';
import type { ChartProps } from './types';

let loaded: typeof import('./EChart') | undefined;

export function Chart<T extends object>(props: ChartProps<T>) {
  const { width = '100%', height = '100%', style, className } = props;
  const [library, setLibrary] = useState(loaded);
  const space = (
    <div className={className} style={{ width, height, ...style }} />
  );

  useEffect(() => {
    if (library) return;
    import('./EChart').then((module) => {
      loaded = module;
      setLibrary(module);
    }, console.error);
  }, [library]);

  if (!library) return space;
  return (
    <ErrorBoundary fallback={space}>
      <library.default {...props} />
    </ErrorBoundary>
  );
}
