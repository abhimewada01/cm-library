import { Platform } from 'react-native';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from './secureSession';

export class ApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  signal?: AbortSignal;
};

// Several screens load data in parallel. When the short lived access token has
// expired, those requests must share one refresh because refresh tokens rotate
// on every successful refresh.
let refreshInFlight: Promise<string | null> | null = null;

function refreshAccessToken(baseUrl: string, signal?: AbortSignal) {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) return null;
      const response = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
        signal,
      });
      if (!response.ok) {
        if (response.status === 401) await clearTokens();
        return null;
      }
      const tokens = await response.json() as { accessToken: string; refreshToken: string };
      await saveTokens(tokens.accessToken, tokens.refreshToken);
      return tokens.accessToken;
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

/** Route-agnostic JSON transport. Endpoint paths and request/response shapes
 * belong in the API adapter once the backend's real contract is known. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const explicitBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';
  const browserApiBaseUrl = isWeb
    ? /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(window.location.hostname)
      ? `${window.location.protocol}//${window.location.hostname}:4000/v1`
      : `${window.location.origin}/v1`
    : undefined;
  // Browsers must use their own host (localhost, LAN IP, or deployed origin).
  // The .env API host is for native builds and can be stale on a developer's LAN.
  const configuredBaseUrl = browserApiBaseUrl || explicitBaseUrl || 'http://192.168.1.12:4000/v1';
  const baseUrl = configuredBaseUrl?.trim().replace(/\/$/, '');
  if (!baseUrl) throw new ApiError('CM Library API is not configured.');

  const isLocalDevelopment = /^(http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(baseUrl);
  const isLoopbackBrowserPreview = Platform.OS === 'web'
    && typeof window !== 'undefined'
    && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const allowLocalHttp = isLocalDevelopment && (__DEV__ || isLoopbackBrowserPreview);
  if (!baseUrl.startsWith('https://') && !allowLocalHttp) {
    throw new ApiError('Use HTTPS for the CM Library API outside local development.');
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.authenticated !== false) {
    const token = await getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const send = (token?: string) => fetch(`${baseUrl}/${path.replace(/^\//, '')}`, {
    method: options.method ?? 'GET',
    headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  let response: Response;
  try {
    response = await send(headers.Authorization?.replace(/^Bearer /, ''));
    if (response.status === 401 && options.authenticated !== false && path !== 'auth/refresh') {
      const accessToken = await refreshAccessToken(baseUrl, options.signal);
      if (accessToken) response = await send(accessToken);
    }
  } catch {
    throw new ApiError('Could not reach the CM Library API. Check your connection.');
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  const payload: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => '');

  if (!response.ok) {
    const serverMessage = payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
      ? payload.message
      : `CM Library API request failed (HTTP ${response.status}).`;
    throw new ApiError(serverMessage, response.status);
  }
  return payload as T;
}
