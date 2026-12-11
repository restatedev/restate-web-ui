export interface SqlFix {
  label: string;
  start: number;
  end: number;
  text: string;
}

export interface SqlProblem {
  message: string;
  start?: number;
  end?: number;
  fix?: SqlFix;
}

const PARSER = /ParserError\("(.+?)(?: at Line: (\d+), Column: (\d+))?"\)/s;
const NO_FIELD =
  /No field named "?([\w.]+?)"?\.(?:\s+Did you mean '([\w.]+)'\?)?/;
const NO_TABLE = /table '(?:\w+\.)*(\w+)' not found/;
const NO_FUNCTION = /Invalid function '(\w+)'\.?(?:\s+Did you mean '(\w+)'\?)?/;

function lineColumnToOffset(text: string, line: number, column: number) {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const newline = text.indexOf('\n', offset);
    if (newline === -1) return text.length;
    offset = newline + 1;
  }
  return Math.min(text.length, offset + column - 1);
}

const NOT_CODE = /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g;

function findWord(text: string, word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const code = text.replace(NOT_CODE, (match) => ' '.repeat(match.length));
  const match = new RegExp(`(?<![\\w.])${escaped}(?!\\w)`, 'i').exec(code);
  return match ? match.index : -1;
}

function wordEnd(text: string, start: number) {
  const match = /^[\w.]+/.exec(text.slice(start));
  return start + Math.max(1, match?.[0].length ?? 1);
}

function editDistance(a: string, b: string) {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j] ?? 0;
      previous[j] = Math.min(
        above + 1,
        (previous[j - 1] ?? 0) + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[b.length] ?? 0;
}

function closest(word: string, candidates: string[]) {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = editDistance(word.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best && bestDistance <= Math.max(2, Math.floor(word.length / 3))
    ? best
    : undefined;
}

export function parseSqlError(
  raw: string,
  statement: string,
  { tables, prefixLength = 0 }: { tables: string[]; prefixLength?: number },
): SqlProblem {
  const parser = PARSER.exec(raw);
  if (parser) {
    const message = (parser[1] ?? raw).replace(/^Expected: /, 'Expected ');
    if (parser[2] && parser[3]) {
      const line = Number(parser[2]);
      const column = Number(parser[3]) - (line === 1 ? prefixLength : 0);
      const start = lineColumnToOffset(statement, line, Math.max(1, column));
      return { message, start, end: wordEnd(statement, start) };
    }
    return { message };
  }

  const field = NO_FIELD.exec(raw);
  if (field?.[1]) {
    const name = field[1].split('.').at(-1) ?? field[1];
    const start = findWord(statement, field[1]) ?? -1;
    const at = start >= 0 ? start : findWord(statement, name);
    const suggestion = field[2]?.split('.').at(-1);
    const located =
      at >= 0
        ? { start: at, end: at + (start >= 0 ? field[1].length : name.length) }
        : {};
    return {
      message: `No column named ${name}.`,
      ...located,
      fix:
        suggestion && at >= 0
          ? {
              label: `Use ${suggestion}`,
              start: at,
              end: at + (start >= 0 ? field[1].length : name.length),
              text: suggestion,
            }
          : undefined,
    };
  }

  const table = NO_TABLE.exec(raw);
  if (table?.[1]) {
    const name = table[1];
    const at = findWord(statement, name);
    const suggestion = closest(name, tables);
    return {
      message: `There is no table named ${name}.`,
      ...(at >= 0 ? { start: at, end: at + name.length } : {}),
      fix:
        suggestion && at >= 0
          ? {
              label: `Use ${suggestion}`,
              start: at,
              end: at + name.length,
              text: suggestion,
            }
          : undefined,
    };
  }

  const fn = NO_FUNCTION.exec(raw);
  if (fn?.[1]) {
    const name = fn[1];
    const at = findWord(statement, name);
    return {
      message: `There is no function named ${name}.`,
      ...(at >= 0 ? { start: at, end: at + name.length } : {}),
      fix:
        fn[2] && at >= 0
          ? {
              label: `Use ${fn[2]}`,
              start: at,
              end: at + name.length,
              text: fn[2],
            }
          : undefined,
    };
  }

  return { message: raw.split('\n')[0] ?? raw };
}
