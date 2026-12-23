import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);

const AGENT_FRAMEWORK_SUBPATHS = [
  '@epicscrum/agent-framework/schemas',
  '@epicscrum/agent-framework/managed-block',
  '@epicscrum/agent-framework/tasks',
  '@epicscrum/agent-framework/claims',
  '@epicscrum/agent-framework/validate',
];

async function checkEsm() {
  const esmIndex = path.join(rootDir, 'dist/esm/index.js');
  const mod = await import(`file://${esmIndex}`);
  if (typeof mod.EPIC_CREATOR_VERSION !== 'string') {
    throw new Error('ESM dist/esm/index.js did not export EPIC_CREATOR_VERSION');
  }
  for (const subpath of AGENT_FRAMEWORK_SUBPATHS) {
    await import(subpath);
  }
  await import('zod/v4');
}

function checkCjs() {
  const cjsIndex = path.join(rootDir, 'dist/cjs/index.js');
  const mod = require(cjsIndex);
  if (typeof mod.EPIC_CREATOR_VERSION !== 'string') {
    throw new Error('CJS dist/cjs/index.js did not export EPIC_CREATOR_VERSION');
  }
  for (const subpath of AGENT_FRAMEWORK_SUBPATHS) {
    require(subpath);
  }
  require('zod/v4');
}

await checkEsm();
checkCjs();

console.log('smoke: ESM + CJS dist builds load cleanly with agent-framework and zod/v4 subpaths');
