import {
  useCallback,
  useDeferredValue,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { useLocation, useSearchParams } from 'react-router';
import {
  ContentPanel,
  ContentPanelBody,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { useFocusShortcut } from '@restate/ui-keyboard';
import { Link } from '@restate/ui-link';
import {
  SegmentedControl,
  type SegmentedControlOption,
} from '@restate/ui-tabs';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { ConsoleEditor } from './ConsoleEditor';
import { createConsoleHeight, HeightResizer } from './ConsoleHeight';
import {
  ClearHistoryButton,
  ExamplesList,
  HistoryCount,
  HistoryList,
} from './DockLists';
import type { RunTarget } from './editorTypes';
import type { TargetListener } from './editorTypes';
import { SaveQueryButton } from './SavedQueries';
import { StartPage } from './StartPage';
import type { SqlFix } from './errors';
import { RecordLayer, createRecordStore, revealRow } from './RecordPanel';
import { Results, ResultsBar, shownOutcome } from './Results';
import type { RunMode } from './run';
import { CopyAsMenu, RunBlock, useRunShortcut } from './RunControls';
import { useSchema } from './schema';
import { selectedColumns, toSingleLine } from './sql';
import { TablesBrowser } from './TablesBrowser';
import { QUERY_PARAM, saveDraft, useConsoleSession } from './useConsoleSession';

type DockView = 'query' | 'tables' | 'history' | 'examples';

const VIEW_OPTIONS: SegmentedControlOption<DockView>[] = [
  { value: 'query', label: 'Query' },
  { value: 'tables', label: 'Tables' },
  { value: 'history', label: 'History', count: <HistoryCount /> },
  { value: 'examples', label: 'Examples' },
];

const styles = tv({
  slots: {
    page: 'flex min-h-0 flex-1 flex-col',
    main: 'flex min-h-[calc(100dvh-var(--cp-toolbar-height,0px)+var(--cp-toolbar-tuck,0px))] min-w-0 flex-col',
    results:
      'flex min-w-0 flex-1 flex-col pb-[calc(1.5rem+var(--record-space,0px))] [&_[data-panel-table-body-scroll]_:focus]:scroll-mb-[calc(var(--console-dock-height,0px)+0.5rem)]',
    dock: 'group/dock sticky bottom-0 z-30 flex flex-col border-t border-default bg-surface shadow-[0_-12px_32px_-24px_--theme(--box-shadow-color-default/30%)] data-[record-open]:pointer-events-none data-[record-open]:border-transparent data-[record-open]:bg-transparent data-[record-open]:shadow-none',
    header:
      'flex h-11 shrink-0 items-stretch bg-subtle transition-[opacity,visibility] duration-150 group-data-[record-open]/dock:invisible group-data-[record-open]/dock:opacity-0',
    tools: 'flex min-w-0 flex-1 items-center gap-1.5 px-2.5',
    preview:
      'min-w-0 flex-1 cursor-default truncate rounded-md px-2 py-1 text-left font-mono text-xs text-muted -outline-offset-2 outline-focus hover:bg-tint-subtle hover:text-secondary focus-visible:outline-2',
    tabs: 'flex shrink-0 items-center gap-1.5 pr-2',
    body: 'flex h-[var(--console-body,16rem)] min-h-0 flex-col border-t border-default transition-[opacity,visibility] duration-150 group-data-[record-open]/dock:invisible group-data-[record-open]/dock:opacity-0 group-data-[tall]/dock:h-[max(var(--console-body,16rem),min(32.5rem,60dvh))]',
    editor: 'flex min-h-0 flex-1 flex-col',
    idle: 'text-xs text-muted',
  },
  variants: {
    isCollapsed: { true: { body: 'hidden' }, false: {} },
    isEditorHidden: { true: { editor: 'hidden' }, false: {} },
  },
});

export function IntrospectionConsole() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get(QUERY_PARAM);
  const [reset, setReset] = useState({
    key: location.key,
    count: 0,
    query: urlQuery ?? '',
  });
  const [onUrlQuery] = useState(
    () => (query: string) => setReset((current) => ({ ...current, query })),
  );
  if (reset.key !== location.key) {
    const isOutside = (urlQuery ?? '') !== reset.query;
    setReset({
      key: location.key,
      count: isOutside ? reset.count + 1 : reset.count,
      query: urlQuery ?? '',
    });
  }
  return (
    <Console
      key={reset.count}
      fresh={reset.count > 0}
      onUrlQuery={onUrlQuery}
    />
  );
}

function Console({
  fresh,
  onUrlQuery,
}: {
  fresh: boolean;
  onUrlQuery: (query: string) => void;
}) {
  const schema = useSchema();
  const session = useConsoleSession({
    tables: schema.tables,
    fresh,
    onUrlQuery,
  });
  const tableNames = useMemo(
    () => schema.tables.map((table) => table.name),
    [schema.tables],
  );
  const {
    run,
    editorRef,
    onEditorReady,
    whenEditorReady,
    start,
    applyFix,
    queryTable,
    loadMore,
    load,
    insert,
    initialValue,
  } = session;
  const [records] = useState(createRecordStore);
  const [height] = useState(createConsoleHeight);
  const bodyId = useId();
  const [view, setView] = useState<DockView>('query');
  const [pickedTable, setPickedTable] = useState<string>();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [preview, setPreview] = useState('');
  const [isEdited, setIsEdited] = useState(false);
  const [isEmpty, setIsEmpty] = useState(() => initialValue.trim() === '');
  const saveTargetRef = useRef<TargetListener | null>(null);
  const latest = shownOutcome(run);
  const shown = useDeferredValue(latest);
  const runningStatement = run.request?.statement;
  const loadingColumns = useMemo(
    () =>
      runningStatement
        ? selectedColumns(runningStatement, schema.tables)
        : undefined,
    [runningStatement, schema.tables],
  );
  const shownRef = useRef(shown);
  const dockState = useRef({ view, isCollapsed });
  useLayoutEffect(() => {
    height.setTall(view !== 'query');
  }, [height, view]);
  useLayoutEffect(() => {
    shownRef.current = shown;
    dockState.current = { view, isCollapsed };
  });
  const s = styles({ isCollapsed, isEditorHidden: view !== 'query' });

  const focusEditor = useCallback(() => {
    requestAnimationFrame(() => editorRef.current?.focus());
  }, [editorRef]);
  const showQuery = useCallback(() => {
    setView('query');
    setIsCollapsed(false);
  }, []);
  const openQuery = useCallback(() => {
    showQuery();
    focusEditor();
  }, [showQuery, focusEditor]);
  const selectView = useCallback(
    (next: DockView) => {
      setView(next);
      setIsCollapsed(false);
      if (next === 'query') focusEditor();
    },
    [focusEditor],
  );
  const expand = useCallback(() => {
    setIsCollapsed(false);
    if (dockState.current.view === 'query') focusEditor();
  }, [focusEditor]);
  const collapse = useCallback(() => {
    setPreview(toSingleLine(editorRef.current?.getValue() ?? ''));
    setIsCollapsed(true);
  }, [editorRef]);
  const onRecordClosed = useCallback(
    (index: number) => {
      const row = document.querySelector<HTMLElement>(
        `[data-console-results] [data-console-row="${index}"]`,
      );
      if (row) {
        const dock = document.querySelector('[data-console-dock]');
        if (dock) revealRow(index, dock.getBoundingClientRect().top, false);
        row.focus({ preventScroll: true });
        return;
      }
      const { view, isCollapsed } = dockState.current;
      if (view === 'query' && !isCollapsed) focusEditor();
    },
    [focusEditor],
  );
  const toggleRow = useCallback(
    (index: number) => {
      const outcome = shownRef.current;
      if (!outcome) return;
      if (records.isOpen(outcome, index)) records.close();
      else records.open(outcome, index);
    },
    [records],
  );

  const runStatement = useCallback(
    (mode: RunMode = 'run') => {
      setView('query');
      records.clear();
      if (start(mode)) setIsEdited(false);
    },
    [start, records],
  );
  const onChange = useCallback((value: string) => {
    saveDraft(value);
    setIsEdited(true);
    setIsEmpty(value.trim() === '');
  }, []);
  const onTargetChange = useCallback((target: RunTarget | undefined) => {
    saveTargetRef.current?.(target);
  }, []);
  const onFix = useCallback(
    (fix: SqlFix) => {
      records.clear();
      applyFix(fix);
      setIsEdited(false);
    },
    [applyFix, records],
  );
  const onQueryTable = useCallback(
    (table: string) => {
      records.clear();
      showQuery();
      whenEditorReady(() => {
        queryTable(table);
        setIsEdited(false);
      });
    },
    [queryTable, records, showQuery, whenEditorReady],
  );
  const onQuery = useCallback(
    (sql: string) => {
      records.clear();
      showQuery();
      whenEditorReady(() => {
        load(sql);
        start('run');
        setIsEdited(false);
      });
    },
    [load, records, showQuery, start, whenEditorReady],
  );
  const onLoad = useCallback(
    (sql: string) => {
      records.clear();
      showQuery();
      whenEditorReady(() => load(sql));
      focusEditor();
    },
    [load, records, showQuery, focusEditor, whenEditorReady],
  );
  const onInsert = useCallback(
    (text: string) => {
      showQuery();
      requestAnimationFrame(() => whenEditorReady(() => insert(text)));
    },
    [insert, showQuery, whenEditorReady],
  );
  const getQuery = useCallback(
    () => editorRef.current?.getValue() ?? initialValue,
    [editorRef, initialValue],
  );

  useRunShortcut(() => runStatement('run'));
  useFocusShortcut({ onFocus: () => selectView('query') });

  return (
    <div className={s.page()}>
      <ContentPanel>
        <ContentPanelToolbar isPageHeader>
          <ResultsBar
            run={run}
            isEdited={isEdited}
            onLoadMore={(next) => {
              records.close();
              loadMore(next);
            }}
            density="toolbar"
            idle={
              <span className={s.idle()}>
                Queries read this server’s system tables.{' '}
                <Link
                  href="https://docs.restate.dev/references/sql-introspection"
                  variant="secondary"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Learn more
                </Link>
              </span>
            }
          />
        </ContentPanelToolbar>
        <ContentPanelBody>
          <div className={s.main()}>
            <div data-console-results-area="" className={s.results()}>
              <Results
                run={run}
                shown={shown ?? null}
                problem={
                  isEdited && session.problem
                    ? { ...session.problem, fix: undefined }
                    : session.problem
                }
                onFix={onFix}
                showBar={false}
                density="console"
                onOpenRow={toggleRow}
                records={records}
                loadingColumns={loadingColumns}
                empty={<StartPage onLoad={onLoad} tables={tableNames} />}
              />
            </div>
            <section
              ref={height.attachDock}
              data-console-dock=""
              aria-label="SQL console"
              className={s.dock()}
            >
              {!isCollapsed && view === 'query' && (
                <HeightResizer
                  height={height}
                  controls={bodyId}
                  aria-label="Resize the console"
                />
              )}
              <div className={s.header()}>
                <RunBlock
                  isRunning={run.isRunning}
                  isRendering={shown !== latest}
                  startedAt={run.startedAt}
                  isDisabled={isEmpty}
                  onRun={() => runStatement('run')}
                  onExplain={() => runStatement('explain')}
                  onFormat={() => editorRef.current?.formatTarget()}
                  onCancel={() => {
                    run.cancel();
                    focusEditor();
                  }}
                />
                <div className={s.tools()}>
                  {isCollapsed ? (
                    <AriaButton className={s.preview()} onPress={openQuery}>
                      {preview || 'Write a query'}
                    </AriaButton>
                  ) : view === 'query' ? (
                    <>
                      <CopyAsMenu
                        getStatement={() =>
                          editorRef.current?.getTarget()?.text
                        }
                        placement="top start"
                        variant="secondary"
                        isDisabled={isEmpty}
                        plain
                      />
                      <SaveQueryButton
                        targetRef={saveTargetRef}
                        getTarget={() => editorRef.current?.getTarget()}
                        isDisabled={isEmpty}
                      />
                    </>
                  ) : view === 'history' ? (
                    <ClearHistoryButton />
                  ) : null}
                </div>
                <div className={s.tabs()}>
                  <SegmentedControl
                    label="Console view"
                    value={isCollapsed ? null : view}
                    onChange={selectView}
                    options={VIEW_OPTIONS}
                  />
                  <HoverTooltip
                    content={
                      isCollapsed ? 'Show the console' : 'Hide the console'
                    }
                  >
                    <Button
                      variant="icon"
                      size="sm"
                      aria-label={
                        isCollapsed ? 'Show the console' : 'Hide the console'
                      }
                      aria-expanded={!isCollapsed}
                      aria-controls={bodyId}
                      onClick={isCollapsed ? expand : collapse}
                    >
                      <Icon
                        name={
                          isCollapsed
                            ? IconName.ChevronUp
                            : IconName.ChevronDown
                        }
                        size="sm"
                      />
                    </Button>
                  </HoverTooltip>
                </div>
              </div>
              <div id={bodyId} className={s.body()}>
                <div className={s.editor()}>
                  <ConsoleEditor
                    defaultValue={initialValue}
                    handleRef={editorRef}
                    onReady={onEditorReady}
                    schema={schema.tables}
                    mark={session.mark}
                    onChange={onChange}
                    onRun={() => runStatement('run')}
                    onTargetChange={onTargetChange}
                    placeholder="Write a query, or start from Tables or Examples"
                    autoFocus
                  />
                </div>
                {view === 'tables' && (
                  <TablesBrowser
                    tables={schema.tables}
                    isLoading={schema.isLoading}
                    getQuery={getQuery}
                    picked={pickedTable}
                    onPick={setPickedTable}
                    onQueryTable={onQueryTable}
                    onInsert={onInsert}
                  />
                )}
                {view === 'history' && (
                  <HistoryList onLoad={onLoad} tables={tableNames} />
                )}
                {view === 'examples' && <ExamplesList onLoad={onLoad} />}
              </div>
              <RecordLayer
                store={records}
                shown={shown}
                onClosed={onRecordClosed}
                onQuery={onQuery}
              />
            </section>
          </div>
        </ContentPanelBody>
      </ContentPanel>
    </div>
  );
}
