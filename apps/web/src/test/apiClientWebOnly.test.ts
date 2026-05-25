import { beforeEach, describe, expect, it, vi } from "vitest";

describe("api client web-only runtime", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.doMock("@core/platform/runtime", () => {
      throw new Error("api client web-only modda runtime tespiti import etmemeli");
    });
  });

  it("istekleri cookie tabanli auth icin credentials include ile gonderir", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { fetchProjects } = await import("@core/api/client");

    await fetchProjects();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        credentials: "include",
        headers: expect.not.objectContaining({
          Authorization: expect.any(String),
        }),
      }),
    );
  });
});
