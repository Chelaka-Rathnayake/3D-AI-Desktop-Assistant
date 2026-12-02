import type { AppCategory } from './types';

interface AppRule {
  displayName: string;
  category: AppCategory;
}

/**
 * Metadata-only Windows process-name classification map.
 * Never inspects window titles, URLs, document filenames, or screen contents.
 */
const PROCESS_MAP: Record<string, AppRule> = {
  // Self / Aira
  electron: { displayName: 'Aira', category: 'self' },
  aira: { displayName: 'Aira', category: 'self' },

  // Code editors & developer tools
  code: { displayName: 'VS Code', category: 'coding' },
  'code - insiders': { displayName: 'VS Code Insiders', category: 'coding' },
  antigravity: { displayName: 'Antigravity', category: 'coding' },
  cursor: { displayName: 'Cursor', category: 'coding' },
  windsurf: { displayName: 'Windsurf', category: 'coding' },
  devenv: { displayName: 'Visual Studio', category: 'coding' },
  idea64: { displayName: 'IntelliJ IDEA', category: 'coding' },
  pycharm64: { displayName: 'PyCharm', category: 'coding' },
  webstorm64: { displayName: 'WebStorm', category: 'coding' },
  rider64: { displayName: 'Rider', category: 'coding' },
  clion64: { displayName: 'CLion', category: 'coding' },
  studio64: { displayName: 'Android Studio', category: 'coding' },
  sublime_text: { displayName: 'Sublime Text', category: 'coding' },
  'notepad++': { displayName: 'Notepad++', category: 'coding' },
  windowsterminal: { displayName: 'Windows Terminal', category: 'coding' },
  wt: { displayName: 'Windows Terminal', category: 'coding' },

  // Browsers
  chrome: { displayName: 'Google Chrome', category: 'browser' },
  msedge: { displayName: 'Microsoft Edge', category: 'browser' },
  firefox: { displayName: 'Firefox', category: 'browser' },
  brave: { displayName: 'Brave', category: 'browser' },
  opera: { displayName: 'Opera', category: 'browser' },
  vivaldi: { displayName: 'Vivaldi', category: 'browser' },
  arc: { displayName: 'Arc', category: 'browser' },

  // Games & game launchers
  steam: { displayName: 'Steam', category: 'game' },
  epicgameslauncher: { displayName: 'Epic Games', category: 'game' },
  valorant: { displayName: 'Valorant', category: 'game' },
  'valorant-win64-shipping': { displayName: 'Valorant', category: 'game' },
  cs2: { displayName: 'Counter-Strike 2', category: 'game' },
  dota2: { displayName: 'Dota 2', category: 'game' },
  minecraft: { displayName: 'Minecraft', category: 'game' },
  gta5: { displayName: 'GTA V', category: 'game' },
  eldenring: { displayName: 'Elden Ring', category: 'game' },
  cyberpunk2077: { displayName: 'Cyberpunk 2077', category: 'game' },
  genshinimpact: { displayName: 'Genshin Impact', category: 'game' },
  'league of legends': { displayName: 'League of Legends', category: 'game' },
  leagueclientux: { displayName: 'League of Legends', category: 'game' },
  robloxplayerbeta: { displayName: 'Roblox', category: 'game' },
  'fortniteclient-win64-shipping': { displayName: 'Fortnite', category: 'game' },
  r5apex: { displayName: 'Apex Legends', category: 'game' },
  overwatch: { displayName: 'Overwatch', category: 'game' },
  rocketleague: { displayName: 'Rocket League', category: 'game' },
  terraria: { displayName: 'Terraria', category: 'game' },
  'stardew valley': { displayName: 'Stardew Valley', category: 'game' },
  hollow_knight: { displayName: 'Hollow Knight', category: 'game' },

  // Meetings & conferencing
  zoom: { displayName: 'Zoom', category: 'meeting' },
  teams: { displayName: 'Microsoft Teams', category: 'meeting' },
  'ms-teams': { displayName: 'Microsoft Teams', category: 'meeting' },
  webex: { displayName: 'Webex', category: 'meeting' },
  ciscocollabhost: { displayName: 'Webex', category: 'meeting' },
  gotomeeting: { displayName: 'GoToMeeting', category: 'meeting' },

  // Communication
  discord: { displayName: 'Discord', category: 'communication' },
  slack: { displayName: 'Slack', category: 'communication' },
  telegram: { displayName: 'Telegram', category: 'communication' },
  whatsapp: { displayName: 'WhatsApp', category: 'communication' },

  // Creative
  blender: { displayName: 'Blender', category: 'creative' },
  photoshop: { displayName: 'Photoshop', category: 'creative' },
  figma: { displayName: 'Figma', category: 'creative' },
  obs64: { displayName: 'OBS Studio', category: 'creative' },
  audacity: { displayName: 'Audacity', category: 'creative' },
  resolve: { displayName: 'DaVinci Resolve', category: 'creative' },

  // Media
  spotify: { displayName: 'Spotify', category: 'media' },
  vlc: { displayName: 'VLC Media Player', category: 'media' },
  musicbee: { displayName: 'MusicBee', category: 'media' },

  // Productivity
  winword: { displayName: 'Microsoft Word', category: 'productivity' },
  excel: { displayName: 'Microsoft Excel', category: 'productivity' },
  powerpnt: { displayName: 'PowerPoint', category: 'productivity' },
  onenote: { displayName: 'OneNote', category: 'productivity' },
  notion: { displayName: 'Notion', category: 'productivity' },
  obsidian: { displayName: 'Obsidian', category: 'productivity' },
  notepad: { displayName: 'Notepad', category: 'productivity' },
  calculatorapp: { displayName: 'Calculator', category: 'productivity' },
  calc: { displayName: 'Calculator', category: 'productivity' },

  // Windows shell / system
  explorer: { displayName: 'File Explorer', category: 'system' },
  shellexperiencehost: { displayName: 'Windows Shell', category: 'system' },
  searchhost: { displayName: 'Windows Search', category: 'system' },
  startmenuexperiencehost: { displayName: 'Start Menu', category: 'system' },
  lockapp: { displayName: 'Lock Screen', category: 'system' },
  applicationframehost: { displayName: 'Windows App', category: 'system' },
  taskmgr: { displayName: 'Task Manager', category: 'system' },
};

export function sanitizeProcessName(rawName: string): string {
  const clean = (rawName || '')
    .trim()
    .replace(/\.exe$/i, '')
    .replace(/[^\w .+-]/g, '');
  return clean.slice(0, 64);
}

export function classifyWindowsProcess(rawProcessName: string): {
  processName: string;
  displayName: string;
  category: AppCategory;
} {
  const sanitized = sanitizeProcessName(rawProcessName);
  const key = sanitized.toLowerCase();

  if (!key) {
    return { processName: '', displayName: 'Desktop', category: 'system' };
  }

  const exact = PROCESS_MAP[key];
  if (exact) {
    return {
      processName: sanitized,
      displayName: exact.displayName,
      category: exact.category,
    };
  }

  // Heuristic for Unreal/Unity game shipping executables (e.g., FooGame-Win64-Shipping)
  if (key.endsWith('-win64-shipping') || key.endsWith('_shipping')) {
    const cleanTitle = sanitized
      .replace(/-win64-shipping$/i, '')
      .replace(/_shipping$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    return {
      processName: sanitized,
      displayName: cleanTitle || sanitized,
      category: 'game',
    };
  }

  // Clean generic display name derived strictly from process executable name (never window title)
  const displayName =
    sanitized.charAt(0).toUpperCase() + sanitized.slice(1);
  return {
    processName: sanitized,
    displayName,
    category: 'other',
  };
}
