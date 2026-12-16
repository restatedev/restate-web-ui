import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import {
  type QueryClause,
  type QueryClauseOperationId,
  type QueryClauseType,
  queryClauseOperationRequiresValue,
} from '@restate/ui-query-builder';
import { SegmentedControl } from '@restate/ui-tabs';
import { HintTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { useState } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

const styles = tv({
  slots: {
    compact: 'flex min-w-0 items-center gap-1',
    more: 'shrink-0 rounded-lg text-muted hover:bg-tint hover:text-primary',
    tabs: 'max-w-full shrink flex-wrap [&>button]:whitespace-nowrap',
    list: 'grid w-full grid-cols-[0.9fr_1.1fr] gap-x-1 gap-y-0.5 rounded-xl border border-default bg-surface p-[3px]',
    option:
      'group flex min-h-7 cursor-default items-center gap-1.5 rounded-lg px-1.5 py-1 text-0.5xs text-secondary outline-focus select-none hover:bg-muted focus-visible:outline-2 pointer-coarse:min-h-9 selected:bg-accent-subtle selected:font-medium selected:text-accent-strong',
    check: 'invisible group-selected:visible',
  },
  variants: {
    unpaired: { true: { option: 'first:col-span-2' } },
  },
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
  const { operations } = applied;
  const label = `${applied.schema.label} operator`;
  const s = styles({ unpaired: operations.length % 2 !== 0 });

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
      <div className={s.compact()}>
        <SegmentedControl
          className={s.tabs()}
          label={label}
          value={value}
          options={visible.map((operation) => ({
            value: operation.value,
            label: operation.label,
            hint: operation.description,
          }))}
          onChange={onChange}
        />
        {canExpand && (
          <HintTooltip hint="More operators">
            <Button
              type="button"
              variant="icon"
              size="sm"
              className={s.more()}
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
    <RadioGroup
      aria-label={label}
      className={s.list()}
      value={value}
      onChange={(next) => {
        const operation = operations.find((op) => op.value === next);
        if (operation) onChange(operation.value);
      }}
    >
      {ordered.map((operation) => (
        <HintTooltip
          key={operation.value}
          hint={operation.description}
          placement="bottom"
        >
          <Radio
            value={operation.value}
            autoFocus={expanded && value === operation.value}
            className={s.option()}
          >
            <Icon name={IconName.Check} size="sm" className={s.check()} />
            <span>{operation.label}</span>
          </Radio>
        </HintTooltip>
      ))}
    </RadioGroup>
  );
}
