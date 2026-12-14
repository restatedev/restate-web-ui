import { createContext, type ComponentProps, type ReactNode } from 'react';
import { mergeRefs } from 'react-aria';

export const WindowedCellsContext = createContext(false);

type FlatCellAttributes = ComponentProps<'div'>;
export const FlatCellContext = createContext<
  FlatCellAttributes | ((value: ReactNode) => FlatCellAttributes) | null
>(null);

export function withHeaderText(
  attrs: FlatCellAttributes,
  capture?: (value: string) => void,
) {
  if (!capture) return attrs;
  return (value: ReactNode) => ({
    ...attrs,
    ref: mergeRefs(attrs.ref, (element: HTMLDivElement | null) => {
      if (element)
        capture(
          typeof value === 'string' || typeof value === 'number'
            ? String(value)
            : '',
        );
    }),
  });
}
