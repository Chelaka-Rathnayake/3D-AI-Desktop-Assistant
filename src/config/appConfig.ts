import rawConfig from '../../config/app.config.json';
import type { AppConfig } from '../types/companion';

export const DEFAULT_CONFIG: AppConfig = rawConfig as AppConfig;

export async function resolveAppConfig(): Promise<AppConfig> {
  if (window.companionAPI?.getConfig) {
    try {
      return await window.companionAPI.getConfig();
    } catch {
      return DEFAULT_CONFIG;
    }
  }
  return DEFAULT_CONFIG;
}
