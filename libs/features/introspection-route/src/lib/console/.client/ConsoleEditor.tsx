import { useEffect, useRef, type RefObject } from 'react';
import * as monaco from '@restate/ui-editor/monaco';
import { formatSql } from '@restate/features-query-stats-route';
import {
  AGG_APPROXIMATE_FUNCTIONS,
  AGG_GENERAL_FUNCTIONS,
  AGG_STATISTICAL_FUNCTIONS,
  ARRAY_FUNCTIONS,
  CONDITIONAL_FUNCTIONS,
  HASHING_FUNCTIONS,
  KEYWORDS,
  MATH_FUNCTIONS,
  OTHER_FUNCTIONS,
  REG_EXPRESSION_FUNCTIONS,
  STRING_FUNCTIONS,
  TIME_FUNCTIONS,
  WINDOWS_ANALYTICAL_FUNCTIONS,
  WINDOWS_RANKING_FUNCTIONS,
} from '../../.client/constants';
import { getSqlCompletionContext } from '../../sqlCompletionContext';
import {
  lineCommentsToBlock,
  splitLongLists,
  splitStatements,
  statementAt,
  stripComments,
} from '../sql';
import type { SchemaTable } from '../schema';
import type { SqlDialect } from '../editorTypes';
import type {
  ConsoleEditorHandle,
  EditorMark,
  RunTarget,
} from '../editorTypes';

const URI_PREFIX = 'inmemory://introspection-console/';
const MARKER_OWNER = 'introspection-console';

type CompletionItem = Omit<monaco.languages.CompletionItem, 'range'>;

let schemaTables: SchemaTable[] = [];
let schemaDialect: SqlDialect = 'datafusion';
let provider: monaco.IDisposable | null = null;
let providerUsers = 0;

const DATAFUSION_ONLY_KEYWORDS = new Set([
  'TRY_CAST',
  'SHOW TABLES',
  'SHOW COLUMNS',
]);

function keywordItem(keyword: string): CompletionItem {
  return {
    label: keyword,
    insertText: keyword,
    kind: monaco.languages.CompletionItemKind.Keyword,
    sortText: `4${keyword}`,
  };
}

const KEYWORD_ITEMS: Record<SqlDialect, CompletionItem[]> = {
  datafusion: KEYWORDS.map(keywordItem),
  sqlite: [
    ...KEYWORDS.filter((keyword) => !DATAFUSION_ONLY_KEYWORDS.has(keyword)),
    'PRAGMA',
  ].map(keywordItem),
};

const FUNCTION_ITEMS: CompletionItem[] = [
  ...AGG_GENERAL_FUNCTIONS,
  ...AGG_STATISTICAL_FUNCTIONS,
  ...AGG_APPROXIMATE_FUNCTIONS,
  ...WINDOWS_RANKING_FUNCTIONS,
  ...WINDOWS_ANALYTICAL_FUNCTIONS,
  ...STRING_FUNCTIONS,
  ...REG_EXPRESSION_FUNCTIONS,
  ...MATH_FUNCTIONS,
  ...TIME_FUNCTIONS,
  ...CONDITIONAL_FUNCTIONS,
  ...ARRAY_FUNCTIONS,
  ...HASHING_FUNCTIONS,
  ...OTHER_FUNCTIONS,
].map((name) => ({
  label: `${name}()`,
  insertText: name,
  kind: monaco.languages.CompletionItemKind.Function,
  detail: 'Function',
  sortText: `3${name}`,
}));

function tableItems(): CompletionItem[] {
  return schemaTables.map((table) => ({
    label: table.name,
    insertText: table.name,
    kind: monaco.languages.CompletionItemKind.Struct,
    detail: `${table.columns.length} columns`,
    documentation: table.note,
    sortText: `1${table.name}`,
  }));
}

function columnItems(tables: string[]): CompletionItem[] {
  const seen = new Set<string>();
  const items: CompletionItem[] = [];
  const named = schemaTables.filter((table) => tables.includes(table.name));
  for (const table of named) {
    for (const column of table.columns) {
      if (seen.has(column.name)) continue;
      seen.add(column.name);
      items.push({
        label: column.name,
        insertText: column.name,
        kind: monaco.languages.CompletionItemKind.Field,
        detail: `${column.type} · ${table.name}`,
        documentation: column.description,
        sortText: `0${column.name}`,
      });
    }
  }
  if (named.length === 0) {
    for (const table of schemaTables) {
      for (const column of table.columns) {
        if (seen.has(column.name)) continue;
        seen.add(column.name);
        items.push({
          label: column.name,
          insertText: column.name,
          kind: monaco.languages.CompletionItemKind.Field,
          detail: column.type,
          documentation: column.description,
          sortText: `2${column.name}`,
        });
      }
    }
  }
  return items;
}

function referencedTables(statement: string) {
  const names = new Set<string>();
  const code = stripComments(statement);
  for (const match of code.matchAll(/\b(?:from|join)\s+([A-Za-z_][\w]*)/gi)) {
    if (match[1]) names.add(match[1].toLowerCase());
  }
  return Array.from(names);
}

function provideCompletionItems(
  model: monaco.editor.ITextModel,
  position: monaco.Position,
): monaco.languages.CompletionList {
  if (!model.uri.toString().startsWith(URI_PREFIX)) {
    return { suggestions: [] };
  }
  const word = model.getWordUntilPosition(position);
  const range: monaco.IRange = {
    startLineNumber: position.lineNumber,
    endLineNumber: position.lineNumber,
    startColumn: word.startColumn,
    endColumn: word.endColumn,
  };
  const text = model.getValue();
  const offset = model.getOffsetAt(position);
  const statement = statementAt(splitStatements(text), offset);
  const start = statement?.regionStart ?? 0;
  const end = statement?.regionEnd ?? text.length;
  const context = getSqlCompletionContext(
    text.slice(start, offset),
    text.slice(start, end),
  );
  let items: CompletionItem[] = [];
  switch (context.type) {
    case 'none':
      items = [];
      break;
    case 'keyword':
      items = KEYWORD_ITEMS[schemaDialect];
      break;
    case 'table':
      items = [...tableItems(), ...KEYWORD_ITEMS[schemaDialect]];
      break;
    case 'column':
      items = context.isQualified
        ? columnItems(context.table ? [context.table.toLowerCase()] : [])
        : [
            ...columnItems(referencedTables(text.slice(start, end))),
            ...(schemaDialect === 'datafusion' ? FUNCTION_ITEMS : []),
            ...KEYWORD_ITEMS[schemaDialect],
          ];
      break;
  }
  return {
    suggestions: items.map((item) => ({ ...item, range })),
    incomplete: false,
  };
}

function acquireProvider() {
  providerUsers += 1;
  if (!provider) {
    provider = monaco.languages.registerCompletionItemProvider('sql', {
      triggerCharacters: ['.', ' '],
      provideCompletionItems,
    });
  }
}

function releaseProvider() {
  providerUsers = Math.max(0, providerUsers - 1);
  if (providerUsers === 0 && provider) {
    provider.dispose();
    provider = null;
  }
}

let nextModelId = 0;

export interface ConsoleEditorProps {
  defaultValue: string;
  onChange?: (value: string) => void;
  onRun?: (target: RunTarget) => void;
  onTargetChange?: (target: RunTarget | undefined) => void;
  onFocus?: () => void;
  handleRef?: RefObject<ConsoleEditorHandle | null>;
  schema: SchemaTable[];
  dialect?: SqlDialect;
  mark?: EditorMark;
  minHeight: number;
  maxHeight: number;
  fixedHeight?: number;
  fill?: boolean;
  lineNumbers?: boolean;
  fontSize?: number;
  placeholder?: string;
  ariaLabel: string;
  autoFocus?: boolean;
}

export function ConsoleEditor({
  defaultValue,
  onChange,
  onRun,
  onTargetChange,
  onFocus,
  handleRef,
  schema,
  dialect = 'datafusion',
  mark,
  minHeight,
  maxHeight,
  fixedHeight,
  fill = false,
  lineNumbers = true,
  fontSize = 13,
  placeholder,
  ariaLabel,
  autoFocus,
}: ConsoleEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const callbacks = useRef({ onChange, onRun, onTargetChange, onFocus });
  const sizes = useRef({ minHeight, maxHeight, fixedHeight, fill });
  const resizeRef = useRef<() => void>(() => undefined);
  const defaultValueRef = useRef(defaultValue);

  useEffect(() => {
    callbacks.current = { onChange, onRun, onTargetChange, onFocus };
  });

  useEffect(() => {
    schemaTables = schema;
    schemaDialect = dialect;
  }, [schema, dialect]);

  useEffect(() => {
    sizes.current = { minHeight, maxHeight, fixedHeight, fill };
    resizeRef.current();
  }, [minHeight, maxHeight, fixedHeight, fill]);

  useEffect(() => {
    editorRef.current?.updateOptions({
      lineNumbers: lineNumbers ? 'on' : 'off',
      lineDecorationsWidth: lineNumbers ? 12 : 6,
    });
  }, [lineNumbers]);

  useEffect(() => {
    const element = hostRef.current;
    if (!element) return;
    acquireProvider();
    nextModelId += 1;
    const model = monaco.editor.createModel(
      defaultValueRef.current,
      'sql',
      monaco.Uri.parse(`${URI_PREFIX}${nextModelId}.sql`),
    );
    const editor = monaco.editor.create(element, {
      model,
      tabFocusMode: true,
      theme: monaco.MONACO_THEME,
      ariaLabel,
      placeholder,
      fontSize,
      lineHeight: Math.round(fontSize * 1.55),
      fontFamily: 'JetBrainsMonoVariable, mono',
      lineNumbers: lineNumbers ? 'on' : 'off',
      lineNumbersMinChars: 3,
      lineDecorationsWidth: lineNumbers ? 12 : 6,
      glyphMargin: false,
      folding: false,
      minimap: { enabled: false },
      automaticLayout: true,
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      tabSize: 2,
      contextmenu: false,
      renderLineHighlight: 'none',
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      stickyScroll: { enabled: false },
      padding: { top: 10, bottom: 10 },
      scrollbar: {
        useShadows: false,
        alwaysConsumeMouseWheel: false,
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
      },
      fixedOverflowWidgets: true,
      quickSuggestions: { other: true, comments: false, strings: false },
      suggest: { showInlineDetails: true, showWords: false },
      hover: { enabled: 'on', delay: 250 },
      bracketPairColorization: { enabled: false },
      guides: { indentation: false },
      matchBrackets: 'near',
    });
    editorRef.current = editor;
    const decorations = editor.createDecorationsCollection();

    const getTarget = (): RunTarget | undefined => {
      const selection = editor.getSelection();
      const text = model.getValue();
      const statements = splitStatements(text);
      if (selection && !selection.isEmpty()) {
        const start = model.getOffsetAt(selection.getStartPosition());
        const end = model.getOffsetAt(selection.getEndPosition());
        const selected = text.slice(start, end);
        const lead = selected.length - selected.trimStart().length;
        const trimmed = selected.trim();
        return {
          text: trimmed,
          start: start + lead,
          end: start + lead + trimmed.length,
          startLine: selection.startLineNumber,
          endLine: selection.endLineNumber,
          isSelection: true,
          statementCount: statements.length,
        };
      }
      const position = editor.getPosition();
      const offset = position ? model.getOffsetAt(position) : text.length;
      const statement = statementAt(statements, offset);
      if (!statement) return undefined;
      return {
        text: statement.text,
        start: statement.start,
        end: statement.end,
        startLine: model.getPositionAt(statement.start).lineNumber,
        endLine: model.getPositionAt(statement.end).lineNumber,
        isSelection: false,
        statementCount: statements.length,
      };
    };

    let lastTargetKey = '';
    const updateTarget = () => {
      const target = getTarget();
      if (target && !target.isSelection && target.statementCount > 1) {
        decorations.set([
          {
            range: new monaco.Range(target.startLine, 1, target.endLine, 1),
            options: {
              isWholeLine: true,
              linesDecorationsClassName: 'ml-1 border-l-2 border-accent-strong',
            },
          },
        ]);
      } else {
        decorations.clear();
      }
      const key = target
        ? `${target.start}:${target.end}:${target.isSelection}:${target.statementCount}:${target.startLine}:${target.endLine}:${target.text}`
        : '';
      if (key !== lastTargetKey) {
        lastTargetKey = key;
        callbacks.current.onTargetChange?.(target);
      }
    };

    const resize = () => {
      const { minHeight, maxHeight, fixedHeight, fill } = sizes.current;
      const height =
        fixedHeight ??
        Math.min(Math.max(editor.getContentHeight(), minHeight), maxHeight);
      const value = fill ? '100%' : `${Math.round(height)}px`;
      if (element.style.height !== value) {
        element.style.height = value;
        editor.layout();
      }
    };
    resizeRef.current = resize;
    resize();

    const run = () => {
      const target = getTarget();
      if (target?.text.trim()) callbacks.current.onRun?.(target);
    };

    const format = () => {
      const target = getTarget();
      if (!target?.text.trim()) return;
      const formatted = splitLongLists(
        formatSql(lineCommentsToBlock(target.text)),
      );
      const range = monaco.Range.fromPositions(
        model.getPositionAt(target.start),
        model.getPositionAt(target.end),
      );
      editor.pushUndoStop();
      editor.executeEdits('format', [{ range, text: formatted }]);
      editor.pushUndoStop();
    };

    const runAction = editor.addAction({
      id: 'restate.console.run',
      label: 'Run the statement at the cursor',
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
        monaco.KeyMod.WinCtrl | monaco.KeyCode.Enter,
      ],
      run,
    });
    const formatAction = editor.addAction({
      id: 'restate.console.format',
      label: 'Format the statement at the cursor',
      keybindings: [
        monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF,
      ],
      run: format,
    });

    const listeners = [
      editor.onDidContentSizeChange(resize),
      model.onDidChangeContent(() => {
        monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
        callbacks.current.onChange?.(model.getValue());
        updateTarget();
      }),
      editor.onDidChangeCursorSelection(updateTarget),
      editor.onDidFocusEditorText(() => callbacks.current.onFocus?.()),
    ];
    updateTarget();

    if (handleRef) {
      handleRef.current = {
        focus: () => editor.focus(),
        getValue: () => model.getValue(),
        setValue: (text) => {
          editor.pushUndoStop();
          editor.executeEdits('load', [
            { range: model.getFullModelRange(), text },
          ]);
          editor.pushUndoStop();
          const end = model.getPositionAt(text.length);
          editor.setPosition(end);
          editor.revealPositionInCenterIfOutsideViewport(end);
          editor.focus();
        },
        insert: (text) => {
          const selection = editor.getSelection();
          if (!selection) return;
          editor.pushUndoStop();
          editor.executeEdits('insert', [
            { range: selection, text, forceMoveMarkers: true },
          ]);
          editor.pushUndoStop();
          editor.focus();
        },
        append: (text) => {
          const current = model.getValue();
          const kept = current.replace(/\s+$/, '');
          const lastLine = kept.slice(kept.lastIndexOf('\n') + 1);
          const separator = !kept
            ? ''
            : kept.endsWith(';')
              ? '\n\n'
              : lastLine.includes('--')
                ? '\n;\n\n'
                : ';\n\n';
          const range = monaco.Range.fromPositions(
            model.getPositionAt(kept.length),
            model.getPositionAt(current.length),
          );
          editor.pushUndoStop();
          editor.executeEdits('append', [{ range, text: separator + text }]);
          editor.pushUndoStop();
          const end = model.getPositionAt(
            kept.length + separator.length + text.length,
          );
          editor.setPosition(end);
          editor.revealPositionInCenterIfOutsideViewport(end);
          editor.focus();
        },
        replaceRange: (start, end, text) => {
          const range = monaco.Range.fromPositions(
            model.getPositionAt(start),
            model.getPositionAt(end),
          );
          editor.pushUndoStop();
          editor.executeEdits('fix', [{ range, text }]);
          editor.pushUndoStop();
          editor.setPosition(model.getPositionAt(start + text.length));
          editor.focus();
        },
        getTarget,
        formatTarget: format,
      };
    }

    if (autoFocus) {
      const end = model.getPositionAt(model.getValueLength());
      editor.setPosition(end);
      editor.focus();
    }

    return () => {
      listeners.forEach((listener) => listener.dispose());
      runAction.dispose();
      formatAction.dispose();
      editor.dispose();
      model.dispose();
      editorRef.current = null;
      if (handleRef) handleRef.current = null;
      releaseProvider();
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    if (!mark) {
      monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
      return;
    }
    const start = model.getPositionAt(mark.start);
    const end = model.getPositionAt(Math.max(mark.end, mark.start + 1));
    monaco.editor.setModelMarkers(model, MARKER_OWNER, [
      {
        severity: monaco.MarkerSeverity.Error,
        message: mark.message,
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column,
      },
    ]);
    editor.revealRangeInCenterIfOutsideViewport(
      monaco.Range.fromPositions(start, end),
    );
  }, [mark]);

  return <div ref={hostRef} className="w-full" />;
}
