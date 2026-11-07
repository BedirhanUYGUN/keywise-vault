/**
 * MCP execution responses contain only explicit status metadata. Process output
 * is discarded rather than redacted: a command can print arbitrary secret data.
 * This boundary does not sandbox filesystem or network access of the command.
 */
import type { Environment } from "@keywise/crypto";
import type { Project, SecretMeta } from "./api.js";
import { openSshSession, runWithEnv } from "./secrets.js";

export async function runForAgent(
  project: Project,
  env: Environment,
  command: string,
  args: string[],
  opts: { cwd?: string } = {},
): Promise<{ exitCode: number; injected: string[]; skipped: string[] }> {
  try {
    const result = await runWithEnv(project, env, command, args, {
      cwd: opts.cwd,
      discardOutput: true,
    });
    return { exitCode: result.exitCode, injected: result.injected, skipped: result.skipped };
  } catch {
    throw new Error("Komut çalıştırılamadı. Ayrıntıları kendi terminalinizden kontrol edin.");
  }
}

export async function sshForAgent(
  secret: SecretMeta,
  command: string,
): Promise<{ target: string; auth: "key" | "password"; exitCode: number }> {
  try {
    const result = await openSshSession(secret, {
      remoteCommand: [command],
      capture: true,
      discardOutput: true,
      extraArgs: ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15"],
    });
    return { target: result.target, auth: result.auth, exitCode: result.exitCode };
  } catch {
    throw new Error("SSH komutu çalıştırılamadı. Ayrıntıları kendi terminalinizden kontrol edin.");
  }
}
