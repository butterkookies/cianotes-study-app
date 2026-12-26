export interface ApiCapabilities {
  gemini: boolean;
  google: boolean;
  storage: 'r2' | 'local';
  authMode: 'better-auth' | 'local';
  wsUrl?: string;
}

export interface ApiHealthResult {
  available: boolean;
  status?: string;
  service?: string;
  timestamp?: string;
  capabilities?: ApiCapabilities;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: string;
}

export interface AuthSessionPayload {
  user: AuthUser;
  session: AuthSession;
}

function isJsonResponse(response: Response): boolean {
  const contentType = response.headers.get('content-type') ?? '';
  return contentType.toLowerCase().includes('application/json');
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  if (!isJsonResponse(response)) {
    return null;
  }
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function isValidSessionPayload(raw: unknown): raw is AuthSessionPayload {
  if (!raw || typeof raw !== 'object') return false;
  const record = raw as Record<string, unknown>;
  const user = record.user;
  const session = record.session;
  if (!user || typeof user !== 'object' || !session || typeof session !== 'object') {
    return false;
  }
  const u = user as Record<string, unknown>;
  const s = session as Record<string, unknown>;
  return (
    typeof u.id === 'string' &&
    u.id.length > 0 &&
    typeof u.email === 'string' &&
    typeof u.name === 'string' &&
    typeof s.id === 'string' &&
    typeof s.userId === 'string' &&
    typeof s.expiresAt === 'string'
  );
}

async function readErrorText(response: Response, fallback: string): Promise<string> {
  const data = await parseJsonSafe<{ message?: unknown; error?: unknown }>(response);
  if (data) {
    if (typeof data.message === 'string' && data.message.trim().length > 0) {
      return data.message;
    }
    if (typeof data.error === 'string' && data.error.trim().length > 0) {
      return data.error;
    }
  }
  return fallback;
}

export async function fetchApiHealth(fetchImpl: typeof fetch = fetch): Promise<ApiHealthResult> {
  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return { available: false };
    }
    const data = await parseJsonSafe<{
      status?: unknown;
      service?: unknown;
      timestamp?: unknown;
      capabilities?: ApiCapabilities;
    }>(response);
    if (!data || data.status !== 'ok') {
      return { available: false };
    }
    return {
      available: true,
      status: data.status,
      service: typeof data.service === 'string' ? data.service : undefined,
      timestamp: typeof data.timestamp === 'string' ? data.timestamp : undefined,
      capabilities: data.capabilities,
    };
  } catch {
    return { available: false };
  }
}

export async function getSession(
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSessionPayload | null> {
  try {
    const response = await fetchImpl('/api/auth/get-session', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return null;
    }
    const data = await parseJsonSafe<unknown>(response);
    return isValidSessionPayload(data) ? data : null;
  } catch {
    return null;
  }
}

export async function signUpWithEmail(
  params: { email: string; password: string; name: string },
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSessionPayload> {
  const response = await fetchImpl('/api/auth/sign-up/email', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
      name: params.name.trim(),
    }),
  });
  if (!response.ok) {
    throw new Error(await readErrorText(response, `Account creation failed (${response.status}).`));
  }
  const data = await parseJsonSafe<unknown>(response);
  if (!isValidSessionPayload(data)) {
    throw new Error('Authentication server returned an invalid session payload.');
  }
  return data;
}

export async function signInWithEmail(
  params: { email: string; password: string },
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSessionPayload> {
  const response = await fetchImpl('/api/auth/sign-in/email', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
    }),
  });
  if (!response.ok) {
    throw new Error(await readErrorText(response, `Sign-in failed (${response.status}).`));
  }
  const data = await parseJsonSafe<unknown>(response);
  if (!isValidSessionPayload(data)) {
    throw new Error('Authentication server returned an invalid session payload.');
  }
  return data;
}

export async function signOut(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl('/api/auth/sign-out', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({}),
    });
    return response.ok;
  } catch {
    return false;
  }
}
