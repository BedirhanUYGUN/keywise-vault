import { buildUrl } from "./http";

export type ClientErrorReport = {
  message: string;
  source: "api" | "render" | "runtime";
  path?: string;
  requestId?: string;
  componentStack?: string;
  metadata?: Record<string, unknown>;
};

export async function reportClientError(payload: ClientErrorReport) {
  try {
    await fetch(buildUrl("/client-errors"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: payload.message.slice(0, 500),
        source: payload.source,
        path: payload.path ?? window.location.pathname,
        requestId: payload.requestId,
        componentStack: payload.componentStack?.slice(0, 4_000),
        metadata: payload.metadata ?? {},
      }),
      credentials: "include",
    });
  } catch {
    // Client-side error reporting is best-effort and must never break the UI.
  }
}
