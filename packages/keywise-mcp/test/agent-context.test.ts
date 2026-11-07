import { EventEmitter } from "node:events";
import { encodeStructuredSecret, encryptSecretValue } from "@keywise/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(), projects: vi.fn(), listSecrets: vi.fn(), createSecret: vi.fn(),
  updateSecret: vi.fn(), reveal: vi.fn(), getProjectKey: vi.fn(), writeConfig: vi.fn(),
  spawn: vi.fn(), trackCopy: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("cross-spawn", () => ({ default: mocks.spawn }));
vi.mock("../src/api.js", () => ({ api: mocks }));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));
vi.mock("../src/config.js", () => ({
  readConfig: () => ({ apiUrl: "https://keywise.test/api" }), writeConfig: mocks.writeConfig,
}));

import { addSecret, addStructuredSecret, describeSecret, findOne, runWithSelectedSecret, searchSecrets } from "../src/secrets.js";
import * as secretsModule from "../src/secrets.js";

const record = (id: string) => ({
  id, projectId: "infra", keyName: "CLOUDFLARE_TOKEN", name: "Cloudflare", provider: "Cloudflare",
  type: "token", environment: "prod" as const, encryptionMode: "client" as const,
  updatedAt: "2026-10-24", tags: [], context: { description: "DNS salt okunur", permissions: ["dns:read"] },
});

describe("agent context workflows", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.search.mockResolvedValue({ items: [], total: 0, hasMore: false });
    mocks.projects.mockResolvedValue([]);
    mocks.listSecrets.mockResolvedValue({ items: [], hasMore: false });
    mocks.createSecret.mockResolvedValue(record("created"));
    mocks.getProjectKey.mockResolvedValue(await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
  });

  it("keeps purpose and permission metadata separate from the encrypted clipboard value", async () => {
    const context = { description: "example.com DNS denetimi", permissions: ["dns:read"], resource: "example.com" };
    await addSecret({ project: { id: "infra", name: "Infra" }, env: "prod", keyName: "CF_DNS_READ", value: "synthetic-hidden-token", context });
    const payload = mocks.createSecret.mock.calls[0][1];
    expect(payload.context).toEqual(context);
    expect(payload.encryptedValue.ciphertext).toBeTruthy();
    expect(JSON.stringify(payload)).not.toContain("synthetic-hidden-token");
  });

  it("indexes the public SSH host when creating a structured server record", async () => {
    await addStructuredSecret({ project: { id: "infra", name: "Infra" }, env: "prod", keyName: "SERVER_A", type: "ssh", fields: { host: "192.0.2.10", user: "deploy", privateKey: "synthetic-private-key" }, allowSecretFields: true, context: { description: "Uygulama sunucusu", hostedProjects: [{ name: "Store", path: "/srv/store" }] } });
    const payload = mocks.createSecret.mock.calls[0][1];
    expect(payload.context.host).toBe("192.0.2.10");
    expect(payload.context.hostedProjects).toEqual([{ name: "Store", path: "/srv/store" }]);
    expect(JSON.stringify(payload.context)).not.toContain("synthetic-private-key");
  });

  it("does not infer public metadata from a private HTTP URL's hostname", async () => {
    const response = await addSecret({ project: { id: "infra", name: "Infra" }, env: "prod", keyName: "SERVICE_URL", value: "https://synthetic-hidden-host.example/private" });
    expect(JSON.stringify(response)).not.toContain("Synthetic");
    const payload = mocks.createSecret.mock.calls[0][1];
    expect(payload.provider).toBe("HTTP");
    expect(payload.name).toBe("HTTP Endpoint");
  });

  it("searches all result pages without revealing values", async () => {
    mocks.search.mockImplementation(async (_q, opts) => opts?.offset ? { items: [record("b")], total: 2, hasMore: false } : { items: [record("a")], total: 2, hasMore: true });
    const found = await searchSecrets("Cloudflare", { permission: "dns:read", resource: "example.com" });
    expect(found.map((s) => s.id)).toEqual(["a", "b"]);
    expect(mocks.search).toHaveBeenNthCalledWith(2, "Cloudflare", expect.objectContaining({ offset: 1, permission: "dns:read", resource: "example.com" }));
    expect(mocks.reveal).not.toHaveBeenCalled();
  });

  it("selects an exact record id when multiple tokens share a key name", async () => {
    mocks.search.mockResolvedValue({ items: [record("token-a"), record("token-b")], total: 2, hasMore: false });
    expect((await findOne("token-b")).id).toBe("token-b");
    expect(mocks.reveal).not.toHaveBeenCalled();
  });

  it("normalizes context filters consistently for schema-name search results", async () => {
    mocks.projects.mockResolvedValue([{ id: "infra", name: "Infra" }]);
    mocks.listSecrets.mockResolvedValue({ items: [{ ...record("server"), type: "ssh", context: { host: "192.0.2.10", permissions: ["dns:read"], resource: "example.com" } }], hasMore: false });
    const found = await searchSecrets("host", { host: " 192.0.2.10 ", permission: " dns:read ", resource: " example.com " });
    expect(found.map((s) => s.id)).toEqual(["server"]);
    expect(mocks.reveal).not.toHaveBeenCalled();
  });

  it("injects only the selected token and discards all process output", async () => {
    const run = (secretsModule as any).runWithSelectedSecret;
    expect(run).toBeTypeOf("function");
    if (!run) return;
    const key = await mocks.getProjectKey();
    mocks.reveal.mockResolvedValue({ projectId: "infra", encryptionMode: "client", encryptedValue: await encryptSecretValue("synthetic-selected-secret", key) });
    mocks.spawn.mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0));
      return child;
    });
    const result = await run(record("selected"), "example", [], { envName: "CF_TOKEN" });
    expect(result).toEqual({ exitCode: 0, injected: ["CF_TOKEN"] });
    expect(JSON.stringify(result)).not.toContain("synthetic-selected-secret");
    expect(mocks.reveal).toHaveBeenCalledExactlyOnceWith("selected");
    expect(mocks.listSecrets).not.toHaveBeenCalled();
    expect(mocks.spawn).toHaveBeenCalledWith("example", [], expect.objectContaining({ stdio: "ignore", env: expect.objectContaining({ CF_TOKEN: "synthetic-selected-secret" }) }));
  });

  it("rejects an invalid injected variable name before reading any secret", async () => {
    const run = (secretsModule as any).runWithSelectedSecret;
    expect(run).toBeTypeOf("function");
    if (!run) return;
    await expect(run(record("selected"), "example", [], { envName: "INVALID=NAME" })).rejects.toThrow(/ortam değişken/i);
    expect(mocks.reveal).not.toHaveBeenCalled();
  });

  it("describes a login with only its origin while private URL execution keeps the full value", async () => {
    const url = "https://synthetic-user:synthetic-password@panel.example.test/path-token?token=query-token#fragment-token";
    const key = await mocks.getProjectKey();
    const login = { ...record("login"), type: "login" };
    mocks.reveal.mockResolvedValue({
      projectId: "infra", encryptionMode: "client",
      encryptedValue: await encryptSecretValue(encodeStructuredSecret("login", {
        url, username: "operator", password: "synthetic-login-password", totp: "synthetic-totp",
      }), key),
    });
    const description = await describeSecret(login);
    expect(description.publicFields).toEqual({ url: "https://panel.example.test", username: "operator" });
    for (const hidden of ["synthetic-user", "synthetic-password", "path-token", "query-token", "fragment-token", "synthetic-login-password", "synthetic-totp"]) {
      expect(JSON.stringify(description)).not.toContain(hidden);
    }
    mocks.spawn.mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0));
      return child;
    });
    const result = await runWithSelectedSecret(login, "example", [], { envName: "PANEL_URL", field: "url" });
    expect(mocks.spawn).toHaveBeenCalledWith("example", [], expect.objectContaining({
      stdio: "ignore", env: expect.objectContaining({ PANEL_URL: url }),
    }));
    expect(result).toEqual({ exitCode: 0, injected: ["PANEL_URL"] });
    expect(JSON.stringify(result)).not.toContain("synthetic-password");
  });
});
