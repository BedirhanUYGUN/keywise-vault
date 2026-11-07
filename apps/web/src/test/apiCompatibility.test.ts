import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProjectSecret, searchSecrets, updateProjectSecret } from "@core/api/secretsApi";

const sentinel = "SYNTHETIC_SECRET_MUST_NOT_BE_REFLECTED";
const context = { description: "DNS read", permissions: ["dns:read"] };
const modern = { secretContext: true, secretContextFilters: true, secretIdSearch: true };
const payload = { name: "DNS", provider: "Cloudflare", type: "key", environment: "dev" as const, keyName: "CF_TOKEN", tags: [], notes: "", encryptedValue: { scheme: "zkn-v1" as const, algorithm: "AES-256-GCM" as const, nonce: "synthetic", ciphertext: sentinel } };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("web compatibility with legacy API", () => {
  let fetchMock: ReturnType<typeof vi.fn<(input: string, init?: RequestInit) => Promise<Response>>>;
  let supportsContext: boolean;
  beforeEach(() => {
    supportsContext = false;
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://localhost");
      if (url.pathname.endsWith("/me/capabilities")) return supportsContext ? response(modern) : response({ detail: "Not Found" }, 404);
      if (init?.method === "POST" || init?.method === "PATCH") return response({ id: "synthetic-id", ...JSON.parse(String(init.body)) });
      return response({ items: [], total: 0, hasMore: false });
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());
  const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH");

  it("basic quick-add with empty context sends a single legacy-compatible payload", async () => {
    await createProjectSecret({ projectId: "infra", payload: { ...payload, context: {} } });
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String(writes()[0][1]?.body))).not.toHaveProperty("context");
  });

  it("rejects explicit context on old API without a mutation or leaked value", async () => {
    const error = await createProjectSecret({ projectId: "infra", payload: { ...payload, context: { description: sentinel } } }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/güncelle/i);
    expect((error as Error).message).not.toContain(sentinel);
    expect(writes()).toHaveLength(0);
  });

  it("preserves explicit context on the current API", async () => {
    supportsContext = true;
    await createProjectSecret({ projectId: "infra", payload: { ...payload, context } });
    expect(JSON.parse(String(writes()[0][1]?.body)).context).toEqual(context);
  });

  it("allows only automatically generated context to be omitted on legacy", async () => {
    await createProjectSecret({ projectId: "infra", payload: { ...payload, context: { host: "203.0.113.7", serverName: "Server A" } }, contextIsAutomatic: true } as Parameters<typeof createProjectSecret>[0]);
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String(writes()[0][1]?.body))).not.toHaveProperty("context");
  });

  it("does not discard explicit metadata even if an automatic flag is supplied accidentally", async () => {
    await expect(createProjectSecret({ projectId: "infra", payload: { ...payload, context }, contextIsAutomatic: true })).rejects.toThrow(/güncelle/i);
    expect(writes()).toHaveLength(0);
  });

  it("omits automatic update context on legacy while preserving ordinary edits", async () => {
    await updateProjectSecret({ secretId: "synthetic-id", payload: { name: "Updated", context: { host: "203.0.113.7" } }, contextIsAutomatic: true });
    expect(JSON.parse(String(writes()[0][1]?.body))).toEqual({ name: "Updated" });
    expect(writes()).toHaveLength(1);
  });

  it("cannot lose an explicit empty clear even with an incorrect automatic flag", async () => {
    await expect(updateProjectSecret({ secretId: "synthetic-id", payload: { context: {} }, contextIsAutomatic: true })).rejects.toThrow(/güncelle/i);
    expect(writes()).toHaveLength(0);
  });

  it("rejects explicit null context instead of silently dropping it", async () => {
    await expect(createProjectSecret({ projectId: "infra", payload: { ...payload, context: null } as unknown as typeof payload })).rejects.toThrow(/bağlam/i);
    expect(writes()).toHaveLength(0);
  });

  it("does not lose an explicit clear on update", async () => {
    await expect(updateProjectSecret({ secretId: "synthetic-id", payload: { context: {} } })).rejects.toThrow(/güncelle/i);
    expect(writes()).toHaveLength(0);
    supportsContext = true;
    await updateProjectSecret({ secretId: "synthetic-id", payload: { context: {} } });
    expect(JSON.parse(String(writes()[0][1]?.body))).toEqual({ context: {} });
  });

  it.each(["host", "permission", "resource"] as const)("never silently broadens an unsupported %s filter", async (key) => {
    await expect(searchSecrets({ query: "", [key]: "public-filter" })).rejects.toThrow(/güncelle/i);
    expect(fetchMock.mock.calls.some(([url]) => new URL(url, "http://localhost").pathname.endsWith("/search"))).toBe(false);
  });

  it("refreshes detection after upgrade instead of permanently caching legacy state", async () => {
    await expect(createProjectSecret({ projectId: "infra", payload: { ...payload, context } })).rejects.toThrow(/güncelle/i);
    supportsContext = true;
    await createProjectSecret({ projectId: "infra", payload: { ...payload, context } });
    expect(writes()).toHaveLength(1);
  });

  it("does not downgrade on a failed read-only capability probe", async () => {
    fetchMock.mockRejectedValue(new Error(sentinel));
    const error = await createProjectSecret({ projectId: "infra", payload: { ...payload, context } }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(sentinel);
    expect(writes()).toHaveLength(0);
  });

  it("does not retry or echo an uncertain mutation failure", async () => {
    supportsContext = true;
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new Error(sentinel);
      return original(url, init);
    });
    const error = await createProjectSecret({ projectId: "infra", payload: { ...payload, context } }).catch((error: unknown) => error);
    expect((error as Error).message).not.toContain(sentinel);
    expect(writes()).toHaveLength(1);
  });
});
