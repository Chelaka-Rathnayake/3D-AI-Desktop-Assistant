import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileSearchHit } from './types';

export interface KnownFoldersMap {
  desktop: string;
  documents: string;
  downloads: string;
  pictures: string;
  music: string;
  videos: string;
  home: string;
}

// Executable or script file types that must NEVER be launched silently via open_file
const BLOCKED_OPEN_FILE_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.psm1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.msi',
  '.msp',
  '.scr',
  '.com',
  '.pif',
  '.hta',
  '.reg',
  '.dll',
  '.cpl',
]);

// Sensitive configuration, database, or credential file patterns that always require confirmation
const SENSITIVE_FILE_EXTENSIONS = new Set([
  '.env',
  '.ini',
  '.cfg',
  '.conf',
  '.config',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.sql',
  '.key',
  '.pem',
  '.crt',
  '.pfx',
  '.p12',
]);

const SKIP_SEARCH_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  '$recycle.bin',
  'appdata',
  'dist',
  'dist-electron',
  'build',
]);

export function getDefaultKnownFolders(): KnownFoldersMap {
  const home = os.homedir();
  return {
    desktop: path.join(home, 'Desktop'),
    documents: path.join(home, 'Documents'),
    downloads: path.join(home, 'Downloads'),
    pictures: path.join(home, 'Pictures'),
    music: path.join(home, 'Music'),
    videos: path.join(home, 'Videos'),
    home,
  };
}

export function normalizeForComparison(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Returns true if `targetPath` is strictly equal to or nested inside one of `approvedDirs`.
 * Prevents `..` path traversal and blocks access to Windows system folders or AppData secrets.
 */
export function isPathInsideApprovedDirs(
  targetPath: string,
  approvedDirs: readonly string[],
): boolean {
  if (!targetPath || approvedDirs.length === 0) return false;
  const resolvedTarget = path.resolve(targetPath);

  for (const dir of approvedDirs) {
    if (!dir) continue;
    const resolvedDir = path.resolve(dir);
    const rel = path.relative(resolvedDir, resolvedTarget);
    if (rel === '') return true;
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
      return true;
    }
  }
  return false;
}

export function isBlockedOpenFileExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return BLOCKED_OPEN_FILE_EXTENSIONS.has(ext);
}

export function isSensitiveFilePath(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase();
  const ext = path.extname(filePath).toLowerCase();

  if (base.startsWith('.env') || base.includes('secret') || base.includes('password') || base.includes('token')) {
    return true;
  }
  if (SENSITIVE_FILE_EXTENSIONS.has(ext)) {
    return true;
  }
  return false;
}

/**
 * Resolves friendly folder names ("downloads", "documents", "desktop", etc.) or an explicit
 * folder path while verifying it exists and is a directory.
 */
export function resolveTargetFolder(
  folderInput: string,
  knownFolders: KnownFoldersMap,
  approvedDirs: readonly string[],
): { ok: boolean; folderPath?: string; error?: string } {
  const raw = (folderInput || '').trim();
  if (!raw) {
    return { ok: false, error: 'Folder name or path cannot be empty.' };
  }

  const lower = raw.toLowerCase().replace(/\s+folder$/i, '').trim();
  const aliasMap: Record<string, string> = {
    downloads: knownFolders.downloads,
    download: knownFolders.downloads,
    documents: knownFolders.documents,
    document: knownFolders.documents,
    docs: knownFolders.documents,
    desktop: knownFolders.desktop,
    pictures: knownFolders.pictures,
    photos: knownFolders.pictures,
    music: knownFolders.music,
    videos: knownFolders.videos,
    home: knownFolders.home,
  };

  let candidate: string;
  const isKnownAlias = lower in aliasMap;
  if (isKnownAlias) {
    candidate = aliasMap[lower];
  } else if (path.isAbsolute(raw)) {
    candidate = path.resolve(raw);
  } else {
    // Allow relative folder lookup inside approved directories (e.g. "MyProject" inside Documents/Desktop)
    const matchedApproved = approvedDirs
      .map((dir) => path.resolve(dir, raw))
      .find((p) => fs.existsSync(p));
    candidate = matchedApproved ?? path.resolve(knownFolders.documents, raw);
  }

  // Enforce approved directory containment (except explicit well-known folders if approved)
  if (!isPathInsideApprovedDirs(candidate, approvedDirs)) {
    return {
      ok: false,
      error: `Access denied: '${candidate}' is outside your approved directories. Add it in the Actions tab if you want Aira to access it.`,
    };
  }

  if (!fs.existsSync(candidate)) {
    return { ok: false, error: `Folder not found: '${candidate}'.` };
  }

  try {
    if (!fs.statSync(candidate).isDirectory()) {
      return { ok: false, error: `'${candidate}' is a file, not a folder.` };
    }
  } catch {
    return { ok: false, error: `Cannot inspect folder '${candidate}'.` };
  }

  return { ok: true, folderPath: candidate };
}

export function resolveSafeFileToOpen(
  fileInput: string,
  approvedDirs: readonly string[],
): { ok: boolean; filePath?: string; sensitive?: boolean; error?: string } {
  const raw = (fileInput || '').trim();
  if (!raw) {
    return { ok: false, error: 'File path cannot be empty.' };
  }

  let candidate: string;
  if (path.isAbsolute(raw)) {
    candidate = path.resolve(raw);
  } else {
    const matched = approvedDirs
      .map((dir) => path.resolve(dir, raw))
      .find((p) => fs.existsSync(p));
    if (!matched) {
      return {
        ok: false,
        error: `Could not find '${raw}' inside your approved folders.`,
      };
    }
    candidate = matched;
  }

  if (!isPathInsideApprovedDirs(candidate, approvedDirs)) {
    return {
      ok: false,
      error: `Access denied: '${candidate}' is outside your approved directories.`,
    };
  }

  if (isBlockedOpenFileExtension(candidate)) {
    return {
      ok: false,
      error: `Blocked for security: executable or script files (${path.extname(candidate)}) cannot be run via open_file. Use open_application for approved apps.`,
    };
  }

  if (!fs.existsSync(candidate)) {
    return { ok: false, error: `File not found: '${candidate}'.` };
  }

  try {
    if (!fs.statSync(candidate).isFile()) {
      return { ok: false, error: `'${candidate}' is not a regular file.` };
    }
  } catch {
    return { ok: false, error: `Cannot access file '${candidate}'.` };
  }

  return {
    ok: true,
    filePath: candidate,
    sensitive: isSensitiveFilePath(candidate),
  };
}

/**
 * Bounded, cancellable recursive search across user-approved directories only.
 */
export function searchApprovedFiles(
  query: string,
  approvedDirs: readonly string[],
  knownFolders: KnownFoldersMap,
  directoryHint?: string,
  signal?: AbortSignal,
  maxDepth: number = 4,
  maxResults: number = 25,
): { ok: boolean; results: FileSearchHit[]; searchedRoots: string[]; error?: string } {
  const cleanQuery = (query || '').trim().toLowerCase();
  if (!cleanQuery) {
    return { ok: false, results: [], searchedRoots: [], error: 'Search query cannot be empty.' };
  }

  let roots: string[] = [];
  if (directoryHint && directoryHint.trim()) {
    const resolved = resolveTargetFolder(directoryHint, knownFolders, approvedDirs);
    if (!resolved.ok || !resolved.folderPath) {
      return { ok: false, results: [], searchedRoots: [], error: resolved.error };
    }
    roots = [resolved.folderPath];
  } else {
    roots = approvedDirs.filter((d) => d && fs.existsSync(d));
  }

  if (roots.length === 0) {
    return {
      ok: false,
      results: [],
      searchedRoots: [],
      error: 'No approved search directories are configured.',
    };
  }

  const results: FileSearchHit[] = [];
  const seen = new Set<string>();

  function walk(dir: string, depth: number) {
    if (signal?.aborted || results.length >= maxResults || depth > maxDepth) {
      return;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (signal?.aborted || results.length >= maxResults) return;
      const lowerName = entry.name.toLowerCase();

      if (entry.isDirectory() && SKIP_SEARCH_DIRS.has(lowerName)) {
        continue;
      }

      const fullPath = path.join(dir, entry.name);
      const normKey = normalizeForComparison(fullPath);

      if (lowerName.includes(cleanQuery) && !seen.has(normKey)) {
        seen.add(normKey);
        let sizeBytes = 0;
        if (!entry.isDirectory()) {
          try {
            sizeBytes = fs.statSync(fullPath).size;
          } catch {
            sizeBytes = 0;
          }
        }
        results.push({
          name: entry.name,
          path: fullPath,
          isDirectory: entry.isDirectory(),
          sizeBytes,
        });
      }

      if (entry.isDirectory() && depth < maxDepth) {
        walk(fullPath, depth + 1);
      }
    }
  }

  for (const root of roots) {
    if (signal?.aborted) break;
    walk(root, 0);
  }

  if (signal?.aborted) {
    return {
      ok: false,
      results: [],
      searchedRoots: roots,
      error: 'File search was stopped by user.',
    };
  }

  return { ok: true, results, searchedRoots: roots };
}
