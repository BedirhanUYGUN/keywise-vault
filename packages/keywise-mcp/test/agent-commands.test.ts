import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SecretMeta } from "../src/api.js";

const mocks = vi.hoisted(() => ({
  searchSecrets: vi.fn(),
  findOne: vi.fn(),
  resolveProject: vi.fn(),
  resolveEnv: vi.fn(),
  updateSecretContext: vi.fn(),
  reveal: vi.fn(),
  getProjectKey: vi.fn(),
  readFileSync: vi.fn(),
}));

vi.mock("../src/secrets.js", () => ({
  searchSecrets: mocks.searchSecrets,
  findOne: mocks.findOne,
  resolveProject: mocks.resolveProject,
  resolveEnv: mocks.resolveEnv,
}));
vi.mock("../src/api.js", () => ({
  api: { updateSecretContext: mocks.updateSecretContext, reveal: mocks.reveal },
}));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));
vi.mock("node:fs", () => ({ default: { readFileSync: mocks.readFileSync } }));

const sentinel = "DO_NOT_PRINT_TOKEN_OR_ENCRYPTED_VALUE";
const context = {
  description: "Only DNS inventory",
  permissions: ["Zone:Read"],
  host: "203.0.113.7",
  hostedProjects: [{ name: "Apollo", path: "/srv/apollo" }],
};
const record = {
  id: "ce60c0ad-e8f6-4a21-8e1b-356516993cb4",
  projectId: "apollo",
  name: "Cloudflare read",
  provider: "Cloudflare",
  type: "key",
  environment: "dev",
  keyName: "CLOUDFLARE_API_TOKEN",
  sourceRef: "runbooks/cloudflare.md",
  context,
  value: sentinel,
  encryptedValue: { ciphertext: sentinel },
  notes: sentinel,
  tags: [sentinel],
  unexpectedField: sentinel,
} as unknown as SecretMeta;
const publicRecord = {
  id: record.id,
  keyName: record.keyName,
  name: record.name,
  projectId: record.projectId,
  environment: record.environment,
  provider: record.provider,
  type: record.type,
  context,
  sourceRef: record.sourceRef,
};

async function run(...args: string[]) {
  const { registerAgentCommands } = await import("../src/agentCommands.js");
  const program = new Command().name("kw").exitOverride();
  registerAgentCommands(program);
  await program.parseAsync(["node", "kw", ...args]);
}

describe("Agent metadata CLI commands", () => {
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    mocks.searchSecrets.mockResolvedValue([record]);
    mocks.findOne.mockResolvedValue(record);
    mocks.resolveProject.mockResolvedValue({ id: "apollo", name: "Apollo API" });
    mocks.resolveEnv.mockImplementation((value: string) => value.toLowerCase());
    mocks.readFileSync.mockReturnValue(JSON.stringify(context));
    mocks.updateSecretContext.mockResolvedValue({ ...record, context });
  });

  afterEach(() => {
    expect(mocks.reveal).not.toHaveBeenCalled();
    expect(mocks.getProjectKey).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("search prints only the public record allowlist", async () => {
    await run("search", "Cloudflare");
    expect(mocks.searchSecrets).toHaveBeenCalledWith("Cloudflare", {});
    expect(JSON.parse(log.mock.calls[0][0] as string)).toEqual([publicRecord]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(sentinel);
  });

  it("search supports an omitted query and does not silently apply local defaults", async () => {
    mocks.searchSecrets.mockResolvedValue([]);
    await run("search");
    expect(mocks.searchSecrets).toHaveBeenCalledWith("", {});
    expect(mocks.resolveProject).not.toHaveBeenCalled();
    expect(mocks.resolveEnv).not.toHaveBeenCalled();
    expect(JSON.parse(log.mock.calls[0][0] as string)).toEqual([]);
  });

  it("search resolves scope and forwards all metadata filters", async () => {
    await run(
      "search", "inventory", "-p", "Apollo API", "-e", "PROD",
      "--provider", "Cloudflare", "--type", "ssh", "--host", "203.0.113.7",
      "--permission", "Zone:Read", "--resource", "example.com",
    );
    expect(mocks.resolveProject).toHaveBeenCalledWith("Apollo API");
    expect(mocks.resolveEnv).toHaveBeenCalledWith("PROD");
    expect(mocks.searchSecrets).toHaveBeenCalledWith("inventory", {
      project: "apollo", env: "prod", provider: "Cloudflare", type: "ssh",
      host: "203.0.113.7", permission: "Zone:Read", resource: "example.com",
    });
  });

  it("context validates a file then updates the exact selected record without revealing", async () => {
    await run("context", record.id, "--file", "public-metadata.json", "-p", "Apollo API", "-e", "DEV");
    expect(mocks.readFileSync).toHaveBeenCalledWith("public-metadata.json", "utf8");
    expect(mocks.findOne).toHaveBeenCalledWith(record.id, { project: "apollo", env: "dev" });
    expect(mocks.updateSecretContext).toHaveBeenCalledWith(record.id, context);
    expect(JSON.parse(log.mock.calls[0][0] as string)).toEqual(publicRecord);
    expect(JSON.stringify(log.mock.calls)).not.toContain(sentinel);
    expect(mocks.searchSecrets).not.toHaveBeenCalled();
  });

  it("context permits an empty object to clear public metadata", async () => {
    mocks.readFileSync.mockReturnValue("{}");
    mocks.updateSecretContext.mockResolvedValue({ ...record, context: {} });
    await run("context", record.id, "--file", "clear-context.json");
    expect(mocks.findOne).toHaveBeenCalledWith(record.id, {});
    expect(mocks.updateSecretContext).toHaveBeenCalledWith(record.id, {});
    expect(JSON.parse(log.mock.calls[0][0] as string)).toEqual({ ...publicRecord, context: {} });
  });

  it.each([
    JSON.stringify({ password: sentinel }),
    JSON.stringify({ hostedProjects: [{ name: "Apollo", privateKey: sentinel }] }),
    JSON.stringify({ description: "x".repeat(2001), password: sentinel }),
    JSON.stringify(null),
    `{not-json:${sentinel}}`,
  ])("invalid context fails before lookup without echoing file content", async (input) => {
    mocks.readFileSync.mockReturnValue(input);
    const failure = await run("context", record.id, "--file", "invalid.json").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/Bağlam dosyası/);
    expect((failure as Error).message).not.toContain(sentinel);
    expect(mocks.findOne).not.toHaveBeenCalled();
    expect(mocks.updateSecretContext).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("search does not serialize unexpected credential keys nested in context", async () => {
    mocks.searchSecrets.mockResolvedValue([{ ...record, context: { ...context, password: sentinel } }]);
    await run("search", "Cloudflare");
    expect(JSON.stringify(log.mock.calls)).not.toContain(sentinel);
  });
});
