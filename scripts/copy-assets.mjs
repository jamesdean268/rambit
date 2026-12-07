import fs from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const srcPublicDir = path.join(repoRoot, 'src', 'web', 'public');
const distPublicDir = path.join(repoRoot, 'dist', 'web', 'public');

async function copyAssets() {
  await fs.rm(distPublicDir, { recursive: true, force: true });
  await fs.mkdir(path.dirname(distPublicDir), { recursive: true });
  await fs.cp(srcPublicDir, distPublicDir, { recursive: true });
}

await copyAssets();
