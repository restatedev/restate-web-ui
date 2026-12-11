import { Button as AriaButton } from 'react-aria-components';
import { Badge } from '@restate/ui-badge';
import { Heading } from '@restate/ui-heading';
import { Icon, IconName } from '@restate/ui-icons';
import { SqlText } from '@restate/features-query-stats-route';
import { tv } from '@restate/util-styles';
import { predefinedQueries } from '../predefinedQueries';
import { savedName, useRunHistory } from './history';
import { toSingleLine } from './sql';

const EXAMPLE_ICONS: Record<string, IconName> = {
  'total-invocations': IconName.Gauge,
  'backlog-by-service-key': IconName.TrendingUp,
  'oldest-pending': IconName.Hourglass,
  'deployment-hotspots': IconName.Box,
  'transient-errors-last-hour': IconName.TriangleAlert,
  'search-by-error-message': IconName.Binoculars,
  'search-by-terminal-error': IconName.CircleX,
  'big-journal-payloads': IconName.Braces,
};

const styles = tv({
  slots: {
    root: 'flex flex-1 flex-col items-center px-6 py-6',
    content: 'my-auto flex w-full max-w-5xl flex-col gap-5',
    intro: 'flex flex-col items-center gap-1.5 text-center',
    lead: 'max-w-xl text-sm text-muted',
    section: 'flex flex-col gap-2',
    sectionTitle: 'px-0.5 text-xs font-medium text-muted',
    grid: 'grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3',
    tile: 'flex min-w-0 cursor-default items-start gap-3 rounded-xl border border-tint bg-raised p-3 text-left shadow-xs -outline-offset-2 outline-focus transition-colors hover:wash-tint focus-visible:outline-2 pressed:wash-tint-strong',
    tileIcon:
      'flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-subtle text-tertiary',
    tileBody: 'flex min-w-0 flex-1 flex-col gap-0.5',
    tileTitle: 'truncate text-sm font-medium text-primary',
    tileDescription: 'line-clamp-2 text-xs leading-4.5 text-muted',
    tileFoot: 'mt-1 flex min-w-0 items-center justify-between gap-2',
    tileTables: 'min-w-0 truncate font-mono text-2xs text-subtle',
    badge: 'shrink-0',
    tileSql: 'mt-0.5 truncate font-mono text-2xs text-muted',
  },
});

function tablesIn(sql: string) {
  const names = new Set<string>();
  for (const match of sql.matchAll(/\b(?:from|join)\s+([a-z_][\w]*)/gi)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names];
}

export function StartPage({
  onLoad,
  tables,
}: {
  onLoad: (sql: string) => void;
  tables?: readonly string[];
}) {
  const s = styles();
  const saved = useRunHistory().filter((entry) => entry.saved);
  return (
    <div className={s.root()}>
      <div className={s.content()}>
        <div className={s.intro()}>
          <Heading level={2}>Start from a query</Heading>
          <p className={s.lead()}>
            Pick one to put it in the editor below. Nothing runs until you press
            Run.
          </p>
        </div>
        {saved.length > 0 && (
          <section aria-label="Saved queries" className={s.section()}>
            <h3 className={s.sectionTitle()}>Saved</h3>
            <div className={s.grid()}>
              {saved.map((entry) => (
                <AriaButton
                  key={entry.id}
                  className={s.tile()}
                  onPress={() => onLoad(entry.sql)}
                >
                  <span className={s.tileIcon()}>
                    <Icon name={IconName.Bookmark} size="sm" />
                  </span>
                  <span className={s.tileBody()}>
                    <span className={s.tileTitle()}>{savedName(entry)}</span>
                    <span className={s.tileSql()}>
                      <SqlText
                        sql={toSingleLine(entry.sql)}
                        tables={tables}
                        surface="light"
                      />
                    </span>
                  </span>
                </AriaButton>
              ))}
            </div>
          </section>
        )}
        <section aria-label="Examples" className={s.section()}>
          <h3 className={s.sectionTitle()}>Examples</h3>
          <div className={s.grid()}>
            {predefinedQueries.map((example) => (
              <AriaButton
                key={example.id}
                className={s.tile()}
                onPress={() => onLoad(example.query)}
              >
                <span className={s.tileIcon()}>
                  <Icon
                    name={EXAMPLE_ICONS[example.id] ?? IconName.Database}
                    size="sm"
                  />
                </span>
                <span className={s.tileBody()}>
                  <span className={s.tileTitle()}>{example.title}</span>
                  <span className={s.tileDescription()}>
                    {example.description}
                  </span>
                  <span className={s.tileFoot()}>
                    <span className={s.tileTables()}>
                      {tablesIn(example.query).join(', ')}
                    </span>
                    {example.performance !== 'safe' && (
                      <Badge intent="warning" size="xs" className={s.badge()}>
                        Can be slow
                      </Badge>
                    )}
                  </span>
                </span>
              </AriaButton>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
