// Typed client for docs/api.md. All calls go through the Next.js rewrite at /api so cookies are first-party.
import type {
  AuthConfig,
  DocumentDetail,
  DocumentList,
  DocumentPatch,
  DocumentStats,
  DocumentStatus,
  DocumentSummary,
  ExportDestination,
  ExportList,
  ExportRecord,
  ManagedUser,
  Role,
  SessionResponse,
  Settings,
  SettingsUpdate,
  TestWebhookResult,
  UsageSummary,
} from "./types";

export const API_BASE = "/api";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

// The csrf token is also returned by /auth/login and /auth/me; keep the latest copy in case the
// cookie is not readable (e.g. set on a different path).
let csrfToken: string | null = null;
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

function redirectToLogin() {
  if (typeof window === "undefined") return;
  if (window.location.pathname.startsWith("/login")) return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  /** Skip the automatic redirect to /login on 401 (used by auth endpoints). */
  noAuthRedirect?: boolean;
  signal?: AbortSignal;
}

export function apiUrl(path: string, query?: RequestOptions["query"]): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data: unknown = await res.json();
    if (data && typeof data === "object" && "detail" in data) {
      const detail = (data as { detail: unknown }).detail;
      if (typeof detail === "string") return detail;
      if (Array.isArray(detail)) {
        // FastAPI validation errors: [{loc, msg, type}]
        // Form validation errors: their wording is technical, so give one plain message.
        return "Some of the details aren’t valid. Please check them and try again.";
      }
    }
  } catch {
    /* not JSON */
  }
  return friendlyStatus(res.status);
}

/** Plain-language fallback when the server gives no readable reason. */
function friendlyStatus(status: number): string {
  if (status === 401) return "Your session has ended. Please sign in again.";
  if (status === 403) return "You don’t have permission to do that.";
  if (status === 404) return "We couldn’t find that. It may have been deleted.";
  if (status === 413) return "That file is too large. Files can be up to 10 MB.";
  if (status === 429)
    return "That’s a lot of requests at once. Please wait a moment and try again.";
  if (status >= 502 && status <= 504)
    return "The server is waking up or busy. Please try again in a moment.";
  if (status >= 500) return "Something went wrong on our side. Please try again in a moment.";
  return "Something went wrong. Please try again.";
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = (opts.method ?? "GET").toUpperCase();
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  if (UNSAFE_METHODS.has(method)) {
    const token = readCookie("csrf_token") ?? csrfToken;
    if (token) headers["X-CSRF-Token"] = token;
  }
  let res: Response;
  try {
    res = await fetch(apiUrl(path, opts.query), {
      method,
      headers,
      body,
      credentials: "include",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  if (res.status === 401 && !opts.noAuthRedirect) {
    redirectToLogin();
  }
  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res));
  }
  if (res.status === 204) return undefined as T;
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

// ---- Health ----
export const health = (signal?: AbortSignal) =>
  request<{ status: string }>("/health", { noAuthRedirect: true, signal });

// ---- Auth ----
export const auth = {
  config: () => request<AuthConfig>("/auth/config", { noAuthRedirect: true }),
  me: () => request<SessionResponse>("/auth/me", { noAuthRedirect: true }),
  login: (email: string, password: string) =>
    request<SessionResponse>("/auth/login", {
      method: "POST",
      body: { email, password },
      noAuthRedirect: true,
    }),
  logout: () => request<void>("/auth/logout", { method: "POST", noAuthRedirect: true }),
};

// ---- Documents ----
export interface ListDocumentsParams {
  status?: DocumentStatus;
  q?: string;
  page?: number;
  page_size?: number;
}

export const documents = {
  upload: (files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append("files", f, f.name);
    return request<{ documents: DocumentSummary[] }>("/documents", { method: "POST", body: form });
  },
  uploadSamples: () =>
    request<{ documents: DocumentSummary[] }>("/documents/samples", { method: "POST" }),
  list: (params: ListDocumentsParams = {}, signal?: AbortSignal) =>
    request<DocumentList>("/documents", { query: { ...params }, signal }),
  stats: () => request<DocumentStats>("/documents/stats"),
  get: (id: string, signal?: AbortSignal) =>
    request<DocumentDetail>(`/documents/${encodeURIComponent(id)}`, { signal }),
  update: (id: string, patch: DocumentPatch) =>
    request<DocumentDetail>(`/documents/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: patch,
    }),
  approve: (id: string) =>
    request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  reject: (id: string, reason?: string) =>
    request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  reprocess: (id: string) =>
    request<DocumentDetail>(`/documents/${encodeURIComponent(id)}/reprocess`, { method: "POST" }),
  bulkApprove: (ids: string[]) =>
    request<{ updated: number; skipped: number }>("/documents/bulk-approve", {
      method: "POST",
      body: { ids },
    }),
  remove: (id: string) =>
    request<void>(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  fileUrl: (id: string) => apiUrl(`/documents/${encodeURIComponent(id)}/file`),
  pageUrl: (id: string, n: number) => apiUrl(`/documents/${encodeURIComponent(id)}/pages/${n}`),
};

// ---- Exports ----
export const exportsApi = {
  create: (documentIds: string[], destination: Exclude<ExportDestination, "csv">) =>
    request<{ exports: ExportRecord[] }>("/exports", {
      method: "POST",
      body: { document_ids: documentIds, destination },
    }),
  csvUrl: (opts: { ids?: string[]; kind?: "invoices" | "line_items" } = {}) =>
    apiUrl("/exports/csv", {
      ids: opts.ids && opts.ids.length ? opts.ids.join(",") : undefined,
      kind: opts.kind,
    }),
  list: (params: { destination?: ExportDestination; page?: number; page_size?: number } = {}) =>
    request<ExportList>("/exports", { query: { ...params } }),
  retry: (id: string) =>
    request<ExportRecord>(`/exports/${encodeURIComponent(id)}/retry`, { method: "POST" }),
  testWebhook: () => request<TestWebhookResult>("/exports/test-webhook", { method: "POST" }),
};

// ---- Settings / users / usage ----
export const settingsApi = {
  get: () => request<Settings>("/settings"),
  update: (patch: SettingsUpdate) => request<Settings>("/settings", { method: "PUT", body: patch }),
};

export const usersApi = {
  list: () => request<ManagedUser[]>("/users"),
  create: (email: string, password: string, role: Role) =>
    request<ManagedUser>("/users", { method: "POST", body: { email, password, role } }),
};

export const usage = {
  summary: () => request<UsageSummary>("/usage/summary"),
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.detail;
  return "Something went wrong. Please try again.";
}
