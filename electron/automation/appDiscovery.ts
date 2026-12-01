import fs from 'node:fs';
import path from 'node:path';
import type { CustomAppEntry, DiscoveredApp } from './types';

const SKIP_SHORTCUT_KEYWORDS = [
  'uninstall',
  'remove',
  'readme',
  'help',
  'documentation',
  'manual',
  'website',
  'license',
  'release notes',
  'update',
];

const KNOWN_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['calculator', 'calc', 'windows calculator'],
  ['notepad', 'note pad', 'text editor'],
  ['visual studio code', 'vs code', 'vscode', 'code'],
  ['google chrome', 'chrome', 'chrome browser'],
  ['microsoft edge', 'edge', 'msedge', 'edge browser'],
  ['file explorer', 'explorer', 'windows explorer'],
  ['paint', 'mspaint', 'microsoft paint'],
  ['spotify', 'music'],
  ['discord'],
  ['firefox', 'mozilla firefox'],
];

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getAliasesForName(displayName: string): string[] {
  const norm = normalizeName(displayName);
  const aliases = new Set<string>([norm, norm.replace(/\s+/g, '')]);

  for (const group of KNOWN_ALIAS_GROUPS) {
    if (group.some((alias) => normalizeName(alias) === norm || norm.includes(normalizeName(alias)))) {
      for (const alias of group) {
        aliases.add(normalizeName(alias));
        aliases.add(normalizeName(alias).replace(/\s+/g, ''));
      }
    }
  }
  return Array.from(aliases).filter(Boolean);
}

function scanStartMenuDirectory(rootDir: string, maxDepth: number = 3): DiscoveredApp[] {
  const found: DiscoveredApp[] = [];
  if (!rootDir || !fs.existsSync(rootDir)) {
    return found;
  }

  function walk(dir: string, depth: number) {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
        const displayName = entry.name.slice(0, -4).trim();
        const lower = displayName.toLowerCase();
        if (!displayName || SKIP_SHORTCUT_KEYWORDS.some((kw) => lower.includes(kw))) {
          continue;
        }
        found.push({
          id: `start_${normalizeName(displayName).replace(/\s+/g, '_')}`,
          name: displayName,
          targetPath: fullPath,
          aliases: getAliasesForName(displayName),
          source: 'start_menu',
        });
      }
    }
  }

  walk(rootDir, 0);
  return found;
}

/**
 * Dynamically discovers installed Windows applications using OS environment variables
 * and Start Menu shortcuts — zero hardcoded developer-specific paths.
 */
export function discoverInstalledApps(
  customApps: readonly CustomAppEntry[] = [],
  env: NodeJS.ProcessEnv = process.env,
): DiscoveredApp[] {
  const byNormName = new Map<string, DiscoveredApp>();

  const register = (app: DiscoveredApp) => {
    const key = normalizeName(app.name);
    if (!key) return;
    // Higher-priority sources (custom, builtin) take precedence if already registered
    if (!byNormName.has(key)) {
      byNormName.set(key, app);
    }
  };

  // 1. User-selected custom apps (highest priority)
  for (const custom of customApps) {
    if (custom.name && custom.targetPath && fs.existsSync(custom.targetPath)) {
      register({
        id: custom.id,
        name: custom.name,
        targetPath: custom.targetPath,
        aliases: getAliasesForName(custom.name),
        source: 'custom',
      });
    }
  }

  // 2. Built-in Windows utilities derived dynamically from SystemRoot
  const systemRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows';
  const system32 = path.join(systemRoot, 'System32');
  const builtinSpecs: Array<{ id: string; name: string; exe: string }> = [
    { id: 'builtin_calculator', name: 'Calculator', exe: path.join(system32, 'calc.exe') },
    { id: 'builtin_notepad', name: 'Notepad', exe: path.join(system32, 'notepad.exe') },
    { id: 'builtin_paint', name: 'Paint', exe: path.join(system32, 'mspaint.exe') },
    { id: 'builtin_explorer', name: 'File Explorer', exe: path.join(systemRoot, 'explorer.exe') },
  ];

  for (const spec of builtinSpecs) {
    if (fs.existsSync(spec.exe)) {
      register({
        id: spec.id,
        name: spec.name,
        targetPath: spec.exe,
        aliases: getAliasesForName(spec.name),
        source: 'builtin',
      });
    }
  }

  // 3. Common standard install locations derived strictly from Windows env vars
  const localAppData = env.LOCALAPPDATA || '';
  const programFiles = env.ProgramFiles || '';
  const programFilesX86 = env['ProgramFiles(x86)'] || '';

  const standardCandidates: Array<{ id: string; name: string; paths: string[] }> = [
    {
      id: 'std_vscode',
      name: 'Visual Studio Code',
      paths: [
        localAppData ? path.join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe') : '',
        programFiles ? path.join(programFiles, 'Microsoft VS Code', 'Code.exe') : '',
      ],
    },
    {
      id: 'std_chrome',
      name: 'Google Chrome',
      paths: [
        programFiles ? path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
        programFilesX86 ? path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
        localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      ],
    },
    {
      id: 'std_edge',
      name: 'Microsoft Edge',
      paths: [
        programFilesX86 ? path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
        programFiles ? path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
      ],
    },
  ];

  for (const candidate of standardCandidates) {
    const existingPath = candidate.paths.find((p) => p && fs.existsSync(p));
    if (existingPath) {
      register({
        id: candidate.id,
        name: candidate.name,
        targetPath: existingPath,
        aliases: getAliasesForName(candidate.name),
        source: 'standard_dir',
      });
    }
  }

  // 4. Dynamic Start Menu shortcut discovery (discovers all installed user & machine apps)
  const programData = env.ProgramData || '';
  const appData = env.APPDATA || '';
  const startDirs = [
    programData ? path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
    appData ? path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
  ];

  for (const dir of startDirs) {
    for (const app of scanStartMenuDirectory(dir)) {
      register(app);
    }
  }

  return Array.from(byNormName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function findBestMatchingApp(
  query: string,
  apps: readonly DiscoveredApp[],
): DiscoveredApp | null {
  const normQuery = normalizeName(query);
  const compactQuery = normQuery.replace(/\s+/g, '');
  if (!normQuery) return null;

  // 1. Exact display name match
  const exactName = apps.find((a) => normalizeName(a.name) === normQuery);
  if (exactName) return exactName;

  // 2. Exact alias match (e.g., "vs code", "vscode", "calc", "chrome", "edge")
  const exactAlias = apps.find(
    (a) => a.aliases.includes(normQuery) || a.aliases.includes(compactQuery),
  );
  if (exactAlias) return exactAlias;

  // 3. Substring containment match (prefer shortest display name for precision)
  const partialMatches = apps
    .filter((a) => {
      const n = normalizeName(a.name);
      return n.includes(normQuery) || normQuery.includes(n) || a.aliases.some((al) => al.includes(normQuery));
    })
    .sort((a, b) => a.name.length - b.name.length);

  return partialMatches[0] ?? null;
}
