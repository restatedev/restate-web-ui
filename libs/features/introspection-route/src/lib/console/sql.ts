export interface SqlStatement {
  text: string;
  start: number;
  end: number;
  regionStart: number;
  regionEnd: number;
}

function skipQuoted(sql: string, index: number, quote: string) {
  let cursor = index + 1;
  while (cursor < sql.length) {
    if (sql[cursor] === quote) {
      if (sql[cursor + 1] === quote) {
        cursor += 2;
        continue;
      }
      return cursor + 1;
    }
    cursor += 1;
  }
  return sql.length;
}

export function stripComments(sql: string) {
  let out = '';
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === '-' && next === '-') {
      const newline = sql.indexOf('\n', index);
      index = newline === -1 ? sql.length : newline;
      continue;
    }
    if (char === '/' && next === '*') {
      const close = sql.indexOf('*/', index + 2);
      index = close === -1 ? sql.length : close + 2;
      out += ' ';
      continue;
    }
    if (char === "'" || char === '"') {
      const end = skipQuoted(sql, index, char);
      out += sql.slice(index, end);
      index = end;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

export function splitStatements(sql: string): SqlStatement[] {
  const statements: SqlStatement[] = [];
  let segmentStart = 0;
  let index = 0;

  const push = (segmentEnd: number, regionEnd: number) => {
    const raw = sql.slice(segmentStart, segmentEnd);
    if (stripComments(raw).trim().length > 0) {
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      statements.push({
        text,
        start: segmentStart + lead,
        end: segmentStart + lead + text.length,
        regionStart: segmentStart,
        regionEnd,
      });
    }
    segmentStart = regionEnd;
  };

  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === '-' && next === '-') {
      const newline = sql.indexOf('\n', index);
      index = newline === -1 ? sql.length : newline;
      continue;
    }
    if (char === '/' && next === '*') {
      const close = sql.indexOf('*/', index + 2);
      index = close === -1 ? sql.length : close + 2;
      continue;
    }
    if (char === "'" || char === '"') {
      index = skipQuoted(sql, index, char);
      continue;
    }
    if (char === ';') {
      push(index, index + 1);
      index += 1;
      continue;
    }
    index += 1;
  }
  push(sql.length, sql.length);
  return statements;
}

export function statementAt(statements: SqlStatement[], offset: number) {
  if (statements.length === 0) {
    return undefined;
  }
  const index = statements.findIndex(
    (statement) =>
      offset >= statement.regionStart && offset <= statement.regionEnd,
  );
  if (index === -1) {
    return statements.at(-1);
  }
  const statement = statements[index];
  if (statement && offset < statement.start && index > 0) {
    return statements[index - 1];
  }
  return statement;
}

const LIMIT_WORD = /limit\b/iy;
const READS_ROWS = /^\(?\s*(select|with)\b/i;

function hasTopLevelLimit(code: string) {
  let found = false;
  scanTopLevel(code, (index) => {
    if (index > 0 && /\w/.test(code[index - 1] ?? '')) return false;
    LIMIT_WORD.lastIndex = index;
    found = LIMIT_WORD.test(code);
    return found;
  });
  return found;
}

export function withRowLimit(statement: string, limit: number | null) {
  const code = stripComments(statement).trim();
  if (!limit || !READS_ROWS.test(code) || hasTopLevelLimit(code)) {
    return { sql: statement, limited: false };
  }
  return { sql: `${statement}\nLIMIT ${limit + 1}`, limited: true };
}

const QUOTED_OR_SPACE = /('(?:[^']|'')*'|"(?:[^"]|"")*")|\s+/g;

export function collapseWhitespace(sql: string) {
  return sql.replace(
    QUOTED_OR_SPACE,
    (match, quoted?: string) => quoted ?? ' ',
  );
}

export function toSingleLine(sql: string) {
  return collapseWhitespace(stripComments(sql)).trim();
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function toCurl(sql: string, adminUrl: string) {
  const endpoint = `${adminUrl.replace(/\/$/, '')}/query`;
  return [
    `curl -s ${shellQuote(endpoint)} \\`,
    `  -H 'content-type: application/json' \\`,
    `  -H 'accept: application/json' \\`,
    `  -d ${shellQuote(JSON.stringify({ query: sql }))}`,
  ].join('\n');
}

export function toRestateSql(sql: string) {
  return `restate sql ${shellQuote(sql)}`;
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]) {
  const escape = (value: unknown) => {
    if (value === null || value === undefined) return '';
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.map(escape).join(','),
    ...rows.map((row) => columns.map((col) => escape(row[col])).join(',')),
  ].join('\n');
}

export function lineCommentsToBlock(sql: string) {
  let out = '';
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === '-' && next === '-') {
      const newline = sql.indexOf('\n', index);
      const end = newline === -1 ? sql.length : newline;
      const text = sql
        .slice(index + 2, end)
        .replace(/\*\//g, '* /')
        .trim();
      out += `/* ${text} */`;
      index = end;
      continue;
    }
    if (char === '/' && next === '*') {
      const close = sql.indexOf('*/', index + 2);
      const end = close === -1 ? sql.length : close + 2;
      out += sql.slice(index, end);
      index = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const end = skipQuoted(sql, index, char);
      out += sql.slice(index, end);
      index = end;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

export function trimStatement(sql: string) {
  return sql
    .trim()
    .replace(/;+\s*$/, '')
    .trim();
}

interface TopLevelPart {
  text: string;
  start: number;
}

function scanTopLevel(code: string, onChar: (index: number) => boolean) {
  let depth = 0;
  let index = 0;
  while (index < code.length) {
    const char = code[index];
    if (char === "'" || char === '"') {
      index = skipQuoted(code, index, char);
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && onChar(index)) return;
    index += 1;
  }
}

function findKeyword(code: string, keyword: string, from = 0) {
  const pattern = new RegExp(`^${keyword}\\b`, 'i');
  let found = -1;
  scanTopLevel(code, (index) => {
    if (index < from) return false;
    const before = index === 0 ? ' ' : (code[index - 1] ?? ' ');
    if (/[\w.]/.test(before)) return false;
    if (pattern.test(code.slice(index, index + keyword.length + 1))) {
      found = index;
      return true;
    }
    return false;
  });
  return found;
}

function splitTopLevelCommas(code: string): TopLevelPart[] {
  const parts: TopLevelPart[] = [];
  let start = 0;
  scanTopLevel(code, (index) => {
    if (code[index] === ',') {
      parts.push({ text: code.slice(start, index), start });
      start = index + 1;
    }
    return false;
  });
  parts.push({ text: code.slice(start), start });
  return parts;
}

function outputName(identifier: string) {
  const quoted = /^"(.*)"$/.exec(identifier);
  return quoted ? (quoted[1] ?? '') : identifier.toLowerCase();
}

const IDENTIFIER = '(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)';
const ALIAS = new RegExp(`\\bas\\s+(${IDENTIFIER})\\s*$`, 'i');
const COLUMN_REF = new RegExp(`^(?:${IDENTIFIER}\\.)*(${IDENTIFIER})$`);
const STAR = new RegExp(`^(?:${IDENTIFIER}\\.)?\\*$`);

export function selectedColumns(
  statement: string,
  tables: { name: string; columns: { name: string }[] }[],
): (string | null)[] | undefined {
  const code = stripComments(statement);
  const select = findKeyword(code, 'select');
  if (select === -1) return undefined;
  const from = findKeyword(code, 'from', select);
  const list = code
    .slice(select + 'select'.length, from === -1 ? undefined : from)
    .replace(/^\s*distinct\b/i, '');
  const rest = from === -1 ? '' : code.slice(from + 'from'.length);
  const source = new RegExp(`^\\s*((?:${IDENTIFIER}\\.)*${IDENTIFIER})`).exec(
    rest,
  )?.[1];
  const hasJoin = findKeyword(rest, 'join') !== -1 || /^[^()]*,/.test(rest);
  const table = source
    ? tables.find(
        (candidate) =>
          candidate.name === outputName(source.split('.').pop() ?? ''),
      )
    : undefined;

  const names: (string | null)[] = [];
  for (const part of splitTopLevelCommas(list)) {
    const item = part.text.trim();
    if (!item) return undefined;
    if (STAR.test(item)) {
      if (!table || hasJoin) return undefined;
      names.push(...table.columns.map((column) => column.name));
      continue;
    }
    const alias = ALIAS.exec(item)?.[1];
    if (alias) {
      names.push(outputName(alias));
      continue;
    }
    const column = COLUMN_REF.exec(item)?.[1];
    names.push(column ? outputName(column) : null);
  }
  return names;
}

export function mergeColumns(
  predicted: (string | null)[] | undefined,
  actual: string[],
) {
  if (!predicted) return actual;
  const exact = new Set(actual);
  const byLowerCase = new Map<string, string>();
  for (const column of actual) {
    const key = column.toLowerCase();
    if (!byLowerCase.has(key)) byLowerCase.set(key, column);
  }
  const resolved = predicted.map((name) =>
    name === null || exact.has(name)
      ? name
      : (byLowerCase.get(name.toLowerCase()) ?? name),
  );
  const named = new Set(resolved.filter(Boolean));
  const extras = actual.filter((column) => !named.has(column));
  const result: string[] = [];
  const seen = new Set<string>();
  const add = (column: string | undefined | null) => {
    if (column && !seen.has(column)) {
      seen.add(column);
      result.push(column);
    }
  };
  for (const name of resolved) {
    add(name ?? extras.shift());
  }
  extras.forEach(add);
  return result;
}

const LIST_CLAUSE = /^(\s*)(SELECT(?:\s+DISTINCT)?|GROUP BY|ORDER BY)\s+(.*)$/i;
const LONG_LINE = 80;

export function splitLongLists(sql: string) {
  return sql
    .split('\n')
    .map((line) => {
      const match = line.length > LONG_LINE ? line.match(LIST_CLAUSE) : null;
      if (!match) return line;
      const [, indent = '', clause = '', rest = ''] = match;
      const items = splitTopLevelCommas(rest).map((part) => part.text.trim());
      if (items.length < 2) return line;
      return `${indent}${clause}\n${items.map((item) => `${indent}  ${item}`).join(',\n')}`;
    })
    .join('\n');
}

const SELECT_ALL = /^select\s+\*\s+from\s+("(?:[^"]|"")+"|[a-z_][\w$]*)$/i;

export function selectAllTable(sql: string) {
  const match = SELECT_ALL.exec(trimStatement(toSingleLine(sql)));
  const name = match?.[1];
  if (!name) return undefined;
  return name.startsWith('"')
    ? { name: name.slice(1, -1).replace(/""/g, '"'), quoted: true }
    : { name, quoted: false };
}
