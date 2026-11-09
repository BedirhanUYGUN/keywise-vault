/**
 * HTTP altyapisi: request, ApiError, buildUrl, refresh retry, AUTH_UNAUTHORIZED_EVENT.
 *
 * `client.ts` ve domain modul'leri (`authApi.ts`, `secretsApi.ts` vb.) bu dosyadan
 * `request` ve `ApiError`'i tuketir. Domain-spesifik fonksiyonlar burada yer almaz.
 */

const DEFAULT_API_BASE_URL = import.meta.env.DEV ? "http://localhost:4000" : "/api";
const RAW_API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL;
export const API_BASE_URL =
  RAW_API_BASE_URL.startsWith("/") ||
  RAW_API_BASE_URL.startsWith("http://") ||
  RAW_API_BASE_URL.startsWith("https://")
    ? RAW_API_BASE_URL
    : `https://${RAW_API_BASE_URL}`;

export const AUTH_UNAUTHORIZED_EVENT = "keywise:auth:unauthorized";

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | undefined>;
  body?: unknown;
  responseType?: "json" | "text";
  skipAuthRefresh?: boolean;
  _isRetry?: boolean;
  _rateLimitRetries?: number;
  signal?: AbortSignal;
};

export class ApiError extends Error {
  status: number;
  code?: string;
  requestId?: string;
  detail?: unknown;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    options: { status: number; code?: string; requestId?: string; detail?: unknown; retryAfterSeconds?: number },
  ) {
    super(formatErrorMessage(message, options.requestId));
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.detail = options.detail;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function buildUrl(path: string, query?: Record<string, string | undefined>) {
  const isRelative = API_BASE_URL.startsWith("/");
  const url = isRelative
    ? new URL(`${API_BASE_URL}${path}`, window.location.origin)
    : new URL(path, API_BASE_URL);
  if (!query) {
    return isRelative ? url.pathname + url.search : url.toString();
  }
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, value);
    }
  });
  return isRelative ? url.pathname + url.search : url.toString();
}

function formatErrorMessage(message: string, requestId?: string) {
  if (!requestId) return message;
  return `${message} Hata kodu: ${requestId}`;
}

function getResponseRequestId(response: Response, payload?: { requestId?: unknown }) {
  const payloadRequestId = typeof payload?.requestId === "string" ? payload.requestId : "";
  return payloadRequestId || response.headers.get("X-Request-ID") || undefined;
}

function getPayloadMessage(payload: { detail?: unknown; message?: unknown } | null) {
  if (typeof payload?.detail === "string" && payload.detail.trim() !== "") {
    return payload.detail;
  }
  if (
    payload?.detail &&
    typeof payload.detail === "object" &&
    typeof (payload.detail as { message?: unknown }).message === "string"
  ) {
    const detailMessage = (payload.detail as { message?: string }).message;
    if (detailMessage && detailMessage.trim() !== "") {
      return detailMessage;
    }
  }
  if (typeof payload?.message === "string" && payload.message.trim() !== "") {
    return payload.message;
  }
  return "";
}

function getPayloadCode(payload: { detail?: unknown; code?: unknown } | null) {
  if (typeof payload?.code === "string" && payload.code.trim() !== "") {
    return payload.code;
  }
  if (
    payload?.detail &&
    typeof payload.detail === "object" &&
    typeof (payload.detail as { code?: unknown }).code === "string"
  ) {
    return (payload.detail as { code: string }).code;
  }
  return undefined;
}

function retryDelay(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : undefined;
  }
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : undefined;
}

function overloadWait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new DOMException("İstek iptal edildi.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};

  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(buildUrl(path, options.query), {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    credentials: "include",
  });

  if (response.status === 429) {
    const seconds = retryDelay(response.headers.get("Retry-After"));
    const attempts = options._rateLimitRetries ?? 0;
    // A proxy-rejected read is safe to repeat. Never replay a mutation or an
    // uncertain transport failure, and never shorten a long server delay.
    if ((options.method ?? "GET") === "GET" && attempts < 2 && seconds !== undefined && seconds <= 5) {
      await response.body?.cancel();
      await overloadWait(Math.max(100, seconds * 1000) + Math.floor(Math.random() * 100), options.signal);
      return request<T>(path, { ...options, _rateLimitRetries: attempts + 1 });
    }
    await response.body?.cancel();
    throw new ApiError("Çok fazla istek gönderildi. Biraz bekleyip yeniden deneyin; kayıt işlemini tekrarlamadan önce listeyi kontrol edin.", {
      status: 429, code: "RATE_LIMITED", retryAfterSeconds: seconds,
    });
  }

  if (response.status === 401 && !options._isRetry && !options.skipAuthRefresh) {
    try {
      await refreshSession();
      return request<T>(path, { ...options, _isRetry: true });
    } catch {
      // refresh failed - fall through to throw the original 401 error below
    }
  }

  if (response.status === 401 && options._isRetry) {
    window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
  }

  if (!response.ok) {
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const payload = (await response.json().catch(() => null)) as {
        detail?: unknown;
        message?: unknown;
        code?: unknown;
        requestId?: unknown;
      } | null;
      const requestId = getResponseRequestId(response, payload ?? undefined);
      const code = getPayloadCode(payload);
      const message = getPayloadMessage(payload);
      if (message) {
        throw new ApiError(message, {
          status: response.status,
          code,
          requestId,
          detail: payload?.detail,
        });
      }

      const fallback = payload ? JSON.stringify(payload) : "";
      throw new ApiError(fallback || `İstek başarısız oldu (HTTP ${response.status})`, {
        status: response.status,
        code,
        requestId,
        detail: payload?.detail,
      });
    }

    const errorText = await response.text();
    throw new ApiError(errorText || `İstek başarısız oldu (HTTP ${response.status})`, {
      status: response.status,
      requestId: getResponseRequestId(response),
    });
  }

  if (options.responseType === "text") {
    return (await response.text()) as T;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  // Basarili ama bos/204-benzeri govdeler ile JSON content-type dondurup bos
  // govde gonderen proxy'ler `response.json()`'da ham SyntaxError firlatir.
  // Govdeyi once text olarak okuyup bos ise undefined don, parse hatasini da
  // normalize edilmis ApiError'a cevir.
  const successText = await response.text();
  if (!successText) {
    return undefined as T;
  }
  try {
    return JSON.parse(successText) as T;
  } catch {
    throw new ApiError(`Sunucu yanıtı çözümlenemedi (HTTP ${response.status})`, {
      status: response.status,
      requestId: getResponseRequestId(response),
    });
  }
}

type AuthTokensResponse = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresAt: string;
};

let refreshPromise: Promise<void> | null = null;

export function refreshSession(): Promise<void> {
  // Single-flight: eszamanli 401'ler TEK bir /auth/refresh turuna binmeli.
  // Aksi halde N istek N paralel refresh atar; backend tek-kullanimlik refresh
  // token rotasyonunda ikinci+ istegi "token reuse" sayip tum token ailesini
  // iptal eder (revoke_refresh_token_family) -> kullanici tum sekmelerden atilir.
  if (!refreshPromise) {
    // Web: refresh cookie otomatik gonderilir.
    refreshPromise = request<AuthTokensResponse>("/auth/refresh", {
      method: "POST",
      body: {},
      skipAuthRefresh: true,
    })
      .then(() => undefined)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}
