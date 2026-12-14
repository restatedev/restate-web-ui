import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import {
  ComplementaryWithSearchParam,
  useParamValue,
} from '@restate/ui-layout';
import { PANEL_QUERY_PARAM } from '@restate/util-panel';
import { RecordSidePanel, type RenderRecordValue } from './RecordPanel';
import { ResultTable } from './Results';
import type { Row, RunOutcome } from './run';

export const ROW_QUERY_PARAM = 'row';

function RowPanel({
  outcome,
  onIndex,
  onClose,
  renderValue,
}: {
  outcome: RunOutcome;
  onIndex: (index: number) => void;
  onClose: () => void;
  renderValue?: RenderRecordValue;
}) {
  const index = Number(useParamValue()) - 1;
  if (!Number.isInteger(index) || !outcome.rows[index]) return null;
  return (
    <RecordSidePanel
      outcome={outcome}
      index={index}
      onIndex={onIndex}
      onClose={onClose}
      renderValue={renderValue}
    />
  );
}

export function RowsTable({
  columns,
  rows,
  updatedAt,
  renderValue,
}: {
  columns: string[];
  rows: Row[];
  updatedAt: number;
  renderValue?: RenderRecordValue;
}) {
  const [, setSearchParams] = useSearchParams();
  const outcome = useMemo<RunOutcome>(
    () => ({
      request: { id: 0, statement: '', limit: null, mode: 'run', offset: 0 },
      columns,
      rows,
      hasMore: false,
      durationMs: 0,
      finishedAt: updatedAt,
    }),
    [columns, rows, updatedAt],
  );
  const openRow = useCallback(
    (index: number) =>
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set(PANEL_QUERY_PARAM, ROW_QUERY_PARAM);
          next.set(ROW_QUERY_PARAM, String(index + 1));
          return next;
        },
        { preventScrollReset: true, replace: true },
      ),
    [setSearchParams],
  );
  const closeRow = useCallback(
    () =>
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete(PANEL_QUERY_PARAM);
          next.delete(ROW_QUERY_PARAM);
          return next;
        },
        { preventScrollReset: true, replace: true },
      ),
    [setSearchParams],
  );

  return (
    <div data-console-results-area="" className="min-w-0">
      <ResultTable outcome={outcome} onOpenRow={openRow} cellFormat="plain" />
      <ComplementaryWithSearchParam paramName={ROW_QUERY_PARAM}>
        <RowPanel
          outcome={outcome}
          onIndex={openRow}
          onClose={closeRow}
          renderValue={renderValue}
        />
      </ComplementaryWithSearchParam>
    </div>
  );
}
