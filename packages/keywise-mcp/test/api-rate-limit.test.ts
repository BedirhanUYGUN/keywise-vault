import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/config.js", () => ({ readConfig: () => ({ apiUrl: "https://synthetic.test/api" }) }));
vi.mock("../src/session.js", () => ({ loadSession: () => ({ accessToken: "synthetic-token" }), updateTokens: vi.fn() }));
import { request } from "../src/api.js";

const limited = (retryAfter = "0") => new Response("SYNTHETIC_RAW_BODY_MUST_STAY_HIDDEN", { status: 429, headers: { "Retry-After": retryAfter } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("bounded safe-read overload handling", () => {
  it("retries a rate-limited read with a bounded delay", async () => {
    fetchMock.mockResolvedValueOnce(limited("1")).mockResolvedValueOnce(new Response('{"ok":true}'));
    const promise = request("/search");
    void promise.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not replay a mutation", async () => {
    fetchMock.mockResolvedValue(limited());
    const failure = await request("/projects/test/secrets", { method: "POST", body: "{}" }).catch((error: unknown) => error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(failure).toMatchObject({ status: 429 });
    expect(String(failure)).toMatch(/bekley|yoğun/i);
    expect(String(failure)).not.toContain("SYNTHETIC_RAW_BODY");
  });
  it("stops after three read attempts", async () => {
    fetchMock.mockResolvedValue(limited());
    const failure = request("/search").catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await failure).toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("does not shorten a Retry-After beyond the total retry budget", async () => {
    fetchMock.mockResolvedValue(limited("600"));
    await expect(request("/search")).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
