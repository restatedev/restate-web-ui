import { useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { SqlText } from '@restate/features-query-stats-route';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { predefinedQueries } from '../predefinedQueries';
import { runMeta } from './history';
import {
  clearRecentRuns,
  renameQuery,
  saveQuery,
  savedName,
  unsaveQuery,
  useRunHistory,
  type RunEntry,
} from './history';
import { SaveQueryDialog } from './SavedQueries';
import { toSingleLine } from './sql';

const styles = tv({
  slots: {
    list: 'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-2',
    group: 'flex flex-col',
    groupTitle: 'px-2 pb-1 text-2xs text-muted',
    item: 'group flex items-center gap-1 rounded-lg pr-1.5 hover:bg-tint-subtle',
    row: 'flex min-w-0 flex-1 cursor-default items-center gap-4 rounded-lg py-1.5 pl-2 text-left -outline-offset-2 outline-focus focus-visible:outline-2 pressed:bg-tint',
    name: 'max-w-[45%] shrink-0 truncate text-xs leading-5 font-medium text-primary',
    sql: 'min-w-0 flex-1 truncate font-mono text-xs leading-5 text-secondary',
    rename:
      'shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
    meta: 'shrink-0 text-2xs text-muted tabular-nums',
    save: 'shrink-0',
    saveIcon: '',
    examplesBox:
      'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-2',
    examples: 'grid content-start gap-1 lg:grid-cols-2 2xl:grid-cols-3',
    example:
      'flex min-w-0 cursor-default flex-col items-stretch gap-0.5 rounded-lg px-2.5 py-2 text-left -outline-offset-2 outline-focus hover:bg-tint-subtle focus-visible:outline-2 pressed:bg-tint',
    exampleTitle:
      'flex min-w-0 items-center gap-2 text-xs font-medium text-primary',
    exampleName: 'truncate',
    exampleDescription: 'line-clamp-2 text-2xs leading-4 text-muted',
    empty:
      'flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-4 text-center text-xs text-muted',
    count: 'ml-1 font-normal text-subtle tabular-nums',
  },
  variants: {
    isFailed: { true: { meta: 'text-danger' } },
    isSaved: {
      true: { save: 'text-accent', saveIcon: 'fill-current' },
      false: {
        save: 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
      },
    },
  },
});

function HistoryRow({
  entry,
  tables,
  onLoad,
}: {
  entry: RunEntry;
  tables?: readonly string[];
  onLoad: (sql: string) => void;
}) {
  const s = styles({
    isFailed: Boolean(entry.error),
    isSaved: Boolean(entry.saved),
  });
  const [dialog, setDialog] = useState<'save' | 'rename' | null>(null);
  const meta = runMeta(entry);
  const label = entry.saved ? 'Remove from saved' : 'Save this query';
  return (
    <div className={s.item()}>
      <AriaButton className={s.row()} onPress={() => onLoad(entry.sql)}>
        {entry.saved && <span className={s.name()}>{savedName(entry)}</span>}
        <span className={s.sql()}>
          <SqlText
            sql={toSingleLine(entry.sql)}
            tables={tables}
            surface="light"
          />
        </span>
        {meta && <span className={s.meta()}>{meta}</span>}
      </AriaButton>
      {entry.saved && (
        <HoverTooltip content="Rename" placement="left">
          <Button
            variant="icon"
            size="xs"
            className={s.rename()}
            aria-label={`Rename ${savedName(entry)}`}
            onClick={() => setDialog('rename')}
          >
            <Icon name={IconName.Pencil} size="xs" />
          </Button>
        </HoverTooltip>
      )}
      <HoverTooltip content={label} placement="left">
        <Button
          variant="icon"
          size="xs"
          className={s.save()}
          aria-label={label}
          onClick={() =>
            entry.saved ? unsaveQuery(entry.id) : setDialog('save')
          }
        >
          <Icon name={IconName.Bookmark} size="xs" className={s.saveIcon()} />
        </Button>
      </HoverTooltip>
      <SaveQueryDialog
        mode={dialog}
        sql={entry.sql}
        name={dialog === 'rename' ? savedName(entry) : undefined}
        onClose={() => setDialog(null)}
        onSave={(name) =>
          dialog === 'rename'
            ? renameQuery(entry.id, name)
            : saveQuery(entry.sql, name)
        }
      />
    </div>
  );
}

export function HistoryList({
  onLoad,
  tables,
}: {
  onLoad: (sql: string) => void;
  tables?: readonly string[];
}) {
  const s = styles();
  const history = useRunHistory();
  const saved = history.filter((entry) => entry.saved);
  const recent = history.filter((entry) => !entry.saved).slice(0, 50);
  if (history.length === 0) {
    return (
      <div className={s.empty()}>
        <span>Queries you run show up here.</span>
        <span>Save one with a name to keep it on top.</span>
      </div>
    );
  }
  return (
    <div className={s.list()}>
      {saved.length > 0 && (
        <section className={s.group()} aria-label="Saved">
          <h3 className={s.groupTitle()}>Saved</h3>
          {saved.map((entry) => (
            <HistoryRow
              tables={tables}
              key={entry.id}
              entry={entry}
              onLoad={onLoad}
            />
          ))}
        </section>
      )}
      {recent.length > 0 && (
        <section className={s.group()} aria-label="Recent">
          {saved.length > 0 && <h3 className={s.groupTitle()}>Recent</h3>}
          {recent.map((entry) => (
            <HistoryRow
              tables={tables}
              key={entry.id}
              entry={entry}
              onLoad={onLoad}
            />
          ))}
        </section>
      )}
    </div>
  );
}

export function HistoryCount() {
  const s = styles();
  const count = useRunHistory().length;
  if (count === 0) return null;
  return <span className={s.count()}>{formatNumber(count)}</span>;
}

export function ClearHistoryButton() {
  const hasRecent = useRunHistory().some((entry) => !entry.saved);
  if (!hasRecent) return null;
  return (
    <Button variant="secondary" size="xs" onClick={clearRecentRuns}>
      Clear recent
    </Button>
  );
}

export function ExamplesList({ onLoad }: { onLoad: (sql: string) => void }) {
  const s = styles();
  return (
    <section aria-label="Examples" className={s.examplesBox()}>
      <div className={s.examples()}>
        {predefinedQueries.map((example) => (
          <AriaButton
            key={example.id}
            className={s.example()}
            onPress={() => onLoad(example.query)}
          >
            <span className={s.exampleTitle()}>
              <span className={s.exampleName()}>{example.title}</span>
              {example.performance !== 'safe' && (
                <Badge intent="warning" size="xs">
                  Can be slow
                </Badge>
              )}
            </span>
            <span className={s.exampleDescription()}>
              {example.description}
            </span>
          </AriaButton>
        ))}
      </div>
    </section>
  );
}
