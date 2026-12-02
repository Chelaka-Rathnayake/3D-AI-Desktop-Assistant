const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const DOMAIN_LIKE_RE = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/.*)?$/;

export interface UrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
}

/**
 * Strictly validates user or AI-proposed URLs, permitting ONLY http:// and https://.
 * Blocks dangerous protocols such as javascript:, file:, data:, vbscript:, ms-msdt:, cmd:, etc.
 */
export function validateSafeWebUrl(rawInput: string): UrlValidationResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'URL cannot be empty.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL exceeds safe maximum length.' };
  }
  if (/[\r\n\t\0]/.test(trimmed)) {
    return { ok: false, error: 'URL contains invalid control characters.' };
  }

  let candidate = trimmed;
  // Auto-prepend https:// ONLY when there is no explicit scheme and it looks like a valid domain
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (!DOMAIN_LIKE_RE.test(candidate)) {
      return {
        ok: false,
        error: `Invalid website URL '${trimmed}'. Provide a full http:// or https:// URL or a valid domain like github.com.`,
      };
    }
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: `Invalid URL format: '${trimmed}'.` };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      ok: false,
      error: `Blocked unsafe protocol '${parsed.protocol}'. Only http:// and https:// URLs are allowed.`,
    };
  }

  if (!parsed.hostname || parsed.hostname.includes(' ')) {
    return { ok: false, error: 'URL must contain a valid hostname.' };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function buildGoogleSearchUrl(query: string): UrlValidationResult {
  const clean = (query || '').trim();
  if (!clean) {
    return { ok: false, error: 'Search query cannot be empty.' };
  }
  if (clean.length > 400) {
    return { ok: false, error: 'Search query is too long.' };
  }
  const url = `https://www.google.com/search?q=${encodeURIComponent(clean)}`;
  return { ok: true, normalizedUrl: url };
}

export function buildYouTubeSearchUrl(query: string): UrlValidationResult {
  const clean = (query || '').trim();
  if (!clean) {
    return { ok: false, error: 'YouTube search query cannot be empty.' };
  }
  if (clean.length > 400) {
    return { ok: false, error: 'YouTube search query is too long.' };
  }
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`;
  return { ok: true, normalizedUrl: url };
}
