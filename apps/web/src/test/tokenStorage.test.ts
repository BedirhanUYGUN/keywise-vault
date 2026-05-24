import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearStoredTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  hasStoredAccessToken,
  setStoredTokens,
} from "@core/platform/tokenStorage";

vi.mock("@core/platform/runtime", () => ({
  isTauriRuntime: () => false,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("tokenStorage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("web modunda setStoredTokens localStorage'a yazmaz (no-op)", async () => {
    await setStoredTokens({ accessToken: "access-1", refreshToken: "refresh-1" });

    // Web modunda tokenlar httpOnly cookie ile tasinir, JS'den erisilemez
    await expect(getStoredAccessToken()).resolves.toBeNull();
    await expect(getStoredRefreshToken()).resolves.toBeNull();
  });

  it("web modunda hasStoredAccessToken her zaman true doner", async () => {
    // Cookie JS'den okunamadigindan, oturum kontrolu sunucu bootstrap'i ile yapilir
    await expect(hasStoredAccessToken()).resolves.toBe(true);
  });

  it("web modunda clearStoredTokens no-op olarak calisir", async () => {
    await clearStoredTokens();
    // Cookie sunucu tarafindan temizlenir, client-side islem yok
    await expect(hasStoredAccessToken()).resolves.toBe(true);
  });
});
