import { afterEach, describe, expect, it, vi } from "vitest";
import { searchSecrets } from "@core/api/secretsApi";

afterEach(() => vi.unstubAllGlobals());

describe("secret context search", () => {
  it("arama sorgusunda sunucu, izin ve kaynak filtrelerini taşır", async () => {
    const fetchMock = vi.fn(async (input: string) => new Response(JSON.stringify(
      String(input).includes("/me/capabilities")
        ? { secretContext: true, secretContextFilters: true, secretIdSearch: true }
        : { items: [], total: 0 },
    ), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const filters = { host: "192.0.2.10", permission: "dns:read", resource: "example.com" };
    await searchSecrets({ query: "", ...filters });
    const call = fetchMock.mock.calls.find(([input]) => !String(input).includes("/me/capabilities"))!;
    const url = new URL(String(call[0]), "http://localhost");
    expect(url.searchParams.get("host")).toBe("192.0.2.10");
    expect(url.searchParams.get("permission")).toBe("dns:read");
    expect(url.searchParams.get("resource")).toBe("example.com");
  });
});
