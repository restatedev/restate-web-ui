import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import {
  type QueryClause,
  type QueryClauseOperationId,
  type QueryClauseType,
  queryClauseOperationRequiresValue,
} from '@restate/ui-query-builder';
import { RadioGrid } from '@restate/ui-radio-group';
import { SegmentedControl } from '@restate/ui-tabs';
import { HintTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { useState } from 'react';

const compactStyles = tv({
  base: 'flex min-w-0 items-center gap-1',
});

interface FilterOperationPickerProps {
  applied: QueryClause<QueryClauseType>;
  value: QueryClauseOperationId | null;
  onChange: (operation: QueryClauseOperationId) => void;
}

export function FilterOperationPicker({
  applied,
  value,
  onChange,
}: FilterOperationPickerProps) {
  const operations = applied.operations.map(
    ({ value, label, description }) => ({
      value,
      label,
      hint: description,
    }),
  );
  const label = `${applied.schema.label} operator`;

  const primary = operations.filter(
    (op) => op.value === 'EQUALS' || op.value === 'CONTAINS',
  );
  const canExpand =
    operations.length > 3 &&
    primary.length === 2 &&
    primary.some((op) => op.value === applied.value.operation);
  const [expanded, setExpanded] = useState(false);

  if (operations.length <= 3 || (canExpand && !expanded)) {
    const visible = canExpand ? primary : operations;
    return (
      <div className={compactStyles()}>
        <SegmentedControl
          wrap
          label={label}
          value={value}
          options={visible}
          onChange={onChange}
        />
        {canExpand && (
          <HintTooltip hint="More operators">
            <Button
              type="button"
              variant="icon"
              size="sm"
              aria-label="More operators"
              onClick={() => setExpanded(true)}
            >
              <Icon name={IconName.Ellipsis} size="md" />
            </Button>
          </HintTooltip>
        )}
      </div>
    );
  }

  const ordered = [...operations].sort(
    (a, b) =>
      Number(queryClauseOperationRequiresValue(b.value)) -
      Number(queryClauseOperationRequiresValue(a.value)),
  );
  return (
    <RadioGrid
      label={label}
      value={value}
      autoFocus={expanded}
      options={ordered}
      onChange={onChange}
    />
  );
}
