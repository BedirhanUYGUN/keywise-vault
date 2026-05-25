import { beforeEach, describe, expect, it, vi } from "vitest";

describe("tokenStorage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("@tauri-apps/api/core", () => {
      throw new Error("tokenStorage web-only modda Tauri API import etmemeli");
    });
    localStorage.clear();
  });

  it("web modunda setStoredTokens localStorage'a yazmaz (no-op)", async () => {
    const {
      getStoredAccessToken,
      getStoredRefreshToken,
      setStoredTokens,
    } = await import("@core/platform/tokenStorage");

    await setStoredTokens({ accessToken: "access-1", refreshToken: "refresh-1" });

    // Web modunda tokenlar httpOnly cookie ile tasinir, JS'den erisilemez
    await expect(getStoredAccessToken()).resolves.toBeNull();
    await expect(getStoredRefreshToken()).resolves.toBeNull();
  });

  it("web modunda hasStoredAccessToken her zaman true doner", async () => {
    const { hasStoredAccessToken } = await import("@core/platform/tokenStorage");

    // Cookie JS'den okunamadigindan, oturum kontrolu sunucu bootstrap'i ile yapilir
    await expect(hasStoredAccessToken()).resolves.toBe(true);
  });

  it("web modunda clearStoredTokens no-op olarak calisir", async () => {
    const {
      clearStoredTokens,
      hasStoredAccessToken,
    } = await import("@core/platform/tokenStorage");

    await clearStoredTokens();
    // Cookie sunucu tarafindan temizlenir, client-side islem yok
    await expect(hasStoredAccessToken()).resolves.toBe(true);
  });
});
