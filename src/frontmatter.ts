import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Scalar/array value types supported by this strict YAML-frontmatter subset.
 * Dates and timestamps are intentionally represented as `string` — never coerced.
 */
export type FrontmatterValue = string | number | boolean | string[];

export interface ParsedFrontmatter {
  data: Record<string, FrontmatterValue>;
  body: string;
  hasFrontmatter: boolean;
}

export class FrontmatterError extends Error {
  readonly line: number;

  constructor(message: string, line: number) {
    super(`${message} (line ${line})`);
    this.name = 'FrontmatterError';
    this.line = line;
  }
}

const QUOTE_HINT = 'wrap the value in quotes (e.g. "value") to use it literally';
const KEY_RE = /^([A-Za-z_][\w-]*):(.*)$/;
const DASH_RE = /^\s*-\s?(.*)$/;
const SPECIAL_LEADING_CHARS = '*&!@`%|>';

function normalizeInput(raw: string): string {
  let text = raw;
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parseDoubleQuoted(raw: string, line: number): string {
  let i = 1;
  let out = '';
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '\\') {
      const next = raw[i + 1];
      switch (next) {
        case 'n':
          out += '\n';
          break;
        case 't':
          out += '\t';
          break;
        case '"':
          out += '"';
          break;
        case '\\':
          out += '\\';
          break;
        default:
          out += next ?? '';
      }
      i += 2;
      continue;
    }
    if (ch === '"') {
      const remainder = raw.slice(i + 1);
      if (remainder.trim() !== '') {
        throw new FrontmatterError('unexpected characters after closing quote', line);
      }
      return out;
    }
    out += ch;
    i += 1;
  }
  throw new FrontmatterError('unterminated double-quoted string', line);
}

function parseSingleQuoted(raw: string, line: number): string {
  let i = 1;
  let out = '';
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "'") {
      if (raw[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      const remainder = raw.slice(i + 1);
      if (remainder.trim() !== '') {
        throw new FrontmatterError('unexpected characters after closing quote', line);
      }
      return out;
    }
    out += ch;
    i += 1;
  }
  throw new FrontmatterError('unterminated single-quoted string', line);
}

function splitTopLevel(raw: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ',') {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function parseInlineArray(raw: string, line: number): string[] {
  if (!raw.endsWith(']')) {
    throw new FrontmatterError("inline array must end with ']' on the same line", line);
  }
  const inner = raw.slice(1, -1);
  if (inner.trim() === '') {
    return [];
  }
  return splitTopLevel(inner).map((rawItem) => {
    const item = rawItem.trim();
    if (item.startsWith('"')) {
      return parseDoubleQuoted(item, line);
    }
    if (item.startsWith("'")) {
      return parseSingleQuoted(item, line);
    }
    if (/[,[\]{}]/.test(item)) {
      throw new FrontmatterError(
        `array item ${JSON.stringify(item)} contains ',', '[', ']', '{' or '}' and must be quoted (${QUOTE_HINT})`,
        line,
      );
    }
    return item;
  });
}

function parseScalarValue(raw: string, line: number): FrontmatterValue {
  if (raw.startsWith('"')) {
    return parseDoubleQuoted(raw, line);
  }
  if (raw.startsWith("'")) {
    return parseSingleQuoted(raw, line);
  }
  if (raw.startsWith('[')) {
    return parseInlineArray(raw, line);
  }

  if (raw.includes(' #')) {
    throw new FrontmatterError(
      'trailing comments are not allowed on value lines; move the comment to its own line',
      line,
    );
  }

  const first = raw[0];
  if (first !== undefined && SPECIAL_LEADING_CHARS.includes(first)) {
    throw new FrontmatterError(
      `value starting with ${JSON.stringify(first)} must be quoted (${QUOTE_HINT})`,
      line,
    );
  }

  if (raw.includes(': ')) {
    throw new FrontmatterError(
      "unquoted ': ' is not allowed inside scalar values; quote the value",
      line,
    );
  }

  const value = raw.replace(/\s+$/, '');
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

export function parseFrontmatter(raw: string): ParsedFrontmatter {
  const text = normalizeInput(raw);
  const lines = text.split('\n');

  if (lines[0] !== '---') {
    return { data: {}, body: text, hasFrontmatter: false };
  }

  let closeIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') {
      closeIndex = i;
      break;
    }
    if (lines[i] === '...') {
      throw new FrontmatterError(
        "multi-document markers ('...') are not supported inside frontmatter",
        i + 1,
      );
    }
  }
  if (closeIndex === -1) {
    throw new FrontmatterError("missing closing '---' for frontmatter block", lines.length);
  }

  const data: Record<string, FrontmatterValue> = {};
  let i = 1;
  while (i < closeIndex) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();

    if (trimmed === '') {
      i += 1;
      continue;
    }
    if (trimmed.startsWith('#')) {
      i += 1;
      continue;
    }
    if (trimmed === '...') {
      throw new FrontmatterError(
        "multi-document markers ('...') are not supported inside frontmatter",
        lineNo,
      );
    }

    const indent = line.length - line.trimStart().length;
    const dashMatch = line.match(DASH_RE);
    if (indent > 0 || dashMatch) {
      if (dashMatch) {
        throw new FrontmatterError('block array item found without a preceding key', lineNo);
      }
      throw new FrontmatterError(
        'nested mappings are not supported; use a single-level block array or inline array',
        lineNo,
      );
    }

    if (/^<<\s*:/.test(trimmed)) {
      throw new FrontmatterError("merge keys ('<<') are not supported", lineNo);
    }

    const keyMatch = line.match(KEY_RE);
    if (!keyMatch) {
      throw new FrontmatterError(`invalid frontmatter syntax: ${JSON.stringify(line)}`, lineNo);
    }

    const key = keyMatch[1];
    const rest = keyMatch[2].replace(/^ +/, '');

    if (rest !== '') {
      data[key] = parseScalarValue(rest, lineNo);
      i += 1;
      continue;
    }

    let lookahead = i + 1;
    while (
      lookahead < closeIndex &&
      (lines[lookahead].trim() === '' || lines[lookahead].trim().startsWith('#'))
    ) {
      lookahead += 1;
    }

    if (lookahead < closeIndex && DASH_RE.test(lines[lookahead]) && lines[lookahead].trim() !== '') {
      const items: string[] = [];
      let j = lookahead;
      while (j < closeIndex) {
        const itemLine = lines[j];
        const itemTrimmed = itemLine.trim();
        if (itemTrimmed === '' || itemTrimmed.startsWith('#')) {
          j += 1;
          continue;
        }
        const itemMatch = itemLine.match(DASH_RE);
        if (!itemMatch) {
          break;
        }
        const itemValue = parseScalarValue(itemMatch[1], j + 1);
        if (typeof itemValue !== 'string') {
          throw new FrontmatterError('block array items must be strings', j + 1);
        }
        items.push(itemValue);
        j += 1;
      }
      data[key] = items;
      i = j;
      continue;
    }

    data[key] = '';
    i += 1;
  }

  return { data, body: lines.slice(closeIndex + 1).join('\n'), hasFrontmatter: true };
}

function needsQuoting(value: string): boolean {
  if (value === '') return true;
  if (value === 'true' || value === 'false') return true;
  if (/^-?\d+(\.\d+)?$/.test(value)) return true;
  if (value.startsWith('-')) return true;
  const first = value[0];
  if (first !== undefined && SPECIAL_LEADING_CHARS.includes(first)) return true;
  if (value.includes(': ')) return true;
  if (value.includes(' #')) return true;
  if (/[,[\]{}]/.test(value)) return true;
  if (/^\s|\s$/.test(value)) return true;
  if (value.includes('\n')) return true;
  return false;
}

function quoteString(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  return `"${escaped}"`;
}

function serializeScalarString(value: string): string {
  return needsQuoting(value) ? quoteString(value) : value;
}

function serializeKeyValue(key: string, value: FrontmatterValue): string {
  if (Array.isArray(value)) {
    const items = value.map((item) => serializeScalarString(item));
    return `${key}: [${items.join(', ')}]`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return `${key}: ${value}`;
  }
  return `${key}: ${serializeScalarString(value)}`;
}

export function serializeFrontmatter(data: Record<string, FrontmatterValue>, body = ''): string {
  const lines: string[] = ['---'];
  for (const [key, value] of Object.entries(data)) {
    lines.push(serializeKeyValue(key, value));
  }
  lines.push('---');
  const normalizedBody = normalizeInput(body);
  if (normalizedBody === '') {
    return `${lines.join('\n')}\n`;
  }
  return `${lines.join('\n')}\n${normalizedBody}`;
}

export function patchFrontmatterKeys(
  raw: string,
  updates: Record<string, FrontmatterValue | undefined>,
): string {
  const text = normalizeInput(raw);
  const lines = text.split('\n');

  if (lines[0] !== '---') {
    const newLines: string[] = ['---'];
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) continue;
      newLines.push(serializeKeyValue(key, value));
    }
    newLines.push('---');
    return `${newLines.join('\n')}\n${text}`;
  }

  let closeIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') {
      closeIndex = i;
      break;
    }
    if (lines[i] === '...') {
      throw new FrontmatterError(
        "multi-document markers ('...') are not supported inside frontmatter",
        i + 1,
      );
    }
  }
  if (closeIndex === -1) {
    throw new FrontmatterError("missing closing '---' for frontmatter block", lines.length);
  }

  const remainingUpdates = new Map(Object.entries(updates));
  const outFrontmatterLines: string[] = [];
  let i = 1;
  while (i < closeIndex) {
    const line = lines[i];
    const trimmed = line.trim();
    const keyMatch = trimmed === '' ? null : line.match(KEY_RE);

    if (!keyMatch || !remainingUpdates.has(keyMatch[1])) {
      outFrontmatterLines.push(line);
      i += 1;
      continue;
    }

    const key = keyMatch[1];
    const newValue = remainingUpdates.get(key);
    remainingUpdates.delete(key);

    let j = i + 1;
    const restEmpty = keyMatch[2].replace(/^ +/, '') === '';
    if (restEmpty) {
      while (j < closeIndex && DASH_RE.test(lines[j]) && lines[j].trim() !== '') {
        j += 1;
      }
    }

    if (newValue !== undefined) {
      outFrontmatterLines.push(serializeKeyValue(key, newValue));
    }
    i = j;
  }

  for (const [key, value] of remainingUpdates) {
    if (value === undefined) continue;
    outFrontmatterLines.push(serializeKeyValue(key, value));
  }

  const rebuilt = ['---', ...outFrontmatterLines, '---', ...lines.slice(closeIndex + 1)];
  return rebuilt.join('\n');
}

export function writeFileIfChanged(filePath: string, content: string): boolean {
  const normalized = normalizeInput(content);
  mkdirSync(dirname(filePath), { recursive: true });
  if (existsSync(filePath)) {
    const existing = readFileSync(filePath, 'utf8');
    if (existing === normalized) {
      return false;
    }
  }
  writeFileSync(filePath, normalized, 'utf8');
  return true;
}
