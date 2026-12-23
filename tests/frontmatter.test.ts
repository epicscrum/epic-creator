import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FrontmatterError,
  parseFrontmatter,
  patchFrontmatterKeys,
  serializeFrontmatter,
  writeFileIfChanged,
} from '../src/frontmatter.js';

describe('parseFrontmatter: reading normalization', () => {
  it('strips a UTF-8 BOM before parsing', () => {
    const raw = '﻿---\ntitle: hello\n---\nbody text';
    const result = parseFrontmatter(raw);
    expect(result.data.title).toBe('hello');
    expect(result.body).toBe('body text');
  });

  it('normalizes CRLF line endings to LF', () => {
    const raw = '---\r\ntitle: hello\r\n---\r\nbody line 1\r\nbody line 2';
    const result = parseFrontmatter(raw);
    expect(result.data.title).toBe('hello');
    expect(result.body).toBe('body line 1\nbody line 2');
  });

  it('returns hasFrontmatter: false when there is no leading --- marker', () => {
    const result = parseFrontmatter('just body text, no frontmatter');
    expect(result.hasFrontmatter).toBe(false);
    expect(result.data).toEqual({});
    expect(result.body).toBe('just body text, no frontmatter');
  });

  it('preserves full-line comments verbatim (skips them during parse)', () => {
    const raw = '---\n# a comment\ntitle: hello\n# another comment\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data).toEqual({ title: 'hello' });
  });
});

describe('parseFrontmatter: scalar values', () => {
  it('keeps ISO dates and timestamps as strings, never Date-coerced', () => {
    const raw = '---\nday: 2024-01-15\nstamp: 2024-01-15T10:30:00Z\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.day).toBe('2024-01-15');
    expect(result.data.stamp).toBe('2024-01-15T10:30:00Z');
    expect(typeof result.data.day).toBe('string');
    expect(typeof result.data.stamp).toBe('string');
  });

  it('parses numeric scalars', () => {
    const raw = '---\ncount: 42\nratio: 3.5\nnegative: -7\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.count).toBe(42);
    expect(result.data.ratio).toBe(3.5);
    expect(result.data.negative).toBe(-7);
  });

  it('parses boolean scalars', () => {
    const raw = '---\nenabled: true\ndisabled: false\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.enabled).toBe(true);
    expect(result.data.disabled).toBe(false);
  });

  it('allows colons inside quoted strings', () => {
    const raw = '---\nlabel: "a: b"\nother: \'c: d\'\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.label).toBe('a: b');
    expect(result.data.other).toBe('c: d');
  });

  it('parses double-quoted strings with basic escapes', () => {
    const raw = '---\ntext: "line\\nbreak and a \\"quote\\""\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.text).toBe('line\nbreak and a "quote"');
  });

  it('parses single-quoted strings with doubled-quote escapes', () => {
    const raw = "---\ntext: 'it''s fine'\n---\nbody";
    const result = parseFrontmatter(raw);
    expect(result.data.text).toBe("it's fine");
  });

  it('quotes required for a glob-like value starting with *', () => {
    const raw = '---\npattern: "**/auth/**"\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.pattern).toBe('**/auth/**');
  });
});

describe('parseFrontmatter: inline arrays', () => {
  it('parses an inline array of bare strings', () => {
    const raw = '---\ntags: [a, b, c]\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.tags).toEqual(['a', 'b', 'c']);
  });

  it('round-trips an empty inline array as []', () => {
    const raw = '---\ntags: []\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.tags).toEqual([]);
  });

  it('parses quoted inline array items containing commas and brackets', () => {
    const raw = '---\nitems: ["a, b", "[nested]"]\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.items).toEqual(['a, b', '[nested]']);
  });
});

describe('parseFrontmatter: block arrays', () => {
  it('parses a block array with two-space indented items', () => {
    const raw = '---\ntags:\n  - a\n  - b\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.tags).toEqual(['a', 'b']);
  });

  it('parses a block array with zero-indent dash items', () => {
    const raw = '---\ntags:\n- a\n- b\n---\nbody';
    const result = parseFrontmatter(raw);
    expect(result.data.tags).toEqual(['a', 'b']);
  });
});

describe('parseFrontmatter: rejected constructs', () => {
  it('rejects a missing closing --- marker', () => {
    expect(() => parseFrontmatter('---\ntitle: hello\nbody text')).toThrow(FrontmatterError);
  });

  it('reports the 1-based line number for a missing closing marker', () => {
    try {
      parseFrontmatter('---\ntitle: hello\nbody text');
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(FrontmatterError);
      expect((err as FrontmatterError).line).toBe(3);
    }
  });

  it('rejects a multi-document end marker (...) inside frontmatter', () => {
    expect(() => parseFrontmatter('---\ntitle: hello\n...\nmore: 1\n---\nbody')).toThrow(
      FrontmatterError,
    );
  });

  it('rejects trailing comments on value lines', () => {
    expect(() => parseFrontmatter('---\ntitle: hello # comment\n---\nbody')).toThrow(
      FrontmatterError,
    );
  });

  it('rejects unquoted values starting with an anchor (&)', () => {
    expect(() => parseFrontmatter('---\nvalue: &anchor\n---\nbody')).toThrow(
      /must be quoted/,
    );
  });

  it('rejects unquoted values starting with an alias (*)', () => {
    expect(() => parseFrontmatter('---\nvalue: *alias\n---\nbody')).toThrow(/must be quoted/);
  });

  it('rejects unquoted values starting with a tag (!)', () => {
    expect(() => parseFrontmatter('---\nvalue: !!str foo\n---\nbody')).toThrow(/must be quoted/);
  });

  it('rejects an unquoted glob-like value starting with * with a quoting hint', () => {
    expect(() => parseFrontmatter('---\npattern: **/auth/**\n---\nbody')).toThrow(
      /quoted.*wrap the value in quotes/s,
    );
  });

  it('rejects merge keys (<<)', () => {
    expect(() => parseFrontmatter('---\n<<: base\n---\nbody')).toThrow(/merge key/);
  });

  it("rejects unquoted ': ' inside a scalar value", () => {
    expect(() => parseFrontmatter('---\nlabel: a: b\n---\nbody')).toThrow(FrontmatterError);
  });

  it('rejects nested mappings (indentation beyond one block array level)', () => {
    expect(() =>
      parseFrontmatter('---\nparent:\n  child: value\n---\nbody'),
    ).toThrow(/nested mappings/);
  });

  it('rejects an inline array item containing unquoted brackets', () => {
    expect(() => parseFrontmatter('---\nitems: [a, [b], c]\n---\nbody')).toThrow(
      /must be quoted/,
    );
  });
});

describe('serializeFrontmatter', () => {
  it('serializes scalars, quoting globs and special characters', () => {
    const out = serializeFrontmatter({ pattern: '**/auth/**', title: 'hello' });
    expect(out).toBe('---\npattern: "**/auth/**"\ntitle: hello\n---\n');
  });

  it('serializes an empty array as []', () => {
    const out = serializeFrontmatter({ tags: [] });
    expect(out).toContain('tags: []');
  });

  it('quotes array items containing commas', () => {
    const out = serializeFrontmatter({ items: ['a, b', 'c'] });
    expect(out).toContain('items: ["a, b", c]');
  });

  it('quotes a colon-containing string value', () => {
    const out = serializeFrontmatter({ label: 'a: b' });
    expect(out).toContain('label: "a: b"');
  });

  it('appends the body with LF-only separation', () => {
    const out = serializeFrontmatter({ title: 'hi' }, 'body text');
    expect(out).toBe('---\ntitle: hi\n---\nbody text');
    expect(out.includes('\r')).toBe(false);
  });

  it('round-trips through parseFrontmatter', () => {
    const data = {
      title: 'hello',
      pattern: '**/auth/**',
      count: 3,
      enabled: true,
      tags: ['a', 'b, c'],
      day: '2024-01-15',
    };
    const serialized = serializeFrontmatter(data, 'the body');
    const parsed = parseFrontmatter(serialized);
    expect(parsed.data).toEqual(data);
    expect(parsed.body).toBe('the body');
  });
});

describe('patchFrontmatterKeys', () => {
  it('patches only the specified key, leaving other lines and comments byte-for-byte untouched', () => {
    const raw = '---\n# keep me\ntitle: old\nauthor: alice\n---\nBody text here.';
    const patched = patchFrontmatterKeys(raw, { title: 'new' });
    expect(patched).toBe('---\n# keep me\ntitle: new\nauthor: alice\n---\nBody text here.');
  });

  it('appends a new key before the closing marker', () => {
    const raw = '---\ntitle: old\n---\nBody.';
    const patched = patchFrontmatterKeys(raw, { status: 'done' });
    expect(patched).toBe('---\ntitle: old\nstatus: done\n---\nBody.');
  });

  it('removes a key when its update value is undefined', () => {
    const raw = '---\ntitle: old\nstatus: done\n---\nBody.';
    const patched = patchFrontmatterKeys(raw, { status: undefined });
    expect(patched).toBe('---\ntitle: old\n---\nBody.');
  });

  it('replaces a block array key with a newly serialized inline array', () => {
    const raw = '---\ntags:\n  - a\n  - b\nauthor: alice\n---\nBody.';
    const patched = patchFrontmatterKeys(raw, { tags: ['x', 'y'] });
    expect(patched).toBe('---\ntags: [x, y]\nauthor: alice\n---\nBody.');
  });

  it('leaves body content after the closing marker untouched byte-for-byte', () => {
    const raw = '---\ntitle: old\n---\nLine 1\nLine 2\n\nLine 4';
    const patched = patchFrontmatterKeys(raw, { title: 'new' });
    expect(patched.endsWith('Line 1\nLine 2\n\nLine 4')).toBe(true);
  });

  it('creates a new frontmatter block when none exists, preserving the original body', () => {
    const raw = 'just a body, no frontmatter';
    const patched = patchFrontmatterKeys(raw, { title: 'new' });
    expect(patched).toBe('---\ntitle: new\n---\njust a body, no frontmatter');
  });

  it('normalizes CRLF to LF while patching', () => {
    const raw = '---\r\ntitle: old\r\n---\r\nbody';
    const patched = patchFrontmatterKeys(raw, { title: 'new' });
    expect(patched).toBe('---\ntitle: new\n---\nbody');
  });
});

describe('writeFileIfChanged', () => {
  let dir: string;

  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes a new file with LF-only UTF-8 content and no BOM', () => {
    dir = mkdtempSync(join(tmpdir(), 'frontmatter-test-'));
    const filePath = join(dir, 'nested', 'file.md');
    const changed = writeFileIfChanged(filePath, '---\r\ntitle: hi\r\n---\r\nbody');
    expect(changed).toBe(true);
    const buffer = readFileSync(filePath);
    expect(buffer[0]).not.toBe(0xef);
    const content = buffer.toString('utf8');
    expect(content).toBe('---\ntitle: hi\n---\nbody');
  });

  it('is idempotent: a second write with identical content returns false and does not rewrite', () => {
    dir = mkdtempSync(join(tmpdir(), 'frontmatter-test-'));
    const filePath = join(dir, 'file.md');
    expect(writeFileIfChanged(filePath, 'content')).toBe(true);
    expect(writeFileIfChanged(filePath, 'content')).toBe(false);
  });

  it('rewrites when content actually changes', () => {
    dir = mkdtempSync(join(tmpdir(), 'frontmatter-test-'));
    const filePath = join(dir, 'file.md');
    expect(writeFileIfChanged(filePath, 'first')).toBe(true);
    expect(writeFileIfChanged(filePath, 'second')).toBe(true);
    expect(readFileSync(filePath, 'utf8')).toBe('second');
  });
});
