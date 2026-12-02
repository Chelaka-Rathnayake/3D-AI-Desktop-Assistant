export interface BackendApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  offline?: boolean;
}

export interface StreamCallbacks {
  onMeta?: (payload: { conversation_id: string; memories_used: number }) => void;
  onToken?: (text: string) => void;
  onDone?: (payload: Record<string, unknown>) => void;
  onError?: (payload: {
    detail: string;
    error_code?: string;
    can_fallback_to_local?: boolean;
  }) => void;
}

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8765';

export class LocalAiBackendClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = DEFAULT_BACKEND_URL) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async requestJson<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    apiPath: string,
    body?: unknown,
    timeoutMs: number = 15000,
    extraHeaders?: Record<string, string>,
  ): Promise<BackendApiResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(`${this.baseUrl}${apiPath}`, {
        method,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { detail: text };
        }
      }

      if (!response.ok) {
        const detail =
          (parsed as { detail?: string } | undefined)?.detail ||
          `Backend error (${response.status})`;
        return { ok: false, error: detail };
      }

      return { ok: true, data: parsed as T };
    } catch (error) {
      const isAbort = error instanceof Error && error.name === 'AbortError';
      return {
        ok: false,
        offline: !isAbort,
        error: isAbort
          ? 'Request to local AI backend timed out.'
          : 'Aira AI backend is offline. Start it with `npm run backend` to enable AI chat.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async streamChat(
    payload: {
      conversation_id?: string | null;
      message: string;
      desktop_context?: {
        active_app?: string | null;
        app_category?: string | null;
        duration_minutes?: number | null;
        idle_state?: string;
        is_fullscreen?: boolean;
      } | null;
    },
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    extraHeaders?: Record<string, string>,
  ): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(extraHeaders ?? {}),
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        callbacks.onError?.({ detail: 'Generation cancelled.' });
        return;
      }
      callbacks.onError?.({
        detail:
          'Cannot reach Aira AI backend at 127.0.0.1:8765. Click Start Backend in Models & Setup.',
        error_code: 'network_unavailable',
      });
      return;
    }

    if (!response.ok || !response.body) {
      let detail = `Backend returned status ${response.status}`;
      try {
        const errJson = (await response.json()) as { detail?: string };
        if (errJson.detail) detail = errJson.detail;
      } catch {
        // Ignore parse failure
      }
      callbacks.onError?.({ detail });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let currentEvent = 'message';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (!line) {
            currentEvent = 'message';
            continue;
          }
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (line.startsWith('data:')) {
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;
            try {
              const data = JSON.parse(jsonText) as Record<string, unknown>;
              if (currentEvent === 'meta') {
                callbacks.onMeta?.({
                  conversation_id: String(data.conversation_id ?? ''),
                  memories_used: Number(data.memories_used ?? 0),
                });
              } else if (currentEvent === 'token') {
                callbacks.onToken?.(String(data.text ?? ''));
              } else if (currentEvent === 'done') {
                callbacks.onDone?.(data);
              } else if (currentEvent === 'error') {
                callbacks.onError?.({
                  detail: String(data.detail ?? 'Streaming error'),
                  error_code: data.error_code ? String(data.error_code) : undefined,
                  can_fallback_to_local: Boolean(data.can_fallback_to_local),
                });
              }
            } catch {
              // Ignore malformed SSE line
            }
          }
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        callbacks.onError?.({ detail: 'Generation cancelled.' });
        return;
      }
      callbacks.onError?.({
        detail:
          error instanceof Error ? error.message : 'Lost connection while streaming AI reply.',
      });
    } finally {
      reader.releaseLock();
    }
  }
}
