const API_BASE = import.meta.env.VITE_API_URL || '/api';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getToken(): string | null {
  return localStorage.getItem('rosternex_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('rosternex_token', token);
  else localStorage.removeItem('rosternex_token');
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (res.status === 401) {
    setToken(null);
    if (!path.startsWith('/auth/login')) {
      window.location.href = '/login';
    }
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  const payload = json as { success?: boolean; data?: T; error?: { code: string; message: string; details?: unknown }; meta?: Record<string, unknown> };
  if (!res.ok || payload?.success === false) {
    const err = payload?.error;
    throw new ApiError(res.status, err?.code || 'ERROR', err?.message || `Request failed (${res.status})`, err?.details);
  }
  return payload.data as T;
}

export async function apiWithMeta<T = unknown>(
  path: string,
  options: RequestOptions = {}
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const payload = (await res.json()) as {
    success?: boolean;
    data?: T;
    meta?: Record<string, unknown>;
    error?: { code: string; message: string; details?: unknown };
  };
  if (!res.ok || payload.success === false) {
    throw new ApiError(res.status, payload.error?.code || 'ERROR', payload.error?.message || 'Request failed', payload.error?.details);
  }
  return { data: payload.data as T, meta: payload.meta };
}

export async function downloadCsv(path: string, filename: string) {
  const token = getToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  const response = await fetch(`${API_BASE}${path}`, { headers });
  if (!response.ok) throw new ApiError(response.status, 'EXPORT_FAILED', 'CSV export failed');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
