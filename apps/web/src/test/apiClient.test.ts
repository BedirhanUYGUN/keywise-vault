import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  fetchMe,
  fetchProjectDetails,
  fetchProjects,
  reportClientError,
} from "@core/api/client";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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

  it("fetchMe accountType alanini korur (company personal'a dusmez)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          id: "u1",
          email: "owner@acme.test",
          name: "Owner",
          role: "admin",
          accountType: "company",
          assignments: [],
          preferences: {},
        }),
      ),
    );

    const me = await fetchMe();
    expect(me.accountType).toBe("company");
  });

  it("eszamanli 401'leri tek bir /auth/refresh turuna birlestirir", async () => {
    let refreshCount = 0;
    const seen: Record<string, number> = {};
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/auth/refresh")) {
        refreshCount += 1;
        return jsonResponse({
          accessToken: "a",
          refreshToken: "r",
          tokenType: "bearer",
          expiresAt: "2999-01-01T00:00:00Z",
        });
      }
      seen[url] = (seen[url] ?? 0) + 1;
      // Her path'in ilk istegi 401, refresh sonrasi retry 200.
      if (seen[url] === 1) {
        return jsonResponse({ detail: "expired" }, 401);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Iki farkli endpoint ayni anda 401 alir; her ikisi de refresh tetikler.
    // Single-flight sayesinde yalnizca BIR /auth/refresh atilmali (aksi halde
    // backend reuse-detection token ailesini iptal eder).
    const [a, b] = await Promise.all([fetchProjects(), fetchProjectDetails()]);

    expect(refreshCount).toBe(1);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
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
