import { createContext, useContext } from 'react';

export type InvocationTableLook = 'default' | 'compact';

export const InvocationTableLookContext =
  createContext<InvocationTableLook>('default');

export function useInvocationTableLook() {
  return useContext(InvocationTableLookContext);
}
