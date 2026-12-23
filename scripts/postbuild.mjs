import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function writePackageJson(dir, type) {
  const target = path.join(rootDir, dir);
  await mkdir(target, { recursive: true });
  await writeFile(
    path.join(target, 'package.json'),
    JSON.stringify({ type }, null, 2) + '\n',
    'utf8'
  );
}

await writePackageJson('dist/esm', 'module');
await writePackageJson('dist/cjs', 'commonjs');
