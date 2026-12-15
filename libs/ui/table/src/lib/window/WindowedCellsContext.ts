import { createContext, type ComponentProps, type ReactNode } from 'react';
import { mergeRefs } from 'react-aria';

export const WindowedCellsContext = createContext(false);

interface FlatCellOptions {
  attrs: ComponentProps<'div'>;
  captureHeaderText?: (value: string) => void;
}

export const FlatCellContext = createContext<FlatCellOptions | null>(null);

export function getFlatCellProps(
  { attrs, captureHeaderText }: FlatCellOptions,
  children: ReactNode,
) {
  if (!captureHeaderText) return attrs;
  const text =
    typeof children === 'string' || typeof children === 'number'
      ? String(children)
      : '';
  return {
    ...attrs,
    ref: mergeRefs(attrs.ref, (element: HTMLDivElement | null) => {
      if (element) captureHeaderText(text);
    }),
  };
}
