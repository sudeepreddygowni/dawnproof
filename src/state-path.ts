import { lstatSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Never accept arbitrary database paths. Tests get independent, random namespaces.
export function stateDirectory(namespace = 'fixture'): string {
  if (!/^(fixture|watchtower|seeded-ci|repair|night|test-[a-f0-9-]{36})$/.test(namespace)) throw new Error('Invalid state namespace');
  let path = process.cwd();
  if (path !== resolve(fileURLToPath(new URL('../../', import.meta.url)))) {
    throw new Error('Run the compiled fixture from the repository root');
  }
  for (const part of ['.omega', 'dawnproof', namespace]) {
    path = join(path, part);
    mkdirSync(path, { mode: 0o700, recursive: true });
    const stat = lstatSync(path);
    if (!stat.isDirectory() || (part !== '.omega' && (stat.mode & 0o077) !== 0)) {
      throw new Error('Unsafe state directory');
    }
  }
  for (const file of ['incidents.sqlite', 'tools.sqlite', 'watchtower.sqlite', 'repairs.sqlite', 'night.sqlite']) {
    for (const suffix of ['', '-journal', '-shm', '-wal']) {
      const stat = lstatSync(join(path, file + suffix), { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('Unsafe state file');
    }
  }
  return path;
}
