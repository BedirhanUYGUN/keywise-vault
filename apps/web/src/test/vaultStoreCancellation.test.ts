import { afterEach, describe, expect, it, vi } from "vitest";
import { persistVaultRecord, touchVaultRecord } from "@core/crypto/vaultStore";

function storage(record: unknown, beforeRead = () => undefined) {
  const put = vi.fn(() => request(undefined));
  function request(result: unknown) {
    const req = { result, onsuccess: undefined as undefined | (() => void) };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  }
  vi.stubGlobal("indexedDB", { open: () => {
    const req = { result: { close: vi.fn(), transaction: () => ({ objectStore: () => ({
      put,
      get: () => { beforeRead(); return request(record); },
    }) }) }, onsuccess: undefined as undefined | (() => void) };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  } });
  return put;
}
afterEach(() => vi.unstubAllGlobals());

describe("persistent vault writes respect cancellation", () => {
  it("does not persist when the lock invalidates an in-progress encryption", async () => {
    const put = storage(null);
    const key = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    let current = true;
    const pending = persistVaultRecord({ userId: "synthetic", privateKey: key.privateKey, publicKey: {} }, () => current);
    current = false;
    expect(await pending).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });
  it("does not restore an old record through a delayed activity touch", async () => {
    let current = true;
    const put = storage({ id: "current", userId: "synthetic", lastActivity: 0 }, () => { current = false; });
    await touchVaultRecord(() => current);
    expect(put).not.toHaveBeenCalled();
  });
});
