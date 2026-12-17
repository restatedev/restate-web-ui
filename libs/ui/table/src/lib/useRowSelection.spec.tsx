import { act, renderHook } from '@testing-library/react';
import { it, expect } from 'vitest';
import { useRowSelection } from './useRowSelection';

it('drops hidden action targets synchronously and never resurrects them when search is cleared', () => {
  const rows = [{ id: 'one' }, { id: 'two' }];
  const { result, rerender } = renderHook(useRowSelection, {
    initialProps: rows,
  });
  act(() => result.current.setSelectedIds(new Set(['one', 'two'])));
  rerender(rows.slice(1));
  expect([...result.current.selectedIds]).toEqual(['two']);
  rerender(rows);
  expect([...result.current.selectedIds]).toEqual(['two']);
  rerender([]);
  expect(result.current.selectedIds.size).toBe(0);
});
