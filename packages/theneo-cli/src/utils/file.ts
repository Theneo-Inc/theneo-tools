import fs, { existsSync, mkdirSync } from 'fs';
import { lintFile } from 'yaml-lint';
import path from 'path';
import { Err, Ok, Result } from '@theneo/sdk';

export function createDirectorySync(path: string): void {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
  }
}

export function getAbsoluteFilePath(filePath: string): string {
  return path.join(filePath);
}

export async function checkDocumentationFile(
  path: string
): Promise<Result<boolean, Error>> {
  // check if file exists
  if (!existsSync(path)) {
    return Err(new Error('File does not exist'));
  }

  if (path.includes('.')) {
    const extension = path.split('.').pop();
    if (extension === 'yaml' || extension === 'yml') {
      try {
        await lintFile(path);
      } catch (err) {
        if (err instanceof Error) {
          return Err(err);
        }
        return Err(new Error('Unknown error'));
      }
    }
    // TODO ADD checks for other type of files
  }
  return Ok(true);
}

export function isDirectoryEmpty(dir: string): boolean {
  return !fs.existsSync(dir) || fs.readdirSync(dir).length === 0;
}

const INDEX_FILE = 'index.md';
const SECTION_FILE = 'section.json';
const PROJECT_FILE = 'theneo.json';

/**
 * Directories that are never part of an export. A stale-file sweep must not
 * descend into dependencies or tooling folders.
 */
function isSkippedDirectory(name: string): boolean {
  return name === 'node_modules' || name.startsWith('.');
}

/**
 * Finds files a Theneo export wrote. Only files that can be told apart from the
 * user's own content count: a section's index.md and section.json (a directory
 * is a section when it holds a section.json) and theneo.json at the root. A
 * lone index.md, or a theneo.json in a nested folder, belongs to something else.
 */
function collectExportOwnedFiles(
  directory: string,
  root: string = directory,
  found: string[] = []
): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const fileNames = new Set(
    entries.filter(entry => !entry.isDirectory()).map(entry => entry.name)
  );

  if (directory === root && fileNames.has(PROJECT_FILE)) {
    found.push(path.join(directory, PROJECT_FILE));
  }
  if (fileNames.has(SECTION_FILE)) {
    found.push(path.join(directory, SECTION_FILE));
    if (fileNames.has(INDEX_FILE)) {
      found.push(path.join(directory, INDEX_FILE));
    }
  }

  for (const entry of entries) {
    if (entry.isDirectory() && !isSkippedDirectory(entry.name)) {
      collectExportOwnedFiles(path.join(directory, entry.name), root, found);
    }
  }
  return found;
}

/** Removes directories left empty by the sweep, never above the export root. */
function removeEmptyParents(filePath: string, root: string): void {
  let directory = path.dirname(filePath);
  while (
    path.resolve(directory) !== path.resolve(root) &&
    fs.existsSync(directory) &&
    fs.readdirSync(directory).length === 0
  ) {
    fs.rmdirSync(directory);
    directory = path.dirname(directory);
  }
}

export function pruneStaleExportFiles(
  directory: string,
  exportedFileNames: string[]
): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }

  const keep = new Set(
    exportedFileNames.map(fileName => path.resolve(directory, fileName))
  );
  const removed = collectExportOwnedFiles(directory).filter(
    filePath => !keep.has(path.resolve(filePath))
  );

  removed.forEach(filePath => fs.rmSync(filePath));
  removed.forEach(filePath => removeEmptyParents(filePath, directory));

  return removed.map(filePath => path.relative(directory, filePath));
}
