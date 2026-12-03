import {
  readsInvocationEntryIndexes,
  usesIndexesV1,
  usesInvocationStageColumns,
} from '../../../uiFeatures.js';
import {
  isInvocationListFieldAvailableOnTable,
  type InvocationListTable,
} from '../invocationListFields.js';
import { ENTRY_INDEX_FILTER_FIELDS } from './indexedInvocationCandidates.js';

const VQUEUE_TABLES: InvocationListTable[] = [
  'sys_vqueues',
  'sys_vqueue_entry_status',
  'sys_vqueue_meta',
];

function isOnVqueueTable(field: string) {
  return VQUEUE_TABLES.some((table) =>
    isInvocationListFieldAvailableOnTable(field, table),
  );
}

export function entryTablesSupportFilters(filterFields: Iterable<string>) {
  return [...filterFields].every(
    (field) => ENTRY_INDEX_FILTER_FIELDS.has(field) || isOnVqueueTable(field),
  );
}

export type InvocationTransitionSort =
  | 'stage-index'
  | 'stage-columns'
  | 'entry-tables'
  | undefined;

export function getInvocationTransitionSort(context: {
  features: ReadonlySet<string>;
}): InvocationTransitionSort {
  if (usesInvocationStageColumns(context)) {
    return readsInvocationEntryIndexes(context)
      ? 'stage-index'
      : 'stage-columns';
  }
  if (usesIndexesV1(context)) return 'entry-tables';
  return undefined;
}

function hasStatusFilter(filterFields: Iterable<string>) {
  return [...filterFields].includes('status');
}

export function transitionSortSupportsFilters(
  transitionSort: InvocationTransitionSort,
  filterFields: Iterable<string>,
) {
  switch (transitionSort) {
    case 'stage-index':
    case 'stage-columns':
      return hasStatusFilter(filterFields);
    case 'entry-tables':
      return entryTablesSupportFilters(filterFields);
    default:
      return false;
  }
}

export function isTransitionSortIndexed(
  transitionSort: InvocationTransitionSort,
  filterFields: Iterable<string>,
) {
  switch (transitionSort) {
    case 'stage-index':
      return hasStatusFilter(filterFields);
    case 'entry-tables':
      return entryTablesSupportFilters(filterFields);
    default:
      return false;
  }
}

export function isTransitionSortDefault(
  transitionSort: InvocationTransitionSort,
) {
  return transitionSort === 'entry-tables';
}
