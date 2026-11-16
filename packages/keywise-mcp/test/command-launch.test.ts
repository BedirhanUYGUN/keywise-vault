import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { encryptSecretValue } from "@keywise/crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  reveal: vi.fn(), listSecrets: vi.fn(), getProjectKey: vi.fn(), trackCopy: vi.fn(), assertBulkExportSupported: vi.fn(),
}));
vi.mock("../src/api.js", () => ({ api: mocks }));
vi.mock("../src/vault.js", () => ({ getProjectKey: mocks.getProjectKey }));
vi.mock("../src/config.js", () => ({ readConfig: () => ({}) }));

import { runWithEnv, runWithSelectedSecret } from "../src/secrets.js";

const project = { id: "public-launch-test", name: "Public launch test" };
const record = {
  id: "selected-record", projectId: project.id, keyName: "SELECTED_VALUE", name: "Selected",
  provider: "", type: "token", environment: "dev" as const, encryptionMode: "client" as const,
  updatedAt: "2026-10-25", tags: [],
};
const publicArgs = ["two words", "quote\"literal", "a&b", "pipe|literal", "%PATH%", "tail\\", ""];
let directory: string;
let executable: string;

function witness() {
  const file = path.join(directory, "witness.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "keywise command test "));
  executable = path.join(directory, process.platform === "win32" ? "node with spaces.exe" : "node with spaces");
  fs.copyFileSync(process.execPath, executable);
  if (process.platform !== "win32") fs.chmodSync(executable, 0o755);
  fs.writeFileSync(path.join(directory, "verify-public-launch.cjs"), `
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const expected = JSON.parse(fs.readFileSync("expected.json", "utf8"));
const value = process.env.SELECTED_VALUE || "";
fs.writeFileSync("witness.json", JSON.stringify({
  hashMatches: createHash("sha256").update(value).digest("hex") === expected.hash,
  argumentsExact: JSON.stringify(process.argv.slice(2)) === JSON.stringify(expected.args),
  cwdExact: process.cwd() === expected.cwd,
  siblingAbsent: !("UNSELECTED_SIBLING" in process.env),
}));
console.log("PUBLIC_LAUNCH_STDOUT");
console.error("PUBLIC_LAUNCH_STDERR");
process.exitCode = expected.exitCode;
`);
  // The ordinary batch wrapper and the npm-style .bin shim both use the same public helper.
  if (process.platform === "win32") {
    for (const relative of ["wrapper with spaces.cmd", "wrapper with spaces.bat", "node_modules/.bin/public-shim.cmd"]) {
      const file = path.join(directory, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `@"${executable}" "${path.join(directory, "verify-public-launch.cjs")}" %*\r\n`);
    }
  }
});

beforeEach(async () => {
  vi.clearAllMocks();
  fs.rmSync(path.join(directory, "witness.json"), { force: true });
  const value = randomUUID();
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  mocks.getProjectKey.mockResolvedValue(key);
  mocks.trackCopy.mockResolvedValue(undefined);
  const encryptedValue = await encryptSecretValue(value, key);
  mocks.reveal.mockResolvedValue({ projectId: project.id, encryptionMode: "client", encryptedValue });
  mocks.listSecrets.mockResolvedValue({ items: [{ ...record, encryptedValue }], hasMore: false });
  fs.writeFileSync(path.join(directory, "expected.json"), JSON.stringify({
    hash: createHash("sha256").update(value).digest("hex"), args: publicArgs, cwd: directory, exitCode: 42,
  }));
});

afterAll(() => {
  // Only the exact fresh test directory is removed; never traverse a computed workspace root.
  if (directory && path.dirname(directory) === path.resolve(os.tmpdir()) && path.basename(directory).startsWith("keywise command test ")) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
afterEach(() => vi.unstubAllEnvs());

describe("actual command launch argument boundary", () => {
  it("launches an absolute executable with spaces, preserves argv/cwd and discards selected-key output", async () => {
    const result = await runWithSelectedSecret(record, executable, ["verify-public-launch.cjs", ...publicArgs], { cwd: directory });
    expect(result).toEqual({ exitCode: 42, injected: ["SELECTED_VALUE"] });
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
    expect(mocks.reveal).toHaveBeenCalledExactlyOnceWith(record.id);
    expect(mocks.listSecrets).not.toHaveBeenCalled();
  });

  it("preserves project-run captured public stdout/stderr and child exit code", async () => {
    const result = await runWithEnv(project, "dev", executable, ["verify-public-launch.cjs", ...publicArgs], { cwd: directory });
    expect(result.exitCode).toBe(42);
    expect(result.output).toContain("PUBLIC_LAUNCH_STDOUT");
    expect(result.output).toContain("PUBLIC_LAUNCH_STDERR");
    expect(result.injected).toEqual(["SELECTED_VALUE"]);
    expect(mocks.reveal).not.toHaveBeenCalled();
    expect(result.skipped).toEqual([]);
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
  });

  it("discards project-run output when the MCP boundary requests it", async () => {
    const result = await runWithEnv(project, "dev", executable, ["verify-public-launch.cjs", ...publicArgs], { cwd: directory, discardOutput: true });
    expect(result).toEqual({ exitCode: 42, output: "", injected: ["SELECTED_VALUE"], skipped: [] });
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
  });

  it("preserves PATH command resolution", async () => {
    const result = await runWithSelectedSecret(record, "node", ["verify-public-launch.cjs", ...publicArgs], { cwd: directory });
    expect(result.exitCode).toBe(42);
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
  });

  it("preserves process-start errors", async () => {
    await expect(runWithSelectedSecret(record, path.join(directory, "missing command.exe"), [], { cwd: directory }))
      .rejects.toHaveProperty("code", "ENOENT");
    expect(witness()).toBeNull();
  });

  it.runIf(process.platform === "win32").each(["wrapper with spaces.cmd", "wrapper with spaces.bat", "node_modules/.bin/public-shim.cmd"])("preserves Windows batch compatibility: %s", async (relative) => {
    const expectedFile = path.join(directory, "expected.json");
    const expected = JSON.parse(fs.readFileSync(expectedFile, "utf8"));
    const args = ["two words", "a&b", "pipe|literal", "tail\\", ""];
    fs.writeFileSync(expectedFile, JSON.stringify({ ...expected, args }));
    const result = await runWithSelectedSecret(record, path.join(directory, relative), args, { cwd: directory });
    expect(result.exitCode).toBe(42);
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
  });

  it.runIf(process.platform === "win32")("resolves an npm-style Windows shim through PATH and PATHEXT", async () => {
    const args = ["two words", "a&b", "pipe|literal", "tail\\", ""];
    const expectedFile = path.join(directory, "expected.json");
    const expected = JSON.parse(fs.readFileSync(expectedFile, "utf8"));
    fs.writeFileSync(expectedFile, JSON.stringify({ ...expected, args }));
    vi.stubEnv("PATH", path.join(directory, "node_modules/.bin") + path.delimiter + process.env.PATH);
    const result = await runWithSelectedSecret(record, "public-shim", args, { cwd: directory });
    expect(result.exitCode).toBe(42);
    expect(witness()).toEqual({ hashMatches: true, argumentsExact: true, cwdExact: true, siblingAbsent: true });
  });
});
