import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api/v1";

export const ACCESS_TOKEN_KEY = "cottonking_access_token";
export const REFRESH_TOKEN_KEY = "cottonking_refresh_token";

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setStoredTokens(access: string, refresh?: string | null): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ACCESS_TOKEN_KEY, access);
  if (refresh) {
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refresh);
  }
}

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

type TokenSyncHandlers = {
  onTokensRefreshed?: (access: string, refresh?: string) => void;
  onAuthFailure?: () => void;
};

let syncHandlers: TokenSyncHandlers = {};

export function registerAuthSyncHandlers(handlers: TokenSyncHandlers): void {
  syncHandlers = handlers;
}

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  const refresh = getRefreshToken();
  if (!refresh) {
    throw new Error("No refresh token available");
  }

  const response = await axios.post<{ access: string; refresh?: string }>(
    `${API_BASE_URL}/auth/refresh/`,
    { refresh },
    { headers: { "Content-Type": "application/json" } }
  );

  const newAccess = response.data.access;
  const newRefresh = response.data.refresh;
  setStoredTokens(newAccess, newRefresh);
  syncHandlers.onTokensRefreshed?.(newAccess, newRefresh);
  return newAccess;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    const status = error.response?.status;
    const requestUrl = originalRequest?.url || "";

    const isAuthEndpoint =
      requestUrl.includes("/auth/login/") || requestUrl.includes("/auth/refresh/");

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;

      try {
        if (!refreshPromise) {
          refreshPromise = refreshAccessToken().finally(() => {
            refreshPromise = null;
          });
        }
        const newAccess = await refreshPromise;
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccess}`;
        }
        return api(originalRequest);
      } catch (refreshError) {
        clearStoredTokens();
        syncHandlers.onAuthFailure?.();
        if (typeof window !== "undefined" && window.location.pathname !== "/login") {
          const loginUrl = new URL("/login", window.location.origin).toString();
          window.location.replace(loginUrl);
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export function extractApiError(
  err: unknown,
  fallback = "An unexpected error occurred."
): string {
  const axiosErr = err as AxiosError<Record<string, unknown> | string>;
  const data = axiosErr?.response?.data;
  if (!data) {
    return axiosErr?.message || fallback;
  }
  if (typeof data === "string") {
    return data;
  }
  if (typeof data.detail === "string") {
    return data.detail;
  }
  const messages: string[] = [];
  for (const [field, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      messages.push(
        field === "non_field_errors"
          ? value.join(" ")
          : `${field}: ${value.join(" ")}`
      );
    } else if (typeof value === "string") {
      messages.push(field === "non_field_errors" ? value : `${field}: ${value}`);
    }
  }
  return messages.length > 0 ? messages.join(" • ") : fallback;
}

export async function fetchAllPages<T>(
  endpoint: string,
  params: Record<string, string | boolean | number> = {}
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;
  while (true) {
    const { data } = await api.get<{ next: string | null; results: T[] }>(
      endpoint,
      { params: { ...params, page } }
    );
    if (Array.isArray(data.results)) {
      results.push(...data.results);
    }
    if (!data.next || page >= 50) break;
    page += 1;
  }
  return results;
}

export default api;
