import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type RenderQuality = 'low' | 'balanced' | 'high';
export type AvatarMode = 'vrm' | 'fallback';

export interface ImportedCharacter {
  id: string;
  name: string;
  fileName: string;
  sizeBytes: number;
  importedAt: string;
}

export interface CharacterSettings {
  avatarMode: AvatarMode;
  activeCharacterId: string | null;
  scale: number;
  renderQuality: RenderQuality;
  characters: ImportedCharacter[];
}

export interface CharacterSettingsPatch {
  avatarMode?: AvatarMode;
  activeCharacterId?: string | null;
  scale?: number;
  renderQuality?: RenderQuality;
}

const SETTINGS_FILE = 'character-settings.json';
const MODELS_DIR = 'models';
const MAX_VRM_BYTES = 120 * 1024 * 1024; // 120 MB safety guard for modest hardware
const GLB_MAGIC = Buffer.from('glTF', 'ascii');

export const DEFAULT_CHARACTER_SETTINGS: CharacterSettings = {
  avatarMode: 'fallback',
  activeCharacterId: null,
  scale: 1.0,
  renderQuality: 'balanced',
  characters: [],
};

export function clampCharacterScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1.0;
  return Math.round(Math.min(1.4, Math.max(0.7, scale)) * 100) / 100;
}

export function isValidRenderQuality(value: unknown): value is RenderQuality {
  return value === 'low' || value === 'balanced' || value === 'high';
}

export function isValidAvatarMode(value: unknown): value is AvatarMode {
  return value === 'vrm' || value === 'fallback';
}

function getSettingsPath(baseDir: string): string {
  return path.join(baseDir, SETTINGS_FILE);
}

function getModelsDir(baseDir: string): string {
  return path.join(baseDir, MODELS_DIR);
}

function isSafeCharacterId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(id);
}

function getModelPath(baseDir: string, characterId: string): string {
  if (!isSafeCharacterId(characterId)) {
    throw new Error('Invalid character identifier.');
  }
  return path.join(getModelsDir(baseDir), `${characterId}.vrm`);
}

export function validateVrmBuffer(buffer: Buffer): void {
  if (buffer.length < 20) {
    throw new Error('Selected file is too small to be a valid VRM model.');
  }
  if (buffer.length > MAX_VRM_BYTES) {
    throw new Error('Selected VRM file exceeds the 120 MB safety limit for lightweight rendering.');
  }
  if (!buffer.subarray(0, 4).equals(GLB_MAGIC)) {
    throw new Error('Invalid VRM format: file does not have a valid glTF binary (GLB) header.');
  }
}

export function loadCharacterSettings(baseDir: string): CharacterSettings {
  const settingsPath = getSettingsPath(baseDir);
  if (!fs.existsSync(settingsPath)) {
    return { ...DEFAULT_CHARACTER_SETTINGS, characters: [] };
  }

  try {
    const raw = fs.readFileSync(settingsPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CharacterSettings>;

    const rawCharacters = Array.isArray(parsed.characters) ? parsed.characters : [];
    const validCharacters: ImportedCharacter[] = rawCharacters.filter((entry): entry is ImportedCharacter => {
      if (!entry || typeof entry !== 'object') return false;
      if (typeof entry.id !== 'string' || !isSafeCharacterId(entry.id)) return false;
      if (typeof entry.name !== 'string' || !entry.name.trim()) return false;
      if (typeof entry.fileName !== 'string') return false;
      return fs.existsSync(getModelPath(baseDir, entry.id));
    });

    const requestedActiveId =
      typeof parsed.activeCharacterId === 'string' &&
      validCharacters.some((c) => c.id === parsed.activeCharacterId)
        ? parsed.activeCharacterId
        : validCharacters[0]?.id ?? null;

    const requestedMode: AvatarMode = isValidAvatarMode(parsed.avatarMode)
      ? parsed.avatarMode
      : requestedActiveId
        ? 'vrm'
        : 'fallback';

    return {
      avatarMode: requestedMode === 'vrm' && !requestedActiveId ? 'fallback' : requestedMode,
      activeCharacterId: requestedActiveId,
      scale: clampCharacterScale(Number(parsed.scale)),
      renderQuality: isValidRenderQuality(parsed.renderQuality)
        ? parsed.renderQuality
        : DEFAULT_CHARACTER_SETTINGS.renderQuality,
      characters: validCharacters,
    };
  } catch {
    return { ...DEFAULT_CHARACTER_SETTINGS, characters: [] };
  }
}

export function saveCharacterSettings(baseDir: string, settings: CharacterSettings): CharacterSettings {
  fs.mkdirSync(baseDir, { recursive: true });
  const normalized: CharacterSettings = {
    avatarMode: isValidAvatarMode(settings.avatarMode) ? settings.avatarMode : 'fallback',
    activeCharacterId: settings.activeCharacterId,
    scale: clampCharacterScale(settings.scale),
    renderQuality: isValidRenderQuality(settings.renderQuality)
      ? settings.renderQuality
      : 'balanced',
    characters: settings.characters,
  };
  fs.writeFileSync(getSettingsPath(baseDir), JSON.stringify(normalized, null, 2), 'utf-8');
  return normalized;
}

export function updateCharacterSettings(
  baseDir: string,
  patch: CharacterSettingsPatch,
): CharacterSettings {
  const current = loadCharacterSettings(baseDir);

  let nextActiveId = current.activeCharacterId;
  if (patch.activeCharacterId === null) {
    nextActiveId = null;
  } else if (
    typeof patch.activeCharacterId === 'string' &&
    current.characters.some((c) => c.id === patch.activeCharacterId)
  ) {
    nextActiveId = patch.activeCharacterId;
  }

  let nextMode: AvatarMode = current.avatarMode;
  if (isValidAvatarMode(patch.avatarMode)) {
    nextMode = patch.avatarMode;
  }
  if (nextMode === 'vrm' && !nextActiveId) {
    nextMode = 'fallback';
  }

  const nextSettings: CharacterSettings = {
    ...current,
    avatarMode: nextMode,
    activeCharacterId: nextActiveId,
    scale: patch.scale !== undefined ? clampCharacterScale(patch.scale) : current.scale,
    renderQuality: isValidRenderQuality(patch.renderQuality)
      ? patch.renderQuality
      : current.renderQuality,
  };

  return saveCharacterSettings(baseDir, nextSettings);
}

export function importVrmFile(
  baseDir: string,
  sourceFilePath: string,
): { settings: CharacterSettings; imported: ImportedCharacter } {
  const ext = path.extname(sourceFilePath).toLowerCase();
  if (ext !== '.vrm') {
    throw new Error('Only .vrm files are supported.');
  }

  if (!fs.existsSync(sourceFilePath)) {
    throw new Error('The selected VRM file could not be found.');
  }

  const buffer = fs.readFileSync(sourceFilePath);
  validateVrmBuffer(buffer);

  const fileName = path.basename(sourceFilePath);
  const displayName = path.basename(sourceFilePath, ext).trim() || 'Imported VRM';
  const id = `vrm_${crypto.randomBytes(6).toString('hex')}`;

  const modelsDir = getModelsDir(baseDir);
  fs.mkdirSync(modelsDir, { recursive: true });
  fs.writeFileSync(getModelPath(baseDir, id), buffer);

  const imported: ImportedCharacter = {
    id,
    name: displayName,
    fileName,
    sizeBytes: buffer.length,
    importedAt: new Date().toISOString(),
  };

  const current = loadCharacterSettings(baseDir);
  const nextSettings = saveCharacterSettings(baseDir, {
    ...current,
    avatarMode: 'vrm',
    activeCharacterId: imported.id,
    characters: [...current.characters, imported],
  });

  return { settings: nextSettings, imported };
}

export function readVrmFileBytes(baseDir: string, characterId: string): Buffer {
  const modelPath = getModelPath(baseDir, characterId);
  if (!fs.existsSync(modelPath)) {
    throw new Error('Stored VRM model file is missing. Try re-importing the character.');
  }
  const buffer = fs.readFileSync(modelPath);
  validateVrmBuffer(buffer);
  return buffer;
}

export function removeImportedCharacter(
  baseDir: string,
  characterId: string,
): CharacterSettings {
  const current = loadCharacterSettings(baseDir);
  const remaining = current.characters.filter((c) => c.id !== characterId);

  if (isSafeCharacterId(characterId)) {
    const modelPath = getModelPath(baseDir, characterId);
    if (fs.existsSync(modelPath)) {
      fs.unlinkSync(modelPath);
    }
  }

  const nextActiveId =
    current.activeCharacterId === characterId
      ? remaining[0]?.id ?? null
      : current.activeCharacterId;

  return saveCharacterSettings(baseDir, {
    ...current,
    activeCharacterId: nextActiveId,
    avatarMode: nextActiveId ? current.avatarMode : 'fallback',
    characters: remaining,
  });
}
