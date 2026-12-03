import { createContext, useContext } from 'react';
import { tv } from '@restate/util-styles';

export const StatusFitContext = createContext(false);

export function useStatusFit() {
  return useContext(StatusFitContext);
}

export const statusFitStyles = tv({
  slots: {
    detail: 'py-0',
    detailValue: 'min-w-0 truncate @max-[10rem]/status:hidden',
    detailWord: '@max-[15rem]/status:hidden',
    detailChevrons: '@max-[12rem]/status:hidden',
    timePrefix: '@max-[12rem]/status:hidden',
  },
});
