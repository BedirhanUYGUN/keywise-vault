import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "@core/api/http";

describe("bounded HTTP overload handling", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const limited = (retry = "1") => new Response("synthetic-private-response", {
    status: 429, headers: { "Retry-After": retry },
  });

  it("retries a safe read after Retry-After and stops at the retry budget", async () => {
    const fetcher = vi.fn().mockImplementation(() => Promise.resolve(limited()));
    vi.stubGlobal("fetch", fetcher);
    const result = request("/projects").catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    const error = await result as ApiError;
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).not.toContain("synthetic-private-response");
    expect(error.retryAfterSeconds).toBe(1);
  });

  it("does not replay a rejected write", async () => {
    const fetcher = vi.fn().mockResolvedValue(limited());
    vi.stubGlobal("fetch", fetcher);
    const result = request("/projects/demo/secrets", { method: "POST", body: { encryptedValue: "synthetic" } }).catch(e => e);
    await vi.runAllTimersAsync();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await result as ApiError).message).not.toContain("synthetic-private-response");
  });

  it("does not wait less than a server delay beyond its automatic budget", async () => {
    const fetcher = vi.fn().mockResolvedValue(limited("600"));
    vi.stubGlobal("fetch", fetcher);
    const result = request("/projects").catch(e => e);
    await vi.runAllTimersAsync();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await result as ApiError).status).toBe(429);
  });

  it("cancels an overload wait without another network request", async () => {
    const fetcher = vi.fn().mockResolvedValue(limited());
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const result = request("/projects", { signal: controller.signal }).catch(e => e);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.runAllTimersAsync();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await result as Error).name).toBe("AbortError");
  });
});
