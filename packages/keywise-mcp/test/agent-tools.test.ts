import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tools: new Map<string, { config: any; handler: (args: any) => Promise<any> }>(),
  searchSecrets: vi.fn(), findOne: vi.fn(), resolveProject: vi.fn(), listSecrets: vi.fn(),
  readClipboard: vi.fn(), addSecret: vi.fn(), updateSecretContext: vi.fn(),
  runForAgent: vi.fn(), sshForAgent: vi.fn(),
  runWithSelectedSecret: vi.fn(),
}));
vi.mock("@modelcontextprotocol/sdk/server/mcp.js", () => ({
  McpServer: class {
    registerTool(name: string, config: any, handler: any) { mocks.tools.set(name, { config, handler }); }
    async connect() {}
  },
}));
vi.mock("@modelcontextprotocol/sdk/server/stdio.js", () => ({ StdioServerTransport: class {} }));
vi.mock("../src/api.js", () => ({ api: { updateSecretContext: mocks.updateSecretContext }, ApiError: class extends Error { status = 0; } }));
vi.mock("../src/vault.js", () => ({ currentUser: () => null }));
vi.mock("../src/agentExecution.js", () => ({ runForAgent: mocks.runForAgent, sshForAgent: mocks.sshForAgent }));
vi.mock("../src/secrets.js", () => ({
  addFileSecret: vi.fn(), addSecret: mocks.addSecret, addStructuredSecret: vi.fn(),
  copySecretToClipboard: vi.fn(), describeSecret: vi.fn(), openSshSession: vi.fn(),
  findOne: mocks.findOne, listSecrets: mocks.listSecrets, readClipboard: mocks.readClipboard,
  resolveEnv: (env?: string) => env ?? "dev", resolveProject: mocks.resolveProject,
  runWithEnv: vi.fn(), searchSecrets: mocks.searchSecrets, writeEnvFile: vi.fn(), writeSecretFile: vi.fn(),
  runWithSelectedSecret: mocks.runWithSelectedSecret,
}));

import { startMcpServer } from "../src/mcp.js";

const sentinel = "synthetic-secret-must-never-reach-agent";
const server = {
  id: "server-id", projectId: "infra", environment: "prod", keyName: "SERVER_A", name: "Sunucu A",
  type: "ssh", provider: "VPS", encryptionMode: "client", value: sentinel,
  context: { description: "Mağaza uygulamaları", host: "192.0.2.10", serverName: "Sunucu A", hostedProjects: [{ name: "Store", path: "/srv/store" }] },
};

describe("agent-facing MCP responses", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.tools.clear();
    mocks.searchSecrets.mockResolvedValue([server]);
    mocks.listSecrets.mockResolvedValue([server]);
    mocks.resolveProject.mockResolvedValue({ id: "infra", name: "Infra" });
    mocks.findOne.mockResolvedValue(server);
    mocks.updateSecretContext.mockResolvedValue(server);
    mocks.runForAgent.mockResolvedValue({ exitCode: 0, injected: ["TOKEN"], skipped: [], output: sentinel });
    mocks.sshForAgent.mockResolvedValue({ target: "deploy@192.0.2.10", auth: "key", exitCode: 0, output: sentinel });
    mocks.runWithSelectedSecret.mockResolvedValue({ exitCode: 0, injected: ["CF_TOKEN"], output: sentinel });
    await startMcpServer();
  });

  it("lists identifying context and ids while whitelisting away values", async () => {
    const result = await mocks.tools.get("keywise_list_keys")!.handler({ query: "Store", host: "192.0.2.10", permission: "dns:read" });
    const output = JSON.stringify(result);
    expect(output).toContain("server-id");
    expect(output).toContain("Mağaza uygulamaları");
    expect(output).not.toContain(sentinel);
    expect(mocks.searchSecrets).toHaveBeenCalledWith("Store", expect.objectContaining({ host: "192.0.2.10", permission: "dns:read" }));
  });

  it("provides server inventory with hosted project counts using metadata only", async () => {
    const tool = mocks.tools.get("keywise_list_servers");
    expect(tool).toBeDefined();
    if (!tool) return;
    const result = await tool.handler({ host: "192.0.2.10" });
    const output = JSON.stringify(result);
    expect(output).toContain("Sunucu A");
    expect(output).toContain('hostedProjectCount');
    expect(output).toContain("Store");
    expect(output).not.toContain(sentinel);
    expect(mocks.searchSecrets).toHaveBeenCalledWith("", expect.objectContaining({ type: "ssh", host: "192.0.2.10" }));
  });

  it("can update public context without accepting or rewriting a secret", async () => {
    const tool = mocks.tools.get("keywise_update_context");
    expect(tool).toBeDefined();
    if (!tool) return;
    const context = { description: "DNS okuma", permissions: ["dns:read"] };
    const output = await tool.handler({ query: "server-id", context });
    expect(mocks.updateSecretContext).toHaveBeenCalledWith("server-id", context);
    expect(JSON.stringify(output)).not.toContain(sentinel);
    expect(mocks.readClipboard).not.toHaveBeenCalled();
  });

  it("does not reflect raw errors from clipboard access", async () => {
    mocks.readClipboard.mockRejectedValue(new Error(sentinel));
    const result = await mocks.tools.get("keywise_add_key_from_clipboard")!.handler({ key_name: "TOKEN" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain(sentinel);
  });

  it.each(["keywise_run", "keywise_ssh_run"])("%s returns status without process output", async (name) => {
    const result = await mocks.tools.get(name)!.handler({ query: "server-id", command: "example", args: [] });
    expect(JSON.stringify(result)).toContain("exit=0");
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(name === "keywise_run" ? mocks.runForAgent : mocks.sshForAgent).toHaveBeenCalled();
  });

  it("uses one selected credential without injecting the whole project", async () => {
    const tool = mocks.tools.get("keywise_run_with_key");
    expect(tool).toBeDefined();
    if (!tool) return;
    const result = await tool.handler({ query: "server-id", command: "example", args: [], env_name: "CF_TOKEN" });
    expect(mocks.runWithSelectedSecret).toHaveBeenCalledWith(server, "example", [], expect.objectContaining({ envName: "CF_TOKEN" }));
    expect(mocks.runForAgent).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain("exit=0");
    expect(JSON.stringify(result)).not.toContain(sentinel);
  });
});
