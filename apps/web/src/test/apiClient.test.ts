import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, fetchProjects, reportClientError } from "@core/api/client";

describe("api client error handling", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes new backend error shape with request id", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: "Islem tamamlanamadi.",
          code: "TEST_ERROR",
          requestId: "req_response",
        }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": "req_header",
          },
        },
      ),
    ));

    await expect(fetchProjects()).rejects.toMatchObject({
      message: "Islem tamamlanamadi. Hata kodu: req_response",
      status: 500,
      code: "TEST_ERROR",
      requestId: "req_response",
    });

    await expect(fetchProjects()).rejects.toBeInstanceOf(ApiError);
  });

  it("keeps old detail string responses compatible and uses request id header", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "Forbidden" }), {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          "X-Request-ID": "req_old",
        },
      }),
    ));

    await expect(fetchProjects()).rejects.toMatchObject({
      message: "Forbidden Hata kodu: req_old",
      status: 403,
      requestId: "req_old",
    });
  });

  it("reports client errors without throwing when reporting fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("fail", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reportClientError({
      message: "Render failed",
      source: "render",
      path: "/projects",
      metadata: { safe: "ok" },
    })).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/client-errors"),
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("Render failed"),
      }),
    );
  });
});
