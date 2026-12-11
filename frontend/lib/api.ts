// Hardened cookie-based fetch wrapper with double-submit CSRF & single silent refresh.

export const API_URL =
  process.env.NEXT_PUBLIC_USE_PROXY === "true"
    ? ""
    : process.env.NEXT_PUBLIC_API_URL ||
      (typeof window !== "undefined" && window.location.protocol === "https:"
        ? ""
        : typeof window !== "undefined"
          ? `${window.location.protocol}//${window.location.hostname}:8000`
          : "http://localhost:8000");

const CSRF_COOKIE_NAME = "cb_csrf";
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

let memoryCsrfToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

export function clearLegacyStorage() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("commutebuddy_token");
  } catch {
    // ignore
  }
}

export function resetCsrfToken() {
  memoryCsrfToken = null;
  clearLegacyStorage();
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const parts = document.cookie ? document.cookie.split("; ") : [];
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx);
    if (k === name) return decodeURIComponent(part.slice(idx + 1));
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const fromCookie = readCookie(CSRF_COOKIE_NAME);
  if (fromCookie) {
    memoryCsrfToken = fromCookie;
    return fromCookie;
  }
  if (memoryCsrfToken) return memoryCsrfToken;

  try {
    const res = await fetch(`${API_URL}/api/auth/csrf`, {
      method: "GET",
      credentials: "include",
    });
    const headerTok = res.headers.get("X-CSRF-Token");
    const data = res.ok ? ((await res.json()) as { csrf_token?: string }) : null;
    memoryCsrfToken = data?.csrf_token || headerTok || readCookie(CSRF_COOKIE_NAME);
    return memoryCsrfToken;
  } catch {
    return null;
  }
}

async function trySilentRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const csrf = await ensureCsrfToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (csrf) headers["X-CSRF-Token"] = csrf;

      const res = await fetch(`${API_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers,
        body: "{}",
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { csrf_token?: string };
      if (body.csrf_token) memoryCsrfToken = body.csrf_token;
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const NO_REFRESH_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/refresh",
  "/api/auth/logout",
  "/api/auth/logout-all",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
]);

async function request<T>(
  path: string,
  options: RequestInit = {},
  retried = false
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string>),
  };

  if (MUTATING_METHODS.has(method)) {
    const csrf = await ensureCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      method,
      credentials: "include",
      headers,
    });
  } catch {
    throw new ApiError(
      "Cannot reach the backend. Is it running on port 8000?",
      0
    );
  }

  const nextCsrf = response.headers.get("X-CSRF-Token");
  if (nextCsrf) memoryCsrfToken = nextCsrf;

  if (
    response.status === 401 &&
    !retried &&
    !NO_REFRESH_PATHS.has(path)
  ) {
    const refreshed = await trySilentRefresh();
    if (refreshed) {
      return request<T>(path, options, true);
    }
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail)) {
        message = body.detail
          .map((item: { msg?: string }) => item.msg || "Invalid input")
          .join(", ");
      }
    } catch {
      // keep default message
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) return undefined as T;
  const json = (await response.json()) as T & { csrf_token?: string | null };
  if (json && typeof json === "object" && "csrf_token" in json && json.csrf_token) {
    memoryCsrfToken = json.csrf_token;
  }
  return json;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) }),
  postForm: <T>(path: string, formData: FormData) =>
    request<T>(path, { method: "POST", body: formData }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
