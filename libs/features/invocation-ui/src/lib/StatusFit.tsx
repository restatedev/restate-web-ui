import { createContext, useContext } from 'react';
import { tv } from '@restate/util-styles';

export const StatusFitContext = createContext(false);

export function useStatusFit() {
  return useContext(StatusFitContext);
}

export const statusFitStyles = tv({
  slots: {
    detail: 'h-4 gap-0.5 rounded-sm border-transparent px-1 py-0 shadow-none',
    detailValue: 'min-w-0 truncate @max-[10rem]/status:hidden',
    detailWord: '@max-[15rem]/status:hidden',
    detailChevrons: '@max-[15rem]/status:hidden',
    timePrefix: '@max-[12rem]/status:hidden',
  },
});
