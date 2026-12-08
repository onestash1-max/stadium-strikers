/**
 * Stadium Strikers — Zero-dependency Node 22+ Build Script
 * Cleanly copies game/ -> out/, verifies index.html exists, and prints a build summary.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  copyFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

interface CopiedFile {
  relPath: string;
  sizeBytes: number;
}

const rootDir: string = dirname(fileURLToPath(import.meta.url));
const srcDir: string = resolve(rootDir, 'game');
const outDir: string = resolve(rootDir, 'out');

function copyDirRecursive(fromDir: string, toDir: string, baseSrc: string, copied: CopiedFile[]): void {
  mkdirSync(toDir, { recursive: true });
  const entries = readdirSync(fromDir, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = join(fromDir, entry.name);
    const dstPath = join(toDir, entry.name);

    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath, baseSrc, copied);
    } else if (entry.isFile()) {
      copyFileSync(srcPath, dstPath);
      const { size } = statSync(dstPath);
      copied.push({
        relPath: relative(baseSrc, srcPath),
        sizeBytes: size,
      });
    }
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function main(): void {
  const startMs = Date.now();

  if (!existsSync(srcDir) || !statSync(srcDir).isDirectory()) {
    console.error(`Build failed: source directory not found at ${srcDir}`);
    process.exit(1);
  }

  const srcIndex = join(srcDir, 'index.html');
  if (!existsSync(srcIndex)) {
    console.error(`Build failed: missing entry file ${srcIndex}`);
    process.exit(1);
  }

  // Clean rebuild of out/
  if (existsSync(outDir)) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });

  const copied: CopiedFile[] = [];
  copyDirRecursive(srcDir, outDir, srcDir, copied);

  const outIndex = join(outDir, 'index.html');
  if (!existsSync(outIndex)) {
    console.error(`Build failed: verification failed — ${outIndex} was not created.`);
    process.exit(1);
  }

  const totalBytes = copied.reduce((sum, f) => sum + f.sizeBytes, 0);
  const elapsedMs = Date.now() - startMs;

  console.log('=== Stadium Strikers Build Summary ===');
  console.log(`Source : ${srcDir}`);
  console.log(`Output : ${outDir}`);
  console.log(`Files  : ${copied.length} (${formatBytes(totalBytes)} total)`);
  for (const file of copied.sort((a, b) => a.relPath.localeCompare(b.relPath))) {
    console.log(`  - out/${file.relPath} (${formatBytes(file.sizeBytes)})`);
  }
  console.log(`Verified: out/index.html present`);
  console.log(`Done in ${elapsedMs} ms.`);
}

main();
