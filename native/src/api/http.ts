// One small fetch wrapper for both apps. The server keeps the photographer's
// sign-in and a client's gallery access in cookies, and the phone's own
// networking stores those cookies, so every call sends credentials.

export class ApiError extends Error {
  status: number;
  reason?: string;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
    this.reason = typeof data.reason === "string" ? data.reason : undefined;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type Client = {
  base: string;
  get<T>(path: string, query?: Record<string, string | number | boolean | undefined | null>, headers?: Record<string, string>): Promise<T>;
  send<T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, headers?: Record<string, string>): Promise<T>;
  url(path: string, query?: Record<string, string | number | boolean | undefined | null>): string;
};

const FRIENDLY: Record<number, string> = {
  401: "Please sign in again.",
  403: "This account can't do that.",
  404: "That isn't there any more.",
  409: "That can't be done right now.",
  429: "Too many tries. Please wait a few minutes.",
  500: "Pixora had a problem. Please try again.",
  502: "A connected service didn't answer. Please try again.",
  503: "Pixora is busy. Please try again in a minute.",
};

export function buildUrl(base: string, path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  const q = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return `${base.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}${q ? `?${q}` : ""}`;
}

async function read<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }
  if (!res.ok) {
    const msg = typeof data.error === "string" && data.error ? data.error : FRIENDLY[res.status] ?? `Something went wrong (${res.status}).`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export function createClient(base: string, fetcher: FetchLike = (i, init) => fetch(i, init), timeoutMs = 20000): Client {
  async function call<T>(url: string, init: RequestInit): Promise<T> {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetcher(url, { credentials: "include", ...init, signal: ctrl?.signal });
      return await read<T>(res);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError("Can't reach Pixora. Check your connection and try again.", 0);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    base,
    url: (path, query) => buildUrl(base, path, query),
    get: (path, query, headers) => call(buildUrl(base, path, query), { method: "GET", headers: { Accept: "application/json", ...headers } }),
    send: (method, path, body, headers) =>
      call(buildUrl(base, path), {
        method,
        headers: { Accept: "application/json", ...(body === undefined || body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...headers },
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      }),
  };
}
