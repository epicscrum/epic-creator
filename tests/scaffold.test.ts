import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EPIC_CREATOR_VERSION } from '../src/index.js';

const rootDir = path.resolve(__dirname, '..');

describe('scaffold', () => {
  it('declares the expected peerDependencies', () => {
    const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(pkg.peerDependencies['@epicscrum/agent-framework']).toBe('>=2.0.1 <3');
    expect(pkg.peerDependencies.zod).toBe('>=3.25.28 <5');
  });

  it('enforces LF line endings via .gitattributes', () => {
    const gitattributes = readFileSync(path.join(rootDir, '.gitattributes'), 'utf8');
    expect(gitattributes).toContain('* text=auto eol=lf');
  });

  it('exports a semver version string', () => {
    expect(EPIC_CREATOR_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('imports zod from the v4 subpath, never bare zod', () => {
    const source = readFileSync(path.join(rootDir, 'src/index.ts'), 'utf8');
    expect(source).toMatch(/from ['"]zod\/v4['"]/);
    expect(source).not.toMatch(/from ['"]zod['"]/);
  });
});
