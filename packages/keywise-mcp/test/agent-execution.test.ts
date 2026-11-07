import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, SecretMeta } from "../src/api.js";

vi.mock("../src/secrets.js", () => ({
  runWithEnv: vi.fn(),
  openSshSession: vi.fn(),
}));

import { runWithEnv, openSshSession } from "../src/secrets.js";

const sentinel = "secret-must-never-reach-the-agent";
const project: Project = { id: "example", name: "Example" };
const secret: SecretMeta = {
  id: "ssh-record",
  projectId: "example",
  name: "Production server",
  provider: "",
  type: "ssh",
  environment: "prod",
  keyName: "PRODUCTION_SSH",
  encryptionMode: "client",
  updatedAt: "2026-10-24T00:00:00Z",
  tags: [],
};

beforeEach(() => vi.resetAllMocks());

describe("agent execution response boundary", () => {
  it("returns only run status and key names, even if the child prints a secret", async () => {
    vi.mocked(runWithEnv).mockResolvedValue({
      exitCode: 0,
      injected: ["CLOUDFLARE_API_TOKEN"],
      skipped: [],
      output: sentinel,
    });
    const { runForAgent } = await import("../src/agentExecution.js");

    const result = await runForAgent(project, "prod", "node", ["app.js"], { cwd: "/example" });

    expect(result).toEqual({ exitCode: 0, injected: ["CLOUDFLARE_API_TOKEN"], skipped: [] });
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(runWithEnv).toHaveBeenCalledWith(project, "prod", "node", ["app.js"], {
      cwd: "/example",
      discardOutput: true,
    });
  });

  it("preserves a failed child exit code without returning its diagnostic output", async () => {
    vi.mocked(runWithEnv).mockResolvedValue({
      exitCode: 42,
      injected: ["API_TOKEN"],
      skipped: ["FILE_SECRET"],
      output: `Authentication failed: ${sentinel}`,
    });
    const { runForAgent } = await import("../src/agentExecution.js");

    expect(await runForAgent(project, "dev", "node", [])).toEqual({
      exitCode: 42,
      injected: ["API_TOKEN"],
      skipped: ["FILE_SECRET"],
    });
  });

  it("replaces process errors with a fixed message and no raw cause", async () => {
    vi.mocked(runWithEnv).mockRejectedValue(new Error(`Failed with ${sentinel}`));
    const { runForAgent } = await import("../src/agentExecution.js");

    const failure = await runForAgent(project, "dev", "node", []).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("Komut çalıştırılamadı. Ayrıntıları kendi terminalinizden kontrol edin.");
    expect((failure as Error).cause).toBeUndefined();
    expect(String(failure)).not.toContain(sentinel);
  });

  it("returns only SSH target, authentication method and exit code", async () => {
    vi.mocked(openSshSession).mockResolvedValue({
      target: "deploy@203.0.113.10",
      auth: "key",
      clipboardSeconds: 30,
      exitCode: 0,
      output: sentinel,
    });
    const { sshForAgent } = await import("../src/agentExecution.js");

    const result = await sshForAgent(secret, "docker ps");

    expect(result).toEqual({ target: "deploy@203.0.113.10", auth: "key", exitCode: 0 });
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(openSshSession).toHaveBeenCalledWith(secret, {
      remoteCommand: ["docker ps"],
      capture: true,
      discardOutput: true,
      extraArgs: ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15"],
    });
  });

  it("preserves a failed SSH exit code without returning remote output", async () => {
    vi.mocked(openSshSession).mockResolvedValue({
      target: "deploy@203.0.113.10",
      auth: "key",
      clipboardSeconds: 30,
      exitCode: 255,
      output: sentinel,
    });
    const { sshForAgent } = await import("../src/agentExecution.js");

    expect(await sshForAgent(secret, "docker ps")).toEqual({
      target: "deploy@203.0.113.10",
      auth: "key",
      exitCode: 255,
    });
  });

  it("replaces SSH errors with a fixed message and no raw cause", async () => {
    vi.mocked(openSshSession).mockRejectedValue(new Error(`Invalid key: ${sentinel}`));
    const { sshForAgent } = await import("../src/agentExecution.js");

    const failure = await sshForAgent(secret, "docker ps").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("SSH komutu çalıştırılamadı. Ayrıntıları kendi terminalinizden kontrol edin.");
    expect((failure as Error).cause).toBeUndefined();
    expect(String(failure)).not.toContain(sentinel);
  });
});
