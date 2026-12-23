import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertNoLeaks, scanForLeaks } from '../src/leak-guard.js';

const ORIGINAL_ENV = process.env.EPICSCRUM_PRIVATE_TERMS;

beforeEach(() => {
  delete process.env.EPICSCRUM_PRIVATE_TERMS;
});

afterEach(() => {
  if (ORIGINAL_ENV === undefined) {
    delete process.env.EPICSCRUM_PRIVATE_TERMS;
  } else {
    process.env.EPICSCRUM_PRIVATE_TERMS = ORIGINAL_ENV;
  }
});

describe('scanForLeaks', () => {
  it('passes clean text', () => {
    const result = scanForLeaks(['A clean title', 'A clean body with no secrets.']);
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it('detects a Windows drive path', () => {
    const result = scanForLeaks(['see C:\\Users\\colin\\Github\\repo for details']);
    expect(result.ok).toBe(false);
    expect(result.findings[0]).toMatchObject({ kind: 'windows-drive-path', fieldIndex: 0 });
  });

  it('detects a UNC path', () => {
    const result = scanForLeaks(['share at \\\\fileserver\\engineering\\docs']);
    expect(result.findings.some((f) => f.kind === 'unc-path')).toBe(true);
  });

  it('detects unix home and file:// paths', () => {
    const result = scanForLeaks(['/Users/colin/project', '/home/colin/project', '~/project', 'file:///tmp/x']);
    expect(result.findings.filter((f) => f.kind === 'unix-home-path')).toHaveLength(4);
  });

  it('detects RFC1918 and localhost URLs', () => {
    const result = scanForLeaks(['localhost:3000', '127.0.0.1', '10.0.0.5', '192.168.1.5', '172.16.0.1']);
    expect(result.findings.filter((f) => f.kind === 'local-url')).toHaveLength(5);
  });

  it('detects secret-shaped tokens', () => {
    const result = scanForLeaks([
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'github_pat_abcdefghijklmnopqrstuvwxyz0123456789',
      'sk-abcdefghijklmnopqrstuvwxyz0123456789',
      'AKIAABCDEFGHIJKLMNOP',
      '-----BEGIN RSA PRIVATE KEY-----',
    ]);
    expect(result.findings.filter((f) => f.kind === 'secret-token')).toHaveLength(5);
  });

  it('detects email addresses', () => {
    const result = scanForLeaks(['contact alice@example.com for help']);
    expect(result.findings[0]).toMatchObject({ kind: 'email', match: 'alice@example.com' });
  });

  it('matches EPICSCRUM_PRIVATE_TERMS case-insensitively', () => {
    process.env.EPICSCRUM_PRIVATE_TERMS = 'Acme-Corp, internal-codename';
    const result = scanForLeaks(['working on the ACME-CORP rollout']);
    expect(result.findings[0]).toMatchObject({ kind: 'private-term', match: 'ACME-CORP' });
  });

  it('matches extraTerms passed directly', () => {
    const result = scanForLeaks(['the secret-project-x launch'], ['secret-project-x']);
    expect(result.findings[0]).toMatchObject({ kind: 'private-term' });
  });

  it('tracks fieldIndex across multiple texts', () => {
    const result = scanForLeaks(['clean', 'colincullis@gmail.com']);
    expect(result.findings[0].fieldIndex).toBe(1);
  });
});

describe('assertNoLeaks', () => {
  it('does not throw for clean text', () => {
    expect(() => assertNoLeaks(['clean title', 'clean body'])).not.toThrow();
  });

  it('throws with a summary when leaks are found', () => {
    expect(() => assertNoLeaks(['see C:\\Users\\colin\\repo'])).toThrow(/windows-drive-path/);
  });
});
