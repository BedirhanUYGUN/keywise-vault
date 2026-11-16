import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getProjectKey: vi.fn(), writeConfig: vi.fn() }));
vi.mock("../src/config.js", () => ({ readConfig: () => ({ apiUrl: "https://keywise.test/api" }), writeConfig: mocks.writeConfig }));
vi.mock("../src/session.js", () => ({ loadSession: () => ({ accessToken: "synthetic-token" }), updateTokens: vi.fn() }));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));

import { api } from "../src/api.js";
import { addStructuredSecret, findOne, runWithEnv, searchSecrets, writeEnvFile } from "../src/secrets.js";

const sentinel = "SYNTHETIC_SECRET_MUST_NOT_APPEAR";
const id = "11111111-2222-4333-8444-555555555555";
const record = { id, projectId: "infra", keyName: "SERVER_A", name: "Server A", provider: "VPS", type: "ssh", environment: "dev", encryptionMode: "client", updatedAt: "2026-10-24", tags: [] };
const payload = { name: "Server A", provider: "VPS", type: "key", environment: "dev", keyName: "SERVER_A", encryptedValue: { scheme: "zkn-v1", algorithm: "AES-256-GCM", nonce: "synthetic", ciphertext: sentinel } };
const modern = { secretContext: true, secretContextFilters: true, secretIdSearch: true, environmentExportPermissions: true };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("old/new API compatibility without mutation retries", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let capabilities: typeof modern | null;

  beforeEach(async () => {
    vi.clearAllMocks();
    capabilities = null;
    mocks.getProjectKey.mockResolvedValue(await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/me/capabilities")) return capabilities ? response(capabilities) : response({ detail: "Not Found" }, 404);
      if (init?.method === "POST" || init?.method === "PATCH") return response({ ...record, context: JSON.parse(String(init.body)).context });
      if (url.pathname.endsWith("/search")) return response({ items: [], total: 0, hasMore: false });
      return response([]);
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());
  const mutations = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH");

  it("requires export permission before writing files or injecting environment secrets", async () => {
    capabilities = modern;
    const previous = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/secrets")) {
        return url.searchParams.get("forExport") === "true" ? response({ detail: "Forbidden" }, 403)
          : response({ items: [record], total: 1, hasMore: false });
      }
      return previous(input, init);
    });
    const project = { id: "infra", name: "Infra" };
    // These destinations must never be reached when the server denies export.
    await expect(writeEnvFile(project, "dev", "missing-test-output-directory/fixture.env")).rejects.toMatchObject({ status: 403 });
    await expect(runWithEnv(project, "dev", "missing-test-command", [])).rejects.toMatchObject({ status: 403 });
    expect(fetchMock.mock.calls.filter(([url]) => new URL(url).pathname.endsWith("/reveal"))).toHaveLength(0);
  });

  it("fails closed for bulk export when an old server cannot confirm company enforcement", async () => {
    await expect(writeEnvFile({ id: "infra", name: "Infra" }, "dev", "missing-test-output-directory/fixture.env"))
      .rejects.toMatchObject({ status: 426 });
    expect(fetchMock.mock.calls.some(([url]) => new URL(url).pathname.endsWith("/secrets"))).toBe(false);
  });

  it("omits absent/empty create context and sends one mutation on an old API", async () => {
    await api.createSecret("infra", { ...payload, context: {} });
    expect(mutations()).toHaveLength(1);
    expect(JSON.parse(String(mutations()[0][1]?.body))).not.toHaveProperty("context");
  });

  it("preserves explicit context on a modern server", async () => {
    capabilities = modern;
    const context = { description: "DNS read", permissions: ["dns:read"] };
    await api.createSecret("infra", { ...payload, context });
    expect(mutations()).toHaveLength(1);
    expect(JSON.parse(String(mutations()[0][1]?.body)).context).toEqual(context);
  });

  it("rejects explicit context on an old API before sending a mutation", async () => {
    const failure = await api.createSecret("infra", { ...payload, context: { description: sentinel } }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/güncelle/i);
    expect((failure as Error).message).not.toContain(sentinel);
    expect(mutations()).toHaveLength(0);
  });

  it("omits only automatic structured context on legacy while preserving encrypted credentials", async () => {
    await addStructuredSecret({ project: { id: "infra", name: "Infra" }, env: "dev", keyName: "SERVER_A", type: "ssh", fields: { host: "203.0.113.7", user: "deploy", privateKey: sentinel }, allowSecretFields: true });
    expect(mutations()).toHaveLength(1);
    const sent = JSON.parse(String(mutations()[0][1]?.body));
    expect(sent).not.toHaveProperty("context");
    expect(sent.encryptedValue.ciphertext).toBeTruthy();
    expect(JSON.stringify(sent)).not.toContain(sentinel);
  });

  it("does not discard explicit structured context on legacy", async () => {
    await expect(addStructuredSecret({ project: { id: "infra", name: "Infra" }, env: "dev", keyName: "SERVER_A", type: "ssh", fields: { host: "203.0.113.7", user: "deploy", privateKey: sentinel }, allowSecretFields: true, context: { hostedProjects: [{ name: "Store" }] } })).rejects.toThrow(/güncelle/i);
    expect(mutations()).toHaveLength(0);
  });

  it.each(["host", "permission", "resource"] as const)("fails closed for unsupported %s search filters", async (filter) => {
    await expect(searchSecrets("host", { [filter]: "public-filter" })).rejects.toThrow(/güncelle/i);
    expect(fetchMock.mock.calls.some(([url]) => new URL(url).pathname.endsWith("/search"))).toBe(false);
    expect(mutations()).toHaveLength(0);
  });

  it("passes supported filters unchanged to a modern API", async () => {
    capabilities = modern;
    await api.search("", { host: "203.0.113.7", permission: "dns:read", resource: "example.com" });
    const call = fetchMock.mock.calls.find(([url]) => new URL(url).pathname.endsWith("/search"));
    expect(new URL(call![0]).searchParams.get("host")).toBe("203.0.113.7");
    expect(new URL(call![0]).searchParams.get("permission")).toBe("dns:read");
    expect(new URL(call![0]).searchParams.get("resource")).toBe("example.com");
  });

  it("finds an exact UUID on a legacy API using all metadata pages, never a named impostor", async () => {
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const parsed = new URL(url);
      if (!parsed.pathname.endsWith("/search")) return original(url, init);
      if (parsed.searchParams.get("q")) return response({ items: [], hasMore: false });
      return Number(parsed.searchParams.get("offset")) === 0
        ? response({ items: [{ ...record, id: "other-id", name: id }], hasMore: true })
        : response({ items: [record], hasMore: false });
    });
    expect((await findOne(id)).id).toBe(id);
    expect(fetchMock.mock.calls.filter(([url]) => new URL(url).pathname.endsWith("/search"))).toHaveLength(2);
    expect(fetchMock.mock.calls.some(([url]) => new URL(url).pathname.endsWith("/reveal"))).toBe(false);
  });

  it("never selects a named impostor when an exact UUID is absent", async () => {
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => new URL(url).pathname.endsWith("/search")
      ? response({ items: [{ ...record, id: "other-id", name: id }], hasMore: false }) : original(url, init));
    await expect(findOne(id)).rejects.toThrow(/bulunamad|eslesen|eşleşen/i);
  });

  it("refuses context clearing on legacy but sends an explicit {} clear on modern", async () => {
    await expect(api.updateSecretContext(id, {})).rejects.toThrow(/güncelle/i);
    expect(mutations()).toHaveLength(0);
    capabilities = modern;
    await api.updateSecretContext(id, {});
    expect(JSON.parse(String(mutations()[0][1]?.body))).toEqual({ context: {} });
  });

  it("does not cache an old-server result after an upgrade", async () => {
    await expect(api.createSecret("infra", { ...payload, context: { description: "DNS" } })).rejects.toThrow(/güncelle/i);
    capabilities = modern;
    await api.createSecret("infra", { ...payload, context: { description: "DNS" } });
    expect(mutations()).toHaveLength(1);
  });

  it("does not downgrade or mutate when capability detection fails", async () => {
    fetchMock.mockRejectedValue(new Error(sentinel));
    const failure = await api.createSecret("infra", { ...payload, context: { description: "DNS" } }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).not.toContain(sentinel);
    expect(mutations()).toHaveLength(0);
  });

  it("recognizes a plain/HTML 404 capability response as legacy", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Not Found</html>", { status: 404 }));
    await expect(api.capabilities()).resolves.toEqual({ secretContext: false, secretContextFilters: false, secretIdSearch: false });
  });

  it("does not retry a rejected modern context write or echo validation input", async () => {
    capabilities = modern;
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => init?.method === "POST"
      ? response({ detail: [{ type: "extra_forbidden", loc: ["body", "context"], input: sentinel }] }, 422)
      : original(url, init));
    const failure = await api.createSecret("infra", { ...payload, context: { host: "203.0.113.7" } }, { contextIsAutomatic: true }).catch((error: unknown) => error);
    expect((failure as Error).message).not.toContain(sentinel);
    expect(mutations()).toHaveLength(1);
  });

  it("never retries an uncertain mutation or reflects its raw error", async () => {
    capabilities = modern;
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new Error(sentinel);
      return original(url, init);
    });
    const failure = await api.createSecret("infra", { ...payload, context: { description: "DNS" } }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).not.toContain(sentinel);
    expect(mutations()).toHaveLength(1);
  });
});
