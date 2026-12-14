import { createContext, type ComponentProps } from 'react';

export const WindowedCellsContext = createContext(false);
export const FlatCellContext = createContext<ComponentProps<'div'> | null>(
  null,
);
