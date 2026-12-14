export interface RunTarget {
  text: string;
  start: number;
  end: number;
  startLine: number;
  endLine: number;
  isSelection: boolean;
  statementCount: number;
}

export interface EditorMark {
  start: number;
  end: number;
  message: string;
}

export interface ConsoleEditorHandle {
  focus(): void;
  getValue(): string;
  setValue(text: string): void;
  insert(text: string): void;
  append(text: string): void;
  replaceRange(start: number, end: number, text: string): void;
  getTarget(): RunTarget | undefined;
  formatTarget(): void;
}

export type TargetListener = (target: RunTarget | undefined) => void;

export type SqlDialect = 'datafusion' | 'sqlite';
